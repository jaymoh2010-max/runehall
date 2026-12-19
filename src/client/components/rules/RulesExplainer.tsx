import { Link } from "react-router-dom";
import {
  BookOpen,
  Calculator,
  Crown,
  Dices,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Map,
  MessageSquare,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { Badge, Card, PageEyebrow, Tag } from "../ui";

const HOTKEYS: { key: string; action: string; scope: "Table" | "GM" | "Player" | "Map" }[] = [
  { key: "T", action: "Open Add token / Place token", scope: "Table" },
  { key: "F", action: "Toggle fullscreen table", scope: "Table" },
  { key: "M", action: "Measure distance", scope: "Table" },
  { key: "D", action: "Draw on the map", scope: "Table" },
  { key: "E", action: "Erase drawings", scope: "Table" },
  { key: "P", action: "Pointer / ping", scope: "Table" },
  { key: "Shift + P", action: "Toggle the party rail", scope: "Table" },
  { key: "C", action: "Toggle chat / right panel", scope: "Table" },
  { key: "Tab / Enter / Space", action: "Focus and select a map token", scope: "Map" },
  { key: "Arrow keys", action: "Move selected token one square, or pan the map", scope: "Map" },
  { key: "Shift + arrows", action: "Pan the map", scope: "Map" },
  { key: "+ / - / 0", action: "Zoom in, zoom out, or fit the map", scope: "Map" },
  { key: "I", action: "Roll initiative for the scene", scope: "GM" },
  { key: "R", action: "Reveal fog brush", scope: "GM" },
  { key: "H", action: "Hide fog brush", scope: "GM" },
  { key: "G", action: "Drag to reveal an area", scope: "GM" },
  { key: "Delete", action: "Delete the selected token(s) after a confirm", scope: "GM" },
  { key: "Ctrl + Z", action: "Undo the last table action (when offered)", scope: "GM" },
  { key: "Escape", action: "Clear selection and active map tools", scope: "Table" },
];

const FEATURES: {
  icon: React.ReactNode;
  title: string;
  body: string;
  to?: string;
}[] = [
  {
    icon: <LayoutGrid size={16} />,
    title: "Table",
    body: "Scenes, maps, tokens, fog, walls/doors, props, lighting/vision, pointers, drawings, areas, initiative, dice/chat, encounters, soundtrack, player preview, and bulk token actions.",
    to: "/campaigns",
  },
  {
    icon: <Users size={16} />,
    title: "Party",
    body: "Roster, individual and party level grants, long rest, treasure awards, session start/end, recaps, and the first-run checklist.",
  },
  {
    icon: <ScrollText size={16} />,
    title: "Journal",
    body: "GM notes, player-visible handouts, quests, attachments, visibility control, duplication, and campaign export/import.",
  },
  {
    icon: <Crown size={16} />,
    title: "Settings",
    body: "Campaign details, invite code/link/QR, members, join requests, map-layer defaults, variants, export, leave/delete, and GM transfer.",
  },
  {
    icon: <BookOpen size={16} />,
    title: "Builder",
    body: "Eleven chapters from ancestry to review, live PF2e math, validation, Pathbuilder import, and level-1-to-20 planning.",
  },
  {
    icon: <ShieldCheck size={16} />,
    title: "Sheet",
    body: "Eight tabs, attacks and MAP, spells, gear, conditions, recovery, companions, Show the math, the Remember rail, and print/overlay.",
  },
  {
    icon: <Calculator size={16} />,
    title: "Library & Rules",
    body: "The local compendium, global search, rules reference, and the automation-coverage page with per-entry reports.",
    to: "/automation",
  },
  {
    icon: <Smartphone size={16} />,
    title: "Phone view",
    body: "A phone/tablet seat at /play with Map, read-only Sheet, Chat, and Handouts, pinch zoom, and touch-sized controls.",
    to: "/play",
  },
];

export function RulesExplainer({ mode }: { mode: "how" | "gm" }) {
  return mode === "how" ? <HowItWorks /> : <GmTools />;
}

function HowItWorks() {
  return (
    <div className="rules-explainer">
      <Card className="rules-card rules-explainer-hero">
        <PageEyebrow>
          <Dices size={12} /> The manual-first contract
        </PageEyebrow>
        <h2>Runehall does the arithmetic. Your table makes the decisions.</h2>
        <p>
          Runehall is a PF2e table and character sheet, not an autonomous GM. It applies the math it
          can verify, labels the parts it cannot, and leaves tactics, movement, action economy, and
          rules adjudication to the people at the table.
        </p>
        <div className="chip-row">
          <Tag tone="green">Automated math</Tag>
          <Tag tone="gold">Partly automated</Tag>
          <Tag tone="neutral">Manual by design</Tag>
          <Link className="btn btn-secondary btn-sm" to="/automation">
            <Calculator size={14} /> See the coverage
          </Link>
        </div>
      </Card>

      <div className="rules-explainer-grid">
        <Card className="rules-card">
          <h2>What is automated</h2>
          <ul className="rules-list">
            <li>Ability scores, boosts, proficiency, AC, saves, Perception, HP, and skills.</li>
            <li>Attack bonus, MAP, damage, critical, deadly/fatal, and two-handed formulas.</li>
            <li>Spell DC/attack, slots, focus/font/innate resources, and prepared spells.</li>
            <li>Inventory, Bulk, currency, runes, conditions folded into math, and recovery.</li>
            <li>
              Encounter budgets, initiative order, persistent damage, fast healing, and dying
              recovery.
            </li>
          </ul>
        </Card>
        <Card className="rules-card">
          <h2>What is partly automated</h2>
          <p>
            Runehall applies the structured numeric part and records the rest as a note or a{" "}
            <strong>Remember</strong> reminder. Activated abilities, conditional bonuses, and prose
            effects often live here.
          </p>
          <Link className="rules-inline-link" to="/automation">
            Check an entry's automation card <Calculator size={13} />
          </Link>
        </Card>
        <Card className="rules-card">
          <h2>What stays manual</h2>
          <ul className="rules-list">
            <li>Movement, action economy, reactions, and free-action adjudication.</li>
            <li>Flanking, cover positioning, forced movement, and battlefield tactics.</li>
            <li>
              Condition durations measured in hours or days, Stunned timing, and affliction stages.
            </li>
            <li>Rules disputes, secret information, and anything the table decides differently.</li>
          </ul>
        </Card>
        <Card className="rules-card">
          <h2>How to trust a number</h2>
          <p>
            Open a character sheet and choose <strong>Show the math</strong>. Every stat and roll
            shows its base, ability, proficiency, item/ABP, shield, condition, and other parts. The
            breakdown uses the same rules engine that rolls the value.
          </p>
          <Link className="rules-inline-link" to="/campaigns">
            Open a campaign <LayoutGrid size={13} />
          </Link>
        </Card>
      </div>

      <Card className="rules-card">
        <h2>Feature map</h2>
        <div className="rules-feature-grid">
          {FEATURES.map((feature) => (
            <article className="rules-feature" key={feature.title}>
              <span className="rules-feature-icon">{feature.icon}</span>
              <div>
                <strong>{feature.title}</strong>
                <p>{feature.body}</p>
                {feature.to ? (
                  <Link className="rules-inline-link" to={feature.to}>
                    Open <span aria-hidden="true">→</span>
                  </Link>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </Card>

      <Card className="rules-card">
        <h2>Hotkeys and table controls</h2>
        <div className="rules-hotkey-grid">
          {HOTKEYS.map((entry) => (
            <div className="rules-hotkey" key={`${entry.scope}-${entry.key}-${entry.action}`}>
              <kbd>{entry.key}</kbd>
              <span>{entry.action}</span>
              <Badge tone={entry.scope === "GM" ? "gold" : "neutral"}>{entry.scope}</Badge>
            </div>
          ))}
        </div>
        <p className="tiny muted">
          The sheet also supports target-DC rolls, secret rolls, and attack MAP buttons. Chat,
          Handouts, and the phone view keep their own touch controls.
        </p>
      </Card>

      <Card className="rules-card">
        <h2>Turn pipeline</h2>
        <ol className="rules-list">
          <li>
            <strong>Start combat.</strong> The GM rolls initiative for the scene and players can
            submit or reroll their own.
          </li>
          <li>
            <strong>Begin turn.</strong> Start-of-turn healing, persistent damage, afflictions, and
            dying recovery resolve through the server.
          </li>
          <li>
            <strong>Take the turn.</strong> Movement, action economy, and tactics stay manual.
          </li>
          <li>
            <strong>End turn.</strong> The outgoing combatant's timed effects resolve and the next
            combatant begins.
          </li>
          <li>
            <strong>End round.</strong> Round-based areas and effects advance. The GM can undo the
            last turn or round advance once.
          </li>
        </ol>
      </Card>
    </div>
  );
}

function GmTools() {
  return (
    <div className="rules-explainer">
      <Card className="rules-card rules-explainer-hero">
        <PageEyebrow>
          <Crown size={12} /> GM tools &amp; powers
        </PageEyebrow>
        <h2>You run the table. Runehall keeps the record.</h2>
        <p>
          The GM owns the campaign, sees the prep layer, and can correct the table state. Players
          own their characters and tokens. The server enforces membership and roles; everything else
          is table-trusted.
        </p>
        <div className="chip-row">
          <Tag tone="gold">GM</Tag>
          <Tag tone="blue">Player</Tag>
          <Tag tone="green">Server-enforced</Tag>
          <Tag tone="neutral">Table-trusted</Tag>
        </div>
      </Card>

      <div className="rules-explainer-grid">
        <Card className="rules-card">
          <h2>Roles and permissions</h2>
          <ul className="rules-list">
            <li>
              <strong>GM:</strong> campaign settings, invites, join requests, scenes, map authoring,
              hidden tokens/scenes, fog, encounters, sessions, awards, level grants, exports, and
              campaign deletion/transfer.
            </li>
            <li>
              <strong>Player:</strong> view the campaign, control owned characters and tokens, move
              owned unlocked tokens, roll from their sheet, chat, and read visible handouts.
            </li>
            <li>
              <strong>Server-enforced:</strong> membership, GM-only routes/events, hidden scenes and
              tokens in player snapshots, secret rolls, upload ownership, and character edit rights.
            </li>
            <li>
              <strong>Table-trusted:</strong> movement distance, action economy, flanking, cover,
              targeting, and rules adjudication.
            </li>
          </ul>
        </Card>

        <Card className="rules-card">
          <h2>Visibility and secrets</h2>
          <ul className="rules-list">
            <li>
              <EyeOff size={14} /> Hidden tokens and GM-only scenes stay out of player snapshots
              until revealed.
            </li>
            <li>
              <Eye size={14} /> Fog, LOS, per-token vision, light radius/color, and vision mode
              control what players see.
            </li>
            <li>
              <MessageSquare size={14} /> GM-only chat and secret rolls are filtered from player
              payloads.
            </li>
            <li>
              <ShieldCheck size={14} /> <strong>Preview as player</strong> hides hidden tokens,
              GM-only props/walls, secret chat, and authoring controls.
            </li>
          </ul>
        </Card>

        <Card className="rules-card">
          <h2>Table and scene controls</h2>
          <ul className="rules-list">
            <li>
              Scenes: create, edit, duplicate, reorder, hide, delete, upload maps, set
              grid/fog/lighting.
            </li>
            <li>
              Map authoring: walls/doors, hidden walls, prop palette, rotate/resize/lock/hide/layer,
              clear.
            </li>
            <li>
              Tokens: place characters/monsters, size, hidden/locked, ownership, mounts,
              light/vision, bulk actions.
            </li>
            <li>
              Encounters: build, save, wave, launch, reinforce, group monsters, hide combatants.
            </li>
            <li>Sessions: start/end, recap, Hero Point reset; awards and level grants.</li>
          </ul>
        </Card>

        <Card className="rules-card">
          <h2>Invites, exports, and recovery</h2>
          <ul className="rules-list">
            <li>
              <KeyRound size={14} /> Campaign invite link, QR, and code; regenerate the code; review
              pending imports.
            </li>
            <li>
              <Map size={14} /> Export a campaign archive or a self-contained archive with embedded
              assets; import and remap ownership.
            </li>
            <li>
              One-step GM undo for token move/delete, scene switch, drawing/area clear, level grant,
              award, and party long rest.
            </li>
            <li>
              Server health, schema, backups, and version live in Hall controls for administrators.
            </li>
          </ul>
        </Card>
      </div>

      <Card className="rules-card">
        <h2>What the GM cannot do (by design)</h2>
        <div className="rules-contract">
          <p>
            Runehall does not enforce movement, action economy, flanking, cover positioning, forced
            movement, or condition durations by real time. It does not decide whether an action is
            legal, whether a target is valid, or what the rules mean. The GM and table do that.
          </p>
          <p>
            The GM can correct HP, AC, conditions, visibility, and token state, but those are
            table-trusted corrections, not a rules verdict. Character sheets and campaign archives
            keep their own history and revisions.
          </p>
        </div>
        <div className="chip-row">
          <Link className="btn btn-secondary btn-sm" to="/rules?tab=how">
            How Runehall works
          </Link>
          <Link className="btn btn-secondary btn-sm" to="/automation">
            <Calculator size={14} /> Automation coverage
          </Link>
          <Link className="btn btn-secondary btn-sm" to="/privacy">
            Privacy &amp; no AI
          </Link>
        </div>
      </Card>

      <Card className="rules-card">
        <h2>Trust model in one line</h2>
        <p className="rules-contract-line">
          The server protects accounts, membership, secrets, and saved data. The table owns the
          fiction, the tactics, and the calls.
        </p>
      </Card>
    </div>
  );
}
