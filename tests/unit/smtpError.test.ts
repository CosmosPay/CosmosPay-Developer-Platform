import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { smtpError } from "@/lib/smtp-error";

describe("smtpError", () => {
  it("keeps nodemailer's code and the numeric reply code, and no address", () => {
    const raw = Object.assign(new Error("Can't send mail - all recipients were rejected: 550 5.1.1 <ada@example.com>"), {
      code: "EENVELOPE",
      responseCode: 550,
      response: "550 5.1.1 <ada@example.com>: Recipient address rejected",
      rejected: ["ada@example.com"],
    });
    const safe = smtpError(raw);
    assert.equal(safe.message, "smtp failed: EENVELOPE 550");
    assert.equal(safe.cause, undefined);
    assert.doesNotMatch(String(safe.stack), /ada@example\.com/);
  });

  it("reads nothing but a plain code and an integer reply", () => {
    assert.equal(smtpError({ code: "<ada@example.com>", responseCode: "550 <ada@example.com>" }).message, "smtp failed: UNKNOWN -");
    assert.equal(smtpError({ code: "EAUTH", responseCode: 535.5 }).message, "smtp failed: EAUTH -");
    assert.equal(smtpError("connect ECONNREFUSED ada@example.com").message, "smtp failed: UNKNOWN -");
    assert.equal(smtpError(null).message, "smtp failed: UNKNOWN -");
  });

  it("keeps a connection failure's code", () => {
    const raw = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:587"), { code: "ESOCKET" });
    assert.equal(smtpError(raw).message, "smtp failed: ESOCKET -");
  });
});
