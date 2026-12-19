import { useEffect, useMemo, useState } from "react";
import { Dices, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import type { CharacterCompanion, CompanionKind, Monster } from "../../../shared/types";
import { signed } from "../../../shared/rules";
import { parseMonsterDamage } from "../../../shared/monsterActions";
import { api } from "../../api";
import { getSocket } from "../../socket";
import { errorMessage, useToasts } from "../../stores";
import { ActionCost, Button, Field, Input, Modal, RichText, Select, Tag, Textarea } from "../ui";

const KIND_LABELS: Record<CompanionKind, string> = {
  animal: "Animal companion",
  familiar: "Familiar",
  eidolon: "Eidolon",
  summon: "Summon",
};

interface CompanionEditor {
  existingId: string | null;
  name: string;
  kind: CompanionKind;
  level: string;
  hpCurrent: string;
  hpMax: string;
  ac: string;
  monsterId: string;
  monsterName: string;
  commands: string;
  notes: string;
}

function numberOrNull(value: string): number | null {
  if (value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : null;
}

function emptyEditor(): CompanionEditor {
  return {
    existingId: null,
    name: "",
    kind: "animal",
    level: "1",
    hpCurrent: "",
    hpMax: "",
    ac: "",
    monsterId: "",
    monsterName: "",
    commands: "",
    notes: "",
  };
}

export function CompanionWorkspace({
  companions,
  monsters,
  canEdit,
  campaignId,
  onSave,
  onRoll,
}: {
  companions: CharacterCompanion[];
  monsters: Record<string, Monster>;
  canEdit: boolean;
  campaignId: string | null;
  onSave: (companions: CharacterCompanion[]) => Promise<boolean>;
  onRoll: (formula: string, label: string, kind: "attack" | "damage" | "check") => void;
}) {
  const toast = useToasts((state) => state.push);
  const [editor, setEditor] = useState<CompanionEditor | null>(null);
  const [extraMonsters, setExtraMonsters] = useState<Record<string, Monster>>({});
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Monster[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [placingId, setPlacingId] = useState<string | null>(null);

  const monsterFor = (id: string | null | undefined): Monster | null =>
    id ? (monsters[id] ?? extraMonsters[id] ?? null) : null;

  useEffect(() => {
    const missing = [...new Set(companions.map((entry) => entry.monsterId))].filter(
      (id): id is string => typeof id === "string" && !monsters[id] && !extraMonsters[id]
    );
    if (!missing.length) return;
    let cancelled = false;
    for (const id of missing) {
      void api<{ item: Monster }>(`/api/compendium/monsters/${encodeURIComponent(id)}`)
        .then((result) => {
          if (!cancelled) {
            setExtraMonsters((current) => ({ ...current, [id]: result.item }));
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
    // extraMonsters is intentionally excluded: adding fetched entries should
    // not restart fetches for the remaining missing ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companions, monsters]);

  useEffect(() => {
    if (!editor || query.trim().length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api<{ items: Monster[] }>(
        `/api/compendium/monsters?q=${encodeURIComponent(query.trim())}&limit=12`
      )
        .then((result) => {
          if (!cancelled) setResults(result.items);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, editor]);

  const editingMonster = editor ? monsterFor(editor.monsterId) : null;
  const commandList = (commands: string | undefined): string[] =>
    (commands ?? "")
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);

  const openAdd = () => {
    setEditor(emptyEditor());
    setQuery("");
    setResults([]);
  };
  const openEdit = (companion: CharacterCompanion) => {
    setEditor({
      existingId: companion.id,
      name: companion.name,
      kind: companion.kind,
      level: String(companion.level),
      hpCurrent: companion.hpCurrent === null ? "" : String(companion.hpCurrent),
      hpMax: companion.hpMax === null ? "" : String(companion.hpMax),
      ac: companion.ac === null ? "" : String(companion.ac),
      monsterId: companion.monsterId ?? "",
      monsterName: monsterFor(companion.monsterId)?.name ?? "",
      commands: companion.commands ?? "",
      notes: companion.notes,
    });
    setQuery("");
    setResults([]);
  };

  const chooseMonster = (monster: Monster) => {
    setExtraMonsters((current) => ({ ...current, [monster.id]: monster }));
    setEditor((current) =>
      current
        ? {
            ...current,
            monsterId: monster.id,
            monsterName: monster.name,
            hpMax: current.hpMax || String(monster.hp),
            ac: current.ac || String(monster.ac),
            name: current.name.trim() ? current.name : monster.name,
          }
        : current
    );
    setQuery("");
    setResults([]);
  };

  const saveEditor = async () => {
    if (!editor || saving) return;
    const hpMax = numberOrNull(editor.hpMax);
    const rawHpCurrent = numberOrNull(editor.hpCurrent);
    const entry: CharacterCompanion = {
      id:
        editor.existingId ??
        `comp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      name: editor.name.trim() || editor.monsterName || "Companion",
      kind: editor.kind,
      level: Math.max(1, Math.min(20, Math.round(Number(editor.level) || 1))),
      hpMax,
      hpCurrent:
        hpMax !== null && rawHpCurrent !== null ? Math.min(rawHpCurrent, hpMax) : rawHpCurrent,
      ac: numberOrNull(editor.ac),
      monsterId: editor.monsterId || null,
      commands: editor.commands.trim().slice(0, 2000),
      notes: editor.notes.trim().slice(0, 4000),
    };
    const next = editor.existingId
      ? companions.map((existing) => (existing.id === editor.existingId ? entry : existing))
      : [...companions, entry];
    setSaving(true);
    const saved = await onSave(next);
    setSaving(false);
    if (saved) {
      setEditor(null);
      toast(`${entry.name} saved.`, "success");
    }
  };

  const removeCompanion = async (companion: CharacterCompanion) => {
    if (
      !window.confirm(
        `Remove ${companion.name || "this companion"} from the sheet? Any linked tokens stay on their maps as unowned tokens.`
      )
    )
      return;
    await onSave(companions.filter((entry) => entry.id !== companion.id));
  };

  const placeToken = async (companion: CharacterCompanion) => {
    if (!campaignId || placingId || !canEdit) return;
    setPlacingId(companion.id);
    try {
      const table = await api<{ activeSceneId: string | null }>(
        `/api/campaigns/${campaignId}/table`
      );
      if (!table.activeSceneId) {
        setPlacingId(null);
        toast("Open a scene on the table before placing a companion token.", "error");
        return;
      }
      const socket = getSocket();
      if (!socket.connected) {
        setPlacingId(null);
        toast("Reconnect before placing a companion token.", "error");
        return;
      }
      let settled = false;
      let timer = 0;
      const finish = (created: unknown) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        setPlacingId(null);
        if (!created) {
          toast(`Could not place ${companion.name} on the map.`, "error");
          return;
        }
        toast(`${companion.name} placed on the map.`, "success");
      };
      timer = window.setTimeout(() => finish(null), 8_000);
      socket.emit(
        "token:create",
        {
          campaignId,
          sceneId: table.activeSceneId,
          token: {
            name: companion.name,
            companionId: companion.id,
            monsterId: companion.monsterId,
            hpCurrent: companion.hpCurrent,
            hpMax: companion.hpMax,
            ac: companion.ac,
            // Size comes from the linked statblock on the server.
          },
        },
        (created) => finish(created)
      );
    } catch (err) {
      setPlacingId(null);
      toast(errorMessage(err), "error");
    }
  };

  const totalHp = useMemo(
    () => companions.reduce((sum, companion) => sum + (companion.hpCurrent ?? 0), 0),
    [companions]
  );
  void totalHp;

  return (
    <div className="companion-workspace" data-testid="companion-workspace">
      <div className="pb-status-head">
        <div>
          <h3>Companions &amp; summons</h3>
          <p className="tiny muted">
            Manual companion workspace. Update level and stats yourself when they advance.
          </p>
        </div>
        {canEdit ? (
          <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={openAdd}>
            Add companion
          </Button>
        ) : null}
      </div>
      {companions.length ? (
        <div className="stack" style={{ gap: 8 }}>
          {companions.map((companion) => {
            const monster = monsterFor(companion.monsterId);
            const hpMax = companion.hpMax ?? monster?.hp ?? null;
            const ac = companion.ac ?? monster?.ac ?? null;
            const commands = commandList(companion.commands);
            return (
              <article key={companion.id} className="companion-row">
                <div className="companion-row-head">
                  <strong>{companion.name || "Companion"}</strong>
                  <span className="tiny muted">
                    {KIND_LABELS[companion.kind] ?? companion.kind} · level {companion.level}
                  </span>
                </div>
                <div className="tiny muted">
                  HP {companion.hpCurrent ?? "-"} / {hpMax ?? "-"} · AC {ac ?? "-"}
                </div>
                {commands.length ? (
                  <div className="companion-commands">
                    {commands.map((command) => (
                      <Tag key={command} tone="gold">
                        {command}
                      </Tag>
                    ))}
                  </div>
                ) : null}
                {monster ? (
                  <div className="companion-statblock">
                    <div className="companion-rolls">
                      {(["fortitude", "reflex", "will", "perception"] as const).map((key) => (
                        <Button
                          key={key}
                          size="sm"
                          variant="ghost"
                          icon={<Dices size={11} />}
                          onClick={() =>
                            onRoll(
                              `1d20${signed(monster[key])}`,
                              `${companion.name}: ${key === "perception" ? "Perception" : key[0].toUpperCase() + key.slice(1)}`,
                              "check"
                            )
                          }
                        >
                          {key === "perception"
                            ? `Per ${signed(monster.perception)}`
                            : `${key.slice(0, 3)} ${signed(monster[key])}`}
                        </Button>
                      ))}
                    </div>
                    {monster.attacks.map((attack, index) => (
                      <div className="companion-attack-row" key={`${attack.name}-${index}`}>
                        <span className="companion-attack-label">
                          <span className="tiny muted">
                            {attack.name} {signed(attack.bonus)}
                          </span>
                          <ActionCost actions={1} />
                        </span>
                        <div className="row wrap" style={{ gap: 4 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Dices size={11} />}
                            onClick={() =>
                              onRoll(
                                `1d20${signed(attack.bonus)}`,
                                `${companion.name}: ${attack.name}`,
                                "attack"
                              )
                            }
                          >
                            Attack
                          </Button>
                          {parseMonsterDamage(attack.damage).map((damagePart) => (
                            <Button
                              key={`${damagePart.formula}-${damagePart.type}`}
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                onRoll(
                                  damagePart.formula,
                                  `${companion.name}: ${attack.name} damage (${damagePart.type})`,
                                  "damage"
                                )
                              }
                            >
                              {damagePart.formula} {damagePart.type}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {monster.abilities.length ? (
                      <details>
                        <summary className="tiny gold-text">
                          {monster.abilities.length} abilities
                        </summary>
                        {monster.abilities.map((ability, abilityIndex) => (
                          <div
                            key={`${ability.name}-${abilityIndex}`}
                            className="companion-ability"
                          >
                            <strong>{ability.name}</strong>{" "}
                            <ActionCost actions={ability.actions} actionType={ability.actionType} />
                            {ability.description ? (
                              <RichText html={ability.description} />
                            ) : (
                              <p className="tiny muted">No additional rules text.</p>
                            )}
                          </div>
                        ))}
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {companion.notes ? <p className="tiny">{companion.notes}</p> : null}
                {canEdit ? (
                  <div className="row wrap" style={{ gap: 6 }}>
                    {campaignId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<MapPin size={12} />}
                        loading={placingId === companion.id}
                        onClick={() => void placeToken(companion)}
                      >
                        Place token
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Pencil size={12} />}
                      onClick={() => openEdit(companion)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={12} />}
                      onClick={() => void removeCompanion(companion)}
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="tiny muted">
          No companions yet.{" "}
          {canEdit ? "Add an animal companion, familiar, eidolon, or summon." : ""}
        </p>
      )}

      <Modal
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        title={editor?.existingId ? "Edit companion" : "Add companion"}
        subtitle="Stats and levels stay manual. Linked bestiary entries provide a reference statblock."
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditor(null)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void saveEditor()}>
              Save companion
            </Button>
          </>
        }
      >
        {editor ? (
          <div className="stack">
            <div className="form-grid">
              <Field label="Companion name">
                <Input
                  value={editor.name}
                  onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                  placeholder="e.g. Ember"
                />
              </Field>
              <Field label="Kind">
                <Select
                  value={editor.kind}
                  onChange={(event) =>
                    setEditor({ ...editor, kind: event.target.value as CompanionKind })
                  }
                >
                  {(Object.keys(KIND_LABELS) as CompanionKind[]).map((kind) => (
                    <option key={kind} value={kind}>
                      {KIND_LABELS[kind]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Level">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={editor.level}
                  onChange={(event) => setEditor({ ...editor, level: event.target.value })}
                />
              </Field>
              <Field label="HP maximum">
                <Input
                  type="number"
                  min={1}
                  value={editor.hpMax}
                  onChange={(event) => setEditor({ ...editor, hpMax: event.target.value })}
                />
              </Field>
              <Field label="HP current">
                <Input
                  type="number"
                  min={0}
                  value={editor.hpCurrent}
                  onChange={(event) => setEditor({ ...editor, hpCurrent: event.target.value })}
                />
              </Field>
              <Field label="AC">
                <Input
                  type="number"
                  min={0}
                  value={editor.ac}
                  onChange={(event) => setEditor({ ...editor, ac: event.target.value })}
                />
              </Field>
            </div>
            <Field
              label="Bestiary statblock (optional)"
              hint={
                editingMonster
                  ? `Linked to ${editingMonster.name} (level ${editingMonster.level}, HP ${editingMonster.hp}, AC ${editingMonster.ac}).`
                  : "Search the bestiary to link a reference statblock for attacks and abilities."
              }
            >
              <div className="stack" style={{ gap: 6 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search creatures..."
                    aria-label="Search companion bestiary"
                  />
                  {editor.monsterId ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditor({ ...editor, monsterId: "", monsterName: "" })}
                    >
                      Clear statblock
                    </Button>
                  ) : null}
                </div>
                {searching ? <span className="tiny muted">Searching...</span> : null}
                {results.length ? (
                  <div className="companion-monster-results">
                    {results.map((monster) => (
                      <button
                        key={monster.id}
                        type="button"
                        className="companion-monster-option"
                        onClick={() => chooseMonster(monster)}
                      >
                        <strong>{monster.name}</strong>
                        <span className="tiny muted">
                          Level {monster.level} · HP {monster.hp} · AC {monster.ac}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </Field>
            <Field
              label="Commands & reminders"
              hint="One per line. Free-text table reminders, not enforced actions."
            >
              <Textarea
                rows={3}
                value={editor.commands}
                onChange={(event) => setEditor({ ...editor, commands: event.target.value })}
                placeholder={"Strike\nDefend\nFetch"}
              />
            </Field>
            <Field label="Notes">
              <Textarea
                rows={3}
                value={editor.notes}
                onChange={(event) => setEditor({ ...editor, notes: event.target.value })}
              />
            </Field>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
