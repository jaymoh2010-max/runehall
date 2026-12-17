import { useEffect, useState } from "react";
import { Contrast } from "lucide-react";
import {
  effectiveHighContrast,
  getDisplayPreferences,
  setContrastSetting,
  subscribeDisplayPreferences,
  systemPrefersHighContrast,
} from "../displayPreferences";

export function useHighContrast() {
  const [preference, setPreference] = useState(() => getDisplayPreferences().contrast);
  const [systemHigh, setSystemHigh] = useState(systemPrefersHighContrast);

  useEffect(() => {
    const unsubscribe = subscribeDisplayPreferences(() => {
      setPreference(getDisplayPreferences().contrast);
    });
    const media =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-contrast: more)")
        : null;
    const onChange = () => setSystemHigh(Boolean(media?.matches));
    media?.addEventListener?.("change", onChange);
    return () => {
      unsubscribe();
      media?.removeEventListener?.("change", onChange);
    };
  }, []);

  const effective = effectiveHighContrast(preference, systemHigh);
  return {
    preference,
    effective,
    toggle: () => setContrastSetting(effective ? "normal" : "high"),
  };
}

export function HighContrastToggle({ className = "icon-btn" }: { className?: string }) {
  const { effective, toggle } = useHighContrast();
  return (
    <button
      type="button"
      className={`${className} high-contrast-toggle ${effective ? "is-active" : ""}`.trim()}
      aria-label="High contrast"
      aria-pressed={effective}
      title={`High contrast: ${effective ? "on" : "off"}`}
      onClick={toggle}
    >
      <Contrast size={16} />
    </button>
  );
}
