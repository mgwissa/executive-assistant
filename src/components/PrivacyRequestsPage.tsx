import { useEffect } from 'react';
import { useAuthStore } from '../store/useAuthStore';
import { useProfileStore } from '../store/useProfileStore';
import { usePrivacyRequestsStore } from '../store/usePrivacyRequestsStore';
import { resolveCalendarTimeZone } from '../lib/calendarWeek';
import { PrivacyRequestsView } from './PrivacyRequestsView';

export function PrivacyRequestsPage() {
  const userId = useAuthStore(s => s.user?.id);
  const timezone = resolveCalendarTimeZone(useProfileStore(s => s.profile?.timezone));
  const store = usePrivacyRequestsStore();
  const setOwner = store.setOwner;
  useEffect(() => { if (userId) setOwner(userId); }, [userId, setOwner]);
  if (!userId || store.ownerId !== userId) return <p className="p-6 text-text-muted">Opening local request tracker…</p>;
  return <PrivacyRequestsView key={userId} requests={store.requests} timezone={timezone} revision={store.revision}
    drafts={store.drafts} onDraftChange={(id, draft) => store.putDraft(userId, id, draft)}
    onImport={payload => store.importRequests(userId, payload)}
    onUpdate={(item, progress) => store.update(userId, item.requestId, item.updatedAt, progress)}
    onUpdateSubject={(item, subject) => store.updateSubject(userId, item.requestId, item.updatedAt, subject)} />;
}
