/* mailer.ts sends transactional email (organization invitations, the gateway's contact form, KYC
   terms links) over SMTP with nodemailer: SMTP_HOST/PORT/USER/PASS/SECURE, from SMTP_FROM. In
   production that is Cosmos's own send-only mail server on the same host (Postfix + OpenDKIM on
   127.0.0.1:587, SASL login, no STARTTLS on loopback), so there is no third-party sending quota.
   SMTP_FROM must be on the domain that server signs (DKIM).

   When SMTP_HOST or SMTP_FROM is missing, isMailConfigured() is false and sendMail() throws, so
   callers surface a clear "email isn't set up" error instead of silently failing. A failed send
   throws only `smtp failed: <code> <reply code>` (smtpError): the server's text can carry the
   recipient's address.

   nodemailer is imported dynamically so the project still builds (and runs for everything
   else) even before `npm install` has pulled the dependency in, and it's only loaded
   when a mail is actually sent. */
import { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE, SMTP_FROM } from "astro:env/server";
import { smtpError } from "@/lib/smtp-error";

/** True when an SMTP server and a from-address are set. */
export function isMailConfigured(): boolean {
  return Boolean(SMTP_FROM && SMTP_HOST);
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Where a reply goes, e.g. the visitor who wrote through the gateway's contact form. */
  replyTo?: string;
}

let transportPromise: Promise<any> | null = null;
async function getTransport(): Promise<any> {
  if (!SMTP_HOST) throw new Error("SMTP is not configured");
  if (!transportPromise) {
    // Resolved at runtime only (not bundled): the specifier is a variable + @vite-ignore so
    // the build never tries to resolve nodemailer. Install it (`npm install`) for SMTP to work.
    const pkg = "nodemailer";
    transportPromise = import(/* @vite-ignore */ pkg).then((mod: any) => {
      const nodemailer = mod.default ?? mod;
      return nodemailer.createTransport({
        host: SMTP_HOST,
        port: SMTP_PORT ?? 587,
        // 465 → implicit TLS (secure=true); 587 → plain, upgraded with STARTTLS when the
        // server offers it (secure=false).
        secure: SMTP_SECURE ?? false,
        auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
        // Fail fast instead of hanging the whole request when the server is down or the
        // port/secure combo is wrong. Without these, a stuck connection leaves the request
        // open until the proxy (Cloudflare ~100s) times out and returns a 502; with them,
        // sendMail() rejects in seconds.
        connectionTimeout: 10_000, // TCP connect
        greetingTimeout: 10_000,   // wait for the SMTP server greeting
        socketTimeout: 20_000,     // overall socket inactivity
      });
    });
  }
  return transportPromise;
}

export async function sendMail(msg: MailMessage): Promise<void> {
  if (!SMTP_FROM) throw new Error("Mail sender (SMTP_FROM) is not configured");
  if (!SMTP_HOST) throw new Error("No mail transport configured (set SMTP_HOST and SMTP_*)");
  const transport = await getTransport();
  try {
    await transport.sendMail({
      from: SMTP_FROM,
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      replyTo: msg.replyTo,
    });
  } catch (err) {
    throw smtpError(err);
  }
}
