// Sheet styles load with the sheet chunk, not the app entry. Keep this order:
// base sheet rules, then overlay overrides, then the vitals dashboard layout.
import "../../styles/pathbuilder-sheet.css";
import "../../styles.sheet-overlay.css";
import "../../styles.sheet-dashboard.css";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Calculator,
  ChevronDown,
  CircleAlert,
  Crosshair,
  Dices,
  FolderInput,
  Heart,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Star,
  Swords,
  TreePine,
  X,
} from "lucide-react";
import type {
  AbilityKey,
  ActionRef,
  Affliction,
  AfflictionType,
  CharacterAffliction,
  CharacterCondition,
  CharacterContext,
  CharacterCustomItem,
  CharacterDraft,
  CharacterEquipment,
  CharacterFavorite,
  CharacterRecord,
  DegreeOfSuccess,
  DerivedAttack,
  DerivedCharacter,
  DiceRollMeta,
  Equipment,
  RollResult,
  RunesmithRune,
  SaveKey,
  Spell,
  Token,
} from "../../../shared/types";
import { PROFICIENCY_NAMES } from "../../../shared/types";
import { filterAvailableActions } from "../../../shared/actionAvailability";
import {
  applyDailyPreparations,
  computeCharacter,
  isPreparedCasterClass,
  normalizeCharacterDraft,
  preparedCantripIds,
  signed,
  sourceSpellIds,
  spellSourceLabel,
  titleCase,
  withSourceSpellIds,
} from "../../../shared/rules";
import {
  ammoKindForAmmo,
  consumeAttackItem,
  currencyToCp,
  remainingKitContents,
  sellItemQuantity,
  setItemQuantity,
  spendCurrency,
  takeKitContent,
} from "../../../shared/inventory";
import {
  AFFLICTION_PRESETS,
  afflictionFromCompendium,
  afflictionTypeLabel,
  applyAfflictionSave,
  formatAfflictionDuration,
  newAfflictionId,
  normalizeAffliction,
} from "../../../shared/afflictions";
import { learnSpellCostCp, learnSpellDc } from "../../../shared/spellLearning";
import {
  flexibleWandRank,
  isSpellScroll,
  scrollSpellRank,
  specificWandSpell,
  staffSpells,
  staffSpecialEffect,
  staffEffectInfo,
  type StaffEffectBonus,
  wandSpellRank,
} from "../../../shared/itemSpellcasting";
import { activateItemOnDraft, itemUseInfo } from "../../../shared/itemActivation";
import { SpellPicker } from "../builder/pickers";
import { applyConditionChanges } from "../../../shared/conditions";
import { applyHpEditToDraft } from "../../../shared/damage";
import {
  hasRecoveryFeat,
  medicineRank,
  prepareDailyRecoveryState,
  RECOVERY_ACTIVITIES,
  recoveryActivityLabel,
  recoveryDcsForRank,
  type RecoveryActivity,
} from "../../../shared/recovery";
import { conditionBaseName } from "../../../shared/tokens";
import {
  applyRefocus,
  hasGraveSpells,
  REFOCUS_MINUTES,
  setFocusPoints,
  type RefocusResult,
} from "../../../shared/refocus";
import { applyAttackPenalty, rollFormula, upgradeDegreeOfSuccess } from "../../../shared/dice";
import type { LongRestResult } from "../../../shared/rest";
import {
  canRestoreSpellUse,
  cantripCastRank,
  castSpell,
  resetSpellUses,
  restoreSpellUse,
  setApparitionPipsUsed,
  setFontPipsUsed,
  setSlotPipsUsed,
  spellCastOptions,
  spellAttackMode,
  spellDamageAtRank,
  spellRequiresAttackRoll,
  spellRollParts,
  type SpellCastChoice,
} from "../../../shared/spellcasting";
import {
  parseSpellArea,
  spellAreaColor,
  spellDurationRounds,
  type CastAreaRequest,
} from "../../../shared/templates";
import { innateUsesRemaining } from "../../../shared/innate";
import {
  COMMANDER_TACTICS_BY_ID,
  commanderFeatIds,
  commanderPreparedLimit,
} from "../../../shared/commander";
import {
  newRunesmithEtchedId,
  runesmithDefaultTarget,
  runesmithEtchedLimit,
  runesmithRepertoireLimit,
} from "../../../shared/runesmith";
import {
  availableRuneItems,
  detachRuneToInventory,
  etchRuneFromInventory,
} from "../../../shared/runeLifecycle";
import {
  propertyRuneCount,
  propertyRuneSlots,
  runeCategory,
  runeUsageForTarget,
} from "../../../shared/runes";
import { psiAmpFor } from "../../../shared/psiAmps";
import { ritualPrimaryCheckInfo, ritualPrimarySkillNames } from "../../../shared/ritual";
import { classActionsFor } from "../../../shared/classActions";
import { rememberItems } from "../../../shared/remember";
import {
  FAVORITE_LIMIT,
  addFavorite,
  favoriteRollMeta,
  favoritesEqual,
  normalizeFavorites,
  removeFavorite,
} from "../../../shared/favorites";
import { actionCostGlyphs, formatActionCost } from "../../../shared/actionCost";
import {
  actionFavoriteId,
  buildActionFavorite,
  buildClassActionFavorite,
  buildInitiativeFavorite,
  buildLoreFavorite,
  buildPerceptionFavorite,
  buildSaveFavorite,
  buildSkillFavorite,
  buildSpellFavorite,
  buildWeaponFavorite,
  attackRollMeta,
  damageRollMeta,
  refreshFavorite,
  sheetActionChecks,
  spellFavoriteProfile,
  spellPartRollMeta,
} from "./sheetFavorites";
import { CREATE_THRALL_SPELL_ID, thrallProfileForCharacter } from "../../../shared/thralls";
import {
  beginSustainedSpell,
  endSustainedSpell,
  spellNeedsSustain,
  sustainedSpellFor,
} from "../../../shared/sustain";
import { api, ApiError, formatCp } from "../../api";
import { useConditionOptions } from "../../conditionOptions";
import { errorMessage, useSession, useToasts } from "../../stores";
import { CharacterExportButtons } from "../CharacterExportButtons";
import { MoveCampaignWizard } from "../MoveCampaignWizard";
import { DailyPreparationsModal } from "../DailyPreparationsModal";
import { DiceRollOverlay } from "../DiceRollOverlay";
import { getDisplayPreferences, shouldRevealRoll } from "../../displayPreferences";
import { LongRestModal } from "../LongRestModal";
import { AfflictionPicker } from "./AfflictionPicker";
import { CompanionWorkspace } from "./CompanionWorkspace";
import { RollTargetPicker } from "../table/RollTargetPicker";
import { rollMetaPayload, rollOutcomeText } from "../table/rollHelpers";
import { TurnEffectsEditor } from "../table/TurnEffectsEditor";

const CharacterBuilderPage = lazy(() =>
  import("../../pages/CharacterBuilderPage").then((module) => ({
    default: module.CharacterBuilderPage,
  }))
);
import { getSocket, joinCampaign } from "../../socket";
import { CompendiumPreviewModal, parseCompendiumPreviewHref } from "../CompendiumPreview";
import { KitContentsModal } from "./KitContentsModal";
import { MathModal } from "./MathModal";
import { SummonPlacement, type PendingSummon } from "./SummonPlacement";
import { summonLevelCap } from "../../../shared/summons";
import { RememberRail } from "./RememberRail";
import { LegalityLedger } from "./LegalityLedger";
import {
  ActionCost,
  Avatar,
  Badge,
  Button,
  Field,
  Input,
  Modal,
  RichText,
  Select,
  Spinner,
  Tag,
  Textarea,
  Toggle,
} from "../ui";

type SheetTab = "overview" | "gear" | "spells" | "feats" | "details" | "status";

function FavoriteStarButton({
  favorite,
  active,
  disabled,
  onToggle,
}: {
  favorite: CharacterFavorite;
  active: boolean;
  disabled?: boolean;
  onToggle: (favorite: CharacterFavorite) => void;
}) {
  return (
    <button
      type="button"
      className={`pb-favorite-star${active ? " is-on" : ""}`}
      aria-label={
        active ? `Remove ${favorite.name} from favorites` : `Add ${favorite.name} to favorites`
      }
      aria-pressed={active}
      title={active ? "Remove from favorites" : "Add to favorites"}
      disabled={disabled}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle(favorite);
      }}
    >
      <Star size={14} fill={active ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

// "overview" is the Play tab: strikes and actions grouped by action cost.
const TABS: { id: SheetTab; label: string }[] = [
  { id: "overview", label: "Play" },
  { id: "spells", label: "Spells" },
  { id: "gear", label: "Inventory" },
  { id: "feats", label: "Feats & Features" },
  { id: "status", label: "Status" },
  { id: "details", label: "Notes & Bio" },
];

/** Small dice mark shown on every control that posts a roll. */
const SAVE_SHORT: Record<SaveKey, string> = { fortitude: "Fort", reflex: "Ref", will: "Will" };

function RollMark({ size = 12 }: { size?: number }) {
  return <Dices size={size} aria-hidden="true" className="pb-roll-mark" />;
}

const RANK_LABELS = ["U", "T", "E", "M", "L"];
const RANK_NAMES = ["Untrained", "Trained", "Expert", "Master", "Legendary"];

function nameInitials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase());
  return letters.join("") || "?";
}

type CostGroupId = "one" | "two" | "three" | "reaction" | "free" | "other";

const COST_GROUPS: { id: CostGroupId; glyph: string; label: string }[] = [
  { id: "one", glyph: "◆", label: "1 action" },
  { id: "two", glyph: "◆◆", label: "2 actions" },
  { id: "three", glyph: "◆◆◆", label: "3 actions" },
  { id: "reaction", glyph: "↩", label: "Reactions" },
  { id: "free", glyph: "◇", label: "Free actions" },
  { id: "other", glyph: "", label: "Activities and other" },
];

/** Place an action cost (see formatActionCost) in a Play-tab group. */
function costGroupOf(cost: string): CostGroupId {
  const first = actionCostGlyphs(cost)[0];
  if (!first) return "other";
  if (first.kind === "reaction") return "reaction";
  if (first.kind === "free") return "free";
  if (first.kind === "actions") {
    return first.count === 1 ? "one" : first.count === 2 ? "two" : "three";
  }
  return "other";
}

const COIN_LABELS = { gp: "Gold", sp: "Silver", cp: "Copper" } as const;

const COMPANION_KIND_LABELS: Record<string, string> = {
  animal: "Animal companion",
  familiar: "Familiar",
  eidolon: "Eidolon",
  summon: "Summon",
};

function castOptionValue(option: { rank: number; resource: string; castRank?: number }): string {
  const suffix =
    option.castRank !== undefined && option.castRank !== option.rank ? `:${option.castRank}` : "";
  return `${option.rank}:${option.resource}${suffix}`;
}

function castChoiceFromValue(value: string): SpellCastChoice | null {
  const [rankText, resource, castRankText] = value.split(":");
  if (!resource) return null;
  const castRank = Number(castRankText);
  return {
    rank: Number(rankText),
    resource: resource as SpellCastChoice["resource"],
    ...(castRankText && Number.isFinite(castRank) ? { castRank } : {}),
  };
}

/** Coins are whole, non-negative values; keep absurd pastes from overflowing. */
function parsePurseCoin(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(1_000_000_000, Math.floor(parsed)));
}
const ABILITY_LABELS: Record<AbilityKey, string> = {
  str: "STR",
  dex: "DEX",
  con: "CON",
  int: "INT",
  wis: "WIS",
  cha: "CHA",
};
const SAVE_LABELS: Record<SaveKey, string> = {
  fortitude: "Fortitude",
  reflex: "Reflex",
  will: "Will",
};

type ItemCategoryId =
  | "all"
  | "weapon"
  | "armor"
  | "shield"
  | "consumable"
  | "ammo"
  | "equipment"
  | "rune"
  | "treasure"
  | "container"
  | "custom"
  | "other";

interface ItemSubcategory {
  id: string;
  label: string;
  values?: string[];
}

const ITEM_CATEGORY_LABELS: Record<ItemCategoryId, string> = {
  all: "All",
  weapon: "Weapons",
  armor: "Armor",
  shield: "Shields",
  consumable: "Consumables",
  ammo: "Ammunition",
  equipment: "Gear",
  rune: "Runes",
  treasure: "Treasure",
  container: "Containers",
  custom: "Custom",
  other: "Other",
};

const ITEM_CATEGORIES: {
  id: ItemCategoryId;
  type?: string;
  runeOnly?: boolean;
  subcategories?: ItemSubcategory[];
}[] = [
  { id: "all" },
  {
    id: "weapon",
    type: "weapon",
    subcategories: [
      { id: "all", label: "All weapons" },
      { id: "simple", label: "Simple", values: ["simple"] },
      { id: "martial", label: "Martial", values: ["martial"] },
      { id: "advanced", label: "Advanced", values: ["advanced"] },
      { id: "unarmed", label: "Unarmed", values: ["unarmed"] },
    ],
  },
  {
    id: "armor",
    type: "armor",
    subcategories: [
      { id: "all", label: "All armor" },
      { id: "unarmored", label: "Unarmored", values: ["unarmored"] },
      { id: "light", label: "Light", values: ["light"] },
      { id: "medium", label: "Medium", values: ["medium"] },
      { id: "heavy", label: "Heavy", values: ["heavy"] },
      { id: "barding", label: "Barding", values: ["light-barding", "heavy-barding"] },
    ],
  },
  { id: "shield", type: "shield" },
  {
    id: "consumable",
    type: "consumable",
    subcategories: [
      { id: "all", label: "All consumables" },
      { id: "potion", label: "Potions", values: ["potion"] },
      { id: "elixir", label: "Elixirs", values: ["elixir"] },
      { id: "oil", label: "Oils", values: ["oil"] },
      { id: "talisman", label: "Talismans", values: ["talisman"] },
      { id: "wand", label: "Wands", values: ["wand"] },
      { id: "scroll", label: "Scrolls", values: ["scroll"] },
      { id: "snare", label: "Snares", values: ["snare"] },
      { id: "poison", label: "Poisons", values: ["poison"] },
      { id: "mutagen", label: "Mutagens", values: ["mutagen"] },
      {
        id: "other",
        label: "Other",
        values: ["other", "catalyst", "fulu", "gadget", "drug", "toolkit"],
      },
    ],
  },
  { id: "ammo", type: "ammo" },
  { id: "equipment", type: "equipment" },
  { id: "rune", type: "equipment", runeOnly: true },
  { id: "treasure", type: "treasure" },
  { id: "container", type: "backpack,kit" },
];

const ITEM_CATEGORY_ORDER: ItemCategoryId[] = [
  "weapon",
  "armor",
  "shield",
  "consumable",
  "ammo",
  "equipment",
  "rune",
  "treasure",
  "container",
  "custom",
  "other",
];

const ITEM_LEVEL_FILTERS: {
  id: string;
  label: string;
  min?: number;
  max?: number;
}[] = [
  { id: "all", label: "Any level" },
  { id: "0", label: "Level 0", min: 0, max: 0 },
  { id: "1-3", label: "Levels 1–3", min: 1, max: 3 },
  { id: "4-6", label: "Levels 4–6", min: 4, max: 6 },
  { id: "7-10", label: "Levels 7–10", min: 7, max: 10 },
  { id: "11-15", label: "Levels 11–15", min: 11, max: 15 },
  { id: "16+", label: "Levels 16+", min: 16 },
];

function itemCategoryForType(type: string): ItemCategoryId {
  if (
    type === "weapon" ||
    type === "armor" ||
    type === "shield" ||
    type === "consumable" ||
    type === "ammo" ||
    type === "equipment" ||
    type === "treasure"
  ) {
    return type;
  }
  if (type === "backpack" || type === "kit") return "container";
  if (type === "custom") return "custom";
  return "other";
}

function itemCategoryFor(item: Equipment): ItemCategoryId {
  if (item.type === "equipment" && item.usage.startsWith("etched-onto")) return "rune";
  return itemCategoryForType(item.type);
}

function equipmentTypeLabel(item: Equipment): string {
  switch (item.type) {
    case "weapon":
      return `${titleCase(item.weapon?.category ?? "weapon")} weapon`;
    case "armor":
      return `${titleCase(item.armor?.category ?? "armor")} armor`;
    case "shield":
      return "Shield";
    case "consumable":
      return titleCase(item.consumable?.category ?? "consumable");
    case "ammo":
      return "Ammunition";
    case "treasure":
      return "Treasure";
    case "backpack":
      return "Container";
    case "kit":
      return "Kit";
    case "equipment":
      if (item.usage.startsWith("etched-onto")) return "Rune";
      return item.traits.includes("magical") ? "Magic item" : "Gear";
    case "custom":
      return "Custom item";
    default:
      return titleCase(item.type || "Item");
  }
}

interface LastRoll {
  label: string;
  total: number;
  breakdown: string;
}

interface RecoveryResult {
  targetId: string;
  targetName: string;
  activity: RecoveryActivity;
  dc: number;
  degree: DegreeOfSuccess;
  roll: RollResult;
  healingRoll: RollResult | null;
  damageRoll: RollResult | null;
  healed: number;
  damage: number;
  notes: string[];
}

interface RefocusOutcome {
  focusBefore: number;
  focusAfter: number;
  focusMax: number;
  restored: number;
  fullRefill: string | null;
  bonusSource: RefocusResult["bonusSource"];
  curseboundBefore: number;
  curseboundAfter: number;
  curseboundReduced: boolean;
  notes: string[];
}

export function CharacterSheetView({
  characterId,
  mode = "page",
  defaultHiddenRolls,
  onClose,
  onRoll,
  onCastArea,
  sceneTokens,
  rollTargetId: controlledRollTargetId,
  onRollTargetChange,
  combatActive: controlledCombatActive,
}: {
  characterId: string;
  mode?: "page" | "overlay";
  /** Default the sheet's Secret toggle on for GM viewers. */
  defaultHiddenRolls?: boolean;
  onClose?: () => void;
  onRoll?: (
    formula: string,
    label: string,
    dc: number | null,
    gmOnly: boolean,
    requestId?: string | null,
    upgradeSuccess?: boolean,
    meta?: DiceRollMeta
  ) => void;
  onCastArea?: (request: CastAreaRequest) => void;
  /** Active-scene tokens for the optional roll target picker when hosted in the table overlay. */
  sceneTokens?: Token[];
  /** Optional controlled roll target so the table can remember it between sheet openings. */
  rollTargetId?: string | null;
  onRollTargetChange?: (tokenId: string | null) => void;
  /** Encounter state when hosted by the table; otherwise fetched from the campaign. */
  combatActive?: boolean;
}) {
  const toast = useToasts((state) => state.push);
  const currentUser = useSession((state) => state.user);
  const navigate = useNavigate();
  const [character, setCharacter] = useState<CharacterRecord | null>(null);
  const sourcePackQuery = character?.campaignSourcePacks?.join(",") ?? "";
  const [draft, setDraft] = useState<CharacterDraft | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hasOnRoll = Boolean(onRoll);
  const [context, setContext] = useState<CharacterContext | null>(null);
  const [derived, setDerived] = useState<DerivedCharacter | null>(null);
  const classData = context?.classData ?? null;
  const isCommander = classData?.name.toLowerCase() === "commander";
  const isRunesmith = classData?.name.toLowerCase() === "runesmith";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<SheetTab>("overview");
  const [showFullPlan, setShowFullPlan] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [restOpen, setRestOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [prepOpen, setPrepOpen] = useState(false);
  const [mathOpen, setMathOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [castChoices, setCastChoices] = useState<Record<string, string>>({});
  const [lastRoll, setLastRoll] = useState<LastRoll | null>(null);
  const [rollReveal, setRollReveal] = useState<{
    id: number;
    result: RollResult;
  } | null>(null);
  const rollRevealId = useRef(0);
  const [internalRollTargetId, setInternalRollTargetId] = useState<string | null>(null);
  const rollTargetId =
    controlledRollTargetId !== undefined ? controlledRollTargetId : internalRollTargetId;
  const setRollTargetId = onRollTargetChange ?? setInternalRollTargetId;
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [targetPickerTokens, setTargetPickerTokens] = useState<Token[]>([]);
  const [targetPickerLoading, setTargetPickerLoading] = useState(false);
  const [hpInput, setHpInput] = useState("");
  const hpInputRef = useRef<HTMLInputElement>(null);
  const [tempHpInput, setTempHpInput] = useState("0");
  const [recoveryActivity, setRecoveryActivity] = useState<RecoveryActivity>("treat-wounds");
  const [recoveryDc, setRecoveryDc] = useState("");
  const [recoveryTargetId, setRecoveryTargetId] = useState("");
  const [recoveryTargets, setRecoveryTargets] = useState<CharacterRecord[]>([]);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<RecoveryResult | null>(null);
  const [internalCombatActive, setInternalCombatActive] = useState(false);
  const [refocusBusy, setRefocusBusy] = useState(false);
  const [refocusResult, setRefocusResult] = useState<RefocusOutcome | null>(null);
  const [destroyThrall, setDestroyThrall] = useState(false);
  const combatActive = controlledCombatActive ?? internalCombatActive;
  const [trayOpen, setTrayOpen] = useState(false);
  const [trayFormula, setTrayFormula] = useState("1d20");
  const [conditionName, setConditionName] = useState("");
  const [conditionValue, setConditionValue] = useState("");
  const [conditionDuration, setConditionDuration] = useState("");
  const [afflictionOpen, setAfflictionOpen] = useState(false);
  const [afflictionPresetId, setAfflictionPresetId] = useState(AFFLICTION_PRESETS[0]?.id ?? "");
  const [afflictionType, setAfflictionType] = useState<AfflictionType>("poison");
  const [afflictionName, setAfflictionName] = useState("");
  const [afflictionDc, setAfflictionDc] = useState("16");
  const [afflictionStageMax, setAfflictionStageMax] = useState(3);
  const [afflictionSave, setAfflictionSave] = useState<SaveKey>("fortitude");
  const [afflictionOnset, setAfflictionOnset] = useState("");
  const [afflictionInterval, setAfflictionInterval] = useState("");
  const [afflictionDuration, setAfflictionDuration] = useState("");
  const [afflictionVirulent, setAfflictionVirulent] = useState(false);
  const [afflictionNotes, setAfflictionNotes] = useState("");
  const [afflictionSourceId, setAfflictionSourceId] = useState<string | null>(null);
  const [afflictionPickerOpen, setAfflictionPickerOpen] = useState(false);
  const [afflictionPickerQuery, setAfflictionPickerQuery] = useState("");
  const [runeTargetId, setRuneTargetId] = useState<string | null>(null);
  const [runesmithEtchTarget, setRunesmithEtchTarget] = useState<{
    replaceId: string | null;
  } | null>(null);
  const conditions = useConditionOptions();
  const [actions, setActions] = useState<ActionRef[]>([]);
  const [actionQuery, setActionQuery] = useState("");
  const [actionCategory, setActionCategory] = useState("all");
  const [actionLimit, setActionLimit] = useState(120);
  const [showAllActions, setShowAllActions] = useState(false);
  const [actionsLoading, setActionsLoading] = useState(false);
  const [detailsForm, setDetailsForm] = useState({
    name: "",
    age: "",
    gender: "",
    pronouns: "",
    height: "",
    weight: "",
    appearance: "",
    personality: "",
    beliefs: "",
    notes: "",
  });
  const [detailsSaving, setDetailsSaving] = useState(false);
  const [detailsDirty, setDetailsDirty] = useState(false);
  const [conflict, setConflict] = useState<CharacterRecord | null>(null);
  const [saveError, setSaveError] = useState("");
  const hasUnsavedChanges = detailsDirty || Boolean(saveError) || Boolean(conflict);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedChanges]);

  // The sheet route is a normal page, so app links unmount it without asking.
  // Intercept internal link navigation while details are dirty so the same
  // confirmation used when closing the overlay also covers "Back to campaign".
  useEffect(() => {
    if (mode !== "page" || !hasUnsavedChanges) return;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as HTMLElement | null)?.closest("a");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
      // Compendium links open an in-sheet preview instead of navigating.
      if (parseCompendiumPreviewHref(href)) return;
      let target: URL;
      try {
        target = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (target.origin !== window.location.origin) return;
      if (!window.confirm("Discard unsaved character changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [hasUnsavedChanges, mode]);
  const [sheetDc, setSheetDc] = useState("");
  const [sheetSecret, setSheetSecret] = useState(defaultHiddenRolls === true);
  const secretInitialized = useRef(defaultHiddenRolls !== undefined);
  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<Equipment[]>([]);
  const [itemQuantities, setItemQuantities] = useState<Record<string, string>>({});
  const [itemBusy, setItemBusy] = useState<string | null>(null);
  const [itemError, setItemError] = useState("");
  const [itemLoading, setItemLoading] = useState(false);
  const [itemCategory, setItemCategory] = useState<ItemCategoryId>("all");
  const [itemSubcategory, setItemSubcategory] = useState("all");
  const [itemLevelFilter, setItemLevelFilter] = useState("all");
  const [itemMagicOnly, setItemMagicOnly] = useState(false);
  const [itemLimit, setItemLimit] = useState(30);
  const [itemTotal, setItemTotal] = useState(0);
  const [customItemOpen, setCustomItemOpen] = useState(false);
  const [customItemView, setCustomItemView] = useState<CharacterCustomItem | null>(null);
  const [customItemName, setCustomItemName] = useState("");
  const [customItemDescription, setCustomItemDescription] = useState("");
  const [customItemQuantity, setCustomItemQuantity] = useState("1");
  const [customItemSaving, setCustomItemSaving] = useState(false);
  const [kitViewItemId, setKitViewItemId] = useState<string | null>(null);
  const [kitUnpacking, setKitUnpacking] = useState<string | null>(null);
  const [purseEditing, setPurseEditing] = useState(false);
  const [purseDraft, setPurseDraft] = useState({ gp: "0", sp: "0", cp: "0" });
  const [purseSaving, setPurseSaving] = useState(false);
  const [ammoChoices, setAmmoChoices] = useState<Record<string, string>>({});
  const [strikeChoices, setStrikeChoices] = useState<Record<string, string>>({});
  const [giveEntry, setGiveEntry] = useState<CharacterEquipment | null>(null);
  const [giveTargets, setGiveTargets] = useState<
    { id: string; name: string; ownerName?: string }[]
  >([]);
  const [giveTargetId, setGiveTargetId] = useState("");
  const [giveQuantity, setGiveQuantity] = useState("1");
  const [giveSaving, setGiveSaving] = useState(false);
  const [giveError, setGiveError] = useState("");
  const [itemCast, setItemCast] = useState<{
    item: Equipment;
    rank: number;
    kind: "scroll" | "wand";
  } | null>(null);
  const [itemCastResult, setItemCastResult] = useState<{
    itemName: string;
    spell: Spell;
    rank: number;
  } | null>(null);
  const [staffCast, setStaffCast] = useState<{
    item: Equipment;
    spells: { spell: Spell; rank: number }[];
  } | null>(null);
  const [staffCharge, setStaffCharge] = useState<Equipment | null>(null);
  const [staffEffect, setStaffEffect] = useState<Equipment | null>(null);
  const staffEffectDetails = staffEffect ? staffEffectInfo(staffEffect) : null;
  const [ritualView, setRitualView] = useState<Spell | null>(null);
  const [pendingArea, setPendingArea] = useState<CastAreaRequest | null>(null);
  const [pendingSummon, setPendingSummon] = useState<PendingSummon | null>(null);
  const [pendingThrall, setPendingThrall] = useState<{
    max: number;
    count: number;
    size: "small" | "medium";
  } | null>(null);
  const [thrallBusy, setThrallBusy] = useState(false);
  const [learnOpen, setLearnOpen] = useState(false);
  const characterRef = useRef<CharacterRecord | null>(null);
  const loadedCharacterIdRef = useRef<string | null>(null);
  const characterIdRef = useRef(characterId);
  characterIdRef.current = characterId;
  const loadRequestRef = useRef(0);
  const draftRef = useRef<CharacterDraft | null>(null);
  const savingRef = useRef(false);
  const castingRef = useRef(false);
  const pendingDraftRef = useRef<CharacterDraft | null>(null);
  const saveWaitersRef = useRef<Array<(ok: boolean) => void>>([]);
  const conflictDraftRef = useRef<CharacterDraft | null>(null);
  const conflictWasDetailsRef = useRef(false);
  const detailsSaveInFlightRef = useRef(false);
  const forceSaveRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const canEdit = Boolean(character?.permissions?.canEdit);
  const pickerTokens = sceneTokens ?? targetPickerTokens;
  const selectedRollTarget = rollTargetId
    ? (pickerTokens.find((token) => token.id === rollTargetId) ?? null)
    : null;
  const activeRollTargetId = selectedRollTarget?.id ?? null;

  useEffect(() => {
    if (!sceneTokens || !rollTargetId) return;
    if (!sceneTokens.some((token) => token.id === rollTargetId)) setRollTargetId(null);
  }, [sceneTokens, rollTargetId, setRollTargetId]);

  const requestClose = useCallback(() => {
    if (!onClose) return;
    if (hasUnsavedChanges && !window.confirm("Discard unsaved character changes?")) return;
    onClose();
  }, [hasUnsavedChanges, onClose]);

  useEffect(() => {
    if (mode !== "overlay" || !onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (builderOpen || event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true'], .modal-backdrop") ||
        document.querySelector(".modal-backdrop")
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [builderOpen, mode, onClose, requestClose]);

  // Capture the trigger once when the overlay opens. Changing characters while
  // the sheet stays open must not replace the element focus returns to later.
  useEffect(() => {
    if (mode !== "overlay") return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target && document.contains(target)) target.focus();
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== "overlay") return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const container = builderOpen
      ? (sheet.querySelector<HTMLElement>(".pb-builder-overlay") ?? sheet)
      : sheet;
    const frame = window.requestAnimationFrame(() => {
      if (!container.contains(document.activeElement)) container.focus();
    });
    const selector = [
      "a[href]",
      "button:not([disabled])",
      "textarea:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const focusable = () =>
      Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
        (element) => element.getClientRects().length > 0
      );
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented) return;
      if (document.querySelector(".modal-backdrop")) return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
    // The loading branch does not render the sheet container. Re-run once the
    // character and its final container mount, otherwise the trap never arms.
    // The embedded builder overlay needs its own trap while it is open.
  }, [mode, character?.id, builderOpen]);

  const applyRecord = useCallback(async (record: CharacterRecord, requestGeneration?: number) => {
    const normalized = normalizeCharacterDraft(record.data, record.name);
    const contextResult = await api<{ context: CharacterContext }>(
      `/api/characters/${record.id}/context`,
      { method: "POST", body: { draft: normalized } }
    );
    // A route change while the context request was in flight must not apply
    // the previous character's data over the one now on screen.
    if (characterIdRef.current !== record.id) return;
    if (requestGeneration !== undefined && requestGeneration !== loadRequestRef.current) return;
    characterRef.current = record;
    draftRef.current = normalized;
    if (loadedCharacterIdRef.current !== record.id) {
      loadedCharacterIdRef.current = record.id;
      setDetailsDirty(false);
    }
    setCharacter(record);
    setDraft(normalized);
    setContext(contextResult.context);
    setDerived(computeCharacter(normalized, contextResult.context));
    document.title = `${normalized.name} · Runehall`;
  }, []);

  const load = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const requestGeneration = ++loadRequestRef.current;
      const requestedId = characterId;
      if (!options.silent) setLoading(true);
      setError("");
      try {
        const result = await api<{ character: CharacterRecord }>(`/api/characters/${characterId}`);
        if (
          requestGeneration !== loadRequestRef.current ||
          characterIdRef.current !== requestedId
        ) {
          return;
        }
        await applyRecord(result.character, requestGeneration);
      } catch (err) {
        if (requestGeneration === loadRequestRef.current) setError(errorMessage(err));
      } finally {
        if (requestGeneration === loadRequestRef.current) setLoading(false);
      }
    },
    [applyRecord, characterId]
  );

  useEffect(() => {
    void load();
    return () => {
      // Invalidate responses that arrive after this route unmounts or changes.
      loadRequestRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    setAmmoChoices({});
    setStrikeChoices({});
    setGiveEntry(null);
    setGiveError("");
    setPurseEditing(false);
    setPurseSaving(false);
    secretInitialized.current = defaultHiddenRolls !== undefined;
    setSheetSecret(defaultHiddenRolls === true);
    // Route reuse keeps this component mounted. Drop every piece of state that
    // belongs to the previous character before the next load resolves.
    conflictDraftRef.current = null;
    conflictWasDetailsRef.current = false;
    pendingDraftRef.current = null;
    forceSaveRef.current = false;
    setConflict(null);
    setSaveError("");
    setDetailsDirty(false);
  }, [characterId, defaultHiddenRolls]);

  useEffect(() => {
    setRecoveryTargets([]);
    setRecoveryTargetId("");
    setRecoveryResult(null);
    setRecoveryDc("");
    setRecoveryActivity("treat-wounds");
    setRefocusResult(null);
    setRefocusBusy(false);
    setDestroyThrall(false);
  }, [characterId, character?.campaignId]);

  useEffect(() => {
    if (!draft) return;
    setTempHpInput(String(draft.play.tempHp ?? 0));
  }, [draft]);

  useEffect(() => {
    if (tab !== "status" || !character?.campaignId) return;
    const campaignId = character.campaignId;
    const selfId = character.id;
    let cancelled = false;
    api<{ characters: CharacterRecord[]; combatActive?: boolean }>(`/api/campaigns/${campaignId}`)
      .then((result) => {
        if (cancelled) return;
        const others = result.characters.filter((entry) => entry.id !== selfId);
        setRecoveryTargets(others);
        setRecoveryTargetId((current) => current || selfId);
        if (typeof result.combatActive === "boolean") {
          setInternalCombatActive(result.combatActive);
        }
      })
      .catch(() => {
        // Keep self-treatment available even if the campaign roster cannot load.
      });
    return () => {
      cancelled = true;
    };
  }, [tab, character?.campaignId, character?.id]);

  useEffect(() => {
    if (secretInitialized.current || !character) return;
    secretInitialized.current = true;
    setSheetSecret(Boolean(character.campaignId && character.permissions?.canAdvance));
  }, [character]);

  useEffect(() => {
    const previousTitle = document.title;
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    if (derived && document.activeElement !== hpInputRef.current) {
      setHpInput(String(derived.currentHp));
    }
  }, [derived?.currentHp, derived]);

  useEffect(() => {
    if (!character || !draft || detailsDirty) return;
    setDetailsForm({
      name: draft.name,
      age: draft.details.age,
      gender: draft.details.gender,
      pronouns: draft.details.pronouns,
      height: draft.details.height,
      weight: draft.details.weight,
      appearance: draft.details.appearance,
      personality: draft.details.personality,
      beliefs: draft.details.beliefs,
      notes: draft.details.notes,
    });
  }, [character?.revision, detailsDirty, draft]);

  useEffect(() => {
    if (!toolsOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setToolsOpen(false);
        return;
      }
      if (!toolsMenuRef.current?.contains(event.target as Node)) setToolsOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [toolsOpen]);

  useEffect(() => {
    // The Play tab groups starred actions by cost and hosts the action browser.
    if (tab !== "overview" || actions.length) return;
    let cancelled = false;
    setActionsLoading(true);
    api<{ items: ActionRef[] }>("/api/compendium/actions")
      .then((result) => {
        if (!cancelled) setActions(result.items);
      })
      .catch(() => {
        if (!cancelled) setActions([]);
      })
      .finally(() => {
        if (!cancelled) setActionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [actions.length, tab]);

  useEffect(() => {
    const campaignId = character?.campaignId;
    if (!campaignId) return;
    const socket = getSocket();
    const leave = mode === "page" && !hasOnRoll ? joinCampaign(campaignId) : () => undefined;
    const onCharacterUpdated = (payload: { characterId: string }) => {
      if (
        payload.characterId === characterId &&
        !savingRef.current &&
        !pendingDraftRef.current &&
        !conflict &&
        !prepOpen
      ) {
        void load({ silent: true });
      }
    };
    const onCharacterRemoved = (payload: { characterId: string }) => {
      if (payload.characterId !== characterId) return;
      if (mode === "overlay") onCloseRef.current?.();
      else void load({ silent: true });
    };
    const onErrorToast = (payload: { message?: string }) => {
      if (mode === "page" && payload?.message) toast(payload.message, "error");
    };
    const onInitiativeUpdated = (payload: { entries?: unknown[] }) => {
      setInternalCombatActive(Array.isArray(payload?.entries) && payload.entries.length > 0);
    };
    socket.on("error:toast", onErrorToast);
    socket.on("character:updated", onCharacterUpdated);
    socket.on("character:removed", onCharacterRemoved);
    socket.on("initiative:updated", onInitiativeUpdated);
    return () => {
      socket.off("error:toast", onErrorToast);
      socket.off("character:updated", onCharacterUpdated);
      socket.off("character:removed", onCharacterRemoved);
      socket.off("initiative:updated", onInitiativeUpdated);
      leave();
    };
  }, [character?.campaignId, characterId, conflict, hasOnRoll, load, mode, prepOpen]);

  useEffect(() => {
    if (tab !== "gear") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setItemLoading(true);
      setItemError("");
      try {
        const params = new URLSearchParams();
        params.set("q", itemQuery);
        params.set("limit", String(itemLimit));
        if ((draft?.contentMode ?? "core") !== "expanded") params.set("core", "1");
        params.set("legacy", draft?.includeLegacy ? "1" : "0");
        if (sourcePackQuery) params.set("sourcePacks", sourcePackQuery);
        const category = ITEM_CATEGORIES.find((entry) => entry.id === itemCategory);
        if (category?.type) params.set("type", category.type);
        if (category?.runeOnly) params.set("runeOnly", "1");
        const subcategory = category?.subcategories?.find((entry) => entry.id === itemSubcategory);
        if (subcategory?.values?.length) {
          params.set("subcategory", subcategory.values.join(","));
        }
        const level = ITEM_LEVEL_FILTERS.find((entry) => entry.id === itemLevelFilter);
        if (level?.min !== undefined) params.set("levelMin", String(level.min));
        if (level?.max !== undefined) params.set("levelMax", String(level.max));
        if (itemMagicOnly) params.set("trait", "magical");
        const result = await api<{ items: Equipment[]; total?: number }>(
          `/api/compendium/equipment?${params.toString()}`
        );
        if (!cancelled) {
          setItemResults(result.items);
          setItemTotal(result.total ?? result.items.length);
        }
      } catch (err) {
        if (!cancelled) setItemError(errorMessage(err));
      } finally {
        if (!cancelled) setItemLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    draft?.contentMode,
    draft?.includeLegacy,
    sourcePackQuery,
    itemCategory,
    itemLevelFilter,
    itemLimit,
    itemMagicOnly,
    itemQuery,
    itemSubcategory,
    tab,
  ]);

  const inventoryGroups = useMemo(() => {
    if (!draft || !context) return [];
    const groups = new Map<ItemCategoryId, typeof draft.equipment>();
    for (const entry of draft.equipment) {
      const item = context.equipment[entry.itemId] ?? null;
      const category = item ? itemCategoryFor(item) : "other";
      const entries = groups.get(category) ?? [];
      entries.push(entry);
      groups.set(category, entries);
    }
    return [...groups.entries()]
      .sort(
        (left, right) =>
          ITEM_CATEGORY_ORDER.indexOf(left[0]) - ITEM_CATEGORY_ORDER.indexOf(right[0])
      )
      .map(([id, entries]) => ({
        id,
        label: ITEM_CATEGORY_LABELS[id],
        entries: [...entries].sort((left, right) =>
          (context.equipment[left.itemId]?.name ?? left.itemId).localeCompare(
            context.equipment[right.itemId]?.name ?? right.itemId
          )
        ),
      }));
  }, [context, draft]);

  const customItemsById = useMemo(
    () => new Map((draft?.customItems ?? []).map((item) => [item.id, item])),
    [draft?.customItems]
  );

  const ammoEntries = useMemo(
    () =>
      (draft?.equipment ?? []).flatMap((entry) => {
        const item = context?.equipment[entry.itemId];
        return item?.type === "ammo" ? [{ entry, item, kind: ammoKindForAmmo(item) }] : [];
      }),
    [draft?.equipment, context?.equipment]
  );

  const spellsByName = useMemo(
    () =>
      new Map(
        Object.values(context?.spells ?? {}).map((spell) => [spell.name.toLowerCase(), spell])
      ),
    [context?.spells]
  );
  const spellRankByName = useMemo(
    () =>
      new Map([...spellsByName.values()].map((spell) => [spell.name.toLowerCase(), spell.rank])),
    [spellsByName]
  );

  const parsedDc = Number(sheetDc);
  const targetDc = sheetDc.trim() !== "" && Number.isFinite(parsedDc) ? Math.round(parsedDc) : null;
  const revealRoll = useCallback((result: RollResult) => {
    // Sheet rolls are always the viewer's own, so only "off" suppresses them.
    if (!shouldRevealRoll(getDisplayPreferences().dice, true)) return;
    rollRevealId.current += 1;
    setRollReveal({ id: rollRevealId.current, result });
  }, []);
  const openRollTargetPicker = async () => {
    if (!canEdit) return;
    if (sceneTokens) {
      setTargetPickerOpen(true);
      return;
    }
    if (!character?.campaignId) {
      toast("Roll targets are available when this character belongs to a campaign.", "info");
      return;
    }
    if (targetPickerLoading) return;
    setTargetPickerLoading(true);
    try {
      const table = await api<{ tokens: Token[]; activeSceneId: string | null }>(
        `/api/campaigns/${character.campaignId}/table`
      );
      const tokens = table.tokens.filter((token) => token.sceneId === table.activeSceneId);
      setTargetPickerTokens(tokens);
      if (rollTargetId && !tokens.some((token) => token.id === rollTargetId)) {
        setRollTargetId(null);
      }
      setTargetPickerOpen(true);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setTargetPickerLoading(false);
    }
  };

  const postRoll = useCallback(
    (
      formula: string,
      label: string,
      dc: number | null = targetDc,
      gmOnly = sheetSecret,
      upgradeSuccess = false,
      meta?: DiceRollMeta
    ) => {
      if (!canEdit) {
        toast("Only this character's owner or the GM can roll from this sheet.", "error");
        return;
      }
      const targetEligible =
        meta?.rollKind === "attack" || meta?.rollKind === "damage" || meta?.rollKind === "heal";
      const targetedMeta: DiceRollMeta | undefined =
        meta && targetEligible && activeRollTargetId
          ? { ...meta, targetTokenIds: [activeRollTargetId] }
          : meta;
      // Every sheet roll names its character so the card can offer a Hero
      // Point reroll and the GM can see whose roll it was.
      const rollMeta: DiceRollMeta | undefined = character?.id
        ? { ...(targetedMeta ?? {}), characterId: character.id }
        : targetedMeta;
      if (onRoll) {
        onRoll(formula, label, dc, gmOnly, null, upgradeSuccess, rollMeta);
        if (mode === "overlay") requestClose();
        return;
      }
      if (!character?.campaignId) {
        try {
          const result = rollFormula(formula, { dc, label });
          if (upgradeSuccess && result.degree === "success") {
            result.degree = upgradeDegreeOfSuccess(result.degree);
            result.degreeUpgraded = true;
          }
          const total = result.total ?? 0;
          setLastRoll({ label, total, breakdown: result.breakdown ?? formula });
          revealRoll(result);
          toast(
            `${label}: ${total}${result.degree ? ` · ${result.degree.replace("-", " ")}` : ""}`,
            "success"
          );
        } catch {
          toast("That roll could not be made. Check the formula.", "error");
        }
        return;
      }
      getSocket().emit(
        "dice:roll",
        {
          campaignId: character.campaignId,
          formula,
          label,
          dc,
          visibility: gmOnly ? "gm" : "all",
          requestId: null,
          upgradeSuccess,
          ...rollMetaPayload(rollMeta),
          characterId: character.id,
        },
        (message) => {
          if (!message) {
            toast("That roll could not be made. Check the formula.", "error");
            return;
          }
          if (message.data && "total" in message.data) {
            toast(rollOutcomeText(label, message.data), "success");
            if (message.data.concealed) return;
            setLastRoll({
              label,
              total: message.data.total,
              breakdown: message.data.breakdown ?? formula,
            });
            revealRoll(message.data);
          }
        }
      );
    },
    [
      canEdit,
      character?.campaignId,
      character?.id,
      mode,
      onRoll,
      requestClose,
      revealRoll,
      activeRollTargetId,
      sheetSecret,
      targetDc,
      toast,
    ]
  );

  const persist = async (
    next: CharacterDraft | ((current: CharacterDraft) => CharacterDraft),
    options: { silent?: boolean } = {}
  ): Promise<boolean> => {
    if (!canEdit) {
      toast("This sheet is read-only.", "error");
      return false;
    }
    const base = draftRef.current;
    if (!base || !context) return false;
    const savingCharacterId = characterRef.current?.id ?? null;
    const target = typeof next === "function" ? next(base) : next;
    const normalized = normalizeCharacterDraft(target, target.name);
    draftRef.current = normalized;
    setDraft(normalized);
    setDerived(computeCharacter(normalized, context));
    pendingDraftRef.current = normalized;
    if (savingRef.current) {
      return new Promise<boolean>((resolve) => saveWaitersRef.current.push(resolve));
    }
    savingRef.current = true;
    setSaving(true);
    let succeeded = true;
    try {
      while (pendingDraftRef.current) {
        const draftToSave = pendingDraftRef.current;
        pendingDraftRef.current = null;
        const current: CharacterRecord | null = characterRef.current;
        if (!current || current.id !== characterIdRef.current) break;
        const force = forceSaveRef.current;
        forceSaveRef.current = false;
        const result: { character: CharacterRecord } = await api<{ character: CharacterRecord }>(
          `/api/characters/${current.id}`,
          {
            method: "PUT",
            body: force
              ? { data: draftToSave, force: true }
              : { data: draftToSave, expectedRevision: current.revision },
          }
        );
        // The user may have switched characters while this PUT was in flight.
        if (current.id !== characterIdRef.current) {
          succeeded = false;
          break;
        }
        characterRef.current = result.character;
        setCharacter(result.character);
        if (!pendingDraftRef.current) {
          const saved = normalizeCharacterDraft(result.character.data, result.character.name);
          draftRef.current = saved;
          setDraft(saved);
          setDerived(computeCharacter(saved, context));
        }
      }
      if (savingCharacterId === characterIdRef.current) {
        setSaveError("");
        if (!options.silent) toast("Saved.", "success");
      }
    } catch (err) {
      succeeded = false;
      const payload =
        err instanceof ApiError && err.status === 409
          ? (err.payload as { character?: CharacterRecord } | null)
          : null;
      if (payload?.character && savingCharacterId === characterIdRef.current) {
        conflictDraftRef.current = draftRef.current;
        conflictWasDetailsRef.current = detailsSaveInFlightRef.current;
        pendingDraftRef.current = null;
        setSaveError("");
        setConflict(payload.character);
        toast("This sheet changed elsewhere. Choose which version to keep.", "info");
      } else if (savingCharacterId === characterIdRef.current) {
        pendingDraftRef.current = draftRef.current;
        setSaveError(errorMessage(err));
        toast(errorMessage(err), "error");
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
      const waiters = saveWaitersRef.current.splice(0);
      for (const resolve of waiters) resolve(succeeded);
    }
    return succeeded;
  };

  const applyServerVersion = async () => {
    if (!conflict) return;
    const server = conflict;
    conflictDraftRef.current = null;
    conflictWasDetailsRef.current = false;
    pendingDraftRef.current = null;
    forceSaveRef.current = false;
    setConflict(null);
    setSaveError("");
    setDetailsDirty(false);
    try {
      await applyRecord(server);
    } catch (err) {
      setSaveError(errorMessage(err));
      toast(errorMessage(err), "error");
    }
  };

  const keepLocalVersion = async () => {
    const localDraft = conflictDraftRef.current ?? draftRef.current;
    const detailsConflict = conflictWasDetailsRef.current;
    conflictDraftRef.current = null;
    conflictWasDetailsRef.current = false;
    pendingDraftRef.current = null;
    setConflict(null);
    setSaveError("");
    if (!localDraft) return;
    forceSaveRef.current = true;
    const saved = await persist(localDraft);
    if (saved && detailsConflict) setDetailsDirty(false);
  };

  const retrySave = () => {
    const current = draftRef.current;
    if (!current) return;
    void persist(current);
  };

  const changeHp = (value: number) => {
    if (!canEdit || !derived) return;
    void persist((currentDraft) => {
      const hp = Math.max(0, Math.min(derived.maxHp, Math.round(value)));
      return applyHpEditToDraft(currentDraft, derived.maxHp, { type: "set", hp }).draft;
    });
  };

  const setTempHp = (value: number) => {
    if (!canEdit) return;
    void persist((currentDraft) => ({
      ...currentDraft,
      play: { ...currentDraft.play, tempHp: Math.max(0, Math.round(value)) },
    }));
  };

  const runRecovery = async () => {
    if (!canEdit || !character || !derived || recoveryBusy || saving) return;
    const activity = recoveryActivity;
    const targetId = recoveryTargetId || character.id;
    const dcs = recoveryDcsForRank(medicineRank(derived), activity);
    const dc = activity === "stabilize" ? null : Number(recoveryDc || dcs[0] || 0);
    if (activity !== "stabilize" && (!dc || !dcs.includes(dc))) {
      toast("Choose a valid recovery DC.", "error");
      return;
    }
    setRecoveryBusy(true);
    try {
      const result = await api<RecoveryResult>(`/api/characters/${character.id}/recovery`, {
        method: "POST",
        body: {
          activity,
          targetId,
          ...(dc ? { dc } : {}),
        },
      });
      setRecoveryResult(result);
      if (result.targetId === character.id) {
        await load({ silent: true });
      }
      const campaignId = characterRef.current?.campaignId;
      if (campaignId) {
        const pieces = [
          `${character.name} uses ${recoveryActivityLabel(activity)} on ${result.targetName} (DC ${result.dc})`,
          result.degree.replace("-", " "),
          `Medicine ${result.roll.total}`,
          result.healed ? `healed ${result.healed} HP` : "",
          result.damage ? `damage ${result.damage}` : "",
          ...result.notes,
        ].filter(Boolean);
        getSocket().emit("chat:send", {
          campaignId,
          content: pieces.join(" · "),
          visibility: sheetSecret ? "gm" : "all",
        });
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setRecoveryBusy(false);
    }
  };

  const runRefocus = async () => {
    if (!canEdit || !character || !derived || refocusBusy || saving) return;
    if (combatActive) {
      toast(
        "Refocus is a 10-minute exploration activity and can't be used during combat.",
        "error"
      );
      return;
    }
    setRefocusBusy(true);
    try {
      const result = await api<RefocusOutcome & { character: CharacterRecord; minutes: number }>(
        `/api/characters/${character.id}/refocus`,
        {
          method: "POST",
          body: {
            ...(destroyThrall && hasGraveSpells(derived) ? { destroyThrall: true } : {}),
          },
        }
      );
      setRefocusResult(result);
      setDestroyThrall(false);
      await load({ silent: true });
      const campaignId = characterRef.current?.campaignId ?? character.campaignId;
      if (campaignId) {
        const pieces = [
          `${character.name} Refocused for ${REFOCUS_MINUTES} minutes.`,
          ...result.notes,
        ];
        getSocket().emit("chat:send", {
          campaignId,
          content: pieces.join(" ").slice(0, 1_900),
          visibility: sheetSecret ? "gm" : "all",
        });
      }
      toast(
        result.restored > 0
          ? `Refocus complete: restored ${result.restored} Focus Point${result.restored === 1 ? "" : "s"} (${result.focusAfter}/${result.focusMax}).`
          : "Refocus complete: Cursebound reduced.",
        "success"
      );
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setRefocusBusy(false);
    }
  };

  const updateDetails = (key: keyof typeof detailsForm, value: string) => {
    setDetailsDirty(true);
    setDetailsForm((current) => ({ ...current, [key]: value }));
  };

  const saveDetails = async () => {
    if (!canEdit || !draft) return;
    setDetailsSaving(true);
    detailsSaveInFlightRef.current = true;
    try {
      const saved = await persist((currentDraft) => ({
        ...currentDraft,
        name: detailsForm.name.trim() || currentDraft.name,
        details: {
          ...currentDraft.details,
          age: detailsForm.age,
          gender: detailsForm.gender,
          pronouns: detailsForm.pronouns,
          height: detailsForm.height,
          weight: detailsForm.weight,
          appearance: detailsForm.appearance,
          personality: detailsForm.personality,
          beliefs: detailsForm.beliefs,
          notes: detailsForm.notes,
        },
      }));
      if (saved) setDetailsDirty(false);
    } finally {
      detailsSaveInFlightRef.current = false;
      setDetailsSaving(false);
    }
  };

  const addCondition = () => {
    if (!draft || !derived) return;
    const name = conditionName.trim();
    if (!name) return;
    const entry: CharacterCondition = {
      name,
      value: conditionValue === "" ? null : Math.max(0, Math.round(Number(conditionValue))),
      duration:
        conditionDuration === "" ? null : Math.max(0, Math.round(Number(conditionDuration))),
    };
    void persist((currentDraft) => {
      const nextConditions = [
        ...currentDraft.play.conditions.filter(
          (condition) => condition.name.toLowerCase() !== name.toLowerCase()
        ),
        entry,
      ];
      return applyConditionChanges(currentDraft, nextConditions, { maxHp: derived.maxHp });
    });
    setConditionName("");
    setConditionValue("");
    setConditionDuration("");
  };

  const removeCondition = (index: number) => {
    if (!draft || !derived) return;
    void persist((currentDraft) =>
      applyConditionChanges(
        currentDraft,
        currentDraft.play.conditions.filter((_condition, at) => at !== index),
        { maxHp: derived.maxHp }
      )
    );
  };

  const selectAfflictionPreset = (presetId: string) => {
    setAfflictionPresetId(presetId);
    setAfflictionSourceId(null);
    const preset = AFFLICTION_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return;
    setAfflictionType(preset.type);
    setAfflictionName(preset.label.replace(/ template$/i, ""));
    setAfflictionDc(String(preset.dc));
    setAfflictionStageMax(preset.stageMax);
    setAfflictionSave(preset.save);
    setAfflictionOnset(preset.onset);
    setAfflictionInterval(preset.interval);
    setAfflictionDuration(preset.duration);
    setAfflictionVirulent(preset.virulent);
    setAfflictionNotes(preset.notes);
  };

  const openAfflictionForm = () => {
    selectAfflictionPreset(afflictionPresetId || AFFLICTION_PRESETS[0]?.id || "");
    setAfflictionOpen(true);
  };

  const openAfflictionPicker = (query = "") => {
    setAfflictionPickerQuery(query);
    setAfflictionPickerOpen(true);
  };

  const applyCompendiumAffliction = (record: Affliction) => {
    const entry = afflictionFromCompendium(record);
    if (!entry) return;
    setAfflictionPresetId("");
    setAfflictionSourceId(entry.sourceId ?? null);
    setAfflictionType(entry.type);
    setAfflictionName(entry.name);
    setAfflictionDc(String(entry.dc));
    setAfflictionStageMax(entry.stageMax);
    setAfflictionSave(entry.save);
    setAfflictionOnset(entry.onset);
    setAfflictionInterval(entry.interval);
    setAfflictionDuration(entry.duration);
    setAfflictionVirulent(entry.virulent);
    setAfflictionNotes(entry.notes);
    setAfflictionPickerOpen(false);
    setAfflictionOpen(true);
  };

  const addAffliction = async () => {
    if (!canEdit || !draft) return;
    const preset = AFFLICTION_PRESETS.find((entry) => entry.id === afflictionPresetId);
    const entry = normalizeAffliction({
      id: newAfflictionId(),
      name: afflictionName.trim() || preset?.label.replace(/ template$/i, ""),
      type: afflictionType,
      dc: Number(afflictionDc) || preset?.dc || 15,
      save: afflictionSave,
      stage: 1,
      stageMax: afflictionStageMax,
      interval: afflictionInterval,
      duration: afflictionDuration,
      onset: afflictionOnset,
      virulent: afflictionVirulent,
      sourceId: afflictionSourceId,
      notes: afflictionNotes || preset?.notes || "",
    });
    if (!entry) return;
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      play: {
        ...currentDraft.play,
        afflictions: [...currentDraft.play.afflictions, entry],
      },
    }));
    if (!saved) return;
    setAfflictionOpen(false);
    toast(`${entry.name} added to the sheet.`, "success");
  };

  const removeAffliction = async (affliction: CharacterAffliction) => {
    if (!canEdit) return;
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      play: {
        ...currentDraft.play,
        afflictions: currentDraft.play.afflictions.filter((entry) => entry.id !== affliction.id),
      },
    }));
    if (saved) toast(`${affliction.name} removed.`, "success");
  };

  const applyAfflictionSaveResult = async (
    affliction: CharacterAffliction,
    degree: DegreeOfSuccess,
    detail: string
  ) => {
    const result = applyAfflictionSave(affliction, degree);
    const nextAffliction = result.affliction;
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      play: {
        ...currentDraft.play,
        afflictions: nextAffliction
          ? currentDraft.play.afflictions.map((entry) =>
              entry.id === affliction.id ? nextAffliction : entry
            )
          : currentDraft.play.afflictions.filter((entry) => entry.id !== affliction.id),
      },
    }));
    if (!saved) return;
    toast(`${detail} · ${result.message}`, result.outcome === "worsened" ? "error" : "success");
  };

  const rollAfflictionSave = (affliction: CharacterAffliction) => {
    if (!canEdit || !derived) return;
    const bonus = Math.round(derived.saves[affliction.save] ?? 0);
    const formula = `1d20${signed(bonus)}`;
    const label = `${affliction.name} ${titleCase(affliction.save)} save`;
    const upgradeSuccess = Boolean(derived.saveUpgrades[affliction.save]);
    if (!character?.campaignId) {
      const roll = rollFormula(formula, { dc: affliction.dc, label });
      const degree = upgradeSuccess
        ? (upgradeDegreeOfSuccess(roll.degree) ?? "failure")
        : (roll.degree ?? "failure");
      void applyAfflictionSaveResult(affliction, degree, `${roll.total} vs DC ${affliction.dc}`);
      return;
    }
    getSocket().emit(
      "dice:roll",
      {
        campaignId: character.campaignId,
        formula,
        label,
        dc: affliction.dc,
        visibility: sheetSecret ? "gm" : "all",
        characterId: character.id,
        requestId: null,
        upgradeSuccess,
      },
      (message) => {
        if (!message?.data || !("total" in message.data)) {
          toast("That save could not be rolled.", "error");
          return;
        }
        void applyAfflictionSaveResult(
          affliction,
          message.data.degree ?? "failure",
          `${message.data.total} vs DC ${affliction.dc}`
        );
      }
    );
  };

  const startPurseEdit = () => {
    if (!canEdit || !draft) return;
    setPurseDraft({
      gp: String(draft.currency.gp),
      sp: String(draft.currency.sp),
      cp: String(draft.currency.cp),
    });
    setPurseEditing(true);
  };

  const cancelPurseEdit = () => {
    if (purseSaving) return;
    setPurseEditing(false);
  };

  const savePurse = async () => {
    if (!canEdit || !draft || purseSaving) return;
    const currency = {
      gp: parsePurseCoin(purseDraft.gp),
      sp: parsePurseCoin(purseDraft.sp),
      cp: parsePurseCoin(purseDraft.cp),
    };
    if (
      currency.gp === draft.currency.gp &&
      currency.sp === draft.currency.sp &&
      currency.cp === draft.currency.cp
    ) {
      setPurseEditing(false);
      return;
    }
    setPurseSaving(true);
    const saved = await persist((current) => ({
      ...current,
      currency,
      // Carried coins are play state now, not the builder's starting budget.
      wealthBudgetCp: null,
    }));
    setPurseSaving(false);
    if (saved) setPurseEditing(false);
  };

  const buyItem = async (item: Equipment, mode: "buy" | "grant") => {
    if (!canEdit || !character || itemBusy) return;
    setItemBusy(item.id);
    setItemError("");
    try {
      const quantity = Math.max(1, Math.round(Number(itemQuantities[item.id] ?? "1") || 1));
      const result = await api<{ character: CharacterRecord; costCp: number }>(
        `/api/characters/${character.id}/items`,
        { method: "POST", body: { itemId: item.id, quantity, mode } }
      );
      await applyRecord(result.character);
      toast(
        mode === "buy"
          ? `Bought ${quantity}× ${item.name} for ${formatCp(result.costCp)}.`
          : `Granted ${quantity}× ${item.name}.`,
        "success"
      );
    } catch (err) {
      setItemError(errorMessage(err));
    } finally {
      setItemBusy(null);
    }
  };

  const toggleEquipment = (itemId: string, field: "equipped" | "invested") => {
    if (!canEdit || !draft) return;
    const entry = draft.equipment.find((candidate) => candidate.itemId === itemId);
    if (field === "invested" && entry && !entry.invested && derived) {
      const invested = draft.equipment.filter((candidate) => candidate.invested).length;
      if (invested >= derived.investedLimit) {
        setItemError(
          `You can invest at most ${derived.investedLimit} items. Uninvest another item first.`
        );
        return;
      }
    }
    void persist((currentDraft) => ({
      ...currentDraft,
      equipment: currentDraft.equipment.map((entry) =>
        entry.itemId === itemId ? { ...entry, [field]: !entry[field] } : entry
      ),
    }));
  };

  const addCustomItem = async () => {
    if (!canEdit || customItemSaving) return;
    const name = customItemName.trim();
    if (!name) return;
    const quantity = Math.max(1, Math.min(999, Math.round(Number(customItemQuantity) || 1)));
    const random =
      globalThis.crypto?.randomUUID?.() ??
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const id = `custom:${random}`;
    setCustomItemSaving(true);
    try {
      const saved = await persist((currentDraft) => ({
        ...currentDraft,
        customItems: [
          ...currentDraft.customItems,
          {
            id,
            name: name.slice(0, 120),
            description: customItemDescription.trim().slice(0, 4000),
          },
        ],
        equipment: [
          ...currentDraft.equipment,
          { itemId: id, quantity, equipped: false, invested: false, runes: [] },
        ],
      }));
      if (!saved) return;
      setCustomItemOpen(false);
      setCustomItemName("");
      setCustomItemDescription("");
      setCustomItemQuantity("1");
      toast("Custom item added to inventory.", "success");
      if (characterRef.current) await applyRecord(characterRef.current);
    } finally {
      setCustomItemSaving(false);
    }
  };

  const removeCustomItem = async (itemId: string) => {
    if (!canEdit) return;
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      customItems: currentDraft.customItems.filter((item) => item.id !== itemId),
      equipment: currentDraft.equipment.filter((entry) => entry.itemId !== itemId),
    }));
    if (!saved) return;
    setCustomItemView(null);
    toast("Custom item removed.", "success");
    if (characterRef.current) await applyRecord(characterRef.current);
  };

  const activateInventoryItem = async (item: Equipment) => {
    if (!canEdit) return;
    const current = draftRef.current;
    if (!current) return;
    const result = activateItemOnDraft(current, item.id, item);
    if (result.blocked) {
      toast(result.blocked, "error");
      return;
    }
    const saved = await persist(result.draft);
    if (!saved) return;
    for (const note of result.notes) toast(note, "success");
    if (result.healingFormula) {
      postRoll(result.healingFormula, `${item.name} healing`, null, undefined, false, {
        rollKind: "heal",
      });
    }
  };

  const changeItemQuantity = async (itemId: string, nextQuantity: number) => {
    if (!canEdit) return;
    const entry = draftRef.current?.equipment.find((candidate) => candidate.itemId === itemId);
    if (!entry) return;
    const next = Math.max(1, Math.min(9999, Math.round(nextQuantity)));
    if (next === entry.quantity) return;
    await persist((currentDraft) => setItemQuantity(currentDraft, itemId, next));
  };

  const sellItemStack = async (
    itemId: string,
    quantity: number,
    name: string,
    unitPriceCp: number
  ) => {
    if (!canEdit) return;
    const count = Math.max(1, Math.round(quantity));
    const earnedCp = Math.floor((Math.max(0, unitPriceCp) * count) / 2);
    if (earnedCp <= 0) {
      toast(`${name} has no resale value.`, "info");
      return;
    }
    const hasRunes = Boolean(
      draftRef.current?.equipment.find((candidate) => candidate.itemId === itemId)?.runes?.length
    );
    if (
      !window.confirm(
        `Sell ${count}× ${name} for ${formatCp(earnedCp)}?${
          hasRunes ? " Attached runes are included and will be lost." : ""
        }`
      )
    ) {
      return;
    }
    const saved = await persist(
      (currentDraft) => sellItemQuantity(currentDraft, itemId, count, unitPriceCp).draft
    );
    if (saved) toast(`Sold ${count}× ${name} for ${formatCp(earnedCp)}.`, "success");
  };

  const dropItemStack = async (itemId: string, quantity: number, name: string) => {
    if (!canEdit) return;
    const entry = draftRef.current?.equipment.find((candidate) => candidate.itemId === itemId);
    if (!entry) return;
    const count = Math.max(1, Math.min(entry.quantity, Math.round(quantity)));
    if (
      !window.confirm(
        `Drop ${count}× ${name}? This removes it from the sheet.${
          entry.runes?.length ? " Its attached runes will be lost." : ""
        }`
      )
    ) {
      return;
    }
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      equipment: currentDraft.equipment.flatMap((candidate) => {
        if (candidate.itemId !== itemId) return [candidate];
        const remaining = candidate.quantity - count;
        return remaining > 0 ? [{ ...candidate, quantity: remaining }] : [];
      }),
    }));
    if (saved) toast(`Dropped ${count}× ${name}.`, "info");
  };

  const rollWeaponAttack = async (
    attack: DerivedAttack,
    formula: string,
    label: string,
    ammoItemId?: string | null
  ) => {
    if (!canEdit) return;
    if (attack.consumesSource || (attack.ammoKind && ammoItemId)) {
      let blocked: string | null = null;
      let note: string | null = null;
      const saved = await persist((currentDraft) => {
        const result = consumeAttackItem(currentDraft, attack, ammoItemId ?? null);
        blocked = result.blocked;
        note = result.note;
        return result.draft;
      });
      if (!saved) return;
      if (blocked) {
        toast(blocked, "error");
        return;
      }
      if (note) toast(note, "info");
    }
    postRoll(formula, label, undefined, undefined, false, attackRollMeta(attack));
  };

  const openGive = async (entry: CharacterEquipment) => {
    setGiveEntry(entry);
    setGiveTargetId("");
    setGiveQuantity("1");
    setGiveError("");
    setGiveTargets([]);
    const current = characterRef.current;
    if (!current?.campaignId) return;
    try {
      const result = await api<{ characters: CharacterRecord[] }>(
        `/api/campaigns/${current.campaignId}`
      );
      setGiveTargets(
        result.characters
          .filter((candidate) => candidate.id !== current.id)
          .map((candidate) => ({
            id: candidate.id,
            name: candidate.name,
            ownerName: candidate.ownerName,
          }))
      );
    } catch (err) {
      setGiveError(errorMessage(err));
    }
  };

  const giveItem = async () => {
    const current = characterRef.current;
    if (!canEdit || !current || !giveEntry || !giveTargetId) return;
    const target = giveTargets.find((candidate) => candidate.id === giveTargetId);
    const quantity = Math.max(
      1,
      Math.min(giveEntry.quantity, Math.round(Number(giveQuantity) || 1))
    );
    const displayName =
      customItemsById.get(giveEntry.itemId)?.name ??
      context?.equipment[giveEntry.itemId]?.name ??
      giveEntry.itemId;
    setGiveSaving(true);
    setGiveError("");
    try {
      const result = await api<{ from: CharacterRecord; to: CharacterRecord }>(
        `/api/characters/${current.id}/transfer`,
        {
          method: "POST",
          body: {
            toCharacterId: giveTargetId,
            itemId: giveEntry.itemId,
            quantity,
            expectedRevision: current.revision,
          },
        }
      );
      await applyRecord(result.from);
      setGiveEntry(null);
      toast(`Gave ${quantity}x ${displayName} to ${target?.name ?? result.to.name}.`, "success");
    } catch (err) {
      setGiveError(errorMessage(err));
    } finally {
      setGiveSaving(false);
    }
  };

  const openAreaPlacement = (spell: Spell, rank: number, group = "", amped = false): boolean => {
    const scaled = spellDamageAtRank(spell, rank);
    const area = parseSpellArea(spell.area, scaled.areaDelta ?? 0);
    if (!area) return false;
    const current = characterRef.current;
    const damageParts = amped ? spellRollParts(spell, rank, { amped: true }) : scaled.parts;
    const damage = damageParts.map((part) => `${part.formula} ${part.type}`).join(" + ");
    const save = spell.defense?.save
      ? `${spell.defense.save.slice(0, 1).toUpperCase()}${spell.defense.save.slice(1).toLowerCase()}`
      : "";
    // The spell row already uses the focus/innate/multiclass profile's DC.
    // The area template must use the same DC, not always the base spell DC.
    const multiclass = derived?.multiclassCaster;
    const primaryTradition = derived?.casterTradition;
    const itemDc =
      multiclass?.spellDc != null &&
      multiclass.tradition &&
      spell.traditions.includes(multiclass.tradition) &&
      !(primaryTradition && spell.traditions.includes(primaryTradition))
        ? multiclass.spellDc
        : (derived?.spellDc ??
          multiclass?.spellDc ??
          derived?.focusSpellDc ??
          derived?.innateSpellDc ??
          null);
    const saveDc =
      group === "Focus"
        ? (derived?.focusSpellDc ?? derived?.spellDc ?? null)
        : group === "Innate"
          ? (derived?.innateSpellDc ?? derived?.spellDc ?? null)
          : group === "Multiclass"
            ? (multiclass?.spellDc ?? derived?.spellDc ?? null)
            : group === "Item"
              ? itemDc
              : (derived?.spellDc ?? null);
    const effect = [
      save ? `${save}${saveDc !== null ? ` DC ${saveDc}` : ""}` : "",
      damage ? `${damage} damage` : "",
      spell.duration ? `Duration ${spell.duration}` : "",
      scaled.steps > 0 && !scaled.supported ? "Heightening manual" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (onCastArea && current) {
      const durationRounds = spellDurationRounds(spell.duration);
      const sustained = spellNeedsSustain(spell);
      const transient =
        !sustained &&
        durationRounds === null &&
        (!spell.duration || /^instantaneous$/i.test(spell.duration.trim()));
      const rawSave = spell.defense?.save?.toLowerCase();
      const save =
        rawSave === "fortitude" || rawSave === "reflex" || rawSave === "will" ? rawSave : null;
      setPendingArea({
        characterId: current.id,
        characterName: current.name,
        label: spell.name,
        kind: area.kind,
        size: area.size,
        color: spellAreaColor(spell),
        spellId: spell.id,
        durationRounds,
        transient,
        sustained,
        maxDurationRounds: sustained ? durationRounds : null,
        save,
        saveDc,
        basicSave: Boolean(spell.defense?.basic),
        damageFormula: damageParts.map((part) => part.formula).join(" + "),
        damageType: damageParts[0]?.type ?? "",
        damageParts: damageParts.map((part) => ({ formula: part.formula, type: part.type })),
        effect,
      });
    } else {
      toast(`Open the table to place ${spell.name}'s ${area.size}-ft. ${area.kind}.`, "info");
    }
    return true;
  };

  const castWandSpell = async (
    item: Equipment,
    rank: number,
    spell: Spell,
    options: { flexible?: boolean } = {}
  ) => {
    if (!canEdit) return;
    const traditions: string[] = [
      ...new Set(
        [derived?.casterTradition, derived?.multiclassCaster?.tradition].filter(
          (tradition): tradition is NonNullable<typeof tradition> => Boolean(tradition)
        )
      ),
    ];
    if (
      spell.traditions.length &&
      !spell.traditions.some((tradition) => traditions.includes(tradition))
    ) {
      toast(`${spell.name} is not on your spell list.`, "error");
      return;
    }
    const entry = draftRef.current?.equipment.find((candidate) => candidate.itemId === item.id);
    if (!entry) {
      toast("That wand is no longer in the inventory.", "error");
      return;
    }
    const max = Math.max(1, Math.round(entry.usesMax ?? 1));
    const used = Math.max(0, Math.round(entry.usesUsed ?? 0));
    if (used >= max) {
      toast(`${item.name} has no uses left today.`, "error");
      return;
    }
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      equipment: currentDraft.equipment.map((candidate) => {
        if (candidate.itemId !== item.id) return candidate;
        const candidateMax = Math.max(1, Math.round(candidate.usesMax ?? max));
        const candidateUsed = Math.max(0, Math.round(candidate.usesUsed ?? 0));
        return {
          ...candidate,
          usesKind: "daily",
          usesUsed: Math.min(candidateMax, candidateUsed + 1),
          usesMax: candidateMax,
        };
      }),
    }));
    if (!saved) return;
    toast(
      options.flexible
        ? `Cast ${spell.name} from ${item.name} at rank ${rank}. Apply the wand's effect.`
        : `Cast ${spell.name} from a magic wand at rank ${rank}.`,
      "success"
    );
    const current = characterRef.current;
    if (current?.campaignId) {
      getSocket().emit("chat:send", {
        campaignId: current.campaignId,
        content: options.flexible
          ? `${current.name} casts ${spell.name} at rank ${rank} from ${item.name}; apply the wand's effect.`
          : `${current.name} casts ${spell.name} at rank ${rank} from a magic wand.`,
        visibility: "all",
      });
    }
    if (!openAreaPlacement(spell, rank, "Item")) {
      setItemCastResult({ itemName: item.name, spell, rank });
    }
  };

  const castItemSpell = async (spell: Spell) => {
    if (!canEdit || !itemCast) return;
    const { item, rank, kind } = itemCast;
    setItemCast(null);
    if (kind === "wand") {
      await castWandSpell(item, rank, spell, { flexible: flexibleWandRank(item) != null });
      return;
    }
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      equipment: currentDraft.equipment.flatMap((entry) => {
        if (entry.itemId !== item.id) return [entry];
        if (entry.quantity <= 1) return [];
        return [{ ...entry, quantity: entry.quantity - 1 }];
      }),
    }));
    if (!saved) return;
    toast(`Cast ${spell.name} from a scroll at rank ${rank}.`, "success");
    const current = characterRef.current;
    if (current?.campaignId) {
      getSocket().emit("chat:send", {
        campaignId: current.campaignId,
        content: `${current.name} casts ${spell.name} at rank ${rank} from a scroll.`,
        visibility: "all",
      });
    }
    if (!openAreaPlacement(spell, rank, "Item")) {
      setItemCastResult({ itemName: item.name, spell, rank });
    }
  };

  const staffSpellCastable = (spell: Spell, rank: number): boolean => {
    const traditions = (
      [derived?.casterTradition, derived?.multiclassCaster?.tradition ?? null] as Array<
        string | null | undefined
      >
    ).filter((tradition): tradition is NonNullable<typeof tradition> => Boolean(tradition));
    const mainSlots = Boolean(derived?.spellSlots?.some((count) => count > 0));
    const multiclassMax = (derived?.multiclassCaster?.spellSlots ?? []).reduce(
      (max, count, index) => (count > 0 ? index + 1 : max),
      0
    );
    if (!mainSlots && multiclassMax <= 0) return false;
    if (rank > Math.max(derived?.maxSpellRank ?? 0, multiclassMax)) return false;
    return (
      !traditions.length ||
      !spell.traditions.length ||
      spell.traditions.some((tradition) => traditions.includes(tradition))
    );
  };

  const castStaffSpell = async (item: Equipment, spell: Spell, rank: number) => {
    if (!canEdit) return;
    if (!staffSpellCastable(spell, rank)) {
      toast(`${spell.name} is not on your spell list or is above the ranks you can cast.`, "error");
      return;
    }
    const entry = draftRef.current?.equipment.find((candidate) => candidate.itemId === item.id);
    if (!entry) {
      toast("That staff is no longer in the inventory.", "error");
      return;
    }
    const max = Math.max(0, Math.round(entry.usesMax ?? 0));
    const used = Math.max(0, Math.round(entry.usesUsed ?? 0));
    const remaining = Math.max(0, max - used);
    if (rank > remaining) {
      toast(
        `${item.name} needs ${rank} charge${rank === 1 ? "" : "s"} but has ${remaining}. Charge it during daily preparations.`,
        "error"
      );
      return;
    }
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      equipment: currentDraft.equipment.map((candidate) => {
        if (candidate.itemId !== item.id) return candidate;
        const candidateMax = Math.max(0, Math.round(candidate.usesMax ?? max));
        const candidateUsed = Math.max(0, Math.round(candidate.usesUsed ?? used));
        return {
          ...candidate,
          usesKind: "charges",
          usesMax: candidateMax,
          usesUsed: Math.min(candidateMax, candidateUsed + rank),
        };
      }),
    }));
    if (!saved) return;
    setStaffCast(null);
    const after = Math.max(0, remaining - rank);
    const effectiveRank = rank === 0 ? cantripCastRank(draftRef.current?.level ?? 1) : rank;
    toast(
      rank
        ? `Cast ${spell.name} from ${item.name} using ${rank} charge${rank === 1 ? "" : "s"} (${after} left).`
        : `Cast ${spell.name} from ${item.name} at rank ${effectiveRank}.`,
      "success"
    );
    const current = characterRef.current;
    if (current?.campaignId) {
      getSocket().emit("chat:send", {
        campaignId: current.campaignId,
        content: rank
          ? `${current.name} casts ${spell.name} from ${item.name} using ${rank} charge${rank === 1 ? "" : "s"}.`
          : `${current.name} casts ${spell.name} from ${item.name}.`,
        visibility: "all",
      });
    }
    if (!openAreaPlacement(spell, effectiveRank, "Item")) {
      setItemCastResult({ itemName: item.name, spell, rank: effectiveRank });
    }
  };

  const staffChargeBaseRank = Math.max(
    derived?.maxSpellRank ?? 0,
    (derived?.multiclassCaster?.spellSlots ?? []).reduce(
      (max, count, index) => (count > 0 ? index + 1 : max),
      0
    )
  );
  const staffPrimaryPrepared = isPreparedCasterClass(context?.classData?.name);
  const staffPrimarySpontaneous =
    !staffPrimaryPrepared &&
    derived?.casterProgression !== "none" &&
    derived?.casterProgression !== "focus";
  const staffPreparedCharges =
    staffPrimaryPrepared || derived?.multiclassCaster?.casting === "prepared";
  // Only a spontaneous spellcaster can supplement a staff's charges with a
  // spell slot. A prepared multiclass dedication still prepares charges.
  const staffSlotCasting =
    staffPrimarySpontaneous || derived?.multiclassCaster?.casting === "spontaneous";

  const chargeStaff = async (item: Equipment, mode: "prepare" | "expend" | "clear", rank = 0) => {
    if (!canEdit) return;
    const entry = draftRef.current?.equipment.find((candidate) => candidate.itemId === item.id);
    if (mode !== "clear") {
      const otherPrepared = draftRef.current?.equipment.some(
        (candidate) => candidate.itemId !== item.id && candidate.staffPrepared
      );
      if (otherPrepared) {
        toast("Only one staff can be prepared per day. Clear the other staff first.", "error");
        return;
      }
    }
    if (mode === "prepare" && entry?.staffPrepared) {
      toast(`${item.name} is already prepared today.`, "info");
      return;
    }
    if (mode === "expend" && !staffPreparedCharges) {
      toast("Only prepared spellcasters can expend a slot into a staff.", "error");
      return;
    }
    if (mode === "expend") {
      if (rank < 1) {
        toast("Choose a spell slot rank to expend.", "error");
        return;
      }
      if (entry?.staffSlotSpent) {
        toast(`You have already expended a spell slot into ${item.name} today.`, "info");
        return;
      }
      if (staffSlotRemaining(rank) <= 0) {
        toast(`No rank ${rank} spell slot remains.`, "error");
        return;
      }
    }
    const base = Math.max(0, Math.min(20, Math.round(staffChargeBaseRank)));
    // Daily preparation grants charges equal to the highest spell slot. A
    // prepared caster may expend one additional slot once per day; staves have
    // no 5-charge cap. Preparing anew only fills the base pool.
    const max =
      mode === "clear"
        ? 0
        : mode === "prepare"
          ? base
          : Math.min(20, base + Math.max(0, Math.round(rank)));
    // Spend an ordinary prepared slot first; a prepared multiclass dedication
    // supplies the slot when the primary prepared pool is exhausted.
    const rankKey = String(rank);
    const ordinaryTotal = Math.max(0, Math.round(derived?.spellSlots?.[rank - 1] ?? 0));
    const font =
      rank === derived?.divineFontRank ? Math.max(0, Math.round(derived?.divineFontSlots ?? 0)) : 0;
    const ordinaryUsed = Math.max(
      0,
      Math.round(Number(draftRef.current?.spells.slotsUsed[rankKey] ?? 0))
    );
    const ordinaryRemaining = staffPrimaryPrepared
      ? Math.max(0, ordinaryTotal - font - ordinaryUsed)
      : 0;
    const multiclassTotal = Math.max(
      0,
      Math.round(derived?.multiclassCaster?.spellSlots?.[rank - 1] ?? 0)
    );
    const multiclassUsed = Math.max(
      0,
      Math.round(Number(draftRef.current?.spells.multiclassSlotsUsed[rankKey] ?? 0))
    );
    const multiclassRemaining =
      derived?.multiclassCaster?.casting === "prepared"
        ? Math.max(0, multiclassTotal - multiclassUsed)
        : 0;
    const useMulticlassSlot =
      mode === "expend" && ordinaryRemaining <= 0 && multiclassRemaining > 0;
    const saved = await persist((currentDraft) => {
      const currentEntry = currentDraft.equipment.find((candidate) => candidate.itemId === item.id);
      const key = rankKey;
      const spells =
        mode !== "expend"
          ? currentDraft.spells
          : useMulticlassSlot
            ? {
                ...currentDraft.spells,
                multiclassSlotsUsed: {
                  ...currentDraft.spells.multiclassSlotsUsed,
                  [key]:
                    Math.max(
                      0,
                      Math.round(Number(currentDraft.spells.multiclassSlotsUsed[key]) || 0)
                    ) + 1,
                },
              }
            : {
                ...currentDraft.spells,
                slotsUsed: {
                  ...currentDraft.spells.slotsUsed,
                  [key]:
                    Math.max(0, Math.round(Number(currentDraft.spells.slotsUsed[key]) || 0)) + 1,
                },
              };
      return {
        ...currentDraft,
        spells,
        equipment: currentDraft.equipment.map((candidate) =>
          candidate.itemId === item.id
            ? {
                ...candidate,
                usesKind: "charges",
                usesMax: max,
                usesUsed: 0,
                staffBaseCharges: mode === "clear" ? 0 : base,
                staffPrepared: mode === "clear" ? false : true,
                staffSlotSpent:
                  mode === "clear"
                    ? false
                    : mode === "expend"
                      ? true
                      : Boolean(currentEntry?.staffSlotSpent),
              }
            : candidate
        ),
      };
    });
    if (!saved) return;
    setStaffCharge(null);
    if (mode === "clear") {
      toast(`Cleared ${item.name} charges.`, "success");
      return;
    }
    toast(
      mode === "prepare"
        ? `Prepared ${item.name} with ${max} charge${max === 1 ? "" : "s"}.`
        : `Expended a rank ${rank} slot into ${item.name}; it now has ${max} charge${max === 1 ? "" : "s"}.`,
      "success"
    );
  };

  const spellOnTradition = (
    spell: Spell | undefined,
    tradition: string | null | undefined
  ): boolean =>
    !spell || !tradition || !spell.traditions.length || spell.traditions.includes(tradition);

  const staffSlotRemaining = (rank: number, spell?: Spell): number => {
    const total = Math.max(0, Math.round(derived?.spellSlots?.[rank - 1] ?? 0));
    const font =
      rank === derived?.divineFontRank ? Math.max(0, Math.round(derived?.divineFontSlots ?? 0)) : 0;
    const used = Math.max(0, Math.round(Number(draft?.spells.slotsUsed[String(rank)] ?? 0)));
    const multiclassTotal = Math.max(
      0,
      Math.round(derived?.multiclassCaster?.spellSlots?.[rank - 1] ?? 0)
    );
    const multiclassUsed = Math.max(
      0,
      Math.round(Number(draft?.spells.multiclassSlotsUsed[String(rank)] ?? 0))
    );
    const ordinaryEligible = spell
      ? staffPrimarySpontaneous && spellOnTradition(spell, derived?.casterTradition)
      : staffPrimaryPrepared;
    const multiclassEligible = spell
      ? derived?.multiclassCaster?.casting === "spontaneous" &&
        spellOnTradition(spell, derived?.multiclassCaster?.tradition)
      : derived?.multiclassCaster?.casting === "prepared";
    const ordinary = ordinaryEligible ? Math.max(0, total - font - used) : 0;
    const multiclass = multiclassEligible ? Math.max(0, multiclassTotal - multiclassUsed) : 0;
    return ordinary + multiclass;
  };

  const castStaffSpellWithSlot = async (item: Equipment, spell: Spell, rank: number) => {
    if (!canEdit || rank < 1) return;
    if (!staffSpellCastable(spell, rank)) {
      toast(`${spell.name} is not on your spell list or is above the ranks you can cast.`, "error");
      return;
    }
    if (!staffSlotCasting) {
      toast("Only spontaneous casters can supplement a staff with a spell slot.", "error");
      return;
    }
    if (staffSlotRemaining(rank, spell) <= 0) {
      toast(`No rank ${rank} spell slot remains.`, "error");
      return;
    }
    if (staffPool(item).remaining < 1) {
      toast(`${item.name} needs at least 1 charge to use a slot.`, "error");
      return;
    }
    const saved = await persist((currentDraft) => {
      const key = String(rank);
      const ordinaryTotal = Math.max(0, Math.round(derived?.spellSlots?.[rank - 1] ?? 0));
      const font =
        rank === derived?.divineFontRank
          ? Math.max(0, Math.round(derived?.divineFontSlots ?? 0))
          : 0;
      const ordinaryUsed = Math.max(0, Math.round(Number(currentDraft.spells.slotsUsed[key] ?? 0)));
      const multiclassTotal = Math.max(
        0,
        Math.round(derived?.multiclassCaster?.spellSlots?.[rank - 1] ?? 0)
      );
      const multiclassUsed = Math.max(
        0,
        Math.round(Number(currentDraft.spells.multiclassSlotsUsed[key] ?? 0))
      );
      const ordinaryRemaining =
        staffPrimarySpontaneous && spellOnTradition(spell, derived?.casterTradition)
          ? Math.max(0, ordinaryTotal - font - ordinaryUsed)
          : 0;
      const multiclassRemaining =
        derived?.multiclassCaster?.casting === "spontaneous" &&
        spellOnTradition(spell, derived?.multiclassCaster?.tradition)
          ? Math.max(0, multiclassTotal - multiclassUsed)
          : 0;
      const useMulticlass = ordinaryRemaining <= 0 && multiclassRemaining > 0;
      return {
        ...currentDraft,
        spells: {
          ...currentDraft.spells,
          ...(useMulticlass
            ? {
                multiclassSlotsUsed: {
                  ...currentDraft.spells.multiclassSlotsUsed,
                  [key]: multiclassUsed + 1,
                },
              }
            : {
                slotsUsed: {
                  ...currentDraft.spells.slotsUsed,
                  [key]: ordinaryUsed + 1,
                },
              }),
        },
        equipment: currentDraft.equipment.map((candidate) => {
          if (candidate.itemId !== item.id) return candidate;
          const max = Math.max(0, Math.round(candidate.usesMax ?? 0));
          const usedCharges = Math.max(0, Math.round(candidate.usesUsed ?? 0));
          return {
            ...candidate,
            usesKind: "charges",
            usesMax: max,
            usesUsed: Math.min(max, usedCharges + 1),
          };
        }),
      };
    });
    if (!saved) return;
    setStaffCast(null);
    toast(
      `Cast ${spell.name} from ${item.name} using a rank ${rank} spell slot and 1 staff charge.`,
      "success"
    );
    const current = characterRef.current;
    if (current?.campaignId) {
      getSocket().emit("chat:send", {
        campaignId: current.campaignId,
        content: `${current.name} casts ${spell.name} from ${item.name} using a rank ${rank} spell slot and 1 staff charge.`,
        visibility: "all",
      });
    }
    if (!openAreaPlacement(spell, rank, "Item")) {
      setItemCastResult({ itemName: item.name, spell, rank });
    }
  };

  const staffPool = (item: Equipment): { max: number; remaining: number } => {
    const entry = draft?.equipment.find((candidate) => candidate.itemId === item.id);
    const max = Math.max(0, Math.round(entry?.usesMax ?? 0));
    const used = Math.max(0, Math.round(entry?.usesUsed ?? 0));
    return { max, remaining: Math.max(0, max - used) };
  };

  const spellEntries = useMemo(() => {
    if (!draft || !context) return [];
    const preparedCaster = isPreparedCasterClass(context.classData?.name);
    const grantedGroups = (derived?.grantedSpells ?? []).map((spell) => ({
      label:
        spell.kind === "focus" || spell.kind === "focusCantrip"
          ? "Focus"
          : spell.kind === "curriculum"
            ? "Curriculum"
            : "Granted",
      ids: [spell.id],
    }));
    const groups: { label: string; ids: string[] }[] = [
      {
        label: preparedCaster ? "Prepared cantrips" : "Cantrips",
        ids: preparedCantripIds(draft, context),
      },
      { label: "Prepared", ids: draft.spells.prepared },
      { label: "Studious", ids: draft.spells.studiousPrepared },
      {
        label: "Apparition",
        ids: (derived?.animistApparitions?.repertoire ?? []).map((entry) => entry.spell.id),
      },
      { label: "Spells", ids: sourceSpellIds(draft, classData) },
      {
        label: "Multiclass",
        ids: [...draft.spells.multiclassCantrips, ...draft.spells.multiclassSpells],
      },
      { label: "Focus", ids: draft.spells.focus },
      { label: "Innate", ids: draft.spells.innate },
      { label: "Rituals", ids: draft.spells.rituals },
      ...grantedGroups,
    ];
    const seen = new Set<string>();
    return groups.flatMap((group) =>
      [...new Set(group.ids)]
        .filter((id) => {
          // Prepared casters list known spells in their book and again in
          // today's preparations; show the prepared copy once. Innate copies
          // spend a different resource, so they stay visible alongside a
          // cantrip or prepared copy of the same spell.
          if (group.label === "Innate") return true;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .map((id) => ({
          group: group.label,
          spell: context.spells[id] ?? null,
          id,
        }))
    );
  }, [context, derived?.animistApparitions?.repertoire, derived?.grantedSpells, draft, classData]);

  const pendingThrallProfile = useMemo(() => {
    if (!pendingThrall || !draft || !context || !derived || !character) return null;
    return thrallProfileForCharacter({
      draft,
      context,
      derived,
      characterId: character.id,
      characterName: character.name,
      userId: character.userId,
    });
  }, [pendingThrall, character, context, derived, draft]);

  const placeThralls = () => {
    if (!pendingThrall || thrallBusy) return;
    const current = characterRef.current ?? character;
    if (!current?.campaignId) {
      toast("Open a campaign table scene to place thralls.", "info");
      return;
    }
    const socket = getSocket();
    if (!socket.connected) {
      toast("Reconnect before placing thralls.", "error");
      return;
    }
    setThrallBusy(true);
    let settled = false;
    let timer = 0;
    const finish = (result: { ok: boolean; tokens?: Token[]; error?: string } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      setThrallBusy(false);
      if (!result?.ok) {
        toast(result?.error ?? "Could not place thralls on the map.", "error");
        return;
      }
      const count = result.tokens?.length ?? pendingThrall.count;
      setPendingThrall(null);
      toast(`${count} thrall${count === 1 ? "" : "s"} placed on the map.`, "success");
    };
    timer = window.setTimeout(() => finish(null), 8_000);
    socket.emit(
      "thrall:create",
      {
        campaignId: current.campaignId,
        characterId: current.id,
        count: pendingThrall.count,
        size: pendingThrall.size,
      },
      finish
    );
  };

  const featName = useCallback(
    (id: string | null | undefined) => (id ? (context?.feats[id]?.name ?? id) : ""),
    [context]
  );

  const levelPlan = useMemo(() => {
    if (!draft || !context || !derived) return [];
    const maxLevel = showFullPlan ? 20 : Math.max(1, draft.level);
    return Array.from({ length: maxLevel }, (_entry, index) => {
      const level = index + 1;
      const key = String(level);
      const items: { key: string; label: string; detail: string; href?: string }[] = [];
      const addFeat = (
        featId: string | undefined,
        detail: string,
        href: (id: string) => string
      ) => {
        if (!featId) return;
        items.push({
          key: `${level}-${detail}-${featId}`,
          label: featName(featId),
          detail,
          href: href(featId),
        });
      };
      addFeat(draft.feats.ancestry[key], "Ancestry feat", (id) => `/library/feat/${id}`);
      addFeat(draft.feats.class[key], "Class feat", (id) => `/library/feat/${id}`);
      addFeat(draft.feats.skill[key], "Skill feat", (id) => `/library/feat/${id}`);
      addFeat(draft.feats.general[key], "General feat", (id) => `/library/feat/${id}`);
      addFeat(draft.feats.freeArchetype[key], "Free archetype feat", (id) => `/library/feat/${id}`);
      const increase = draft.skills.increases[key];
      if (increase) {
        items.push({
          key: `${level}-skill-increase`,
          label: titleCase(increase),
          detail: "Skill increase",
        });
      }
      const boosts = (draft.boosts.levels[key] ?? []).filter((ability): ability is AbilityKey =>
        Boolean(ability)
      );
      if (boosts.length) {
        items.push({
          key: `${level}-boosts`,
          label: boosts.map((ability) => ABILITY_LABELS[ability]).join(", "),
          detail: "Ability boosts",
        });
      }
      for (const feature of derived.features.filter((entry) => entry.level === level)) {
        items.push({
          key: `${level}-feature-${feature.id}`,
          label: feature.name,
          detail: "Class feature",
        });
      }
      return { level, items };
    });
  }, [context, derived, draft, featName, showFullPlan]);

  const characterActions = useMemo(() => {
    if (!draft || !derived || !context) return [];
    return filterAvailableActions(actions, draft, derived, context);
  }, [actions, context, derived, draft]);

  const actionSource = showAllActions ? actions : characterActions;

  const visibleActions = useMemo(() => {
    const query = actionQuery.trim().toLowerCase();
    return actionSource.filter((action) => {
      if (actionCategory !== "all" && action.category !== actionCategory) return false;
      if (!query) return true;
      return `${action.name} ${action.category} ${action.traits.join(" ")} ${action.description}`
        .toLowerCase()
        .includes(query);
    });
  }, [actionCategory, actionQuery, actionSource]);

  useEffect(() => {
    setActionLimit(120);
  }, [actionCategory, actionQuery, showAllActions]);

  const actionCategories = useMemo(
    () => [...new Set(actionSource.map((action) => action.category).filter(Boolean))].sort(),
    [actionSource]
  );

  const sheetClassActions = useMemo(
    () => (draft && derived ? classActionsFor(draft, derived, classData) : []),
    [draft, derived, classData]
  );

  const remember = useMemo(
    () => (draft && derived && context ? rememberItems(draft, derived, context) : []),
    [draft, derived, context]
  );

  const favorites = useMemo(() => draft?.play.favorites ?? [], [draft?.play.favorites]);
  const favoriteIds = useMemo(() => new Set(favorites.map((entry) => entry.id)), [favorites]);

  const toggleFavorite = (favorite: CharacterFavorite) => {
    if (!canEdit || !favorite.rolls.length) return;
    const exists = favoriteIds.has(favorite.id);
    if (!exists && favorites.length >= FAVORITE_LIMIT) {
      toast(`You can keep up to ${FAVORITE_LIMIT} favorites.`, "error");
      return;
    }
    void persist((currentDraft) => {
      const current = currentDraft.play.favorites ?? [];
      return {
        ...currentDraft,
        play: {
          ...currentDraft.play,
          favorites: current.some((entry) => entry.id === favorite.id)
            ? removeFavorite(current, favorite.id)
            : addFavorite(current, favorite),
        },
      };
    });
  };

  const updateActiveFavorite = (nextFavorite: CharacterFavorite | null) => {
    if (!canEdit || !nextFavorite) return;
    const stored = favorites.find((entry) => entry.id === nextFavorite.id);
    if (!stored || favoritesEqual(stored, nextFavorite)) return;
    void persist(
      (currentDraft) => ({
        ...currentDraft,
        play: {
          ...currentDraft.play,
          favorites: (currentDraft.play.favorites ?? []).map((entry) =>
            entry.id === nextFavorite.id ? nextFavorite : entry
          ),
        },
      }),
      { silent: true }
    );
  };

  // Keep stored favorite snapshots in sync when level, abilities, gear, or
  // conditions change the underlying modifiers. Unknown/unloaded sources keep
  // their previous rolls so a temporary data gap never drops a favorite.
  useEffect(() => {
    if (!canEdit || conflict || !draft || !derived || !context) return;
    const stored = draft.play.favorites ?? [];
    if (!stored.length) return;
    const updates = new Map<string, CharacterFavorite>();
    for (const favorite of stored) {
      const refreshed = refreshFavorite(favorite, {
        derived,
        context,
        actions,
        classActions: sheetClassActions,
      });
      if (!refreshed) continue;
      const normalized = normalizeFavorites([refreshed])[0];
      if (normalized && !favoritesEqual(favorite, normalized)) {
        updates.set(favorite.id, normalized);
      }
    }
    if (!updates.size) return;
    void persist(
      (currentDraft) => ({
        ...currentDraft,
        play: {
          ...currentDraft.play,
          favorites: (currentDraft.play.favorites ?? []).map(
            (favorite) => updates.get(favorite.id) ?? favorite
          ),
        },
      }),
      { silent: true }
    );
    // `persist` is recreated every render; the tracked inputs are everything
    // that can change a favorite's resolved formula.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, conflict, draft, derived, context, actions, sheetClassActions]);

  const optionsForSpell = useCallback(
    (spell: Spell, group: string) =>
      spellCastOptions(spell, draft as CharacterDraft, context as CharacterContext, {
        focus: group === "Focus",
        focusPointsMax: derived?.focusPointsMax ?? 0,
        innate: group === "Innate",
        innateRemaining:
          group === "Innate" && draft ? innateUsesRemaining(draft, spell) : undefined,
        multiclass: group === "Multiclass",
        multiclassCasting: derived?.multiclassCaster?.casting,
        multiclassSlots: derived?.multiclassCaster?.spellSlots ?? [],
        multiclassSlotsUsed: draft?.spells.multiclassSlotsUsed,
      }),
    [context, derived?.focusPointsMax, derived?.multiclassCaster, draft]
  );

  const cast = async (spell: Spell, group: string) => {
    if (!canEdit || !context || castingRef.current) return;
    castingRef.current = true;
    try {
      const currentDraft = draftRef.current;
      if (!currentDraft) return;
      const options = optionsForSpell(spell, group);
      const key = `${group}:${spell.id}`;
      const selected = castChoices[key] ?? (options[0] ? castOptionValue(options[0]) : "");
      const choice = castChoiceFromValue(selected);
      if (!choice) {
        toast("No spell resource is available for that spell.", "error");
        return;
      }
      const result = castSpell(currentDraft, spell, context, choice, {
        focus: group === "Focus",
        focusPointsMax: derived?.focusPointsMax ?? 0,
        innate: group === "Innate",
        innateRemaining: group === "Innate" ? innateUsesRemaining(currentDraft, spell) : undefined,
        multiclass: group === "Multiclass",
        multiclassCasting: derived?.multiclassCaster?.casting,
        multiclassSlots: derived?.multiclassCaster?.spellSlots ?? [],
        multiclassSlotsUsed: currentDraft.spells.multiclassSlotsUsed,
      });
      if (!result) {
        toast("That spell has no uses left at the selected rank.", "error");
        return;
      }
      const sustains = spellNeedsSustain(spell);
      const effectiveRank = result.option.castRank ?? result.option.rank;
      const summonCastId =
        summonLevelCap(spell.id, effectiveRank) !== undefined
          ? `summon:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`
          : undefined;
      const downcast = effectiveRank !== result.option.rank;
      let nextDraft: CharacterDraft = result.draft;
      if (sustains) {
        nextDraft = beginSustainedSpell(nextDraft, spell, effectiveRank, summonCastId).draft;
      }
      const saved = await persist(nextDraft);
      if (!saved) return;
      const amped = result.option.resource === "amp";
      toast(
        `Cast ${spell.name} at rank ${effectiveRank}${downcast ? ` using a rank ${result.option.rank} slot` : ""}${amped ? " · amped" : ""}${sustains ? " · sustained" : ""}.`,
        "success"
      );
      if (character?.campaignId) {
        getSocket().emit("chat:send", {
          campaignId: character.campaignId,
          content: `${currentDraft.name} casts ${spell.name} at rank ${effectiveRank}${downcast ? ` using a rank ${result.option.rank} slot` : ""}${amped ? " (amped)" : ""} (${result.option.label}).`,
          visibility: "all",
        });
      }
      if (spell.id === CREATE_THRALL_SPELL_ID) {
        const currentCharacter = characterRef.current ?? character;
        if (!currentCharacter?.campaignId) {
          toast("Create Thrall cast. Open a campaign scene to place the thrall.", "info");
          return;
        }
        const profile = thrallProfileForCharacter({
          draft: result.draft,
          context,
          derived: computeCharacter(result.draft, context),
          characterId: currentCharacter.id,
          characterName: currentCharacter.name,
          userId: currentCharacter.userId,
        });
        if (!profile) {
          toast("Create Thrall is not available for this character.", "error");
          return;
        }
        setPendingThrall({
          max: profile.maxPerCast,
          count: Math.min(2, profile.maxPerCast),
          size: "medium",
        });
        return;
      }
      if (character?.campaignId && summonCastId) {
        if (nextDraft.play.sustainedSpells.some((entry) => entry.id === summonCastId)) {
          setPendingSummon({
            id: summonCastId,
            spellId: spell.id,
            name: spell.name,
            rank: effectiveRank,
          });
        } else {
          toast("End another sustained spell before tracking this summon.", "error");
        }
        return;
      }
      openAreaPlacement(spell, effectiveRank, group, amped);
    } finally {
      castingRef.current = false;
    }
  };

  const selectedChoiceFor = (
    spell: Spell,
    group: string,
    options: ReturnType<typeof optionsForSpell>
  ): SpellCastChoice | null => {
    const key = `${group}:${spell.id}`;
    const selected = castChoices[key] ?? (options[0] ? castOptionValue(options[0]) : "");
    return castChoiceFromValue(selected);
  };

  const restore = async (spell: Spell, group: string) => {
    if (!canEdit || !context) return;
    const currentDraft = draftRef.current;
    if (!currentDraft) return;
    const options = optionsForSpell(spell, group);
    const choice = selectedChoiceFor(spell, group, options);
    if (!choice) return;
    const result = restoreSpellUse(currentDraft, spell, context, choice, {
      focusPointsMax: derived?.focusPointsMax ?? 0,
    });
    if (!result) {
      toast("There is no spent use to restore for that spell.", "info");
      return;
    }
    const restored = spellNeedsSustain(spell) ? endSustainedSpell(result, spell.id) : result;
    const saved = await persist(restored);
    if (!saved) return;
    toast(`Restored ${spell.name} at rank ${choice.rank}.`, "success");
  };

  const toggleSustain = async (spell: Spell, group: string) => {
    if (!canEdit) return;
    const currentDraft = draftRef.current;
    if (!currentDraft) return;
    if (!spellNeedsSustain(spell)) {
      toast("That spell does not use the Sustain action.", "info");
      return;
    }
    const existing = sustainedSpellFor(currentDraft, spell.id);
    if (existing) {
      const saved = await persist(endSustainedSpell(currentDraft, spell.id));
      if (saved) toast(`Ended ${spell.name}.`, "info");
      return;
    }
    const options = optionsForSpell(spell, group);
    const choice = selectedChoiceFor(spell, group, options);
    const result = beginSustainedSpell(
      currentDraft,
      spell,
      choice?.rank ?? Math.max(1, spell.rank)
    );
    if (!result.added && result.reason !== "already-active") {
      toast("This spell cannot be sustained from the sheet.", "info");
      return;
    }
    const saved = await persist(result.draft);
    if (saved) toast(`Sustaining ${spell.name}.`, "success");
  };

  const stopSustain = async (spellId: string) => {
    if (!canEdit) return;
    const currentDraft = draftRef.current;
    if (!currentDraft) return;
    const saved = await persist(endSustainedSpell(currentDraft, spellId));
    if (saved) toast("Sustain ended.", "info");
  };

  const invokeRune = async (etchedId: string, name: string) => {
    if (!canEdit) return;
    const saved = await persist((currentDraft) => ({
      ...currentDraft,
      runesmith: {
        ...currentDraft.runesmith,
        etched: currentDraft.runesmith.etched.filter((entry) => entry.id !== etchedId),
      },
    }));
    if (saved) toast(`${name} invoked and faded.`, "success");
  };

  const etchEquipmentRune = async (targetItemId: string, runeItemId: string) => {
    if (!canEdit || !context) return;
    const current = draftRef.current;
    if (!current) return;
    const result = etchRuneFromInventory(current, targetItemId, runeItemId, context.equipment);
    if (result.error) {
      toast(result.error, "error");
      return;
    }
    const saved = await persist(result.draft);
    if (saved) toast("Rune etched.", "success");
  };

  const detachEquipmentRune = async (targetItemId: string, runeId: string, name: string) => {
    if (!canEdit) return;
    const current = draftRef.current;
    if (!current) return;
    const result = detachRuneToInventory(current, targetItemId, runeId);
    if (result.error) {
      toast(result.error, "error");
      return;
    }
    const saved = await persist(result.draft);
    if (saved) toast(`${name} detached and returned to the pack.`, "success");
  };

  const etchRunesmithRune = async (runeId: string) => {
    if (!canEdit || !runesmithEtchTarget || !context) return;
    const rune = context.runes?.[runeId];
    if (!rune || rune.diacritic) {
      toast("Choose a base rune from the repertoire.", "error");
      return;
    }
    const replaceId = runesmithEtchTarget.replaceId;
    const saved = await persist((currentDraft) => {
      if (replaceId) {
        return {
          ...currentDraft,
          runesmith: {
            ...currentDraft.runesmith,
            etched: currentDraft.runesmith.etched.map((entry) =>
              entry.id === replaceId
                ? {
                    ...entry,
                    runeId,
                    target: runesmithDefaultTarget(rune),
                    diacriticId: null,
                  }
                : entry
            ),
          },
        };
      }
      if (currentDraft.runesmith.etched.length >= runesmithEtchedLimit(currentDraft.level)) {
        return currentDraft;
      }
      return {
        ...currentDraft,
        runesmith: {
          ...currentDraft.runesmith,
          etched: [
            ...currentDraft.runesmith.etched,
            {
              id: newRunesmithEtchedId(),
              runeId,
              target: runesmithDefaultTarget(rune),
              diacriticId: null,
            },
          ],
        },
      };
    });
    if (saved) {
      setRunesmithEtchTarget(null);
      toast(`${rune.name} ${replaceId ? "re-etched" : "etched"}.`, "success");
    }
  };

  const rollRitual = (spell: Spell) => {
    if (!derived) return;
    const override = draftRef.current?.spells.ritualSkills?.[spell.id];
    const info = ritualPrimaryCheckInfo(spell.description, spell.ritualData);
    const candidates = override ? [override] : (info?.skills ?? []);
    if (!candidates.length) {
      toast("This ritual has no readable primary check; resolve it manually.", "info");
      return;
    }
    const hasSkill = (primary: string) =>
      primary === "perception" ||
      derived.skills.some(
        (entry) => entry.id.toLowerCase() === primary || entry.name.toLowerCase() === primary
      ) ||
      derived.lore.some((entry) => entry.name.toLowerCase() === primary);
    const primary = candidates.find(hasSkill) ?? candidates[0];
    const skill = derived.skills.find(
      (entry) => entry.id.toLowerCase() === primary || entry.name.toLowerCase() === primary
    );
    const lore = derived.lore.find((entry) => entry.name.toLowerCase() === primary);
    const mod = primary === "perception" ? derived.perception : (skill?.mod ?? lore?.mod);
    if (mod === undefined) {
      toast(`This character has no ${titleCase(primary)} skill for the ritual check.`, "error");
      return;
    }
    const required = info?.proficiency ?? null;
    const rank =
      primary === "perception" ? derived.prof.perception : (skill?.rank ?? lore?.rank ?? 0);
    const requiredRank =
      required === "legendary" ? 4 : required === "master" ? 3 : required === "expert" ? 2 : 1;
    if (required && rank < requiredRank) {
      toast(
        `${spell.name} requires ${required} proficiency in ${titleCase(primary)}; this character is only ${PROFICIENCY_NAMES[rank] ?? "untrained"}.`,
        "error"
      );
      return;
    }
    postRoll(`1d20${signed(mod)}`, `${spell.name} primary check (${titleCase(primary)})`);
  };

  const rollStaffBonus = (
    item: Equipment,
    bonus: StaffEffectBonus,
    target:
      { kind: "skill"; skill: string } | { kind: "save"; save: SaveKey } | { kind: "initiative" }
  ) => {
    if (!derived) return;
    let mod: number | undefined;
    let label = "";
    if (target.kind === "save") {
      mod = derived.saves[target.save];
      label = SAVE_LABELS[target.save];
    } else if (target.kind === "initiative") {
      mod = derived.initiative;
      label = "Initiative";
    } else if (target.skill === "perception") {
      mod = derived.perception;
      label = "Perception";
    } else {
      const skill = derived.skills.find(
        (entry) =>
          entry.id.toLowerCase() === target.skill || entry.name.toLowerCase() === target.skill
      );
      mod = skill?.mod;
      label = skill?.name ?? titleCase(target.skill);
    }
    if (mod === undefined) {
      toast(`This character has no ${label} modifier for ${item.name}.`, "error");
      return;
    }
    postRoll(
      `1d20${signed(mod + bonus.amount)}`,
      `${item.name} · ${label}${bonus.label ? ` (${bonus.label})` : ""}`
    );
  };

  const postStaffTrigger = (item: Equipment, text: string) => {
    if (!character?.campaignId) {
      toast(text, "info");
      return;
    }
    getSocket().emit("chat:send", {
      campaignId: character.campaignId,
      content: `${draft?.name ?? "Character"} triggers ${item.name}: ${text}`,
      visibility: "all",
    });
  };

  const setRitualSkill = async (spellId: string, skill: string) => {
    if (!canEdit) return;
    await persist((currentDraft) => {
      const ritualSkills = { ...(currentDraft.spells.ritualSkills ?? {}) };
      if (skill) ritualSkills[spellId] = skill;
      else delete ritualSkills[spellId];
      return {
        ...currentDraft,
        spells: { ...currentDraft.spells, ritualSkills },
      };
    });
  };

  const learnSpell = async (spell: Spell) => {
    if (!canEdit) return;
    setLearnOpen(false);
    const current = draftRef.current;
    if (!current) return;
    const cost = learnSpellCostCp(spell);
    const currency = spendCurrency(current.currency, cost);
    if (!currency) {
      toast(
        `Learning ${spell.name} costs ${formatCp(cost)}; the character does not have enough.`,
        "error"
      );
      return;
    }
    const saved = await persist((currentDraft) => {
      const source = sourceSpellIds(currentDraft, classData);
      const alreadyKnown = source.includes(spell.id);
      const next = alreadyKnown
        ? currentDraft
        : withSourceSpellIds(currentDraft, classData, [...source, spell.id]);
      return {
        ...next,
        currency,
        spells: {
          ...next.spells,
          cantrips:
            spell.rank === 0 && !next.spells.cantrips.includes(spell.id)
              ? [...next.spells.cantrips, spell.id]
              : next.spells.cantrips,
          learned: alreadyKnown ? next.spells.learned : [...(next.spells.learned ?? []), spell.id],
        },
      };
    });
    if (!saved) return;
    setContext((current) =>
      current ? { ...current, spells: { ...current.spells, [spell.id]: spell } } : current
    );
    toast(
      `Learned ${spell.name} for ${formatCp(cost)}. Attempt the DC ${learnSpellDc(spell.rank)} check with your GM; remove it if the check fails.`,
      "success"
    );
  };

  const spendHeroicRecovery = async () => {
    if (!character || !canEdit) return;
    try {
      const result = await api<{ character: CharacterRecord; spent: number }>(
        `/api/characters/${character.id}/heroic-recovery`,
        { method: "POST" }
      );
      await applyRecord(result.character);
      toast(
        `Heroic Recovery: spent ${result.spent} Hero Point${result.spent === 1 ? "" : "s"} and lost the dying condition.`,
        "success"
      );
    } catch (error) {
      toast(errorMessage(error), "error");
    }
  };

  const takeLongRest = async (result: LongRestResult) => {
    const saved = await persist(result.draft);
    if (!saved) return;
    setRestOpen(false);
    toast(
      result.summary.healed > 0
        ? `Long rest complete: +${result.summary.healed} HP, spell slots and focus reset.`
        : "Long rest complete: spell slots and focus reset.",
      "success"
    );
    if (preparedCaster) setPrepOpen(true);
  };

  const applyPreparations = async (next: CharacterDraft) => {
    const saved = await persist((currentDraft) =>
      prepareDailyRecoveryState(applyDailyPreparations(currentDraft, next), Date.now())
    );
    if (!saved) return;
    setPrepOpen(false);
    toast("Daily preparations complete.", "success");
  };

  const weaponNameHref = (attackId: string | null, name: string) =>
    attackId
      ? `/library/equipment/${attackId}`
      : `/rules?tab=actions&q=${encodeURIComponent(name)}`;

  const ammoIdFor = (attack: DerivedAttack): string => {
    if (Object.prototype.hasOwnProperty.call(ammoChoices, attack.id)) {
      return ammoChoices[attack.id];
    }
    const matching = ammoEntries.filter(
      (entry) => !attack.ammoKind || !entry.kind || entry.kind === attack.ammoKind
    );
    return matching[0]?.entry.itemId ?? "";
  };

  const giveDisplayName = giveEntry
    ? (customItemsById.get(giveEntry.itemId)?.name ??
      context?.equipment[giveEntry.itemId]?.name ??
      giveEntry.itemId)
    : "";

  if (loading) {
    return (
      <div className={mode === "overlay" ? "pb-sheet-overlay" : "pb-sheet-page"}>
        <Spinner label="Opening character sheet…" />
      </div>
    );
  }
  if (error || !character || !draft || !context || !derived) {
    return (
      <div
        ref={sheetRef}
        tabIndex={mode === "overlay" ? -1 : undefined}
        className={mode === "overlay" ? "pb-sheet-overlay" : "pb-sheet-page"}
        role={mode === "overlay" ? "dialog" : undefined}
        aria-modal={mode === "overlay" ? true : undefined}
        aria-label={mode === "overlay" ? "Character sheet" : undefined}
      >
        <div className="pb-error">
          <CircleAlert size={22} />
          <p>{error || "That character could not be loaded."}</p>
          <button type="button" className="pb-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const preparedCaster = isPreparedCasterClass(classData?.name);
  const commanderPreparedLimitForDraft = commanderPreparedLimit(
    draft.level,
    commanderFeatIds(draft)
  );
  const runeTarget = runeTargetId ? (context.equipment[runeTargetId] ?? null) : null;
  const runeTargetEntry = runeTarget
    ? (draft.equipment.find((entry) => entry.itemId === runeTarget.id) ?? null)
    : null;
  const runeTargetRunes = (runeTargetEntry?.runes ?? [])
    .map((id) => context.equipment[id])
    .filter((rune): rune is Equipment => Boolean(rune));
  const runeTargetAvailable = runeTarget
    ? availableRuneItems(draft, runeTarget.id, context.equipment)
    : [];
  const runeTargetSlots = runeTargetEntry
    ? propertyRuneSlots(runeTargetEntry.runes, context.equipment)
    : 0;
  const runeTargetPropertyCount = runeTargetEntry
    ? propertyRuneCount(runeTargetEntry.runes, context.equipment)
    : 0;
  const runesmithBaseRunes = draft.runesmith.repertoire
    .map((id) => context.runes?.[id])
    .filter((rune): rune is RunesmithRune => Boolean(rune))
    .filter((rune) => !rune.diacritic)
    .filter((rune) => !draft.runesmith.etched.some((entry) => entry.runeId === rune.id));
  const canLearnSpells = ["spellbook", "familiar", "dirge"].includes(spellSourceLabel(classData));
  const preparationsPending = preparedCaster && draft.spells.preparationsPending;
  const hpPercent = derived.maxHp > 0 ? (derived.currentHp / derived.maxHp) * 100 : 0;
  const isEncumberedByBulk =
    derived.bulk.encumbered &&
    !draft.play.conditions.some((condition) => conditionBaseName(condition.name) === "encumbered");
  const activeConditions = draft.play.conditions.map(
    (condition) => `${condition.name}${condition.value ? ` ${condition.value}` : ""}`
  );
  if (isEncumberedByBulk) activeConditions.push("Encumbered");

  const shieldControl = derived.shield ? (
    <label className="pb-shield-raised">
      <input
        type="checkbox"
        checked={draft.play.shieldRaised}
        disabled={!canEdit}
        onChange={(event) => {
          const shieldRaised = event.currentTarget.checked;
          void persist((current) => ({
            ...current,
            play: { ...current.play, shieldRaised },
          }));
        }}
      />
      Raise Shield <ActionCost actions={1} />
      <span className="tiny muted">
        {draft.play.shieldRaised ? `+${derived.shieldBonus} AC` : "not raised (no AC bonus)"}
      </span>
    </label>
  ) : null;

  // Spells only gets a tab when the character can actually cast something.
  const hasSpellcasting =
    spellEntries.length > 0 ||
    derived.spellDc !== null ||
    derived.focusPointsMax > 0 ||
    draft.spells.castLog.length > 0;
  const visibleTabs = TABS.filter((entry) => entry.id !== "spells" || hasSpellcasting);

  const renderClassAction = (ability: (typeof sheetClassActions)[number]) => {
    const favorite = buildClassActionFavorite(ability);
    return (
      <div className="pb-action-row pb-class-action" key={`class-${ability.id}`}>
        <ActionCost label={ability.actionCost} />
        <div className="pb-class-action-body">
          <div className="pb-action-copy">
            <strong>{ability.name}</strong>
            <em>{ability.summary}</em>
          </div>
          <div className="pb-row-actions pb-class-action-rolls">
            {favorite ? (
              <FavoriteStarButton
                favorite={favorite}
                active={favoriteIds.has(favorite.id)}
                disabled={!canEdit}
                onToggle={toggleFavorite}
              />
            ) : null}
            {ability.attack ? (
              <button
                type="button"
                className="pb-small-button"
                aria-label={`Roll ${ability.name} attack`}
                onClick={() =>
                  postRoll(
                    ability.attack!.formula,
                    `${ability.name} attack`,
                    undefined,
                    undefined,
                    false,
                    { rollKind: "attack" }
                  )
                }
              >
                <RollMark /> Attack {signed(ability.attack.bonus)}
              </button>
            ) : null}
            {ability.damage.map((damage) => (
              <button
                key={damage.label}
                type="button"
                className="pb-small-button"
                aria-label={`Roll ${ability.name} ${damage.label}`}
                onClick={() =>
                  postRoll(
                    damage.formula,
                    `${ability.name} ${damage.label}`,
                    null,
                    undefined,
                    false,
                    damageRollMeta(damage.type)
                  )
                }
              >
                <RollMark /> {damage.label}
              </button>
            ))}
          </div>
          {ability.notes.length ? (
            <ul className="pb-class-action-notes">
              {ability.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    );
  };

  const renderActionRow = (action: ActionRef) => {
    const checks = sheetActionChecks(action, derived);
    const favorite = buildActionFavorite(action, checks);
    return (
      <div className="pb-action-row" key={action.id}>
        <Link className="pb-action-main" to={`/library/action/${action.id}`}>
          <ActionCost actions={action.actions} actionType={action.actionType} />
          <span className="pb-action-copy">
            <strong>{action.name}</strong>
            <em>{[titleCase(action.category), ...action.traits.slice(0, 3)].join(" · ")}</em>
          </span>
        </Link>
        {checks.length ? (
          <div className="pb-action-rolls">
            {favorite ? (
              <FavoriteStarButton
                favorite={favorite}
                active={favoriteIds.has(favorite.id)}
                disabled={!canEdit}
                onToggle={toggleFavorite}
              />
            ) : null}
            {checks.map((check) => (
              <button
                key={check.skill}
                type="button"
                className="pb-small-button pb-action-roll"
                aria-label={`Roll ${action.name} ${check.name} check`}
                title={`Roll ${check.name} for ${action.name}${
                  check.modifier ? ` (${signed(check.modifier)})` : ""
                }`}
                onClick={() => postRoll(check.formula, check.label)}
              >
                <RollMark /> {check.name} {signed(check.totalMod)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  // Play tab: class actions and starred actions sorted into action-cost groups.
  const playGroups = new Map<CostGroupId, { key: string; node: ReactNode }[]>();
  const addToGroup = (group: CostGroupId, key: string, node: ReactNode) => {
    const list = playGroups.get(group) ?? [];
    list.push({ key, node });
    playGroups.set(group, list);
  };
  if (shieldControl) {
    addToGroup(
      "one",
      "raise-shield",
      <div className="pb-action-row pb-shield-action">{shieldControl}</div>
    );
  }
  for (const ability of sheetClassActions) {
    addToGroup(
      costGroupOf(formatActionCost(ability.actionCost)),
      `class-${ability.id}`,
      renderClassAction(ability)
    );
  }
  const starredActions = actions.filter((action) => favoriteIds.has(actionFavoriteId(action.id)));
  for (const action of starredActions) {
    addToGroup(
      costGroupOf(formatActionCost(action.actions, action.actionType)),
      action.id,
      renderActionRow(action)
    );
  }

  const recoveryMedicineRank = medicineRank(derived);
  const recoveryDcs = recoveryDcsForRank(recoveryMedicineRank, recoveryActivity);
  const recoveryHasBattleMedicine = hasRecoveryFeat(derived, "Battle Medicine");
  const hasGraveSpellsFeature = hasGraveSpells(derived);
  const refocusPreview = applyRefocus(draft, derived, {
    destroyThrall: destroyThrall && hasGraveSpellsFeature,
  });
  const canRunRefocus = Boolean(
    canEdit && !saving && !refocusBusy && !combatActive && refocusPreview.ok
  );
  const refocusHint = (() => {
    if (combatActive) {
      return "Refocus is a 10-minute exploration activity. It can't be used during an active encounter; end combat first.";
    }
    if (!refocusPreview.ok) {
      if (refocusPreview.reason === "dead") return "A dead character can't Refocus.";
      if (refocusPreview.reason === "incapacitated") {
        return "A dying or unconscious character can't Refocus.";
      }
      if (refocusPreview.reason === "thrall-unavailable") {
        return "Only a character with Grave Spells can destroy a thrall while Refocusing.";
      }
      if (refocusPreview.reason === "full") return "Focus pool is full.";
      return "This character has no focus pool to Refocus.";
    }
    let hint: string;
    if (refocusPreview.fullRefill) {
      hint =
        refocusPreview.fullRefill === "Bonded Focus"
          ? "Bonded Focus refills your focus pool completely when you Refocus while you have your bonded item in your possession."
          : `${refocusPreview.fullRefill} refills your focus pool completely when you Refocus.`;
    } else if (refocusPreview.bonusSource === "crimson-oath-devotion") {
      hint =
        "Crimson Oath Devotion: you've spent at least 2 Focus Points since your last Refocus, so this restores 2.";
    } else if (refocusPreview.bonusSource === "conflux-wellspring") {
      hint =
        "Conflux Wellspring: you've spent at least 3 Focus Points since your last Refocus, so this restores 3.";
    } else if (refocusPreview.bonusSource === "grave-spells") {
      hint = "Grave Spells: destroying a thrall when you begin Refocusing restores 2 Focus Points.";
    } else if (refocusPreview.restored > 0) {
      hint = "Spend 10 minutes to restore 1 Focus Point, up to your focus pool maximum.";
    } else if (refocusPreview.curseboundReduced) {
      hint = "Focus pool is full, but Refocus still reduces Cursebound by 1.";
    } else {
      hint = "Focus pool is full.";
    }
    if (refocusPreview.curseboundBefore > 0 && !/cursebound/i.test(hint)) {
      hint += " Oracular Curse: Refocus also reduces Cursebound by 1.";
    }
    return hint;
  })();
  const selectedFeatIds = new Set(derived.selectedFeats.map((feat) => feat.id));
  const prerequisiteOverrideByFeat = new Map(
    (derived.prerequisiteOverrides ?? []).map((entry) => [entry.featId, entry])
  );
  const activeItemCategory =
    ITEM_CATEGORIES.find((entry) => entry.id === itemCategory) ?? ITEM_CATEGORIES[0];
  const itemSubcategories = activeItemCategory.subcategories ?? [];
  const itemFiltersActive =
    itemQuery.trim() !== "" ||
    itemCategory !== "all" ||
    itemSubcategory !== "all" ||
    itemLevelFilter !== "all" ||
    itemMagicOnly;
  const kitViewEntry = kitViewItemId
    ? (draft.equipment.find((entry) => entry.itemId === kitViewItemId) ?? null)
    : null;
  const kitViewItem = kitViewEntry ? (context.equipment[kitViewEntry.itemId] ?? null) : null;
  const kitViewContents = kitViewEntry ? remainingKitContents(kitViewEntry, kitViewItem) : null;

  const takeKitItem = async (path: number[]) => {
    if (!canEdit || !kitViewItemId || kitUnpacking) return;
    const result = takeKitContent(draft, kitViewItemId, path, context.equipment);
    if ("error" in result) {
      toast(result.error, "error");
      return;
    }
    setKitUnpacking(path.join("."));
    const saved = await persist(() => result.draft);
    setKitUnpacking(null);
    if (!saved) return;
    // The unpack action adds item ids that were not previously owned, so the
    // character context must learn their full equipment definitions.
    try {
      const nextDraft = draftRef.current ?? result.draft;
      const contextResult = await api<{ context: CharacterContext }>(
        `/api/characters/${character.id}/context`,
        { method: "POST", body: { draft: nextDraft } }
      );
      setContext(contextResult.context);
      setDerived(computeCharacter(nextDraft, contextResult.context));
    } catch {
      // The inventory entry still exists; a later refresh will fill its details.
    }
    const summary = result.taken
      .slice(0, 3)
      .map((entry) => (entry.quantity > 1 ? `${entry.name} ×${entry.quantity}` : entry.name))
      .join(", ");
    const remaining = result.taken.length - 3;
    toast(
      `Took ${summary}${remaining > 0 ? ` and ${remaining} more` : ""} from ${
        kitViewItem?.name ?? "the kit"
      }.`,
      "success"
    );
  };

  return (
    <div
      ref={sheetRef}
      tabIndex={mode === "overlay" ? -1 : undefined}
      className={
        mode === "overlay"
          ? `pb-sheet-overlay${sheetExpanded ? " is-expanded" : ""}`
          : "pb-sheet-page"
      }
      role={mode === "overlay" ? "dialog" : undefined}
      aria-modal={mode === "overlay" ? true : undefined}
      aria-label={mode === "overlay" ? "Character sheet" : undefined}
      onClickCapture={(event) => {
        const anchor = (event.target as HTMLElement | null)?.closest("a");
        if (!anchor) return;
        const preview = parseCompendiumPreviewHref(anchor.getAttribute("href"));
        const modified =
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
        if (preview) {
          if (modified || anchor.target === "_blank") return;
          event.preventDefault();
          setPreviewPath(preview.path);
          return;
        }
        if (mode !== "overlay" || anchor.target === "_blank") return;
        event.preventDefault();
        window.open(anchor.href, "_blank", "noopener");
      }}
    >
      <header className="pb-topbar">
        <div className="pb-topbar-left">
          {mode === "overlay" && onClose ? (
            <button
              type="button"
              className="pb-icon-button"
              aria-label="Minimize sheet"
              onClick={requestClose}
            >
              <ChevronDown size={18} />
            </button>
          ) : character.campaignId ? (
            <Link
              className="pb-icon-button"
              to={`/campaigns/${character.campaignId}`}
              aria-label="Back to campaign"
            >
              <ArrowLeft size={18} />
            </Link>
          ) : null}
          <span
            className={`pb-save ${saving ? "is-saving" : saveError ? "is-error" : ""}`}
            title={saveError || (detailsDirty ? "Details changes are not saved yet." : undefined)}
          >
            {saving
              ? "Saving…"
              : saveError
                ? "Not saved"
                : detailsDirty
                  ? "Unsaved details"
                  : "Saved"}
          </span>
          {saveError ? (
            <button type="button" className="pb-button" onClick={retrySave}>
              Retry
            </button>
          ) : null}
        </div>
        <div className="pb-topbar-right">
          {mode === "overlay" && onClose ? (
            <>
              <button
                type="button"
                className="pb-button pb-close-sheet"
                aria-label="Close sheet"
                title="Close sheet to see chat, dice roller, and favorites"
                onClick={requestClose}
              >
                <X size={15} /> Close sheet
              </button>
              <button
                type="button"
                className="pb-button pb-compact-button pb-expand-sheet"
                aria-label={sheetExpanded ? "Exit full screen" : "Full screen"}
                title={sheetExpanded ? "Return sheet to sidebar" : "Expand sheet to full screen"}
                onClick={() => setSheetExpanded((current) => !current)}
              >
                {sheetExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{" "}
                {sheetExpanded ? "Exit full screen" : "Full screen"}
              </button>
            </>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              className={`pb-button pb-target-button ${selectedRollTarget ? "is-on" : ""}`}
              title="Optional: attach an active-scene token to attack, damage, and healing rolls. Untargeted rolls stay one click."
              disabled={targetPickerLoading}
              onClick={() => void openRollTargetPicker()}
            >
              <Crosshair size={14} />{" "}
              {targetPickerLoading
                ? "Loading targets."
                : selectedRollTarget
                  ? `Target: ${selectedRollTarget.name}`
                  : "Target: none"}
            </button>
          ) : null}
          <div className="pb-dc-control">
            <label>
              <span>DC</span>
              <input
                type="number"
                value={sheetDc}
                placeholder="-"
                aria-label="Target DC for sheet rolls"
                onChange={(event) => setSheetDc(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={sheetSecret ? "pb-button is-on" : "pb-button"}
              aria-pressed={sheetSecret}
              title="Send these rolls to the GM only"
              onClick={() => setSheetSecret((current) => !current)}
            >
              Secret
            </button>
          </div>
          <div className="pb-tools-menu" ref={toolsMenuRef}>
            <button
              type="button"
              className="pb-button pb-tools-toggle"
              aria-label="More sheet tools"
              title="Print, show the math, long rest"
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((open) => !open)}
            >
              <MoreHorizontal size={15} />
            </button>
            {toolsOpen ? (
              <div className="pb-tools-popover" role="menu" aria-label="Sheet tools">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setToolsOpen(false);
                    setMathOpen(true);
                  }}
                >
                  <Calculator size={14} /> Show the math
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsOpen(false);
                      setRestOpen(true);
                    }}
                  >
                    <Moon size={14} /> Long rest
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setToolsOpen(false);
                    window.print();
                  }}
                >
                  <Printer size={14} /> Print
                </button>
              </div>
            ) : null}
          </div>
          {canEdit ? (
            <button
              type="button"
              className="pb-button is-primary pb-compact-button"
              aria-label="Edit build"
              title="Edit build"
              onClick={() => setBuilderOpen(true)}
            >
              <Pencil size={14} /> Edit build
            </button>
          ) : null}
        </div>
      </header>

      <section className="pb-band" aria-label="Vitals">
        <div className="pb-band-who">
          <span className="pb-portrait" aria-hidden="true">
            {draft.portraitUrl ? <img src={draft.portraitUrl} alt="" /> : nameInitials(draft.name)}
          </span>
          <div className="pb-band-name">
            <h1>{draft.name}</h1>
            <span>
              {classData?.name ?? "Unfinished"} {draft.level}
              {context.ancestry ? ` · ${context.ancestry.name}` : ""}
              {context.background ? ` · ${context.background.name}` : ""}
            </span>
          </div>
        </div>

        <div className="pb-band-ac" title={`Armor Class ${derived.ac}`}>
          <svg viewBox="0 0 62 68" aria-hidden="true">
            <path d="M31 2 58 11v20c0 18-12 30-27 35C16 61 4 49 4 31V11Z" />
          </svg>
          <strong>{derived.ac}</strong>
          <span>AC</span>
        </div>

        <div className="pb-band-hp">
          <div className="pb-band-hp-head">
            <span className="pb-band-label">
              <Heart size={12} /> HP
            </span>
            <strong>
              {derived.currentHp} <em>/ {derived.maxHp}</em>
            </strong>
            {draft.play.tempHp ? (
              <span className="pb-band-temp">+{draft.play.tempHp} temp</span>
            ) : null}
            <div className="pb-hp-controls">
              <button
                type="button"
                onClick={() => changeHp(derived.currentHp - 5)}
                disabled={!canEdit}
              >
                −5
              </button>
              <button
                type="button"
                onClick={() => changeHp(derived.currentHp - 1)}
                aria-label="Decrease hit points"
                disabled={!canEdit}
              >
                <Minus size={12} />
              </button>
              <input
                ref={hpInputRef}
                type="number"
                aria-label="Current hit points"
                value={hpInput}
                disabled={!canEdit}
                onChange={(event) => setHpInput(event.target.value)}
                onBlur={() => {
                  if (!hpInput.trim()) {
                    setHpInput(String(derived.currentHp));
                    return;
                  }
                  changeHp(Number(hpInput) || 0);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <button
                type="button"
                onClick={() => changeHp(derived.currentHp + 1)}
                aria-label="Increase hit points"
                disabled={!canEdit}
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                onClick={() => changeHp(derived.currentHp + 5)}
                disabled={!canEdit}
              >
                +5
              </button>
            </div>
          </div>
          <div className="pb-hp-bar">
            <span style={{ width: `${hpPercent}%` }} />
          </div>
          <div className="pb-band-status">
            <span className="pb-band-label">Hero</span>
            <div className="pb-pips">
              {[0, 1, 2].map((index) => (
                <button
                  key={index}
                  type="button"
                  className={draft.play.heroPoints > index ? "is-on" : ""}
                  aria-label={
                    draft.play.heroPoints === index + 1
                      ? `Hero point ${index + 1} of 3 (spend: set to ${index})`
                      : `Hero point ${index + 1} of 3 (set to ${index + 1})`
                  }
                  aria-pressed={draft.play.heroPoints > index}
                  disabled={!canEdit}
                  onClick={() =>
                    void persist((currentDraft) => ({
                      ...currentDraft,
                      play: {
                        ...currentDraft.play,
                        heroPoints: currentDraft.play.heroPoints === index + 1 ? index : index + 1,
                      },
                    }))
                  }
                />
              ))}
            </div>
            {derived.conditionEffects.dying > 0 && draft.play.heroPoints > 0 ? (
              <button
                type="button"
                className="pb-small-button"
                title="Spend all remaining Hero Points to lose the dying condition"
                onClick={() => void spendHeroicRecovery()}
              >
                Heroic Recovery
              </button>
            ) : null}
            {derived.focusPointsMax > 0 ? (
              <span className="pb-band-focus">
                Focus {draft.play.focusPoints}/{derived.focusPointsMax}
              </span>
            ) : null}
            <div className="pb-condition-summary">
              {activeConditions.slice(0, 3).map((condition, index) => (
                <Tag tone="red" key={`${condition}-${index}`}>
                  {condition}
                </Tag>
              ))}
              {activeConditions.length > 3 ? (
                <span className="tiny muted">+{activeConditions.length - 3} more</span>
              ) : null}
              <button type="button" className="pb-small-button" onClick={() => setTab("status")}>
                {activeConditions.length ? `Conditions (${activeConditions.length})` : "Conditions"}
              </button>
            </div>
          </div>
        </div>

        <div className="pb-band-stats">
          {(["fortitude", "reflex", "will"] as SaveKey[]).map((save) => {
            const favorite = buildSaveFavorite(save, derived);
            return (
              <div className="pb-plaque" key={save}>
                <button
                  type="button"
                  className="pb-plaque-roll"
                  aria-label={`Roll ${SAVE_LABELS[save]} save`}
                  title={`${RANK_NAMES[derived.prof[save]]} · roll ${SAVE_LABELS[save]}`}
                  onClick={() =>
                    postRoll(
                      `1d20${signed(derived.saves[save])}`,
                      `${SAVE_LABELS[save]} save`,
                      targetDc,
                      sheetSecret,
                      derived.saveUpgrades[save]
                    )
                  }
                >
                  <span data-short={SAVE_SHORT[save]}>{SAVE_LABELS[save]}</span>
                  <strong>
                    {signed(derived.saves[save])} <RollMark size={11} />
                  </strong>
                </button>
                <FavoriteStarButton
                  favorite={favorite}
                  active={favoriteIds.has(favorite.id)}
                  disabled={!canEdit}
                  onToggle={toggleFavorite}
                />
              </div>
            );
          })}
          <div className="pb-plaque">
            <button
              type="button"
              className="pb-plaque-roll"
              aria-label="Roll Perception"
              onClick={() => postRoll(`1d20${signed(derived.perception)}`, "Perception")}
            >
              <span data-short="Perc">Perception</span>
              <strong>
                {signed(derived.perception)} <RollMark size={11} />
              </strong>
            </button>
            {(() => {
              const favorite = buildPerceptionFavorite(derived);
              return (
                <FavoriteStarButton
                  favorite={favorite}
                  active={favoriteIds.has(favorite.id)}
                  disabled={!canEdit}
                  onToggle={toggleFavorite}
                />
              );
            })()}
          </div>
          <div className="pb-plaque">
            <button
              type="button"
              className="pb-plaque-roll"
              aria-label="Roll Initiative"
              onClick={() => postRoll(`1d20${signed(derived.initiative)}`, "Initiative")}
            >
              <span data-short="Init">Initiative</span>
              <strong>
                {signed(derived.initiative)} <RollMark size={11} />
              </strong>
            </button>
            {(() => {
              const favorite = buildInitiativeFavorite(derived);
              return (
                <FavoriteStarButton
                  favorite={favorite}
                  active={favoriteIds.has(favorite.id)}
                  disabled={!canEdit}
                  onToggle={toggleFavorite}
                />
              );
            })()}
          </div>
          <div className="pb-plaque is-static">
            <span>Speed</span>
            <strong>{derived.speed} ft.</strong>
          </div>
          <div className="pb-plaque is-static">
            <span>Class DC</span>
            <strong>{derived.classDc}</strong>
          </div>
        </div>
      </section>

      <div className="pb-layout">
        <aside className="pb-center" aria-label="Attributes and skills">
          <div className="pb-abilities">
            {(Object.keys(ABILITY_LABELS) as AbilityKey[]).map((ability) => {
              // Conditions such as Frightened, Enfeebled, and Clumsy apply to ability checks too.
              const checkMod =
                derived.abilityMods[ability] + derived.conditionEffects.checks[ability];
              return (
                <button
                  key={ability}
                  type="button"
                  className="pb-ability"
                  title={`Roll a ${ABILITY_LABELS[ability]} check`}
                  aria-label={`Roll a ${ABILITY_LABELS[ability]} check`}
                  onClick={() =>
                    postRoll(`1d20${signed(checkMod)}`, `${ABILITY_LABELS[ability]} check`)
                  }
                >
                  <em>{ABILITY_LABELS[ability]}</em>
                  <strong>{signed(checkMod)}</strong>
                  <RollMark size={10} />
                </button>
              );
            })}
          </div>

          <div className="pb-skills">
            <div className="pb-skills-head">
              <h2>Skills</h2>
              <span>Name opens rules · die rolls</span>
            </div>
            <div className="pb-skill-grid">
              {derived.skills.map((skill) => {
                const favorite = buildSkillFavorite(skill);
                return (
                  <div
                    className={`pb-skill-row${skill.rank === 0 ? " is-untrained" : ""}`}
                    key={skill.id}
                  >
                    <Link to={`/rules?tab=basics&q=${encodeURIComponent(skill.name)}`}>
                      <span className={`pb-rank rank-${skill.rank}`}>
                        {RANK_LABELS[skill.rank]}
                      </span>
                      <strong>{signed(skill.mod)}</strong>
                      <span>{skill.name}</span>
                      <em>{ABILITY_LABELS[skill.ability]}</em>
                    </Link>
                    <FavoriteStarButton
                      favorite={favorite}
                      active={favoriteIds.has(favorite.id)}
                      disabled={!canEdit}
                      onToggle={toggleFavorite}
                    />
                    <button
                      type="button"
                      className="pb-skill-roll"
                      aria-label={`Roll ${skill.name}`}
                      onClick={() => postRoll(`1d20${signed(skill.mod)}`, skill.name)}
                    >
                      <Dices size={13} />
                    </button>
                  </div>
                );
              })}
              {derived.lore.map((lore) => {
                const favorite = buildLoreFavorite(lore);
                return (
                  <div
                    className={`pb-skill-row${lore.rank === 0 ? " is-untrained" : ""}`}
                    key={lore.name}
                  >
                    <Link to={`/rules?tab=basics&q=${encodeURIComponent(lore.name)}`}>
                      <span className={`pb-rank rank-${lore.rank}`}>{RANK_LABELS[lore.rank]}</span>
                      <strong>{signed(lore.mod)}</strong>
                      <span>{lore.name}</span>
                      <em>Lore</em>
                    </Link>
                    <FavoriteStarButton
                      favorite={favorite}
                      active={favoriteIds.has(favorite.id)}
                      disabled={!canEdit}
                      onToggle={toggleFavorite}
                    />
                    <button
                      type="button"
                      className="pb-skill-roll"
                      aria-label={`Roll ${lore.name}`}
                      onClick={() => postRoll(`1d20${signed(lore.mod)}`, lore.name)}
                    >
                      <Dices size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {remember.length ? (
            <details className="pb-remember-fold">
              <summary>
                Remember ({remember.length})<span> · effects not fully automated</span>
              </summary>
              <RememberRail items={remember} />
            </details>
          ) : null}
        </aside>

        <section className="pb-panel">
          <nav className="pb-tabs" aria-label="Character sheet sections">
            {visibleTabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={tab === entry.id ? "is-active" : ""}
                aria-current={tab === entry.id ? "true" : undefined}
                onClick={() => setTab(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </nav>

          <div className="pb-tab-body">
            {preparationsPending ? (
              <div className="pb-prep-banner" data-testid="prep-pending-banner">
                <BookOpen size={18} />
                <div className="grow">
                  <strong>Spell preparations pending</strong>
                  <span>
                    Long rest complete. Choose the spells and cantrips you have prepared today.
                  </span>
                </div>
                {canEdit ? (
                  <button
                    type="button"
                    className="pb-small-button is-primary"
                    onClick={() => setPrepOpen(true)}
                  >
                    Prepare today&apos;s spells
                  </button>
                ) : null}
              </div>
            ) : null}

            {tab === "overview" && favorites.length ? (
              <section className="pb-starred" aria-label="Starred rolls">
                <h3 className="pb-cost-head">
                  <span className="pb-cost-glyph" aria-hidden="true">
                    ★
                  </span>
                  Starred
                  <em>Also on the table&apos;s quick-roll bar</em>
                </h3>
                <div className="pb-starred-list">
                  {favorites.map((favorite) => (
                    <div className="pb-starred-item" key={favorite.id} title={favorite.detail}>
                      <span className="pb-starred-name">
                        {favorite.actionCost || favorite.kind === "weapon" ? (
                          <ActionCost label={favorite.actionCost ?? "1 action"} />
                        ) : null}
                        {favorite.name}
                      </span>
                      {favorite.rolls.map((roll, index) => (
                        <button
                          key={`${roll.label}-${roll.formula}-${index}`}
                          type="button"
                          className="pb-small-button"
                          disabled={!canEdit}
                          aria-label={`Roll ${roll.label}`}
                          title={`Roll ${roll.label} (${roll.formula})`}
                          onClick={() =>
                            postRoll(
                              roll.formula,
                              roll.label,
                              targetDc,
                              sheetSecret,
                              roll.upgradeSuccess ?? false,
                              favoriteRollMeta(roll)
                            )
                          }
                        >
                          <RollMark size={11} />
                          {favorite.rolls.length > 1 ? roll.shortLabel : roll.formula}
                        </button>
                      ))}
                      {canEdit ? (
                        <button
                          type="button"
                          className="pb-starred-remove"
                          aria-label={`Unstar ${favorite.name}`}
                          title={`Unstar ${favorite.name}`}
                          onClick={() => toggleFavorite(favorite)}
                        >
                          <X size={11} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {tab === "overview" ? (
              <h3 className="pb-cost-head">
                <span className="pb-cost-glyph" aria-hidden="true">
                  ◆
                </span>
                Strikes
                <em>Multiple attack penalty: 2nd −5 · 3rd −10 (agile −4 · −8)</em>
              </h3>
            ) : null}
            {tab === "overview" ? (
              <div className="pb-list">
                {derived.attacks.length ? (
                  derived.attacks.map((attack) => {
                    const favorite = buildWeaponFavorite(attack);
                    return (
                      <div className="pb-weapon-row" key={attack.id}>
                        <div className="pb-weapon-name">
                          <div className="pb-item-title">
                            <Link to={weaponNameHref(attack.sourceItemId, attack.name)}>
                              <strong>{attack.name}</strong>
                            </Link>
                            <ActionCost actions={1} />
                          </div>
                          <span>
                            {signed(attack.attackBonus)} to hit · {attack.damageFormula}{" "}
                            {attack.damageType}
                            {attack.twoHandDamageFormula
                              ? ` · Two-handed ${attack.twoHandDamageFormula}`
                              : ""}
                          </span>
                          <span className="pb-tags">
                            {attack.traits.slice(0, 4).map((trait) => (
                              <Tag key={trait}>{titleCase(trait)}</Tag>
                            ))}
                            {attack.extraDamage?.map((extra, index) => (
                              <Tag key={`${extra.label}:${index}`}>
                                {extra.formula} {extra.type}
                              </Tag>
                            ))}
                          </span>
                        </div>
                        <div className="pb-row-actions">
                          <FavoriteStarButton
                            favorite={favorite}
                            active={favoriteIds.has(favorite.id)}
                            disabled={!canEdit}
                            onToggle={toggleFavorite}
                          />
                          {attack.ranged &&
                          attack.ammoKind &&
                          !attack.consumesSource &&
                          ammoEntries.length ? (
                            <select
                              className="pb-cast-select"
                              aria-label={`Ammunition for ${attack.name}`}
                              title="Each attack consumes 1 ammunition. Bundle pricing is manual."
                              value={ammoIdFor(attack)}
                              onChange={(event) =>
                                setAmmoChoices((current) => ({
                                  ...current,
                                  [attack.id]: event.target.value,
                                }))
                              }
                            >
                              <option value="">Manual / no ammo</option>
                              {ammoEntries.map(({ entry, item, kind }) => (
                                <option key={entry.itemId} value={entry.itemId}>
                                  {item.name} ({entry.quantity}){kind ? ` · ${kind}` : ""}
                                </option>
                              ))}
                            </select>
                          ) : null}
                          <button
                            type="button"
                            className="pb-die-button"
                            aria-label={
                              attack.consumesSource
                                ? `Throw ${attack.name}`
                                : `Roll ${attack.name} attack`
                            }
                            title={
                              attack.consumesSource
                                ? "Throw one bomb; its quantity is consumed."
                                : attack.ranged && !ammoEntries.length
                                  ? "No ammunition is tracked; resolve ammo manually."
                                  : undefined
                            }
                            onClick={() =>
                              void rollWeaponAttack(
                                attack,
                                attack.attackFormula,
                                attack.consumesSource
                                  ? `${attack.name} throw`
                                  : `${attack.name} attack`,
                                ammoIdFor(attack) || null
                              )
                            }
                          >
                            <Dices size={14} />{" "}
                            {attack.consumesSource ? "Throw" : signed(attack.attackBonus)}
                          </button>
                          <button
                            type="button"
                            className="pb-small-button"
                            title="Second attack with the multiple attack penalty"
                            aria-label={`${attack.name} second attack ${signed(
                              attack.attackBonus - (attack.traits.includes("agile") ? 4 : 5)
                            )}`}
                            onClick={() =>
                              void rollWeaponAttack(
                                attack,
                                applyAttackPenalty(
                                  attack.attackFormula,
                                  attack.traits.includes("agile") ? 4 : 5
                                ),
                                `${attack.name} attack (2nd)`,
                                ammoIdFor(attack) || null
                              )
                            }
                          >
                            <RollMark /> 2nd{" "}
                            {signed(attack.attackBonus - (attack.traits.includes("agile") ? 4 : 5))}
                          </button>
                          <button
                            type="button"
                            className="pb-small-button"
                            title="Third attack with the multiple attack penalty"
                            aria-label={`${attack.name} third attack ${signed(
                              attack.attackBonus - (attack.traits.includes("agile") ? 8 : 10)
                            )}`}
                            onClick={() =>
                              void rollWeaponAttack(
                                attack,
                                applyAttackPenalty(
                                  attack.attackFormula,
                                  attack.traits.includes("agile") ? 8 : 10
                                ),
                                `${attack.name} attack (3rd)`,
                                ammoIdFor(attack) || null
                              )
                            }
                          >
                            <RollMark /> 3rd{" "}
                            {signed(
                              attack.attackBonus - (attack.traits.includes("agile") ? 8 : 10)
                            )}
                          </button>
                          <button
                            type="button"
                            className="pb-small-button"
                            onClick={() =>
                              postRoll(
                                attack.damageFormula,
                                `${attack.name} damage`,
                                null,
                                undefined,
                                false,
                                damageRollMeta(
                                  attack.damageType,
                                  attack.traits.includes("nonlethal") ? { nonlethal: true } : {}
                                )
                              )
                            }
                          >
                            <RollMark /> {attack.damageFormula} {attack.damageType}
                          </button>
                          {attack.twoHandDamageFormula ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              title="Two-handed damage (requires wielding the weapon with two hands)"
                              onClick={() =>
                                postRoll(
                                  attack.twoHandDamageFormula!,
                                  `${attack.name} two-handed damage`,
                                  null,
                                  undefined,
                                  false,
                                  damageRollMeta(
                                    attack.damageType,
                                    attack.traits.includes("nonlethal") ? { nonlethal: true } : {}
                                  )
                                )
                              }
                            >
                              <RollMark /> 2H {attack.twoHandDamageFormula} {attack.damageType}
                            </button>
                          ) : null}
                          {attack.criticalFormula ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              aria-label={`Roll ${attack.name} critical damage`}
                              title="Critical damage (deadly/fatal included; roll extra damage separately)"
                              onClick={() =>
                                postRoll(
                                  attack.criticalFormula!,
                                  `${attack.name} critical damage`,
                                  null,
                                  undefined,
                                  false,
                                  damageRollMeta(attack.damageType, {
                                    critical: true,
                                    ...(attack.traits.includes("nonlethal")
                                      ? { nonlethal: true }
                                      : {}),
                                  })
                                )
                              }
                            >
                              <RollMark /> Crit {attack.criticalFormula} {attack.damageType}
                            </button>
                          ) : null}
                          {attack.extraDamage?.map((extra, index) => (
                            <button
                              key={`${extra.label}:${index}`}
                              type="button"
                              className="pb-small-button"
                              aria-label={`Roll ${attack.name} ${extra.label}`}
                              title={`${extra.label} (${extra.type})`}
                              onClick={() =>
                                postRoll(
                                  extra.formula,
                                  `${attack.name} ${extra.label} (${extra.type})`,
                                  null,
                                  undefined,
                                  false,
                                  damageRollMeta(extra.type)
                                )
                              }
                            >
                              <RollMark /> +{extra.formula} {extra.type}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="pb-empty">No weapons or unarmed attacks are recorded yet.</p>
                )}
              </div>
            ) : null}
            {tab === "overview" ? (
              <div className="pb-cost-groups">
                {COST_GROUPS.filter((group) => playGroups.get(group.id)?.length).map((group) => (
                  <section
                    className="pb-cost-group"
                    key={group.id}
                    aria-label={`${group.label} actions`}
                  >
                    <h3 className="pb-cost-head">
                      {group.glyph ? (
                        <span className="pb-cost-glyph" aria-hidden="true">
                          {group.glyph}
                        </span>
                      ) : null}
                      {group.label}
                    </h3>
                    <div className="pb-action-list">
                      {playGroups.get(group.id)!.map((entry) => (
                        <div className="pb-cost-entry" key={entry.key}>
                          {entry.node}
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
                {!starredActions.length ? (
                  <p className="pb-hint pb-cost-hint">
                    Star actions in <strong>Browse actions</strong> below, such as Demoralize or
                    Trip, to keep them in these groups.
                  </p>
                ) : null}
              </div>
            ) : null}

            {tab === "overview" ? (
              <details className="pb-defense-fold">
                <summary>
                  <Shield size={14} /> Defenses
                  <span>
                    {derived.shield ? `${derived.shield.name} · ` : ""}Bulk {derived.bulk.total} /{" "}
                    {derived.bulk.capacity}
                  </span>
                </summary>
                <p className="pb-hint">
                  Reflex alternatives: {signed(derived.reflexAlternates.vsDamagingEffect)} vs
                  damaging effects (Bulwark); {signed(derived.reflexAlternates.vsAreaEffect)} vs
                  area effects (cover +{derived.reflexAlternates.coverBonus});{" "}
                  {signed(derived.reflexAlternates.vsDamagingAreaEffect)} vs damaging area effects.
                </p>
                {derived.shield ? (
                  <div className="pb-callout">
                    <Shield size={16} />
                    <span>
                      {derived.shield.name} · Hardness {derived.shield.hardness} · HP{" "}
                      {derived.shield.hp} · BT {derived.shield.brokenThreshold}
                    </span>
                  </div>
                ) : null}
              </details>
            ) : null}

            {tab === "gear" ? (
              <div className="pb-stack">
                <div className="pb-purse">
                  <div className="pb-purse-head">
                    <span className="pb-purse-title">Purse</span>
                    {canEdit && !purseEditing ? (
                      <button type="button" className="pb-small-button" onClick={startPurseEdit}>
                        Edit money
                      </button>
                    ) : null}
                  </div>
                  <div className={`pb-currency ${purseEditing ? "is-editing" : ""}`}>
                    {(["gp", "sp", "cp"] as const).map((coin) => (
                      <div key={coin}>
                        <span>{coin.toUpperCase()}</span>
                        {purseEditing ? (
                          <Input
                            className="pb-coin-input"
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            aria-label={`${COIN_LABELS[coin]} coins`}
                            value={purseDraft[coin]}
                            disabled={purseSaving}
                            onChange={(event) =>
                              setPurseDraft((current) => ({
                                ...current,
                                [coin]: event.target.value,
                              }))
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void savePurse();
                              } else if (event.key === "Escape") {
                                event.preventDefault();
                                cancelPurseEdit();
                              }
                            }}
                          />
                        ) : (
                          <strong>{draft.currency[coin]}</strong>
                        )}
                      </div>
                    ))}
                    <div>
                      <span>Total</span>
                      <strong>
                        {formatCp(
                          currencyToCp(
                            purseEditing
                              ? {
                                  gp: parsePurseCoin(purseDraft.gp),
                                  sp: parsePurseCoin(purseDraft.sp),
                                  cp: parsePurseCoin(purseDraft.cp),
                                }
                              : draft.currency
                          )
                        )}
                      </strong>
                    </div>
                  </div>
                  {purseEditing ? (
                    <div className="pb-purse-actions">
                      <span className="tiny muted">
                        {character?.campaignId && character.permissions?.canAdvance === false
                          ? "Saving sends the GM a private chat notice."
                          : "Coins carried on this character."}
                      </span>
                      <button
                        type="button"
                        className="pb-small-button"
                        onClick={cancelPurseEdit}
                        disabled={purseSaving}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="pb-small-button is-primary"
                        onClick={() => void savePurse()}
                        disabled={purseSaving}
                      >
                        {purseSaving ? "Saving…" : "Save money"}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="pb-gear-search">
                  <div
                    className="pb-filter-row pb-category-row"
                    role="group"
                    aria-label="Item categories"
                  >
                    {ITEM_CATEGORIES.map((category) => (
                      <button
                        key={category.id}
                        type="button"
                        className={itemCategory === category.id ? "is-active" : ""}
                        aria-pressed={itemCategory === category.id}
                        onClick={() => {
                          setItemCategory(category.id);
                          setItemSubcategory("all");
                          setItemLimit(30);
                        }}
                      >
                        {ITEM_CATEGORY_LABELS[category.id]}
                      </button>
                    ))}
                  </div>
                  <div className="pb-search-row">
                    <Search size={14} />
                    <input
                      value={itemQuery}
                      onChange={(event) => {
                        setItemQuery(event.target.value);
                        setItemLimit(30);
                      }}
                      placeholder="Search the item database"
                      aria-label="Search the item database"
                    />
                    {itemLoading ? <span className="pb-loading-dot" /> : null}
                  </div>
                  {itemSubcategories.length ? (
                    <div
                      className="pb-filter-row pb-subcategory-row"
                      role="group"
                      aria-label="Item subcategories"
                    >
                      {itemSubcategories.map((subcategory) => (
                        <button
                          key={subcategory.id}
                          type="button"
                          className={itemSubcategory === subcategory.id ? "is-active" : ""}
                          aria-pressed={itemSubcategory === subcategory.id}
                          onClick={() => {
                            setItemSubcategory(subcategory.id);
                            setItemLimit(30);
                          }}
                        >
                          {subcategory.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="pb-item-filter-row">
                    <select
                      className="pb-gear-filter-select"
                      value={itemLevelFilter}
                      aria-label="Item level"
                      onChange={(event) => {
                        setItemLevelFilter(event.target.value);
                        setItemLimit(30);
                      }}
                    >
                      {ITEM_LEVEL_FILTERS.map((level) => (
                        <option key={level.id} value={level.id}>
                          {level.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`pb-filter-chip ${itemMagicOnly ? "is-active" : ""}`}
                      aria-pressed={itemMagicOnly}
                      title="Show only items with the magical trait"
                      onClick={() => {
                        setItemMagicOnly((current) => !current);
                        setItemLimit(30);
                      }}
                    >
                      Magic only
                    </button>
                    {itemFiltersActive ? (
                      <button
                        type="button"
                        className="pb-filter-chip"
                        aria-label="Reset item filters"
                        onClick={() => {
                          setItemQuery("");
                          setItemCategory("all");
                          setItemSubcategory("all");
                          setItemLevelFilter("all");
                          setItemMagicOnly(false);
                          setItemLimit(30);
                        }}
                      >
                        Reset
                      </button>
                    ) : null}
                    <span className="pb-item-count" role="status">
                      {itemLoading
                        ? "Searching…"
                        : `${itemTotal.toLocaleString()} item${itemTotal === 1 ? "" : "s"}`}
                    </span>
                  </div>
                  {itemError ? <p className="pb-error-text">{itemError}</p> : null}
                  <div className="pb-item-results">
                    {itemResults.map((item) => {
                      const quantity = Math.max(
                        1,
                        Math.round(Number(itemQuantities[item.id] ?? "1") || 1)
                      );
                      const costCp = Math.max(0, Math.round(item.price.cpTotal)) * quantity;
                      const purseCp = currencyToCp(draft.currency);
                      const canAfford = item.price.cpTotal > 0 && costCp <= purseCp;
                      return (
                        <div className="pb-item-row" key={item.id}>
                          <Link to={`/library/equipment/${item.id}`} className="pb-item-name">
                            <strong>{item.name}</strong>
                            <span>
                              {equipmentTypeLabel(item)} · Level {item.level} ·{" "}
                              {formatCp(item.price.cpTotal)} ·{" "}
                              {item.remaster ? "Remastered" : "Legacy"}
                              {quantity > 1 ? ` · ${formatCp(costCp)} total` : ""}
                            </span>
                          </Link>
                          <input
                            className="pb-qty"
                            type="number"
                            min={1}
                            max={item.type === "kit" ? 1 : 99}
                            aria-label={`Quantity for ${item.name}`}
                            value={itemQuantities[item.id] ?? "1"}
                            onChange={(event) =>
                              setItemQuantities((current) => ({
                                ...current,
                                [item.id]: event.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="pb-small-button is-primary"
                            disabled={!canEdit || itemBusy === item.id || !canAfford}
                            title={
                              item.price.cpTotal <= 0
                                ? "This item has no purchase price."
                                : !canAfford
                                  ? `Not enough coins — ${formatCp(costCp)} needed.`
                                  : undefined
                            }
                            onClick={() => void buyItem(item, "buy")}
                          >
                            Buy
                          </button>
                          {canEdit ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={itemBusy === item.id}
                              title="Add without paying (notifies the GM)"
                              onClick={() => void buyItem(item, "grant")}
                            >
                              Grant
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                    {!itemResults.length && !itemLoading ? (
                      <p className="pb-empty">
                        {itemFiltersActive
                          ? "No items match those filters."
                          : "No items available."}
                      </p>
                    ) : null}
                  </div>
                  {!itemLoading && itemResults.length < itemTotal && itemLimit < 200 ? (
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() => setItemLimit((current) => Math.min(200, current + 30))}
                    >
                      Show {Math.min(30, itemTotal - itemResults.length)} more
                    </button>
                  ) : null}
                  {itemResults.length < itemTotal ? (
                    <p className="pb-hint">
                      Showing {itemResults.length.toLocaleString()} of {itemTotal.toLocaleString()}.
                      Refine the category or search to narrow it down.
                    </p>
                  ) : null}
                  <p className="pb-hint">
                    Grant adds an item without charging coins; a player&apos;s grant sends the GM a
                    private chat notice.
                  </p>
                </div>

                <div className="pb-inventory">
                  <div className="pb-inventory-head">
                    <h3>Inventory</h3>
                    <div className="pb-inventory-head-actions">
                      <span>
                        {draft.equipment.length} item{draft.equipment.length === 1 ? "" : "s"}
                      </span>
                      {canEdit ? (
                        <button
                          type="button"
                          className="pb-small-button"
                          aria-label="Add custom item"
                          onClick={() => setCustomItemOpen(true)}
                        >
                          <Plus size={12} /> Custom
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="pb-hint">
                    The +/- controls adjust inventory manually and do not charge coins. Use the gear
                    browser to buy items at their listed price.
                  </p>
                  {inventoryGroups.length ? (
                    inventoryGroups.map((group) => (
                      <section
                        className="pb-inventory-group"
                        key={group.id}
                        aria-label={group.label}
                      >
                        <h4>
                          {group.label} <span>{group.entries.length}</span>
                        </h4>
                        {group.entries.map((entry) => {
                          const item = context.equipment[entry.itemId] ?? null;
                          const custom = entry.itemId.startsWith("custom:")
                            ? (customItemsById.get(entry.itemId) ?? null)
                            : null;
                          const displayName = custom?.name ?? item?.name ?? entry.itemId;
                          const isKit = item?.type === "kit";
                          const scrollRank = item ? scrollSpellRank(item) : null;
                          const wandRank = item ? wandSpellRank(item) : null;
                          const flexibleRank = item ? flexibleWandRank(item) : null;
                          const useInfo = item ? itemUseInfo(item) : null;
                          const poisonItem = Boolean(
                            item?.traits?.some((trait) => trait.toLowerCase() === "poison")
                          );
                          const attachedRuneValueCp = (entry.runes ?? []).reduce(
                            (sum, runeId) => sum + (context.equipment[runeId]?.price.cpTotal ?? 0),
                            0
                          );
                          const saleUnitCp = (item?.price.cpTotal ?? 0) + attachedRuneValueCp;
                          const staffEntries = item
                            ? staffSpells(item, spellsByName.keys(), spellRankByName).flatMap(
                                (staffSpell) => {
                                  const spell = spellsByName.get(staffSpell.name.toLowerCase());
                                  return spell ? [{ spell, rank: staffSpell.rank }] : [];
                                }
                              )
                            : [];
                          const staffMax = Math.max(0, Math.round(entry.usesMax ?? 0));
                          const staffRemaining = Math.max(
                            0,
                            staffMax - Math.max(0, Math.round(entry.usesUsed ?? 0))
                          );
                          const wandMax = Math.max(1, Math.round(entry.usesMax ?? 1));
                          const wandUsed = Math.max(0, Math.round(entry.usesUsed ?? 0)) >= wandMax;
                          const itemCasterTraditions: string[] = [
                            ...new Set(
                              [
                                derived?.casterTradition,
                                derived?.multiclassCaster?.tradition,
                              ].filter((tradition): tradition is NonNullable<typeof tradition> =>
                                Boolean(tradition)
                              )
                            ),
                          ];
                          const itemSpellOnList = (spell: Spell) =>
                            spell.traditions.length === 0 ||
                            spell.traditions.some((tradition) =>
                              itemCasterTraditions.includes(tradition)
                            );
                          const staffPreparable = staffEntries.some(({ spell }) =>
                            itemSpellOnList(spell)
                          );
                          // A spellcasting archetype's own DC and tradition are
                          // enough to activate scrolls, wands, and staves.
                          const canCastItem =
                            itemCasterTraditions.length > 0 &&
                            (derived?.spellDc != null ||
                              derived?.multiclassCaster?.spellDc != null);
                          const fixedWand = item ? specificWandSpell(item) : null;
                          const fixedWandSpell = fixedWand
                            ? (spellsByName.get(fixedWand.name.toLowerCase()) ?? null)
                            : null;
                          const fixedWandRank =
                            fixedWand && fixedWandSpell
                              ? (fixedWand.rank ?? fixedWandSpell.rank)
                              : null;
                          const fixedWandCastable =
                            Boolean(fixedWandSpell && fixedWandRank && canCastItem) &&
                            Boolean(fixedWandSpell && itemSpellOnList(fixedWandSpell));
                          return (
                            <div className="pb-inventory-row" key={entry.itemId}>
                              {custom ? (
                                <button
                                  type="button"
                                  className="pb-inventory-link"
                                  onClick={() => setCustomItemView(custom)}
                                >
                                  <Package size={13} />
                                  <strong>{custom.name}</strong>
                                  <span>×{entry.quantity}</span>
                                </button>
                              ) : entry.itemId.startsWith("custom:") ? (
                                <div className="pb-inventory-link">
                                  <Package size={13} />
                                  <strong>{item?.name ?? entry.itemId}</strong>
                                  <span>×{entry.quantity}</span>
                                </div>
                              ) : (
                                <Link to={`/library/equipment/${entry.itemId}`}>
                                  <Package size={13} />
                                  <strong>{item?.name ?? entry.itemId}</strong>
                                  <span>×{entry.quantity}</span>
                                </Link>
                              )}
                              <div className="pb-row-actions">
                                {item?.contents?.length ? (
                                  <button
                                    type="button"
                                    className="pb-small-button"
                                    onClick={() => setKitViewItemId(entry.itemId)}
                                  >
                                    Contents
                                  </button>
                                ) : null}
                                <div
                                  className="pb-item-quantity"
                                  role="group"
                                  aria-label={`Quantity for ${displayName}`}
                                >
                                  <button
                                    type="button"
                                    className="pb-small-button"
                                    disabled={!canEdit || entry.quantity <= 1 || isKit}
                                    aria-label="Decrease quantity"
                                    title={
                                      isKit
                                        ? "Kits are unpacked from the Contents panel."
                                        : `Decrease ${displayName} quantity (manual adjustment)`
                                    }
                                    onClick={() =>
                                      void changeItemQuantity(entry.itemId, entry.quantity - 1)
                                    }
                                  >
                                    <Minus size={11} />
                                  </button>
                                  <span className="pb-item-quantity-value">{entry.quantity}</span>
                                  <button
                                    type="button"
                                    className="pb-small-button"
                                    disabled={!canEdit || isKit}
                                    aria-label="Increase quantity"
                                    title={
                                      isKit
                                        ? "Kits are unpacked from the Contents panel."
                                        : `Increase ${displayName} quantity (manual adjustment; no coin cost)`
                                    }
                                    onClick={() =>
                                      void changeItemQuantity(entry.itemId, entry.quantity + 1)
                                    }
                                  >
                                    <Plus size={11} />
                                  </button>
                                </div>
                                {character.campaignId ? (
                                  <button
                                    type="button"
                                    className="pb-small-button"
                                    disabled={!canEdit}
                                    title="Give this item to another character in the campaign"
                                    onClick={() => void openGive(entry)}
                                  >
                                    Give
                                  </button>
                                ) : null}
                                {custom ? (
                                  <button
                                    type="button"
                                    className="pb-small-button"
                                    disabled={!canEdit}
                                    title="Remove this custom item from the inventory"
                                    onClick={() => void removeCustomItem(custom.id)}
                                  >
                                    Remove
                                  </button>
                                ) : (
                                  <>
                                    {item && scrollRank && canCastItem ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit}
                                        aria-label={`Cast spell from ${item.name}`}
                                        onClick={() =>
                                          setItemCast({
                                            item,
                                            rank: scrollRank,
                                            kind: "scroll",
                                          })
                                        }
                                      >
                                        Cast scroll
                                      </button>
                                    ) : null}
                                    {item && wandRank && canCastItem ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit || wandUsed}
                                        aria-label={
                                          wandUsed
                                            ? `${item.name} is used today`
                                            : `Cast spell from ${item.name}`
                                        }
                                        title="Magic wands have one cast per day; a long rest resets them."
                                        onClick={() =>
                                          setItemCast({
                                            item,
                                            rank: wandRank,
                                            kind: "wand",
                                          })
                                        }
                                      >
                                        {wandUsed ? "Used today" : "Cast wand"}
                                      </button>
                                    ) : null}
                                    {item && flexibleRank && canCastItem ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit || wandUsed}
                                        aria-label={
                                          wandUsed
                                            ? `${item.name} is used today`
                                            : `Cast spell from ${item.name}`
                                        }
                                        title="This wand holds a chosen spell. Apply the wand's effect when you cast it."
                                        onClick={() =>
                                          setItemCast({
                                            item,
                                            rank: flexibleRank,
                                            kind: "wand",
                                          })
                                        }
                                      >
                                        {wandUsed ? "Used today" : "Cast wand"}
                                      </button>
                                    ) : null}
                                    {item &&
                                    fixedWandSpell &&
                                    fixedWandRank &&
                                    fixedWandCastable ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit || wandUsed}
                                        aria-label={
                                          wandUsed
                                            ? `${item.name} is used today`
                                            : `Cast ${fixedWandSpell.name} from ${item.name}`
                                        }
                                        title="Magic wands have one cast per day; a long rest resets them."
                                        onClick={() =>
                                          void castWandSpell(item, fixedWandRank, fixedWandSpell)
                                        }
                                      >
                                        {wandUsed ? "Used today" : "Cast wand"}
                                      </button>
                                    ) : null}
                                    {item &&
                                    staffEntries.length &&
                                    canCastItem &&
                                    staffPreparable ? (
                                      <>
                                        <span className="tiny muted">
                                          {staffRemaining} / {staffMax} charges
                                        </span>
                                        <button
                                          type="button"
                                          className="pb-small-button"
                                          disabled={!canEdit}
                                          aria-label={`Charge ${item.name}`}
                                          onClick={() => setStaffCharge(item)}
                                        >
                                          Charge
                                        </button>
                                        <button
                                          type="button"
                                          className="pb-small-button"
                                          aria-label={`View ${item.name} effects`}
                                          onClick={() => setStaffEffect(item)}
                                        >
                                          Effects
                                        </button>
                                        <button
                                          type="button"
                                          className="pb-small-button"
                                          disabled={!canEdit}
                                          aria-label={`Cast spell from ${item.name}`}
                                          onClick={() =>
                                            setStaffCast({ item, spells: staffEntries })
                                          }
                                        >
                                          Cast staff
                                        </button>
                                      </>
                                    ) : null}
                                    {item &&
                                    useInfo &&
                                    !item.weapon &&
                                    !isSpellScroll(item) &&
                                    !wandRank &&
                                    !flexibleRank &&
                                    !fixedWandSpell &&
                                    !staffEntries.length ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit}
                                        aria-label={`${useInfo.label} ${item.name}`}
                                        title={
                                          useInfo.frequency
                                            ? `${useInfo.label} (${useInfo.frequency})`
                                            : useInfo.label
                                        }
                                        onClick={() => void activateInventoryItem(item)}
                                      >
                                        {useInfo.label}
                                      </button>
                                    ) : null}
                                    {item && poisonItem ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit}
                                        aria-label={`Track ${item.name} affliction`}
                                        title="Open the affliction tracker with this poison"
                                        onClick={() => openAfflictionPicker(item.name)}
                                      >
                                        Track
                                      </button>
                                    ) : null}
                                    {item && runeUsageForTarget(item) ? (
                                      <button
                                        type="button"
                                        className="pb-small-button"
                                        disabled={!canEdit}
                                        aria-label={`Runes for ${item.name}`}
                                        onClick={() => setRuneTargetId(item.id)}
                                      >
                                        Runes
                                      </button>
                                    ) : null}
                                    {item?.price ? (
                                      <span>
                                        {formatCp(saleUnitCp)} each
                                        {attachedRuneValueCp ? " (includes runes)" : ""}
                                      </span>
                                    ) : null}
                                    <button
                                      type="button"
                                      className={
                                        entry.equipped ? "pb-small-button is-on" : "pb-small-button"
                                      }
                                      disabled={!canEdit}
                                      onClick={() => toggleEquipment(entry.itemId, "equipped")}
                                    >
                                      {entry.equipped ? "Equipped" : "Equip"}
                                    </button>
                                    <button
                                      type="button"
                                      className={
                                        entry.invested ? "pb-small-button is-on" : "pb-small-button"
                                      }
                                      disabled={!canEdit}
                                      onClick={() => toggleEquipment(entry.itemId, "invested")}
                                    >
                                      {entry.invested ? "Invested" : "Invest"}
                                    </button>
                                    <button
                                      type="button"
                                      className="pb-small-button"
                                      disabled={!canEdit || saleUnitCp <= 0}
                                      title={
                                        saleUnitCp > 0
                                          ? `Sell the stack for ${formatCp(
                                              Math.floor((saleUnitCp * entry.quantity) / 2)
                                            )}${attachedRuneValueCp ? " (includes runes)" : ""}`
                                          : "This item has no resale value."
                                      }
                                      onClick={() =>
                                        void sellItemStack(
                                          entry.itemId,
                                          entry.quantity,
                                          displayName,
                                          saleUnitCp
                                        )
                                      }
                                    >
                                      Sell
                                    </button>
                                    <button
                                      type="button"
                                      className="pb-small-button"
                                      disabled={!canEdit}
                                      title={
                                        entry.runes?.length
                                          ? "Drop the whole stack and its attached runes"
                                          : "Drop the whole stack"
                                      }
                                      onClick={() =>
                                        void dropItemStack(
                                          entry.itemId,
                                          entry.quantity,
                                          displayName
                                        )
                                      }
                                    >
                                      Drop
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </section>
                    ))
                  ) : (
                    <p className="pb-empty">No gear yet. Search above to buy or grant an item.</p>
                  )}
                </div>
              </div>
            ) : null}

            {tab === "spells" ? (
              <div className="pb-stack">
                <div className="pb-stat-grid">
                  <div>
                    <span>Spell DC</span>
                    <strong>{derived.spellDc ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Spell attack</span>
                    <strong>
                      {derived.spellAttack === null ? "—" : signed(derived.spellAttack)}
                    </strong>
                    {derived.spellAttack !== null ? (
                      <button
                        type="button"
                        aria-label="Roll spell attack"
                        onClick={() =>
                          postRoll(
                            `1d20${signed(derived.spellAttack ?? 0)}`,
                            "Spell attack",
                            undefined,
                            undefined,
                            false,
                            { rollKind: "attack" }
                          )
                        }
                      >
                        <Dices size={12} />
                      </button>
                    ) : null}
                  </div>
                  {derived.focusSpellDc !== null && derived.focusSpellDc !== derived.spellDc ? (
                    <div>
                      <span>Focus DC</span>
                      <strong>{derived.focusSpellDc}</strong>
                    </div>
                  ) : null}
                  {derived.innateSpellDc !== null && derived.innateSpellDc !== derived.spellDc ? (
                    <div>
                      <span>Innate DC</span>
                      <strong>{derived.innateSpellDc}</strong>
                    </div>
                  ) : null}
                </div>
                {canEdit ? (
                  <div className="row-between pb-prep-actions">
                    <span className="tiny muted">
                      Spell ledger: {draft.spells.castLog.length} recorded cast
                      {draft.spells.castLog.length === 1 ? "" : "s"}. Restore undoes one cast; reset
                      clears spells, focus, and daily item uses.
                    </span>
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() => {
                        void (async () => {
                          const saved = await persist((currentDraft) =>
                            resetSpellUses(currentDraft, {
                              focusPointsMax: derived.focusPointsMax,
                            })
                          );
                          if (saved) toast("Spell uses reset.", "success");
                        })();
                      }}
                    >
                      Reset spell uses
                    </button>
                  </div>
                ) : null}
                {preparedCaster ? (
                  <div className="row-between pb-prep-actions">
                    <span className="tiny muted">
                      {draft.spells.preparationsPending
                        ? "Today's spells are not confirmed."
                        : "Prepared spells can be changed during daily preparations."}
                    </span>
                    {canEdit ? (
                      <button
                        type="button"
                        className="pb-small-button"
                        onClick={() => setPrepOpen(true)}
                      >
                        <BookOpen size={12} /> Daily preparations
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {canLearnSpells && canEdit ? (
                  <div className="row-between pb-prep-actions">
                    <span className="tiny muted">
                      Downtime: learn a spell from a scroll, teacher, or another{" "}
                      {spellSourceLabel(classData)}.
                    </span>
                    <button
                      type="button"
                      className="pb-small-button"
                      onClick={() => setLearnOpen(true)}
                    >
                      <BookOpen size={12} /> Learn spell
                    </button>
                  </div>
                ) : null}
                {draft.play.sustainedSpells.length ? (
                  <div className="pb-sustain-list" data-testid="sustained-spells">
                    <span className="tiny muted">Sustained</span>
                    <div className="chip-row">
                      {draft.play.sustainedSpells.map((entry) => (
                        <span className="pb-sustain-chip" key={entry.id}>
                          <strong>{entry.name}</strong>
                          <em>rank {entry.rank}</em>
                          {canEdit &&
                          character?.campaignId &&
                          summonLevelCap(entry.spellId, entry.rank) !== undefined ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              onClick={() => setPendingSummon(entry)}
                            >
                              Place summon
                            </button>
                          ) : null}
                          {canEdit ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              onClick={() => void stopSustain(entry.spellId)}
                            >
                              End
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {derived.animistApparitions ? (
                  <div className="pb-sustain-list" data-testid="attuned-apparitions">
                    <span className="tiny muted">Apparitions</span>
                    <div className="chip-row">
                      {derived.animistApparitions.attuned.map((apparition) => (
                        <span className="pb-sustain-chip" key={apparition.id}>
                          <strong>{apparition.name}</strong>
                          {derived.animistApparitions?.primaryId === apparition.id ? (
                            <em>primary</em>
                          ) : null}
                        </span>
                      ))}
                      {!derived.animistApparitions.attuned.length ? (
                        <span className="tiny muted">None attuned</span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                <div className="pb-slot-list">
                  {(derived.spellSlots ?? []).map((slotTotal, index) => {
                    if (slotTotal <= 0) return null;
                    const rank = index + 1;
                    const fontAtRank =
                      derived.divineFontRank === rank ? (derived.divineFontSlots ?? 0) : 0;
                    const total = Math.max(0, slotTotal - fontAtRank);
                    if (total <= 0) return null;
                    const used = Math.max(
                      0,
                      Math.min(total, Math.round(Number(draft.spells.slotsUsed[String(rank)]) || 0))
                    );
                    return (
                      <div className="pb-slot-row" key={`rank-${rank}`}>
                        <span>Rank {rank}</span>
                        <div className="pb-slot-pips">
                          {Array.from({ length: total }).map((_pip, pip) => (
                            <button
                              key={pip}
                              type="button"
                              className={used > pip ? "is-used" : ""}
                              aria-label={`Set rank ${rank} slots used to ${pip + 1}`}
                              disabled={!canEdit}
                              onClick={() =>
                                void persist((currentDraft) => {
                                  const target = used === pip + 1 ? pip : pip + 1;
                                  return setSlotPipsUsed(currentDraft, rank, target);
                                })
                              }
                            />
                          ))}
                        </div>
                        <em>
                          {total - used} / {total}
                        </em>
                      </div>
                    );
                  })}
                  {(derived.animistApparitions?.slots ?? []).map((slotTotal, index) => {
                    if (slotTotal <= 0) return null;
                    const rank = index + 1;
                    const used = Math.max(
                      0,
                      Math.min(
                        slotTotal,
                        Math.round(Number(draft.spells.apparitionUsed[String(rank)]) || 0)
                      )
                    );
                    return (
                      <div className="pb-slot-row" key={`apparition-rank-${rank}`}>
                        <span>Apparition rank {rank}</span>
                        <div className="pb-slot-pips">
                          {Array.from({ length: slotTotal }).map((_pip, pip) => (
                            <button
                              key={pip}
                              type="button"
                              className={used > pip ? "is-used" : ""}
                              aria-label={`Set apparition rank ${rank} slots used to ${pip + 1}`}
                              disabled={!canEdit}
                              onClick={() =>
                                void persist((currentDraft) => {
                                  const target = used === pip + 1 ? pip : pip + 1;
                                  return setApparitionPipsUsed(currentDraft, rank, target);
                                })
                              }
                            />
                          ))}
                        </div>
                        <em>
                          {slotTotal - used} / {slotTotal}
                        </em>
                      </div>
                    );
                  })}
                  {(derived.divineFontSlots ?? 0) > 0 ? (
                    <div className="pb-slot-row">
                      <span>Divine font</span>
                      <div className="pb-slot-pips">
                        {Array.from({ length: derived.divineFontSlots ?? 0 }).map((_pip, pip) => {
                          const used = Math.max(0, Math.round(draft.spells.divineFontUsed));
                          return (
                            <button
                              key={pip}
                              type="button"
                              className={used > pip ? "is-used" : ""}
                              aria-label={`Set divine font slots used to ${pip + 1}`}
                              disabled={!canEdit}
                              onClick={() =>
                                void persist((currentDraft) => {
                                  const target = used === pip + 1 ? pip : pip + 1;
                                  return setFontPipsUsed(currentDraft, target);
                                })
                              }
                            />
                          );
                        })}
                      </div>
                      <em>
                        {(derived.divineFontSlots ?? 0) -
                          Math.max(0, Math.round(draft.spells.divineFontUsed))}{" "}
                        / {derived.divineFontSlots}
                      </em>
                    </div>
                  ) : null}
                  {derived.focusPointsMax > 0 ? (
                    <div className="pb-slot-row">
                      <span>Focus</span>
                      <div className="pb-slot-pips is-focus">
                        {Array.from({ length: derived.focusPointsMax }).map((_pip, pip) => (
                          <button
                            key={pip}
                            type="button"
                            className={draft.play.focusPoints > pip ? "is-used" : ""}
                            aria-label={`Set focus points to ${pip + 1}`}
                            disabled={!canEdit}
                            onClick={() =>
                              void persist((currentDraft) =>
                                setFocusPoints(
                                  currentDraft,
                                  currentDraft.play.focusPoints === pip + 1 ? pip : pip + 1
                                )
                              )
                            }
                          />
                        ))}
                      </div>
                      <em>
                        {draft.play.focusPoints} / {derived.focusPointsMax}
                      </em>
                    </div>
                  ) : null}
                  {derived.studiousSlots
                    ? (() => {
                        const studiousUsed = Object.values(draft.spells.studiousUsed).reduce(
                          (total, value) => total + Math.max(0, Math.round(Number(value) || 0)),
                          0
                        );
                        const used = Math.max(
                          0,
                          Math.min(derived.studiousSlots.count, studiousUsed)
                        );
                        const preparedNames = draft.spells.studiousPrepared
                          .map(
                            (id) =>
                              derived.studiousSlots?.spells.find((spell) => spell.id === id)
                                ?.name ?? id
                          )
                          .join(", ");
                        return (
                          <div
                            className="pb-slot-row"
                            title={`Studious spells: ${preparedNames || "none prepared"}`}
                          >
                            <span>Studious rank {derived.studiousSlots.rank}</span>
                            <div className="pb-slot-pips">
                              {Array.from({ length: derived.studiousSlots.count }).map(
                                (_pip, pip) => (
                                  <span
                                    key={pip}
                                    className={`pb-slot-pip ${used > pip ? "is-used" : ""}`}
                                  />
                                )
                              )}
                            </div>
                            <em>
                              {derived.studiousSlots.count - used} / {derived.studiousSlots.count}
                            </em>
                          </div>
                        );
                      })()
                    : null}
                </div>

                {spellEntries.length ? (
                  spellEntries.map(({ group, spell, id }, index) => {
                    const options = spell ? optionsForSpell(spell, group) : [];
                    const available = options.filter(
                      (option) => option.remaining === null || option.remaining > 0
                    );
                    const key = `${group}:${id}`;
                    const selected =
                      castChoices[key] ?? (options[0] ? castOptionValue(options[0]) : "");
                    const selectedChoice = castChoiceFromValue(selected);
                    const restorable = Boolean(
                      canEdit &&
                      spell &&
                      selectedChoice &&
                      canRestoreSpellUse(draft, spell, selectedChoice, {
                        focusPointsMax: derived.focusPointsMax,
                      })
                    );
                    const profile = spellFavoriteProfile(group, derived);
                    const castRank = selectedChoice
                      ? (selectedChoice.castRank ?? selectedChoice.rank)
                      : spell
                        ? spell.rank === 0
                          ? cantripCastRank(draft.level)
                          : spell.rank
                        : 1;
                    const rollParts = spell
                      ? spellRollParts(spell, castRank, {
                          amped: selectedChoice?.resource === "amp",
                        })
                      : [];
                    const attackMode = spell ? spellAttackMode(spell) : null;
                    const requiresAttack = attackMode === "spell";
                    const strikeOptions =
                      attackMode === "melee-strike"
                        ? derived.attacks.filter((attack) => !attack.ranged)
                        : attackMode === "ranged-strike"
                          ? derived.attacks.filter((attack) => attack.ranged)
                          : attackMode === "strike"
                            ? derived.attacks
                            : [];
                    const strikeChoiceKey = `${key}:strike`;
                    const strikeId = strikeChoices[strikeChoiceKey] ?? strikeOptions[0]?.id ?? "";
                    const strike =
                      strikeOptions.find((attack) => attack.id === strikeId) ??
                      strikeOptions[0] ??
                      null;
                    const sustained = spell ? sustainedSpellFor(draft, spell.id) : null;
                    const sustains = spell ? spellNeedsSustain(spell) : false;
                    const amp =
                      spell && options.some((option) => option.resource === "amp")
                        ? psiAmpFor(spell.id)
                        : null;
                    const favorite = spell
                      ? buildSpellFavorite({
                          spell,
                          group,
                          attack: profile.attack,
                          castRank,
                          amped: selectedChoice?.resource === "amp",
                          strike,
                        })
                      : null;
                    return (
                      <div className="pb-spell-row" key={`${group}-${id}-${index}`}>
                        <Link to={`/library/spell/${id}`}>
                          <div className="pb-spell-title">
                            <strong>{spell?.name ?? id}</strong>
                            {spell ? (
                              <ActionCost actions={spell.actions} actionType={spell.actionType} />
                            ) : null}
                          </div>
                          <span>
                            {group} ·{" "}
                            {spell
                              ? spell.rank === 0
                                ? "Cantrip"
                                : `Rank ${spell.rank}`
                              : "Unknown rank"}
                            {group === "Focus" || group === "Innate"
                              ? ` · DC ${profile.dc ?? "—"}`
                              : ""}
                          </span>
                          {spell?.defense?.save ? (
                            <span className="pb-spell-save">
                              {spell.defense.basic ? "Basic " : ""}
                              {titleCase(spell.defense.save)} save
                            </span>
                          ) : null}
                          {amp ? (
                            <span
                              className="pb-amp-note"
                              title={`${amp.summary}${amp.heightened ? ` ${amp.heightened}` : ""}`}
                            >
                              Amp (1 Focus): {amp.summary}
                            </span>
                          ) : null}
                        </Link>
                        <div className="pb-row-actions">
                          {favorite ? (
                            <FavoriteStarButton
                              favorite={favorite}
                              active={favoriteIds.has(favorite.id)}
                              disabled={!canEdit}
                              onToggle={toggleFavorite}
                            />
                          ) : null}
                          {requiresAttack && profile.attack !== null ? (
                            <>
                              <button
                                type="button"
                                className="pb-small-button"
                                onClick={() =>
                                  postRoll(
                                    `1d20${signed(profile.attack ?? 0)}`,
                                    `${spell.name} spell attack`,
                                    undefined,
                                    undefined,
                                    false,
                                    { rollKind: "attack" }
                                  )
                                }
                              >
                                <Dices size={12} /> Attack
                              </button>
                              <button
                                type="button"
                                className="pb-small-button"
                                title="Second spell attack with the multiple attack penalty"
                                onClick={() =>
                                  postRoll(
                                    applyAttackPenalty(`1d20${signed(profile.attack ?? 0)}`, 5),
                                    `${spell.name} spell attack (2nd)`,
                                    undefined,
                                    undefined,
                                    false,
                                    { rollKind: "attack" }
                                  )
                                }
                              >
                                <RollMark /> 2nd
                              </button>
                              <button
                                type="button"
                                className="pb-small-button"
                                title="Third spell attack with the multiple attack penalty"
                                onClick={() =>
                                  postRoll(
                                    applyAttackPenalty(`1d20${signed(profile.attack ?? 0)}`, 10),
                                    `${spell.name} spell attack (3rd)`,
                                    undefined,
                                    undefined,
                                    false,
                                    { rollKind: "attack" }
                                  )
                                }
                              >
                                <RollMark /> 3rd
                              </button>
                            </>
                          ) : null}
                          {attackMode === "melee-strike" ||
                          attackMode === "ranged-strike" ||
                          attackMode === "strike" ? (
                            strike ? (
                              <>
                                {strikeOptions.length > 1 ? (
                                  <select
                                    className="pb-cast-select"
                                    aria-label={`Strike weapon for ${spell?.name ?? id}`}
                                    value={strike.id}
                                    disabled={!canEdit}
                                    onChange={(event) => {
                                      const nextStrikeId = event.target.value;
                                      setStrikeChoices((current) => ({
                                        ...current,
                                        [strikeChoiceKey]: nextStrikeId,
                                      }));
                                      if (spell) {
                                        const nextStrike =
                                          strikeOptions.find(
                                            (option) => option.id === nextStrikeId
                                          ) ?? null;
                                        updateActiveFavorite(
                                          buildSpellFavorite({
                                            spell,
                                            group,
                                            attack: profile.attack,
                                            castRank,
                                            amped: selectedChoice?.resource === "amp",
                                            strike: nextStrike,
                                          })
                                        );
                                      }
                                    }}
                                  >
                                    {strikeOptions.map((option) => (
                                      <option key={option.id} value={option.id}>
                                        {option.name} {signed(option.attackBonus)}
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                                <button
                                  type="button"
                                  className="pb-small-button"
                                  onClick={() =>
                                    void rollWeaponAttack(
                                      strike,
                                      strike.attackFormula,
                                      `${spell?.name ?? "Spell"} Strike (${strike.name})`
                                    )
                                  }
                                >
                                  <Dices size={12} /> Strike {signed(strike.attackBonus)}
                                </button>
                                <button
                                  type="button"
                                  className="pb-small-button"
                                  title="Second Strike with the multiple attack penalty"
                                  onClick={() =>
                                    void rollWeaponAttack(
                                      strike,
                                      applyAttackPenalty(
                                        strike.attackFormula,
                                        strike.traits.includes("agile") ? 4 : 5
                                      ),
                                      `${spell?.name ?? "Spell"} Strike (2nd, ${strike.name})`
                                    )
                                  }
                                >
                                  <RollMark /> 2nd
                                </button>
                                <button
                                  type="button"
                                  className="pb-small-button"
                                  title="Third Strike with the multiple attack penalty"
                                  onClick={() =>
                                    void rollWeaponAttack(
                                      strike,
                                      applyAttackPenalty(
                                        strike.attackFormula,
                                        strike.traits.includes("agile") ? 8 : 10
                                      ),
                                      `${spell?.name ?? "Spell"} Strike (3rd, ${strike.name})`
                                    )
                                  }
                                >
                                  <RollMark /> 3rd
                                </button>
                              </>
                            ) : (
                              <span className="tiny muted">No matching weapon Strike</span>
                            )
                          ) : null}
                          {rollParts.map((part, partIndex) => (
                            <button
                              key={`${part.formula}-${part.type}-${partIndex}`}
                              type="button"
                              className="pb-small-button"
                              title={
                                requiresAttack
                                  ? `Roll after a successful attack: ${part.rollLabel}`
                                  : part.rollLabel
                              }
                              onClick={() =>
                                postRoll(
                                  part.formula,
                                  part.rollLabel,
                                  null,
                                  undefined,
                                  false,
                                  spellPartRollMeta(part)
                                )
                              }
                            >
                              <Dices size={12} /> {part.healing ? "Heal" : "Damage"} {part.label}
                            </button>
                          ))}
                          {options.length > 1 ? (
                            <select
                              className="pb-cast-select"
                              aria-label={`Cast rank for ${spell?.name ?? id}`}
                              value={selected}
                              disabled={!canEdit}
                              onChange={(event) => {
                                const nextValue = event.target.value;
                                setCastChoices((current) => ({
                                  ...current,
                                  [key]: nextValue,
                                }));
                                if (spell) {
                                  const nextChoice = castChoiceFromValue(nextValue);
                                  const nextRank = nextChoice
                                    ? (nextChoice.castRank ?? nextChoice.rank)
                                    : spell.rank === 0
                                      ? cantripCastRank(draft.level)
                                      : spell.rank;
                                  updateActiveFavorite(
                                    buildSpellFavorite({
                                      spell,
                                      group,
                                      attack: profile.attack,
                                      castRank: nextRank,
                                      amped: nextChoice?.resource === "amp",
                                      strike,
                                    })
                                  );
                                }
                              }}
                            >
                              {options.map((option) => {
                                const effectiveRank = option.castRank ?? option.rank;
                                return (
                                  <option
                                    key={`${option.rank}-${option.resource}-${effectiveRank}`}
                                    value={castOptionValue(option)}
                                  >
                                    Rank {option.rank} ·{" "}
                                    {option.resource === "amp" ? "Amp (1 Focus)" : option.resource}
                                    {effectiveRank !== option.rank
                                      ? ` · cast at rank ${effectiveRank}`
                                      : ""}
                                  </option>
                                );
                              })}
                            </select>
                          ) : null}
                          {group === "Innate" && options[0] ? (
                            <span className="tiny muted">
                              {options[0].remaining === null
                                ? "At will"
                                : `${options[0].remaining} left`}
                            </span>
                          ) : null}
                          {canEdit && spell && group !== "Rituals" && available.length ? (
                            <button
                              type="button"
                              className="pb-small-button is-primary"
                              onClick={() => void cast(spell, group)}
                            >
                              Cast
                            </button>
                          ) : null}
                          {restorable && spell ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              onClick={() => void restore(spell, group)}
                            >
                              Restore
                            </button>
                          ) : null}
                          {canEdit && spell && sustains ? (
                            <button
                              type="button"
                              className="pb-small-button"
                              onClick={() => void toggleSustain(spell, group)}
                            >
                              {sustained ? "End sustain" : "Sustain"}
                            </button>
                          ) : null}
                          {canEdit && spell && group === "Rituals" ? (
                            <>
                              <button
                                type="button"
                                className="pb-small-button"
                                onClick={() => setRitualView(spell)}
                              >
                                Details
                              </button>
                              <button
                                type="button"
                                className="pb-small-button"
                                onClick={() => rollRitual(spell)}
                              >
                                <RollMark /> Primary check
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="pb-empty">No spells recorded.</p>
                )}
              </div>
            ) : null}

            {tab === "feats" ? (
              <div className="pb-stack">
                <div className="pb-build-overview">
                  <section className="pb-build-panel" aria-label="Build">
                    <div className="pb-build-cards">
                      <Link className="pb-build-card" to={`/library/ancestry/${draft.ancestryId}`}>
                        <TreePine size={18} />
                        <span>
                          <em>Ancestry</em>
                          <strong>{context.ancestry?.name ?? "Unselected"}</strong>
                        </span>
                      </Link>
                      <Link
                        className="pb-build-card"
                        to={
                          draft.backgroundId
                            ? `/library/background/${draft.backgroundId}`
                            : "/library"
                        }
                      >
                        <BookOpen size={18} />
                        <span>
                          <em>Background</em>
                          <strong>{context.background?.name ?? "Unselected"}</strong>
                        </span>
                      </Link>
                      <Link
                        className="pb-build-card"
                        to={draft.classId ? `/library/class/${draft.classId}` : "/library"}
                      >
                        <Swords size={18} />
                        <span>
                          <em>Class</em>
                          <strong>{classData?.name ?? "Unselected"}</strong>
                        </span>
                      </Link>
                    </div>
                    <div className="pb-build-summary">
                      <div>
                        <span>Heritage</span>
                        <strong>{context.heritage?.name ?? "Not selected"}</strong>
                      </div>
                      <div>
                        <span>Deity</span>
                        <strong>{context.deity?.name ?? "None"}</strong>
                      </div>
                      <div>
                        <span>Key ability</span>
                        <strong>{draft.keyAbility?.toUpperCase() ?? "—"}</strong>
                      </div>
                      <div>
                        <span>Size</span>
                        <strong>{titleCase(derived.size)}</strong>
                      </div>
                    </div>
                    <LegalityLedger
                      issues={derived.validation}
                      overrides={derived.prerequisiteOverrides ?? []}
                    />
                  </section>
                  <section className="pb-plan-section" aria-label="Character plan">
                    <div className="pb-build-heading">
                      <span>Character plan</span>
                      <Link to={`/characters/${character.id}/edit`}>Open planner</Link>
                    </div>
                    <div className="pb-plan">
                      {levelPlan.map((entry) => (
                        <div className="pb-plan-level" key={entry.level}>
                          <div className="pb-plan-level-head">
                            <span>Level {entry.level}</span>
                            {entry.level === draft.level ? <em>Current</em> : null}
                          </div>
                          {entry.items.length ? (
                            entry.items.map((item) => (
                              <div
                                className={`pb-plan-item ${item.href ? "is-link" : ""}`}
                                key={item.key}
                              >
                                <Sparkles size={11} />
                                <div>
                                  {item.href ? (
                                    <Link to={item.href}>{item.label}</Link>
                                  ) : (
                                    <span>{item.label}</span>
                                  )}
                                  <em>{item.detail}</em>
                                </div>
                              </div>
                            ))
                          ) : (
                            <p className="pb-plan-empty">No choices recorded at this level.</p>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="pb-plan-toggle"
                      onClick={() => setShowFullPlan((current) => !current)}
                    >
                      {showFullPlan ? "Show current level only" : "Show all 20 levels"}
                    </button>
                  </section>
                </div>
                <h3 className="pb-section-title">Feats</h3>
                {derived.selectedFeats.length ? (
                  derived.selectedFeats.map((feat) => {
                    const override = prerequisiteOverrideByFeat.get(feat.id);
                    return (
                      <div key={feat.id}>
                        <div className="pb-feat-row">
                          <Link to={`/library/feat/${feat.id}`}>
                            <strong>{feat.name}</strong>
                            <span>
                              Level {feat.level} · {feat.traits.slice(0, 3).join(", ") || "Feat"}
                            </span>
                          </Link>
                          {feat.actions || (feat.actionType && feat.actionType !== "passive") ? (
                            <ActionCost actions={feat.actions} actionType={feat.actionType} />
                          ) : null}
                          {selectedFeatIds.has(feat.id) ? (
                            <Badge tone="gold">Selected</Badge>
                          ) : null}
                          {override ? <Badge tone="gold">GM override</Badge> : null}
                        </div>
                        {override ? (
                          <p className="pb-hint">
                            GM prerequisite override
                            {override.active ? "" : " (not currently needed)"}
                            {override.note ? `: ${override.note}` : "."}
                            {override.waived.length
                              ? ` Waived: ${override.waived.join("; ")}.`
                              : ""}
                          </p>
                        ) : null}
                      </div>
                    );
                  })
                ) : (
                  <p className="pb-empty">No feats selected.</p>
                )}
                {derived.grantedFeats.length ? (
                  <div className="pb-subsection">
                    <h3>Granted</h3>
                    {derived.grantedFeats.map((feat) => (
                      <div className="pb-feat-row" key={`granted-${feat.name}`}>
                        {feat.id ? (
                          <Link to={`/library/feat/${feat.id}`}>
                            <strong>{feat.name}</strong>
                            <span>Granted by {feat.source ?? "class"}</span>
                          </Link>
                        ) : (
                          <div>
                            <strong>{feat.name}</strong>
                            <span>Granted by {feat.source ?? "class"}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === "overview" ? (
              <div className="pb-stack pb-browse-actions">
                <h3 className="pb-section-title">Browse actions</h3>
                {isCommander ? (
                  <div className="pb-subsection">
                    <div className="pb-status-head">
                      <h3>Prepared tactics</h3>
                      <span>
                        {draft.commander.prepared.length}/{commanderPreparedLimitForDraft}
                      </span>
                    </div>
                    {draft.commander.prepared.length ? (
                      <div className="chip-row">
                        {draft.commander.prepared.map((tacticId) => {
                          const tactic = COMMANDER_TACTICS_BY_ID.get(tacticId);
                          if (!tactic) return null;
                          return (
                            <Link
                              key={tacticId}
                              className="pb-small-button"
                              to={`/library/action/${tacticId}`}
                            >
                              {tactic.name}
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="pb-empty">No tactics prepared.</p>
                    )}
                    <p className="pb-hint">
                      Up to {commanderPreparedLimitForDraft} tactics can be prepared at this level.
                      Drill for 10 minutes to swap the prepared list; limited-use tactics still
                      track their own daily use.
                    </p>
                  </div>
                ) : null}
                {isRunesmith ? (
                  <div className="pb-subsection">
                    <div className="pb-status-head">
                      <h3>Etched runes</h3>
                      <div className="row" style={{ gap: 8, alignItems: "center" }}>
                        <span>
                          {draft.runesmith.etched.length}/{runesmithEtchedLimit(draft.level)}
                        </span>
                        {draft.runesmith.etched.length < runesmithEtchedLimit(draft.level) ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setRunesmithEtchTarget({ replaceId: null })}
                          >
                            Etch rune
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <p className="pb-hint">
                      Invoke Rune is one action and can invoke up to two runes within 30 feet. An
                      invoked rune fades; re-etch it during daily preparations or with 10 minutes of
                      work.
                    </p>
                    {draft.runesmith.etched.length ? (
                      <div className="pb-stack">
                        {draft.runesmith.etched.map((entry) => {
                          const rune = context?.runes?.[entry.runeId];
                          const diacritic = entry.diacriticId
                            ? context?.runes?.[entry.diacriticId]
                            : null;
                          if (!rune) return null;
                          return (
                            <div className="pb-feat-row" key={entry.id}>
                              <div>
                                <strong>{rune.name}</strong>
                                <span>
                                  Target: {entry.target || "unrecorded"} · Level {rune.level}
                                  {diacritic ? ` · ${diacritic.name}` : ""}
                                </span>
                                <div className="pb-hint">
                                  <RichText html={rune.invocation || rune.description} />
                                </div>
                              </div>
                              <Button
                                variant="ghost"
                                onClick={() => void invokeRune(entry.id, rune.name)}
                              >
                                Invoke
                              </Button>
                              <Button
                                variant="ghost"
                                onClick={() => setRunesmithEtchTarget({ replaceId: entry.id })}
                              >
                                Re-etch
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="pb-empty">No runes etched.</p>
                    )}
                    <details className="runesmith-sheet-repertoire">
                      <summary>
                        Repertoire ({draft.runesmith.repertoire.length}/
                        {runesmithRepertoireLimit(draft.level)})
                      </summary>
                      <div className="chip-row">
                        {draft.runesmith.repertoire.map((runeId) => {
                          const rune = context?.runes?.[runeId];
                          return rune ? <Tag key={runeId}>{rune.name}</Tag> : null;
                        })}
                      </div>
                    </details>
                  </div>
                ) : null}
                <div className="pb-action-search">
                  <div className="pb-search-row">
                    <Search size={14} />
                    <input
                      value={actionQuery}
                      placeholder="Search actions"
                      aria-label="Search actions"
                      onChange={(event) => setActionQuery(event.target.value)}
                    />
                  </div>
                  <div className="pb-filter-row" role="group" aria-label="Action scope">
                    <button
                      type="button"
                      className={!showAllActions ? "is-active" : ""}
                      aria-pressed={!showAllActions}
                      onClick={() => setShowAllActions(false)}
                    >
                      Available to this character
                    </button>
                    <button
                      type="button"
                      className={showAllActions ? "is-active" : ""}
                      aria-pressed={showAllActions}
                      onClick={() => setShowAllActions(true)}
                    >
                      All actions
                    </button>
                  </div>
                  <div className="pb-filter-row">
                    <button
                      type="button"
                      className={actionCategory === "all" ? "is-active" : ""}
                      aria-pressed={actionCategory === "all"}
                      onClick={() => setActionCategory("all")}
                    >
                      All
                    </button>
                    {actionCategories.map((category) => (
                      <button
                        key={category}
                        type="button"
                        className={actionCategory === category ? "is-active" : ""}
                        aria-pressed={actionCategory === category}
                        onClick={() => setActionCategory(category)}
                      >
                        {titleCase(category)}
                      </button>
                    ))}
                  </div>
                  <span className="pb-action-count">
                    {visibleActions.length} {showAllActions ? "action" : "available action"}
                    {visibleActions.length === 1 ? "" : "s"}
                    {showAllActions ? "" : " for this character"}
                  </span>
                  <span className="pb-action-count">
                    {showAllActions
                      ? "Showing the full compendium. Some actions may not apply to this character."
                      : "Filtered by ancestry, class, feats, spells, and gear. Actions with a check show a skill die."}
                  </span>
                </div>
                {actionsLoading ? (
                  <p className="pb-empty">Loading actions…</p>
                ) : visibleActions.length ? (
                  <div className="pb-action-list">
                    {visibleActions.slice(0, actionLimit).map(renderActionRow)}
                  </div>
                ) : (
                  <p className="pb-empty">
                    {showAllActions
                      ? "No actions match that search."
                      : "No actions available to this character match those filters."}
                  </p>
                )}
                {visibleActions.length > actionLimit ? (
                  <button
                    type="button"
                    className="pb-small-button"
                    onClick={() => setActionLimit((current) => current + 120)}
                  >
                    Show {Math.min(120, visibleActions.length - actionLimit)} more
                  </button>
                ) : null}
              </div>
            ) : null}

            {tab === "details" ? (
              <div className="pb-stack">
                <div className="pb-detail-grid">
                  <div>
                    <span>Ancestry</span>
                    <Link
                      to={draft.ancestryId ? `/library/ancestry/${draft.ancestryId}` : "/library"}
                    >
                      {context.ancestry?.name ?? "—"}
                    </Link>
                  </div>
                  <div>
                    <span>Heritage</span>
                    <strong>{context.heritage?.name ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Background</span>
                    <Link
                      to={
                        draft.backgroundId
                          ? `/library/background/${draft.backgroundId}`
                          : "/library"
                      }
                    >
                      {context.background?.name ?? "—"}
                    </Link>
                  </div>
                  <div>
                    <span>Class</span>
                    <Link to={draft.classId ? `/library/class/${draft.classId}` : "/library"}>
                      {classData?.name ?? "—"}
                    </Link>
                  </div>
                  <div>
                    <span>Deity</span>
                    <strong>{context.deity?.name ?? "—"}</strong>
                  </div>
                  <div>
                    <span>Key ability</span>
                    <strong>{draft.keyAbility?.toUpperCase() ?? "—"}</strong>
                  </div>
                </div>
                <div>
                  <h3>Languages</h3>
                  <p>{derived.languages.join(", ") || "—"}</p>
                </div>
                <div>
                  <h3>Senses</h3>
                  <p>{derived.senses.join(", ") || "Normal"}</p>
                </div>
                <CompanionWorkspace
                  companions={draft.companions}
                  monsters={context.monsters ?? {}}
                  canEdit={canEdit}
                  campaignId={character.campaignId}
                  onSave={async (companions) => persist((current) => ({ ...current, companions }))}
                  onRoll={(formula, label, kind) =>
                    postRoll(
                      formula,
                      label,
                      null,
                      undefined,
                      false,
                      kind === "check"
                        ? { rollKind: "check" }
                        : kind === "attack"
                          ? { rollKind: "attack" }
                          : { rollKind: "damage" }
                    )
                  }
                />
                {derived.notes.length ? (
                  <div>
                    <h3>Manual tracking</h3>
                    <ul className="pb-note-list">
                      {derived.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="pb-detail-edit">
                  <div className="pb-status-head">
                    <h3>Edit details</h3>
                    <span>Saved to the character sheet</span>
                  </div>
                  <fieldset className="pb-detail-fields" disabled={!canEdit}>
                    <div className="pb-edit-grid">
                      <label className="pb-edit-field">
                        <span>Name</span>
                        <input
                          value={detailsForm.name}
                          onChange={(event) => updateDetails("name", event.target.value)}
                        />
                      </label>
                      <label className="pb-edit-field">
                        <span>Age</span>
                        <input
                          value={detailsForm.age}
                          onChange={(event) => updateDetails("age", event.target.value)}
                        />
                      </label>
                      <label className="pb-edit-field">
                        <span>Gender</span>
                        <input
                          value={detailsForm.gender}
                          onChange={(event) => updateDetails("gender", event.target.value)}
                        />
                      </label>
                      <label className="pb-edit-field">
                        <span>Pronouns</span>
                        <input
                          value={detailsForm.pronouns}
                          onChange={(event) => updateDetails("pronouns", event.target.value)}
                        />
                      </label>
                      <label className="pb-edit-field">
                        <span>Height</span>
                        <input
                          value={detailsForm.height}
                          onChange={(event) => updateDetails("height", event.target.value)}
                        />
                      </label>
                      <label className="pb-edit-field">
                        <span>Weight</span>
                        <input
                          value={detailsForm.weight}
                          onChange={(event) => updateDetails("weight", event.target.value)}
                        />
                      </label>
                    </div>
                    <label className="pb-edit-field is-full">
                      <span>Appearance</span>
                      <textarea
                        value={detailsForm.appearance}
                        onChange={(event) => updateDetails("appearance", event.target.value)}
                      />
                    </label>
                    <label className="pb-edit-field is-full">
                      <span>Personality</span>
                      <textarea
                        value={detailsForm.personality}
                        onChange={(event) => updateDetails("personality", event.target.value)}
                      />
                    </label>
                    <label className="pb-edit-field is-full">
                      <span>Beliefs</span>
                      <textarea
                        value={detailsForm.beliefs}
                        onChange={(event) => updateDetails("beliefs", event.target.value)}
                      />
                    </label>
                    <label className="pb-edit-field is-full">
                      <span>Notes</span>
                      <textarea
                        className="is-tall"
                        value={detailsForm.notes}
                        onChange={(event) => updateDetails("notes", event.target.value)}
                      />
                    </label>
                  </fieldset>
                  <div className="pb-edit-actions">
                    <span className="pb-hint">
                      {canEdit
                        ? "Changes save to the shared character record."
                        : "This sheet is read-only."}
                    </span>
                    <button
                      type="button"
                      className="pb-small-button is-primary"
                      disabled={!canEdit || detailsSaving || saving}
                      onClick={() => void saveDetails()}
                    >
                      {detailsSaving || saving ? "Saving…" : "Save details"}
                    </button>
                  </div>
                </div>
                <div className="pb-subsection portability-panel">
                  <div className="pb-status-head">
                    <h3>Export &amp; portability</h3>
                    <span>Saved sheet</span>
                  </div>
                  <CharacterExportButtons characterId={character.id} characterName={draft.name} />
                  {currentUser?.id === character.userId ? (
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<FolderInput size={14} />}
                        onClick={() => setMoveOpen(true)}
                      >
                        Move campaign
                      </Button>
                      <span className="tiny muted">
                        Moving unlinks linked tokens on the old campaign maps.
                      </span>
                    </div>
                  ) : null}
                  <p className="pb-hint">
                    Runehall JSON keeps the full Runehall draft. Pathbuilder JSON can be imported
                    back through Runehall or Pathbuilder. Foundry JSON carries PF2e actor numbers
                    and embedded items for Foundry VTT.
                  </p>
                </div>
              </div>
            ) : null}

            {tab === "status" ? (
              <div className="pb-stack">
                <div className="pb-status-head">
                  <h3>Conditions</h3>
                  <span>Tracked by hand</span>
                </div>
                <div className="pb-condition-list">
                  {activeConditions.length ? (
                    <>
                      {draft.play.conditions.map((condition, index) => (
                        <div className="pb-condition" key={`${condition.name}-${index}`}>
                          <Tag tone="red">
                            {condition.name}
                            {condition.value ? ` ${condition.value}` : ""}
                            {condition.duration ? ` (${condition.duration}r)` : ""}
                          </Tag>
                          {canEdit ? (
                            <button
                              type="button"
                              aria-label={`Remove ${condition.name}`}
                              onClick={() => removeCondition(index)}
                            >
                              <X size={13} />
                            </button>
                          ) : null}
                        </div>
                      ))}
                      {isEncumberedByBulk ? (
                        <div className="pb-condition">
                          <Tag tone="red">Encumbered</Tag>
                          <span className="tiny muted">
                            From carried Bulk ({derived.bulk.total}/{derived.bulk.capacity}): Clumsy
                            1 and −10 feet Speed.
                          </span>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="pb-empty">No conditions.</p>
                  )}
                </div>
                {canEdit ? (
                  <div className="pb-condition-form">
                    <input
                      list="pb-condition-options"
                      value={conditionName}
                      placeholder="Condition"
                      aria-label="Condition name"
                      onChange={(event) => setConditionName(event.target.value)}
                    />
                    <datalist id="pb-condition-options">
                      {conditions.map((condition) => (
                        <option key={condition.id} value={condition.name} />
                      ))}
                    </datalist>
                    <input
                      type="number"
                      value={conditionValue}
                      placeholder="Value"
                      aria-label="Condition value"
                      onChange={(event) => setConditionValue(event.target.value)}
                    />
                    <input
                      type="number"
                      value={conditionDuration}
                      placeholder="Rounds"
                      aria-label="Condition duration in rounds"
                      onChange={(event) => setConditionDuration(event.target.value)}
                    />
                    <button
                      type="button"
                      className="pb-small-button is-primary"
                      onClick={addCondition}
                    >
                      Add
                    </button>
                  </div>
                ) : null}
                <p className="pb-hint">
                  Conditions affect the character math. Frightened and round durations tick at the
                  end of the turn; hour- and day-long durations remain manual. A dying character
                  with Hero Points is prompted before the recovery roll.
                </p>
                <div className="pb-subsection" data-testid="refocus-panel">
                  <div className="pb-status-head">
                    <h3>Refocus</h3>
                    <span>10-minute exploration activity · out of combat</span>
                  </div>
                  {derived.focusPointsMax <= 0 ? (
                    <p className="pb-hint">
                      This character has no focus pool, so there is nothing to Refocus.
                    </p>
                  ) : (
                    <>
                      <div className="pb-refocus-row">
                        <span className="pb-refocus-focus">
                          Focus{" "}
                          <strong>
                            {draft.play.focusPoints} / {derived.focusPointsMax}
                          </strong>
                        </span>
                        <span className="pb-refocus-actions">
                          <span className="tiny muted">{REFOCUS_MINUTES} minutes</span>
                          <button
                            type="button"
                            className="pb-small-button is-primary"
                            disabled={!canRunRefocus}
                            onClick={() => void runRefocus()}
                          >
                            {refocusBusy ? "Refocusing…" : "Refocus"}
                          </button>
                        </span>
                      </div>
                      {hasGraveSpellsFeature && !refocusPreview.fullRefill ? (
                        <label className="pb-refocus-check">
                          <input
                            type="checkbox"
                            checked={destroyThrall}
                            disabled={!canEdit || saving || refocusBusy}
                            onChange={(event) => setDestroyThrall(event.target.checked)}
                          />
                          <span>
                            Destroy a thrall when you begin (Grave Spells: regain 2 Focus Points)
                          </span>
                        </label>
                      ) : null}
                      <p className="pb-hint">{refocusHint}</p>
                      {refocusResult ? (
                        <div className="pb-recovery-result pb-refocus-result" role="status">
                          <strong>Refocus complete</strong>
                          <span>
                            Focus {refocusResult.focusBefore} → {refocusResult.focusAfter} /{" "}
                            {refocusResult.focusMax}
                          </span>
                          {refocusResult.notes.map((note) => (
                            <span key={note}>{note}</span>
                          ))}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
                <div className="pb-subsection">
                  <div className="pb-status-head">
                    <h3>Recovery</h3>
                    <span>Server-rolled Medicine</span>
                  </div>
                  <div className="pb-recovery-activities">
                    {RECOVERY_ACTIVITIES.map((activity) => (
                      <button
                        key={activity}
                        type="button"
                        className={`pb-small-button ${
                          recoveryActivity === activity ? "is-primary" : ""
                        }`}
                        disabled={
                          !canEdit ||
                          saving ||
                          (activity !== "stabilize" && recoveryMedicineRank < 1) ||
                          (activity === "battle-medicine" && !recoveryHasBattleMedicine)
                        }
                        onClick={() => {
                          setRecoveryActivity(activity);
                          setRecoveryDc("");
                          setRecoveryResult(null);
                        }}
                      >
                        {recoveryActivityLabel(activity)}
                      </button>
                    ))}
                  </div>
                  <div className="pb-recovery-form">
                    <label className="pb-inline-field">
                      <span>Target</span>
                      <select
                        value={recoveryTargetId || character.id}
                        disabled={!canEdit || recoveryBusy || saving}
                        onChange={(event) => {
                          setRecoveryTargetId(event.target.value);
                          setRecoveryResult(null);
                        }}
                      >
                        <option value={character.id}>{character.name} (self)</option>
                        {recoveryTargets.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.name}
                            {entry.summary
                              ? ` (HP ${entry.summary.currentHp}/${entry.summary.hp})`
                              : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    {recoveryActivity !== "stabilize" ? (
                      <label className="pb-inline-field">
                        <span>DC</span>
                        <select
                          value={recoveryDc || String(recoveryDcs[0] ?? "")}
                          disabled={!canEdit || recoveryBusy || saving || !recoveryDcs.length}
                          onChange={(event) => setRecoveryDc(event.target.value)}
                        >
                          {recoveryDcs.map((entry) => (
                            <option key={entry} value={entry}>
                              DC {entry}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span className="pb-hint">
                        The server verifies the target is dying and computes the DC.
                      </span>
                    )}
                    <button
                      type="button"
                      className="pb-small-button is-primary"
                      disabled={
                        !canEdit ||
                        saving ||
                        recoveryBusy ||
                        (recoveryActivity !== "stabilize" && !recoveryDcs.length) ||
                        (recoveryActivity === "battle-medicine" && !recoveryHasBattleMedicine)
                      }
                      onClick={() => void runRecovery()}
                    >
                      <RollMark />{" "}
                      {recoveryBusy
                        ? "Rolling…"
                        : `Roll ${recoveryActivityLabel(recoveryActivity)}`}
                    </button>
                  </div>
                  <p className="pb-hint">
                    Treat Wounds and Battle Medicine use this character&apos;s Medicine modifier.
                    Stabilize is untrained and requires a dying target. Battle Medicine immunity
                    lasts 1 day (1 hour with Robust Health) and expires automatically.
                  </p>
                  {recoveryResult ? (
                    <div className="pb-recovery-result">
                      <strong>
                        {recoveryActivityLabel(recoveryResult.activity)} on{" "}
                        {recoveryResult.targetName}
                      </strong>
                      <span>
                        DC {recoveryResult.dc} · {recoveryResult.degree.replace("-", " ")} ·
                        Medicine {recoveryResult.roll.total}
                      </span>
                      {recoveryResult.healed ? (
                        <span>Healed {recoveryResult.healed} HP.</span>
                      ) : null}
                      {recoveryResult.damage ? (
                        <span>Dealt {recoveryResult.damage} damage.</span>
                      ) : null}
                      {recoveryResult.notes.map((note) => (
                        <span key={note}>{note}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="pb-subsection">
                  <div className="pb-status-head">
                    <h3>Turn effects</h3>
                    <span>Start / end of turn</span>
                  </div>
                  <div className="pb-temp-hp">
                    <label className="pb-inline-field">
                      <span>Temp HP</span>
                      <input
                        type="number"
                        min={0}
                        max={1_000}
                        value={tempHpInput}
                        aria-label="Temporary hit points"
                        onChange={(event) => setTempHpInput(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="pb-small-button is-primary"
                      disabled={!canEdit}
                      onClick={() => setTempHp(Number(tempHpInput) || 0)}
                    >
                      Set
                    </button>
                    <button
                      type="button"
                      className="pb-small-button"
                      disabled={!canEdit}
                      onClick={() => {
                        setTempHpInput("0");
                        setTempHp(0);
                      }}
                    >
                      Clear
                    </button>
                  </div>
                  <TurnEffectsEditor
                    value={{
                      fastHealing: draft.play.fastHealing,
                      fastHealingActive: draft.play.fastHealingActive,
                      fastHealingNote: draft.play.fastHealingNote,
                      regeneration: draft.play.regeneration,
                      regenerationActive: draft.play.regenerationActive,
                      regenerationNote: draft.play.regenerationNote,
                      regenerationDeactivatedBy: draft.play.regenerationDeactivatedBy,
                      persistentDamage: draft.play.persistentDamage,
                    }}
                    disabled={!canEdit || saving}
                    onChange={(next) =>
                      void persist((currentDraft) => ({
                        ...currentDraft,
                        play: { ...currentDraft.play, ...next },
                      }))
                    }
                  />
                  <p className="pb-hint">
                    Fast healing and regeneration apply at the start of the turn; persistent damage
                    rolls at the end. <strong>End turn</strong> uses these values.
                  </p>
                </div>
                <div className="pb-subsection">
                  <div className="pb-status-head">
                    <h3>Afflictions</h3>
                    {canEdit ? (
                      <button
                        type="button"
                        className="pb-small-button"
                        onClick={openAfflictionForm}
                      >
                        <Plus size={12} /> Add affliction
                      </button>
                    ) : null}
                  </div>
                  {draft.play.afflictions.length ? (
                    <div className="pb-affliction-list">
                      {draft.play.afflictions.map((affliction) => (
                        <div className="pb-affliction" key={affliction.id}>
                          <div className="pb-affliction-head">
                            <Tag
                              tone={
                                affliction.type === "curse"
                                  ? "violet"
                                  : affliction.type === "disease"
                                    ? "green"
                                    : "red"
                              }
                            >
                              {afflictionTypeLabel(affliction.type)}
                            </Tag>
                            <strong>{affliction.name}</strong>
                            <span className="tiny muted">
                              Stage {affliction.stage}/{affliction.stageMax} · DC {affliction.dc}{" "}
                              {titleCase(affliction.save)}
                            </span>
                          </div>
                          <div className="pb-affliction-meta">
                            {affliction.onsetRemaining !== null && affliction.onsetRemaining > 0 ? (
                              <span className="tiny muted">
                                Onset: {affliction.onsetRemaining} round
                                {affliction.onsetRemaining === 1 ? "" : "s"} left
                              </span>
                            ) : affliction.interval ? (
                              <span className="tiny muted">Save every {affliction.interval}</span>
                            ) : (
                              <span className="tiny muted">No periodic save</span>
                            )}
                            <span className="tiny muted">
                              {affliction.duration
                                ? affliction.durationRemaining === null
                                  ? `Max ${affliction.duration} (manual)`
                                  : formatAfflictionDuration(affliction.durationRemaining)
                                : "Until cured"}
                            </span>
                            {affliction.virulent ? (
                              <span className="tiny muted">
                                Virulent
                                {affliction.virulentSuccesses ? " · one success banked" : ""}
                              </span>
                            ) : null}
                          </div>
                          {affliction.notes ? (
                            <p className="tiny muted">{affliction.notes}</p>
                          ) : null}
                          <div className="pb-affliction-actions">
                            {affliction.sourceId ? (
                              <Link
                                className="pb-link tiny"
                                to={`/library/affliction/${affliction.sourceId}`}
                              >
                                Compendium
                              </Link>
                            ) : null}
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              onClick={() => rollAfflictionSave(affliction)}
                            >
                              <Dices size={12} /> Roll {titleCase(affliction.save)} save
                            </button>
                            <button
                              type="button"
                              className="pb-small-button"
                              disabled={!canEdit}
                              onClick={() => void removeAffliction(affliction)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="pb-empty">No active afflictions.</p>
                  )}
                  <p className="pb-hint">
                    A long rest advances timed maximum durations by eight hours and ends an
                    affliction whose maximum duration runs out.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <div className="pb-dice-wrap">
        {trayOpen ? (
          <div className="pb-dice-tray">
            <div className="pb-dice-tray-head">
              <strong>Dice Tray</strong>
              <button type="button" aria-label="Close dice tray" onClick={() => setTrayOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="pb-dice-buttons">
              {[4, 6, 8, 10, 12, 20].map((sides) => (
                <button
                  key={sides}
                  type="button"
                  onClick={() => postRoll(`1d${sides}`, `d${sides}`, null)}
                >
                  d{sides}
                </button>
              ))}
            </div>
            <form
              className="pb-dice-form"
              onSubmit={(event) => {
                event.preventDefault();
                postRoll(trayFormula, trayFormula, null);
              }}
            >
              <input
                value={trayFormula}
                aria-label="Dice formula"
                onChange={(event) => setTrayFormula(event.target.value)}
              />
              <button type="submit" className="pb-small-button is-primary">
                Roll
              </button>
            </form>
            {lastRoll ? (
              <div className="pb-last-roll">
                <span>{lastRoll.label}</span>
                <strong>{lastRoll.total}</strong>
                <em>{lastRoll.breakdown}</em>
              </div>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          className="pb-dice-fab"
          aria-label={trayOpen ? "Close dice tray" : "Open dice tray"}
          onClick={() => setTrayOpen((open) => !open)}
        >
          <Dices size={24} />
        </button>
      </div>
      {builderOpen && canEdit ? (
        <div className="pb-builder-overlay">
          <Suspense fallback={<Spinner label="Opening the planner…" />}>
            <CharacterBuilderPage
              characterId={character.id}
              onClose={() => {
                setBuilderOpen(false);
                void load();
              }}
              onDeleted={() => {
                setBuilderOpen(false);
                if (onClose) onClose();
                else if (character.campaignId) navigate(`/campaigns/${character.campaignId}`);
                else navigate("/campaigns");
              }}
            />
          </Suspense>
        </div>
      ) : null}
      <LongRestModal
        open={restOpen}
        onClose={() => setRestOpen(false)}
        draft={draft}
        derived={derived}
        preparedCaster={preparedCaster}
        onRest={(result) => void takeLongRest(result)}
        elevated={mode === "overlay"}
      />
      {character && moveOpen ? (
        <MoveCampaignWizard
          open
          character={character}
          elevated={mode === "overlay"}
          onClose={() => setMoveOpen(false)}
          onMoved={() => {
            setMoveOpen(false);
            if (mode === "overlay") onClose?.();
            else void load({ silent: true });
          }}
        />
      ) : null}
      {runesmithEtchTarget ? (
        <Modal
          open
          onClose={() => setRunesmithEtchTarget(null)}
          title={runesmithEtchTarget.replaceId ? "Re-etch rune" : "Etch rune"}
          subtitle="Choose a base rune from the repertoire."
          elevated={mode === "overlay"}
          wide
          footer={
            <Button variant="ghost" onClick={() => setRunesmithEtchTarget(null)}>
              Close
            </Button>
          }
        >
          <div className="stack">
            {runesmithBaseRunes.length ? (
              <div className="pb-stack">
                {runesmithBaseRunes.map((rune) => (
                  <div className="pb-feat-row" key={rune.id}>
                    <div>
                      <strong>{rune.name}</strong>
                      <span>Level {rune.level}</span>
                    </div>
                    <Button
                      size="sm"
                      aria-label={`${
                        runesmithEtchTarget.replaceId ? "Re-etch with" : "Etch"
                      } ${rune.name}`}
                      onClick={() => void etchRunesmithRune(rune.id)}
                    >
                      {runesmithEtchTarget.replaceId ? "Re-etch" : "Etch"}
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="pb-empty">
                No available base runes. Add a base rune to the repertoire, or remove an existing
                etching first.
              </p>
            )}
            <p className="pb-hint">
              Re-etching replaces the base rune, clears its diacritic, and resets the target to the
              rune's default. It takes 10 minutes or happens during daily preparations.
            </p>
          </div>
        </Modal>
      ) : null}
      {runeTarget ? (
        <Modal
          open
          onClose={() => setRuneTargetId(null)}
          title={`Runes for ${runeTarget.name}`}
          subtitle="Etching consumes one rune item from the pack. Detaching returns it."
          elevated={mode === "overlay"}
          wide
          footer={
            <Button variant="ghost" onClick={() => setRuneTargetId(null)}>
              Close
            </Button>
          }
        >
          <div className="stack">
            <p className="tiny muted">
              {runeTargetSlots
                ? `${runeTargetPropertyCount}/${runeTargetSlots} property rune slots used.`
                : "No property rune slots; add a potency rune first."}
            </p>
            <div className="pb-subsection">
              <h3>Etched runes</h3>
              {runeTargetRunes.length ? (
                <div className="chip-row">
                  {runeTargetRunes.map((rune) => (
                    <Tag key={rune.id} tone={runeCategory(rune) === "property" ? "violet" : "gold"}>
                      {rune.name}
                      <button
                        type="button"
                        className="tag-remove"
                        aria-label={`Detach ${rune.name}`}
                        onClick={() => void detachEquipmentRune(runeTarget.id, rune.id, rune.name)}
                      >
                        x
                      </button>
                    </Tag>
                  ))}
                </div>
              ) : (
                <p className="pb-empty">No runes etched.</p>
              )}
            </div>
            <div className="pb-subsection">
              <h3>Runes in pack</h3>
              {runeTargetAvailable.length ? (
                <div className="pb-stack">
                  {runeTargetAvailable.map((rune) => {
                    const blocked =
                      rune.category === "property" && runeTargetPropertyCount >= runeTargetSlots;
                    return (
                      <div className="pb-feat-row" key={rune.itemId}>
                        <div>
                          <strong>{rune.name}</strong>
                          <span>
                            Level {rune.level} · x{rune.quantity}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          disabled={!canEdit || blocked}
                          aria-label={`Etch ${rune.name} onto ${runeTarget.name}`}
                          title={
                            blocked
                              ? "Fill or add a potency rune before etching more property runes."
                              : undefined
                          }
                          onClick={() => void etchEquipmentRune(runeTarget.id, rune.itemId)}
                        >
                          Etch
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="pb-empty">
                  No matching rune items in the pack. Buy runes from the Gear catalogue first.
                </p>
              )}
            </div>
            <p className="pb-hint">
              Fundamental runes replace the previous rune of the same category; the replaced rune
              returns to the pack. Property runes need a potency rune with open slots.
            </p>
          </div>
        </Modal>
      ) : null}
      <AfflictionPicker
        open={afflictionPickerOpen}
        onClose={() => setAfflictionPickerOpen(false)}
        initialQuery={afflictionPickerQuery}
        elevated={mode === "overlay"}
        onSelect={applyCompendiumAffliction}
      />
      <Modal
        open={afflictionOpen}
        onClose={() => setAfflictionOpen(false)}
        title="Add affliction"
        subtitle="Track a poison, disease, or curse with its recovery saves."
        elevated={mode === "overlay"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAfflictionOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!afflictionName.trim()}
              onClick={() => void addAffliction()}
            >
              Add affliction
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="row-between">
            <p className="tiny muted">
              Pick a published statblock, or start from a recovery-frame template.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setAfflictionOpen(false);
                openAfflictionPicker();
              }}
            >
              Browse compendium
            </Button>
          </div>
          <Field
            label="Template"
            hint="Templates fill the recovery frame. Every field stays editable."
          >
            <Select
              value={afflictionPresetId}
              onChange={(event) => selectAfflictionPreset(event.target.value)}
            >
              <option value="">Custom / compendium entry</option>
              {AFFLICTION_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Name">
            <Input
              value={afflictionName}
              maxLength={80}
              onChange={(event) => setAfflictionName(event.target.value)}
            />
          </Field>
          <div className="pb-affliction-form-grid">
            <Field label="Recovery DC">
              <Input
                type="number"
                min={1}
                max={60}
                value={afflictionDc}
                onChange={(event) => setAfflictionDc(event.target.value)}
              />
            </Field>
            <Field label="Save">
              <Select
                value={afflictionSave}
                onChange={(event) => setAfflictionSave(event.target.value as SaveKey)}
              >
                <option value="fortitude">Fortitude</option>
                <option value="reflex">Reflex</option>
                <option value="will">Will</option>
              </Select>
            </Field>
            <Field label="Onset">
              <Input
                value={afflictionOnset}
                placeholder="e.g. 1 round"
                maxLength={40}
                onChange={(event) => setAfflictionOnset(event.target.value)}
              />
            </Field>
            <Field label="Save interval">
              <Input
                value={afflictionInterval}
                placeholder="e.g. 1 day"
                maxLength={40}
                onChange={(event) => setAfflictionInterval(event.target.value)}
              />
            </Field>
            <Field label="Maximum duration">
              <Input
                value={afflictionDuration}
                placeholder="e.g. 7 days"
                maxLength={40}
                onChange={(event) => setAfflictionDuration(event.target.value)}
              />
            </Field>
          </div>
          <Toggle
            checked={afflictionVirulent}
            onChange={setAfflictionVirulent}
            label="Virulent (two consecutive successes per stage)"
          />
          <Field
            label="Notes / stages"
            hint="Stage text is kept here; its effects stay manual at the table."
          >
            <Textarea
              value={afflictionNotes}
              maxLength={1000}
              rows={3}
              onChange={(event) => setAfflictionNotes(event.target.value)}
            />
          </Field>
          <p className="tiny muted">
            Round-based onset and intervals can be advanced in the dice log. Day- or hour-based
            intervals stay manual; a long rest advances the maximum duration by eight hours.
          </p>
        </div>
      </Modal>
      <DailyPreparationsModal
        open={prepOpen}
        onClose={() => setPrepOpen(false)}
        draft={draft}
        context={context}
        derived={derived}
        onApply={(next) => void applyPreparations(next)}
        elevated={mode === "overlay"}
      />
      {giveEntry ? (
        <Modal
          open
          onClose={() => {
            if (!giveSaving) setGiveEntry(null);
          }}
          title={`Give ${giveDisplayName}`}
          subtitle="Transfer to another character in this campaign."
          elevated={mode === "overlay"}
          footer={
            <>
              <Button variant="ghost" disabled={giveSaving} onClick={() => setGiveEntry(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={giveSaving}
                disabled={!giveTargetId || giveTargets.length === 0}
                onClick={() => void giveItem()}
              >
                Give item
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label="Recipient">
              <Select
                value={giveTargetId}
                onChange={(event) => setGiveTargetId(event.target.value)}
              >
                <option value="">
                  {giveTargets.length ? "Choose a character…" : "No other characters found"}
                </option>
                {giveTargets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name}
                    {target.ownerName ? ` (${target.ownerName})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Quantity" hint={`This stack has ${giveEntry.quantity}.`}>
              <Input
                type="number"
                min={1}
                max={giveEntry.quantity}
                value={giveQuantity}
                onChange={(event) => setGiveQuantity(event.target.value)}
              />
            </Field>
            {giveError ? <div className="auth-error">{giveError}</div> : null}
          </div>
        </Modal>
      ) : null}
      <Modal
        open={customItemOpen}
        onClose={() => {
          if (!customItemSaving) setCustomItemOpen(false);
        }}
        title="Add custom item"
        subtitle="Track a homebrew, story, or improvised item on this sheet."
        elevated={mode === "overlay"}
        footer={
          <>
            <Button
              variant="ghost"
              disabled={customItemSaving}
              onClick={() => setCustomItemOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={customItemSaving}
              disabled={!customItemName.trim()}
              onClick={() => void addCustomItem()}
            >
              Add item
            </Button>
          </>
        }
      >
        <div className="stack">
          <Field label="Item name">
            <Input
              autoFocus
              value={customItemName}
              maxLength={120}
              onChange={(event) => setCustomItemName(event.target.value)}
            />
          </Field>
          <Field label="Quantity">
            <Input
              type="number"
              min={1}
              max={999}
              value={customItemQuantity}
              onChange={(event) => setCustomItemQuantity(event.target.value)}
            />
          </Field>
          <Field label="Description" hint="Optional. Plain text is fine.">
            <Textarea
              rows={5}
              value={customItemDescription}
              maxLength={4000}
              onChange={(event) => setCustomItemDescription(event.target.value)}
            />
          </Field>
        </div>
      </Modal>
      {learnOpen ? (
        <SpellPicker
          open
          onClose={() => setLearnOpen(false)}
          rank={null}
          maxRank={derived.maxSpellRank}
          tradition={derived.casterTradition}
          classTrait={context.classData?.name.toLowerCase()}
          expanded={draft.contentMode === "expanded"}
          onExpandedChange={() => undefined}
          contentModeLocked
          legacyDefault={draft.includeLegacy}
          sourcePacks={character?.campaignSourcePacks}
          legacyLocked
          excludeIds={[
            ...sourceSpellIds(draft, classData),
            ...derived.grantedSpells.map((spell) => spell.id),
          ]}
          confirmLabelFor={(spell) =>
            `Learn for ${formatCp(learnSpellCostCp(spell))} · DC ${learnSpellDc(spell.rank)}`
          }
          onSelect={(spell) => void learnSpell(spell)}
        />
      ) : null}
      {itemCast ? (
        <SpellPicker
          open
          onClose={() => setItemCast(null)}
          rank={null}
          maxRank={itemCast.rank}
          ritual={false}
          tradition={
            [
              ...new Set(
                [derived.casterTradition, derived.multiclassCaster?.tradition].filter(
                  (tradition): tradition is NonNullable<typeof tradition> => Boolean(tradition)
                )
              ),
            ].join(",") || null
          }
          classTrait={context.classData?.name.toLowerCase()}
          expanded={draft.contentMode === "expanded"}
          onExpandedChange={() => undefined}
          contentModeLocked
          legacyDefault={draft.includeLegacy}
          sourcePacks={character?.campaignSourcePacks}
          legacyLocked
          requiredTrait={itemCast.item.name.startsWith("Cyrusian Wand") ? "illusion" : undefined}
          confirmLabel={itemCast.kind === "wand" ? "Cast from wand" : "Cast from scroll"}
          onSelect={(spell) => void castItemSpell(spell)}
        />
      ) : null}
      {itemCastResult ? (
        <Modal
          open
          onClose={() => setItemCastResult(null)}
          title={itemCastResult.spell.name}
          subtitle={`Cast from ${itemCastResult.itemName} at rank ${itemCastResult.rank}`}
          elevated={mode === "overlay"}
          footer={
            <Button variant="ghost" onClick={() => setItemCastResult(null)}>
              Close
            </Button>
          }
        >
          {(() => {
            const spell = itemCastResult.spell;
            const attack =
              derived.spellAttack ??
              derived.multiclassCaster?.spellAttack ??
              derived.focusSpellAttack ??
              derived.innateSpellAttack ??
              null;
            const parts = spellRollParts(spell, itemCastResult.rank);
            const requiresAttack = spellRequiresAttackRoll(spell);
            return (
              <div className="stack">
                <p className="tiny muted">
                  {requiresAttack
                    ? "Roll the spell attack, then roll damage only if it hits."
                    : "Roll the spell's damage or healing after resolving the effect."}
                </p>
                {spell.defense?.save ? (
                  <p className="tiny muted">
                    {spell.defense.basic ? "Basic " : ""}
                    {titleCase(spell.defense.save)} save.
                  </p>
                ) : null}
                <div className="pb-row-actions">
                  {requiresAttack && attack !== null ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Dices size={12} />}
                        onClick={() =>
                          postRoll(
                            `1d20${signed(attack)}`,
                            `${spell.name} spell attack`,
                            undefined,
                            undefined,
                            false,
                            { rollKind: "attack" }
                          )
                        }
                      >
                        Attack {signed(attack)}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          postRoll(
                            applyAttackPenalty(`1d20${signed(attack)}`, 5),
                            `${spell.name} spell attack (2nd)`,
                            undefined,
                            undefined,
                            false,
                            { rollKind: "attack" }
                          )
                        }
                      >
                        2nd
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          postRoll(
                            applyAttackPenalty(`1d20${signed(attack)}`, 10),
                            `${spell.name} spell attack (3rd)`,
                            undefined,
                            undefined,
                            false,
                            { rollKind: "attack" }
                          )
                        }
                      >
                        3rd
                      </Button>
                    </>
                  ) : null}
                  {parts.map((part, index) => (
                    <Button
                      key={`${part.formula}-${part.type}-${index}`}
                      size="sm"
                      variant="ghost"
                      title={part.rollLabel}
                      onClick={() =>
                        postRoll(
                          part.formula,
                          part.rollLabel,
                          null,
                          undefined,
                          false,
                          spellPartRollMeta(part)
                        )
                      }
                    >
                      {part.healing ? "Heal" : "Damage"} {part.label}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })()}
        </Modal>
      ) : null}
      {staffCast ? (
        <Modal
          open
          onClose={() => setStaffCast(null)}
          title={staffCast.item.name}
          subtitle="Cast a spell from the staff"
          elevated={mode === "overlay"}
          footer={
            <Button variant="ghost" onClick={() => setStaffCast(null)}>
              Close
            </Button>
          }
        >
          {(() => {
            const pool = staffPool(staffCast.item);
            const ranks = [...new Set(staffCast.spells.map((entry) => entry.rank))].sort(
              (left, right) => left - right
            );
            return (
              <div className="stack">
                <p className="muted small">
                  {pool.remaining} / {pool.max} charges. Cantrips are free; ranked spells cost
                  charges equal to their rank.
                  {isPreparedCasterClass(classData?.name)
                    ? ""
                    : " A spontaneous caster can spend 1 charge and a slot of that rank."}
                </p>
                {ranks.map((rank) => (
                  <div key={rank}>
                    <h4>{rank === 0 ? "Cantrips" : `Rank ${rank}`}</h4>
                    <div className="chip-row">
                      {staffCast.spells
                        .filter((entry) => entry.rank === rank)
                        .map(({ spell, rank: spellRank }) => (
                          <span
                            key={`${spell.id}:${spellRank}`}
                            style={{ display: "inline-flex", gap: 4 }}
                          >
                            <Button
                              size="sm"
                              disabled={
                                !canEdit ||
                                spellRank > pool.remaining ||
                                !staffSpellCastable(spell, spellRank)
                              }
                              onClick={() => void castStaffSpell(staffCast.item, spell, spellRank)}
                            >
                              {spell.name}
                              {spellRank
                                ? ` · ${spellRank} charge${spellRank === 1 ? "" : "s"}`
                                : ""}
                            </Button>
                            {spellRank && staffSlotCasting ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={
                                  !canEdit ||
                                  pool.remaining < 1 ||
                                  staffSlotRemaining(spellRank, spell) <= 0
                                }
                                aria-label={`Cast ${spell.name} using a rank ${spellRank} slot`}
                                title={`Use a rank ${spellRank} spell slot and 1 staff charge`}
                                onClick={() =>
                                  void castStaffSpellWithSlot(staffCast.item, spell, spellRank)
                                }
                              >
                                Slot
                              </Button>
                            ) : null}
                          </span>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </Modal>
      ) : null}
      {pendingArea ? (
        <Modal
          open
          onClose={() => setPendingArea(null)}
          title="Place area on the map?"
          subtitle={`${pendingArea.label} · ${pendingArea.size} ft. ${pendingArea.kind}`}
          elevated={mode === "overlay"}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPendingArea(null)}>
                Skip
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const request = pendingArea;
                  setPendingArea(null);
                  onCastArea?.(request);
                }}
              >
                Place area
              </Button>
            </>
          }
        >
          <div className="stack">
            <p>
              <strong>{pendingArea.label}</strong> creates a {pendingArea.size}-ft.{" "}
              {pendingArea.kind}.
            </p>
            {pendingArea.effect ? <p className="small">{pendingArea.effect}</p> : null}
            <p className="small">
              {pendingArea.sustained
                ? `Sustained: lasts until the end of your next turn. Sustain it from the area list to extend it${
                    pendingArea.maxDurationRounds
                      ? ` (up to ${pendingArea.maxDurationRounds} rounds)`
                      : ""
                  }.`
                : pendingArea.durationRounds
                  ? `The marker lasts ${pendingArea.durationRounds} round${
                      pendingArea.durationRounds === 1 ? "" : "s"
                    }.`
                  : pendingArea.transient
                    ? "This spell is instantaneous; its marker clears when the round advances."
                    : "No round duration was parsed, so the marker stays until manually cleared."}
            </p>
            <p className="tiny muted">
              Placing the area is optional. Skip to keep the cast without a map marker.
            </p>
          </div>
        </Modal>
      ) : null}
      {pendingSummon && character?.campaignId ? (
        <SummonPlacement
          key={`${character.id}:${pendingSummon.id}`}
          summon={pendingSummon}
          campaignId={character.campaignId}
          characterId={character.id}
          onClose={() => setPendingSummon(null)}
        />
      ) : null}
      {pendingThrall && pendingThrallProfile && character?.campaignId ? (
        <Modal
          open
          onClose={() => {
            if (!thrallBusy) setPendingThrall(null);
          }}
          title="Place thralls on the map?"
          subtitle={`Create Thrall · ${character.name}`}
          elevated={mode === "overlay"}
          footer={
            <>
              <Button variant="ghost" disabled={thrallBusy} onClick={() => setPendingThrall(null)}>
                Skip
              </Button>
              <Button variant="primary" loading={thrallBusy} onClick={placeThralls}>
                Place {pendingThrall.count} thrall{pendingThrall.count === 1 ? "" : "s"}
              </Button>
            </>
          }
        >
          <div className="stack">
            <p>
              Create Thrall conjures two thralls in unoccupied squares within 30 feet, or one thrall
              that you immediately Command.
            </p>
            <Field label="Thralls to create">
              <Select
                value={String(pendingThrall.count)}
                disabled={thrallBusy}
                onChange={(event) =>
                  setPendingThrall((current) =>
                    current
                      ? {
                          ...current,
                          count: Math.max(
                            1,
                            Math.min(current.max, Math.round(Number(event.target.value) || 1))
                          ),
                        }
                      : current
                  )
                }
              >
                <option value="1">1 thrall (and immediately Command it)</option>
                <option value="2">2 thralls</option>
                {pendingThrall.max >= 3 ? (
                  <option value="3">3 thralls (Thrall Proliferation)</option>
                ) : null}
              </Select>
            </Field>
            <Field label="Thrall size">
              <Select
                value={pendingThrall.size}
                disabled={thrallBusy}
                onChange={(event) =>
                  setPendingThrall((current) =>
                    current
                      ? {
                          ...current,
                          size: event.target.value === "small" ? "small" : "medium",
                        }
                      : current
                  )
                }
              >
                <option value="medium">Medium</option>
                <option value="small">Small</option>
              </Select>
            </Field>
            <p className="small">
              Each thrall is a level -1 mindless undead with 1 HP, Speed{" "}
              {pendingThrallProfile.speed} ft., and a temporary character sheet. Its Strike uses
              your spell attack modifier ({signed(pendingThrallProfile.spellAttack)}) and deals{" "}
              {pendingThrallProfile.damageFormula} damage.
            </p>
            <p className="tiny muted">
              Thralls appear in unoccupied squares within 30 feet of {character.name}&apos;s token
              on the active scene (or near the scene center if that token is not on the scene).
              Select a thrall token to open its temporary sheet and roll from it.
            </p>
          </div>
        </Modal>
      ) : null}
      {staffEffect ? (
        <Modal
          open
          onClose={() => setStaffEffect(null)}
          title={`${staffEffect.name} effects`}
          subtitle="Bonuses, checks, and triggered effects"
          elevated={mode === "overlay"}
          footer={
            <Button variant="ghost" onClick={() => setStaffEffect(null)}>
              Close
            </Button>
          }
        >
          <div className="stack">
            {staffEffectDetails ? (
              <>
                <p>{staffEffectDetails.summary}</p>
                {staffEffectDetails.bonuses.length ? (
                  <div className="stack">
                    <h4>Bonuses</h4>
                    {staffEffectDetails.bonuses.map((bonus, index) => (
                      <div key={`${bonus.label}-${index}`} className="stack">
                        <p className="small">
                          +{bonus.amount} {bonus.bonusType} bonus to {bonus.label}
                        </p>
                        <div className="chip-row">
                          {bonus.skills.map((skill) => (
                            <Button
                              key={skill}
                              size="sm"
                              onClick={() =>
                                rollStaffBonus(staffEffect, bonus, { kind: "skill", skill })
                              }
                            >
                              Roll {titleCase(skill)} {signed(bonus.amount)}
                            </Button>
                          ))}
                          {bonus.saves.map((save) => (
                            <Button
                              key={save}
                              size="sm"
                              onClick={() =>
                                rollStaffBonus(staffEffect, bonus, { kind: "save", save })
                              }
                            >
                              Roll {SAVE_LABELS[save]} {signed(bonus.amount)}
                            </Button>
                          ))}
                          {bonus.initiative ? (
                            <span className="tiny muted">
                              Initiative bonus applies while the staff is equipped.
                            </span>
                          ) : null}
                          {bonus.manual ? (
                            <span className="tiny muted">
                              Apply this conditional bonus at the table.
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {staffEffectDetails.resistances.length ? (
                  <div>
                    <h4>Resistances</h4>
                    {staffEffectDetails.resistances.map((resistance) => (
                      <p key={`${resistance.type}-${resistance.value}`} className="small">
                        Resistance {resistance.value} to {resistance.type} while equipped.
                      </p>
                    ))}
                  </div>
                ) : null}
                {staffEffectDetails.healingBonus ? (
                  <p className="small">
                    +{staffEffectDetails.healingBonus} item bonus to Hit Points restored by Heal
                    from your spell slots or the staff.
                  </p>
                ) : null}
                {staffEffectDetails.triggers.length ? (
                  <div className="stack">
                    <h4>Triggered effects</h4>
                    {staffEffectDetails.triggers.map((trigger) => (
                      <div key={trigger.text} className="stack">
                        <p className="small">{trigger.text}</p>
                        <div>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => postStaffTrigger(staffEffect, trigger.text)}
                          >
                            Post trigger to chat
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p>No special staff effect was found in the item text.</p>
            )}
            <p className="tiny muted">
              Charges, spell casting, and spell slots are tracked. Conditional bonuses use the roll
              buttons above; triggered effects post a reminder for the table.
            </p>
            <a className="pb-link" href={`/library/equipment/${staffEffect.id}`}>
              Open the full item page
            </a>
          </div>
        </Modal>
      ) : null}
      {staffCharge ? (
        <Modal
          open
          onClose={() => setStaffCharge(null)}
          title={`Charge ${staffCharge.name}`}
          subtitle="Prepare the staff for the day"
          elevated={mode === "overlay"}
          footer={
            <Button variant="ghost" onClick={() => setStaffCharge(null)}>
              Close
            </Button>
          }
        >
          <div className="stack">
            <p className="muted small">
              Daily preparation gives the staff charges equal to your highest spell slot. A prepared
              caster can expend one additional slot once per day to add its rank.
            </p>
            <div className="chip-row">
              <Button
                size="sm"
                aria-label={`Prepare ${staffCharge.name} for today`}
                disabled={Boolean(
                  draft.equipment.find((entry) => entry.itemId === staffCharge.id)?.staffPrepared
                )}
                onClick={() => void chargeStaff(staffCharge, "prepare")}
              >
                Prepare for today ({Math.max(0, staffChargeBaseRank)})
              </Button>
              {staffPreparedCharges
                ? Array.from(
                    { length: Math.min(10, Math.max(0, staffChargeBaseRank)) },
                    (_, index) => index + 1
                  ).map((rank) => {
                    const chargeEntry = draft.equipment.find(
                      (entry) => entry.itemId === staffCharge.id
                    );
                    return (
                      <Button
                        key={rank}
                        size="sm"
                        disabled={Boolean(
                          chargeEntry?.staffSlotSpent || staffSlotRemaining(rank) <= 0
                        )}
                        onClick={() => void chargeStaff(staffCharge, "expend", rank)}
                      >
                        Expend rank {rank}
                      </Button>
                    );
                  })
                : null}
            </div>
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void chargeStaff(staffCharge, "clear")}
              >
                Clear charges
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {ritualView ? (
        <Modal
          open
          onClose={() => setRitualView(null)}
          title={ritualView.name}
          subtitle={`Ritual · Rank ${ritualView.rank}`}
          elevated={mode === "overlay"}
          wide
          footer={
            <Button variant="ghost" onClick={() => setRitualView(null)}>
              Close
            </Button>
          }
        >
          {(() => {
            const primary = ritualPrimaryCheckInfo(ritualView.description, ritualView.ritualData);
            const detected = primary?.skills[0] ?? null;
            const selected = draft.spells.ritualSkills?.[ritualView.id] ?? "";
            const seen = new Set<string>();
            const options = [
              { value: "perception", label: "Perception" },
              ...(derived?.skills ?? []).map((skill) => ({
                value: skill.id,
                label: skill.name,
              })),
              ...(derived?.lore ?? []).map((lore) => ({
                value: lore.name,
                label: lore.name,
              })),
            ].filter((option) => {
              if (seen.has(option.value)) return false;
              seen.add(option.value);
              return true;
            });
            return (
              <div className="stack">
                <div className="chip-row">
                  <Tag>Rank {ritualView.rank}</Tag>
                  {ritualView.actions ? <ActionCost actions={ritualView.actions} /> : null}
                </div>
                {ritualView.cost ? (
                  <p>
                    <strong>Cost</strong> {ritualView.cost}
                  </p>
                ) : null}
                {ritualView.requirements ? (
                  <p>
                    <strong>Requirements</strong> {ritualView.requirements}
                  </p>
                ) : null}
                {primary ? (
                  <p>
                    <strong>Primary check</strong> {primary.text}
                  </p>
                ) : null}
                {ritualView.ritualData?.secondaryCasters ? (
                  <>
                    <p>
                      <strong>Secondary casters</strong> {ritualView.ritualData.secondaryCasters}
                      {ritualView.ritualData.secondaryChecks
                        ? ` — ${ritualView.ritualData.secondaryChecks}`
                        : ""}
                    </p>
                    <p className="tiny muted">
                      Secondary caster checks are resolved manually; the primary-check button only
                      rolls the primary caster's skill.
                    </p>
                  </>
                ) : null}
                <Field
                  label="Primary check"
                  hint={
                    primary
                      ? `${primary.structured ? "Compendium" : "Detected"} primary check: ${primary.text}.`
                      : "The data does not name a primary check. Choose one manually."
                  }
                >
                  <Select
                    value={selected}
                    onChange={(event) => void setRitualSkill(ritualView.id, event.target.value)}
                  >
                    <option value="">
                      {primary && primary.skills.length > 1
                        ? `Choose one of: ${primary.skills.map(titleCase).join(", ")}`
                        : detected
                          ? `Use detected: ${titleCase(detected)}`
                          : "Choose a skill…"}
                    </option>
                    {options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div>
                  <Button size="sm" icon={<RollMark />} onClick={() => rollRitual(ritualView)}>
                    Roll primary check
                  </Button>
                </div>
                <RichText html={ritualView.description} />
              </div>
            );
          })()}
        </Modal>
      ) : null}
      <Modal
        open={Boolean(customItemView)}
        onClose={() => setCustomItemView(null)}
        title={customItemView?.name ?? "Custom item"}
        subtitle="Custom inventory item"
        elevated={mode === "overlay"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCustomItemView(null)}>
              Close
            </Button>
            {customItemView && canEdit ? (
              <Button
                variant="danger"
                onClick={() => {
                  if (customItemView) void removeCustomItem(customItemView.id);
                }}
              >
                Remove from inventory
              </Button>
            ) : null}
          </>
        }
      >
        <p className="custom-item-description">
          {customItemView?.description || "No description recorded."}
        </p>
      </Modal>
      <KitContentsModal
        open={Boolean(kitViewItemId)}
        onClose={() => {
          if (!kitUnpacking) setKitViewItemId(null);
        }}
        item={kitViewItem}
        entry={kitViewEntry}
        contents={kitViewContents}
        canEdit={canEdit}
        busyPath={kitUnpacking}
        onTake={(path) => void takeKitItem(path)}
        mode={mode}
      />
      <Modal
        open={Boolean(conflict)}
        onClose={() => undefined}
        closeOnBackdrop={false}
        title="This sheet changed elsewhere"
        subtitle="Another tab, device, or the GM saved this character while you were editing."
        elevated={mode === "overlay"}
        footer={
          <>
            <Button variant="ghost" onClick={() => void applyServerVersion()}>
              Reload their version
            </Button>
            <Button
              variant="primary"
              icon={<CircleAlert size={15} />}
              onClick={() => void keepLocalVersion()}
            >
              Keep my changes
            </Button>
          </>
        }
      >
        <p className="muted small">
          Reloading replaces your unsaved edits with the version saved{" "}
          {conflict ? new Date(conflict.updatedAt).toLocaleString() : "on the server"}. Keeping your
          changes overwrites that newer save.
        </p>
      </Modal>
      <MathModal
        open={mathOpen}
        onClose={() => setMathOpen(false)}
        derived={derived}
        elevated={mode === "overlay"}
      />
      <CompendiumPreviewModal
        href={previewPath}
        elevated={mode === "overlay"}
        onClose={() => setPreviewPath(null)}
      />
      <RollTargetPicker
        open={targetPickerOpen}
        title="Roll target"
        subtitle="Choose a token on the active scene to attach to attack, damage, and healing rolls. Choose Roll untargeted to clear it; nothing is applied until the GM confirms from the roll card."
        tokens={pickerTokens}
        selectedTokenId={rollTargetId}
        elevated={mode === "overlay"}
        onClose={() => setTargetPickerOpen(false)}
        onChoose={(token) => {
          setRollTargetId(token?.id ?? null);
          setTargetPickerOpen(false);
        }}
      />
      {rollReveal ? (
        <DiceRollOverlay
          key={rollReveal.id}
          roll={rollReveal.result}
          roller={character?.name}
          onDone={() => setRollReveal(null)}
        />
      ) : null}
    </div>
  );
}
