import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TeamsAlertsView } from './TeamsAlertsView';
import { emptyTeamsAlertsModel } from '../lib/teamsAlerts';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useNotesStore } from '../store/useNotesStore';
import { useTeamsAlertsStore } from '../store/useTeamsAlertsStore';

export function TeamsAlertsPage() {
  const userId = useAuthStore(s => s.user?.id);
  const store = useTeamsAlertsStore();
  const navigate = useNavigate();
  const [noteError, setNoteError] = useState<string | null>(null);
  const fetchAll = store.fetchAll;
  const refresh = useCallback(() => { setNoteError(null); if (userId) void fetchAll(userId); }, [userId, fetchAll]);
  useEffect(refresh, [refresh]);
  const openNote = async (noteId: string) => {
    if (!userId) return;
    setNoteError(null);
    const { data, error } = await supabase.from('notes').select('*').eq('id', noteId).eq('user_id', userId).maybeSingle();
    if (useAuthStore.getState().user?.id !== userId) return;
    if (error || !data) { setNoteError(error?.message ?? 'The saved source note is no longer available.'); return; }
    useNotesStore.setState(s => ({ notes: [...s.notes.filter(n => n.id !== noteId), data], activeId: noteId }));
    navigate('/notes');
  };
  const owned = store.userId === userId;
  return <TeamsAlertsView model={owned ? store.model : emptyTeamsAlertsModel()} loading={!owned || store.loading}
    error={owned ? store.error ?? noteError : null} truncated={owned && store.truncated} loadedAt={owned ? store.loadedAt : null}
    onRefresh={refresh} onOpenNote={id => void openNote(id)} />;
}
