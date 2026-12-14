#!/usr/bin/env node
/**
 * Generate the Archives of Nethys reference files that are not present in the
 * Foundry PF2e packs: the trait glossary and the disease/curse afflictions.
 *
 * These files are regenerated independently of the Foundry ingest because they
 * come from a different source. Run this after `npm run ingest` when the Aon
 * index changes.
 */
import fs from "node:fs";
import path from "node:path";
import sanitizeHtml from "sanitize-html";

const API = "https://elasticsearch.aonprd.com/aon/_search";
const OUT = path.resolve("data", "compendium");

function sourceKey(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/^Pathfinder\s+/i, "")
    .replace(/\s*\(Remastered\)\s*$/i, "")
    .trim();
}

/**
 * Derive license/remaster metadata from the same source titles already
 * ingested from Foundry (whose publication records carry the license). This
 * avoids stamping every OGL trait or affliction as ORC.
 */
function loadSourceMeta() {
  const files = [
    "feats.json",
    "spells.json",
    "equipment.json",
    "monsters.json",
    "ancestries.json",
    "backgrounds.json",
    "heritages.json",
    "deities.json",
    "classes.json",
    "actions.json",
  ];
  const tallies = new Map();
  for (const file of files) {
    const target = path.join(OUT, file);
    if (!fs.existsSync(target)) continue;
    let items;
    try {
      items = JSON.parse(fs.readFileSync(target, "utf8"));
    } catch {
      continue;
    }
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const key = sourceKey(item?.source);
      if (!key || key === "Unknown") continue;
      const tally = tallies.get(key) ?? { ORC: 0, OGL: 0, others: 0, remaster: 0, legacy: 0 };
      if (item.license === "ORC") tally.ORC += 1;
      else if (item.license === "OGL") tally.OGL += 1;
      else tally.others += 1;
      if (item.remaster) tally.remaster += 1;
      else tally.legacy += 1;
      tallies.set(key, tally);
    }
  }
  const meta = new Map();
  for (const [key, tally] of tallies) {
    meta.set(key, {
      license: tally.ORC >= tally.OGL ? "ORC" : "OGL",
      remaster: tally.remaster > tally.legacy,
    });
  }
  return meta;
}

const SOURCE_META = loadSourceMeta();

function publicationForSource(source) {
  const clean =
    String(source ?? "")
      .replace(/[\r\n]+/g, " ")
      .trim() || "Unknown";
  return {
    source: clean,
    ...(SOURCE_META.get(sourceKey(clean)) ?? { license: "ORC", remaster: true }),
  };
}

function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

function cleanAonTemplates(value) {
  return String(value ?? "").replace(/\{\{([^}]+)\}\}/g, (_, body) => {
    const quoted = String(body).match(/"([^"]+)"/);
    if (quoted) return quoted[1];
    const parts = String(body).trim().split(/\s+/).filter(Boolean);
    return parts[parts.length - 1] ?? "";
  });
}

function markdownToHtml(value) {
  let text = decodeEntities(cleanAonTemplates(value ?? ""));
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/<\/?(?:title|traits|trait|column|row|summary|additional-info)[^>]*>/gi, "");
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g, "$1<em>$2</em>");
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .replace(/\s*\n\s*/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
    )
    .filter(Boolean);
  const html = paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("");
  return sanitizeHtml(html, {
    allowedTags: [
      "p",
      "strong",
      "em",
      "br",
      "hr",
      "ul",
      "ol",
      "li",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    allowedAttributes: {},
    disallowedTagsMode: "discard",
  })
    .replace(/<p>\s*(?:---|—)\s*<\/p>/g, "")
    .replace(/<p>\s*<\/p>/g, "")
    .replace(/<hr\s*\/?>/g, "")
    .trim();
}

function stripSource(markdown) {
  return (
    String(markdown ?? "")
      .replace(/<title[^>]*>[\s\S]*?<\/title>/gi, "")
      .replace(/<traits>[\s\S]*?<\/traits>/gi, "")
      // Keep the contents of columns: AoN puts the Saving Throw and Effect block
      // inside a column, and discarding the whole element lost every stage. Drop
      // only item-stat columns (Price/Usage/Bulk/Activate), which duplicate fields
      // already stored on the affliction record.
      .replace(/<column[^>]*>([\s\S]*?)<\/column>/gi, (match, inner) =>
        /\*\*(?:Price|Usage|Bulk|Activate)\*\*/i.test(inner) ? "" : inner
      )
      .replace(/<\/?column[^>]*>/gi, "")
      .replace(/\*\*Source\*\*\s*\[[^\]]+\]\([^)]*\)[^\n]*\n?/gi, "")
      .replace(/\*\*Source\*\*[^\n]*\n?/gi, "")
      .replace(/\r/g, "")
      .trim()
  );
}

function cleanText(value) {
  return cleanAonTemplates(decodeEntities(value ?? ""))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The prose after the Saving Throw line, including any Effect/stage block. */
function afterSavingThrow(markdown) {
  const text = stripSource(markdown);
  const match = text.match(/\*\*Saving Throw\*\*/i);
  if (!match) return "";
  return text.slice(match.index + match[0].length).trim();
}

/** Remove the save value when it shares a line with Duration/Stages. */
function withoutSavePrefix(text) {
  return String(text)
    .replace(/^DC\s+\d+\s+(?:Fortitude|Reflex|Will)\b[^;*]*;?\s*/i, "")
    .replace(/^(?:Fortitude|Reflex|Will)\s+save[^;*]*;?\s*/i, "")
    .trim();
}

/** Remove timing labels that are already stored in onset/duration fields. */
function stripTimingLabels(value) {
  return String(value)
    .replace(
      /\*\*(?:Onset|Maximum Duration)(?:\s+[0-9][^*]*)?\*\*\s*\n?\s*[^;\n*]*;?[ \t]*\n?/gi,
      ""
    )
    .replace(/(^|[;\n])\s*(?:Onset|Maximum Duration)\s+[^;\n*]*;?[ \t]*/gi, "$1")
    .replace(/^\s*[;,]+\s*/, "")
    .replace(/;\s*;+/g, ";")
    .trim();
}

function effectMarkdown(markdown) {
  const after = afterSavingThrow(markdown);
  if (!after) return "";
  const effect = after.match(/\*\*Effect\*\*/i);
  const body = effect
    ? after.slice(effect.index + effect[0].length).trim()
    : withoutSavePrefix(after);
  return stripTimingLabels(body);
}

/** Normalize structured stage arrays that sometimes absorb the next heading. */
function stageValues(values) {
  const out = [];
  for (const value of values) {
    const cleaned = cleanText(value).replace(/^Stage\s+\d+\b\s*[:.]?\s*/i, "");
    for (const part of cleaned.split(/\s+(?=Stage\s+\d+\b)/i)) {
      const text = part.replace(/^Stage\s+\d+\b\s*[:.]?\s*/i, "").trim();
      if (text && !out.includes(text)) out.push(text);
    }
  }
  return out;
}

/** AoN occasionally leaves `stage` empty for poisons whose stages share one effect. */
function stagesFromMarkdown(markdown) {
  const effect = effectMarkdown(markdown);
  if (!effect) return [];
  const markers = [...effect.matchAll(/\*\*(Stages?)\s*([0-9][0-9–—\-, ]*)?\*\*/gi)];
  return markers
    .map((match, index) => {
      const start = match.index + match[0].length;
      const end = markers[index + 1]?.index ?? effect.length;
      let value = effect.slice(start, end);
      // Do not absorb a following "Tempted Curse" or other bold heading.
      const heading = value.search(/\n\s*\*\*(?!Stages?\b)/i);
      if (heading >= 0) value = value.slice(0, heading);
      const cleaned = cleanText(value).replace(/^[;:\s]+|[;\s]+$/g, "");
      if (!cleaned) return "";
      const range = match[2]?.trim();
      return range ? `${match[1]} ${range}: ${cleaned}` : cleaned;
    })
    .filter(Boolean);
}

/** Effect prose that is not itself one of the parsed stages. */
function effectProse(markdown) {
  const effect = effectMarkdown(markdown);
  if (!effect) return "";
  const markers = [...effect.matchAll(/\*\*(Stages?)\s*([0-9][0-9–—\-, ]*)?\*\*/gi)];
  if (!markers.length) return cleanText(effect);
  const pieces = [];
  const before = effect.slice(0, markers[0].index).trim();
  if (before) pieces.push(before);
  for (let index = 0; index < markers.length; index += 1) {
    const start = markers[index].index + markers[index][0].length;
    const end = markers[index + 1]?.index ?? effect.length;
    let value = effect.slice(start, end);
    const heading = value.search(/\n\s*\*\*(?!Stages?\b)/i);
    if (heading >= 0) {
      const tail = value.slice(heading).trim();
      if (tail) pieces.push(tail);
    }
  }
  return pieces.map(cleanText).filter(Boolean).join(" ");
}

async function fetchCategory(category) {
  const all = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        size,
        from,
        _source: { excludes: ["text", "search_markdown"] },
        sort: [{ "id.keyword": { order: "asc", unmapped_type: "keyword" } }],
        query: { term: { category } },
      }),
    });
    if (!res.ok) throw new Error(`${category}: HTTP ${res.status} ${await res.text()}`);
    const json = await res.json();
    const hits = json.hits.hits.map((hit) => hit._source);
    all.push(...hits);
    if (hits.length < size) break;
  }
  return all;
}

function traitKey(entry) {
  return entry.name.trim().toLowerCase();
}

function afflictionKey(entry) {
  return `${entry.category}:${entry.name.trim().toLowerCase()}`;
}

function newestFirst(a, b) {
  return String(b.release_date ?? "").localeCompare(String(a.release_date ?? ""));
}

const rawTraits = await fetchCategory("trait");
const rawDiseases = await fetchCategory("disease");
const rawCurses = await fetchCategory("curse");

async function fetchPoisons() {
  const all = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        size,
        from,
        _source: { excludes: ["text", "search_markdown"] },
        sort: [{ "id.keyword": { order: "asc", unmapped_type: "keyword" } }],
        query: {
          bool: {
            must: [
              { term: { category: "equipment" } },
              { match_phrase: { item_subcategory: "Poisons" } },
            ],
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`poisons: HTTP ${res.status} ${await res.text()}`);
    const json = await res.json();
    const hits = json.hits.hits.map((hit) => hit._source);
    all.push(...hits);
    if (hits.length < size) break;
  }
  return all;
}

const rawPoisons = await fetchPoisons();

const traitsByName = new Map();
for (const entry of rawTraits) {
  const key = traitKey(entry);
  const current = traitsByName.get(key);
  if (!current || newestFirst(entry, current) < 0) traitsByName.set(key, entry);
}

const afflictionsByKey = new Map();
for (const entry of [...rawDiseases, ...rawCurses]) {
  const key = afflictionKey(entry);
  const current = afflictionsByKey.get(key);
  if (!current || newestFirst(entry, current) < 0) afflictionsByKey.set(key, entry);
}
for (const entry of rawPoisons) {
  const key = `poison:${entry.name.trim().toLowerCase()}`;
  const current = afflictionsByKey.get(key);
  if (!current || newestFirst(entry, current) < 0) afflictionsByKey.set(key, entry);
}

const traits = [...traitsByName.values()]
  .map((entry) => ({
    id: `trait:${entry.id}`,
    name: entry.name,
    type: "trait",
    group: Array.isArray(entry.trait_group) ? entry.trait_group : [],
    rarity: entry.rarity ?? "common",
    traits: Array.isArray(entry.trait_raw) ? entry.trait_raw : [],
    description: markdownToHtml(stripSource(entry.markdown)),
    ...publicationForSource(entry.primary_source),
    playtest: false,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const afflictions = [...afflictionsByKey.values()]
  .map((entry) => {
    const category =
      entry.category === "curse" ? "curse" : entry.category === "equipment" ? "poison" : "disease";
    const markdown = stripSource(entry.markdown);
    const intro = stripTimingLabels(markdown.split(/\*\*Saving Throw\*\*/i)[0] ?? "");
    const extra = effectProse(entry.markdown);
    const description = [intro.trim(), extra].filter(Boolean).join("\n\n");
    const parsedStages = stagesFromMarkdown(entry.markdown);
    const stageField = Array.isArray(entry.stage) ? stageValues(entry.stage) : [];
    const savingThrow =
      cleanText(entry.saving_throw) ||
      cleanText(markdown.match(/\*\*Saving Throw\*\*\s*([^\n*]+)/i)?.[1] ?? "");
    return {
      id: `aff:${entry.id}`,
      name: entry.name,
      type: "affliction",
      category,
      level: Number(entry.level ?? 0),
      rarity: entry.rarity ?? "common",
      traits: Array.isArray(entry.trait_raw) ? entry.trait_raw : [],
      description: markdownToHtml(description),
      savingThrow: /DC\s*-1\b/i.test(savingThrow) ? "" : savingThrow,
      onset: cleanText(entry.onset_raw),
      stages: stageField.length ? stageField : parsedStages,
      usage: cleanText(entry.usage),
      duration: cleanText(entry.duration_raw),
      priceCp: entry.category === "equipment" ? Number(entry.price) || undefined : undefined,
      ...publicationForSource(entry.primary_source),
      playtest: false,
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

function write(name, data) {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(data));
  console.log(`${name}: ${data.length}`);
}

write("traits.json", traits);
write("afflictions.json", afflictions);

const manifestPath = path.join(OUT, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.count.traits = traits.length;
manifest.count.afflictions = afflictions.length;
manifest.aonSource = {
  generatedAt: new Date().toISOString(),
  url: "https://2e.aonprd.com",
  counts: {
    traits: traits.length,
    afflictions: afflictions.length,
    afflictionKinds: {
      disease: afflictions.filter((entry) => entry.category === "disease").length,
      curse: afflictions.filter((entry) => entry.category === "curse").length,
      poison: afflictions.filter((entry) => entry.category === "poison").length,
    },
  },
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`Updated ${manifestPath}`);
