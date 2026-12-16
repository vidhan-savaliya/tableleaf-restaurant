import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  digest,
  hash,
  type Database,
  type Row,
} from "../../packages/database/db.ts";
import { MailProviderError, type SendMail } from "./mail.ts";
import { check } from "./service.ts";

const recoveryEmail = z
  .object({ email: z.string().trim().toLowerCase().pipe(z.email().max(200)) })
  .strict();
const reset = z
  .object({
    token: z.string().regex(/^[0-9a-f]{64}$/),
    password: z.string().min(12).max(128),
  })
  .strict();
export function inbox(email: string, slug?: string, env = process.env) {
  if (!email.endsWith(".test")) return email;
  const configured =
    !slug && email === "owner@tableleaf.test"
      ? env.PLATFORM_RECOVERY_EMAIL
      : slug === "saffron" && email === "owner@saffron.test"
        ? env.SAFFRON_OWNER_RECOVERY_EMAIL
        : slug === "saffron" && email === "chef@saffron.test"
          ? env.SAFFRON_CHEF_RECOVERY_EMAIL
          : undefined;
  const address = z.email().safeParse(configured?.trim()).data;
  return address && !address.toLowerCase().endsWith(".test")
    ? address
    : undefined;
}

export async function requestReset(
  db: Database,
  body: unknown,
  send: SendMail | undefined,
  restaurant?: Row,
) {
  const { email } = recoveryEmail.parse(body);
  check(
    send,
    "Password reset email is unavailable. Please contact the platform owner.",
    503,
  );
  const to = inbox(email, restaurant?.slug);
  // Reserved .test addresses have no mail service. Explain this before
  // looking up the user so the response cannot reveal account membership.
  check(
    to,
    "This demo address needs a recovery inbox. Ask the platform owner to configure it.",
    503,
  );
  const origin = process.env.PUBLIC_URL
    ? new URL(process.env.PUBLIC_URL).origin
    : "http://127.0.0.1:" + (process.env.PORT || 3000);
  const token = randomBytes(32).toString("hex");
  const params = [digest(token), email];
  const [account] = restaurant
    ? await db.query(
        "update members set reset_digest=$1,reset_expires=now()+interval '30 minutes' where email=$2 and active and restaurant_id=$3 and (reset_expires is null or reset_expires<=now()+interval '29 minutes') returning id",
        [...params, restaurant.id],
      )
    : await db.query(
        "update platform_owner set reset_digest=$1,reset_expires=now()+interval '30 minutes' where email=$2 and (reset_expires is null or reset_expires<=now()+interval '29 minutes') returning singleton",
        params,
      );
  if (!account) return;
  const link =
    origin +
    (restaurant ? "/r/" + restaurant.slug + "/staff" : "/owner") +
    "#reset=" +
    token;
  const role = restaurant
    ? "restaurant account at /r/" + restaurant.slug
    : "platform owner account";
  // Keep the public response independent of delivery timing and results.
  void send({
    to,
    // The built-in demo accounts may share one recovery inbox.
    subject:
      "Reset your Tableleaf password" +
      (email.endsWith(".test") ? " · " + email : ""),
    text:
      "A password reset was requested for your " +
      role +
      ".\n\nChoose a new password with this one-time link within 30 minutes.\n" +
      link +
      "\n\nIf you did not request this, ignore this email. Your password is unchanged.",
  }).catch(async (error) => {
    console.error(
      "Password reset email delivery failed.",
      error instanceof MailProviderError ? error.message : "",
    );
    try {
      await db.query(
        restaurant
          ? "update members set reset_digest=null,reset_expires=null where reset_digest=$1"
          : "update platform_owner set reset_digest=null,reset_expires=null where reset_digest=$1",
        [params[0]],
      );
    } catch {
      console.error("Unable to invalidate undelivered link.");
    }
  });
}
export async function resetPassword(
  db: Database,
  body: unknown,
  restaurant?: string,
) {
  const { token, password } = reset.parse(body);
  const secret = await hash(password);
  await db.tx(async (q) => {
    const params = [secret, digest(token)];
    const [account] = restaurant
      ? await q(
          `update members set password_hash=$1, reset_digest=null,reset_expires=null
      where reset_digest=$2 and reset_expires>now() and active and restaurant_id=$3 returning id`,
          [...params, restaurant],
        )
      : await q(
          "update platform_owner set password_hash=$1,reset_digest=null,reset_expires=null where reset_digest=$2 and reset_expires>now() returning singleton",
          params,
        );
    check(
      account,
      "This link has expired or was already used. Request a new link.",
      400,
    );
    if (restaurant)
      await q("delete from sessions where member_id=$1", [account.id]);
    else await q("delete from platform_sessions");
  });
}
