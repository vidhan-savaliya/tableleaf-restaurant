import nodemailer from "nodemailer";
import { z } from "zod";

export type Mail = { to: string; subject: string; text: string };
export type SendMail = (message: Mail) => Promise<void>;

export class MailProviderError extends Error {
  constructor(provider: "Mailjet" | "Brevo", status: number) {
    super(provider + " request failed (HTTP " + status + ").");
  }
}

function mailjet(
  key: string,
  secret: string,
  from: string,
  request: typeof fetch,
) {
  const auth = Buffer.from(key + ":" + secret).toString("base64");
  async function submit({ to, subject, text }: Mail, sandbox: boolean) {
    const response = await request("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        Authorization: "Basic " + auth,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        SandboxMode: sandbox,
        Messages: [
          {
            From: { Email: from, Name: "Tableleaf" },
            To: [{ Email: to }],
            Subject: subject,
            TextPart: text,
            TrackClicks: "disabled",
            TrackOpens: "disabled",
          },
        ],
      }),
    });
    // Mailjet also reports failures per message, even on a successful HTTP request.
    if (!response.ok) throw new MailProviderError("Mailjet", response.status);
    const result = await response.json();
    const receipt = result?.Messages?.[0];
    if (
      receipt?.Status !== "success" ||
      (!sandbox && !receipt.To?.[0]?.MessageID && !receipt.To?.[0]?.MessageUUID)
    )
      throw new Error("Mailjet did not accept the message.");
  }
  const send: SendMail = (message) => submit(message, false);
  async function verify() {
    await submit(
      { to: from, subject: "Tableleaf verification", text: "Sender check" },
      true,
    );
    return true;
  }
  return { send, verify };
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
    if (!response.ok) throw new MailProviderError("Brevo", response.status);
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
  const apiKey = env.MAILJET_API_KEY?.trim();
  const secret = env.MAILJET_SECRET_KEY?.trim();
  const address = env.MAILJET_FROM?.trim();
  if (apiKey || secret || address) {
    if (!apiKey || !secret || !address || !z.email().safeParse(address).success)
      return;
    return mailjet(apiKey, secret, address, request);
  }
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
    console.error("Complete the Mailjet, Brevo or SMTP settings.");
    process.exitCode = 1;
  } else {
    try {
      await mail.verify();
      console.log("Email provider verified. No message sent.");
    } catch (error) {
      console.error(
        error instanceof MailProviderError
          ? error.message
          : "Email verification failed. Check the credentials and verified sender.",
      );
      process.exitCode = 1;
    }
  }
}
