import {
  MACHINE_OPTIONS,
  type MachineInput,
  type MachineItem,
  type UserProfile,
} from '../../shared/types/handover';

export const MACHINE_NAME_MAX_LENGTH = 64;
export const MACHINE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function canManageMachines(
  user: Pick<UserProfile, 'role' | 'approvalStatus'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.approvalStatus === 'pending' || user.approvalStatus === 'rejected') {
    return false;
  }
  return user.role === 'admin' || user.role === 'supervisor';
}

export function normalizeMachineName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function buildMachineDocId(rawName: string): string {
  const normalized = normalizeMachineName(rawName).toUpperCase();
  const sanitized = normalized
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '');
  const base = sanitized || 'MESIN';
  const id = `M_${base}`.slice(0, 128);
  return MACHINE_ID_PATTERN.test(id) ? id : 'M_MESIN';
}

export const DEFAULT_MACHINES: readonly MachineItem[] = MACHINE_OPTIONS.map(
  (name) => ({
    id: buildMachineDocId(name),
    name,
    source: 'default' as const,
  })
);

export function validateMachineInput(input: MachineInput): {
  valid: boolean;
  name: string;
  id: string;
  errors: Partial<Record<keyof MachineInput, string>>;
} {
  const name = normalizeMachineName(input.name ?? '');
  const errors: Partial<Record<keyof MachineInput, string>> = {};

  if (!name) {
    errors.name = 'Nama mesin wajib diisi.';
  } else if (name.length > MACHINE_NAME_MAX_LENGTH) {
    errors.name = `Nama mesin maksimal ${MACHINE_NAME_MAX_LENGTH} karakter.`;
  } else if (!/^[A-Za-z0-9][A-Za-z0-9\s\-_/.()]*$/.test(name)) {
    errors.name =
      'Nama mesin harus diawali huruf/angka dan hanya boleh berisi huruf, angka, spasi, -, _, /, ., atau tanda kurung.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    name,
    id: name ? buildMachineDocId(name) : '',
    errors,
  };
}

export const DELETE_HOLD_DURATION_MS = 2500;

export function isDeleteHoldComplete(
  elapsedMs: number,
  requiredMs = DELETE_HOLD_DURATION_MS
): boolean {
  return elapsedMs >= requiredMs;
}

export const DELETED_MACHINES_STORAGE_KEY = 'ms_deleted_machine_keys_v1';

export function readDeletedMachineKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_MACHINES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((k) => String(k).toUpperCase()));
    }
  } catch {
    // Ignore
  }
  return new Set();
}

export function writeDeletedMachineKeys(keys: Iterable<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const list = Array.from(keys).map((k) => String(k).toUpperCase());
    window.localStorage.setItem(DELETED_MACHINES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore
  }
}

export function recordDeletedMachineKey(key: string): Set<string> {
  const current = readDeletedMachineKeys();
  current.add(key.trim().toUpperCase());
  writeDeletedMachineKeys(current);
  return current;
}

export function clearDeletedMachineKey(key: string): Set<string> {
  const current = readDeletedMachineKeys();
  current.delete(key.trim().toUpperCase());
  writeDeletedMachineKeys(current);
  return current;
}

export function mergeMachines(
  firestoreMachines: readonly MachineItem[],
  defaults: readonly MachineItem[] = DEFAULT_MACHINES,
  deletedKeys: ReadonlySet<string> = readDeletedMachineKeys()
): MachineItem[] {
  const byKey = new Map<string, MachineItem>();
  const orderedKeys: string[] = [];

  // 1. Mesin dari Firebase tampil lebih dulu agar penambahan Admin/Supervisor langsung terlihat
  for (const item of firestoreMachines) {
    const name = normalizeMachineName(item.name);
    if (!name) continue;
    const key = name.toUpperCase();
    if (deletedKeys.has(key) || (item.id && deletedKeys.has(item.id.toUpperCase()))) {
      continue;
    }
    if (!byKey.has(key)) {
      orderedKeys.push(key);
    }
    byKey.set(key, {
      ...item,
      id: item.id && MACHINE_ID_PATTERN.test(item.id) ? item.id : buildMachineDocId(name),
      name,
      source: 'firebase',
    });
  }

  // 2. Mesin bawaan aplikasi sebagai fallback (lewati yang sudah dihapus)
  for (const item of defaults) {
    const name = normalizeMachineName(item.name);
    if (!name) continue;
    const key = name.toUpperCase();
    const docId = item.id || buildMachineDocId(name);
    if (deletedKeys.has(key) || deletedKeys.has(docId.toUpperCase())) {
      continue;
    }
    if (!byKey.has(key)) {
      orderedKeys.push(key);
      byKey.set(key, {
        ...item,
        id: docId,
        name,
        source: 'default',
      });
    }
  }

  return orderedKeys
    .map((key) => byKey.get(key))
    .filter((item): item is MachineItem => Boolean(item));
}

export function extractMachineNames(
  machines: readonly MachineItem[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of machines) {
    const name = normalizeMachineName(item.name);
    if (!name) continue;
    const key = name.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function searchMachines(
  catalog: readonly MachineItem[],
  rawQuery: string,
  limitCount = 200
): MachineItem[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) {
    return catalog.slice(0, limitCount);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: { item: MachineItem; score: number }[] = [];

  for (const item of catalog) {
    const nameLower = item.name.toLowerCase();
    let allTokensMatch = true;
    for (const token of tokens) {
      if (!nameLower.includes(token)) {
        allTokensMatch = false;
        break;
      }
    }
    if (!allTokensMatch) continue;

    let score = 200;
    if (nameLower === trimmed) {
      score = 1000;
    } else if (nameLower.startsWith(trimmed)) {
      score = 800;
    } else if (nameLower.includes(trimmed)) {
      score = 500;
    }

    if (item.source === 'firebase') {
      score += 10;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.name.localeCompare(b.item.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  return scored.slice(0, limitCount).map((entry) => entry.item);
}
