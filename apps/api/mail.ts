import nodemailer from "nodemailer";
import { z } from "zod";

export type Mail = { to: string; subject: string; text: string };
export type SendMail = (message: Mail) => Promise<void>;

export function setupMail(env = process.env) {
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
      "Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM in .env first.",
    );
    process.exitCode = 1;
  } else {
    try {
      await mail.verify();
      console.log(
        "SMTP connection and authentication verified. No message sent.",
      );
    } catch {
      console.error(
        "SMTP verification failed. Check host, port and credentials.",
      );
      process.exitCode = 1;
    }
  }
}
