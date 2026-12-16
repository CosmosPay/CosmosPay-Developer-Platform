/* Auth (wallet apps): the pieces the apps' list (views/WalletAppsView.tsx) and one app's own view
   (views/WalletAppRecordView.tsx) share: the sign-in methods' marks, an app's mark and state, the
   form that creates or changes one in steps, the confirmation that deletes one, which says what
   goes with it (an isolated app's accounts and the cloud backups of their wallets) and what stays
   (the wallets on the users' devices, a shared app's Cosmos Pay Wallets), and the dialogs of an
   app's own view: Cosmos Pay's review of a shared app (product owner, 2026-12-06: shared apps
   need our approval first), its optional own Google or GitHub OAuth client and the rotation of its
   signing key (each app has keys of its own). */
import { useState } from "react";
import { Modal, IcCheck, IcCopy, showToast, copyText } from "@/components/cosmos/shared";
import { useT, fmt } from "@/lib/i18n/index";
import { walletApps as waApi } from "@/lib/api-client";
import { API_BASE } from "@/lib/payments/urls";
import { DI } from "@/components/cosmos/dashboard/icons";
import { Field } from "@/components/cosmos/dashboard/components/Field";
import { FormSteps, FormStep, FormStepsFooter, useFormSteps } from "@/components/cosmos/dashboard/components/FormSteps";
import { ConfirmModal } from "@/components/cosmos/ui/ConfirmModal";
import { StatusIcon } from "@/components/cosmos/dashboard/components/StatusIcon";
import { Pill } from "@/components/cosmos/dashboard/components/Pill";
import { fmtDateTime } from "@/components/cosmos/dashboard/helpers";
import { NetworkMark } from "@/components/cosmos/dashboard/components/OrgWallets";
import { PAYMENT_NETWORK_NAMES } from "@/lib/chains";
import {
  WALLET_APP_CHAINS, WALLET_APP_CHAINS_BY_NAME, WALLET_APP_MAX_ORIGINS, WALLET_APP_MAX_PER_ORG, WALLET_APP_MAX_RETURN_URLS, WALLET_APP_METHODS, WALLET_APP_MODES, WALLET_APP_NAME_MAX,
  WALLET_APP_OAUTH_CLIENT_ID_MAX, WALLET_APP_OAUTH_CLIENT_SECRET_MAX, WALLET_APP_REVIEW_REQUEST_MAX, WALLET_APP_REVIEW_REQUEST_MIN, originProblem, walletAppChainsFor,
} from "@/schemas/wallet-apps";

/* The app's own key set. The server answers it as `jwksUrl`; an older answer without it gets the
   same address. */
export const jwksOf = (app) => app.jwksUrl || `${API_BASE}/v1/wallet-apps/jwks/${app.id}`;
export const networkOf = (env) => (env === "prod" ? "public" : "testnet");

/* Where an app stands for its users: a shared app Cosmos Pay has not approved shows its review
   (nobody can sign in to it), anything else its status. */
export function appState(app) {
  if (app.mode === "shared" && app.review && app.review.status !== "approved") return app.review.status;
  return app.status;
}
const STATE_PILL = {
  active: ["ok", "ok"],
  disabled: ["ref", "off"],
  pending: ["pend", "wait"],
  rejected: ["fail", "fail"],
};
export const stateTone = (state) => (STATE_PILL[state] || STATE_PILL.disabled)[1];
export const stateLabel = (w, state) => (state === "pending" || state === "rejected" ? w.reviews[state] : w.statuses[state]);
export function AppStatePill({ w, app }) {
  const state = appState(app);
  const [st, tone] = STATE_PILL[state] || STATE_PILL.disabled;
  return <Pill st={st} tone={tone} label={stateLabel(w, state)} />;
}

/* A refusal in the reader's words for the calls of an app's own view: the deployment cannot do
   it yet (503), the sign-in provider failed (502), or a plain failure. `code` is the Payments
   API's status, which the platform passes on. */
const upstreamOf = (e) => Number((e && e.code) || (e && e.status) || 0);

/* The marks of the sign-in methods, drawn in currentColor (Simple Icons' glyphs, CC0, for the brands). */
export const METHOD_ICON = {
  google: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.19-1.79 4.13-1.15 1.15-2.94 2.4-6.05 2.4-4.83 0-8.6-3.89-8.6-8.72s3.77-8.72 8.6-8.72c2.6 0 4.51 1.03 5.91 2.35l2.31-2.31C18.75 1.44 16.13 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.26-1.17 8.37-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05H12.48z" /></svg>,
  github: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" /></svg>,
  email: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 6 8.5-6" /></svg>,
  x: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 1.2h3.7l-8 9.2L24 22.8h-7.4l-5.8-7.6-6.6 7.6H.5L9 13 0 1.2h7.6l5.2 6.9 6.1-6.9zm-1.3 19.4h2L6.5 3.2H4.3l13.3 17.4z" /></svg>,
  discord: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.5 9.1-.3 13.7.1 18.2a19.9 19.9 0 0 0 6 3l1.3-2a13 13 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.8zM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" /></svg>,
};

export const copyValue = (t, value) => copyText(value).then(() => showToast(t.toasts.copied)).catch(() => {});

/** A refusal in the reader's words: the server's limit, a refused origin or URL, or a plain failure. */
export function failure(w, e) {
  if (e && e.status === 409) return fmt(w.toasts.limit, { n: WALLET_APP_MAX_PER_ORG });
  if (e && e.status === 400) return w.toasts.refused;
  return w.toasts.saveError;
}

/* The app's logo, or its initial on a square. */
export function AppMark({ app }) {
  return app.logoUrl
    ? <img className="wa-mark" src={app.logoUrl} alt="" width={28} height={28} loading="lazy" />
    : <span className="wa-mark wa-mark-l" aria-hidden="true">{(app.name || "?").trim().charAt(0).toUpperCase()}</span>;
}

export function MethodChips({ w, methods }) {
  return (
    <span className="wa-chips">
      {WALLET_APP_METHODS.filter((m) => (methods || []).includes(m)).map((m) => (
        <span key={m} className="wa-chip" title={w.methods[m]}>{METHOD_ICON[m]}<span className="sr-only">{w.methods[m]}</span></span>
      ))}
    </span>
  );
}

/* The networks an app's users hold wallets on, by name (none first for being ours). An answer
   from before networks existed means Stellar, as the server reads it. */
export const chainsOf = (app) => (app.chains && app.chains.length ? app.chains : ["stellar"]);
export const networkName = (c) => PAYMENT_NETWORK_NAMES[c] || c;
/* In a table an isolated app may hold dozens of networks: `max` marks, then how many more, every
   name in the title and for assistive tech. */
export function ChainChips({ chains, max = 0 }) {
  const list = WALLET_APP_CHAINS_BY_NAME.filter((c) => (chains || []).includes(c));
  const shown = max > 0 && list.length > max ? list.slice(0, max - 1) : list;
  const rest = list.length - shown.length;
  return (
    <span className="wa-chips" title={rest ? list.map(networkName).join(", ") : undefined}>
      {shown.map((c) => (
        <span key={c} className="wa-net" title={rest ? undefined : networkName(c)}><NetworkMark chain={c} size={22} /><span className="sr-only">{networkName(c)}</span></span>
      ))}
      {rest > 0 && (<>
        <span className="wa-chip wa-chip-n" aria-hidden="true">+{rest}</span>
        <span className="sr-only">{list.slice(shown.length).map(networkName).join(", ")}</span>
      </>)}
    </span>
  );
}

/* The file the logo's domain serves so the sign-in code email shows the logo: the community
   server reads it at the logo's origin when the app is saved with that logo. Null for a logo
   that cannot have one (not an https URL). */
export const LOGO_PROOF_PATH = "/.well-known/cosmos-pay.json";
export function logoProofOf(app: { id: string; logoUrl: string | null }) {
  let url: URL;
  try { url = new URL(app.logoUrl || ""); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return { url: `${url.origin}${LOGO_PROOF_PATH}`, body: JSON.stringify({ walletApps: [app.id] }) };
}

export function CopyRow({ t, label, value }) {
  return (
    <div className="wa-copy">
      <span className="pf-k">{label}</span>
      <code>{value}</code>
      <button type="button" className="copy-mini" title={t.ui.copyToClipboard} aria-label={`${t.ui.copyToClipboard}: ${label}`} onClick={() => copyValue(t, value)}><IcCopy /></button>
    </div>
  );
}

/* A list of origins or URLs typed one at a time, each checked as it is added. */
function ListField({ label, hint, items, onChange, max, check, placeholder, w }) {
  const [draft, setDraft] = useState("");
  const value = draft.trim();
  const problem = value ? check(value) : null;
  const add = () => {
    if (!value || problem || items.includes(value) || items.length >= max) return;
    onChange([...items, value]);
    setDraft("");
  };
  return (
    <div className="fld">
      <span className="field-l">{label}</span>
      <div className="wa-list-add">
        <input className="field" value={draft} placeholder={placeholder} aria-label={label} aria-invalid={problem ? true : undefined}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn btn-soft btn-sm" onClick={add} disabled={!value || !!problem || items.length >= max}>{DI.plus} {w.modal.add}</button>
      </div>
      {problem && <p className="field-err" role="alert">{problem}</p>}
      {hint && <p className="field-help">{hint}</p>}
      {items.length > 0 && (
        <ul className="wa-list">
          {items.map((x) => (
            <li key={x}><code>{x}</code>
              <button type="button" className="icon-mini danger" aria-label={fmt(w.modal.remove, { item: x })} title={fmt(w.modal.remove, { item: x })} onClick={() => onChange(items.filter((y) => y !== x))}>{DI.trash}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* Creates an app in five steps, or (`app`) changes one in the same steps minus the wallet, which
   is fixed at creation. Its networks change any time: a network taken away keeps its users'
   wallets, which the app stops receiving. */
export function AppFormModal({ w, orgId, app = null, onClose, onSaved }) {
  const m = w.modal;
  const names = app
    ? [m.steps.app, m.steps.networks, m.steps.methods, m.steps.domains]
    : [m.steps.app, m.steps.wallet, m.steps.networks, m.steps.methods, m.steps.domains];
  const steps = useFormSteps(names.length);
  const [name, setName] = useState(app ? app.name : "");
  const [logoUrl, setLogoUrl] = useState(app && app.logoUrl ? app.logoUrl : "");
  const [mode, setMode] = useState(app ? app.mode : "isolated");
  const [methods, setMethods] = useState(app ? app.methods : ["google", "email"]);
  // Every network the mode allows until the person narrows it (a shared app: the four its wallet holds).
  const [chains, setChains] = useState(app ? chainsOf(app) : [...WALLET_APP_CHAINS]);
  const [netQuery, setNetQuery] = useState("");
  const [origins, setOrigins] = useState(app ? app.allowedOrigins : []);
  const [returnUrls, setReturnUrls] = useState(app ? app.returnUrls : []);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  const which = names[steps.step];
  const offered = walletAppChainsFor(mode);
  const picked = offered.filter((c) => chains.includes(c));
  const nameOk = name.trim().length > 0 && name.trim().length <= WALLET_APP_NAME_MAX;
  const logoOk = !logoUrl.trim() || /^https:\/\/\S+$/i.test(logoUrl.trim());
  // A shared app tells Cosmos Pay what it is: it is approved before anyone can sign in.
  const askReview = !app && mode === "shared";
  const reasonLen = reason.trim().length;
  const reasonOk = !askReview || (reasonLen >= WALLET_APP_REVIEW_REQUEST_MIN && reasonLen <= WALLET_APP_REVIEW_REQUEST_MAX);
  const stepOk = {
    [m.steps.app]: nameOk && logoOk,
    [m.steps.wallet]: WALLET_APP_MODES.includes(mode) && reasonOk,
    [m.steps.networks]: picked.length > 0,
    [m.steps.methods]: methods.length > 0,
    [m.steps.domains]: origins.length > 0,
  };
  const dropped = app ? WALLET_APP_CHAINS_BY_NAME.filter((c) => chainsOf(app).includes(c) && !chains.includes(c)) : [];
  const q = netQuery.trim().toLowerCase();
  const shownNets = q ? offered.filter((c) => c.includes(q) || networkName(c).toLowerCase().includes(q)) : offered;
  const originCheck = (v) => {
    const p = originProblem(v);
    if (p === "invalid") return m.originInvalid;
    if (p === "insecure") return m.originInsecure;
    if (p === "notOrigin") { try { return fmt(m.originNotOrigin, { origin: new URL(v).origin }); } catch { return m.originInvalid; } }
    return null;
  };
  const urlCheck = (v) => { try { const u = new URL(v); return /^(javascript|data|file):$/i.test(u.protocol) ? m.urlInvalid : null; } catch { return m.urlInvalid; } };
  const toggle = (k) => setMethods((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
  const toggleChain = (c) => setChains((v) => (v.includes(c) ? v.filter((x) => x !== c) : [...v, c]));
  const pickShown = (on) => setChains((v) => (on ? [...new Set([...v, ...shownNets])] : v.filter((x) => !shownNets.includes(x))));

  const submit = () => {
    if (busy || !Object.values(stepOk).every(Boolean)) return;
    setBusy(true);
    setProblem(null);
    const body = {
      name: name.trim(),
      ...(logoUrl.trim() ? { logoUrl: logoUrl.trim() } : {}),
      methods: WALLET_APP_METHODS.filter((k) => methods.includes(k)),
      chains: WALLET_APP_CHAINS.filter((c) => picked.includes(c)),
      allowedOrigins: origins,
      returnUrls,
      ...(app ? {} : { mode }),
      ...(askReview ? { reviewRequest: reason.trim() } : {}),
    };
    (app ? waApi.update(app.id, orgId, body) : waApi.create(orgId, body))
      .then((saved) => onSaved(saved))
      .catch((e) => setProblem(failure(w, e)))
      .finally(() => setBusy(false));
  };

  return (
    <Modal onClose={onClose} label={app ? m.editTitle : m.title}>
      <div className="modal-body wa-form">
        <div className="modal-eyebrow">{m.eyebrow}</div>
        <h3>{app ? m.editTitle : m.title}</h3>
        <FormSteps names={names} steps={steps} />
        {app && app.review && app.review.status === "approved" && <Notice title={w.review.changedWarn} />}
        <FormStep steps={steps}>
          {which === m.steps.app && (<>
            <Field label={m.name} value={name} onChange={(e) => setName(e.target.value)} placeholder={m.namePlaceholder} maxLength={WALLET_APP_NAME_MAX} hint={m.nameHint} autoFocus />
            <Field label={m.logo} value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://acme.example/logo.png" hint={m.logoHint} aria-invalid={logoOk ? undefined : true} />
            {!logoOk && <p className="field-err" role="alert">{m.logoInvalid}</p>}
          </>)}
          {which === m.steps.wallet && (
            <div className="fld">
              <span className="field-l" id="wa-mode-l">{m.mode}</span>
              <div className="zka-choices wa-choices" role="radiogroup" aria-labelledby="wa-mode-l">
                {WALLET_APP_MODES.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={mode === k} className={`zka-choice${mode === k ? " on" : ""}`} onClick={() => setMode(k)}>
                    <span className="zka-choice-mark" aria-hidden="true">{mode === k && <IcCheck />}</span>
                    <span>
                      <b>{w.modes[k]}{k === "shared" && <span className="wa-soon">{m.soon}</span>}</b>
                      <span className="zka-choice-d">{w.modeDesc[k]}</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="field-help">{m.modeFixed}</p>
              {askReview && (<>
                <Notice title={m.reviewNotice} />
                <TextArea
                  label={m.reason} value={reason} onChange={setReason} placeholder={m.reasonPlaceholder}
                  maxLength={WALLET_APP_REVIEW_REQUEST_MAX}
                  hint={`${fmt(m.reasonHint, { min: WALLET_APP_REVIEW_REQUEST_MIN, max: WALLET_APP_REVIEW_REQUEST_MAX })} ${fmt(m.reasonCount, { n: reasonLen, max: WALLET_APP_REVIEW_REQUEST_MAX })}`}
                />
              </>)}
            </div>
          )}
          {which === m.steps.networks && (
            <div className="fld" role="group" aria-labelledby="wa-nets-l">
              <span className="field-l" id="wa-nets-l">{m.chains}</span>
              {offered.length > 6 && (
                <div className="wa-nets-tools">
                  <div className="fbar-search">
                    {DI.search}
                    <input type="search" className="field" value={netQuery} onChange={(e) => setNetQuery(e.target.value)} placeholder={m.chainsSearch} aria-label={m.chainsSearch} />
                  </div>
                  <span className="wa-nets-n" aria-live="polite">{fmt(m.chainsCount, { n: picked.length, total: offered.length })}</span>
                  <button type="button" className="btn btn-outline-w btn-sm" onClick={() => pickShown(true)} disabled={shownNets.every((c) => chains.includes(c))}>{m.chainsAll}</button>
                  <button type="button" className="btn btn-outline-w btn-sm" onClick={() => pickShown(false)} disabled={!shownNets.some((c) => chains.includes(c))}>{m.chainsNone}</button>
                </div>
              )}
              <div className={`chk-list wa-methods${offered.length > 6 ? " wa-nets" : ""}`}>{shownNets.map((c) => (
                <label key={c} className={`chk${chains.includes(c) ? " on" : ""}`}>
                  <input type="checkbox" checked={chains.includes(c)} onChange={() => toggleChain(c)} />
                  <span className="chk-box">{chains.includes(c) && <IcCheck />}</span>
                  <span className="wa-chip-l"><NetworkMark chain={c} size={20} />{networkName(c)}</span>
                </label>
              ))}</div>
              <p className="field-help">{mode === "shared" ? m.chainsHintShared : m.chainsHint}</p>
              {dropped.length > 0 && <Notice title={fmt(m.chainsDropped, { networks: dropped.map(networkName).join(", ") })} />}
            </div>
          )}
          {which === m.steps.methods && (
            <div className="fld">
              <span className="field-l">{m.methods}</span>
              <div className="chk-list wa-methods">{WALLET_APP_METHODS.map((k) => (
                <label key={k} className={`chk${methods.includes(k) ? " on" : ""}`}>
                  <input type="checkbox" checked={methods.includes(k)} onChange={() => toggle(k)} />
                  <span className="chk-box">{methods.includes(k) && <IcCheck />}</span>
                  <span className="wa-chip-l">{METHOD_ICON[k]}{w.methods[k]}</span>
                </label>
              ))}</div>
              <p className="field-help">{m.methodsHint}</p>
            </div>
          )}
          {which === m.steps.domains && (<>
            <ListField w={w} label={m.origins} hint={m.originsHint} items={origins} onChange={setOrigins} max={WALLET_APP_MAX_ORIGINS} check={originCheck} placeholder="https://app.acme.example" />
            <ListField w={w} label={m.returnUrls} hint={m.returnUrlsHint} items={returnUrls} onChange={setReturnUrls} max={WALLET_APP_MAX_RETURN_URLS} check={urlCheck} placeholder="https://app.acme.example/auth/done" />
          </>)}
        </FormStep>
        {problem && <p className="field-err" role="alert">{problem}</p>}
        <FormStepsFooter
          steps={steps} canNext={!!stepOk[which]} onCancel={onClose}
          submitLabel={busy ? (app ? m.saving : m.creating) : (app ? m.save : m.create)} onSubmit={submit} busy={busy}
          submitDisabled={!Object.values(stepOk).every(Boolean)}
        />
      </div>
    </Modal>
  );
}

/* What deleting takes and what it leaves, as the confirmation's body: one app (its mode decides
   what happens to its users) or several. */
export function DeleteWarning({ w, mode = "isolated", many = false }) {
  const d = w.deleteWarn;
  return (
    <span className="wa-cfm">
      <span>{many ? d.bulkSignIn : d.signIn}</span>
      <span>{many ? d.bulkUsers : mode === "shared" ? d.shared : d.isolated}</span>
      <span>{d.final}</span>
    </span>
  );
}

/* Deleting one app, asked first as every delete is. */
export function DeleteAppConfirm({ w, app, orgId, onDeleted, onClose }) {
  const t = useT();
  const remove = () => waApi.remove(app.id, orgId)
    .then(() => { showToast(fmt(w.toasts.deleted, { name: app.name })); onDeleted(app.id); })
    .catch(() => showToast(w.toasts.deleteError, "error"));
  return (
    <ConfirmModal
      title={fmt(w.deleteTitle, { name: app.name })}
      body={<DeleteWarning w={w} mode={app.mode} />}
      confirmLabel={w.delete} cancelLabel={t.dash.common.cancel}
      onConfirm={remove} onClose={onClose}
    />
  );
}

/* A warning or a decision is a component, never a paragraph: the mark, then what to know. */
export function Notice({ title, children = null, tone = "info" }) {
  return (
    <div className={`zka-exists wa-notice ${tone}`} role="note">
      <div className="zka-exists-head">
        {tone === "fail"
          ? <StatusIcon tone="fail" size={18} />
          : tone === "wait"
            ? <StatusIcon tone="wait" size={18} />
            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 7.5v5.5M12 16.4v.1" /></svg>}
        <b>{title}</b>
      </div>
      {children}
    </div>
  );
}

/* A labelled multi-line field, as Field is for one line. */
export function TextArea({ label, value, onChange, hint = null, ...p }) {
  const id = `wa-ta-${String(label).length}-${String(hint || "").length}`;
  return (
    <div className="fld">
      <label className="field-l" htmlFor={id}>{label}</label>
      <textarea id={id} className="field" rows={4} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-help` : undefined} {...p} />
      {hint && <p className="field-help" id={`${id}-help`}>{hint}</p>}
    </div>
  );
}

/* Cosmos Pay's review of a shared app, on its own view: where it stands, what was asked and the
   reason of a refusal, and the request again (after a refusal) or changed (while pending). */
export function ReviewPanel({ w, app, orgId, canEdit, onChanged }) {
  const r = w.review;
  const [asking, setAsking] = useState(false);
  const review = app.review;
  if (!review) return null;
  const tone = review.status === "approved" ? "ok" : review.status === "rejected" ? "fail" : "wait";
  const head = review.status === "pending" ? r.pending
    : fmt(review.status === "approved" ? r.approved : r.rejected, { date: review.reviewedAt ? fmtDateTime(review.reviewedAt) : "-" });
  return (
    <div className={`panel wa-review ${tone}`} aria-labelledby="wa-review-t">
      <div className="wa-review-head">
        <StatusIcon tone={tone} size={22} />
        <div>
          <span className="modal-eyebrow" id="wa-review-t">{r.title}</span>
          <b>{head}</b>
        </div>
        {canEdit && review.status !== "approved" && (
          <button type="button" className="btn btn-outline-w btn-sm" onClick={() => setAsking(true)}>{DI.edit} {review.status === "rejected" ? r.again : r.change}</button>
        )}
      </div>
      <div className="paylink-fields">
        {review.status === "rejected" && review.note && <div className="paylink-field"><span className="pf-k">{r.reason}</span><span className="pf-v">{review.note}</span></div>}
        {review.request && <div className="paylink-field"><span className="pf-k">{r.yourRequest}</span><span className="pf-v">{review.request}</span></div>}
      </div>
      {asking && <ReviewRequestModal w={w} app={app} orgId={orgId} onClose={() => setAsking(false)} onSent={(u) => { setAsking(false); onChanged(u); }} />}
    </div>
  );
}

export function ReviewRequestModal({ w, app, orgId, onClose, onSent }) {
  const t = useT();
  const r = w.review;
  const m = w.modal;
  const [text, setText] = useState(app.review && app.review.request ? app.review.request : "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const len = text.trim().length;
  const ok = len >= WALLET_APP_REVIEW_REQUEST_MIN && len <= WALLET_APP_REVIEW_REQUEST_MAX;
  const send = () => {
    if (!ok || busy) return;
    setBusy(true);
    setProblem(null);
    waApi.requestReview(app.id, orgId, text.trim())
      .then((u) => { showToast(r.sent); onSent(u); })
      .catch(() => setProblem(r.error))
      .finally(() => setBusy(false));
  };
  return (
    <Modal onClose={onClose} label={fmt(r.modalTitle, { name: app.name })}>
      <div className="modal-body wa-form">
        <div className="modal-eyebrow">{r.title}</div>
        <h3>{fmt(r.modalTitle, { name: app.name })}</h3>
        {app.review && app.review.status === "rejected" && app.review.note && <Notice tone="fail" title={r.reason}><p className="zka-exists-meta">{app.review.note}</p></Notice>}
        <TextArea
          label={m.reason} value={text} onChange={setText} placeholder={m.reasonPlaceholder} maxLength={WALLET_APP_REVIEW_REQUEST_MAX} autoFocus
          hint={`${fmt(m.reasonHint, { min: WALLET_APP_REVIEW_REQUEST_MIN, max: WALLET_APP_REVIEW_REQUEST_MAX })} ${fmt(m.reasonCount, { n: len, max: WALLET_APP_REVIEW_REQUEST_MAX })}`}
        />
        {problem && <p className="field-err" role="alert">{problem}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-violet" onClick={send} disabled={!ok || busy}>{busy ? r.sending : r.send}</button>
          <button type="button" className="btn btn-soft" onClick={onClose}>{t.dash.common.cancel}</button>
        </div>
      </div>
    </Modal>
  );
}

/* The app's own Google or GitHub client: who does each step, the redirect URI to register, then
   the client id and secret. The secret is sent once and never read back, so changing the client
   asks for both again. A server that cannot keep app clients answers no redirect URI: that is
   said first, and nothing can be typed. */
export function OAuthClientModal({ w, app, client, orgId, onClose, onSaved }) {
  const t = useT();
  const o = w.oauth;
  const method = w.methods[client.method];
  const [clientId, setClientId] = useState(client.clientId || "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const off = !client.redirectUri;
  const ok = !off && /^\S+$/.test(clientId.trim()) && /^\S+$/.test(secret.trim());
  const save = () => {
    if (!ok || busy) return;
    setBusy(true);
    setProblem(null);
    waApi.saveOAuth(app.id, orgId, client.method, { clientId: clientId.trim(), clientSecret: secret.trim() })
      .then((saved) => { showToast(fmt(o.saved, { method })); onSaved(saved); })
      .catch((e) => {
        const code = upstreamOf(e);
        setProblem(code === 503 ? o.unavailable : code === 502 ? o.providerError : o.saveError);
      })
      .finally(() => setBusy(false));
  };
  const steps = [
    [o.who.you, fmt(o.step1, { method })],
    [o.who.you, o.step2],
    [o.who.here, o.step3],
  ];
  return (
    <Modal onClose={onClose} label={fmt(o.modalTitle, { method, name: app.name })}>
      <div className="modal-body wa-form">
        <div className="modal-eyebrow">{o.title}</div>
        <h3><span className="wa-chip-l">{METHOD_ICON[client.method]}{fmt(o.modalTitle, { method, name: app.name })}</span></h3>
        <ol className="wa-next">
          {steps.map(([who, what], i) => (<li key={i}><span className="wa-next-n">{i + 1}</span><span><b>{who}</b>{what}</span></li>))}
        </ol>
        {off
          ? <Notice tone="wait" title={o.unavailable} />
          : <div className="panel wa-int wa-redirect"><CopyRow t={t} label={o.head.redirect} value={client.redirectUri} /></div>}
        <Field label={o.clientId} value={clientId} onChange={(e) => setClientId(e.target.value)} maxLength={WALLET_APP_OAUTH_CLIENT_ID_MAX} spellCheck={false} autoComplete="off" autoFocus={!off} disabled={off} />
        <Field label={o.clientSecret} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} maxLength={WALLET_APP_OAUTH_CLIENT_SECRET_MAX} spellCheck={false} autoComplete="new-password" hint={o.secretHint} disabled={off} />
        {problem && <p className="field-err" role="alert">{problem}</p>}
        <div className="modal-actions">
          <button type="button" className="btn btn-violet" onClick={save} disabled={!ok || busy}>{busy ? o.saving : o.save}</button>
          <button type="button" className="btn btn-soft" onClick={onClose}>{t.dash.common.cancel}</button>
        </div>
      </div>
    </Modal>
  );
}

/* Rotating the app's signing key is a decision, so its two ways are choice cards: keep the
   current key published until the tokens it signed expire (nobody is signed out), or revoke it
   at once (a key that may have leaked). */
export function RotateKeyModal({ w, app, orgId, onClose, onRotated }) {
  const t = useT();
  const k = w.keys;
  const [revoke, setRevoke] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const rotate = () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    waApi.rotateKey(app.id, orgId, revoke)
      .then((res) => { showToast(k.rotated); onRotated(res && Array.isArray(res.data) ? res.data : null); })
      .catch(() => setProblem(k.rotateError))
      .finally(() => setBusy(false));
  };
  const choices = [[false, k.keep], [true, k.revoke]];
  return (
    <Modal onClose={onClose} label={fmt(k.rotateTitle, { name: app.name })}>
      <div className="modal-body wa-form">
        <div className="modal-eyebrow">{k.title}</div>
        <h3>{fmt(k.rotateTitle, { name: app.name })}</h3>
        <div className="zka-choices wa-choices" role="radiogroup" aria-label={k.rotateTitle.replace("{name}", app.name)}>
          {choices.map(([value, c]) => (
            <button key={String(value)} type="button" role="radio" aria-checked={revoke === value} className={`zka-choice${revoke === value ? " on" : ""}`} onClick={() => setRevoke(value)}>
              <span className="zka-choice-mark" aria-hidden="true">{revoke === value && <IcCheck />}</span>
              <span><b>{c.title}</b><span className="zka-choice-d">{c.desc}</span></span>
            </button>
          ))}
        </div>
        {problem && <p className="field-err" role="alert">{problem}</p>}
        <div className="modal-actions">
          <button type="button" className={`btn ${revoke ? "btn-danger" : "btn-violet"}`} onClick={rotate} disabled={busy}>{k.confirm}</button>
          <button type="button" className="btn btn-soft" onClick={onClose}>{t.dash.common.cancel}</button>
        </div>
      </div>
    </Modal>
  );
}
