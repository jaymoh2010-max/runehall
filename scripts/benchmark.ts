#!/usr/bin/env tsx
/**
 * Deterministic map-tiling and screen-reader-summary microbenchmarks.
 * Budgets are intentionally generous to stay stable on slow CI runners while
 * still catching accidental O(scene-area) tile work or repeated full-map scans.
 */
import { performance } from "node:perf_hooks";
import { mapTilesFor, visibleMapTiles, visibleSceneRect } from "../src/shared/mapTiles";
import { buildMapSummary } from "../src/shared/mapSummary";
import type { InitiativeEntry, Token } from "../src/shared/types";

function measure(label: string, iterations: number, budgetMs: number, fn: () => void): number {
  for (let warm = 0; warm < 20; warm += 1) fn();
  const start = performance.now();
  for (let index = 0; index < iterations; index += 1) fn();
  const elapsed = performance.now() - start;
  const perOp = elapsed / iterations;
  const status = elapsed <= budgetMs ? "PASS" : "FAIL";
  console.log(
    `${status}  ${label}: ${elapsed.toFixed(1)} ms for ${iterations} iterations (${perOp.toFixed(3)} ms/op, budget ${budgetMs} ms)`
  );
  if (elapsed > budgetMs) process.exitCode = 1;
  return elapsed;
}

const tiles = mapTilesFor(6000, 4000);
if (tiles.length !== 24) throw new Error(`Expected 24 tiles, got ${tiles.length}`);

const viewport = visibleSceneRect(0, 0, 0.5, 1200, 800);
let visibleCount = 0;
measure("visible tile query (large 6000x4000 map)", 20_000, 500, () => {
  visibleCount = visibleMapTiles(tiles, viewport).length;
});
if (!(visibleCount > 0 && visibleCount < tiles.length)) {
  throw new Error(`Expected a visible tile subset, got ${visibleCount}/${tiles.length}`);
}

const baseToken = (index: number): Token => ({
  id: `tok_${index}`,
  sceneId: "scene_bench",
  name: `Combatant ${index}`,
  imageUrl: null,
  characterId: index % 2 === 0 ? `char_${index}` : null,
  monsterId: index % 2 === 1 ? `mon_${index}` : null,
  companionId: null,
  ownerId: `user_${index % 8}`,
  x: (index % 40) * 70,
  y: Math.floor(index / 40) * 70,
  size: 1,
  visionRadius: 60,
  lightRadius: 0,
  lightColor: "#ffd27d",
  visionMode: "normal",
  color: "#c8a96b",
  hpCurrent: 10,
  hpMax: 10,
  ac: 16,
  conditions: index % 5 === 0 ? [{ name: "Frightened", value: 1, duration: 2 }] : [],
  turnEffects: {
    fastHealing: 0,
    fastHealingActive: false,
    fastHealingNote: "",
    regeneration: 0,
    regenerationActive: false,
    regenerationNote: "",
    regenerationDeactivatedBy: [],
    persistentDamage: [],
  },
  hidden: index % 11 === 0,
  locked: false,
  sortOrder: index,
});
const tokens = Array.from({ length: 120 }, (_, index) => baseToken(index));
const initiative: InitiativeEntry[] = tokens.slice(0, 40).map((entry, index) => ({
  id: `init_${index}`,
  tokenId: entry.id,
  name: entry.name,
  initiative: 20 - index,
  color: entry.color,
  ownerId: entry.ownerId,
  sceneId: entry.sceneId,
}));
let summaryLines = 0;
measure("screen-reader summary (120 tokens)", 2_000, 500, () => {
  const summary = buildMapSummary({
    sceneName: "Benchmark Hall",
    width: 6000,
    height: 4000,
    gridSize: 70,
    tokens,
    isGm: true,
    selectedTokenId: "tok_42",
    initiative,
    round: 3,
    turnIndex: 4,
  });
  summaryLines = summary.tokens.length;
});
if (summaryLines !== 120) throw new Error(`Expected 120 summary lines, got ${summaryLines}`);

console.log(
  `Map benchmark passed: ${tiles.length} total tiles, ${visibleCount} visible in a 1200x800 viewport.`
);
