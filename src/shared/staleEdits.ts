import type { TokenCondition, TokenEditExpectation } from "./types";
import { normalizeTokenConditions } from "./tokens";

/**
 * Optimistic-concurrency helpers for table edits that replace state wholesale.
 * Without them, a GM working from a stale view silently overwrites a newer
 * change (last write wins).
 */

/** 32-bit FNV-1a, hex. Stable across server and browser; not for security. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Version of the stored initiative state. It is a content hash, so it needs no
 * schema column; an A-B-A change hashes the same, which is safe because the
 * state really is the same again.
 */
export function initiativeVersion(storedEntries: string, round: number, turnIndex: number): string {
  return fnv1a(`${round}|${turnIndex}|${storedEntries || "[]"}`);
}

export type { TokenEditExpectation };

function conditionsKey(value: unknown): string {
  return JSON.stringify(
    normalizeTokenConditions(value)
      .map((condition) => [condition.name.toLowerCase(), condition.value ?? null])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  );
}

/**
 * Fields whose current value no longer matches what the editor saw. Fields
 * without an expectation are not checked, so older clients keep working.
 */
export function staleTokenFields(
  current: { hpCurrent: number | null; conditions: unknown },
  expected: TokenEditExpectation | null | undefined
): ("hpCurrent" | "conditions")[] {
  if (!expected || typeof expected !== "object") return [];
  const stale: ("hpCurrent" | "conditions")[] = [];
  if ("hpCurrent" in expected && expected.hpCurrent !== undefined) {
    const want = expected.hpCurrent === null ? null : Math.round(Number(expected.hpCurrent));
    const have = current.hpCurrent === null ? null : Math.round(Number(current.hpCurrent));
    if (want !== have) stale.push("hpCurrent");
  }
  if ("conditions" in expected && expected.conditions !== undefined) {
    if (conditionsKey(expected.conditions) !== conditionsKey(current.conditions)) {
      stale.push("conditions");
    }
  }
  return stale;
}

/** Expectations for a token patch, taken from the token as the editor last saw it. */
export function tokenEditExpectation(
  seen: { hpCurrent: number | null; conditions?: TokenCondition[] } | undefined,
  patch: { hpCurrent?: unknown; conditions?: unknown }
): TokenEditExpectation | undefined {
  if (!seen) return undefined;
  const expected: TokenEditExpectation = {};
  if (patch.hpCurrent !== undefined) expected.hpCurrent = seen.hpCurrent;
  if (patch.conditions !== undefined) expected.conditions = seen.conditions ?? [];
  return Object.keys(expected).length ? expected : undefined;
}
