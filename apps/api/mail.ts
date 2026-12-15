import nodemailer from "nodemailer";
import { z } from "zod";

export type Mail = { to: string; subject: string; text: string };
export type SendMail = (message: Mail) => Promise<void>;

export class BrevoError extends Error {
  constructor(status: number) {
    super("Brevo request failed (HTTP " + status + ").");
  }
}

function brevo(key: string, from: string, request: typeof fetch) {
  async function call(path: "/senders" | "/smtp/email", body?: object) {
    const response = await request("https://api.brevo.com/v3" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "api-key": key,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: body && JSON.stringify(body),
    });
    // Provider error bodies can include recipient details.
    if (!response.ok) throw new BrevoError(response.status);
    return response.json();
  }
  const send: SendMail = async ({ to, subject, text }) => {
    const result = await call("/smtp/email", {
      sender: { name: "Tableleaf", email: from },
      to: [{ email: to }],
      subject,
      textContent: text,
    });
    if (!result?.messageId) throw new Error("Missing delivery receipt.");
  };
  async function verify() {
    const { senders } = await call("/senders");
    const active = z
      .array(z.object({ email: z.string(), active: z.boolean() }))
      .parse(senders)
      .some((s) => s.active && s.email.toLowerCase() === from.toLowerCase());
    if (!active) throw new Error("Sender is missing or inactive.");
    return true;
  }
  return { send, verify };
}

export function setupMail(env = process.env, request = fetch) {
  const key = env.BREVO_API_KEY?.trim();
  const sender = env.BREVO_FROM?.trim();
  if (key || sender) {
    if (!key || !sender || !z.email().safeParse(sender).success) return;
    return brevo(key, sender, request);
  }
  const host = env.SMTP_HOST?.trim(),
    user = env.SMTP_USER,
    pass = env.SMTP_PASS,
    from = env.SMTP_FROM?.trim();
  const port = Number(env.SMTP_PORT || 587);
  if (
    !host ||
    !user ||
    !pass ||
    !from ||
    !z.email().safeParse(from).success ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    return;
  const client = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const send: SendMail = async (message) => {
    await client.sendMail({ from, ...message });
  };
  return { send, verify: () => client.verify() };
}
if (import.meta.main) {
  const mail = setupMail();
  if (!mail) {
    console.error(
      "Configure BREVO_API_KEY and BREVO_FROM or complete the SMTP settings.",
    );
    process.exitCode = 1;
  } else {
    try {
      await mail.verify();
      console.log("Email provider verified. No message sent.");
    } catch (error) {
      console.error(
        error instanceof BrevoError
          ? error.message
          : "Email verification failed. Check the credentials and verified sender.",
      );
      process.exitCode = 1;
    }
  }
}
