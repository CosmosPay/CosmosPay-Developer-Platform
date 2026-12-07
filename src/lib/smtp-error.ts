/* What may leave the mailer when a send fails. nodemailer's message and the SMTP server's
   `response` can carry the recipient's address ("550 5.1.1 <someone@example.com>: ..."), and the
   callers log what they catch (the contact form does), so only nodemailer's error code and the
   numeric SMTP reply code survive, and the original error is not kept as `cause`. Pure, so the
   unit tests reach it without the `astro:env` the mailer reads. */
export function smtpError(error: unknown): Error {
  const { code, responseCode } = (typeof error === "object" && error !== null ? error : {}) as {
    code?: unknown;
    responseCode?: unknown;
  };
  const safeCode = typeof code === "string" && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : "UNKNOWN";
  const safeReply = typeof responseCode === "number" && Number.isInteger(responseCode) ? String(responseCode) : "-";
  return new Error(`smtp failed: ${safeCode} ${safeReply}`);
}
