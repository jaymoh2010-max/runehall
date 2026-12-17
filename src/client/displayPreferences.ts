export type ContrastSetting = "auto" | "high" | "normal";

export interface DisplayPreferences {
  contrast: ContrastSetting;
}

const STORAGE_KEY = "runehall:display:v1";
const listeners = new Set<() => void>();
let current: DisplayPreferences = loadPreferences();

function normalizeContrast(value: unknown): ContrastSetting {
  return value === "high" || value === "normal" ? value : "auto";
}

function loadPreferences(): DisplayPreferences {
  if (typeof window === "undefined") return { contrast: "auto" };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { contrast: "auto" };
    const parsed = JSON.parse(raw) as { contrast?: unknown };
    return { contrast: normalizeContrast(parsed?.contrast) };
  } catch {
    return { contrast: "auto" };
  }
}

function persist(preferences: DisplayPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Storage can be unavailable in private browsing; the in-session setting
    // still applies.
  }
}

export function applyDisplayPreferences(preferences: DisplayPreferences = current): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (preferences.contrast === "auto") delete root.dataset.contrast;
  else root.dataset.contrast = preferences.contrast;
}

export function getDisplayPreferences(): DisplayPreferences {
  return current;
}

export function setContrastSetting(contrast: ContrastSetting): void {
  const next = normalizeContrast(contrast);
  current = { contrast: next };
  persist(current);
  applyDisplayPreferences(current);
  for (const listener of listeners) listener();
}

export function subscribeDisplayPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function systemPrefersHighContrast(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-contrast: more)").matches;
}

export function effectiveHighContrast(
  preference: ContrastSetting = current.contrast,
  systemPreference = systemPrefersHighContrast()
): boolean {
  return preference === "high" || (preference === "auto" && systemPreference);
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    current = loadPreferences();
    applyDisplayPreferences(current);
    for (const listener of listeners) listener();
  });
}
