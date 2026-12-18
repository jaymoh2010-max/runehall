import { useEffect, useState } from "react";
import { summonCreatureTraits, summonLevelCap } from "../../../shared/summons";
import type { Monster } from "../../../shared/types";
import { api } from "../../api";
import { getSocket } from "../../socket";
import { errorMessage, useToasts } from "../../stores";
import { Button, Field, Input, Modal, Select } from "../ui";

export interface PendingSummon {
  id: string;
  spellId: string;
  name: string;
  rank: number;
}

export function SummonPlacement({
  summon,
  campaignId,
  characterId,
  onClose,
}: {
  summon: PendingSummon;
  campaignId: string;
  characterId: string;
  onClose: () => void;
}) {
  const toast = useToasts((state) => state.push);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Monster[]>([]);
  const [choice, setChoice] = useState("");
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const cap = summonLevelCap(summon.spellId, summon.rank);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      q: query.trim(),
      trait: summonCreatureTraits(summon.spellId).join(","),
      levelMax: String(cap),
      rarity: "common",
      limit: "60",
    });
    const timer = window.setTimeout(() => {
      api<{ items: Monster[] }>(`/api/compendium/monsters?${params}`)
        .then(({ items }) => {
          if (!cancelled) setResults(items);
        })
        .catch((cause) => {
          if (!cancelled) setError(errorMessage(cause));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cap, query, summon.spellId]);

  const place = () => {
    if (loading || placing || !choice) return;
    const socket = getSocket();
    if (!socket.connected) {
      setError("Reconnect before placing your summon.");
      return;
    }
    setPlacing(true);
    setError("");
    socket
      .timeout(8_000)
      .emit(
        "summon:create",
        {
          campaignId,
          characterId,
          spellId: summon.spellId,
          castId: summon.id,
          rank: summon.rank,
          monsterId: choice,
        },
        (cause, result) => {
          setPlacing(false);
          if (cause || !result?.ok) {
            setError(result?.error ?? "The table did not confirm placement.");
            return;
          }
          toast("Summon placed on the map.", "success");
          onClose();
        }
      );
  };

  return (
    <Modal
      open
      title={`Place ${summon.name}`}
      subtitle={`Rank ${summon.rank} · Eligible creatures up to level ${cap}.`}
      onClose={() => {
        if (!placing) onClose();
      }}
      footer={
        <>
          <Button variant="ghost" disabled={placing} onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" loading={placing} disabled={loading || !choice} onClick={place}>
            Place summon
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Search eligible creatures">
          <Input
            value={query}
            disabled={placing}
            onChange={(event) => {
              setLoading(true);
              setChoice("");
              setError("");
              setQuery(event.target.value);
            }}
          />
        </Field>
        <Field label="Creature">
          <Select
            value={choice}
            disabled={loading || placing}
            onChange={(event) => setChoice(event.target.value)}
          >
            <option value="">{loading ? "Loading…" : "Choose a creature"}</option>
            {results.map((monster) => (
              <option key={monster.id} value={monster.id}>
                {monster.name} (level {monster.level})
              </option>
            ))}
          </Select>
        </Field>
        {!loading && !results.length && !error ? <p>No eligible creatures found.</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        <p className="tiny muted">
          The token appears near your caster. End the sustained spell to remove it. Apply any
          tradition or deity restrictions at the table.
        </p>
      </div>
    </Modal>
  );
}
