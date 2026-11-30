import { useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';
import { TEAMS_ALERT_SOURCES } from '../lib/teamsAlerts';
import type { TeamsAlertsModel, TeamsIssue } from '../lib/teamsAlerts';
import { EmptyState } from './ui/EmptyState';

type Props = {
  model: TeamsAlertsModel; loading: boolean; error: string | null; truncated: boolean; loadedAt: string | null;
  onRefresh: () => void; onOpenNote: (id: string) => void;
};
const time = (v: string) => formatInTimeZone(new Date(v), 'America/New_York', 'MMM d, yyyy · h:mm a zzz');
const sourceName = (id: string) => TEAMS_ALERT_SOURCES.find(s => s.id === id)?.name ?? id;
const label = { new: 'New', worsening: 'Worsening', recurring: 'Recurring', recovered: 'Explicit recovery' };

function IssueCard({ issue }: { issue: TeamsIssue }) {
  return <article className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 sm:p-5">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-200">{label[issue.change]}</span>
      <span className="text-text-muted">{sourceName(issue.sourceId)}</span>
      {issue.sourceSeverity && <span className="text-text-muted">Source severity: {issue.sourceSeverity}</span>}
    </div>
    <h4 className="mt-3 break-words text-base font-semibold text-text">{issue.rule}</h4>
    <p className="mt-1 break-words text-sm text-text-muted">{issue.environment ?? 'Environment not stated'}{issue.entity ? ` · ${issue.entity}` : ''}</p>
    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-text">{issue.summary}</p>
    {issue.metrics.length > 0 && <dl className="mt-4 space-y-3 rounded-lg bg-surface-sunken p-3">{issue.metrics.map((metric, i) =>
      <div key={i} className="break-words text-sm"><dt className="font-medium text-text">{metric.label}: {metric.observed}</dt>
        <dd className="mt-1 text-text-muted">Threshold / baseline: {metric.threshold ?? 'Not stated'}<br />Measurement interval: {metric.interval ?? 'Not stated'}</dd></div>)}</dl>}
    {issue.change === 'recovered' && <p className="mt-3 break-words text-sm text-text">Recovery evidence: {issue.recoveryEvidence}</p>}
    <p className="mt-4 text-xs leading-relaxed text-text-muted">First observed alert: {time(issue.firstAlertAtUtc)}<br />Last observed update: {time(issue.lastAlertAtUtc)}<br />{issue.postCount.toLocaleString()} alert post{issue.postCount === 1 ? '' : 's'} observed in this update—not failed requests.</p>
    <a className="mt-3 inline-block text-sm font-medium text-brand-700 underline underline-offset-4 focus-ring dark:text-brand-300" href={issue.evidence.url} target="_blank" rel="noopener noreferrer">View Teams evidence<span className="sr-only"> for {issue.rule}</span> ↗</a>
  </article>;
}

export function TeamsAlertsView({ model, loading, error, truncated, loadedAt, onRefresh, onOpenNote }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'digest' | 'issues' | 'coverage'>('digest');
  const [issueFilter, setIssueFilter] = useState<'unresolved' | 'recovered' | 'all'>('unresolved');
  const [query, setQuery] = useState('');
  const [historyLimit, setHistoryLimit] = useState(30);
  const latest = model.runs[0];
  const selected = model.runs.find(r => r.runId === selectedId) ?? latest;
  const historyIncomplete = !!error || truncated || model.warnings.length > 0;
  const completeSources = latest?.sources.filter(s => s.status === 'complete').length ?? 0;
  const unresolved = model.incidents.filter(i => i.change !== 'recovered');
  const incidents = model.incidents.filter(i => (issueFilter === 'all' || (i.change === 'recovered') === (issueFilter === 'recovered'))
    && `${i.rule} ${i.entity ?? ''} ${i.environment ?? ''} ${sourceName(i.sourceId)}`.toLowerCase().includes(query.trim().toLowerCase()));

  return <div className="h-full overflow-y-auto bg-surface px-3 py-4 text-text sm:p-6">
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Work · saved monitoring evidence</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">Teams alerts</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-muted">What changed, what is still unresolved, and what the monitor could actually read. Six selected channels, one saved history.</p></div>
        <button type="button" className="btn-ghost" disabled={loading} onClick={onRefresh}>{loading ? 'Loading saved digests…' : 'Refresh saved digests'}</button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-border-strong bg-surface-sunken p-4 text-sm">Saved digests could not be refreshed: {error}. {latest ? 'Previously loaded evidence remains visible; it is not a fresh check.' : 'Coverage is unavailable, not zero alerts.'}</p>}
      {truncated && <p role="alert" className="rounded-xl border border-border-strong bg-surface-sunken p-4 text-sm">Only the newest 10,000 matching notes were loaded. History and unresolved issues may be incomplete.</p>}
      {model.warnings.length > 0 && <details className="rounded-xl border border-border-strong bg-surface-sunken p-4 text-sm"><summary className="cursor-pointer font-medium">Saved evidence needs review · {model.warnings.length} warning{model.warnings.length === 1 ? '' : 's'}</summary>
        <ul className="mt-3 list-inside list-disc space-y-2 break-words">{model.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></details>}

      <section className="rounded-xl border border-border bg-surface-raised p-4 sm:p-5" aria-label="Latest saved monitoring status">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">Latest saved run</h3>
          <p className="mt-1 text-sm text-text-muted">{latest ? time(latest.endUtc) : 'No saved monitoring run yet'}</p></div>
          <span className="rounded-full border border-border-strong px-3 py-1 text-xs font-medium">{historyIncomplete ? 'Saved history incomplete' : latest ? latest.complete ? 'Complete saved coverage' : 'Incomplete source coverage' : 'Awaiting saved evidence'}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{[
          ['Sources completely covered', latest && !historyIncomplete ? `${completeSources} / 6` : '—'],
          ['New alert posts · latest run', latest?.complete && !historyIncomplete ? latest.counts.newPosts?.toLocaleString() : '—'],
          ['Distinct groups · latest run', latest?.complete && !historyIncomplete ? latest.counts.groupedIssues?.toLocaleString() : '—'],
          ['Unresolved in loaded history', model.runs.length ? `${unresolved.length}${historyIncomplete ? '+' : ''}` : '—'],
        ].map(([title, value]) => <div key={title} className="rounded-lg bg-surface-sunken p-3"><p className="text-xs text-text-muted">{title}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></div>)}</div>
        {latest && !latest.complete && <p className="mt-3 text-sm text-text-muted">{latest.counts.observedPosts.toLocaleString()} new alert posts observed in the available sample. Complete post and issue totals are unknown.</p>}
        <p className="mt-3 text-xs leading-relaxed text-text-subtle">Read-only saved evidence, not live system health. Refresh does not query Teams, send messages, acknowledge alerts, or run another monitor. Silence never proves recovery. All times Eastern.</p>
        {loadedAt && <p className="mt-1 text-xs text-text-subtle">Notes loaded {time(loadedAt)}.</p>}
      </section>

      {!selected ? <section className="rounded-xl border border-border bg-surface-raised p-5">
        <EmptyState title={loading ? 'Loading saved digests…' : error || model.warnings.length ? 'Saved monitoring evidence unavailable' : 'Your Teams alert history will live here'}
          message="The monitor must save compatible run notes before this page can show digests, source checkpoints and incident updates. Existing local checkpoints are not imported or reset by opening this page." />
        <h3 className="mt-3 text-sm font-semibold">Selected sources only</h3><ul className="mt-3 grid gap-2 text-sm text-text-muted sm:grid-cols-2">{TEAMS_ALERT_SOURCES.map(source => <li key={source.id}>{source.name}</li>)}</ul>
      </section> : <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,0.7fr)_minmax(0,1.8fr)]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface-raised" aria-label="Digest history">
          <div className="border-b border-border p-4"><h3 className="font-semibold">Digest history <span className="ml-1 text-sm font-normal text-text-muted">{model.runs.length}</span></h3><p className="mt-1 text-xs text-text-muted">Saved runs, including no-change and incomplete checks.</p></div>
          <ul className="max-h-[40rem] divide-y divide-border overflow-y-auto">{model.runs.slice(0, historyLimit).map(run => <li key={run.runId}><button type="button" aria-pressed={run.runId === selected.runId}
            onClick={() => { setSelectedId(run.runId); setTab('digest'); }} className={`w-full p-4 text-left focus-ring hover:bg-surface-sunken ${run.runId === selected.runId ? 'bg-surface-sunken ring-1 ring-inset ring-brand-500' : ''}`}>
            <p className="text-sm font-semibold">{time(run.endUtc)}</p><p className="mt-2 text-xs text-text-muted">{run.complete ? `${run.counts.newPosts} new posts · ${run.counts.groupedIssues} group${run.counts.groupedIssues === 1 ? '' : 's'}` : `${run.counts.observedPosts} observed posts · partial coverage`}</p>
          </button></li>)}</ul>
          {model.runs.length > historyLimit && <button type="button" className="btn-ghost m-3 text-sm" onClick={() => setHistoryLimit(n => n + 30)}>Show more saved runs</button>}
        </section>

        <section className="min-w-0 space-y-4" aria-label="Saved alert review">
          <div className="flex flex-wrap gap-1" aria-label="Choose alert view">{([['digest', 'Selected digest'], ['issues', 'Issue history'], ['coverage', 'Source coverage']] as const).map(([value, title]) =>
            <button key={value} type="button" aria-pressed={tab === value} className={tab === value ? 'btn-primary text-sm' : 'btn-ghost text-sm'} onClick={() => setTab(value)}>{title}</button>)}</div>

          {tab === 'digest' && <>
            <section className="rounded-xl border border-border bg-surface-raised p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{selected.runId === latest?.runId ? 'Latest digest' : 'Historical digest'}</h3>
              <p className="mt-1 text-xs text-text-muted">{time(selected.startedAtUtc)} → {time(selected.endUtc)}<br />Source-specific catch-up intervals are listed in Source coverage.</p></div>
              <button type="button" className="btn-ghost text-xs" onClick={() => onOpenNote(selected.noteIds[0])}>Open saved note</button></div>
              <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed">{selected.summary}</p>
              {selected.attention && <div className="mt-4 rounded-lg border border-border-strong bg-surface-sunken p-3"><h4 className="text-sm font-semibold">Worth your attention</h4><p className="mt-1 whitespace-pre-wrap break-words text-sm">{selected.attention}</p><p className="mt-2 text-xs text-text-muted">Suggested check, not an assigned task.</p></div>}
              {!selected.complete && <p className="mt-4 text-sm font-medium">Incomplete coverage—not an all-clear. Check source gaps before interpreting the available sample.</p>}
              <details className="mt-4 break-all text-xs text-text-subtle"><summary className="cursor-pointer">Saved provenance</summary><p className="mt-2">Run ID: {selected.runId}</p><p>Source note IDs: {selected.noteIds.join(', ')}</p></details>
            </section>
            {selected.issues.map(issue => <IssueCard key={JSON.stringify([issue.sourceId, issue.id])} issue={issue} />)}
            {!selected.issues.length && <p className="p-3 text-sm text-text-muted">No material issue updates were saved in this run. Previously unresolved issues are retained in Issue history; this does not establish recovery.</p>}
          </>}

          {tab === 'coverage' && <><p className="text-sm text-text-muted">Reported coverage for {time(selected.endUtc)}. Saved checkpoints are displayed as evidence; this page never advances them.</p>
            {selected.sources.map(source => <article key={source.sourceId} className="rounded-xl border border-border bg-surface-raised p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{sourceName(source.sourceId)}</h3><span className="rounded-full border border-border px-2.5 py-1 text-xs">{source.status === 'complete' ? 'Complete source read' : source.status === 'failed' ? 'Read failed' : 'Partial read'}</span></div>
              <dl className="mt-3 space-y-2 text-sm"><div><dt className="text-text-muted">Requested interval (includes overlap / catch-up)</dt><dd className="mt-1">{time(source.fromUtc)} → {time(source.throughUtc)}</dd></div>
                <div><dt className="text-text-muted">Last successful checkpoint</dt><dd className="mt-1">{source.checkpointUtc ? time(source.checkpointUtc) : 'Not established'}</dd></div></dl>
              {source.limitations.length > 0 && <ul className="mt-4 list-inside list-disc space-y-2 break-words text-sm text-text-muted">{source.limitations.map((limitation, i) => <li key={i}>{limitation}</li>)}</ul>}
            </article>)}</>}

          {tab === 'issues' && <><div className="rounded-xl border border-border bg-surface-raised p-4"><h3 className="font-semibold">Last-confirmed issue state</h3><p className="mt-1 text-sm text-text-muted">Across all loaded runs, not just the selected digest. An old alert is not a newly occurring outage. Unmentioned issues remain unresolved.</p>
            <div className="mt-3 flex flex-wrap gap-1" aria-label="Filter issue history">{([['unresolved', 'Unresolved'], ['recovered', 'Explicitly recovered'], ['all', 'All']] as const).map(([value, title]) =>
              <button key={value} type="button" aria-pressed={issueFilter === value} className={issueFilter === value ? 'btn-primary text-xs' : 'btn-ghost text-xs'} onClick={() => setIssueFilter(value)}>{title}</button>)}</div>
            <label htmlFor="teams-issue-search" className="sr-only">Search saved issues</label><input id="teams-issue-search" type="search" className="input mt-3 w-full" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search rule, service or entity…" />
          </div>
            {incidents.map(issue => <div key={JSON.stringify([issue.sourceId, issue.id])} className="space-y-2"><IssueCard issue={issue} /><div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-text-muted"><p>Last saved update: {time(issue.savedThroughUtc)}</p><button type="button" className="btn-ghost text-xs" onClick={() => onOpenNote(issue.noteId)}>Open update note</button></div></div>)}
            {!incidents.length && <EmptyState title="No saved issues match this view" message="Only explicitly saved evidence is shown. An empty list does not establish healthy systems or complete historical coverage." />}
          </>}
        </section>
      </div>}
    </div>
  </div>;
}
