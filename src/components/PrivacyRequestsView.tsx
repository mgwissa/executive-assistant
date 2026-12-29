import { useEffect, useMemo, useRef, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { DBAM_CHANGE_REASONS, PRIVACY_COPILOT_INSTRUCTIONS, createPrivacyRequest, PRIVACY_IMPORT_MAX_BYTES, defaultDbamReason, PRIVACY_REQUEST_EXAMPLE, PRIVACY_STAGES, PRIVACY_STATUSES, PRIVACY_TIMEZONE, PRIVACY_TYPES, privacyStage, formatPrivacyPhone, isPrivacySourceUrl, nextPrivacyDeadline, parsePrivacyImport, privacyDeadlines, privacyProgressError, serializePrivacyExport } from '../lib/privacyRequests';
import type { PrivacyDeadline, PrivacyImport, PrivacyProgress, PrivacyRequest, PrivacyStatus, PrivacySubject, PrivacyType } from '../lib/privacyRequests';

type Props = {
  requests: PrivacyRequest[]; timezone: string; revision: number;
  drafts: Record<string, PrivacyProgress>;
  onDraftChange: (id: string, draft: PrivacyProgress | null) => void;
  onImport: (payload: PrivacyImport) => { added: number; skipped: number };
  onUpdate: (item: PrivacyRequest, progress: PrivacyProgress) => PrivacyRequest;
  onUpdateSubject: (item: PrivacyRequest, subject: PrivacySubject) => PrivacyRequest;
};
const stamp = (value: string, timezone: string) => formatInTimeZone(new Date(value), timezone, 'MMM d, yyyy · h:mm a zzz');
const dayLabel = (date: string) => format(parseISO(date), 'EEE MMM d');
function dueText(deadline: PrivacyDeadline, today: string) {
  const days = differenceInCalendarDays(parseISO(deadline.date), parseISO(today));
  return days < 0 ? `Overdue ${-days}d · ${dayLabel(deadline.date)}` : days === 0 ? 'Due today' : `Due in ${days}d · ${dayLabel(deadline.date)}`;
}
const dueClass = (deadline: PrivacyDeadline, today: string) => {
  const days = differenceInCalendarDays(parseISO(deadline.date), parseISO(today));
  return days < 0 ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' : days <= 3 ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-surface-sunken text-text-muted';
};
/** On wide screens each pane pins to the top of the page and scrolls on its own; phones keep one long page. */
const PANE_SCROLL = 'lg:sticky lg:top-0 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The operation did not finish. Your current data is unchanged.';
function downloadJson(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor);
  try { anchor.click(); } finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

function ProgressForm({ item, onUpdate, onDirtyChange, initialDraft, onDraftChange }: { item: PrivacyRequest; onUpdate: Props['onUpdate']; onDirtyChange: (dirty: boolean) => void; initialDraft?: PrivacyProgress; onDraftChange: (draft: PrivacyProgress | null) => void }) {
  const [draft, setDraft] = useState<PrivacyProgress>(initialDraft ?? { status: item.status, steps: item.steps.map(s => ({ ...s })), notes: item.notes, completionNote: item.completionNote });
  const [base, setBase] = useState(item.updatedAt);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const stale = base !== item.updatedAt;
  const dirty = draft.status !== item.status || draft.notes !== item.notes || draft.completionNote !== item.completionNote || draft.steps.some((s, i) => s.done !== item.steps[i]?.done);
  useEffect(() => { onDirtyChange(dirty); onDraftChange(dirty ? draft : null); }, [dirty, draft, onDirtyChange, onDraftChange]);
  // A change made while no form edits are pending (such as edited contact details) cannot conflict: follow it.
  useEffect(() => { if (!dirty) setBase(item.updatedAt); }, [dirty, item.updatedAt]);
  const discard = () => { setDraft({ status: item.status, steps: item.steps.map(s => ({ ...s })), notes: item.notes, completionNote: item.completionNote }); setBase(item.updatedAt); setMessage(''); setError(''); };
  const changeStatus = (status: PrivacyStatus) => { setDraft(d => ({ ...d, status, completionNote: status === 'completed' ? d.completionNote : '' })); setMessage(''); };
  const save = () => {
    setMessage(''); setError('');
    try {
      if (stale) throw new Error('This request changed. Load the latest progress before saving.');
      const invalid = privacyProgressError(draft); if (invalid) throw new Error(invalid);
      const saved = onUpdate({ ...item, updatedAt: base }, draft);
      // Re-sync the form from what was saved: saving can fill values (a blank outcome becomes the default),
      // and a stale draft would leave the form "dirty" and lock the user on this request.
      setDraft({ status: saved.status, steps: saved.steps.map(s => ({ ...s })), notes: saved.notes, completionNote: saved.completionNote });
      setBase(saved.updatedAt); setMessage('Progress updated locally. Export all requests to keep this change.');
    } catch (e) { setError(errorText(e)); }
  };
  return <section className="mt-5 border-t border-border pt-4" aria-label="Request progress">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-text">Handling progress</h3><span className="text-xs text-text-muted">{dirty ? 'Unsaved form changes' : 'Matches current local record'}</span></div>
    <p className="mt-1 text-xs text-text-muted">Completion records your report of handling elsewhere. This app never sends, suppresses, deletes customer data, or verifies compliance.</p>
    {!!draft.steps.length && <fieldset className="mt-4 space-y-2"><legend className="mb-2 text-xs font-semibold text-text-muted">Checklist · {draft.steps.filter(s => s.done).length}/{draft.steps.length} done</legend>
      {draft.steps.map(step => <label key={step.id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm text-text">
        <input className="mt-1 accent-brand-600" type="checkbox" checked={step.done} onChange={e => { setDraft(d => ({ ...d, steps: d.steps.map(s => s.id === step.id ? { ...s, done: e.target.checked } : s) })); setMessage(''); }} />
        <span className={`min-w-0 break-words ${step.done ? 'text-text-muted line-through' : ''}`}>{step.label}</span>
      </label>)}
    </fieldset>}
    <label htmlFor="privacy-status" className="mt-4 block text-xs font-medium text-text-muted">Status</label>
    <div className="mt-1 flex flex-wrap gap-2"><select id="privacy-status" className="input flex-1" value={draft.status} onChange={e => changeStatus(e.target.value as PrivacyStatus)}>
      {Object.entries(PRIVACY_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select><button type="button" className="btn-ghost" onClick={() => changeStatus(draft.status === 'completed' ? 'in_progress' : 'completed')}>{draft.status === 'completed' ? 'Reopen request' : 'Mark complete'}</button></div>
    <label htmlFor="privacy-notes" className="mt-4 block text-xs font-medium text-text-muted">Handling notes / what remains</label>
    <textarea id="privacy-notes" className="input mt-1 min-h-24 w-full" maxLength={4000} value={draft.notes} placeholder="Record actions, evidence, or what you are waiting for. Keep unnecessary personal data out."
      onChange={e => { setDraft(d => ({ ...d, notes: e.target.value })); setMessage(''); }} />
    {draft.status === 'completed' && <><label htmlFor="privacy-outcome" className="mt-4 block text-xs font-medium text-text-muted">Completion outcome · optional</label>
      <textarea id="privacy-outcome" className="input mt-1 min-h-24 w-full" maxLength={2000} value={draft.completionNote} placeholder="Optional. Leave blank to record: All checklist steps done."
        onChange={e => { setDraft(d => ({ ...d, completionNote: e.target.value })); setMessage(''); }} />
      <p className="mt-1 text-xs text-text-muted">All checklist steps must be done. Add a note only for anything unusual. Reopening keeps the previous outcome in history.</p></>}
    {stale && <div role="alert" className="mt-3 text-sm text-text">A newer local version exists. Your draft has not overwritten it.
      <button type="button" className="btn-ghost ml-2" onClick={() => { setDraft({ status: item.status, steps: item.steps.map(s => ({ ...s })), notes: item.notes, completionNote: item.completionNote }); setBase(item.updatedAt); setError(''); setMessage(''); }}>Load latest progress</button></div>}
    {error && <p role="alert" className="mt-3 text-sm text-text">{error}</p>}
    <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" className="btn-primary" disabled={!dirty || stale} onClick={save}>Save local progress</button>
      {dirty && <button type="button" className="btn-ghost" onClick={discard}>Discard form edits</button>}
      {message && <p role="status" className="text-xs text-text-muted">{message}</p>}</div>
  </section>;
}

const subjectOf = (r: PrivacySubject): PrivacySubject => ({ firstName: r.firstName, lastName: r.lastName, subjectEmail: r.subjectEmail, subjectPhone: r.subjectPhone });
function SubjectFields({ value, onChange, idPrefix }: { value: PrivacySubject; onChange: (v: PrivacySubject) => void; idPrefix: string }) {
  const fields = [['firstName', 'First name', 'text'], ['lastName', 'Last name', 'text'], ['subjectEmail', 'Email', 'email'], ['subjectPhone', 'Phone', 'tel']] as const;
  return <div className="grid gap-3 sm:grid-cols-2">{fields.map(([key, label, type]) => <div key={key}>
    <label htmlFor={`${idPrefix}-${key}`} className="block text-xs font-medium text-text-muted">{label}</label>
    <input id={`${idPrefix}-${key}`} className="input mt-1 w-full" type={type} autoComplete="off" value={value[key]} onChange={e => onChange({ ...value, [key]: e.target.value })} /></div>)}</div>;
}
/** Correct or complete the consumer's name, email or phone (for example a phone found on their lead). */
function SubjectEditor({ item, locked, onSave }: { item: PrivacyRequest; locked: boolean; onSave: Props['onUpdateSubject'] }) {
  const [draft, setDraft] = useState<PrivacySubject | null>(null);
  const [error, setError] = useState('');
  if (!draft) return <button type="button" className="btn-ghost mt-2 text-xs" disabled={locked} title={locked ? 'Save or discard the progress form first' : undefined} onClick={() => { setDraft(subjectOf(item)); setError(''); }}>Edit name, email or phone</button>;
  const save = () => { try { onSave(item, draft); setDraft(null); setError(''); } catch (e) { setError(errorText(e)); } };
  return <section className="mt-3 rounded-xl border border-border-strong bg-surface-sunken p-4" aria-label="Edit consumer details">
    <h3 className="font-semibold text-text">Edit consumer details</h3>
    <p className="mt-1 text-xs text-text-muted">Old and new values are kept in this request's history. A phone is saved as 10 digits.</p>
    <div className="mt-3"><SubjectFields value={draft} onChange={setDraft} idPrefix="edit" /></div>
    {error && <p role="alert" className="mt-3 text-sm text-text">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn-primary" onClick={save}>Save details</button><button type="button" className="btn-ghost" onClick={() => { setDraft(null); setError(''); }}>Cancel</button></div>
  </section>;
}
const nowLocalInput = () => format(new Date(), "yyyy-MM-dd'T'HH:mm");
/** Add a request by hand: one Copilot missed, or a person named inside another email or legal notice. */
function NewRequestForm({ onCreate }: { onCreate: (item: PrivacyRequest) => void }) {
  const blank = () => ({ type: 'opt_out_and_deletion' as PrivacyType, received: nowLocalInput(), summary: '', sourceUrl: '', subject: { firstName: '', lastName: '', subjectEmail: '', subjectPhone: '' } });
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const create = () => {
    setError('');
    try {
      const received = new Date(form.received);
      if (Number.isNaN(received.getTime())) throw new Error('Received: enter a date and time.');
      if (!form.summary.trim()) throw new Error('Summary: say what they asked for and where it came from.');
      onCreate(createPrivacyRequest({ ...form.subject, type: form.type, receivedAt: received.toISOString(), summary: form.summary, sourceUrl: form.sourceUrl }, new Date().toISOString()));
      setForm(blank());
    } catch (e) { setError(errorText(e)); }
  };
  return <details className="rounded-xl border border-border bg-surface-raised p-4">
    <summary className="cursor-pointer font-semibold text-text">Add a request by hand</summary>
    <p className="mt-2 text-xs text-text-muted">For a person Copilot did not pick up, such as someone named inside another email or a legal notice. It gets the standard checklist and deadlines, counted from the received time (your computer's time zone).</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div><label htmlFor="new-type" className="block text-xs font-medium text-text-muted">Type</label>
        <select id="new-type" className="input mt-1 w-full" value={form.type} onChange={e => setForm({ ...form, type: e.target.value as PrivacyType })}>{Object.entries(PRIVACY_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div><label htmlFor="new-received" className="block text-xs font-medium text-text-muted">Received</label>
        <input id="new-received" className="input mt-1 w-full" type="datetime-local" value={form.received} onChange={e => setForm({ ...form, received: e.target.value })} /></div>
    </div>
    <div className="mt-3"><SubjectFields value={form.subject} onChange={subject => setForm({ ...form, subject })} idPrefix="new" /></div>
    <label htmlFor="new-summary" className="mt-3 block text-xs font-medium text-text-muted">Summary · required</label>
    <textarea id="new-summary" className="input mt-1 min-h-20 w-full" maxLength={3000} value={form.summary} placeholder="What they asked for and where it came from." onChange={e => setForm({ ...form, summary: e.target.value })} />
    <label htmlFor="new-source" className="mt-3 block text-xs font-medium text-text-muted">Link to the email · optional, https</label>
    <input id="new-source" className="input mt-1 w-full" type="url" value={form.sourceUrl} onChange={e => setForm({ ...form, sourceUrl: e.target.value })} />
    {error && <p role="alert" className="mt-3 text-sm text-text">{error}</p>}
    <button type="button" className="btn-primary mt-3" onClick={create}>Add request</button>
  </details>;
}

/** Mirrors the DBAM AccountManagement > ConsumerBlockMgmt report so each value can be copied into the matching box. */
function DbamEntryPanel({ item }: { item: PrivacyRequest }) {
  const [reason, setReason] = useState<string>(defaultDbamReason(item.type));
  const [copied, setCopied] = useState('');
  const copy = (key: string, value: string) => { void navigator.clipboard?.writeText(value).then(() => setCopied(key), () => setCopied('')); };
  const field = (key: string, label: string, value: string) => <div className="min-w-0">
    <p className="text-xs text-text-muted">{label}</p>
    <div className="mt-1 flex items-center gap-1"><code className="min-w-0 flex-1 truncate rounded border border-border bg-surface px-2 py-1 text-xs text-text" title={value}>{value || '—'}</code>
      <button type="button" className="btn-ghost px-2 text-xs" disabled={!value} aria-label={`Copy ${label}`} onClick={() => copy(key, value)}>{copied === key ? 'Copied' : 'Copy'}</button></div></div>;
  const values = [['FirstName', item.firstName], ['LastName', item.lastName], ['Email', item.subjectEmail], ['Phone', item.subjectPhone]] as const;
  return <section className="mt-5 rounded-xl border border-border bg-surface-sunken p-4" aria-label="DBAM entry">
    <h3 className="font-semibold text-text">DBAM entry · ConsumerBlockMgmt</h3>
    <p className="mt-1 text-xs text-text-muted">Same layout as the report. Run the Search row first to check for an existing block, then fill the Change row and add it. Phone is 10 digits, as DBAM expects.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{values.map(([name, value]) => <div key={`s-${name}`}>{field(`s-${name}`, `${name} Search`, value)}</div>)}</div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{values.map(([name, value]) => <div key={`c-${name}`}>{field(`c-${name}`, `${name} Change`, value)}</div>)}</div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div><p className="text-xs text-text-muted">Block Change Type</p><p className="mt-1 rounded border border-border bg-surface px-2 py-1 text-xs font-semibold text-text">Add</p></div>
      <div><label htmlFor="dbam-reason" className="text-xs text-text-muted">Change Reason</label>
        <div className="mt-1 flex items-center gap-1"><select id="dbam-reason" className="input flex-1 py-1 text-xs" value={reason} onChange={e => { setReason(e.target.value); setCopied(''); }}>
          {DBAM_CHANGE_REASONS.map(r => <option key={r} value={r}>{r}</option>)}</select>
          <button type="button" className="btn-ghost px-2 text-xs" aria-label="Copy Change Reason" onClick={() => copy('reason', reason)}>{copied === 'reason' ? 'Copied' : 'Copy'}</button></div></div>
    </div>
  </section>;
}

export function PrivacyRequestsView({ requests, timezone, revision, drafts, onDraftChange, onImport, onUpdate, onUpdateSubject }: Props) {
  const [raw, setRaw] = useState('');
  const [preview, setPreview] = useState<PrivacyImport | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('open');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [lastExport, setLastExport] = useState<number | null>(null);
  const [hasDraft, setHasDraft] = useState(false);
  const unsavedCount = Object.keys(drafts).length;
  const fileRead = useRef(0);
  // Wide screens: the list and the details each scroll on their own. A newly chosen request opens at its top.
  const detailsRef = useRef<HTMLElement>(null);
  useEffect(() => { detailsRef.current?.scrollTo?.({ top: 0 }); }, [selectedId]);
  const counts = { all: requests.length, completed: requests.filter(r => r.status === 'completed').length, open: requests.filter(r => r.status !== 'completed').length };
  const stageCount = (stage: string) => requests.filter(r => privacyStage(r) === stage).length;
  const today = formatInTimeZone(new Date(), PRIVACY_TIMEZONE, 'yyyy-MM-dd');
  // Open work sorts by its next policy deadline (soonest first); completed or deadline-free requests follow by receipt time.
  // Stage tabs (Needs DBAM block, Send to Steve/Travis, With Steve/Travis) come from the checklist, not the status.
  const visible = useMemo(() => requests.filter(r => (filter === 'all' || (filter === 'open' ? r.status !== 'completed' : filter === 'completed' ? r.status === 'completed' : privacyStage(r) === filter))
    && [r.requestId, r.subjectLabel, r.firstName, r.lastName, r.subjectEmail, r.subjectPhone, formatPrivacyPhone(r.subjectPhone), r.subjectReference, r.summary, PRIVACY_TYPES[r.type]].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .map(r => ({ r, next: nextPrivacyDeadline(r)?.date ?? '9999-12-31' }))
    .sort((a, b) => a.next.localeCompare(b.next) || Date.parse(a.r.receivedAt) - Date.parse(b.r.receivedAt) || a.r.requestId.localeCompare(b.r.requestId))
    .map(x => x.r), [requests, filter, query]);
  const overdue = requests.filter(r => { const next = nextPrivacyDeadline(r); return next && next.date < today; }).length;
  const pages = Math.max(1, Math.ceil(visible.length / 50)), currentPage = Math.min(page, pages - 1);
  const selected = requests.find(r => r.requestId === selectedId);
  const existing = new Set(requests.map(r => r.requestId));
  const duplicates = preview?.requests.filter(r => existing.has(r.requestId)).length ?? 0;
  const changeRaw = (value: string) => { ++fileRead.current; setRaw(value); setPreview(null); setError(''); setMessage(''); };
  const exportData = (scope: 'all' | 'completed') => {
    setError('');
    if (hasDraft || unsavedCount) { setError('Save local progress or discard the form edits before exporting, so no edits are missed.'); return; }
    try {
      const now = new Date().toISOString();
      downloadJson(serializePrivacyExport(requests, scope, now), `privacy-requests-${scope}-${now.replace(/[:.]/g, '-')}.json`);
      if (scope === 'all') setLastExport(revision);
      setMessage(scope === 'all' ? `Full export requested: ${counts.all} requests (${counts.open} open, ${counts.completed} completed), with progress and history. Verify the downloaded file before closing.`
        : `Completed-only export requested: ${counts.completed} requests. It excludes ${counts.open} open requests and is NOT a full backup.`);
    } catch (e) { setError(errorText(e)); }
  };
  return <div className="h-full overflow-y-auto bg-surface p-3 sm:p-6"><div className="mx-auto max-w-7xl space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Local workspace · no database</p>
      <h2 className="mt-1 text-2xl font-semibold text-text">Privacy requests</h2><p className="mt-2 max-w-2xl text-sm text-text-muted">Autofinder opt-outs and rights requests, worked in deadline order: every opt-out and deletion gets a DBAM consumer block; deletions then go to Steve/Travis.</p>
      {!!overdue && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{overdue} open {overdue === 1 ? 'request is' : 'requests are'} past a policy deadline.</p>}</div>
      <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={!requests.length || hasDraft || !!unsavedCount} onClick={() => exportData('all')}>Export all · full backup ({counts.all})</button>
        <button type="button" className="btn-ghost" disabled={!counts.completed || hasDraft || !!unsavedCount} onClick={() => exportData('completed')}>Export completed only ({counts.completed})</button></div></header>
    <section className="rounded-xl border border-border-strong bg-surface-sunken p-4 text-sm text-text" aria-label="Local-only storage warning">
      <p className="font-semibold">Nothing is uploaded or saved to a database.</p><p className="mt-1 text-text-muted">Data and progress stay in memory while this app session is open. Refreshing, closing, signing out or switching accounts clears them. Export all before leaving, then reimport the full file next time.</p>
      <p className="mt-2 text-xs text-text-muted">{lastExport === null ? 'No full export requested this session.' : lastExport === revision ? 'A full export was requested for the current local records. Verify that the file arrived.' : 'Local records changed after the last full export request. Export all again.'} {hasDraft || unsavedCount ? `Save local progress or discard form edits to enable export (${unsavedCount || 1} unsaved request forms).` : 'Exports include all saved local progress.'} JSON exports contain personal data; store them securely.</p>
      {!!unsavedCount && <div className="mt-2 flex flex-wrap gap-2">{Object.keys(drafts).map(id => <button type="button" className="btn-ghost text-xs" key={id} onClick={() => { if (hasDraft && selectedId !== id) { setError('Save or discard the current form first.'); return; } setSelectedId(id); }}>Resume unsaved form · {id}</button>)}</div>}
    </section>
    {error && <p role="alert" className="rounded-lg border border-border-strong bg-surface-raised p-3 text-sm text-text">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-border bg-surface-raised p-3 text-sm text-text">{message}</p>}
    <details className="rounded-xl border border-border bg-surface-raised p-4" open={!requests.length}>
      <summary className="cursor-pointer font-semibold text-text">Import JSON / example payload</summary>
      <p className="mt-3 text-xs text-text-muted">Paste JSON or choose a file (up to 10 MiB / 5,000 requests). Preview first; nothing is imported automatically. Copilot's complete file (your export copied plus new requests) can be pasted on its own; any record it changed is flagged in the preview. Existing request IDs are always kept unchanged, including their progress.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3"><label className="text-xs text-text-muted">Choose JSON file <input className="ml-2 max-w-full text-xs" type="file" accept="application/json,.json" onChange={async e => {
        const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
        const read = ++fileRead.current; setPreview(null); setError('');
        if (file.size > PRIVACY_IMPORT_MAX_BYTES) { setError('JSON must be at most 10 MiB.'); return; }
        try { const value = await file.text(); if (read === fileRead.current) setRaw(value); } catch { if (read === fileRead.current) setError('The file could not be read. Current requests are unchanged.'); }
      }} /></label><button type="button" className="btn-ghost text-xs" onClick={() => downloadJson(JSON.stringify(PRIVACY_REQUEST_EXAMPLE, null, 2), 'privacy-requests-example.json')}>Download fictional example</button></div>
      <label htmlFor="privacy-json" className="mt-3 block text-xs font-medium text-text-muted">JSON payload</label>
      <textarea id="privacy-json" className="input mt-1 min-h-44 w-full font-mono text-xs" spellCheck={false} value={raw} onChange={e => changeRaw(e.target.value)} placeholder={'{"schemaVersion": 1, "requests": [...]}'} />
      <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn-ghost" disabled={!raw.trim()} onClick={() => { setError(''); setMessage(''); try { setPreview(parsePrivacyImport(raw)); } catch (e) { setPreview(null); setError(errorText(e)); } }}>Validate & preview</button>
        <button type="button" className="btn-ghost" onClick={() => changeRaw('')}>Clear import text</button></div>
      {preview && <section aria-label="Import preview" className="mt-4 rounded-lg border border-border-strong bg-surface-sunken p-3 text-sm text-text">
        <p className="font-semibold">{preview.requests.length} requests · {preview.requests.length - duplicates} new · {duplicates} existing IDs will be skipped</p>
        {!!preview.changed?.length && <div role="alert" className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          <p className="font-semibold">{preview.changed.length} {preview.changed.length === 1 ? 'request was' : 'requests were'} changed after your export (for example by Copilot). Do not import this; import your own export instead, or check these first:</p>
          <p className="mt-1 break-words text-xs">{preview.changed.join(', ')}</p></div>}
        {preview.scope === 'completed' && <p className="mt-2">Completed-only file: this does not include open requests and will not remove or complete anything else.</p>}
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">{preview.requests.slice(0, 50).map(r => <li key={r.requestId} className="break-words">{r.requestId} · {r.subjectLabel} · {PRIVACY_TYPES[r.type]} · {PRIVACY_STATUSES[r.status]}{existing.has(r.requestId) ? ' · keep existing' : ''}</li>)}</ul>
        {preview.requests.length > 50 && <p className="mt-2 text-xs text-text-muted">First 50 shown. All {preview.requests.length} requests validated.</p>}
        <button type="button" className="btn-primary mt-3" disabled={preview.requests.length === duplicates} onClick={() => { try { const result = onImport(preview); changeRaw(''); setMessage(`Imported ${result.added} new requests locally; kept ${result.skipped} existing IDs unchanged. Export all to keep your work.`); } catch (e) { setError(errorText(e)); } }}>Import {preview.requests.length - duplicates} new requests locally</button>
      </section>}
      <details className="mt-4"><summary className="cursor-pointer text-xs font-medium text-text-muted">Example format · fictional data only</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-xs text-text">{JSON.stringify(PRIVACY_REQUEST_EXAMPLE, null, 2)}</pre>
        <p className="mt-2 text-xs text-text-muted">Types: {Object.keys(PRIVACY_TYPES).join(', ')}. Leave steps out to get the standard checklist for the type. Deadlines come from the privacy policy: the DBAM block within 15 business days; deletion, access and correction completed within 45 calendar days. Contacting the consumer is not tracked here. Counted from the Eastern receipt date, weekends skipped, holidays not. An optional dueDate adds an extra deadline. Full exports add status, done flags, notes, completion timestamps and history; all are restored on import.</p></details>
      <details className="mt-4"><summary className="cursor-pointer text-xs font-medium text-text-muted">Instructions for Copilot</summary>
        <p className="mt-2 text-xs text-text-muted">Replace the saved instructions of Copilot's scheduled task with this; each run starts fresh and only follows what is saved there. Save every Export all to your Cowork folder so the task can find it.</p>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-sunken p-3 text-xs text-text">{PRIVACY_COPILOT_INSTRUCTIONS}</pre>
        <button type="button" className="btn-ghost mt-2 text-xs" onClick={() => { void navigator.clipboard?.writeText(PRIVACY_COPILOT_INSTRUCTIONS).then(() => setMessage('Copilot instructions copied.'), () => setError('Copy failed. Select the text and copy it instead.')); }}>Copy instructions</button></details>
    </details>
    <NewRequestForm onCreate={item => {
      setError(''); setMessage('');
      if (hasDraft) throw new Error('Save local progress or discard form edits before adding a request.');
      onImport({ schemaVersion: 1, scope: 'all', requests: [item] });
      setFilter('all'); setQuery(''); setPage(0); setSelectedId(item.requestId); setMessage(`Added ${item.subjectLabel} locally. Export all to keep it.`);
    }} />
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-1" aria-label="Request filters">
      {[['open', `Open (${counts.open})`], ...(['block', 'handoff', 'deletion'] as const).map(stage => [stage, `${PRIVACY_STAGES[stage]} (${stageCount(stage)})`]), ['completed', `Completed (${counts.completed})`], ['all', `All (${counts.all})`]].map(([value, label]) => <button key={value} type="button" className={filter === value ? 'btn-primary text-xs' : 'btn-ghost text-xs'} aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(0); }}>{label}</button>)}
    </div><input className="input w-full sm:w-72" type="search" aria-label="Search privacy requests" placeholder="Search requests…" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} /></div>
    <div className="grid gap-4 lg:grid-cols-[minmax(17rem,0.85fr)_minmax(0,1.3fr)] lg:items-start">
      <section className={`min-w-0 rounded-xl border border-border bg-surface-raised ${PANE_SCROLL}`} aria-label="Privacy request list">
        {visible.length ? <ul className="divide-y divide-border">{visible.slice(currentPage * 50, currentPage * 50 + 50).map(r => <li key={r.requestId}><button type="button" className={`w-full p-4 text-left hover:bg-surface-sunken focus-ring ${selectedId === r.requestId ? 'bg-surface-sunken ring-1 ring-inset ring-brand-500' : ''}`} aria-pressed={selectedId === r.requestId} onClick={() => { if (hasDraft && r.requestId !== selectedId) { setError('Save local progress or discard form edits before choosing another request.'); return; } setSelectedId(r.requestId); }}>
          <div className="flex flex-wrap justify-between gap-2"><strong className="break-words text-sm text-text">{r.subjectLabel}</strong><span className="text-xs text-text-muted">{r.status === 'completed' ? PRIVACY_STATUSES.completed : PRIVACY_STAGES[privacyStage(r)]}</span></div>
          <p className="mt-1 text-xs text-brand-700 dark:text-brand-300">{PRIVACY_TYPES[r.type]} · {r.requestId}</p><p className="mt-2 line-clamp-2 break-words text-sm text-text-muted">{r.summary}</p>
          <p className="mt-2 text-xs text-text-subtle">Received {stamp(r.receivedAt, timezone)} · {r.steps.filter(s => s.done).length}/{r.steps.length} steps</p>
          {(() => { const next = nextPrivacyDeadline(r); return next && <p className={`mt-2 inline-block rounded px-2 py-0.5 text-xs font-medium ${dueClass(next, today)}`}>{dueText(next, today)} · {next.label}</p>; })()}
        </button></li>)}</ul> : <div className="p-8 text-sm text-text-muted"><h3 className="font-semibold text-text">{requests.length ? 'No requests match this view' : 'Start with your JSON file'}</h3><p className="mt-2">{requests.length ? 'Try All, another filter, or a different search. Completed records stay in the full export.' : 'Nothing has been imported. Validate a payload above, review the preview, then choose Import.'}</p></div>}
        {pages > 1 && <div className="flex items-center justify-between border-t border-border p-3 text-xs text-text-muted"><button type="button" className="btn-ghost" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>Page {currentPage + 1}/{pages}<button type="button" className="btn-ghost" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button></div>}
      </section>
      <section ref={detailsRef} className={`min-w-0 rounded-xl border border-border bg-surface-raised p-4 sm:p-5 ${PANE_SCROLL}`} aria-label="Request details">
        {selected ? <><p className="text-xs font-medium text-brand-700 dark:text-brand-300">{PRIVACY_TYPES[selected.type]} · {selected.requestId}</p><h2 className="mt-2 text-xl font-semibold text-text">{selected.subjectLabel}</h2>
          <p className="mt-1 break-words text-sm text-text-muted">{selected.subjectEmail || 'No email in the request'} · {selected.subjectPhone ? formatPrivacyPhone(selected.subjectPhone) : 'no phone in the request'}</p>
          {(selected.type === 'opt_out' || selected.type === 'deletion' || selected.type === 'opt_out_and_deletion') && (!selected.subjectEmail || !selected.subjectPhone) && <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">The DBAM block needs both email and phone. Look up the missing one before blocking.</p>}
          <SubjectEditor key={`subject-${selected.requestId}`} item={selected} locked={hasDraft} onSave={onUpdateSubject} />
          {!!selected.subjectReference && <p className="mt-1 break-words text-xs text-text-muted">Reference: {selected.subjectReference}</p>}
          <p className="mt-3 text-xs text-text-muted">Received {stamp(selected.receivedAt, timezone)}</p>
          {(() => { const deadlines = privacyDeadlines(selected); return !!deadlines.length && <ul className="mt-2 space-y-1" aria-label="Policy deadlines">{deadlines.map(d => <li key={`${d.label}-${d.date}`} className="text-xs">
            {d.done ? <span className="text-text-muted line-through">{d.label} · {dayLabel(d.date)}</span> : <span className={`rounded px-2 py-0.5 font-medium ${dueClass(d, today)}`}>{d.label} · {dueText(d, today)}</span>}</li>)}</ul>; })()}
          <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-text">{selected.summary}</p>
          {isPrivacySourceUrl(selected.sourceUrl) && <a className="mt-3 inline-block text-sm text-brand-700 underline dark:text-brand-300" href={selected.sourceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open source evidence ↗</a>}
          {selected.completedAt && <p className="mt-3 text-xs text-text-muted">Marked complete {stamp(selected.completedAt, timezone)} · recorded outcome, not independently verified</p>}
          {(selected.type === 'opt_out' || selected.type === 'deletion' || selected.type === 'opt_out_and_deletion') && <DbamEntryPanel key={`dbam-${selected.requestId}`} item={selected} />}
          <ProgressForm key={selected.requestId} item={selected} onUpdate={onUpdate} onDirtyChange={setHasDraft} initialDraft={drafts[selected.requestId]} onDraftChange={draft => onDraftChange(selected.requestId, draft)} />
          <details className="mt-5 border-t border-border pt-4"><summary className="cursor-pointer text-sm font-medium text-text-muted">Progress history ({selected.history.length})</summary>
            <p className="mt-2 text-xs text-text-subtle">Imported history is file-supplied, not independently verified. Full exports preserve every entry.</p>
            {!selected.history.length && <p className="mt-2 text-xs text-text-muted">No recorded progress changes yet.</p>}
            <ol className="mt-3 max-h-96 space-y-3 overflow-y-auto">{[...selected.history].reverse().map((event, i) => <li key={`${event.at}-${i}`} className="rounded-lg bg-surface-sunken p-3 text-xs text-text-muted"><p className="font-medium text-text">{event.kind} · {PRIVACY_STATUSES[event.status]} · {stamp(event.at, timezone)}</p>
              {event.note && <p className="mt-1 whitespace-pre-wrap break-words">{event.note}</p>}
              {event.previousCompletion && <p className="mt-2 whitespace-pre-wrap break-words">Previous recorded completion ({stamp(event.previousCompletion.at, timezone)}): {event.previousCompletion.note}</p>}
              {event.stepChanges.map((step, j) => <p className="mt-1 break-words" key={`${step.id}-${j}`}>{step.done ? 'Done' : 'Reopened'}: {selected.steps.find(s => s.id === step.id)?.label ?? step.id}</p>)}</li>)}</ol>
          </details></> : <div className="py-12 text-center text-sm text-text-muted"><h3 className="font-semibold text-text">Choose a request</h3><p className="mt-2">Review its scope, track the checklist, and record your outcome.</p></div>}
      </section>
    </div>
  </div></div>;
}
