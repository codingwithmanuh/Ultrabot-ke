export interface StoredDraft<T> {
  data: T;
  updatedAt: number;
  pendingSync?: boolean;
}

export function readLocalDraft<T>(key: string): StoredDraft<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft<T>;
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalDraft<T>(key: string, data: T, pendingSync = false): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: StoredDraft<T> = {
      data,
      updatedAt: Date.now(),
      pendingSync,
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // ignore storage quota or private mode failures
  }
}

export function clearLocalDraft(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
