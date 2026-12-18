import { useEffect, useState } from "react";
import { BookOpen, GripVertical, Plus, ScrollText, Search, X } from "lucide-react";
import type { Monster } from "../../../shared/types";
import {
  MONSTER_TEMPLATE_LABELS,
  applyMonsterTemplate,
  type MonsterTemplate,
} from "../../../shared/monsterTemplates";
import { api } from "../../api";
import { errorMessage } from "../../stores";
import { stripHtml } from "../../../shared/compendium";
import { creatureAvatarUrl } from "../../../shared/creatureAvatar";
import { formatActionCost } from "../../../shared/actionCost";
import { traitLabel } from "../../../shared/rules";
import { CompendiumDetail } from "../CompendiumDetail";
import { Button, Field, IconButton, Input, Modal, Select, Spinner, Tag } from "../ui";
import { HoverCard } from "../HoverCard";
import { BESTIARY_DRAG_TYPE, type BestiaryDragPayload } from "./bestiaryDrag";

export function BestiaryPalette({
  onAdd,
  onClose,
}: {
  onAdd: (monster: Monster, count: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [count, setCount] = useState("1");
  const [template, setTemplate] = useState<MonsterTemplate>("standard");
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [statblock, setStatblock] = useState<Monster | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, limit: "40" });
        if (level !== "") {
          params.set("levelMin", level);
          params.set("levelMax", level);
        }
        const result = await api<{ items: Monster[]; total: number }>(
          `/api/compendium/monsters?${params.toString()}`,
          { signal: controller.signal }
        );
        if (cancelled) return;
        setMonsters(result.items);
        setTotal(result.total);
        setError("");
      } catch (err) {
        if (cancelled || (err as { name?: string }).name === "AbortError") return;
        setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, level]);

  const groupCount = Math.max(1, Math.min(20, Number(count) || 1));

  return (
    <aside className="vtt-bestiary-palette">
      <div className="vtt-bestiary-head">
        <div>
          <span className="tiny muted">Drag to map</span>
          <h3>
            <BookOpen size={14} /> Bestiary
          </h3>
        </div>
        <IconButton label="Close bestiary" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </div>

      <div className="search-box">
        <Search size={14} />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search creatures…"
        />
      </div>

      <div className="vtt-bestiary-controls">
        <Field label="Level">
          <Input
            type="number"
            min={-1}
            max={30}
            value={level}
            onChange={(event) => setLevel(event.target.value)}
            placeholder="Any"
          />
        </Field>
        <Field label="Count">
          <Input
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        </Field>
        <Field label="Template">
          <Select
            value={template}
            onChange={(event) => setTemplate(event.target.value as MonsterTemplate)}
          >
            {(Object.keys(MONSTER_TEMPLATE_LABELS) as MonsterTemplate[]).map((value) => (
              <option key={value} value={value}>
                {MONSTER_TEMPLATE_LABELS[value]}
              </option>
            ))}
          </Select>
        </Field>
        <span className="tiny muted">
          {loading ? "Searching…" : `${monsters.length} of ${total}`}
        </span>
      </div>

      {error ? <div className="auth-error">{error}</div> : null}
      <p className="vtt-bestiary-hint">
        Drag a creature onto the map, or press Add to place it in the center.
        {groupCount > 1 ? ` Group of ${groupCount}.` : ""}
      </p>

      {loading ? (
        <Spinner label="Searching the bestiary…" />
      ) : (
        <div className="vtt-bestiary-list">
          {monsters.map((monster) => {
            const adjusted = applyMonsterTemplate(monster, template);
            const summary = stripHtml(adjusted.description || adjusted.blurb, 220);
            const otherSpeeds = adjusted.speeds.other
              .map((speed) => `${speed.value} ft. ${speed.type}`)
              .join(", ");
            return (
              <HoverCard
                key={monster.id}
                title={adjusted.name}
                subtitle={`Level ${adjusted.level} · ${adjusted.size} · ${
                  adjusted.traits.slice(0, 5).join(", ") || adjusted.source
                }`}
                meta={
                  <>
                    <div>
                      HP {adjusted.hp} · AC {adjusted.ac} · Fort {adjusted.fortitude} · Ref{" "}
                      {adjusted.reflex} · Will {adjusted.will}
                    </div>
                    <div>
                      Perception {adjusted.perception} · Speed {adjusted.speeds.base} ft.
                      {otherSpeeds ? `, ${otherSpeeds}` : ""}
                    </div>
                  </>
                }
                body={
                  <div className="bestiary-hover-body">
                    {adjusted.attacks.length ? (
                      <div>
                        <strong>Attacks</strong>{" "}
                        {adjusted.attacks
                          .map(
                            (attack) =>
                              `${attack.name} ${attack.bonus >= 0 ? "+" : ""}${attack.bonus} (${attack.damage})`
                          )
                          .join("; ")}
                      </div>
                    ) : null}
                    {adjusted.abilities.length ? (
                      <div>
                        <strong>Abilities</strong>{" "}
                        {[
                          ...adjusted.abilities.filter(
                            (ability) => ability.actionType !== "passive"
                          ),
                          ...adjusted.abilities.filter(
                            (ability) => ability.actionType === "passive"
                          ),
                        ]
                          .slice(0, 8)
                          .map(
                            (ability) =>
                              `${ability.name} (${formatActionCost(ability.actions, ability.actionType)})`
                          )
                          .join(", ")}
                        {adjusted.abilities.length > 8 ? ", …" : ""}
                      </div>
                    ) : null}
                    {summary ? <p>{summary}</p> : null}
                  </div>
                }
                footer={`${adjusted.source} · Drag onto the map or press Add`}
              >
                <div
                  className="vtt-bestiary-row"
                  draggable
                  onDragStart={(event) => {
                    const payload: BestiaryDragPayload = {
                      monster: adjusted,
                      count: groupCount,
                    };
                    event.dataTransfer.setData(BESTIARY_DRAG_TYPE, JSON.stringify(payload));
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                >
                  <GripVertical size={13} className="muted" />
                  <img className="vtt-bestiary-avatar" src={creatureAvatarUrl(adjusted)} alt="" />
                  <span className="grow">
                    <strong>{adjusted.name}</strong>
                    <span className="tiny muted">
                      Level {adjusted.level} · {adjusted.size} · {adjusted.hp} HP · AC {adjusted.ac}
                    </span>
                    {adjusted.traits.length ? (
                      <span className="vtt-bestiary-traits">
                        {adjusted.traits.slice(0, 6).map((trait) => (
                          <Tag key={trait}>{traitLabel(trait)}</Tag>
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <span className="vtt-bestiary-row-actions">
                    <IconButton
                      label={`Open ${adjusted.name} statblock`}
                      onClick={() => setStatblock(adjusted)}
                    >
                      <ScrollText size={13} />
                    </IconButton>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Plus size={12} />}
                      onClick={() => onAdd(adjusted, groupCount)}
                    >
                      Add
                    </Button>
                  </span>
                </div>
              </HoverCard>
            );
          })}
          {!monsters.length ? <p className="muted small">No creatures match that search.</p> : null}
        </div>
      )}

      <Modal
        open={statblock !== null}
        onClose={() => setStatblock(null)}
        title={statblock?.name ?? "Monster statblock"}
        wide
      >
        {statblock ? <CompendiumDetail kind="monster" entry={statblock} /> : null}
      </Modal>
    </aside>
  );
}
