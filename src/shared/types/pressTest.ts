import type { ShiftType } from './handover';

export const PRESS_TEST_CATEGORIES = [
  'OH',
  'Bocor Bocor',
  'Trial / Khusus',
] as const;
export type PressTestCategory = (typeof PRESS_TEST_CATEGORIES)[number];

export const PRESS_TEST_LEAK_TYPES = [
  'PH',
  'PV',
  'EC',
  'Luka Kemasan',
] as const;
export type PressTestPresetLeakType = (typeof PRESS_TEST_LEAK_TYPES)[number];

export const PRESS_TEST_TURUNAN_PRESETS = [5, 10] as const;

export const PRESS_TEST_MAX_LEAK_ITEMS = 10;
export const PRESS_TEST_MAX_PHOTO_BYTES = 205 * 1024;
export const PRESS_TEST_MAX_PHOTO_DATA_URL_LENGTH = 290_000;
export const PRESS_TEST_MAX_TOTAL_PHOTOS = 3;

export type PressTestNavSection = 'home' | 'export' | 'profile' | 'admin';

export interface PressTestLeakItem {
  leakType: string;
  lineNozzle: string;
  photoDataUrl?: string;
}

export interface PressTestRecord {
  id: string;
  workspaceId: string;
  reportDate: string; // YYYY-MM-DD
  shift: ShiftType;
  machine: string;
  variant: string;
  category: PressTestCategory;
  turunanCount: number;
  hasLeak: boolean;
  leaks: PressTestLeakItem[];
  notes: string;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
  syncStatus?: 'pending' | 'synced';
}

export interface PressTestFormInput {
  reportDate: string;
  shift: ShiftType;
  machine: string;
  variant: string;
  category: PressTestCategory;
  turunanCount: number;
  hasLeak: boolean;
  leaks: PressTestLeakItem[];
  notes: string;
}

export interface PressTestFilters {
  startDate: string;
  endDate: string;
  machine: string | 'ALL';
  category: PressTestCategory | 'ALL';
  status: 'ALL' | 'OK' | 'LEAK';
  shift: ShiftType | 'ALL';
}
