import fs from "node:fs";
import path from "node:path";
import { CAMPAIGN_SOURCE_PACKS } from "../src/shared/content";

interface SourceStats {
  total: number;
  files: Record<string, number>;
}

const compendiumDir = path.resolve("data", "compendium");
const files = fs
  .readdirSync(compendiumDir)
  .filter((file) => file.endsWith(".json") && file !== "manifest.json");

const databaseSources = new Map<string, SourceStats>();
for (const file of files) {
  const parsed = JSON.parse(fs.readFileSync(path.join(compendiumDir, file), "utf8")) as unknown;
  const items = Array.isArray(parsed) ? parsed : Object.values(parsed as object);
  for (const item of items) {
    if (!item || typeof item !== "object" || !("source" in item)) continue;
    const source = (item as { source?: unknown }).source;
    if (typeof source !== "string" || !source) continue;
    const entry = databaseSources.get(source) ?? { total: 0, files: {} };
    entry.total += 1;
    entry.files[file] = (entry.files[file] ?? 0) + 1;
    databaseSources.set(source, entry);
  }
}

const errors: string[] = [];
const packIds = new Set<string>();
const sourceOwners = new Map<string, string>();
const contentFiles = new Set([
  "ancestries.json",
  "heritages.json",
  "backgrounds.json",
  "classes.json",
  "classFeatures.json",
  "feats.json",
  "spells.json",
  "equipment.json",
  "deities.json",
  "monsters.json",
  "hazards.json",
  "vehicles.json",
  "runes.json",
  "actions.json",
  "boonsAndCurses.json",
  "familiarAbilities.json",
]);

for (const pack of CAMPAIGN_SOURCE_PACKS) {
  if (packIds.has(pack.id)) errors.push(`duplicate pack id: ${pack.id}`);
  packIds.add(pack.id);
  if (!pack.sources.length) errors.push(`${pack.id}: no source strings`);
  let characterRows = 0;
  for (const source of pack.sources) {
    const stats = databaseSources.get(source);
    if (!stats) {
      errors.push(`${pack.id}: source not found in database: ${source}`);
      continue;
    }
    const owner = sourceOwners.get(source);
    if (owner) errors.push(`${source}: claimed by both ${owner} and ${pack.id}`);
    sourceOwners.set(source, pack.id);
    for (const [file, count] of Object.entries(stats.files)) {
      if (contentFiles.has(file)) characterRows += count;
    }
  }
  if (!characterRows) errors.push(`${pack.id}: no playable rows in the database`);
}

for (const source of databaseSources.keys()) {
  if (sourceOwners.has(source)) continue;
  if (/^Pathfinder #\d+/.test(source)) {
    errors.push(`adventure issue source not assigned to a pack: ${source}`);
  } else if (/^Pathfinder Lost Omens/.test(source)) {
    errors.push(`Lost Omens source not assigned to a pack: ${source}`);
  } else if (
    /^Pathfinder Adventures?:|^Pathfinder Claws of the Tyrant$|^The Dead God's Hand$/.test(source)
  ) {
    errors.push(`standalone adventure source not assigned to a pack: ${source}`);
  }
}

const mappedSources = [...sourceOwners.keys()];
let mappedRows = 0;
for (const source of mappedSources) mappedRows += databaseSources.get(source)?.total ?? 0;

const uncurated = [...databaseSources.entries()]
  .filter(([source]) => !sourceOwners.has(source))
  .sort((a, b) => b[1].total - a[1].total);

console.log("Source pack audit");
console.log(`  database files: ${files.length}`);
console.log(`  database source strings: ${databaseSources.size}`);
console.log(`  source packs: ${CAMPAIGN_SOURCE_PACKS.length}`);
console.log(`  mapped source strings: ${mappedSources.length}`);
console.log(`  mapped database rows: ${mappedRows}`);
console.log(`  unassigned database sources: ${uncurated.length}`);
console.log("");
console.log("Packs by group:");
for (const group of ["rulebooks", "lost-omens", "adventure-paths", "adventures"] as const) {
  const packs = CAMPAIGN_SOURCE_PACKS.filter((pack) => pack.group === group);
  const rows = packs.reduce(
    (sum, pack) =>
      sum +
      pack.sources.reduce((inner, source) => inner + (databaseSources.get(source)?.total ?? 0), 0),
    0
  );
  console.log(
    `  ${group.padEnd(16)} ${String(packs.length).padStart(2)} packs, ${String(rows).padStart(5)} rows`
  );
}
console.log("");
console.log("Unassigned sources (core/base and intentionally uncurated reference material):");
for (const [source, stats] of uncurated) {
  console.log(`  ${String(stats.total).padStart(5)}  ${source}`);
}

if (errors.length) {
  console.error("\nAudit errors:");
  for (const error of errors) console.error(`  - ${error}`);
  process.exitCode = 1;
} else {
  console.log(
    "\nSource pack audit passed: every pack source exists in the database, no overlaps, and curated products are covered."
  );
}
