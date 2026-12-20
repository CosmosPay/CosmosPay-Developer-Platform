/* OpenAPI registration for the dashboard's USDC bridge proxy routes (auto-loaded by
   src/lib/openapi/auto-load.ts via the /src/schemas/**\/openapi.ts glob).

   USDC out of Stellar to native USDC on the networks /api/cctp/routes lists: the source signs one
   Soroban transaction (the router's `exec`: the plan commission, the approval and the burn), and
   the bridge mints on the destination, taking its fee out of the mint. Stellar mainnet only.
   Nothing is stored: a transfer is followed by its Stellar transaction hash. */
import { errors, jsonCreated, jsonOk, registerRoutes, sessionSecurity } from "@/lib/openapi/route-helpers";
import { z } from "@/lib/openapi/zod";
import { cctpQuoteBodySchema, cctpSubmitBodySchema, cctpTransferBodySchema } from "@/schemas/cctp";

const tags = ["USDC bridge"];
const orgQuery = z.string().openapi({ param: { name: "org", in: "query" }, example: "org_123" });
const envQuery = z.enum(["dev", "prod"]).optional().openapi({ param: { name: "env", in: "query" }, example: "prod" });
const hashParam = z.object({ hash: z.string().openapi({ param: { name: "hash", in: "path" }, example: "3f1c0a9e5b7d2c4e6f8a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e" }) });
const jsonBody = (schema: z.ZodTypeAny) => ({ body: { content: { "application/json": { schema } }, required: true } });
const common = { 401: errors.unauthorized, 403: errors.forbidden, 500: errors.internalError };

const routesSchema = z
  .object({
    network: z.string().openapi({ example: "public" }),
    available: z.boolean().openapi({ example: true, description: "False on testnet: the bridge leaves Stellar mainnet only." }),
    token: z.object({
      code: z.string().openapi({ example: "USDC" }),
      issuer: z.string().openapi({ example: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" }),
      contract: z.string().openapi({ example: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75" }),
    }),
    domain: z.number().openapi({ example: 27 }),
    router: z.string().openapi({ example: "CBZV3HBP672BV7FF3ZILVT4CNPW3N5V2WTJ2LAGOAYW5R7L2D5SLUDFZ", description: "The router contract whose `exec` the transaction calls." }),
    tokenMessengerMinter: z.string().openapi({ example: "CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL" }),
    routes: z.array(z.object({
      chain: z.string().openapi({ example: "base" }),
      name: z.string().openapi({ example: "Base" }),
      domain: z.number().openapi({ example: 6 }),
      token: z.string().openapi({ example: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" }),
      recipient: z.enum(["evm", "solana"]).openapi({ example: "evm" }),
    })),
  })
  .openapi("CctpRoutes");

const quoteFields = {
  to: z.string().openapi({ example: "base" }),
  domain: z.number().openapi({ example: 6 }),
  amount: z.string().openapi({ example: "25" }),
  feeBps: z.number().openapi({ example: 65, description: "The plan's commission rate in basis points; 0 when none is charged." }),
  feeAmount: z.string().openapi({ example: "0.1625" }),
  amountBurned: z.string().openapi({ example: "24.8375" }),
  dust: z.string().openapi({ example: "0", description: "The seventh decimal, which stays in the account." }),
  maxFee: z.string().openapi({ example: "0.052514", description: "The most the bridge takes out of the burn on the destination." }),
  amountReceived: z.string().openapi({ example: "24.784986", description: "What is minted at worst." }),
  finality: z.string().openapi({ example: "fast" }),
  minFinalityThreshold: z.number().openapi({ example: 1000 }),
  recipientSetup: z.boolean().openapi({ example: false }),
  timeEstimateSeconds: z.number().openapi({ example: 60 }),
  minAmount: z.string().openapi({ example: "1" }),
  maxAmount: z.string().openapi({ example: "10000000" }),
};
const quoteSchema = z.object(quoteFields).openapi("CctpQuote");

const transferSchema = z
  .object({
    ...quoteFields,
    source: z.string().openapi({ example: "GCKFBEIYV2U22IO2BJ4KVJOIP7XPWQGQFKKWXR6DOSJBV7STMAQSMTGG" }),
    recipient: z.string().openapi({ example: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed" }),
    mintRecipient: z.string(),
    hookData: z.string(),
    feeWallet: z.string().nullable(),
    networkFee: z.string().openapi({ example: "0.0123456", description: "The network fee, in XLM." }),
    xdr: z.string().openapi({ description: "The unsigned transaction: one router `exec`." }),
    txHash: z.string().openapi({ description: "Its hash, which the status route reads it by." }),
    submitToken: z.string().openapi({ description: "Sent back with the signed transaction." }),
    expirationLedger: z.number(),
    expiresAt: z.string(),
  })
  .openapi("CctpTransfer", { description: "A USDC transfer out of Stellar, built and not stored." });

const submitResultSchema = z
  .object({
    hash: z.string(),
    status: z.enum(["SUCCESS", "FAILED", "PENDING", "ERROR"]).openapi({ example: "SUCCESS" }),
    ledger: z.number().nullable(),
    error: z.string().nullable(),
  })
  .openapi("CctpSubmitResult");

const statusSchema = z
  .object({
    hash: z.string(),
    status: z.enum(["pending", "attesting", "forwarding", "complete", "failed"]).openapi({ example: "complete" }),
    error: z.string().nullable(),
    to: z.string().nullable(),
    domain: z.number().nullable(),
    amountBurned: z.string().nullable(),
    fee: z.string().nullable(),
    amountReceived: z.string().nullable(),
    forwardTxHash: z.string().nullable(),
    destinationTxHash: z.string().nullable(),
    delayReason: z.string().nullable(),
  })
  .openapi("CctpTransferStatus");

registerRoutes([
  {
    method: "get",
    path: "/api/cctp/routes",
    tags,
    summary: "USDC bridge routes",
    description: "The networks USDC reaches from Stellar as native USDC. Empty with `available: false` in the sandbox.",
    security: sessionSecurity,
    request: { query: z.object({ org: orgQuery, env: envQuery }) },
    responses: { 200: jsonOk(routesSchema, "GetCctpRoutesResponse", "USDC bridge routes fetched successfully"), 400: errors.badRequest, ...common },
  },
  {
    method: "post",
    path: "/api/cctp/quote",
    tags,
    summary: "Quote a USDC transfer",
    description: "The commission, what is burned, the most the bridge takes and what arrives at worst. At least 1 USDC.",
    security: sessionSecurity,
    request: jsonBody(cctpQuoteBodySchema.openapi("CctpQuoteBody")),
    responses: { 200: jsonOk(quoteSchema, "QuoteCctpResponse", "USDC transfer quoted successfully"), 400: errors.badRequest, ...common },
  },
  {
    method: "post",
    path: "/api/cctp/transfers",
    tags,
    summary: "Create a USDC transfer",
    description:
      "Builds the unsigned Soroban transaction the source signs (one router `exec`) and its submit token. The source must trust and hold the USDC, and hold the XLM for the network fee. Nothing is stored. Needs `payments:create`.",
    security: sessionSecurity,
    request: jsonBody(cctpTransferBodySchema.openapi("CctpTransferBody")),
    responses: { 201: jsonCreated(transferSchema, "CreateCctpTransferResponse", "USDC transfer created successfully"), 400: errors.badRequest, ...common },
  },
  {
    method: "post",
    path: "/api/cctp/transfers/submit",
    tags,
    summary: "Submit a USDC transfer",
    description: "Sends the signed transaction with the submit token its create answered. Needs `payments:create`.",
    security: sessionSecurity,
    request: jsonBody(cctpSubmitBodySchema.openapi("CctpSubmitBody")),
    responses: { 200: jsonOk(submitResultSchema, "SubmitCctpTransferResponse", "USDC transfer submitted"), 400: errors.badRequest, ...common },
  },
  {
    method: "get",
    path: "/api/cctp/transfers/{hash}",
    tags,
    summary: "Get a USDC transfer",
    description: "How a transfer stands, by its Stellar transaction hash: burned, attested, minted.",
    security: sessionSecurity,
    request: { params: hashParam, query: z.object({ org: orgQuery, env: envQuery }) },
    responses: { 200: jsonOk(statusSchema, "GetCctpTransferResponse", "USDC transfer fetched successfully"), 404: errors.notFound, ...common },
  },
]);
