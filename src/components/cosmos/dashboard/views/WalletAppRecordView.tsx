/* WalletAppRecordView: one Auth app on a view of its own (product owner, 2026-12-06: an app opens
   like the dashboard's other records, not under the table), at /dashboard?view=walletApp&id=<id>,
   a history entry of its own so Back returns to the list. The shell draws its head as a route
   (back, "Auth", the app's id). Figures first (its users, the active ones, its domains, networks and
   sign-in methods), then the app at a glance with its actions (edit, disable or enable, delete),
   Cosmos Pay's review of a shared app, what a developer needs to integrate it (App ID, the
   header, the app's own key set), its settings, its own Google and GitHub clients, its signing
   keys with their rotation, and last its users as the Payments table: search, sign-in method,
   pages. The record is read by id,
   so a link to it works from a new tab; another organization's app, or a deleted one, is not
   found. Deleting asks first and then returns to the list. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT, fmt } from "@/lib/i18n/index";
import { IcCopy, showToast } from "@/components/cosmos/shared";
import { walletApps as waApi } from "@/lib/api-client";
import { DI } from "@/components/cosmos/dashboard/icons";
import { fmtDateTime } from "@/components/cosmos/dashboard/helpers";
import { usePaged, useGsapRows, useListFilters } from "@/components/cosmos/dashboard/hooks";
import { Pill } from "@/components/cosmos/dashboard/components/Pill";
import { ViewHead } from "@/components/cosmos/dashboard/components/ViewHead";
import { Pagination } from "@/components/cosmos/dashboard/components/Pagination";
import { FillRows } from "@/components/cosmos/dashboard/components/FillRows";
import { FilterBar } from "@/components/cosmos/dashboard/components/FilterBar";
import { ListSkeleton, TableSkeleton } from "@/components/cosmos/dashboard/components/Skeleton";
import { ViewFigures } from "@/components/cosmos/dashboard/components/ActivityPanel";
import { AddressLink } from "@/components/cosmos/dashboard/components/AddressLink";
import { ConfirmModal } from "@/components/cosmos/ui/ConfirmModal";
import { RowMenu } from "@/components/cosmos/dashboard/components/RowMenu";
import {
  AppFormModal, AppMark, AppStatePill, ChainChips, CopyRow, DeleteAppConfirm, METHOD_ICON, MethodChips, OAuthClientModal, ReviewPanel, RotateKeyModal, logoProofOf,
  chainsOf, copyValue, failure, jwksOf, networkOf,
} from "@/components/cosmos/dashboard/components/WalletApps";
import { countBy, matchesQuery } from "@/lib/dashboard-filters";
import { WALLET_APP_METHODS } from "@/schemas/wallet-apps";

const USERS_DEFAULTS = { q: "", method: "all" };
const USERS_ALLOWED = { method: ["all", ...WALLET_APP_METHODS] };
/* The users read at once: the server's page ceiling. */
const USERS_TAKE = 100;

export function WalletAppRecordView({ id, orgId, env = "dev", canEdit = true, canDelete = true, onDeleted }) {
  const t = useT();
  const w = t.dash.walletApps;
  // undefined while it loads, null when it is not this organization's.
  const [app, setApp] = useState(undefined);
  const [editing, setEditing] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let alive = true;
    setApp(undefined);
    if (!orgId) return undefined;
    waApi.get(id, orgId).then((a) => { if (alive) setApp(a && a.id ? a : null); }).catch(() => { if (alive) setApp(null); });
    return () => { alive = false; };
  }, [id, orgId]);

  // An answer of the server (or a part of the record) over what is shown: the read of one app
  // carries its users, keys and clients, the other answers only the app.
  const merge = (u) => setApp((cur) => ({ ...cur, ...u }));
  const setStatus = (status) => waApi.update(app.id, orgId, { status })
    .then((u) => { setApp((cur) => ({ ...cur, ...(u || { status }) })); showToast(status === "active" ? w.toasts.enabled : w.toasts.disabled); })
    .catch((e) => showToast(failure(w, e), "error"));

  if (app === undefined) {
    return (<><ViewHead title={t.dash.viewLabels.walletApp} /><div className="panel"><ListSkeleton label={t.dash.cosmos.loading} rows={4} pairs={5} /></div></>);
  }
  if (app === null) {
    return (<><ViewHead title={t.dash.viewLabels.walletApp} /><div className="panel"><div className="empty">{t.dash.common.notFound}</div></div></>);
  }

  const on = app.status === "active";
  const counts = app.users;
  const fields = [
    [w.tableHead.mode, w.modes[app.mode]],
    [w.tableHead.chains, <ChainChips key="c" chains={chainsOf(app)} />],
    [w.tableHead.methods, <MethodChips key="m" w={w} methods={app.methods} />],
    [w.tableHead.origins, (app.allowedOrigins || []).join(", ")],
    [w.returnUrls, (app.returnUrls || []).length ? app.returnUrls.join(", ") : "-"],
    [w.tableHead.created, fmtDateTime(app.createdAt)],
    // An older server says nothing about the email: then neither does the view.
    ...(app.logoUrl && typeof app.logoInEmail === "boolean"
      ? [[w.logoEmail.label, app.logoInEmail ? w.logoEmail.shown : w.logoEmail.notShown]]
      : []),
  ];
  // What the logo's domain publishes for the email to show it (`logoInEmail`).
  const proof = app.logoUrl && app.logoInEmail === false ? logoProofOf(app) : null;

  return (
    <>
      <ViewHead title={app.name} />
      <ViewFigures
        label={app.name} loading={false} failed={!counts}
        items={[
          { key: "users", label: w.figures.total, value: counts ? counts.total : 0 },
          { key: "active30d", label: w.figures.active30d, value: counts ? counts.active30d : 0 },
          { key: "domains", label: w.tableHead.origins, value: (app.allowedOrigins || []).length },
          { key: "chains", label: w.tableHead.chains, value: chainsOf(app).length },
          { key: "methods", label: w.tableHead.methods, value: (app.methods || []).length },
        ]}
      />

      <div className="panel wa-head">
        <div className="wa-head-id">
          <AppMark app={app} />
          <div>
            <b>{app.name}</b>
            <span>{w.modes[app.mode]}</span>
          </div>
          <AppStatePill w={w} app={app} />
        </div>
        <div className="row-actions">
          {canEdit && <button type="button" className="btn btn-outline-w btn-sm" onClick={() => setEditing(true)}>{DI.edit} {w.edit}</button>}
          {canEdit && (on
            ? <button type="button" className="btn btn-outline-w btn-sm" onClick={() => setDisabling(true)}>{DI.refresh} {w.disable}</button>
            : <button type="button" className="btn btn-dark btn-sm" onClick={() => setStatus("active")}>{DI.refresh} {w.enable}</button>)}
          {canDelete && <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleting(true)}>{DI.trash} {w.delete}</button>}
        </div>
      </div>

      {app.mode === "shared" && <ReviewPanel w={w} app={app} orgId={orgId} canEdit={canEdit} onChanged={merge} />}

      <div className="wa-grid">
        <div className="panel wa-int">
          <div className="modal-eyebrow">{w.integration.title}</div>
          <CopyRow t={t} label={w.appId} value={app.id} />
          <CopyRow t={t} label={w.integration.header} value={`X-Cosmos-App: ${app.id}`} />
          <CopyRow t={t} label={w.integration.jwks} value={jwksOf(app)} />
        </div>
        <div className="panel wa-fields">
          <div className="paylink-fields">
            {fields.map(([k, v]) => (<div className="paylink-field" key={String(k)}><span className="pf-k">{k}</span><span className="pf-v">{v}</span></div>))}
          </div>
        </div>
      </div>

      {proof && (
        <div className="panel wa-int">
          <div className="modal-eyebrow">{w.logoEmail.title}</div>
          <CopyRow t={t} label={w.logoEmail.file} value={proof.url} />
          <CopyRow t={t} label={w.logoEmail.content} value={proof.body} />
          <p className="field-help">{w.logoEmail.then}</p>
        </div>
      )}

      <AppOAuthClients w={w} app={app} orgId={orgId} canEdit={canEdit} onChanged={merge} />
      <AppKeys w={w} app={app} orgId={orgId} canEdit={canEdit} onChanged={merge} />
      <AppUsers w={w} app={app} orgId={orgId} env={env} />

      {disabling && (
        <ConfirmModal
          title={fmt(w.disableTitle, { name: app.name })} body={w.disableBody}
          confirmLabel={w.disable} cancelLabel={t.dash.common.cancel} danger={false}
          onConfirm={() => setStatus("disabled")} onClose={() => setDisabling(false)}
        />
      )}
      {deleting && <DeleteAppConfirm w={w} app={app} orgId={orgId} onDeleted={() => onDeleted && onDeleted()} onClose={() => setDeleting(false)} />}
      {editing && <AppFormModal w={w} orgId={orgId} app={app} onClose={() => setEditing(false)} onSaved={(u) => { setEditing(false); merge(u); showToast(w.toasts.saved); }} />}
    </>
  );
}

/* The app's own Google and GitHub clients, one row per method: the client id saved (the secret
   is never read back), the redirect URI to register, and what its users get. Without a client of
   its own a method the app offers is Cosmos Pay's sign-in (product owner, 2026-12-06: nothing to
   set up); a saved client replaces it, so Google's or GitHub's screen names the app. */
const CLIENT_STATE = { ready: ["ok", "ok"], cosmos: ["ok", "ok"], notInSignIn: ["pend", "wait"], off: ["ref", "off"] };
function AppOAuthClients({ w, app, orgId, canEdit, onChanged }) {
  const t = useT();
  const o = w.oauth;
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const clients = app.oauthClients || [];
  if (!clients.length) return null;
  const stateOf = (c) => {
    const offered = (app.methods || []).includes(c.method);
    if (c.clientId) return offered ? "ready" : "notInSignIn";
    return offered ? "cosmos" : "off";
  };
  const put = (c) => onChanged({ oauthClients: clients.map((x) => (x.method === c.method ? c : x)) });
  const remove = (c) => waApi.removeOAuth(app.id, orgId, c.method)
    .then((r) => { put(r && r.method ? r : { ...c, clientId: null, updatedAt: null }); showToast(fmt(o.removed, { method: w.methods[c.method] })); })
    .catch(() => showToast(o.removeError, "error"));
  return (
    <section className="hub-section wa-section" aria-labelledby="wa-oauth-t">
      <div className="hub-section-head"><h2 id="wa-oauth-t">{o.title}</h2></div>
      <div className="panel">
        <div className="t-scroll" tabIndex={0}><table className="tx"><thead><tr>
          <th>{o.head.method}</th><th>{o.head.clientId}</th><th>{o.head.redirect}</th><th>{o.head.status}</th><th>{o.head.updated}</th>
          <th><span className="sr-only">{t.dash.common.actions}</span></th>
        </tr></thead>
          <tbody>{clients.map((c) => {
            const st = stateOf(c);
            const [pill, tone] = CLIENT_STATE[st];
            const method = w.methods[c.method];
            return (
              <tr key={c.method}>
                <td className="tid"><span className="wa-chip-l">{METHOD_ICON[c.method]}{method}</span></td>
                <td className="cust">{c.clientId ? <code className="wa-code">{c.clientId}</code> : "-"}</td>
                <td className="cust">{c.redirectUri ? <code className="wa-code">{c.redirectUri}</code> : "-"}</td>
                <td><Pill st={pill} tone={tone} label={o.states[st]} /></td>
                <td className="cust">{c.updatedAt ? fmtDateTime(c.updatedAt) : "-"}</td>
                <td className="row-actions">
                  {canEdit && <button type="button" className="icon-mini" title={c.clientId ? o.change : o.setUp} aria-label={`${c.clientId ? o.change : o.setUp}: ${method}`} onClick={() => setEditing(c)}>{DI.edit}</button>}
                  <RowMenu
                    label={fmt(t.dash.common.rowActions, { name: method })}
                    items={[
                      ...(c.redirectUri ? [{ key: "redirect", label: o.copyRedirect, icon: <IcCopy />, onClick: () => copyValue(t, c.redirectUri) }] : []),
                      ...(canEdit ? [
                        { key: "setup", label: c.clientId ? o.change : o.setUp, icon: DI.edit, onClick: () => setEditing(c) },
                        { key: "remove", label: o.remove, icon: DI.trash, danger: true, onClick: () => setRemoving(c), disabled: !c.clientId },
                      ] : []),
                    ]}
                  />
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </div>
      {editing && <OAuthClientModal w={w} app={app} client={editing} orgId={orgId} onClose={() => setEditing(null)} onSaved={(c) => { setEditing(null); put(c); }} />}
      {removing && (
        <ConfirmModal
          title={fmt(o.removeTitle, { method: w.methods[removing.method] })} body={fmt(o.removeBody, { method: w.methods[removing.method], name: app.name })}
          confirmLabel={o.remove} cancelLabel={t.dash.common.cancel} danger
          onConfirm={() => remove(removing)} onClose={() => setRemoving(null)}
        />
      )}
    </section>
  );
}

/* The app's signing keys: the one that signs its tokens and the retired ones its key set still
   publishes, so tokens they signed keep verifying until they expire. Rotating is the section's
   one action, a small button in its head. */
function AppKeys({ w, app, orgId, canEdit, onChanged }) {
  const t = useT();
  const k = w.keys;
  const [rotating, setRotating] = useState(false);
  const keys = app.keys || [];
  const reload = () => waApi.keys(app.id, orgId).then((r) => { if (r && Array.isArray(r.data)) onChanged({ keys: r.data }); }).catch(() => {});
  return (
    <section className="hub-section wa-section" aria-labelledby="wa-keys-t">
      <div className="hub-section-head">
        <h2 id="wa-keys-t">{k.title}</h2>
        {canEdit && <button type="button" className="btn btn-outline-w btn-sm" onClick={() => setRotating(true)}>{DI.refresh} {k.rotate}</button>}
      </div>
      <div className="panel">
        <div className="t-scroll" tabIndex={0}><table className="tx"><thead><tr>
          <th>{k.head.kid}</th><th>{k.head.status}</th><th>{k.head.created}</th><th>{k.head.retired}</th>
          <th><span className="sr-only">{t.dash.common.actions}</span></th>
        </tr></thead>
          <tbody>{keys.map((key) => (
            <tr key={key.kid}>
              <td className="tid"><code className="wa-code">{key.kid}</code></td>
              <td><Pill st={key.status === "active" ? "ok" : "ref"} tone={key.status === "active" ? "ok" : "off"} label={k.statuses[key.status]} /></td>
              <td className="cust">{fmtDateTime(key.createdAt)}</td>
              <td className="cust">{key.retiredAt ? fmtDateTime(key.retiredAt) : "-"}</td>
              <td className="row-actions">
                <button type="button" className="icon-mini" title={k.copyKid} aria-label={`${k.copyKid}: ${key.kid}`} onClick={() => copyValue(t, key.kid)}><IcCopy /></button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
      {rotating && <RotateKeyModal w={w} app={app} orgId={orgId} onClose={() => setRotating(false)} onRotated={(list) => { setRotating(false); if (list) onChanged({ keys: list }); else reload(); }} />}
    </section>
  );
}

/* The app's users: who signed in, how, the wallets they hold and when they were last seen. */
function AppUsers({ w, app, orgId, env }) {
  const t = useT();
  const fl = t.dash.filters;
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { filters, set, reset, active } = useListFilters(USERS_DEFAULTS, USERS_ALLOWED);

  const load = useCallback(() => {
    setLoading(true);
    waApi.users(app.id, orgId, { take: USERS_TAKE })
      .then((u) => { setUsers(u && Array.isArray(u.data) ? u.data : []); setFailed(false); })
      .catch(() => { setUsers([]); setFailed(true); })
      .finally(() => setLoading(false));
  }, [app.id, orgId]);
  useEffect(() => { load(); }, [load]);

  const matches = (u, skip) =>
    (skip === "method" || filters.method === "all" || u.method === filters.method) &&
    matchesQuery([u.email, u.name, ...(u.wallets || []).map((x) => x.address)], filters.q);
  const view = users.filter((u) => matches(u, null));
  const methodCounts = countBy(users.filter((u) => matches(u, "method")), (u) => u.method);
  const pg = usePaged(view, app.id + JSON.stringify(filters));
  const tref = useRef(null); useGsapRows(tref, pg.page + "|" + view.length);

  return (
    <section className="hub-section wa-section" aria-labelledby="wa-users-t">
      <div className="hub-section-head"><h2 id="wa-users-t">{w.users}</h2></div>
      <FilterBar
        label={fl.label}
        query={filters.q} onQuery={(v) => set("q", v)} placeholder={w.usersSearch}
        selects={[{
          key: "method", label: w.tableHead.methods, value: filters.method, onChange: (v) => set("method", v),
          options: [
            { key: "all", label: w.allMethods, count: users.filter((u) => matches(u, "method")).length },
            ...WALLET_APP_METHODS.map((m) => ({ key: m, label: w.methods[m], count: methodCounts[m] || 0, icon: <span className="wa-chip">{METHOD_ICON[m]}</span> })),
          ],
        }]}
        active={active} onReset={reset}
        shown={view.length} total={loading ? undefined : users.length} loading={loading}
      />
      <div className="panel">
        {loading && <TableSkeleton label={t.dash.cosmos.loading} cols={5} />}
        {!loading && (
          <div className="t-scroll" tabIndex={0} ref={tref}><table className="tx"><thead><tr>
            <th>{w.usersHead.user}</th><th>{w.usersHead.method}</th><th>{w.usersHead.wallet}</th><th>{w.usersHead.since}</th><th>{w.usersHead.seen}</th>
          </tr></thead>
            <tbody>{!failed && pg.slice.map((u) => (
              <tr key={u.id}>
                <td className="tid"><span className="wa-name">{u.name || u.email}<small>{u.email}</small></span></td>
                <td className="cust"><span className="wa-chip-l">{METHOD_ICON[u.method] || METHOD_ICON.email}{w.methods[u.method] || u.method}</span></td>
                <td className="cust">{(u.wallets || []).map((x) => <AddressLink key={x.chain + x.address} chain={x.chain} network={networkOf(env)} address={x.address} label={w.usersHead.wallet} />)}</td>
                <td className="cust">{fmtDateTime(u.createdAt)}</td>
                <td className="cust">{fmtDateTime(u.lastSeenAt)}</td>
              </tr>
            ))}
              <FillRows n={pg.size - (failed ? 0 : pg.count)} cols={5} empty={failed ? w.toasts.loadError : null} />
            </tbody>
          </table></div>
        )}
        {!loading && <Pagination {...pg} />}
      </div>
    </section>
  );
}
