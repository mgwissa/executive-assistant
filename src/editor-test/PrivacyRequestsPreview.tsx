import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { PrivacyRequestsView } from '../components/PrivacyRequestsView';
import { usePrivacyRequestsStore } from '../store/usePrivacyRequestsStore';
import '../index.css';

function Preview() {
  const store = usePrivacyRequestsStore();
  const setOwner = store.setOwner;
  useEffect(() => { setOwner('fictional-preview'); }, [setOwner]);
  return <div className="flex h-dvh flex-col bg-surface text-text"><div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface-sunken px-4 py-2 text-sm">
    <strong>FICTIONAL TEST · no account or database access</strong><button type="button" className="btn-ghost" onClick={() => document.documentElement.classList.toggle('dark')}>Light / dark</button>
  </div><div className="min-h-0 flex-1"><PrivacyRequestsView requests={store.requests} drafts={store.drafts} timezone="America/New_York" revision={store.revision}
    onDraftChange={(id, draft) => store.putDraft('fictional-preview', id, draft)} onImport={payload => store.importRequests('fictional-preview', payload)}
    onUpdate={(item, progress) => store.update('fictional-preview', item.requestId, item.updatedAt, progress)}
    onUpdateSubject={(item, subject) => store.updateSubject('fictional-preview', item.requestId, item.updatedAt, subject)} /></div></div>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
