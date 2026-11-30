import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TeamsAlertsView } from '../components/TeamsAlertsView';
import { buildTeamsAlertsModel, emptyTeamsAlertsModel } from '../lib/teamsAlerts';
import { partialTeamsRun, sampleTeamsNote, sampleTeamsRun } from './teamsAlertsFixtures';
import '../index.css';

function Preview() {
  const [partial, setPartial] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [message, setMessage] = useState('');
  const previous = sampleTeamsRun({ runId: 'fictional:previous', endUtc: '2026-11-30T16:30:00Z',
    sources: sampleTeamsRun().sources.map(s => ({ ...s, throughUtc: '2026-11-30T16:30:00Z', checkpointUtc: '2026-11-30T16:30:00Z' })) });
  const model = empty ? emptyTeamsAlertsModel() : buildTeamsAlertsModel([
    sampleTeamsNote(partial ? partialTeamsRun() : sampleTeamsRun()), sampleTeamsNote(previous, 'fictional-previous-note'),
  ]);
  return <div className="flex h-dvh flex-col bg-surface text-text"><div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-sunken px-4 py-2 text-sm">
    <strong>FICTIONAL SAMPLE · no account access</strong>
    <button type="button" className="btn-ghost" onClick={() => document.documentElement.classList.toggle('dark')}>Light / dark</button>
    <button type="button" className="btn-ghost" onClick={() => setPartial(v => !v)}>Toggle partial read</button>
    <button type="button" className="btn-ghost" onClick={() => setEmpty(v => !v)}>Toggle empty state</button>
    <button type="button" className="btn-ghost" onClick={() => setError(v => !v)}>Toggle load failure</button>
    <button type="button" className="btn-ghost" onClick={() => setTruncated(v => !v)}>Toggle partial history</button>
    <span role="status">{message}</span>
  </div><div className="min-h-0 flex-1"><TeamsAlertsView model={model} loading={false} error={error ? 'Simulated saved-note access failure' : null}
    truncated={truncated} loadedAt="2026-11-30T17:01:00Z" onRefresh={() => { setError(false); setMessage('Preview only: saved notes refreshed. No Teams query.'); }}
    onOpenNote={() => setMessage('Preview only: the saved source note would open in Notes.')} /></div></div>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
