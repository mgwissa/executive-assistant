import { addDays, format, isValid, isWeekend, parseISO } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';

// Detroit Trading process (Autofinder privacy policy, effective Oct 1, 2026):
// opt-out = DBAM consumer block (email AND phone) that the cross-server job copies to Endorser dbo.Blacklist;
// deletion = separate manual purge by the deletion owners. Opt-out covers do-not-sell/share and stop-contact.
export const PRIVACY_TYPES = { opt_out: 'Opt-out · DBAM consumer block', deletion: 'Deletion · manual purge', opt_out_and_deletion: 'Opt-out + deletion', access: 'Access / copy of data', correction: 'Correction', other: 'Other privacy request' } as const;
// Types written by earlier versions of this tracker, mapped on import.
const LEGACY_TYPES: Record<string, keyof typeof PRIVACY_TYPES> = { do_not_sell_share: 'opt_out' };
/** Deadlines are counted in Eastern time, the company's business day. */
export const PRIVACY_TIMEZONE = 'America/New_York';
export const PRIVACY_STATUSES = { new: 'New', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed' } as const;
export type PrivacyType = keyof typeof PRIVACY_TYPES;
export type PrivacyStatus = keyof typeof PRIVACY_STATUSES;
export type PrivacyStep = { id: string; label: string; done: boolean };
export type PrivacyHistoryEntry = { at: string; kind: 'imported' | 'updated' | 'completed' | 'reopened' | 'edited'; status: PrivacyStatus; note: string; stepChanges: { id: string; done: boolean }[]; previousCompletion?: { at: string; note: string } };
export type PrivacyRequest = {
  requestId: string; type: PrivacyType; receivedAt: string; subjectLabel: string;
  firstName: string; lastName: string; subjectEmail: string; subjectPhone: string; subjectReference: string; summary: string; sourceUrl: string;
  dueDate: string | null; steps: PrivacyStep[]; status: PrivacyStatus; notes: string;
  completionNote: string; completedAt: string | null; createdAt: string; updatedAt: string;
  history: PrivacyHistoryEntry[];
};
export type PrivacyProgress = Pick<PrivacyRequest, 'status' | 'steps' | 'notes' | 'completionNote'>;
/** changed: requests whose export check no longer matches (something edited them after export, e.g. Copilot). */
export type PrivacyImport = { schemaVersion: 1; scope: 'all' | 'completed'; requests: PrivacyRequest[]; changed?: string[] };
/**
 * A short fingerprint of a request as exported. It only detects ACCIDENTAL edits when a file passes through
 * Copilot (a step flipped, a note or phone rewritten); it is not a security control.
 */
export function privacyCheck(r: PrivacyRequest): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(r)) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
type Deadline = { kind: 'business' | 'calendar'; days: number; label: string };
type StepTemplate = { id: string; label: string; deadline?: Deadline };
const STEP = {
  blockCheck: { id: 'block-check', label: 'In DBAM ConsumerBlockMgmt, fill the Search fields and run it; note it if they are already blocked' },
  blockContacts: { id: 'block-contacts', label: 'Have BOTH the email and the phone; look up the missing one from their lead if the request gave only one' },
  blockAdd: { id: 'block-add', label: 'Fill the Change fields, set Block Change Type to Add, choose the Change Reason and run it', deadline: { kind: 'business', days: 15, label: 'Opt-out honored (15 business days)' } },
  blockConfirm: { id: 'block-confirm', label: 'Search again and confirm the new row is in DBAM' },
  deleteHandoff: { id: 'delete-handoff', label: 'Hand off to Steve/Travis for deletion, with the name, email and phone' },
  deleteDone: { id: 'delete-done', label: 'Steve/Travis confirmed the deletion is done', deadline: { kind: 'calendar', days: 45, label: 'Request completed (45 calendar days)' } },
  ownerHandoff: { id: 'owner-handoff', label: 'Hand off to the owner of this request type' },
  ownerDone: { id: 'owner-done', label: 'The owner confirmed it is done', deadline: { kind: 'calendar', days: 45, label: 'Request completed (45 calendar days)' } },
  review: { id: 'review', label: 'Review the request and record how it was handled' },
} satisfies Record<string, StepTemplate>;
const OPT_OUT_STEPS: StepTemplate[] = [STEP.blockCheck, STEP.blockContacts, STEP.blockAdd, STEP.blockConfirm];
// Scope (Dec 21, 2026): make sure each request is processed. Contacting the consumer
// (receipt confirmation, replies) is owned elsewhere and deliberately not tracked here.
export const PRIVACY_STEP_TEMPLATES: Record<PrivacyType, StepTemplate[]> = {
  opt_out: OPT_OUT_STEPS,
  deletion: [...OPT_OUT_STEPS, STEP.deleteHandoff, STEP.deleteDone],
  opt_out_and_deletion: [...OPT_OUT_STEPS, STEP.deleteHandoff, STEP.deleteDone],
  access: [STEP.ownerHandoff, STEP.ownerDone],
  correction: [STEP.ownerHandoff, STEP.ownerDone],
  other: [STEP.review],
};
/** Where an open request stands, read from its checklist so it never drifts from what was actually checked. */
export const PRIVACY_STAGES = { block: 'Needs DBAM block', handoff: 'Send to Steve/Travis', deletion: 'With Steve/Travis', other: 'Other open', done: 'Completed' } as const;
export type PrivacyStage = keyof typeof PRIVACY_STAGES;
export function privacyStage(r: Pick<PrivacyRequest, 'status' | 'steps'>): PrivacyStage {
  if (r.status === 'completed') return 'done';
  const open = (id: string) => r.steps.some(s => s.id === id && !s.done);
  if (OPT_OUT_STEPS.some(t => open(t.id))) return 'block';
  if (open(STEP.deleteHandoff.id)) return 'handoff';
  if (open(STEP.deleteDone.id)) return 'deletion';
  return 'other';
}
const addBusinessDays = (day: string, days: number) => {
  let date = parseISO(day);
  for (let left = days; left > 0;) { date = addDays(date, 1); if (!isWeekend(date)) left--; }
  return format(date, 'yyyy-MM-dd');
};
export type PrivacyDeadline = { label: string; date: string; done: boolean };
/**
 * Policy deadlines for a request, earliest first. Counting starts the day after the Eastern-time receipt date.
 * Only weekends are skipped (holidays are not), so dates err early. A deadline is done when its step is
 * checked; checklists without that step (older imports) fall back to the request's completion.
 */
export function privacyDeadlines(r: Pick<PrivacyRequest, 'type' | 'receivedAt' | 'steps' | 'status' | 'dueDate'>): PrivacyDeadline[] {
  const received = formatInTimeZone(new Date(r.receivedAt), PRIVACY_TIMEZONE, 'yyyy-MM-dd');
  const completed = r.status === 'completed';
  const result: PrivacyDeadline[] = PRIVACY_STEP_TEMPLATES[r.type].flatMap(t => {
    if (!t.deadline) return [];
    const step = r.steps.find(s => s.id === t.id);
    const date = t.deadline.kind === 'business' ? addBusinessDays(received, t.deadline.days) : format(addDays(parseISO(received), t.deadline.days), 'yyyy-MM-dd');
    return [{ label: t.deadline.label, date, done: completed || !!step?.done }];
  });
  if (r.dueDate) result.push({ label: 'Imported due date', date: r.dueDate, done: completed });
  return result.sort((a, b) => a.date.localeCompare(b.date));
}
export const nextPrivacyDeadline = (r: Parameters<typeof privacyDeadlines>[0]) => privacyDeadlines(r).find(d => !d.done) ?? null;
/** Accepts common US formats; stores 10 digits. */
function phone(value: unknown, path: string): string {
  const raw = text(value, path, 40);
  if (!raw.trim()) return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (!/^\d{10}$/.test(digits) || /[^\d\s().+-]/.test(raw)) throw new Error(`${path}: use a 10-digit US phone number.`);
  return digits;
}
/** Change Reason values seen in the DBAM ConsumerBlockMgmt change log. */
export const DBAM_CHANGE_REASONS = ['Add Per Consumer OptOut', 'Add Per Consumer Request', 'Lending Tree Request', 'Fradulent Lead - Phone Number belongs to someone else'] as const;
export const defaultDbamReason = (type: PrivacyType) => type === 'opt_out' ? DBAM_CHANGE_REASONS[0] : DBAM_CHANGE_REASONS[1];
export const privacySubjectName = (r: Pick<PrivacyRequest, 'firstName' | 'lastName'>) => [r.firstName, r.lastName].filter(Boolean).join(' ');
export const formatPrivacyPhone = (digits: string) => /^\d{10}$/.test(digits) ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits;

export const PRIVACY_IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const PRIVACY_MAX_REQUESTS = 5000;
const token = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (v: object, k: string) => Object.prototype.hasOwnProperty.call(v, k);
function keys(value: Record<string, unknown>, allowed: string[], path: string) {
  if (Object.keys(value).some(k => !allowed.includes(k))) throw new Error(`${path}: unsupported field. Use the example format.`);
}
function text(value: unknown, field: string, max: number, required = false): string {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || value.includes('\u0000') || required && !value.trim()) throw new Error(`${field}: expected ${required ? 'non-empty ' : ''}text, at most ${max} characters.`);
  return value;
}
function stamp(value: unknown, path: string): string {
  const result = text(value, path, 40, true);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(result) || !isValid(parseISO(result))) throw new Error(`${path}: use a real ISO timestamp with timezone, e.g. 2026-12-18T15:00:00Z.`);
  return result;
}
function identity(value: unknown, path: string, max: number): string {
  const result = text(value, path, max, true);
  if (!token.test(result)) throw new Error(`${path}: use letters, numbers, dot, colon, underscore or hyphen (no spaces).`);
  return result;
}
export function isPrivacySourceUrl(value: string): boolean {
  try { const u = new URL(value); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password && !/\s/.test(value) && !Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127); }
  catch { return false; }
}
/** Recorded when a request is completed without an outcome note; the checked steps are the record. */
export const PRIVACY_DEFAULT_OUTCOME = 'All checklist steps done.';
export function privacyProgressError(progress: PrivacyProgress): string | null {
  if (!own(PRIVACY_STATUSES, progress.status)) return 'Choose a valid status.';
  if (typeof progress.notes !== 'string' || progress.notes.length > 4000 || typeof progress.completionNote !== 'string' || progress.completionNote.length > 2000) return 'Notes must be at most 4,000 characters; completion note at most 2,000.';
  if (progress.status === 'completed' && progress.steps.some(s => !s.done)) return 'Finish every checklist step before marking complete.';
  if (progress.status !== 'completed' && progress.completionNote) return 'Reopening clears the current completion note; the previous outcome stays in history.';
  return null;
}
export function parsePrivacyImport(raw: string, now = new Date().toISOString()): PrivacyImport {
  if (new TextEncoder().encode(raw).byteLength > PRIVACY_IMPORT_MAX_BYTES) throw new Error('JSON must be at most 10 MiB.');
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Error('Invalid JSON. Use an object with schemaVersion: 1 and a requests array.'); }
  if (!object(input)) throw new Error('Import must be a JSON object.');
  keys(input, ['schemaVersion', 'scope', 'exportedAt', 'requests'], 'Import');
  if (input.schemaVersion !== 1 || !Array.isArray(input.requests) || input.requests.length > PRIVACY_MAX_REQUESTS) throw new Error('Use schemaVersion: 1 and at most 5,000 requests.');
  if (input.exportedAt != null) stamp(input.exportedAt, 'exportedAt');
  const scope = input.scope ?? 'all';
  if (scope !== 'all' && scope !== 'completed') throw new Error('scope must be all or completed.');
  const seen = new Set<string>();
  const changed: string[] = [];
  const requests = input.requests.map((value: unknown, index: number): PrivacyRequest => {
    const path = `Request ${index + 1}`;
    if (!object(value)) throw new Error(`${path}: expected an object.`);
    keys(value, ['requestId', 'type', 'receivedAt', 'subjectLabel', 'firstName', 'lastName', 'subjectEmail', 'subjectPhone', 'subjectReference', 'summary', 'sourceUrl', 'dueDate', 'steps', 'status', 'notes', 'completionNote', 'completedAt', 'createdAt', 'updatedAt', 'history', 'check'], path);
    const requestId = identity(value.requestId, `${path} requestId`, 160);
    if (seen.has(requestId)) throw new Error(`${path}: duplicate requestId in this file.`);
    seen.add(requestId);
    const type = typeof value.type === 'string' && own(LEGACY_TYPES, value.type) ? LEGACY_TYPES[value.type] : value.type;
    if (typeof type !== 'string' || !own(PRIVACY_TYPES, type)) throw new Error(`${path}: unsupported request type. Use ${Object.keys(PRIVACY_TYPES).join(', ')}.`);
    const receivedAt = stamp(value.receivedAt, `${path} receivedAt`);
    const dueDate = value.dueDate == null ? null : text(value.dueDate, `${path} dueDate`, 10, true);
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !isValid(parseISO(dueDate)))) throw new Error(`${path}: dueDate must be a real YYYY-MM-DD date or null.`);
    const subjectEmail = text(value.subjectEmail, `${path} subjectEmail`, 254);
    if (subjectEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subjectEmail)) throw new Error(`${path}: invalid subjectEmail.`);
    const subjectPhone = phone(value.subjectPhone, `${path} subjectPhone`);
    const firstName = text(value.firstName, `${path} firstName`, 100).trim(), lastName = text(value.lastName, `${path} lastName`, 100).trim();
    // subjectLabel is optional when name or contact fields identify the consumer (older files always have it).
    const subjectLabel = text(value.subjectLabel, `${path} subjectLabel`, 160).trim() || [firstName, lastName].filter(Boolean).join(' ') || subjectEmail || subjectPhone;
    if (!subjectLabel) throw new Error(`${path}: give a firstName/lastName, subjectEmail, subjectPhone or subjectLabel.`);
    const sourceUrl = text(value.sourceUrl, `${path} sourceUrl`, 2000);
    if (sourceUrl && !isPrivacySourceUrl(sourceUrl)) throw new Error(`${path}: sourceUrl must be HTTPS without credentials or whitespace.`);
    if (value.steps != null && (!Array.isArray(value.steps) || value.steps.length > 50)) throw new Error(`${path}: at most 50 steps are allowed.`);
    const stepIds = new Set<string>();
    // No steps supplied: use this type's standard Detroit Trading checklist.
    const supplied = (value.steps ?? []) as unknown[];
    const stepInput: unknown[] = supplied.length ? supplied : PRIVACY_STEP_TEMPLATES[type as PrivacyType].map(t => ({ id: t.id, label: t.label }));
    const steps = stepInput.map((step: unknown, i: number): PrivacyStep => {
      if (!object(step)) throw new Error(`${path} step ${i + 1}: expected an object.`);
      keys(step, ['id', 'label', 'done'], `${path} step ${i + 1}`);
      const id = identity(step.id, `${path} step id`, 80);
      if (stepIds.has(id)) throw new Error(`${path}: duplicate step ID.`);
      stepIds.add(id);
      if (step.done !== undefined && typeof step.done !== 'boolean') throw new Error(`${path}: step done must be true or false.`);
      return { id, label: text(step.label, `${path} step label`, 300, true), done: step.done === true };
    });
    const status = value.status ?? 'new';
    if (typeof status !== 'string' || !own(PRIVACY_STATUSES, status)) throw new Error(`${path}: invalid status.`);
    const notes = text(value.notes, `${path} notes`, 4000);
    let completionNote = text(value.completionNote, `${path} completionNote`, 2000);
    if (status === 'completed' && !completionNote.trim()) completionNote = PRIVACY_DEFAULT_OUTCOME;
    const completedAt = value.completedAt == null ? null : stamp(value.completedAt, `${path} completedAt`);
    if ((status === 'completed') !== (completedAt !== null)) throw new Error(`${path}: completed requests need completedAt; open requests must not have it.`);
    const error = privacyProgressError({ status: status as PrivacyStatus, steps, notes, completionNote });
    if (error) throw new Error(`${path}: ${error}`);
    if (scope === 'completed' && status !== 'completed') throw new Error(`${path}: a completed-only export cannot contain open requests.`);
    if (value.history != null && !Array.isArray(value.history)) throw new Error(`${path}: history must be an array.`);
    const history = ((value.history ?? []) as unknown[]).map((entry, i): PrivacyHistoryEntry => {
      if (!object(entry)) throw new Error(`${path} history ${i + 1}: expected an object.`);
      keys(entry, ['at', 'kind', 'status', 'note', 'stepChanges', 'previousCompletion'], `${path} history ${i + 1}`);
      if (!['imported', 'updated', 'completed', 'reopened', 'edited'].includes(String(entry.kind)) || typeof entry.status !== 'string' || !own(PRIVACY_STATUSES, entry.status)) throw new Error(`${path}: invalid history kind/status.`);
      if (!Array.isArray(entry.stepChanges) || entry.stepChanges.length > 50) throw new Error(`${path}: invalid history stepChanges.`);
      const stepChanges = entry.stepChanges.map(change => {
        if (!object(change)) throw new Error(`${path}: invalid history step change.`);
        keys(change, ['id', 'done'], path);
        const id = identity(change.id, `${path} history step id`, 80);
        if (!stepIds.has(id) || typeof change.done !== 'boolean') throw new Error(`${path}: history references an unknown step or non-boolean progress.`);
        return { id, done: change.done };
      });
      let previousCompletion: PrivacyHistoryEntry['previousCompletion'];
      if (entry.previousCompletion != null) {
        if (entry.kind !== 'reopened' || !object(entry.previousCompletion)) throw new Error(`${path}: previousCompletion belongs to a reopened history entry.`);
        keys(entry.previousCompletion, ['at', 'note'], `${path} previousCompletion`);
        previousCompletion = { at: stamp(entry.previousCompletion.at, `${path} previous completion timestamp`), note: text(entry.previousCompletion.note, `${path} previous completion note`, 2000, true) };
      }
      return { at: stamp(entry.at, `${path} history timestamp`), kind: entry.kind as PrivacyHistoryEntry['kind'], status: entry.status as PrivacyStatus, note: text(entry.note, `${path} history note`, 4000), stepChanges, ...(previousCompletion ? { previousCompletion } : {}) };
    });
    const parsed: PrivacyRequest = { requestId, type: type as PrivacyType, receivedAt, subjectLabel, firstName, lastName, subjectEmail, subjectPhone,
      subjectReference: text(value.subjectReference, `${path} subjectReference`, 160), summary: text(value.summary, `${path} summary`, 3000, true), sourceUrl, dueDate, steps,
      status: status as PrivacyStatus, notes, completionNote, completedAt, createdAt: value.createdAt == null ? now : stamp(value.createdAt, `${path} createdAt`),
      updatedAt: value.updatedAt == null ? now : stamp(value.updatedAt, `${path} updatedAt`), history };
    if (value.check != null && value.check !== privacyCheck(parsed)) changed.push(requestId);
    return parsed;
  });
  return { schemaVersion: 1, scope, requests, ...(changed.length ? { changed } : {}) };
}

export function updatePrivacyProgress(item: PrivacyRequest, input: PrivacyProgress, now: string): PrivacyRequest {
  const progress = input.status === 'completed' && !input.completionNote.trim() ? { ...input, completionNote: PRIVACY_DEFAULT_OUTCOME } : input;
  const error = privacyProgressError(progress);
  if (error) throw new Error(error);
  if (item.steps.length !== progress.steps.length || item.steps.some((s, i) => s.id !== progress.steps[i].id || s.label !== progress.steps[i].label || typeof progress.steps[i].done !== 'boolean')) throw new Error('Checklist identity changed. Reopen the request and try again.');
  const changed = progress.steps.filter((s, i) => s.done !== item.steps[i].done).map(({ id, done }) => ({ id, done }));
  if (item.status === progress.status && !changed.length && item.notes === progress.notes && item.completionNote === progress.completionNote) return item;
  const kind = item.status === 'completed' && progress.status !== 'completed' ? 'reopened' : progress.status === 'completed' && item.status !== 'completed' ? 'completed' : 'updated';
  return { ...item, ...progress, steps: progress.steps.map(s => ({ ...s })), completedAt: progress.status === 'completed' ? item.completedAt ?? now : null, updatedAt: now,
    history: [...item.history, { at: now, kind, status: progress.status, note: progress.status === 'completed' ? progress.completionNote : progress.notes, stepChanges: changed,
      ...(kind === 'reopened' && item.completedAt ? { previousCompletion: { at: item.completedAt, note: item.completionNote } } : {}) }] };
}
export type PrivacySubject = Pick<PrivacyRequest, 'firstName' | 'lastName' | 'subjectEmail' | 'subjectPhone'>;
const SUBJECT_FIELDS = [['firstName', 'First name'], ['lastName', 'Last name'], ['subjectEmail', 'Email'], ['subjectPhone', 'Phone']] as const;
/** Validates and normalizes name/email/phone the same way an import does (phone becomes 10 digits). */
export function normalizePrivacySubject(input: PrivacySubject): PrivacySubject {
  const subjectEmail = text(input.subjectEmail, 'Email', 254).trim();
  if (subjectEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subjectEmail)) throw new Error('Email: enter a valid email address.');
  return { firstName: text(input.firstName, 'First name', 100).trim(), lastName: text(input.lastName, 'Last name', 100).trim(), subjectEmail, subjectPhone: phone(input.subjectPhone, 'Phone') };
}
/**
 * Corrects or completes the consumer's details (for example a phone found on their lead). Each change is kept in
 * history with its old and new value. A label that was derived from the old details is derived again.
 */
export function updatePrivacySubject(item: PrivacyRequest, input: PrivacySubject, now: string): PrivacyRequest {
  const next = normalizePrivacySubject(input);
  const changes = SUBJECT_FIELDS.filter(([k]) => next[k] !== item[k]);
  if (!changes.length) return item;
  if (!next.firstName && !next.lastName && !next.subjectEmail && !next.subjectPhone) throw new Error('Keep at least a name, email or phone.');
  const show = (k: keyof PrivacySubject, v: string) => !v ? '(blank)' : k === 'subjectPhone' ? formatPrivacyPhone(v) : v;
  const derived = (r: PrivacySubject) => privacySubjectName(r) || r.subjectEmail || r.subjectPhone;
  const subjectLabel = !item.subjectLabel || item.subjectLabel === derived(item) ? derived(next) : item.subjectLabel;
  return { ...item, ...next, subjectLabel, updatedAt: now, history: [...item.history, { at: now, kind: 'edited', status: item.status, stepChanges: [],
    note: `Details edited. ${changes.map(([k, label]) => `${label}: ${show(k, item[k])} → ${show(k, next[k])}`).join('; ')}` }] };
}
export type PrivacyNewRequest = PrivacySubject & { type: PrivacyType; receivedAt: string; summary: string; sourceUrl: string };
/** A request entered by hand (one Copilot missed, or a person found in another email). Validated exactly like an import. */
export function createPrivacyRequest(input: PrivacyNewRequest, now: string): PrivacyRequest {
  const subject = normalizePrivacySubject(input);
  const who = (subject.subjectEmail || privacySubjectName(subject) || subject.subjectPhone).toLowerCase().replace(/@/g, '.').replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 100);
  const requestId = `manual-${now.replace(/[-:]/g, '').replace(/\.\d+/, '')}-${who || 'consumer'}`;
  return parsePrivacyImport(JSON.stringify({ schemaVersion: 1, requests: [{ requestId, type: input.type, receivedAt: input.receivedAt, ...subject, summary: input.summary.trim(), sourceUrl: input.sourceUrl.trim(), dueDate: null }] }), now).requests[0];
}
export function serializePrivacyExport(requests: PrivacyRequest[], scope: 'all' | 'completed', now: string): string {
  return JSON.stringify({ schemaVersion: 1, scope, exportedAt: now, requests: (scope === 'all' ? requests : requests.filter(r => r.status === 'completed')).map(r => ({ ...r, check: privacyCheck(r) })) }, null, 2);
}
export function mergePrivacyImport(current: PrivacyRequest[], incoming: PrivacyRequest[]): { requests: PrivacyRequest[]; added: number; skipped: number } {
  const ids = new Set(current.map(r => r.requestId));
  const additions = incoming.filter(r => !ids.has(r.requestId));
  if (current.length + additions.length > PRIVACY_MAX_REQUESTS) throw new Error('The local workspace supports 5,000 requests. Export your current work before starting another batch.');
  const requests = [...current, ...additions];
  // Never create an export that cannot be restored under the same import contract.
  parsePrivacyImport(serializePrivacyExport(requests, 'all', '2000-01-01T00:00:00Z'));
  return { requests, added: additions.length, skipped: incoming.length - additions.length };
}
export const PRIVACY_REQUEST_EXAMPLE = {
  schemaVersion: 1,
  requests: [{ requestId: 'mail-20261218T150000Z-alex.example.test', type: 'opt_out', receivedAt: '2026-12-18T15:00:00Z', firstName: 'Alex', lastName: 'Fictional', subjectEmail: 'alex@example.test', subjectPhone: '(555) 010-0001', summary: 'Example only: asks us to stop selling their information and stop contacting them.', sourceUrl: 'https://example.test/requests/001', dueDate: null },
  { requestId: 'mail-20261218T160000Z-sam.example.test', type: 'opt_out_and_deletion', receivedAt: '2026-12-18T16:00:00Z', firstName: 'Sam', lastName: 'Fictional', subjectEmail: 'sam@example.test', summary: 'Example only: asks to be removed from all lists and to have their data deleted.', dueDate: null }],
};
/** Saved as the Copilot scheduled task's instructions; each run starts fresh, so it must stand alone. */
export const PRIVACY_COPILOT_INSTRUCTIONS = `You run my Autofinder privacy-request intake (optout@autofinder.com and forwards) as a daily scheduled task. Every run starts fresh: everything you need is in these instructions and in the files below. Never rely on an earlier chat. These instructions replace any older rules saved in this task.

FILES (all in my Cowork folder, not in a task folder)
- My tracker export (input): the newest file named privacy-requests-all-*.json or autofinder_tracker_export.json, judged by its "exportedAt" value. Each one is a complete copy of my tracker.
- Your ledger: keep tracking every email you have reviewed (exported or excluded) as you do now.
- Your output: ONE file per run named autofinder_privacy_requests_final_YYYY-MM-DD.json (today's date in Eastern time). If today's file already exists, overwrite it with this run's result. Never save any other JSON file, and never save an empty or partial one.

THE FINAL FILE IS THE ONLY FILE I IMPORT, SO IT MUST BE COMPLETE
I may have lost my tracker (it is not saved anywhere else), so the final file must always hold my whole list. Format: {"schemaVersion": 1, "scope": "all", "requests": [...]}, with requests in this order:
1. EVERY request from my newest tracker export, copied EXACTLY as it is, in the same order, with every field and value unchanged, including "check", steps, status, notes and history. Do not fix, reformat, merge, complete or drop anything. The tracker uses "check" to catch any change.
2. EVERY request your ledger lists as exported that is not in that export, from any earlier day, not just today. These are requests I never imported. Rebuild each one from its email using the fields below.
3. Every new request email found in this run.
A request counts as already in the export if it has the same requestId, or the same consumer (same subjectEmail, or same name and phone digits). No requestId may appear twice. Because of step 2, running twice in one day gives the same complete file, never an empty one.
If no tracker export exists, begin your reply with "NO TRACKER EXPORT FOUND", skip step 1, and put every exported request from your ledger in step 2, so I can rebuild my list from the file.
Show the final JSON in your reply as well as saving it.

FIELDS FOR EACH REQUEST YOU BUILD (steps 2 and 3), exactly these:
- requestId: "mail-" + the received time in UTC as yyyyMMddTHHmmssZ + "-" + the sender email with "@" replaced by ".". Never change it for the same email.
- type: "opt_out" (stop selling/sharing, stop contacting, remove me from lists, unsubscribe, do not call), "deletion" (delete my data, right to be forgotten), "opt_out_and_deletion" (asks for both), "access" (copy of my data), "correction", or "other".
- receivedAt: ISO timestamp with timezone, e.g. 2026-12-18T15:00:00Z.
- firstName, lastName: the consumer's name as written, split into first and last; "" if not given.
- subjectEmail: the consumer's own email (the one they used on the site if they say so), or "". Never the email of an authorized agent, lawyer or service writing for them.
- subjectPhone: the consumer's phone number if the email includes one, else "".
- summary: one or two sentences on exactly what they asked for.
- sourceUrl: an https link to the email (Outlook web link), or "".
- dueDate: null.
Never write "check", steps, status or notes on a request you build; the tracker adds the checklist and deadlines.
ONE RECORD PER CONSUMER (this replaces any older "one email is one record" rule): if one email covers several consumers (for example an authorized agent writing for several people), make one request per consumer. Add "-p1", "-p2", ... to the requestId in the order the email lists them, keep the same receivedAt and sourceUrl, and start each summary with "Person N of M in one request:" and the agent's name. An agent writing for ONE consumer is one request without "-p1". In your ledger one email can map to several requestIds; count emails by email, not by request.
Do not make requests from legal notices or lawsuit demands (law firms, "notice of dispute", arbitration, settlement demands). List those separately under "Send to legal" with the sender, date and subject. If a legal notice names a consumer who also asks to opt out or be deleted, tell me and I will add that person by hand.

READING MY TRACKER EXPORT
It has the fields above, plus:
- scope: "all" = every request (full backup); "completed" = completed requests only. Only use "all" exports as input.
- requestId starting "manual-": a request I added by hand, not from an email. Keep it, and treat that consumer as already present.
- firstName, lastName, subjectEmail, subjectPhone: the CURRENT details. I may have corrected them or added a phone found on the consumer's lead, so they can differ from the original email; the export wins. Phones are 10 digits.
- steps: the checklist, each {id, label, done}. Step ids: block-check (searched DBAM for an existing block), block-contacts (have both email and phone), block-add (added the DBAM consumer block), block-confirm (confirmed the block row exists), delete-handoff (sent to Steve/Travis for deletion), delete-done (Steve/Travis confirmed deletion), owner-handoff / owner-done (access or correction sent to its owner / done), review.
- Stage, worked out from the steps (it is not a field): any block-* step not done = "Needs DBAM block"; else delete-handoff not done = "Send to Steve/Travis"; else delete-done not done = "With Steve/Travis". Trust the steps over status; status can lag behind.
- status: new, in_progress, waiting or completed. completedAt is when it was marked complete. completionNote is my outcome; "All checklist steps done." means nothing unusual.
- notes: my working notes (for example waiting on legal, or no lead found for an email).
- history: an audit trail, oldest first. kind "imported", "updated", "completed", "reopened", or "edited" (details changed; the note lists each field as old → new).
- check, createdAt, updatedAt, exportedAt: tracker bookkeeping. Copy them, never change them.
A request is handled when status is "completed". The opt-out itself is done once block-add and block-confirm are done, even if the request is still open waiting on a deletion.

YOUR REPLY, AFTER THE JSON
1. One line: "Final file: N requests = A copied from my export of <its exportedAt> + B I never imported + C new today." Check that the numbers add up.
2. Counts of open requests by stage (Needs DBAM block, Send to Steve/Travis, With Steve/Travis, other open) and how many are completed.
3. Open requests past a deadline or within 3 days of one: the DBAM block is due 15 business days after receivedAt (Eastern time, weekends skipped); deletion, access and correction are due 45 calendar days after. Give the name, requestId, stage and due date.
4. Who is waiting on Steve/Travis (stage "With Steve/Travis"), oldest first.
5. Opt-outs and deletions still missing an email or phone (the DBAM block needs both).
6. Anything that looks like a legal notice rather than a privacy request, so I can close it as sent to legal.
Keep it to these lists.`;
