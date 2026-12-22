import { useLocation } from 'react-router-dom';

export type View =
  | 'dashboard'
  | 'calendar'
  | 'links'
  | 'notes'
  | 'email-review'
  | 'privacy-requests'
  | 'sitemap-review'
  | 'teams-alerts'
  | 'refinements'
  | 'owed'
  | 'tasks'
  | 'profile'
  | 'time'
  | 'routine'
  | 'assistant'
  | 'memory'
  | 'activity'
  | 'agent';

export const VIEW_PATHS: Record<View, string> = {
  dashboard: '/dashboard',
  calendar: '/calendar',
  links: '/links',
  owed: '/owed',
  tasks: '/tasks',
  notes: '/notes',
  'email-review': '/email-review',
  'privacy-requests': '/privacy-requests',
  'sitemap-review': '/sitemap-review',
  'teams-alerts': '/teams-alerts',
  refinements: '/refinements',
  profile: '/profile',
  time: '/time',
  routine: '/routine',
  assistant: '/assistant',
  memory: '/memory',
  activity: '/activity',
  agent: '/agent',
};

const PATH_TO_VIEW: Record<string, View> = {
  '/dashboard': 'dashboard',
  '/calendar': 'calendar',
  '/links': 'links',
  '/owed': 'owed',
  '/tasks': 'tasks',
  '/notes': 'notes',
  '/email-review': 'email-review',
  '/privacy-requests': 'privacy-requests',
  '/sitemap-review': 'sitemap-review',
  '/teams-alerts': 'teams-alerts',
  '/refinements': 'refinements',
  '/profile': 'profile',
  '/time': 'time',
  '/routine': 'routine',
  '/assistant': 'assistant',
  '/memory': 'memory',
  '/activity': 'activity',
  '/agent': 'agent',
};

export function viewPath(view: View): string {
  return VIEW_PATHS[view];
}

/** Map pathname to a shell view, or null for `/` or unrecognized paths. */
export function pathnameToView(pathname: string): View | null {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/') return null;
  return PATH_TO_VIEW[p] ?? null;
}

export function useActiveView(): View {
  const { pathname } = useLocation();
  return pathnameToView(pathname) ?? 'dashboard';
}
