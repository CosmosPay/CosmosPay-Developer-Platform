/* Request bodies of the dashboard's USDC bridge routes (src/pages/api/cctp). The Payments API checks
   the rest (the route, the source's USDC and XLM, the bridge's limits and fee, an EVM recipient's
   checksum); this layer refuses what is malformed before a round trip. `z` comes from
   @/lib/openapi/zod so they can be documented. */
import { z } from "@/lib/openapi/zod";
import { ADDRESS_MESSAGES, ADDRESS_PATTERNS } from "@/lib/chains";
import { cosmosEnvSchema } from "@/schemas/payment-intents";

/* USDC on Stellar: a positive decimal, at most 7 places (the bridge carries 6). */
const amount = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,7})?$/, "amount must be a positive number with at most 7 decimals")
  .refine((v) => Number(v) > 0, "amount must be greater than zero");
const destination = z.string().trim().regex(/^[a-z0-9]{2,20}$/, "to must be a network id from /v1/cctp/routes");
const stellarAccount = z.string().trim().regex(ADDRESS_PATTERNS.stellar, ADDRESS_MESSAGES.stellar);
/* An EVM address or a Solana wallet address; the route decides which one it takes. */
const recipient = z
  .string()
  .trim()
  .regex(/^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/, "recipient must be an EVM address (0x + 40 hex) or a Solana wallet address");
const usdc = z.string().trim().regex(/^\d+(\.\d{1,7})?$/, "maxFee must be a decimal with at most 7 places");

export const cctpQuoteBodySchema = z.object({
  org: z.string().trim().min(1).max(64),
  environment: cosmosEnvSchema,
  to: destination,
  amount,
  recipient: recipient.optional(),
  source: stellarAccount.optional(),
});

export const cctpTransferBodySchema = z.object({
  org: z.string().trim().min(1).max(64),
  environment: cosmosEnvSchema,
  source: stellarAccount,
  to: destination,
  recipient,
  amount,
  maxFee: usdc.optional(),
});

export const cctpSubmitBodySchema = z.object({
  org: z.string().trim().min(1).max(64),
  environment: cosmosEnvSchema,
  xdr: z.string().trim().min(16).max(20000),
  submitToken: z.string().trim().min(8).max(4000),
});
