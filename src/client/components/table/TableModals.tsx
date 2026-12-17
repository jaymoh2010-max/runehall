import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  ImagePlus,
  Map,
  Plus,
  Search,
  Shield,
  Swords,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import type {
  AmbientLight,
  CharacterRecord,
  MapLayerSettings,
  Monster,
  PartyVisionScope,
  Scene,
  Token,
} from "../../../shared/types";
import {
  BUILTIN_MAP_CATEGORIES,
  BUILTIN_MAP_THEMES,
  BUILTIN_MAPS,
  builtinMapCategoryLabel,
  builtinMapSquares,
  builtinMapThemeLabel,
  type BuiltinMap,
  type BuiltinMapCategory,
  type BuiltinMapTheme,
} from "../../../shared/builtinMaps";
import { tokenTurnEffectsFromMonster } from "../../../shared/tokenTurnEffects";
import {
  defaultUvttImportOptions,
  parseUvtt,
  SIMPLE_UVTT_IMPORT_OPTIONS,
  uvttGridSettings,
  uvttSceneImportData,
  type UvttImport,
  type UvttImportOptions,
} from "../../../shared/uvtt";
import { uvttImageFile } from "../../uvttImport";
import {
  MONSTER_TEMPLATE_LABELS,
  applyMonsterTemplate,
  type MonsterTemplate,
} from "../../../shared/monsterTemplates";
import { AMBIENT_LIGHT_OPTIONS, PARTY_VISION_OPTIONS } from "../../../shared/lighting";
import {
  effectiveMapLayers,
  normalizeMapLayers,
  SIMPLE_MAP_LAYERS,
  TACTICAL_MAP_LAYERS,
} from "../../../shared/mapLayers";
import { stripHtml } from "../../../shared/compendium";
import { HoverCard } from "../HoverCard";
import { characterTokenPayload } from "./characterDrag";
import { api, uploadImage } from "../../api";
import { createThumbnailFile } from "../../thumbnail";
import { errorMessage } from "../../stores";
import { useToasts } from "../../stores";
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  Field,
  IconButton,
  Input,
  Modal,
  RarityTag,
  RichText,
  Select,
  Spinner,
  Stat,
  Tag,
  Textarea,
  Toggle,
} from "../ui";

// ---------------------------------------------------------------------------
// Add token
// ---------------------------------------------------------------------------
export function AddTokenModal({
  open,
  onClose,
  characters,
  onCreate,
  onCreateMany,
  defaultPosition,
  gridSize = 70,
  isGm = true,
  userId,
  placedCharacterIds = [],
}: {
  open: boolean;
  onClose: () => void;
  characters: CharacterRecord[];
  onCreate: (token: Partial<Token>) => void;
  onCreateMany?: (tokens: Partial<Token>[]) => void;
  defaultPosition: { x: number; y: number };
  gridSize?: number;
  isGm?: boolean;
  userId?: string;
  placedCharacterIds?: string[];
}) {
  const ownCharacters = useMemo(
    () => (isGm ? characters : characters.filter((character) => character.userId === userId)),
    [characters, isGm, userId]
  );
  const [tab, setTab] = useState<"party" | "monster" | "custom">("party");
  const [monsterQuery, setMonsterQuery] = useState("");
  const [monsters, setMonsters] = useState<Monster[]>([]);
  const [selectedMonster, setSelectedMonster] = useState<Monster | null>(null);
  const [monsterCount, setMonsterCount] = useState("1");
  const [monsterTemplate, setMonsterTemplate] = useState<MonsterTemplate>("standard");
  const [monsterLoading, setMonsterLoading] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customHp, setCustomHp] = useState("10");
  const [customAc, setCustomAc] = useState("15");
  const [customSize, setCustomSize] = useState("1");
  const [customColor, setCustomColor] = useState("#c8a96b");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTab(isGm && !ownCharacters.length ? "monster" : "party");
    setMonsterQuery("");
    setSelectedMonster(null);
    setMonsterCount("1");
    setMonsterTemplate("standard");
    setError("");
  }, [open, isGm, ownCharacters.length]);

  useEffect(() => {
    if (!open || tab !== "monster") return;
    let cancelled = false;
    const controller = new AbortController();
    setMonsterLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<{ items: Monster[] }>(
          `/api/compendium/monsters?q=${encodeURIComponent(monsterQuery)}&limit=40`,
          { signal: controller.signal }
        );
        if (cancelled) return;
        setMonsters(result.items);
      } catch (err) {
        if (cancelled || (err as { name?: string }).name === "AbortError") return;
        setError(errorMessage(err));
      } finally {
        if (!cancelled) setMonsterLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, tab, monsterQuery]);

  const previewMonster = selectedMonster
    ? applyMonsterTemplate(selectedMonster, monsterTemplate)
    : null;

  const custom = () => {
    const hp = Number(customHp) || 0;
    const ac = Number(customAc) || 0;
    if (!customName.trim()) {
      setError("Give the token a name.");
      return;
    }
    onCreate({
      name: customName.trim(),
      x: defaultPosition.x,
      y: defaultPosition.y,
      size: Number(customSize) || 1,
      color: customColor,
      hpCurrent: hp || null,
      hpMax: hp || null,
      ac: ac || null,
      conditions: [],
      hidden: false,
      locked: false,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isGm ? "Add a token" : "Place your token"}
      subtitle={
        isGm
          ? "Place a party member, a monster, or a custom marker."
          : "Place one of your characters on the active scene."
      }
      wide
    >
      {isGm ? (
        <div className="segmented" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={tab === "party" ? "is-active" : ""}
            onClick={() => setTab("party")}
          >
            <Users size={13} /> Party
          </button>
          <button
            type="button"
            className={tab === "monster" ? "is-active" : ""}
            onClick={() => setTab("monster")}
          >
            <Swords size={13} /> Bestiary
          </button>
          <button
            type="button"
            className={tab === "custom" ? "is-active" : ""}
            onClick={() => setTab("custom")}
          >
            <Plus size={13} /> Custom
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="auth-error" style={{ marginBottom: 12 }}>
          {error}
        </div>
      ) : null}

      {tab === "party" ? (
        <div className="token-add-list">
          {ownCharacters.map((character) => {
            const alreadyPlaced = !isGm && placedCharacterIds.includes(character.id);
            return (
              <div key={character.id} className="token-add-row">
                <Avatar name={character.name} src={character.summary?.portraitUrl} size={42} />
                <div className="grow">
                  <strong>{character.name}</strong>
                  <p className="tiny muted">
                    {character.summary
                      ? `Level ${character.summary.level} ${character.summary.className} · ${character.summary.hp} HP · AC ${character.summary.ac}`
                      : "Unfinished character"}
                    {character.ownerName ? ` · ${character.ownerName}` : ""}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Plus size={13} />}
                  disabled={alreadyPlaced}
                  onClick={() => {
                    onCreate(
                      characterTokenPayload(character, defaultPosition.x, defaultPosition.y)
                    );
                    onClose();
                  }}
                >
                  {alreadyPlaced ? "On scene" : "Place"}
                </Button>
              </div>
            );
          })}
          {!ownCharacters.length ? (
            <p className="muted small">
              {isGm
                ? "No characters in this campaign yet. Create one from the Party tab."
                : "You don't have a character in this campaign yet."}
            </p>
          ) : null}
        </div>
      ) : tab === "monster" ? (
        <div className="token-monster-layout">
          <div className="token-monster-list">
            <div className="search-box">
              <Search size={15} />
              <Input
                autoFocus
                value={monsterQuery}
                onChange={(event) => setMonsterQuery(event.target.value)}
                placeholder="Search the bestiary…"
              />
            </div>
            <div className="token-monster-results">
              {monsterLoading ? <Spinner label="Searching…" /> : null}
              {monsters.map((monster) => (
                <HoverCard
                  key={monster.id}
                  title={monster.name}
                  subtitle={`Level ${monster.level} · ${monster.source}`}
                  meta={
                    <span>
                      {monster.hp} HP · AC {monster.ac} · {monster.size}
                    </span>
                  }
                  body={stripHtml(monster.description || monster.blurb, 220) || undefined}
                >
                  <button
                    type="button"
                    className={`picker-item ${selectedMonster?.id === monster.id ? "is-selected" : ""}`}
                    onClick={() => setSelectedMonster(monster)}
                  >
                    <div className="picker-item-main">
                      <span className="picker-item-name">{monster.name}</span>
                      <span className="picker-item-sub">
                        Level {monster.level} · {monster.hp} HP · AC {monster.ac}
                      </span>
                    </div>
                    {monster.rarity !== "common" ? <RarityTag rarity={monster.rarity} /> : null}
                  </button>
                </HoverCard>
              ))}
              {!monsterLoading && !monsters.length ? (
                <p className="muted small">No creatures match that search.</p>
              ) : null}
            </div>
          </div>
          <div className="token-monster-detail">
            {previewMonster ? (
              <>
                <div className="row-between">
                  <div>
                    <h3>{previewMonster.name}</h3>
                    <p className="tiny muted">
                      Level {previewMonster.level} · {previewMonster.source}
                    </p>
                  </div>
                  <RarityTag rarity={previewMonster.rarity} />
                </div>
                <div className="chip-row" style={{ marginTop: 9 }}>
                  {previewMonster.traits.map((trait) => (
                    <Tag key={trait}>{trait}</Tag>
                  ))}
                </div>
                <div className="spell-meta-grid" style={{ marginTop: 12 }}>
                  <div>
                    <span>HP</span>
                    <strong>{previewMonster.hp}</strong>
                  </div>
                  <div>
                    <span>AC</span>
                    <strong>{previewMonster.ac}</strong>
                  </div>
                  <div>
                    <span>Fort</span>
                    <strong>{previewMonster.fortitude}</strong>
                  </div>
                  <div>
                    <span>Ref</span>
                    <strong>{previewMonster.reflex}</strong>
                  </div>
                  <div>
                    <span>Will</span>
                    <strong>{previewMonster.will}</strong>
                  </div>
                  <div>
                    <span>Perception</span>
                    <strong>{previewMonster.perception}</strong>
                  </div>
                </div>
                <RichText
                  html={previewMonster.description || previewMonster.blurb}
                  className="monster-blurb"
                />
                <div className="token-monster-add">
                  <Field label="Template">
                    <Select
                      value={monsterTemplate}
                      onChange={(event) =>
                        setMonsterTemplate(event.target.value as MonsterTemplate)
                      }
                    >
                      {(Object.keys(MONSTER_TEMPLATE_LABELS) as MonsterTemplate[]).map((value) => (
                        <option key={value} value={value}>
                          {MONSTER_TEMPLATE_LABELS[value]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Count" hint="Groups move and roll initiative together.">
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={monsterCount}
                      onChange={(event) => setMonsterCount(event.target.value)}
                    />
                  </Field>
                  <Button
                    variant="primary"
                    icon={<Plus size={15} />}
                    onClick={() => {
                      const count = Math.max(1, Math.min(20, Number(monsterCount) || 1));
                      const groupId =
                        count > 1
                          ? `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
                          : null;
                      const columns = Math.ceil(Math.sqrt(count));
                      const rows = Math.ceil(count / columns);
                      const spacing = Math.max(40, gridSize);
                      const partials = Array.from({ length: count }, (_, index) => {
                        const column = index % columns;
                        const row = Math.floor(index / columns);
                        return {
                          name:
                            count > 1
                              ? `${previewMonster.name} ${index + 1}`.slice(0, 80)
                              : previewMonster.name,
                          x: defaultPosition.x + (column - (columns - 1) / 2) * spacing,
                          y: defaultPosition.y + (row - (rows - 1) / 2) * spacing,
                          size: previewMonster.sizeCells,
                          color: "#b06767",
                          hpCurrent: previewMonster.hp,
                          hpMax: previewMonster.hp,
                          ac: previewMonster.ac,
                          monsterId: previewMonster.id,
                          initiativeBonus: previewMonster.perception,
                          groupId,
                          groupName: groupId ? previewMonster.name : null,
                          conditions: [],
                          turnEffects: tokenTurnEffectsFromMonster(previewMonster),
                          hidden: false,
                          locked: false,
                        };
                      });
                      if (count > 1 && onCreateMany) onCreateMany(partials);
                      else onCreate(partials[0]);
                      onClose();
                    }}
                  >
                    Add{" "}
                    {Number(monsterCount) > 1
                      ? `${Math.max(1, Math.min(20, Number(monsterCount) || 1))} × ${previewMonster.name}`
                      : previewMonster.name}
                  </Button>
                </div>
              </>
            ) : (
              <div className="picker-detail-empty">
                <Swords size={26} />
                <p>Select a creature to inspect its stats.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="stack">
          <Field label="Token name">
            <Input
              autoFocus
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder="e.g. Strange Statue"
            />
          </Field>
          <div className="form-grid">
            <Field label="Hit points">
              <Input
                type="number"
                value={customHp}
                onChange={(event) => setCustomHp(event.target.value)}
              />
            </Field>
            <Field label="Armor class">
              <Input
                type="number"
                value={customAc}
                onChange={(event) => setCustomAc(event.target.value)}
              />
            </Field>
            <Field label="Size">
              <Select value={customSize} onChange={(event) => setCustomSize(event.target.value)}>
                <option value="1">1 square (Medium)</option>
                <option value="2">2 squares (Large)</option>
                <option value="3">3 squares (Huge)</option>
                <option value="4">4 squares (Gargantuan)</option>
              </Select>
            </Field>
            <Field label="Color">
              <input
                className="token-color-input"
                type="color"
                value={customColor}
                aria-label="Token color"
                onChange={(event) => setCustomColor(event.target.value)}
              />
            </Field>
          </div>
          <Button variant="primary" icon={<Plus size={15} />} onClick={custom}>
            Place token
          </Button>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Scene manager
// ---------------------------------------------------------------------------
export function SceneManagerModal({
  open,
  onClose,
  canManage,
  campaignId,
  scenes,
  activeSceneId,
  onActivate,
  onDelete,
  onDuplicate,
  onReorder,
  onCreated,
  onEdit,
}: {
  open: boolean;
  onClose: () => void;
  canManage: boolean;
  campaignId: string;
  scenes: Scene[];
  activeSceneId: string | null;
  onActivate: (sceneId: string) => void;
  onDelete: (sceneId: string) => void;
  onDuplicate: (sceneId: string) => void;
  onReorder: (sceneIds: string[]) => void;
  onCreated: (scene: Scene) => void;
  onEdit: (scene: Scene) => void;
}) {
  const toast = useToasts((state) => state.push);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [gridSize, setGridSize] = useState("70");
  const [activateOnCreate, setActivateOnCreate] = useState(true);
  const [visibleOnCreate, setVisibleOnCreate] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uvttImport, setUvttImport] = useState<UvttImport | null>(null);
  const [uvttFile, setUvttFile] = useState<File | null>(null);
  const [uvttOptions, setUvttOptions] = useState<UvttImportOptions>({
    ...SIMPLE_UVTT_IMPORT_OPTIONS,
  });
  const [gridOffsetX, setGridOffsetX] = useState("0");
  const [gridOffsetY, setGridOffsetY] = useState("0");
  const [selectedBuiltinId, setSelectedBuiltinId] = useState<string | null>(null);
  const [mapCategory, setMapCategory] = useState<"all" | BuiltinMapCategory>("all");
  const [mapTheme, setMapTheme] = useState<"all" | BuiltinMapTheme>("all");
  const [dimensions, setDimensions] = useState({ width: 1600, height: 1000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draggingSceneId, setDraggingSceneId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileRequestRef = useRef(0);

  const selectedBuiltin = selectedBuiltinId
    ? (BUILTIN_MAPS.find((map) => map.id === selectedBuiltinId) ?? null)
    : null;
  const visibleBuiltinMaps = BUILTIN_MAPS.filter(
    (map) =>
      (mapCategory === "all" || map.category === mapCategory) &&
      (mapTheme === "all" || map.themes.includes(mapTheme))
  ).sort((a, b) => Number(Boolean(b.color)) - Number(Boolean(a.color)));

  useEffect(() => {
    if (!open) {
      setCreating(false);
      setName("");
      setActivateOnCreate(true);
      setFile(null);
      setUvttImport(null);
      setUvttFile(null);
      setUvttOptions({ ...SIMPLE_UVTT_IMPORT_OPTIONS });
      setUploadPreview(null);
      setGridOffsetX("0");
      setGridOffsetY("0");
      setSelectedBuiltinId(null);
      setMapCategory("all");
      setMapTheme("all");
      setError("");
      fileRequestRef.current += 1;
    }
  }, [open]);

  const selectBuiltin = (map: BuiltinMap | null) => {
    fileRequestRef.current += 1;
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setFile(null);
    setUvttImport(null);
    setUvttFile(null);
    setUvttOptions({ ...SIMPLE_UVTT_IMPORT_OPTIONS });
    setUploadPreview(null);
    setSelectedBuiltinId(map?.id ?? null);
    if (!map) {
      setDimensions({ width: 1600, height: 1000 });
      setGridSize("70");
      setGridOffsetX("0");
      setGridOffsetY("0");
      return;
    }
    setDimensions({ width: map.width, height: map.height });
    setGridSize(String(map.gridSize));
    setGridOffsetX(String(map.gridOffsetX ?? 0));
    setGridOffsetY(String(map.gridOffsetY ?? 0));
    setName((current) => {
      const trimmed = current.trim();
      return !trimmed || BUILTIN_MAPS.some((entry) => entry.name === trimmed) ? map.name : current;
    });
  };

  const pickFile = async (picked: File | null) => {
    const request = ++fileRequestRef.current;
    setError("");
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setUploadPreview(null);
    setFile(null);
    setUvttImport(null);
    setUvttFile(null);
    if (!picked) return;
    setSelectedBuiltinId(null);
    const looksUvtt =
      /\.(dd2vtt|uvtt|df2vtt)$/i.test(picked.name) || picked.type === "application/json";
    if (looksUvtt) {
      try {
        const text = await picked.text();
        if (request !== fileRequestRef.current) return;
        const parsed = parseUvtt(text);
        if (!parsed.ok) {
          setError(parsed.error);
          return;
        }
        const extracted = uvttImageFile(picked.name, parsed.map);
        const previewUrl = URL.createObjectURL(extracted);
        setUvttImport(parsed.map);
        setUvttFile(extracted);
        setUvttOptions(defaultUvttImportOptions(parsed.map));
        setUploadPreview(previewUrl);
        const grid = uvttGridSettings(parsed.map, true);
        setDimensions({ width: parsed.map.width, height: parsed.map.height });
        setGridSize(String(grid.gridSize));
        setGridOffsetX(String(grid.gridOffsetX));
        setGridOffsetY(String(grid.gridOffsetY));
        const baseName = picked.name.replace(/\.(dd2vtt|uvtt|df2vtt)$/i, "");
        setName((current) => (current.trim() ? current : baseName));
        const image = new Image();
        image.onload = () => {
          if (request !== fileRequestRef.current) return;
          if (image.naturalWidth && image.naturalHeight) {
            setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
          }
        };
        image.src = previewUrl;
      } catch {
        if (request === fileRequestRef.current) setError("Could not read that UVTT file.");
      }
      return;
    }
    setGridOffsetX("0");
    setGridOffsetY("0");
    setFile(picked);
    const url = URL.createObjectURL(picked);
    setUploadPreview(url);
    const image = new Image();
    image.onload = () => {
      if (request !== fileRequestRef.current) return;
      setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      setGridSize(String(estimateGridSize(image.naturalWidth, image.naturalHeight)));
    };
    image.src = url;
  };

  const uvttHasLayerContent = (options: UvttImportOptions): boolean =>
    options.walls ||
    options.doors ||
    options.lights ||
    (options.ambient && uvttImport?.ambientLight !== "bright");

  const setUvttOption = (key: keyof UvttImportOptions, value: boolean) => {
    setUvttOptions((current) => {
      const next = { ...current, [key]: value };
      if (key === "walls" || key === "doors" || key === "lights" || key === "ambient") {
        if (value) next.layers = true;
        if (!uvttHasLayerContent(next)) {
          next.layers = false;
          next.collision = false;
        }
        if (!next.walls && !next.doors) next.collision = false;
      }
      if (key === "layers" && !value) next.collision = false;
      return next;
    });
    if (key === "grid" && uvttImport) {
      const grid = uvttGridSettings(uvttImport, value);
      setGridSize(String(grid.gridSize));
      setGridOffsetX(String(grid.gridOffsetX));
      setGridOffsetY(String(grid.gridOffsetY));
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) {
      setError("Only the GM can create scenes.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      let imageUrl = selectedBuiltin?.imageUrl ?? null;
      let thumbnailUrl = selectedBuiltin?.thumbnailUrl ?? null;
      const uploadSource = uvttFile ?? file;
      if (uploadSource) {
        const thumbnailFile = await createThumbnailFile(uploadSource);
        const uploaded = await uploadImage(uploadSource, campaignId);
        imageUrl = uploaded.url;
        thumbnailUrl = null;
        if (thumbnailFile) {
          const thumbnail = await uploadImage(thumbnailFile, campaignId);
          thumbnailUrl = thumbnail.url;
        }
      }
      const uvttData = uvttImport ? uvttSceneImportData(uvttImport, uvttOptions) : null;
      const mapLayers = uvttData
        ? uvttData.mapLayers
        : file
          ? SIMPLE_MAP_LAYERS
          : selectedBuiltin
            ? TACTICAL_MAP_LAYERS
            : SIMPLE_MAP_LAYERS;
      const result = await api<{ scene: Scene }>(`/api/campaigns/${campaignId}/scenes`, {
        method: "POST",
        body: {
          name: name.trim() || selectedBuiltin?.name || "New Scene",
          imageUrl,
          thumbnailUrl,
          width: dimensions.width,
          height: dimensions.height,
          gridSize: Number(gridSize) || 70,
          gridOffsetX: Number(gridOffsetX) || 0,
          gridOffsetY: Number(gridOffsetY) || 0,
          activate: activateOnCreate,
          visible: visibleOnCreate,
          // Built-in tactical maps opt in; UVTT imports apply only the GM's
          // chosen options; plain custom uploads and blank scenes start simple.
          mapLayers,
          ...(uvttData
            ? {
                walls: uvttData.walls,
                lights: uvttData.lights,
                losEnabled: uvttData.losEnabled,
                wallCollision: uvttData.wallCollision,
                ambientLight: uvttData.ambientLight,
              }
            : {}),
        },
      });
      onCreated(result.scene);
      onClose();
      toast("Scene created.", "success");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scenes"
      subtitle="Maps, grid settings, and the active scene."
      wide
      bodyClassName={creating ? "scene-create-body" : undefined}
      dialogClassName={creating ? "modal-scene-create" : undefined}
    >
      {!creating ? (
        <>
          <div className="scene-manager-list">
            {scenes.map((scene, index) => (
              <div
                key={scene.id}
                className={`scene-manager-row ${scene.id === activeSceneId ? "is-active" : ""} ${scene.id === draggingSceneId ? "is-dragging" : ""}`}
                draggable={canManage}
                onDragStart={(event) => {
                  if (!canManage) return;
                  setDraggingSceneId(scene.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", scene.id);
                }}
                onDragOver={(event) => {
                  if (draggingSceneId && draggingSceneId !== scene.id) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (!draggingSceneId || draggingSceneId === scene.id) return;
                  const ids = scenes.map((entry) => entry.id);
                  const from = ids.indexOf(draggingSceneId);
                  const to = ids.indexOf(scene.id);
                  if (from < 0 || to < 0) return;
                  const [moved] = ids.splice(from, 1);
                  ids.splice(to, 0, moved);
                  onReorder(ids);
                  setDraggingSceneId(null);
                }}
                onDragEnd={() => setDraggingSceneId(null)}
              >
                <span className="scene-drag-handle" title="Drag to reorder">
                  <GripVertical size={14} />
                </span>
                <div className="scene-manager-thumb">
                  {scene.thumbnailUrl || scene.imageUrl ? (
                    <img
                      src={scene.thumbnailUrl ?? scene.imageUrl ?? ""}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <Map size={20} />
                  )}
                </div>
                <div className="grow">
                  <div className="row" style={{ gap: 7 }}>
                    <strong>{scene.name}</strong>
                    {scene.id === activeSceneId ? <Badge tone="gold">Active</Badge> : null}
                    {scene.visible === false ? <Badge tone="neutral">GM only</Badge> : null}
                  </div>
                  <p className="tiny muted">
                    {scene.width} × {scene.height} · {scene.gridSize}px grid ·{" "}
                    {scene.fogEnabled ? "Fog on" : "Fog off"}
                  </p>
                </div>
                <div className="row" style={{ gap: 5 }}>
                  {canManage ? (
                    <>
                      <IconButton
                        label="Move scene up"
                        disabled={index === 0}
                        onClick={() => {
                          if (index === 0) return;
                          const ids = scenes.map((entry) => entry.id);
                          [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
                          onReorder(ids);
                        }}
                      >
                        <ArrowUp size={13} />
                      </IconButton>
                      <IconButton
                        label="Move scene down"
                        disabled={index === scenes.length - 1}
                        onClick={() => {
                          if (index >= scenes.length - 1) return;
                          const ids = scenes.map((entry) => entry.id);
                          [ids[index], ids[index + 1]] = [ids[index + 1], ids[index]];
                          onReorder(ids);
                        }}
                      >
                        <ArrowDown size={13} />
                      </IconButton>
                    </>
                  ) : null}
                  {canManage && scene.id !== activeSceneId ? (
                    <Button size="sm" onClick={() => onActivate(scene.id)}>
                      Activate
                    </Button>
                  ) : null}
                  {canManage ? (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => onEdit(scene)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onDuplicate(scene.id)}>
                        Duplicate
                      </Button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Delete scene"
                        onClick={() => {
                          if (window.confirm(`Delete scene “${scene.name}” and all its tokens?`))
                            onDelete(scene.id);
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
            {!scenes.length ? (
              <p className="muted small">No scenes yet. Create one to open the map.</p>
            ) : null}
          </div>
          {canManage ? (
            <Button
              variant="primary"
              icon={<Plus size={15} />}
              onClick={() => setCreating(true)}
              style={{ marginTop: 14 }}
            >
              New scene
            </Button>
          ) : null}
        </>
      ) : (
        <form className="scene-create-form" onSubmit={create}>
          <div className="scene-create-top stack">
            {error ? <div className="auth-error">{error}</div> : null}
            <Field label="Scene name">
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. The Sunken Crypt"
              />
            </Field>
          </div>
          <div className="map-library scene-create-library">
            <div className="map-library-head">
              <div>
                <strong>Map library</strong>
                <p className="tiny muted">
                  Grid-aligned colour and line-art maps. Adventure themes are fan-made picks, not
                  official Paizo maps.
                </p>
              </div>
              <div className="map-library-tools">
                <Select
                  className="map-theme-select"
                  aria-label="Filter maps by adventure theme"
                  value={mapTheme}
                  onChange={(event) => setMapTheme(event.target.value as "all" | BuiltinMapTheme)}
                >
                  <option value="all">All adventure themes</option>
                  {BUILTIN_MAP_THEMES.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.label}
                    </option>
                  ))}
                </Select>
                <Button type="button" size="sm" variant="ghost" onClick={() => selectBuiltin(null)}>
                  Blank canvas
                </Button>
              </div>
            </div>
            <div className="map-library-categories">
              {BUILTIN_MAP_CATEGORIES.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className={mapCategory === category.id ? "is-active" : ""}
                  onClick={() => setMapCategory(category.id)}
                >
                  {category.label}
                </button>
              ))}
            </div>
            <div className="map-library-grid">
              {visibleBuiltinMaps.map((map) => {
                const squares = builtinMapSquares(map);
                const selected = map.id === selectedBuiltinId;
                return (
                  <button
                    key={map.id}
                    type="button"
                    className={`map-library-card ${selected ? "is-selected" : ""}`}
                    title={map.description}
                    onClick={() => selectBuiltin(selected ? null : map)}
                  >
                    <img src={map.thumbnailUrl} alt="" loading="lazy" decoding="async" />
                    <span className="map-library-copy">
                      <strong>{map.name}</strong>
                      <span className="map-library-meta">
                        {map.color ? <em className="map-library-color">Colour</em> : null}
                        <span className="tiny muted">
                          {builtinMapCategoryLabel(map.category)} · {squares.cols}×{squares.rows}{" "}
                          squares
                        </span>
                      </span>
                      <span className="map-library-themes">
                        {map.themes.slice(0, 2).map(builtinMapThemeLabel).join(" · ")}
                      </span>
                      {map.credit ? (
                        <span className="map-library-credit">
                          {map.credit} · {map.license}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
            {!visibleBuiltinMaps.length ? (
              <p className="muted small">
                No maps match that category and adventure theme. Try another combination.
              </p>
            ) : null}
          </div>
          <div className="scene-create-bottom stack">
            <div className="map-upload-zone compact" onClick={() => fileRef.current?.click()}>
              {uvttImport && uploadPreview ? (
                <div className="uvtt-preview" data-testid="uvtt-preview">
                  <img src={uploadPreview} alt="UVTT map preview" />
                  <svg
                    viewBox={`0 0 ${Math.max(1, dimensions.width)} ${Math.max(1, dimensions.height)}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    {uvttOptions.walls
                      ? uvttImport.walls
                          .filter((wall) => wall.kind === "wall")
                          .map((wall) => (
                            <line
                              key={wall.id}
                              x1={wall.x1}
                              y1={wall.y1}
                              x2={wall.x2}
                              y2={wall.y2}
                              className="uvtt-wall-line"
                            />
                          ))
                      : null}
                    {uvttOptions.doors
                      ? uvttImport.walls
                          .filter((wall) => wall.kind === "door")
                          .map((wall) => (
                            <line
                              key={wall.id}
                              x1={wall.x1}
                              y1={wall.y1}
                              x2={wall.x2}
                              y2={wall.y2}
                              className="uvtt-door-line"
                            />
                          ))
                      : null}
                    {uvttOptions.lights
                      ? uvttImport.lights.map((light) => (
                          <circle
                            key={light.id}
                            cx={light.x}
                            cy={light.y}
                            r={light.dimRadius}
                            className="uvtt-light-ring"
                          />
                        ))
                      : null}
                  </svg>
                </div>
              ) : uploadPreview ? (
                <img src={uploadPreview} alt="" />
              ) : (
                <>
                  <ImagePlus size={24} />
                  <strong>Upload a map or UVTT</strong>
                  <span className="tiny muted">
                    PNG, JPG, WebP, GIF, AVIF, .dd2vtt, or .uvtt · images up to 15 MB
                  </span>
                </>
              )}
              <input
                ref={fileRef}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif,.dd2vtt,.uvtt,.df2vtt,application/json"
                onChange={(event) => {
                  const picked = event.target.files?.[0] ?? null;
                  event.target.value = "";
                  void pickFile(picked);
                }}
              />
            </div>
            {uvttImport ? (
              <div className="uvtt-summary">
                <div className="row-between">
                  <span className="tiny muted">
                    {uvttFile?.name} · {dimensions.width} × {dimensions.height}
                  </span>
                  <Button
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => void pickFile(null)}
                  >
                    Remove
                  </Button>
                </div>
                <p className="tiny">
                  <strong>UVTT import:</strong> {uvttImport.stats.walls} wall segment
                  {uvttImport.stats.walls === 1 ? "" : "s"}, {uvttImport.stats.doors} door
                  {uvttImport.stats.doors === 1 ? "" : "s"}, {uvttImport.stats.lights} light
                  {uvttImport.stats.lights === 1 ? "" : "s"}. {uvttImport.mapSize.x} ×{" "}
                  {uvttImport.mapSize.y} squares at {uvttImport.gridSize}px grid. Ambient light:{" "}
                  {uvttImport.ambientLight}
                  {uvttImport.bakedLighting ? " (baked lighting in image)" : ""}.
                </p>
                <div className="uvtt-options" role="group" aria-label="UVTT import options">
                  <Checkbox
                    label={`Use UVTT grid (${uvttImport.gridSize}px)`}
                    checked={uvttOptions.grid}
                    onChange={(value) => setUvttOption("grid", value)}
                  />
                  <Checkbox
                    label={`Import walls (${uvttImport.stats.walls})`}
                    checked={uvttOptions.walls}
                    disabled={uvttImport.stats.walls === 0}
                    onChange={(value) => setUvttOption("walls", value)}
                  />
                  <Checkbox
                    label={`Import doors (${uvttImport.stats.doors})`}
                    checked={uvttOptions.doors}
                    disabled={uvttImport.stats.doors === 0}
                    onChange={(value) => setUvttOption("doors", value)}
                  />
                  <Checkbox
                    label={`Import map lights (${uvttImport.stats.lights})`}
                    checked={uvttOptions.lights}
                    disabled={uvttImport.stats.lights === 0}
                    onChange={(value) => setUvttOption("lights", value)}
                  />
                  <Checkbox
                    label={`Use map ambient light (${uvttImport.ambientLight})`}
                    checked={uvttOptions.ambient}
                    onChange={(value) => setUvttOption("ambient", value)}
                  />
                  <Checkbox
                    label="Enable walls and lighting layers"
                    checked={uvttOptions.layers}
                    disabled={!uvttHasLayerContent(uvttOptions)}
                    onChange={(value) => setUvttOption("layers", value)}
                  />
                  <Checkbox
                    label="Walls block movement"
                    checked={uvttOptions.collision}
                    disabled={!uvttOptions.layers || (!uvttOptions.walls && !uvttOptions.doors)}
                    onChange={(value) => setUvttOption("collision", value)}
                  />
                </div>
                <p className="tiny muted">
                  Starts simple: the embedded map and UVTT grid are used, and every extra feature
                  stays off until you enable it. Unchecked features are skipped when the scene is
                  created; grid, dimensions, and offsets remain editable below.
                </p>
                {uvttImport.warnings.length ? (
                  <ul className="uvtt-warnings tiny muted">
                    {uvttImport.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : file ? (
              <div className="row-between">
                <span className="tiny muted">
                  {file.name} · {dimensions.width} × {dimensions.height}
                </span>
                <Button size="sm" type="button" variant="ghost" onClick={() => void pickFile(null)}>
                  Remove
                </Button>
              </div>
            ) : null}
            {selectedBuiltin ? (
              <p className="tiny muted">
                Selected: <strong>{selectedBuiltin.name}</strong> — {selectedBuiltin.description}{" "}
                Themes: {selectedBuiltin.themes.map(builtinMapThemeLabel).join(", ")}.
                {selectedBuiltin.credit ? (
                  <>
                    {" "}
                    · {selectedBuiltin.credit} ({selectedBuiltin.license})
                  </>
                ) : null}
              </p>
            ) : null}
            <div className="form-grid">
              <Field label="Grid size (px)" hint="Leave room for drag and measurement.">
                <Input
                  type="number"
                  value={gridSize}
                  min={20}
                  max={300}
                  onChange={(event) => setGridSize(event.target.value)}
                />
              </Field>
              <Field label="Dimensions" hint="Auto-detected from the map; editable for alignment.">
                <div className="row" style={{ gap: 6 }}>
                  <Input
                    type="number"
                    value={dimensions.width}
                    onChange={(event) =>
                      setDimensions((d) => ({ ...d, width: Number(event.target.value) || 1600 }))
                    }
                  />
                  <span className="muted">×</span>
                  <Input
                    type="number"
                    value={dimensions.height}
                    onChange={(event) =>
                      setDimensions((d) => ({ ...d, height: Number(event.target.value) || 1000 }))
                    }
                  />
                </div>
              </Field>
              <Field label="Grid offset X">
                <Input
                  type="number"
                  value={gridOffsetX}
                  onChange={(event) => setGridOffsetX(event.target.value)}
                />
              </Field>
              <Field label="Grid offset Y">
                <Input
                  type="number"
                  value={gridOffsetY}
                  onChange={(event) => setGridOffsetY(event.target.value)}
                />
              </Field>
            </div>
            <div className="scene-create-toggles">
              <Toggle
                checked={visibleOnCreate}
                onChange={setVisibleOnCreate}
                label={
                  visibleOnCreate
                    ? "Visible to players"
                    : "GM only - players will not receive this scene"
                }
              />
              <Toggle
                checked={activateOnCreate}
                onChange={setActivateOnCreate}
                label="Activate this scene after creating it"
              />
            </div>
          </div>
          <div className="modal-foot">
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              Back
            </Button>
            <Button type="submit" variant="primary" loading={busy} icon={<Upload size={15} />}>
              Create scene
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Scene editor
// ---------------------------------------------------------------------------
type CalibrationDrag = {
  /** Image-space position where the drag started. */
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Screen-space starting point, used to ignore accidental clicks. */
  clientX: number;
  clientY: number;
};

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Keep an offset centered around zero without changing which grid lines it describes. */
function normalizeGridOffset(value: number, gridSize: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(gridSize) || gridSize <= 0) return 0;
  const remainder = ((value % gridSize) + gridSize) % gridSize;
  const centered = remainder > gridSize / 2 ? remainder - gridSize : remainder;
  return Math.round(centered * 10) / 10;
}

/** Rough starting guess for a map; the GM can calibrate it precisely. */
function estimateGridSize(width: number, height: number): number {
  const ratio = width / Math.max(1, height);
  const estimate = ratio > 2.4 ? Math.round(height / 14) : Math.round(width / 24);
  return clampNumber(estimate, 20, 300);
}

export function SceneEditModal({
  open,
  onClose,
  scene,
  campaignMapLayersEnabled,
  campaignMapLayers,
  onSave,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  scene: Scene | null;
  campaignMapLayersEnabled: boolean;
  campaignMapLayers: MapLayerSettings;
  onSave: (scene: Scene) => void;
  onDelete: (sceneId: string) => void;
}) {
  const toast = useToasts((state) => state.push);
  const [name, setName] = useState("");
  const [gridSize, setGridSize] = useState("70");
  const [offsetX, setOffsetX] = useState("0");
  const [offsetY, setOffsetY] = useState("0");
  const [fogEnabled, setFogEnabled] = useState(true);
  const [sceneVisible, setSceneVisible] = useState(true);
  const [losEnabled, setLosEnabled] = useState(false);
  const [wallCollision, setWallCollision] = useState(false);
  const [ambientLight, setAmbientLight] = useState<AmbientLight>("bright");
  const [clearMapLights, setClearMapLights] = useState(false);
  const [visionScope, setVisionScope] = useState<PartyVisionScope>("shared");
  const [propCollision, setPropCollision] = useState(false);
  const [mapLayersOverride, setMapLayersOverride] = useState<MapLayerSettings | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState({ width: 1600, height: 1000 });
  const [calibration, setCalibration] = useState<CalibrationDrag | null>(null);
  const [calibrationSquares, setCalibrationSquares] = useState("4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!scene || !open) return;
    setName(scene.name);
    setGridSize(String(scene.gridSize));
    setOffsetX(String(scene.gridOffsetX));
    setOffsetY(String(scene.gridOffsetY));
    setFogEnabled(scene.fogEnabled);
    setSceneVisible(scene.visible !== false);
    setLosEnabled(Boolean(scene.losEnabled));
    setWallCollision(Boolean(scene.wallCollision));
    setAmbientLight(scene.ambientLight ?? "bright");
    setClearMapLights(false);
    setVisionScope(scene.visionScope ?? "shared");
    setPropCollision(Boolean(scene.propCollision));
    setMapLayersOverride(
      scene.mapLayers ? normalizeMapLayers(scene.mapLayers, SIMPLE_MAP_LAYERS) : null
    );
    setFile(null);
    setPreview(null);
    setDimensions({ width: scene.width, height: scene.height });
    setCalibration(null);
    setCalibrationSquares("4");
    setError("");
  }, [scene, open]);

  if (!scene) return null;

  const effectiveLayers = effectiveMapLayers(
    campaignMapLayersEnabled,
    campaignMapLayers,
    mapLayersOverride
  );
  const layerSummary =
    [
      effectiveLayers.walls ? "walls/doors" : null,
      effectiveLayers.props ? "props" : null,
      effectiveLayers.lighting ? "lighting/vision" : null,
      effectiveLayers.collision ? "collision" : null,
    ]
      .filter(Boolean)
      .join(", ") || "all off";

  const pickFile = (picked: File | null) => {
    setFile(picked);
    setCalibration(null);
    if (!picked) return setPreview(null);
    const url = URL.createObjectURL(picked);
    setPreview(url);
    const image = new Image();
    image.onload = () => {
      setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
      setGridSize(String(estimateGridSize(image.naturalWidth, image.naturalHeight)));
      setOffsetX("0");
      setOffsetY("0");
    };
    image.src = url;
  };

  const calibrationPoint = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: clampNumber(
        ((event.clientX - rect.left) / Math.max(1, rect.width)) * dimensions.width,
        0,
        dimensions.width
      ),
      y: clampNumber(
        ((event.clientY - rect.top) / Math.max(1, rect.height)) * dimensions.height,
        0,
        dimensions.height
      ),
    };
  };

  const startCalibration = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Stop the browser from starting a native image drag or text selection,
    // which would steal the pointer from the calibration gesture.
    event.preventDefault();
    const point = calibrationPoint(event);
    setCalibration({
      startX: point.x,
      startY: point.y,
      x: point.x,
      y: point.y,
      clientX: event.clientX,
      clientY: event.clientY,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveCalibration = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!calibration) return;
    const point = calibrationPoint(event);
    setCalibration((current) => (current ? { ...current, x: point.x, y: point.y } : current));
  };

  const cancelCalibration = () => setCalibration(null);

  const finishCalibration = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!calibration) return;
    const drag = calibration;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setCalibration(null);
    if (Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 6) return;
    const squares = clampNumber(Math.round(Number(calibrationSquares) || 4), 1, 50);
    const end = calibrationPoint(event);
    const distance = Math.hypot(end.x - drag.startX, end.y - drag.startY);
    if (distance < 1) return;
    const nextGridSize = clampNumber(Math.round(distance / squares), 20, 300);
    setGridSize(String(nextGridSize));
    setOffsetX(String(normalizeGridOffset(drag.startX, nextGridSize)));
    setOffsetY(String(normalizeGridOffset(drag.startY, nextGridSize)));
    toast(
      `Calibrated ${nextGridSize}px grid from ${squares} square${squares === 1 ? "" : "s"}.`,
      "success"
    );
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      let imageUrl = scene.imageUrl;
      let thumbnailUrl = scene.thumbnailUrl;
      if (file) {
        const thumbnailFile = await createThumbnailFile(file);
        const uploaded = await uploadImage(file, scene.campaignId);
        imageUrl = uploaded.url;
        thumbnailUrl = null;
        if (thumbnailFile) {
          const thumbnail = await uploadImage(thumbnailFile, scene.campaignId);
          thumbnailUrl = thumbnail.url;
        }
      }
      const result = await api<{ scene: Scene }>(`/api/scenes/${scene.id}`, {
        method: "PATCH",
        body: {
          name: name.trim() || scene.name,
          gridSize: Number(gridSize) || scene.gridSize,
          gridOffsetX: Number(offsetX) || 0,
          gridOffsetY: Number(offsetY) || 0,
          fogEnabled,
          visible: sceneVisible,
          losEnabled,
          wallCollision,
          ambientLight,
          visionScope,
          propCollision,
          mapLayers: mapLayersOverride,
          ...(clearMapLights ? { lights: [] } : {}),
          imageUrl,
          thumbnailUrl,
          width: dimensions.width,
          height: dimensions.height,
        },
      });
      onSave(result.scene);
      onClose();
      toast("Scene updated.", "success");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit “${scene.name}”`}
      subtitle="Grid alignment, fog, and map image."
      wide
    >
      <form className="stack" onSubmit={save}>
        {error ? <div className="auth-error">{error}</div> : null}
        <Field label="Scene name">
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <div className="map-upload-zone compact" onClick={() => fileRef.current?.click()}>
          {preview || scene.imageUrl ? (
            <img src={preview ?? scene.imageUrl ?? ""} alt="" />
          ) : (
            <>
              <ImagePlus size={24} />
              <span>Replace map</span>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
          />
        </div>
        <div className="grid-calibration">
          <div className="grid-calibration-head">
            <strong>Grid calibration</strong>
            <label className="grid-calibration-squares">
              <span className="tiny muted">Squares in drag</span>
              <Input
                type="number"
                min={1}
                max={50}
                value={calibrationSquares}
                onChange={(event) => setCalibrationSquares(event.target.value)}
                aria-label="Squares in calibration drag"
              />
            </label>
          </div>
          <div
            className={`grid-calibration-canvas ${calibration ? "is-calibrating" : ""}`}
            style={{ aspectRatio: `${dimensions.width} / ${dimensions.height}` }}
            onPointerDown={startCalibration}
            onPointerMove={moveCalibration}
            onPointerUp={finishCalibration}
            onPointerCancel={cancelCalibration}
            onDragStart={(event) => event.preventDefault()}
            aria-label="Grid calibration preview. Drag across map squares to set grid size and offset."
            title="Drag across map squares to calibrate the grid."
          >
            {preview || scene.imageUrl ? (
              <img src={preview ?? scene.imageUrl ?? ""} alt="" draggable={false} />
            ) : (
              <div className="grid-calibration-blank" />
            )}
            <svg
              className="grid-calibration-lines"
              viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {(() => {
                const grid = Math.max(20, Number(gridSize) || scene.gridSize);
                const ox = Number(offsetX) || 0;
                const oy = Number(offsetY) || 0;
                const vertical: number[] = [];
                const horizontal: number[] = [];
                for (let x = ox; x <= dimensions.width && vertical.length < 200; x += grid)
                  if (x >= 0) vertical.push(x);
                for (let y = oy; y <= dimensions.height && horizontal.length < 200; y += grid)
                  if (y >= 0) horizontal.push(y);
                return (
                  <>
                    {vertical.map((x) => (
                      <line
                        key={`v-${x}`}
                        x1={x}
                        y1={0}
                        x2={x}
                        y2={dimensions.height}
                        stroke="rgba(229,202,145,0.55)"
                        strokeWidth={Math.max(1, dimensions.width / 900)}
                      />
                    ))}
                    {horizontal.map((y) => (
                      <line
                        key={`h-${y}`}
                        x1={0}
                        y1={y}
                        x2={dimensions.width}
                        y2={y}
                        stroke="rgba(229,202,145,0.55)"
                        strokeWidth={Math.max(1, dimensions.height / 900)}
                      />
                    ))}
                  </>
                );
              })()}
            </svg>
            {calibration ? (
              <>
                <svg
                  className="grid-calibration-drag"
                  viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <line
                    x1={calibration.startX}
                    y1={calibration.startY}
                    x2={calibration.x}
                    y2={calibration.y}
                    stroke="#e5ca91"
                    strokeWidth={2}
                    strokeDasharray="7 5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <span
                  className="grid-calibration-point"
                  style={{
                    left: `${(calibration.startX / dimensions.width) * 100}%`,
                    top: `${(calibration.startY / dimensions.height) * 100}%`,
                  }}
                />
                <span
                  className="grid-calibration-point"
                  style={{
                    left: `${(calibration.x / dimensions.width) * 100}%`,
                    top: `${(calibration.y / dimensions.height) * 100}%`,
                  }}
                />
              </>
            ) : null}
          </div>
          <p className="tiny muted">
            Drag across {calibrationSquares || "4"} squares, starting on a grid intersection, to set
            the grid size and offsets. Fine-tune with the numeric fields below.
          </p>
        </div>
        <div className="form-grid">
          <Field label="Grid size (px)" hint="One square is 5 feet.">
            <Input
              type="number"
              value={gridSize}
              min={20}
              max={300}
              aria-label="Grid size in pixels"
              onChange={(event) => setGridSize(event.target.value)}
            />
          </Field>
          <Field
            label="Player visibility"
            hint="GM-only scenes are prep space: players never receive the map, its name, or its tokens."
          >
            <Toggle
              checked={sceneVisible}
              onChange={setSceneVisible}
              label={sceneVisible ? "Visible to players" : "GM only"}
            />
          </Field>
          <Field label="Fog of war">
            <Toggle
              checked={fogEnabled}
              onChange={setFogEnabled}
              label={fogEnabled ? "Enabled" : "Disabled"}
            />
          </Field>
          <Field
            label="Advanced map layers"
            hint="Campaign master switch and per-scene override. Turning a layer off hides its rendering and behavior; stored data is kept."
          >
            {!campaignMapLayersEnabled ? (
              <p className="tiny muted">
                Advanced map layers are disabled for this campaign. Enable them in Campaign →
                Settings.
              </p>
            ) : (
              <div className="stack" style={{ gap: 6 }}>
                <Checkbox
                  label="Use campaign defaults"
                  checked={mapLayersOverride === null}
                  onChange={(useDefaults) =>
                    setMapLayersOverride(useDefaults ? null : { ...effectiveLayers })
                  }
                />
                {mapLayersOverride ? (
                  <>
                    <Checkbox
                      label="Walls and doors"
                      checked={mapLayersOverride.walls}
                      onChange={(value) =>
                        setMapLayersOverride((current) =>
                          current ? { ...current, walls: value } : current
                        )
                      }
                    />
                    <Checkbox
                      label="Props"
                      checked={mapLayersOverride.props}
                      onChange={(value) =>
                        setMapLayersOverride((current) =>
                          current ? { ...current, props: value } : current
                        )
                      }
                    />
                    <Checkbox
                      label="Token lighting and vision"
                      checked={mapLayersOverride.lighting}
                      onChange={(value) =>
                        setMapLayersOverride((current) =>
                          current ? { ...current, lighting: value } : current
                        )
                      }
                    />
                    <Checkbox
                      label="Wall and prop collision"
                      checked={mapLayersOverride.collision}
                      onChange={(value) =>
                        setMapLayersOverride((current) =>
                          current ? { ...current, collision: value } : current
                        )
                      }
                    />
                  </>
                ) : (
                  <p className="tiny muted">Using campaign defaults: {layerSummary}.</p>
                )}
              </div>
            )}
          </Field>
          <Field
            label="Line-of-sight fog"
            hint="Players see from character tokens using each token's vision radius (default 60 ft). Walls and closed doors block sight."
          >
            <Toggle
              checked={losEnabled}
              onChange={setLosEnabled}
              label={losEnabled ? "Dynamic" : "Manual reveal"}
              disabled={!campaignMapLayersEnabled || !effectiveLayers.lighting}
            />
          </Field>
          <Field
            label="Wall collision"
            hint="On: walls and closed doors block token movement. Open doors still pass."
          >
            <Toggle
              checked={wallCollision}
              onChange={setWallCollision}
              label={wallCollision ? "Walls block" : "Off"}
              disabled={
                !campaignMapLayersEnabled || !effectiveLayers.walls || !effectiveLayers.collision
              }
            />
          </Field>
          <Field label="Ambient light" hint="Used by token light sources and vision senses.">
            <Select
              value={ambientLight}
              onChange={(event) => setAmbientLight(event.target.value as AmbientLight)}
              disabled={!campaignMapLayersEnabled || !effectiveLayers.lighting}
            >
              {AMBIENT_LIGHT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          {(scene.lights?.length ?? 0) > 0 ? (
            <div className="field">
              <span className="field-label">Map lights</span>
              <div className="row-between">
                <span className="tiny muted">
                  {scene.lights.length} light{scene.lights.length === 1 ? "" : "s"}
                  {clearMapLights ? " - will be cleared on save" : ""}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setClearMapLights((value) => !value)}
                >
                  {clearMapLights ? "Keep lights" : "Clear lights"}
                </Button>
              </div>
              <span className="field-hint">
                Imported scene lights; active with the lighting layer.
              </span>
            </div>
          ) : null}
          <Field
            label="Vision scope"
            hint="Shared lets the party see through any friendly token. Per-player uses each player's own tokens."
          >
            <Select
              value={visionScope}
              onChange={(event) => setVisionScope(event.target.value as PartyVisionScope)}
              disabled={!campaignMapLayersEnabled || !effectiveLayers.lighting}
            >
              {PARTY_VISION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Prop collision"
            hint="On: every prop blocks token movement. Off: props are purely decorative."
          >
            <Toggle
              checked={propCollision}
              onChange={setPropCollision}
              label={propCollision ? "All props block" : "Off"}
              disabled={
                !campaignMapLayersEnabled || !effectiveLayers.props || !effectiveLayers.collision
              }
            />
          </Field>
          <Field label="Grid offset X">
            <Input
              type="number"
              value={offsetX}
              onChange={(event) => setOffsetX(event.target.value)}
            />
          </Field>
          <Field label="Grid offset Y">
            <Input
              type="number"
              value={offsetY}
              onChange={(event) => setOffsetY(event.target.value)}
            />
          </Field>
          <Field label="Width">
            <Input
              type="number"
              value={dimensions.width}
              onChange={(event) =>
                setDimensions((d) => ({ ...d, width: Number(event.target.value) || 1600 }))
              }
            />
          </Field>
          <Field label="Height">
            <Input
              type="number"
              value={dimensions.height}
              onChange={(event) =>
                setDimensions((d) => ({ ...d, height: Number(event.target.value) || 1000 }))
              }
            />
          </Field>
        </div>
        <p className="tiny muted">
          To rescale a map, replace the image and recalibrate the grid. Resizing the grid or
          dimensions does not move placed tokens, walls, props, or spell areas.
        </p>
        <div className="modal-foot" style={{ margin: "4px -22px -20px", paddingTop: 14 }}>
          <Button
            type="button"
            variant="danger"
            icon={<Trash2 size={14} />}
            onClick={() => {
              if (window.confirm(`Delete scene “${scene.name}”?`)) {
                onDelete(scene.id);
                onClose();
              }
            }}
          >
            Delete scene
          </Button>
          <span className="grow" />
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy} icon={<Check size={15} />}>
            Save scene
          </Button>
        </div>
      </form>
    </Modal>
  );
}
