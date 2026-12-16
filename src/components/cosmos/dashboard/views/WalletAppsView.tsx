/* Auth: the organization's wallet apps. Each one signs the organization's own users in with
   Google, GitHub or an email code (X and Discord once the deployment has them) and ends in a
   non-custodial wallet that only the user's device holds. The community server keeps the
   registry (`/v1/wallet-apps`, scoped by organization); this view lists the apps as the Payments
   table, creates one in steps, and opens each on a view of its own
   (`?view=walletApp&id=<id>`, views/WalletAppRecordView.tsx: its settings, integration and users).
   A shared app waits for Cosmos Pay's approval before anyone can sign in, so its state is its
   review until then (waiting, or not approved) and its status after.
   An app is disabled (everything kept, back when enabled) or deleted, one or several at a time,
   always asked first: deleting takes an isolated app's accounts and the cloud backups of their
   wallets with it. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, IcCopy, showToast } from "@/components/cosmos/shared";
import { useT, fmt } from "@/lib/i18n/index";
import { walletApps as waApi } from "@/lib/api-client";
import { DI } from "@/components/cosmos/dashboard/icons";
import { fmtDateTime } from "@/components/cosmos/dashboard/helpers";
import { usePaged, useGsapRows, useListFilters, openRecord, recordHref } from "@/components/cosmos/dashboard/hooks";
import { ViewHead } from "@/components/cosmos/dashboard/components/ViewHead";
import { Pagination } from "@/components/cosmos/dashboard/components/Pagination";
import { FillRows } from "@/components/cosmos/dashboard/components/FillRows";
import { FilterBar } from "@/components/cosmos/dashboard/components/FilterBar";
import { TableSkeleton } from "@/components/cosmos/dashboard/components/Skeleton";
import { RowMenu } from "@/components/cosmos/dashboard/components/RowMenu";
import { StatusIcon } from "@/components/cosmos/dashboard/components/StatusIcon";
import { RecordLink } from "@/components/cosmos/dashboard/components/RecordLink";
import { ViewFigures } from "@/components/cosmos/dashboard/components/ActivityPanel";
import { PreviewCard } from "@/components/cosmos/dashboard/components/RecordPreview";
import { BulkActions, SelectCell, SelectHead, useBulkDelete, useSelection } from "@/components/cosmos/dashboard/components/BulkSelect";
import {
  AppFormModal, AppMark, AppStatePill, ChainChips, DeleteAppConfirm, DeleteWarning, MethodChips, appState, chainsOf, copyValue, failure, stateLabel, stateTone,
} from "@/components/cosmos/dashboard/components/WalletApps";
import { ConfirmModal } from "@/components/cosmos/ui/ConfirmModal";
import { countBy, matchesQuery } from "@/lib/dashboard-filters";
import { WALLET_APP_MAX_PER_ORG } from "@/schemas/wallet-apps";

const STATES = ["active", "pending", "rejected", "disabled"];
const DEFAULTS = { q: "", status: "all" };
const ALLOWED = { status: ["all", ...STATES] };

export function WalletAppsView({ canCreate = true, canEdit = true, canDelete = true, orgId }) {
  const t = useT();
  const w = t.dash.walletApps;
  const fl = t.dash.filters;
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [ready, setReady] = useState(null);       // the app just created: its id and the next steps
  const [disabling, setDisabling] = useState(null); // the app about to be disabled
  const [deleting, setDeleting] = useState(null);   // the app about to be deleted
  const { filters, set, reset, active } = useListFilters(DEFAULTS, ALLOWED);

  const load = useCallback(() => {
    if (!orgId) return;
    setLoading(true);
    waApi.list(orgId)
      .then((d) => { setApps(d && Array.isArray(d.data) ? d.data : []); setError(false); })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, [orgId]);
  useEffect(() => { load(); }, [load]);

  const matches = (a, skip) =>
    (skip === "status" || filters.status === "all" || appState(a) === filters.status) &&
    matchesQuery([a.name, a.id, ...(a.allowedOrigins || [])], filters.q);
  const view = apps.filter((a) => matches(a, null));
  const stateCounts = countBy(apps.filter((a) => matches(a, "status")), appState);
  const pg = usePaged(view, JSON.stringify(filters));
  const tref = useRef(null); useGsapRows(tref, pg.page + "|" + view.length);

  const replace = (app) => setApps((p) => p.map((x) => (x.id === app.id ? { ...x, ...app } : x)));
  const drop = (ids) => setApps((p) => p.filter((x) => !ids.includes(x.id)));
  const open = (a) => openRecord("walletApp", a.id);

  const setStatus = (app, status) => waApi.update(app.id, orgId, { status })
    .then((u) => { replace(u || { ...app, status }); showToast(status === "active" ? w.toasts.enabled : w.toasts.disabled); })
    .catch((e) => showToast(failure(w, e), "error"));

  // Several at a time (product owner, 2026-10-27), saying what goes with them.
  const sel = useSelection(canDelete ? view.map((a) => a.id) : []);
  const bulk = useBulkDelete({
    sel, nameOf: (id) => apps.find((x) => x.id === id)?.name || id,
    remove: (id) => waApi.remove(id, orgId), onRemoved: drop,
    note: <DeleteWarning w={w} many />,
  });

  const atLimit = !loading && apps.length >= WALLET_APP_MAX_PER_ORG;
  const actions = canDelete && sel.count
    ? <BulkActions sel={sel} onDelete={bulk.ask} busy={bulk.busy} />
    : canCreate && (
      <button className="btn btn-dark btn-sm" onClick={() => setModal(true)} disabled={atLimit} title={atLimit ? fmt(w.toasts.limit, { n: WALLET_APP_MAX_PER_ORG }) : undefined}>
        {DI.plus} {w.add}
      </button>
    );
  const cols = 8 + (canDelete ? 1 : 0);

  return (
    <>
      <ViewHead title={w.title} />
      <ViewFigures
        label={w.title} loading={loading} failed={error}
        items={[
          { key: "apps", label: w.figures.apps, value: apps.length },
          { key: "active", label: w.figures.active, value: apps.filter((a) => appState(a) === "active").length },
          ...(apps.some((a) => a.mode === "shared") ? [{ key: "pending", label: w.figures.pending, value: apps.filter((a) => appState(a) === "pending").length }] : []),
          { key: "disabled", label: w.figures.disabled, value: apps.filter((a) => a.status === "disabled").length },
          { key: "domains", label: w.tableHead.origins, value: new Set(apps.flatMap((a) => a.allowedOrigins || [])).size },
        ]}
      />
      <FilterBar
        label={fl.label}
        query={filters.q} onQuery={(v) => set("q", v)} placeholder={w.searchPlaceholder}
        status={{
          label: fl.status, value: filters.status, onChange: (v) => set("status", v),
          options: [
            { key: "all", label: fl.allStatuses, count: apps.filter((a) => matches(a, "status")).length },
            ...STATES.map((st) => ({ key: st, label: stateLabel(w, st), count: stateCounts[st] || 0, icon: <StatusIcon tone={stateTone(st)} size={16} /> })),
          ],
        }}
        active={active} onReset={reset}
        shown={view.length} total={loading ? undefined : apps.length} loading={loading}
        actions={actions}
      />
      <div className="panel">
        {!loading && (
          <div className="t-scroll" tabIndex={0} ref={tref}><table className="tx"><thead><tr>
            {canDelete && <SelectHead sel={sel} pageIds={pg.slice.map((a) => a.id)} />}
            <th>{w.tableHead.app}</th><th>{w.tableHead.mode}</th><th>{w.tableHead.chains}</th><th>{w.tableHead.methods}</th><th>{w.tableHead.origins}</th><th>{w.tableHead.status}</th><th>{w.tableHead.created}</th>
            <th><span className="sr-only">{t.dash.common.actions}</span></th>
          </tr></thead>
            <tbody>{!error && pg.slice.map((a) => (
              <tr key={a.id} className="row-click" onClick={() => open(a)}>
                {canDelete && <SelectCell sel={sel} id={a.id} name={a.name} />}
                <td className="tid">
                  <span className="cell-mark"><AppMark app={a} />
                    <RecordLink
                      href={recordHref("walletApp", a.id)} onOpen={() => open(a)} copy={a.id}
                      preview={() => <PreviewCard label={w.appId} title={a.id} headline={<><b>{a.name}</b><span className={`hub-st-t ${appState(a) === "active" ? "ok" : "wait"}`}>{stateLabel(w, appState(a))}</span></>} fields={[[w.tableHead.mode, w.modes[a.mode]], [w.tableHead.origins, (a.allowedOrigins || []).join(", ")]]} />}
                    ><span className="wa-name">{a.name}<small>{a.id}</small></span></RecordLink>
                  </span>
                </td>
                <td className="cust">{w.modes[a.mode]}</td>
                <td><ChainChips chains={chainsOf(a)} max={6} /></td>
                <td><MethodChips w={w} methods={a.methods} /></td>
                <td className="cust" title={(a.allowedOrigins || []).join("\n")}>
                  {(a.allowedOrigins || [])[0]}{(a.allowedOrigins || []).length > 1 && <span className="wa-more"> {fmt(w.originsMore, { n: a.allowedOrigins.length - 1 })}</span>}
                </td>
                <td><AppStatePill w={w} app={a} /></td>
                <td className="cust">{fmtDateTime(a.createdAt)}</td>
                <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="icon-mini" title={w.details} aria-label={`${w.details}: ${a.name}`} onClick={() => open(a)}>{DI.docs}</button>
                  {canEdit && <button className="icon-mini" title={w.edit} aria-label={`${w.edit}: ${a.name}`} onClick={() => setEditing(a)}>{DI.edit}</button>}
                  {canDelete && <button className="icon-mini danger" title={w.delete} aria-label={`${w.delete}: ${a.name}`} onClick={() => setDeleting(a)}>{DI.trash}</button>}
                  <RowMenu
                    label={fmt(t.dash.common.rowActions, { name: a.name })}
                    items={[
                      { key: "open", label: w.details, icon: DI.docs, onClick: () => open(a) },
                      { key: "tab", label: t.dash.common.openNewTab, icon: DI.link, href: recordHref("walletApp", a.id), external: true },
                      { key: "id", label: w.copyId, icon: <IcCopy />, onClick: () => copyValue(t, a.id) },
                      ...(canEdit ? [
                        { key: "edit", label: w.edit, icon: DI.edit, onClick: () => setEditing(a) },
                        a.status === "active"
                          ? { key: "disable", label: w.disable, icon: DI.refresh, onClick: () => setDisabling(a) }
                          : { key: "enable", label: w.enable, icon: DI.refresh, onClick: () => setStatus(a, "active") },
                      ] : []),
                      ...(canDelete ? [{ key: "delete", label: w.delete, icon: DI.trash, danger: true, onClick: () => setDeleting(a) }] : []),
                    ]}
                  />
                </td>
              </tr>
            ))}
              <FillRows n={pg.size - (error ? 0 : pg.count)} cols={cols} empty={error ? w.toasts.loadError : null} />
            </tbody>
          </table></div>
        )}
        {loading && <TableSkeleton label={t.dash.cosmos.loading} cols={7} />}
        {!loading && <Pagination {...pg} />}
      </div>

      {disabling && (
        <ConfirmModal
          title={fmt(w.disableTitle, { name: disabling.name })}
          body={w.disableBody}
          confirmLabel={w.disable} cancelLabel={t.dash.common.cancel} danger={false}
          onConfirm={() => setStatus(disabling, "disabled")} onClose={() => setDisabling(null)}
        />
      )}
      {deleting && <DeleteAppConfirm w={w} app={deleting} orgId={orgId} onDeleted={(id) => drop([id])} onClose={() => setDeleting(null)} />}
      {bulk.dialog}
      {modal && <AppFormModal w={w} orgId={orgId} onClose={() => setModal(false)} onSaved={(app) => { setModal(false); setApps((p) => [app, ...p]); setReady(app); }} />}
      {editing && <AppFormModal w={w} orgId={orgId} app={editing} onClose={() => setEditing(null)} onSaved={(app) => { setEditing(null); replace(app); showToast(w.toasts.saved); }} />}
      {ready && <ReadyModal w={w} app={ready} onClose={() => setReady(null)} />}
    </>
  );
}

/* After creating: the app id and the things that happen next, each with who does it: Cosmos
   Pay's review first for a shared app, then the three steps of every sign-in (Google and GitHub
   work with Cosmos Pay's sign-in, nothing to set up). Done opens the app's own view. */
function ReadyModal({ w, app, onClose }) {
  const t = useT();
  const r = w.ready;
  const steps = useMemo(() => [
    ...(app.mode === "shared" ? [[r.who.cosmos, r.stepReview]] : []),
    [r.who.app, r.step1], [r.who.user, r.step2], [r.who.backend, r.step3],
  ], [r, app]);
  const done = () => { onClose(); openRecord("walletApp", app.id); };
  return (
    <Modal onClose={onClose} label={fmt(r.title, { name: app.name })}>
      <div className="modal-body">
        <div className="modal-eyebrow">{r.eyebrow}</div>
        <h3>{fmt(r.title, { name: app.name })}</h3>
        <div className="paylink-block">
          <div className="paylink-block-head"><label className="field-l">{w.appId}</label>
            <button type="button" className="copy-mini" title={t.ui.copyToClipboard} aria-label={t.ui.copyToClipboard} onClick={() => copyValue(t, app.id)}><IcCopy /></button>
          </div>
          <div className="paylink-code">{app.id}</div>
        </div>
        <ol className="wa-next">
          {steps.map(([who, what], i) => (<li key={i}><span className="wa-next-n">{i + 1}</span><span><b>{who}</b>{what}</span></li>))}
        </ol>
        <div className="modal-actions"><button className="btn btn-violet" onClick={done}>{r.done}</button></div>
      </div>
    </Modal>
  );
}
