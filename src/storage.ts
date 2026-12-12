/** localStorage with an in-memory fallback (sandboxed iframes may throw). */
const mem = new Map<string, string>();
export const store = {
  get(key: string): string | null {
    try { const v = localStorage.getItem(key); if (v !== null) return v; } catch { /* blocked */ }
    return mem.get(key) ?? null;
  },
  set(key: string, value: string): void {
    mem.set(key, value);
    try { localStorage.setItem(key, value); } catch { /* blocked */ }
  },
};
