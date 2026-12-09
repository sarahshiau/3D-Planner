import type { AuthState, LicenseFlags } from '../services/auth.service';

const STATE_KEY = 'son_auth_state';
const LEGACY_KEYS = ['son_session', 'sessionId', 'session', '__sonSession'];
const EMPTY_LICENSE: LicenseFlags = { enable_add_delete: 0, enable_ris: 0, enable_cellular: 0, enable_wifi: 0, enable_multi: 0 };

export function normalizeLicense(input?: Partial<LicenseFlags>): LicenseFlags {
  return { ...EMPTY_LICENSE, ...Object.fromEntries(Object.entries(input ?? {}).map(([key, value]) => [key, Number(value) === 1 ? 1 : 0])) };
}

function sessionText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function readAuthState(storage: Storage, windowSession?: unknown): AuthState | null {
  try {
    const raw = storage.getItem(STATE_KEY);
    // A present but invalid primary state must not revive an unrelated legacy credential.
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      const sessionId = sessionText(parsed?.sessionId);
      return sessionId ? { userId: sessionText(parsed.userId), sessionId, license: normalizeLicense(parsed.license) } : null;
    }
    const sessionId = [windowSession, ...LEGACY_KEYS.map(key => storage.getItem(key))].map(sessionText).find(Boolean);
    return sessionId ? { userId: '', sessionId, license: normalizeLicense() } : null;
  } catch { return null; }
}

export function persistAuthState(storage: Storage, state: AuthState | null): void {
  // Attempt each key independently so one storage failure does not leave the rest untouched.
  const values: Record<string, string | null> = {
    [STATE_KEY]: state ? JSON.stringify(state) : null,
    son_session: state?.sessionId ?? null, sessionId: state?.sessionId ?? null,
    session: null, __sonSession: null,
  };
  for (const [key, value] of Object.entries(values)) {
    try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); } catch { /* Session remains usable in memory. */ }
  }
}
