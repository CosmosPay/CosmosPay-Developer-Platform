/* The Liquidity view's "USDC vault" tab (Production only): the USDC yield vault on Stellar mainnet
   (src/lib/yield-vault.ts). The dashboard calls the vault's contract itself, from the browser
   (src/lib/soroban-browser.ts): it reads the vault and an account's shares, builds `deposit` or
   `withdraw` for that account, the account signs it in its own wallet (or pastes a signed XDR) and
   the dashboard sends it to the network. Nothing is stored, here or on the Payments API. */
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, showToast } from "@/components/cosmos/shared";
import { IcCopy } from "@/components/cosmos/icons";
import { useT, fmt } from "@/lib/i18n/index";
import { DI } from "@/components/cosmos/dashboard/icons";
import { Field } from "@/components/cosmos/dashboard/components/Field";
import { FillRows } from "@/components/cosmos/dashboard/components/FillRows";
import { RowMenu } from "@/components/cosmos/dashboard/components/RowMenu";
import { TokenMark } from "@/components/cosmos/dashboard/components/TokenMark";
import { AddressLink, TxLink } from "@/components/cosmos/dashboard/components/AddressLink";
import { StellarWalletSign } from "@/components/cosmos/dashboard/components/WalletSign";
import { CopyBlock, CopyField } from "@/components/cosmos/dashboard/components/PayLinkDetail";
import { WalletSelect } from "@/components/cosmos/dashboard/components/OrgWallets";
import { useCopy } from "@/components/cosmos/hooks/useCopy";
import { YIELD_VAULT, fromStroops, minimumOut, sharePrice, sharesForAmount, toStroops, valueOfShares, type VaultState } from "@/lib/yield-vault";

type VaultKind = "deposit" | "withdraw";

/* The vault's page on the explorer (a contract, which the chain vocabulary's account links do not take). */
const VAULT_EXPLORER = `https://stellar.expert/explorer/public/contract/${YIELD_VAULT.contract}`;

/* The browser's Soroban client, loaded on first use (it brings the SDK's RPC client). */
const soroban = () => import("@/lib/soroban-browser");

export function YieldVaultPanel({ lq, orgId, canManage, canConnectWallets }: { lq: any; orgId: string; canManage: boolean; canConnectWallets: boolean }) {
  const t = useT();
  const v = lq.vault;
  const [, copy] = useCopy();
  const [account, setAccount] = useState("");
  const [state, setState] = useState<VaultState | null>(null);
  const [shares, setShares] = useState<bigint | null>(null);
  const [failed, setFailed] = useState(false);
  const [modal, setModal] = useState<VaultKind | null>(null);
  const req = useRef(0);

  const load = useCallback((acct: string) => {
    const id = ++req.current;
    setFailed(false);
    soroban()
      // An account the vault cannot read (not on the network yet) still shows the vault.
      .then((s) => Promise.all([s.readVaultState(), /^G[A-Z2-7]{55}$/.test(acct) ? s.readShares(acct).catch(() => null) : Promise.resolve(null)]))
      .then(([st, held]) => { if (id === req.current) { setState(st); setShares(held); } })
      .catch(() => { if (id === req.current) setFailed(true); });
  }, []);
  useEffect(() => { load(account); }, [account, load]);

  const held = shares ?? 0n;
  const usdc = (x: bigint) => `${fromStroops(x)} ${YIELD_VAULT.symbol}`;
  const actions = canManage && (
    <>
      <button type="button" className="btn btn-dark btn-sm" disabled={!account} onClick={() => setModal("deposit")}>{DI.plus} {v.deposit}</button>
      <button type="button" className="btn btn-outline-w btn-sm" disabled={!account || held <= 0n} onClick={() => setModal("withdraw")}>{v.withdraw}</button>
    </>
  );
  const menu = [
    ...(canManage ? [
      { key: "deposit", label: v.deposit, icon: DI.plus, onClick: () => setModal("deposit"), disabled: !account },
      { key: "withdraw", label: v.withdraw, icon: DI.download, onClick: () => setModal("withdraw"), disabled: !account || held <= 0n, hint: held <= 0n ? v.noShares : undefined },
    ] : []),
    { key: "explorer", label: lq.detail.viewExplorer, icon: DI.network, href: VAULT_EXPLORER, external: true },
    { key: "copy", label: v.copyContract, icon: <IcCopy />, onClick: () => copy(YIELD_VAULT.contract, t.toasts.copied) },
  ];

  return (
    <>
      {/* The lookup is the tab's filter row, with the tab's buttons at its end. */}
      <div className="fbar liq-lookup">
        <div className="fbar-filters" role="search" aria-label={t.dash.filters.label}>
          <WalletSelect orgId={orgId} chain="stellar" id="lq-vault-account" label={v.account} canConnect={canConnectWallets} value={account} onChange={setAccount} />
        </div>
        {actions && <div className="fbar-actions">{actions}</div>}
      </div>
      <div className="panel">
        <div className="t-scroll" tabIndex={0}><table className="tx"><thead><tr>
          <th>{v.head.vault}</th><th>{v.head.price}</th><th>{v.head.managed}</th><th>{v.head.shares}</th><th>{v.head.value}</th>
          <th><span className="sr-only">{t.dash.common.actions}</span></th>
        </tr></thead>
          <tbody>
            {state && (
              <tr>
                <td className="tid">
                  <span className="cell-mark"><TokenMark symbol={YIELD_VAULT.symbol} chain="stellar" chainName="Stellar" size={24} /><AddressLink chain="stellar" network="public" address={YIELD_VAULT.contract} label={v.title} explorer={VAULT_EXPLORER} /></span>
                </td>
                <td className="amt">{usdc(toStroops(sharePrice(state)) ?? 0n)}</td>
                <td className="amt">{usdc(state.totalAmount)}</td>
                <td className="amt">{shares === null ? "-" : fromStroops(held)}</td>
                <td className="amt">{shares === null ? "-" : usdc(valueOfShares(held, state))}</td>
                <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                  {canManage && <button type="button" className="icon-mini" title={v.deposit} aria-label={v.deposit} disabled={!account} onClick={() => setModal("deposit")}>{DI.plus}</button>}
                  {canManage && <button type="button" className="icon-mini" title={v.withdraw} aria-label={v.withdraw} disabled={!account || held <= 0n} onClick={() => setModal("withdraw")}>{DI.download}</button>}
                  <RowMenu label={fmt(t.dash.common.rowActions, { name: v.title })} items={menu} />
                </td>
              </tr>
            )}
            <FillRows n={state ? 0 : 1} cols={6} empty={failed ? v.error : undefined} />
          </tbody>
        </table></div>
      </div>
      {modal && state && (
        <VaultModal
          kind={modal} v={v} lq={lq} account={account} state={state} held={held}
          onClose={() => setModal(null)}
          onDone={() => load(account)}
        />
      )}
    </>
  );
}

/* Deposit or withdraw: the amount, then the transaction to sign, then its hash. */
function VaultModal({ kind, v, lq, account, state, held, onClose, onDone }: {
  kind: VaultKind; v: any; lq: any; account: string; state: VaultState; held: bigint; onClose: () => void; onDone: () => void;
}) {
  const d = lq.detail;
  const [amount, setAmount] = useState("");
  const [all, setAll] = useState(false);
  const [xdr, setXdr] = useState<string | null>(null);
  const [signed, setSigned] = useState("");
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const value = valueOfShares(held, state);
  const wanted = toStroops(amount);
  // Withdrawing everything burns every share; otherwise the shares that pay out the amount.
  const burn = kind === "withdraw" && wanted ? (all ? held : sharesForAmount(wanted, state, held)) : 0n;
  const over = kind === "withdraw" && !!wanted && !all && wanted > value;
  const minOut = burn ? minimumOut(burn, state) : 0n;
  const ready = !!wanted && !over && (kind === "deposit" || burn > 0n);

  const build = () => {
    if (!ready || busy || !wanted) return;
    setBusy(true);
    setError(null);
    soroban()
      .then((s) => (kind === "deposit" ? s.buildVaultDeposit(account, wanted) : s.buildVaultWithdraw(account, burn, minOut)))
      .then((x) => setXdr(x))
      .catch((err: unknown) => setError((err as Error | null)?.message || v.buildFailed))
      .finally(() => setBusy(false));
  };

  const send = (signedXdr: string) => {
    if (!signedXdr || busy) return;
    setBusy(true);
    setError(null);
    soroban()
      .then((s) => s.sendSigned(signedXdr))
      .then((h) => { setHash(h); showToast(v.confirmed); onDone(); })
      .catch((err: unknown) => setError((err as Error | null)?.message || v.sendFailed))
      .finally(() => setBusy(false));
  };

  const usdc = (x: bigint) => `${fromStroops(x)} ${YIELD_VAULT.symbol}`;
  const summary: [string, string][] = kind === "deposit"
    ? (wanted ? [[v.sharesAbout, fromStroops(state.totalAmount > 0n ? (wanted * state.totalSupply) / state.totalAmount : wanted)]] : [])
    : (burn ? [[v.sharesBurned, fromStroops(burn)], [v.minReceived, usdc(minOut)]] : []);

  return (
    <Modal onClose={onClose}>
      <div className="modal-body paylink-detail">
        <div className="modal-eyebrow">{v.title}</div>
        <h3>{kind === "deposit" ? v.depositTitle : v.withdrawTitle}</h3>

        {!xdr && (<>
          <Field
            label={v.amount} hint={over ? v.overHeld : (kind === "withdraw" ? fmt(v.available, { amount: usdc(value) }) : v.amountHint)}
            value={amount} onChange={(e: { target: { value: string } }) => { setAmount(e.target.value); setAll(false); }}
            placeholder="10" inputMode="decimal" autoFocus
          />
          {kind === "withdraw" && (
            <div className="paylink-actions">
              <button type="button" className="btn btn-soft btn-sm" disabled={held <= 0n} onClick={() => { setAmount(fromStroops(value)); setAll(true); }}>{v.max}</button>
            </div>
          )}
          <div className="paylink-fields">
            <CopyField label={v.account} value={account} />
            {summary.map(([k, x]) => <CopyField key={k} label={k} value={x} />)}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline-w" onClick={onClose}>{v.cancel}</button>
            <button type="button" className="btn btn-dark" disabled={!ready || busy} onClick={build}>{busy ? v.building : v.build}</button>
          </div>
        </>)}

        {xdr && !hash && (<>
          <StellarWalletSign xdr={xdr} network="public" signer={account} busy={busy} onSigned={send} />
          <CopyBlock label={d.xdr} value={xdr} />
          <div className="paylink-fields">
            <CopyField label={v.account} value={account} />
            <CopyField label={v.amount} value={kind === "deposit" ? usdc(wanted ?? 0n) : usdc(minOut)} />
            {summary.map(([k, x]) => <CopyField key={k} label={k} value={x} />)}
          </div>
          {/* Or a transaction signed in another wallet, pasted back. */}
          <div className="paylink-block">
            <div className="paylink-block-head"><label className="field-l" htmlFor="vault-signed">{d.submitTitle}</label></div>
            <textarea id="vault-signed" className="field" rows={4} value={signed} onChange={(e) => setSigned(e.target.value)} placeholder={d.submitPlaceholder} />
            <div className="modal-actions">
              <button className="btn btn-violet" disabled={!signed.trim() || busy} onClick={() => send(signed.trim())}>{busy ? d.submitting : d.submit}</button>
            </div>
          </div>
        </>)}

        {hash && (
          <div className="paylink-fields">
            <CopyField label={v.status} value={v.confirmed} />
            <div className="fld"><span className="field-l">{v.txHash}</span><TxLink chain="stellar" network="public" hash={hash} label={v.txHash} /></div>
          </div>
        )}

        {error && <p className="field-err" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
