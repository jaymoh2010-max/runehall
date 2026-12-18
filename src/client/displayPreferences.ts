export type ContrastSetting = "auto" | "high" | "normal";

/**
 * How the table shows the shared dice tray.
 * - `full`: animate every visible roll.
 * - `short`: animate every roll with a quick tumble and short hold.
 * - `mine`: animate only rolls you made; other rolls stay in chat.
 * - `off`: never show the tray; rolls stay in chat.
 */
export type DiceAnimationSetting = "full" | "short" | "mine" | "off";

export const DICE_ANIMATION_OPTIONS: { value: DiceAnimationSetting; label: string }[] = [
  { value: "full", label: "All rolls" },
  { value: "short", label: "All rolls, quick" },
  { value: "mine", label: "Only my rolls" },
  { value: "off", label: "Off (chat only)" },
];

export interface DisplayPreferences {
  contrast: ContrastSetting;
  dice: DiceAnimationSetting;
}

const STORAGE_KEY = "runehall:display:v1";
const DEFAULTS: DisplayPreferences = { contrast: "auto", dice: "full" };
const listeners = new Set<() => void>();
let current: DisplayPreferences = loadPreferences();

function normalizeContrast(value: unknown): ContrastSetting {
  return value === "high" || value === "normal" ? value : "auto";
}

export function normalizeDiceAnimation(value: unknown): DiceAnimationSetting {
  return value === "short" || value === "mine" || value === "off" ? value : "full";
}

function loadPreferences(): DisplayPreferences {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as { contrast?: unknown; dice?: unknown };
    return {
      contrast: normalizeContrast(parsed?.contrast),
      dice: normalizeDiceAnimation(parsed?.dice),
    };
  } catch {
    return { ...DEFAULTS };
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

function update(next: DisplayPreferences): void {
  current = next;
  persist(current);
  applyDisplayPreferences(current);
  for (const listener of listeners) listener();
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
  update({ ...current, contrast: normalizeContrast(contrast) });
}

export function setDiceAnimationSetting(dice: DiceAnimationSetting): void {
  update({ ...current, dice: normalizeDiceAnimation(dice) });
}

/** Whether a live roll should open the dice tray for this viewer. */
export function shouldRevealRoll(setting: DiceAnimationSetting, isOwnRoll: boolean): boolean {
  if (setting === "off") return false;
  if (setting === "mine") return isOwnRoll;
  return true;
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
