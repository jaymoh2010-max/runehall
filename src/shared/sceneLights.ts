import type { SceneLight } from "./types";
import { normalizeLightColor } from "./lighting";

export const SCENE_LIGHT_LIMIT = 200;
const MAX_RADIUS = 20_000;
const MAX_POSITION = 10_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeSceneLight(value: unknown): SceneLight | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim().slice(0, 80) : "";
  if (!id) return null;
  const dimRadius = clamp(finite(record.dimRadius, 0), 0, MAX_RADIUS);
  const brightRaw = clamp(finite(record.brightRadius, 0), 0, MAX_RADIUS);
  const brightRadius = Math.min(brightRaw, dimRadius);
  if (brightRadius <= 0 && dimRadius <= 0) return null;
  return {
    id,
    x: clamp(finite(record.x, 0), 0, MAX_POSITION),
    y: clamp(finite(record.y, 0), 0, MAX_POSITION),
    brightRadius: Math.round(brightRadius * 10) / 10,
    dimRadius: Math.round(dimRadius * 10) / 10,
    color: normalizeLightColor(record.color),
    intensity: Math.round(clamp(finite(record.intensity, 1), 0, 2) * 100) / 100,
    shadows: record.shadows !== false,
  };
}

export function normalizeSceneLights(value: unknown): SceneLight[] {
  if (!Array.isArray(value)) return [];
  const lights: SceneLight[] = [];
  const seen = new Set<string>();
  for (const entry of value.slice(0, SCENE_LIGHT_LIMIT * 2)) {
    const light = normalizeSceneLight(entry);
    if (!light || seen.has(light.id)) continue;
    seen.add(light.id);
    lights.push(light);
    if (lights.length >= SCENE_LIGHT_LIMIT) break;
  }
  return lights;
}
