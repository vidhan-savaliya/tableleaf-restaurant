import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { connect, migrate, hash, digest } from "../packages/database/db.ts";
import { provision } from "../packages/database/setup.ts";
import { api } from "../apps/api/app.ts";
import { inbox, requestReset } from "../apps/api/recovery.ts";
import { setupMail, type Mail } from "../apps/api/mail.ts";

test("Only the seeded usernames can use the configured recovery mailboxes", () => {
  const env = {
    PLATFORM_RECOVERY_EMAIL: "platform@example.com",
    SAFFRON_OWNER_RECOVERY_EMAIL: "owner@example.com",
    SAFFRON_CHEF_RECOVERY_EMAIL: "chef@example.com",
  };
  assert.equal(
    inbox("owner@saffron.test", "saffron", env),
    env.SAFFRON_OWNER_RECOVERY_EMAIL,
  );
  assert.equal(
    inbox("chef@saffron.test", "saffron", env),
    env.SAFFRON_CHEF_RECOVERY_EMAIL,
  );
  assert.equal(
    inbox("owner@tableleaf.test", undefined, env),
    env.PLATFORM_RECOVERY_EMAIL,
  );
  assert.equal(inbox("owner@saffron.test", "other", env), undefined);
  assert.equal(inbox("other@tableleaf.test", undefined, env), undefined);
  assert.equal(
    inbox("owner@tableleaf.test", undefined, {
      PLATFORM_RECOVERY_EMAIL: "owner@demo.test",
    }),
    undefined,
  );
  assert.equal(
    inbox("actual@example.com", "saffron", env),
    "actual@example.com",
  );
  assert.equal(setupMail({}), undefined);
});
test("Mailjet uses sandbox verification and sends one untracked reset over HTTPS", async () => {
  const env = {
    MAILJET_API_KEY: "test-key",
    MAILJET_SECRET_KEY: "test-secret",
    MAILJET_FROM: "sender@example.com",
  };
  assert.equal(setupMail({ ...env, MAILJET_SECRET_KEY: "" }), undefined);
  assert.equal(setupMail({ ...env, MAILJET_FROM: "invalid" }), undefined);
  const message = {
    to: "team@example.com",
    subject: "Reset password",
    text: "Private reset link",
  };
  const modes: boolean[] = [];
  const mail = setupMail(env, async (url, options) => {
    assert.equal(url, "https://api.mailjet.com/v3.1/send");
    assert.equal(options?.method, "POST");
    assert.equal(options?.redirect, "error");
    assert.ok(options?.signal);
    assert.equal(
      new Headers(options?.headers).get("authorization"),
      "Basic " + Buffer.from("test-key:test-secret").toString("base64"),
    );
    const body = JSON.parse(String(options.body));
    modes.push(body.SandboxMode);
    assert.equal(body.Messages.length, 1);
    const item = body.Messages[0];
    assert.equal(item.From.Email, env.MAILJET_FROM);
    assert.equal(item.TrackClicks, "disabled");
    assert.equal(item.TrackOpens, "disabled");
    if (body.SandboxMode) {
      assert.deepEqual(item.To, [{ Email: env.MAILJET_FROM }]);
      return Response.json({ Messages: [{ Status: "success" }] });
    }
    assert.deepEqual(item.To, [{ Email: message.to }]);
    assert.equal(item.Subject, message.subject);
    assert.equal(item.TextPart, message.text);
    return Response.json({
      Messages: [{ Status: "success", To: [{ MessageUUID: "receipt" }] }],
    });
  })!;
  await mail.verify();
  await mail.send(message);
  assert.deepEqual(modes, [true, false]);
  for (const result of [
    { Status: "error", Errors: [message.text] },
    { Status: "success" },
  ]) {
    const rejected = setupMail(env, async () =>
      Response.json({ Messages: [result] }),
    )!;
    await assert.rejects(rejected.send(message), {
      message: "Mailjet did not accept the message.",
    });
  }
  const denied = setupMail(
    env,
    async () => new Response(message.to, { status: 401 }),
  )!;
  await assert.rejects(denied.verify(), {
    message: "Mailjet request failed (HTTP 401).",
  });
});

test("Brevo verifies an active sender and sends a plain-text reset over HTTPS", async () => {
  const env = { BREVO_FROM: "sender@example.com", BREVO_API_KEY: "test-key" };
  assert.equal(setupMail({ BREVO_FROM: env.BREVO_FROM }), undefined);
  assert.equal(setupMail({ ...env, BREVO_FROM: "bad" }), undefined);
  const message = {
    to: "team@example.com",
    subject: "Reset password",
    text: "One-time link",
  };
  const calls: string[] = [];
  const mail = setupMail(env, async (url, options) => {
    calls.push(String(url));
    assert.equal(
      new Headers(options?.headers).get("api-key"),
      env.BREVO_API_KEY,
    );
    assert.equal(options?.redirect, "error");
    assert.ok(options?.signal);
    if (options?.method === "GET")
      return Response.json({
        senders: [{ active: true, email: env.BREVO_FROM }],
      });
    assert.equal(options?.method, "POST");
    assert.deepEqual(JSON.parse(String(options.body)), {
      sender: { name: "Tableleaf", email: env.BREVO_FROM },
      to: [{ email: message.to }],
      subject: message.subject,
      textContent: message.text,
    });
    return Response.json({ messageId: "test" }, { status: 201 });
  })!;
  await mail.verify();
  await mail.send(message);
  assert.deepEqual(calls, [
    "https://api.brevo.com/v3/senders",
    "https://api.brevo.com/v3/smtp/email",
  ]);
  const inactive = setupMail(env, async () =>
    Response.json({
      senders: [{ active: false, email: env.BREVO_FROM }],
    }),
  )!;
  await assert.rejects(inactive.verify(), /inactive/);
  const rejected = setupMail(
    env,
    async () => new Response(message.to, { status: 401 }),
  )!;
  await assert.rejects(rejected.send(message), {
    message: "Brevo request failed (HTTP 401).",
  });
});

test("Recovery explains missing delivery settings and invalidates undelivered links", async (t) => {
  const db = await connect(undefined, true);
  t.after(() => db.close());
  await migrate(db);
  const email = "staff@example.com";
  const id = await provision(db, "olive", "Olive", email, "temporary-password");
  const r = { id, slug: "olive" };
  await assert.rejects(requestReset(db, { email }, undefined, r), {
    status: 503,
  });
  await assert.rejects(
    requestReset(db, { email: "other@example.test" }, async () => {}, r),
    /recovery inbox/,
  );
  let attempts = 0;
  const send = async () => {
    attempts++;
    throw Error("Rejected");
  };
  const logged = t.mock.method(console, "error", () => {});
  await requestReset(db, { email: " STAFF@EXAMPLE.COM " }, send, r);
  assert.equal(attempts, 1);
  const [account] = await db.query(
    "select reset_digest,reset_expires from members where email=$1",
    [email],
  );
  assert.equal(account.reset_digest, null);
  assert.equal(account.reset_expires, null);
  assert.equal(logged.mock.callCount(), 1);
  const sent: Mail[] = [];
  await requestReset(
    db,
    { email },
    async (mail) => {
      sent.push(mail);
    },
    r,
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, "Reset your Tableleaf password");
});

test("Shared inbox reset emails identify each demo login", async (t) => {
  const db = await connect(undefined, true);
  t.after(() => db.close());
  await migrate(db);
  const owner = "owner@saffron.test";
  const chef = "chef@saffron.test";
  const platform = "owner@tableleaf.test";
  const password = "temporary-password";
  const id = await provision(
    db,
    "saffron",
    "Saffron",
    owner,
    password,
    password,
  );
  await db.query(
    "insert into platform_owner(email,password_hash) values($1,$2)",
    [platform, await hash(password)],
  );
  const recipient = "shared@example.com";
  for (const key of [
    "PLATFORM_RECOVERY_EMAIL",
    "SAFFRON_OWNER_RECOVERY_EMAIL",
    "SAFFRON_CHEF_RECOVERY_EMAIL",
  ]) {
    const previous = process.env[key];
    process.env[key] = recipient;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const sent: Mail[] = [];
  for (const email of [platform, owner, chef]) {
    await requestReset(
      db,
      { email },
      async (message) => {
        sent.push(message);
      },
      email === platform ? undefined : { id, slug: "saffron" },
    );
  }
  assert.deepEqual(
    sent.map((m) => m.to),
    [recipient, recipient, recipient],
  );
  assert.deepEqual(
    sent.map((m) => m.subject),
    [platform, owner, chef].map(
      (email) => "Reset your Tableleaf password · " + email,
    ),
  );
  assert.equal(new Set(sent.map((m) => m.text.split("#reset=")[1])).size, 3);
});
test("Email reset links are single use, time limited and isolated by restaurant and platform", async (t) => {
  const db = await connect(undefined, true);
  t.after(() => db.close());
  await migrate(db);
  const email = "staff@example.com",
    password = "test-only-secret",
    next = "new-test-password";
  const r = await provision(db, "olive", "Olive", email, password);
  await provision(db, "basil", "Basil", email, password);
  await db.query(
    "insert into platform_owner(email,password_hash) values($1,$2)",
    [email, await hash(password)],
  );
  const messages: Mail[] = [];
  const app = api(db, false, undefined, async (mail) => {
    messages.push(mail);
  });
  const owner = request.agent(app),
    platform = request.agent(app);
  const post = (path: string, data: object, client = owner) =>
    client
      .post("/api/" + path)
      .set("X-Restaurant", "1")
      .set("Host", "untrusted.example")
      .send(data);
  const forgot = (name: string, addr = email) =>
    post(name + "/forgot-password", { email: addr }).expect(202);
  const reset = (name: string, token: string) =>
    post(name + "/reset-password", { token, password: next });
  const token = () => messages.at(-1)!.text.match(/#reset=([0-9a-f]{64})/)![1];
  await post("olive/login", { email, password }).expect(200);
  await post("_platform/login", { email, password }, platform).expect(200);
  await forgot("olive", "unknown@example.com");
  assert.equal(messages.length, 0);
  const response = await forgot("olive");
  assert.deepEqual(response.body, { ok: true });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, email);
  assert.ok(messages[0].text.includes("/r/olive/staff#reset="));
  assert.ok(!messages[0].text.includes("untrusted"));
  const key = token();
  assert.equal(
    (
      await db.query(
        "select reset_digest from members where restaurant_id=$1",
        [r],
      )
    )[0].reset_digest,
    digest(key),
  );
  await forgot("olive");
  assert.equal(messages.length, 1);
  await reset("basil", key).expect(400);
  await reset("_platform", key).expect(400);
  await reset("olive", key).expect(200);
  await reset("olive", key).expect(400);
  await owner.get("/api/olive/manage").expect(401);
  await post("olive/login", { email, password }).expect(401);
  await post("olive/login", { email, password: next }).expect(200);
  await platform.get("/api/_platform/restaurants").expect(200);
  await forgot("_platform");
  const p = token();
  assert.ok(messages.at(-1)!.text.includes("/owner#reset="));
  await reset("olive", p).expect(400);
  await reset("_platform", p).expect(200);
  await reset("_platform", p).expect(400);
  await platform.get("/api/_platform/restaurants").expect(401);
  await post("_platform/login", { email, password: next }, platform).expect(
    200,
  );
  await forgot("olive");
  await db.query(
    "update members set reset_expires=now()-interval '1 minute' where restaurant_id=$1",
    [r],
  );
  await reset("olive", token()).expect(400);
  await forgot("olive");
  const newToken = token();
  await db.query("update members set active=false where restaurant_id=$1", [r]);
  await reset("olive", newToken).expect(400);
  const count = messages.length;
  await forgot("olive");
  assert.equal(messages.length, count);
});
