import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAgentStore } from '../store/useAgentStore';
import { useNotesStore } from '../store/useNotesStore';
import { useNotebooksStore } from '../store/useNotebooksStore';
import { useProfileStore } from '../store/useProfileStore';
import { useTasksStore } from '../store/useTasksStore';
import { useWorkstreamsStore } from '../store/useWorkstreamsStore';
import { useEmailReviewStore } from '../store/useEmailReviewStore';
import { useSitemapReviewStore } from '../store/useSitemapReviewStore';
import { useTeamsAlertsStore } from '../store/useTeamsAlertsStore';
import { useRefinementsStore } from '../store/useRefinementsStore';
import { useEventsStore } from '../store/useEventsStore';
import { useMeetingDebriefStore } from '../store/useMeetingDebriefStore';
import { eventsFetchIsoRange } from '../lib/eventQueries';

const CODEX_SYNC_INTERVAL_MS = 30_000;
const RECENT_ACTION_LIMIT = 50;
const DUPLICATE_CHECK_WINDOW_MS = 1_000;

const TASK_ACTIONS = new Set([
  'task_create',
  'task_update',
  'task_complete',
  'task_delete',
  'task_restore',
  'chase_logged',
]);

type RecentAction = {
  id: string;
  kind: string;
};

/**
 * Keeps the open app in step with audited writes made through the hosted agent
 * bridge. The audit table is the inexpensive change signal; operational stores
 * are refreshed only when a new action says their data may have changed.
 */
export function useCodexSync(userId: string | undefined) {
  const initializedRef = useRef(false);
  const latestActionIdRef = useRef<string | null>(null);
  const checkingRef = useRef(false);
  const lastCheckedAtRef = useRef(0);

  const checkForChanges = useCallback(async () => {
    if (!userId || document.visibilityState === 'hidden' || checkingRef.current) return;

    const checkedAt = Date.now();
    if (checkedAt - lastCheckedAtRef.current < DUPLICATE_CHECK_WINDOW_MS) return;
    lastCheckedAtRef.current = checkedAt;
    checkingRef.current = true;

    try {
      const { data, error } = await supabase
        .from('agent_actions')
        .select('id,kind')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(RECENT_ACTION_LIMIT);

      if (error) {
        console.warn('Codex sync check failed:', error.message);
        return;
      }

      const recentActions = (data ?? []) as RecentAction[];
      const newestActionId = recentActions[0]?.id ?? null;

      const firstCheck = !initializedRef.current;
      if (!firstCheck && newestActionId === latestActionIdRef.current) return;

      const previousIndex = latestActionIdRef.current
        ? recentActions.findIndex((action) => action.id === latestActionIdRef.current)
        : -1;
      const missedCursor = firstCheck || latestActionIdRef.current !== null && previousIndex === -1;
      const changedActions = previousIndex >= 0
        ? recentActions.slice(0, previousIndex)
        : recentActions;
      const changedKinds = new Set(changedActions.map((action) => action.kind));
      const refreshTasks = missedCursor || [...changedKinds].some((kind) => TASK_ACTIONS.has(kind));
      const refreshNotes = missedCursor || ['note_create', 'note_append', 'note_triage', 'note_scratch', 'calendar_sync', 'notebook_merge'].some((kind) => changedKinds.has(kind));
      const refreshNotebooks = missedCursor || changedKinds.has('notebook_merge');
      const refreshWorkstreams = missedCursor || changedKinds.has('workstream_create') || changedKinds.has('note_workstream');
      const refreshProfile = missedCursor || ['focus_reorder', 'calendar_sync', 'task_delete', 'task_restore'].some((kind) => changedKinds.has(kind));
      const refreshCalendar = missedCursor || changedKinds.has('calendar_sync');
      const refreshEmailReview = (missedCursor || changedKinds.has('email_review_intake'))
        && useEmailReviewStore.getState().userId === userId;
      const refreshSitemapReview = (missedCursor || changedKinds.has('note_create') || changedKinds.has('note_append'))
        && useSitemapReviewStore.getState().userId === userId;
      const refreshRefinements = (missedCursor || changedKinds.has('note_create') || changedKinds.has('note_append'))
        && useRefinementsStore.getState().userId === userId;
      const refreshTeamsAlerts = (missedCursor || changedKinds.has('note_create') || changedKinds.has('note_append'))
        && useTeamsAlertsStore.getState().userId === userId;
      // Don't advance the audit cursor over a skipped refresh during an owner save.
      if (refreshEmailReview && useEmailReviewStore.getState().savingId) return;

      const refreshes: Promise<void>[] = [useAgentStore.getState().fetchAll(userId)];
      if (refreshTasks) {
        refreshes.push(useTasksStore.getState().fetchAll(userId));
      }
      if (refreshNotes) {
        refreshes.push(useNotesStore.getState().fetchAll(userId));
      }
      if (refreshNotebooks) {
        refreshes.push(useNotebooksStore.getState().fetchAll(userId));
      }
      if (refreshWorkstreams) {
        refreshes.push(useWorkstreamsStore.getState().fetchAll(userId));
      }
      if (refreshProfile) {
        refreshes.push(useProfileStore.getState().fetchProfile(userId));
      }
      if (refreshEmailReview) refreshes.push(useEmailReviewStore.getState().fetchAll(userId));
      if (refreshSitemapReview) refreshes.push(useSitemapReviewStore.getState().fetchAll(userId));
      if (refreshTeamsAlerts) refreshes.push(useTeamsAlertsStore.getState().fetchAll(userId));
      if (refreshRefinements) refreshes.push(useRefinementsStore.getState().fetchAll(userId));
      if (refreshCalendar) {
        const { fromIso, toIso } = eventsFetchIsoRange(useProfileStore.getState().profile?.timezone);
        refreshes.push(useEventsStore.getState().fetchRange(userId, fromIso, toIso));
        refreshes.push(useMeetingDebriefStore.getState().fetchRange(userId, fromIso, toIso));
      }

      await Promise.all(refreshes);
      const refreshError = useAgentStore.getState().error
        || (refreshTasks ? useTasksStore.getState().error : null)
        || (refreshNotes ? useNotesStore.getState().error : null)
        || (refreshNotebooks ? useNotebooksStore.getState().error : null)
        || (refreshWorkstreams ? useWorkstreamsStore.getState().error : null)
        || (refreshEmailReview ? useEmailReviewStore.getState().error : null)
        || (refreshSitemapReview ? useSitemapReviewStore.getState().error : null)
        || (refreshTeamsAlerts ? useTeamsAlertsStore.getState().error : null)
        || (refreshRefinements ? useRefinementsStore.getState().error : null)
        || (refreshProfile ? useProfileStore.getState().error : null)
        || (refreshCalendar ? useEventsStore.getState().error || useMeetingDebriefStore.getState().error : null);
      if (refreshError) {
        console.warn('Codex sync refresh failed; keeping the cursor for retry:', refreshError);
        return;
      }
      initializedRef.current = true;
      latestActionIdRef.current = newestActionId;
    } catch (error) {
      console.warn('Codex sync refresh failed; will retry:', error);
    } finally {
      checkingRef.current = false;
    }
  }, [userId]);

  useEffect(() => {
    initializedRef.current = false;
    latestActionIdRef.current = null;
    lastCheckedAtRef.current = 0;
    if (!userId) return;

    void checkForChanges();
    const intervalId = window.setInterval(() => void checkForChanges(), CODEX_SYNC_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkForChanges();
    };
    const onFocus = () => void checkForChanges();

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [userId, checkForChanges]);
}
