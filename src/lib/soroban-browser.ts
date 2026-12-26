/* Soroban calls made from the browser, for the contracts the dashboard invokes itself (the USDC
   yield vault, src/lib/yield-vault.ts). Reads only simulate, so nothing is signed or sent. A write
   is built for its signer's account, simulated and assembled by the RPC (the footprint, the
   authorization the source account gives and the resource fee), signed in the person's own wallet
   (WalletSign), then sent and followed until a ledger takes it. Load it lazily: it pulls the
   Stellar SDK's RPC client. */
import "@/lib/zk/buffer-global";
import { Account, Address, BASE_FEE, Contract, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { MAINNET_RPC_URL, YIELD_VAULT, type VaultState } from "@/lib/yield-vault";

const PASSPHRASE = Networks.PUBLIC;
/* Any account can be a simulation's source: it checks no sequence and no signature (USDC's issuer). */
const READER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const TIMEOUT_SECONDS = 180;
const POLL_MS = 2000;
const POLL_TRIES = 45;

let server: rpc.Server | null = null;
const rpcServer = () => (server ??= new rpc.Server(MAINNET_RPC_URL));

/* The first line of a simulation's error, short enough to show. */
const firstLine = (e: string) => (e.split("\n")[0] || e).trim().slice(0, 240);

/* The result code of a refused or failed transaction ("txFailed", "txBadSeq"...), when readable. */
function resultCode(r: unknown): string | undefined {
  try {
    return (r as { result(): { switch(): { name: string } } }).result().switch().name;
  } catch {
    return undefined;
  }
}

async function read(contract: string, method: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(READER, "0"), { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(0)
    .build();
  const sim = await rpcServer().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(firstLine(sim.error));
  if (!sim.result) throw new Error(`${method} answered nothing`);
  return scValToNative(sim.result.retval);
}

/* What the vault manages (idle plus lent) and its shares in circulation. */
export async function readVaultState(): Promise<VaultState> {
  const [funds, supply] = await Promise.all([
    read(YIELD_VAULT.contract, "fetch_total_managed_funds") as Promise<{ asset: string; total_amount: bigint }[]>,
    read(YIELD_VAULT.contract, "total_supply") as Promise<bigint>,
  ]);
  const usdc = funds.find((f) => f.asset === YIELD_VAULT.asset);
  return { totalAmount: BigInt(usdc?.total_amount ?? 0n), totalSupply: BigInt(supply) };
}

/* The vault shares an account holds. */
export async function readShares(account: string): Promise<bigint> {
  return BigInt((await read(YIELD_VAULT.contract, "balance", new Address(account).toScVal())) as bigint);
}

/* The inclusion fee to offer: twice the recent 99th percentile of Soroban fees, so a surge does
   not leave the transaction waiting until it lapses. */
async function inclusionFee(): Promise<string> {
  try {
    const stats = await rpcServer().getFeeStats();
    const p99 = Number(stats.sorobanInclusionFee.p99);
    return String(Math.max(Number(BASE_FEE), Number.isFinite(p99) ? p99 * 2 : 0));
  } catch {
    return String(Number(BASE_FEE) * 100);
  }
}

/* Builds, simulates and assembles one contract call for `source` to sign: the base64 envelope. */
async function buildInvoke(source: string, contract: string, method: string, args: xdr.ScVal[]): Promise<string> {
  const s = rpcServer();
  const [account, fee] = await Promise.all([s.getAccount(source), inclusionFee()]);
  const tx = new TransactionBuilder(account, { fee, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(TIMEOUT_SECONDS)
    .build();
  const sim = await s.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(firstLine(sim.error));
  if (rpc.Api.isSimulationRestore(sim)) throw new Error("Part of the contract's state is archived and must be restored first.");
  return rpc.assembleTransaction(tx, sim).build().toXDR();
}

const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
const i128Vec = (v: bigint) => xdr.ScVal.scvVec([i128(v)]);

/* The vault's `deposit(amounts_desired, amounts_min, from, invest)`: `amount` of USDC in, put to
   work at once (`invest`), for the shares the vault mints. One asset, so the minimum is the
   amount itself. */
export function buildVaultDeposit(source: string, amount: bigint): Promise<string> {
  return buildInvoke(source, YIELD_VAULT.contract, "deposit", [i128Vec(amount), i128Vec(amount), new Address(source).toScVal(), xdr.ScVal.scvBool(true)]);
}

/* The vault's `withdraw(withdraw_shares, min_amounts_out, from)`: `shares` burned for at least
   `minOut` of USDC. */
export function buildVaultWithdraw(source: string, shares: bigint, minOut: bigint): Promise<string> {
  return buildInvoke(source, YIELD_VAULT.contract, "withdraw", [i128(shares), i128Vec(minOut), new Address(source).toScVal()]);
}

/* Sends a signed envelope and waits for a ledger: the hash once it succeeded, else an error with
   what the network said. */
export async function sendSigned(signedXdr: string): Promise<string> {
  const s = rpcServer();
  const tx = TransactionBuilder.fromXDR(signedXdr, PASSPHRASE);
  const sent = await s.sendTransaction(tx);
  // DUPLICATE: the network already has it, so it is followed like a fresh one.
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new Error(resultCode(sent.errorResult) || sent.status);
  }
  for (let i = 0; i < POLL_TRIES; i++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const got = await s.getTransaction(sent.hash);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
    if (got.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(resultCode(got.resultXdr) || "FAILED");
    }
  }
  throw new Error(`No ledger took ${sent.hash} yet`);
}
