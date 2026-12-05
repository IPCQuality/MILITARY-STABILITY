import type { NavSection } from '../../shared/types/handover';

export interface AppHistoryEntry {
  __appNav: true;
  seq: number;
  nav: NavSection;
  modalReportId: string | null;
  scrollY: number;
}

const VALID_NAV_SECTIONS: ReadonlySet<NavSection> = new Set<NavSection>([
  'dashboard',
  'input',
  'history',
  'export',
  'settings',
  'admin',
]);

export function createHistoryEntry(
  nav: NavSection,
  seq: number,
  options?: {
    modalReportId?: string | null;
    scrollY?: number;
  }
): AppHistoryEntry {
  const rawScroll = options?.scrollY ?? 0;
  return {
    __appNav: true,
    seq,
    nav,
    modalReportId: options?.modalReportId ?? null,
    scrollY: Number.isFinite(rawScroll) && rawScroll > 0 ? Math.round(rawScroll) : 0,
  };
}

export function isAppHistoryEntry(value: unknown): value is AppHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AppHistoryEntry>;
  return (
    candidate.__appNav === true &&
    typeof candidate.seq === 'number' &&
    Number.isFinite(candidate.seq) &&
    typeof candidate.nav === 'string' &&
    VALID_NAV_SECTIONS.has(candidate.nav as NavSection) &&
    (candidate.modalReportId === null || typeof candidate.modalReportId === 'string') &&
    typeof candidate.scrollY === 'number' &&
    Number.isFinite(candidate.scrollY)
  );
}

export function updateHistoryEntryScroll(
  entry: AppHistoryEntry,
  scrollY: number
): AppHistoryEntry {
  const safeScroll = Number.isFinite(scrollY) && scrollY > 0 ? Math.round(scrollY) : 0;
  if (entry.scrollY === safeScroll) {
    return entry;
  }
  return {
    ...entry,
    scrollY: safeScroll,
  };
}
