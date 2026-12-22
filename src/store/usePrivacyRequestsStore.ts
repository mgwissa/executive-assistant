import { create } from 'zustand';
import { mergePrivacyImport, parsePrivacyImport, serializePrivacyExport, updatePrivacyProgress, updatePrivacySubject } from '../lib/privacyRequests';
import type { PrivacyImport, PrivacyProgress, PrivacyRequest, PrivacySubject } from '../lib/privacyRequests';

type State = {
  ownerId: string | null; requests: PrivacyRequest[]; revision: number; drafts: Record<string, PrivacyProgress>;
  setOwner: (ownerId: string) => void;
  importRequests: (ownerId: string, payload: PrivacyImport) => { added: number; skipped: number };
  update: (ownerId: string, requestId: string, expectedUpdatedAt: string, progress: PrivacyProgress) => PrivacyRequest;
  updateSubject: (ownerId: string, requestId: string, expectedUpdatedAt: string, subject: PrivacySubject) => PrivacyRequest;
  putDraft: (ownerId: string, requestId: string, progress: PrivacyProgress | null) => void;
  clear: () => void;
};
const initial = { ownerId: null, requests: [], revision: 0, drafts: {} };
// Intentionally memory-only. No Supabase, browser storage, provider, sync or telemetry.
export const usePrivacyRequestsStore = create<State>((set, get) => ({
  ...initial,
  setOwner: ownerId => { if (get().ownerId !== ownerId) set({ ...initial, ownerId }); },
  importRequests: (ownerId, payload) => {
    if (get().ownerId !== ownerId) throw new Error('The app session changed. Reopen Privacy Requests.');
    // Validate the entire payload again at the state boundary; do not trust UI preview.
    const valid = parsePrivacyImport(JSON.stringify({ schemaVersion: payload.schemaVersion, scope: payload.scope, requests: payload.requests }));
    const result = mergePrivacyImport(get().requests, valid.requests);
    if (result.added) set({ requests: result.requests, revision: get().revision + 1 });
    return { added: result.added, skipped: result.skipped };
  },
  update: (ownerId, requestId, expectedUpdatedAt, progress) => {
    if (get().ownerId !== ownerId) throw new Error('The app session changed. Reopen Privacy Requests.');
    const current = get().requests.find(r => r.requestId === requestId);
    if (!current || current.updatedAt !== expectedUpdatedAt) throw new Error('This request changed. Load its latest progress before saving.');
    // Ensure a second save within the same millisecond still has a distinct version.
    const now = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
    const saved = updatePrivacyProgress(current, progress, now);
    if (saved === current) return current;
    const requests = get().requests.map(r => r.requestId === requestId ? saved : r);
    parsePrivacyImport(serializePrivacyExport(requests, 'all', now));
    const drafts = { ...get().drafts }; delete drafts[requestId];
    set({ requests, revision: get().revision + 1, drafts });
    return saved;
  },
  updateSubject: (ownerId, requestId, expectedUpdatedAt, subject) => {
    if (get().ownerId !== ownerId) throw new Error('The app session changed. Reopen Privacy Requests.');
    const current = get().requests.find(r => r.requestId === requestId);
    if (!current || current.updatedAt !== expectedUpdatedAt) throw new Error('This request changed. Reopen its details and try again.');
    const now = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
    const saved = updatePrivacySubject(current, subject, now);
    if (saved === current) return current;
    const requests = get().requests.map(r => r.requestId === requestId ? saved : r);
    parsePrivacyImport(serializePrivacyExport(requests, 'all', now));
    set({ requests, revision: get().revision + 1 });
    return saved;
  },
  putDraft: (ownerId, requestId, progress) => {
    if (get().ownerId !== ownerId || !get().requests.some(r => r.requestId === requestId)) return;
    if (get().drafts[requestId] === progress || !progress && !get().drafts[requestId]) return;
    const drafts = { ...get().drafts };
    if (progress) drafts[requestId] = progress; else delete drafts[requestId];
    set({ drafts });
  },
  clear: () => set(initial),
}));
