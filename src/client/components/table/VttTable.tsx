import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  Map,
  PanelRight,
  Pin,
  Plus,
  Swords,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { TokenContextMenu, type TokenMenuItem, type TokenMenuSection } from "./TokenContextMenu";
import type {
  CampaignTable,
  CharacterRecord,
  DamageMetadata,
  DiceRollMeta,
  InitiativeEntry,
  MapLayerSettings,
  Monster,
  PublicUser,
  RollResult,
  Scene,
  SceneProp,
  Token,
  TokenDamagePart,
  Wall,
  WallKind,
} from "../../../shared/types";
import type { BuiltinProp } from "../../../shared/builtinProps";
import type { ClientToServerEvents } from "../../../shared/types";
import { SAVE_LABELS } from "../../../shared/types";
import { DEGREE_LABELS, rollFormula, signed } from "../../../shared/dice";
import { suggestedTokenPosition } from "../../../shared/tokens";
import { tokenEditExpectation } from "../../../shared/staleEdits";
import { effectiveMapLayers } from "../../../shared/mapLayers";
import { filterInitiativeForPlayers, sortInitiativeEntries } from "../../../shared/initiative";
import { playerVisibleTokenIds } from "../../../shared/playerVision";
import { GM_POINTER_COLOR, PLAYER_POINTER_COLORS, pointerInitials } from "../../../shared/pointer";
import { DRAWING_COLORS, DRAWING_WIDTHS } from "../../../shared/drawings";
import { tokenTurnEffectsFromMonster } from "../../../shared/tokenTurnEffects";
import { canSeeCreatureStats } from "../../../shared/tokenVisibility";
import {
  basicSaveDamageMultiplier,
  TEMPLATE_COLOR,
  TEMPLATE_LABELS,
  TEMPLATE_SIZES,
  templateLabel,
  tokensInTemplate,
  type AoeTemplate,
  type CastAreaRequest,
  type TemplateKind,
} from "../../../shared/templates";
import { errorMessage, useToasts } from "../../stores";
import { api } from "../../api";
import { getSocket } from "../../socket";
import { Button, EmptyState, Modal, Select } from "../ui";
import { useConfirm } from "../useConfirm";
import { SceneCanvas, type SceneCanvasHandle } from "./SceneCanvas";
import type { DrawingTool } from "./DrawingToolbar";
import { ChatPanel } from "./ChatPanel";
import { INITIATIVE_BAR_ID, InitiativeBar } from "./InitiativeBar";
import { SustainReminder } from "./SustainReminder";
import { PartyRail } from "./PartyRail";
import { AddTokenModal, SceneEditModal, SceneManagerModal } from "./TableModals";
import { BestiaryPalette } from "./BestiaryPalette";
import { MapAuthoringToolbar, type PrepTool } from "./MapAuthoringToolbar";
import { PropPalette } from "./PropPalette";
import { BulkTokenPanel } from "./BulkTokenPanel";
import { CombatStartModal, type CombatPromptGroup } from "./CombatStartModal";
import { SoundPanel } from "./SoundPanel";
import { CoreToolbar } from "./CoreToolbar";
import { TokenQuickPanel } from "./TokenQuickPanel";
import { defaultSecretRolls } from "./tokenPanelDefaults";
import { MapScreenReaderSummary } from "./MapScreenReaderSummary";
import { CharacterSheetView } from "../sheet/CharacterSheetView";
import { EncounterBuilder } from "../campaign/EncounterBuilder";
import { DiceRollOverlay, useDiceAnimationSetting } from "../DiceRollOverlay";
import { shouldRevealRoll } from "../../displayPreferences";
import { useCampaignTable, type LiveRollReveal } from "./useCampaignTable";
import { characterTokenPayload } from "./characterDrag";
import { sceneFogCells } from "../../../shared/fog";
import { clampFogBrushSize, type FogBrushShape, type FogMode, type FogTool } from "./fogBrush";
import { tokenVisibleInFog } from "../../../shared/fogVisibility";
import { enqueueRollReveal, rollMetaPayload, rollOutcomeText } from "./rollHelpers";
import {
  favoriteRollMeta,
  favoritesFromPlay,
  type FavoriteCharacterGroup,
} from "../../../shared/favorites";
import { QuickRollDock } from "./QuickRollDock";

interface VttTableProps {
  initial: CampaignTable;
  campaignId: string;
  user: PublicUser;
  isGm: boolean;
  active: boolean;
  campaignSettings: {
    enabled: boolean;
    layers: MapLayerSettings;
  };
}

interface RollReveal {
  id: string;
  result: RollResult;
  roller: string;
}

export function VttTable({
  initial,
  campaignId,
  user,
  isGm,
  active,
  campaignSettings,
}: VttTableProps) {
  const toast = useToasts((state) => state.push);
  const [confirm, confirmDialog] = useConfirm();
  const [tokenMenu, setTokenMenu] = useState<{ tokenId: string; x: number; y: number } | null>(
    null
  );
  const closeTokenMenu = useCallback(() => setTokenMenu(null), []);
  const [rollReveals, setRollReveals] = useState<RollReveal[]>([]);
  const diceSetting = useDiceAnimationSetting();
  const diceSettingRef = useRef(diceSetting);
  diceSettingRef.current = diceSetting;
  const queueRollReveal = useCallback(
    ({ messageId, result, roller, userId }: LiveRollReveal) => {
      if (!shouldRevealRoll(diceSettingRef.current, userId === user.id)) return;
      setRollReveals((current) => enqueueRollReveal(current, { id: messageId, result, roller }));
    },
    [user.id]
  );
  const dismissRollReveal = useCallback(() => {
    setRollReveals((current) => current.slice(1));
  }, []);
  const {
    scenes,
    setScenes,
    tokens,
    setTokens,
    characters,
    setCharacters,
    activeSceneId,
    setActiveSceneId,
    messages,
    initiative,
    round,
    turnIndex,
    canUndoTurn,
    undoTurnLabel,
    undoTurnKind,
    initiativeVersionRef,
    audioTracks,
    setAudioTracks,
    audioState,
    presence,
    selectedTokenId,
    setSelectedTokenId,
    selectedTokenIds,
    selectToken,
    selectTokens,
    remotePointers,
    connectionStatus,
    refreshTable,
  } = useCampaignTable({ initial, campaignId, toast, onRollRevealed: queueRollReveal });
  /** Latest tokens including optimistic edits, for stale-edit expectations. */
  const tokensRef = useRef(tokens);
  useEffect(() => {
    tokensRef.current = tokens;
  }, [tokens]);

  const selfPointerColor =
    presence.find((entry) => entry.userId === user.id)?.color ??
    (isGm ? GM_POINTER_COLOR : PLAYER_POINTER_COLORS[0]);
  const selfPointerLabel = pointerInitials(user.displayName, isGm);
  const online = connectionStatus === "online";
  const requireOnline = () => {
    if (online) return true;
    toast("You're offline. Reconnect before changing the table.", "error");
    return false;
  };

  const [fogTool, setFogTool] = useState<FogTool | null>(null);
  const fogBrush: FogMode | null = fogTool === "reveal" || fogTool === "hide" ? fogTool : null;
  const [brushShape, setBrushShape] = useState<FogBrushShape>("grid");
  const [brushSize, setBrushSize] = useState(3);
  const [measureMode, setMeasureMode] = useState(false);
  const [pointerMode, setPointerMode] = useState(false);
  const [drawingTool, setDrawingTool] = useState<DrawingTool | null>(null);
  const [drawingColor, setDrawingColor] = useState<string>(DRAWING_COLORS[0]);
  const [drawingWidth, setDrawingWidth] = useState<number>(DRAWING_WIDTHS[1]);
  const [wallMode, setWallMode] = useState(false);
  const [wallKind, setWallKind] = useState<WallKind>("wall");
  const [wallHidden, setWallHidden] = useState(false);
  const [propMode, setPropMode] = useState(false);
  const [pendingProp, setPendingProp] = useState<BuiltinProp | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  const [propPaletteOpen, setPropPaletteOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [previewAsPlayer, setPreviewAsPlayer] = useState(false);
  const [prepTool, setPrepTool] = useState<PrepTool | null>(null);
  const [sceneManagerOpen, setSceneManagerOpen] = useState(false);
  const [editingScene, setEditingScene] = useState<Scene | null>(null);
  const [addTokenOpen, setAddTokenOpen] = useState(false);
  const [encounterBuilderOpen, setEncounterBuilderOpen] = useState(false);
  const [combatStartOpen, setCombatStartOpen] = useState(false);
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [pins, setPins] = useState<{
    sceneId: string;
    ids: string[];
    activeId: string;
    expanded: boolean;
  } | null>(null);
  const [showPinnedOnNarrow, setShowPinnedOnNarrow] = useState(false);
  const [tokenRollVisibility, setTokenRollVisibility] = useState<
    Record<string, { hidden: boolean; sceneGmOnly: boolean; secret: boolean }>
  >({});
  const canvasRef = useRef<SceneCanvasHandle>(null);
  const pinListRef = useRef<HTMLDivElement>(null);
  const [sheetCharacterId, setSheetCharacterId] = useState<string | null>(null);
  const [sheetRollTargetId, setSheetRollTargetId] = useState<string | null>(null);
  const [myCharacterChoice, setMyCharacterChoice] = useState<string | null>(null);
  const [fullscreenMode, setFullscreenMode] = useState(false);
  const [templateKind, setTemplateKind] = useState<TemplateKind | null>(null);
  const [templateSize, setTemplateSize] = useState(20);
  const [templateDurationRounds, setTemplateDurationRounds] = useState<number | null>(null);
  const [templatePlacement, setTemplatePlacement] = useState<CastAreaRequest | null>(null);
  const [resolveAreaId, setResolveAreaId] = useState<string | null>(null);
  const [resolveDamageTotal, setResolveDamageTotal] = useState<number | null>(null);
  const [resolveDamageParts, setResolveDamageParts] = useState<
    Array<{ formula: string; type: string; total: number }>
  >([]);
  const [resolveSaves, setResolveSaves] = useState<Record<string, RollResult>>({});
  const [resolveApplied, setResolveApplied] = useState<Record<string, number>>({});
  const [resolveApplying, setResolveApplying] = useState<Record<string, boolean>>({});
  const resolveApplyingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (window.innerWidth < 1160) setRightOpen(false);
    if (window.innerWidth < 900) setPartyOpen(false);
  }, []);

  useEffect(() => {
    if (!fullscreenMode) return;
    document.body.classList.add("table-fullscreen-active");
    const background = Array.from(
      document.querySelectorAll<HTMLElement>(".topbar, .campaign-top, .campaign-tabs")
    );
    const previousInert = background.map((element) => element.inert);
    for (const element of background) element.inert = true;
    return () => {
      document.body.classList.remove("table-fullscreen-active");
      background.forEach((element, index) => {
        element.inert = previousInert[index];
      });
    };
  }, [fullscreenMode]);

  useEffect(() => {
    if (!active) setFullscreenMode(false);
  }, [active]);

  const toggleFullscreen = useCallback(() => {
    setFullscreenMode((current) => !current);
  }, []);

  const activeScene = scenes.find((scene) => scene.id === activeSceneId) ?? null;
  const activeLayers = useMemo(
    () =>
      effectiveMapLayers(
        campaignSettings.enabled,
        campaignSettings.layers,
        activeScene?.mapLayers ?? null
      ),
    [campaignSettings.enabled, campaignSettings.layers, activeScene?.mapLayers]
  );
  const resolveArea = activeScene?.templates.find((entry) => entry.id === resolveAreaId) ?? null;
  const sceneGmOnly = activeScene?.visible === false;
  const activeEntry = initiative[turnIndex] ?? null;
  const activeToken = activeEntry?.tokenId
    ? (tokens.find((token) => token.id === activeEntry.tokenId) ?? null)
    : null;
  const activeCharacter = activeToken?.characterId
    ? (characters.find((character) => character.id === activeToken.characterId) ?? null)
    : null;
  const sceneTokens = useMemo(
    () =>
      tokens.filter((token) => {
        if (token.sceneId !== activeSceneId) return false;
        if (isGm) return true;
        if (token.hidden) return false;
        // Players always see their own token, even when it stands in fog. Other
        // tokens still need a revealed cell before they are shown. Dynamic LOS
        // only replaces the manual fog check when the lighting layer is enabled.
        if (
          token.ownerId !== user.id &&
          activeScene?.fogEnabled &&
          !(activeScene.losEnabled && activeLayers.lighting)
        ) {
          return tokenVisibleInFog(activeScene, token);
        }
        return true;
      }),
    [tokens, activeSceneId, isGm, activeScene, user.id, activeLayers.lighting]
  );
  const placedCharacterIds = useMemo(
    () =>
      tokens
        .filter((token) => token.sceneId === activeSceneId && token.characterId)
        .map((token) => token.characterId!),
    [tokens, activeSceneId]
  );
  const favoriteCharacters = useMemo<FavoriteCharacterGroup[]>(() => {
    const own = characters.filter((character) => character.userId === user.id);
    const others =
      isGm && !previewAsPlayer
        ? characters.filter((character) => character.userId !== user.id)
        : [];
    return [...own, ...others].flatMap((character) => {
      const favorites = favoritesFromPlay(character.data.play);
      return favorites.length
        ? [{ characterId: character.id, characterName: character.name, favorites }]
        : [];
    });
  }, [characters, isGm, previewAsPlayer, user.id]);
  const combatPromptGroups = useMemo<CombatPromptGroup[]>(() => {
    const groups = new globalThis.Map<string, CombatPromptGroup>();
    for (const token of sceneTokens) {
      if (token.hidden || !token.ownerId) continue;
      // Unlinked GM-owned creatures auto-roll; a GM's linked character still
      // rolls like a party member.
      if (token.ownerId === user.id && !token.characterId) continue;
      const ownerName =
        token.ownerName ||
        characters.find((character) => character.userId === token.ownerId)?.ownerName ||
        "Player";
      const group = groups.get(token.ownerId) ?? {
        ownerId: token.ownerId,
        ownerName,
        tokens: [],
      };
      group.tokens.push(token);
      groups.set(token.ownerId, group);
    }
    return [...groups.values()].sort(
      (left, right) =>
        left.ownerName.localeCompare(right.ownerName) || left.ownerId.localeCompare(right.ownerId)
    );
  }, [sceneTokens, user.id, characters]);
  const selectedToken = sceneTokens.find((token) => token.id === selectedTokenId) ?? null;
  const scenePins = !previewAsPlayer && pins?.sceneId === activeSceneId ? pins : null;
  const pinnedTokens =
    scenePins?.ids.flatMap((id) => sceneTokens.find((token) => token.id === id) ?? []) ?? [];
  const lastPinnedToken =
    pinnedTokens.find((token) => token.id === scenePins?.activeId) ?? pinnedTokens[0];
  const activePin = scenePins?.expanded ? lastPinnedToken : null;
  const showPinPane = Boolean(activePin && showPinnedOnNarrow);

  useEffect(() => {
    setPins((current) => {
      if (!current || current.sceneId !== activeSceneId) return null;
      const ids = current.ids.filter((id) => sceneTokens.some((token) => token.id === id));
      if (ids.length === current.ids.length) return current;
      if (!ids.length) return null;
      const activeId = ids.includes(current.activeId) ? current.activeId : ids[0];
      return { ...current, ids, activeId };
    });
  }, [activeSceneId, sceneTokens]);

  useEffect(() => {
    setTokenRollVisibility((current) => {
      const entries = Object.entries(current);
      const visibleEntries = entries.filter(
        ([id, setting]) =>
          setting.sceneGmOnly === sceneGmOnly &&
          (id === selectedTokenId || pins?.ids.includes(id)) &&
          sceneTokens.some((token) => token.id === id && token.hidden === setting.hidden)
      );
      return visibleEntries.length === entries.length
        ? current
        : Object.fromEntries(visibleEntries);
    });
  }, [pins, sceneGmOnly, sceneTokens, selectedTokenId]);

  const toggleTokenPin = (token: Token) => {
    const alreadyPinned = scenePins?.ids.includes(token.id);
    setShowPinnedOnNarrow(!alreadyPinned);
    if (!alreadyPinned) {
      if (window.matchMedia("(max-width: 1199px)").matches) setRightOpen(false);
      requestAnimationFrame(() => {
        pinListRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      });
    }
    setPins((current) => {
      const ids = current?.sceneId === token.sceneId ? current.ids : [];
      if (!ids.includes(token.id)) {
        return {
          sceneId: token.sceneId,
          ids: [...ids, token.id],
          activeId: token.id,
          expanded: true,
        };
      }
      const remaining = ids.filter((id) => id !== token.id);
      if (!remaining.length) return null;
      return {
        sceneId: token.sceneId,
        ids: remaining,
        activeId:
          current?.activeId !== token.id && current?.activeId ? current.activeId : remaining[0],
        expanded: current?.expanded ?? false,
      };
    });
  };

  const openPinnedToken = (id: string | null) => {
    setPins((current) =>
      current ? { ...current, activeId: id ?? current.activeId, expanded: id !== null } : current
    );
    setShowPinnedOnNarrow(Boolean(id));
  };

  const isTokenTurn = (token: Token) =>
    round > 0 &&
    (activeEntry?.tokenId === token.id ||
      Boolean(token.groupId && activeEntry?.groupId === token.groupId));
  const myCharacters = useMemo(
    () =>
      characters
        .filter((character) => character.userId === user.id)
        .sort(
          (a, b) =>
            Number(Boolean(b.summary)) - Number(Boolean(a.summary)) || b.updatedAt - a.updatedAt
        ),
    [characters, user.id]
  );
  const tokenCharacter = selectedToken?.characterId
    ? (myCharacters.find((character) => character.id === selectedToken.characterId) ?? null)
    : null;
  const chosenCharacter =
    myCharacterChoice && myCharacters.some((character) => character.id === myCharacterChoice)
      ? myCharacterChoice
      : null;
  const myCharacterId = chosenCharacter ?? tokenCharacter?.id ?? myCharacters[0]?.id ?? null;
  const canvasScene = useMemo(() => {
    if (!activeScene) return null;
    return {
      ...activeScene,
      walls: activeLayers.walls ? activeScene.walls : [],
      lights: activeLayers.lighting ? (activeScene.lights ?? []) : [],
      props: activeLayers.props ? activeScene.props : [],
      wallCollision:
        activeLayers.collision && activeLayers.walls ? activeScene.wallCollision : false,
      propCollision:
        activeLayers.collision && activeLayers.props ? activeScene.propCollision : false,
      losEnabled: activeLayers.lighting ? activeScene.losEnabled : false,
    };
  }, [activeScene, activeLayers]);
  const canvasTokens = useMemo(
    () =>
      activeLayers.lighting
        ? sceneTokens
        : sceneTokens.map((token) => ({ ...token, lightRadius: 0, visionRadius: 0 })),
    [sceneTokens, activeLayers.lighting]
  );
  const displayScene = useMemo(() => {
    if (!canvasScene) return null;
    if (!previewAsPlayer) return canvasScene;
    return {
      ...canvasScene,
      walls: canvasScene.walls.filter((wall) => !wall.hidden),
      props: canvasScene.props.filter((prop) => prop.visible),
    };
  }, [canvasScene, previewAsPlayer]);
  const displayTokens = useMemo(
    () => (previewAsPlayer ? canvasTokens.filter((token) => !token.hidden) : canvasTokens),
    [canvasTokens, previewAsPlayer]
  );
  const previewVisibleTokenIds = useMemo(() => {
    if (!previewAsPlayer || !activeScene) return null;
    return playerVisibleTokenIds(
      {
        ...activeScene,
        walls: activeLayers.walls ? activeScene.walls : [],
        lights: activeLayers.lighting ? (activeScene.lights ?? []) : [],
      },
      displayTokens,
      activeLayers,
      user.id,
      { preview: true }
    );
  }, [activeLayers, activeScene, displayTokens, previewAsPlayer, user.id]);
  const summaryTokens = useMemo(
    () =>
      previewVisibleTokenIds
        ? displayTokens.filter((token) => previewVisibleTokenIds.has(token.id))
        : displayTokens,
    [displayTokens, previewVisibleTokenIds]
  );
  const displayMessages = useMemo(
    () => (previewAsPlayer ? messages.filter((message) => message.visibility !== "gm") : messages),
    [messages, previewAsPlayer]
  );
  // Count activity that arrives while chat is collapsed so the toolbar toggle
  // can show it. The marker is a message id because the history can be trimmed.
  const [chatSeenId, setChatSeenId] = useState<string | null>(null);
  const latestMessageId = displayMessages[displayMessages.length - 1]?.id ?? null;
  useEffect(() => {
    if (rightOpen) setChatSeenId(latestMessageId);
  }, [rightOpen, latestMessageId]);
  const chatUnread = useMemo(() => {
    if (rightOpen) return 0;
    const seenIndex = chatSeenId
      ? displayMessages.findIndex((message) => message.id === chatSeenId)
      : -1;
    if (chatSeenId && seenIndex < 0) return displayMessages.length;
    return displayMessages.slice(seenIndex + 1).filter((message) => message.userId !== user.id)
      .length;
  }, [rightOpen, chatSeenId, displayMessages, user.id]);
  const displayTemplates = useMemo(
    () =>
      previewAsPlayer
        ? (activeScene?.templates ?? []).filter((template) => !template.hidden)
        : (activeScene?.templates ?? []),
    [activeScene, previewAsPlayer]
  );
  const previewInitiative = useMemo(() => {
    if (!previewAsPlayer) return { entries: initiative, turnIndex };
    const hiddenTokenIds = new Set(
      tokens
        .filter(
          (token) =>
            token.hidden || scenes.some((scene) => scene.id === token.sceneId && !scene.visible)
        )
        .map((token) => token.id)
    );
    const hiddenSceneIds = new Set(
      scenes.filter((scene) => !scene.visible).map((scene) => scene.id)
    );
    return filterInitiativeForPlayers(initiative, hiddenTokenIds, turnIndex, hiddenSceneIds);
  }, [initiative, previewAsPlayer, scenes, tokens, turnIndex]);
  const previewHiddenScene = previewAsPlayer && Boolean(activeScene && !activeScene.visible);
  const selectedProp = activeScene?.props.find((prop) => prop.id === selectedPropId) ?? null;
  const selectedTokens = tokens.filter((token) => selectedTokenIds.includes(token.id));

  const activateScene = (sceneId: string) => {
    if (!isGm) return;
    if (!requireOnline()) return;
    const previousSceneId = activeSceneId;
    setActiveSceneId(sceneId);
    setSelectedTokenId(null);
    getSocket().emit("scene:activate", { campaignId, sceneId }, (result) => {
      if (result?.ok) return;
      setActiveSceneId(previousSceneId);
      setSelectedTokenId(null);
      toast(result?.error ?? "Could not activate that scene.", "error");
    });
  };

  const reorderScenes = (sceneIds: string[]) => {
    if (!isGm) return;
    if (!requireOnline()) return;
    getSocket().emit("scene:reorder", { campaignId, sceneIds });
  };

  const duplicateScene = async (sceneId: string) => {
    try {
      const result = await api<{ scene: Scene; tokens?: Token[] }>(
        `/api/scenes/${sceneId}/duplicate`,
        { method: "POST" }
      );
      setScenes((current) =>
        current.some((scene) => scene.id === result.scene.id) ? current : [...current, result.scene]
      );
      const duplicatedTokens = result.tokens ?? [];
      if (duplicatedTokens.length) {
        setTokens((current) => [
          ...current.filter((token) => !duplicatedTokens.some((entry) => entry.id === token.id)),
          ...duplicatedTokens,
        ]);
      }
      toast("Scene duplicated with its tokens.", "success");
    } catch (error) {
      toast(errorMessage(error), "error");
    }
  };

  const deleteScene = (sceneId: string) => {
    if (!isGm) return;
    if (!requireOnline()) return;
    setScenes((current) => current.filter((scene) => scene.id !== sceneId));
    setActiveSceneId((current) =>
      current === sceneId ? (scenes.find((scene) => scene.id !== sceneId)?.id ?? null) : current
    );
    getSocket().emit("scene:delete", { campaignId, sceneId });
  };

  const updateScene = (scene: Scene) => {
    setScenes((current) => current.map((item) => (item.id === scene.id ? scene : item)));
    setEditingScene(null);
  };

  const clearMapTools = (keep?: "wall" | "prop") => {
    if (keep !== "wall") setWallMode(false);
    if (keep !== "prop") setPropMode(false);
    setFogTool(null);
    setMeasureMode(false);
    setPointerMode(false);
    setDrawingTool(null);
    if (templateKind) cancelAreaPlacement();
  };

  const chooseWallTool = (kind: WallKind) => {
    if (wallMode && wallKind === kind) {
      setWallMode(false);
      return;
    }
    clearMapTools("wall");
    setWallKind(kind);
    setWallMode(true);
  };

  const choosePropTool = (next: boolean) => {
    if (!next) {
      setPropMode(false);
      return;
    }
    clearMapTools("prop");
    setPropMode(true);
  };

  const saveWalls = (walls: Wall[]) => {
    if (!activeScene || !requireOnline()) return;
    setScenes((current) =>
      current.map((scene) => (scene.id === activeScene.id ? { ...scene, walls } : scene))
    );
    getSocket().emit("scene:walls", { campaignId, sceneId: activeScene.id, walls });
  };

  const saveProps = (props: SceneProp[]) => {
    if (!activeScene || !requireOnline()) return;
    setScenes((current) =>
      current.map((scene) => (scene.id === activeScene.id ? { ...scene, props } : scene))
    );
    getSocket().emit("scene:props", { campaignId, sceneId: activeScene.id, props });
  };

  const placeProp = (x: number, y: number) => {
    if (!activeScene || !pendingProp || !requireOnline()) return;
    const id = `prop_${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    const prop: SceneProp = {
      id,
      name: pendingProp.name,
      imageUrl: pendingProp.imageUrl,
      x,
      y,
      width: Math.max(8, Math.round(pendingProp.squaresW * activeScene.gridSize)),
      height: Math.max(8, Math.round(pendingProp.squaresH * activeScene.gridSize)),
      rotation: 0,
      layer: "ground",
      visible: true,
      locked: false,
      z: 0,
    };
    saveProps([...activeScene.props, prop]);
    setSelectedPropId(id);
  };

  const updateSelectedProp = (patch: Partial<SceneProp>) => {
    if (!activeScene || !selectedProp) return;
    saveProps(
      activeScene.props.map((prop) => (prop.id === selectedProp.id ? { ...prop, ...patch } : prop))
    );
  };

  const moveProp = (propId: string, x: number, y: number) => {
    if (!activeScene) return;
    saveProps(activeScene.props.map((prop) => (prop.id === propId ? { ...prop, x, y } : prop)));
  };

  const bulkUpdate = (patch: Partial<Token>) => {
    if (!requireOnline()) return;
    const ids = new Set(selectedTokenIds);
    setTokens((current) =>
      current.map((token) => (ids.has(token.id) ? { ...token, ...patch } : token))
    );
    for (const tokenId of ids) {
      const expected = tokenEditExpectation(
        tokensRef.current.find((token) => token.id === tokenId),
        patch
      );
      tokensRef.current = tokensRef.current.map((token) =>
        token.id === tokenId ? { ...token, ...patch } : token
      );
      getSocket().emit("token:update", {
        campaignId,
        token: { id: tokenId, ...patch },
        ...(expected ? { expected } : {}),
      });
    }
  };

  const bulkAddCondition = (name: string, value: number | null) => {
    if (!requireOnline()) return;
    for (const selected of selectedTokens) {
      const token = tokensRef.current.find((entry) => entry.id === selected.id) ?? selected;
      const conditions = [
        ...(token.conditions ?? []).filter((condition) => condition.name !== name),
        { name, value },
      ];
      tokensRef.current = tokensRef.current.map((entry) =>
        entry.id === token.id ? { ...entry, conditions } : entry
      );
      setTokens((current) =>
        current.map((entry) => (entry.id === token.id ? { ...entry, conditions } : entry))
      );
      getSocket().emit("token:update", {
        campaignId,
        token: { id: token.id, conditions },
        expected: { conditions: token.conditions ?? [] },
      });
    }
  };

  const bulkDelete = () => {
    if (!requireOnline()) return;
    const ids = new Set(selectedTokenIds);
    setTokens((current) => current.filter((token) => !ids.has(token.id)));
    if (ids.size) {
      getSocket().emit("tokens:delete", { campaignId, tokenIds: [...ids] });
    }
    setSelectedTokenId(null);
    selectTokens([]);
    setBulkOpen(false);
  };

  const moveToken = (tokenId: string, x: number, y: number) => {
    if (!requireOnline()) return;
    setTokens((current) =>
      current.map((token) => (token.id === tokenId ? { ...token, x, y } : token))
    );
    getSocket().emit("token:move", { campaignId, sceneId: activeSceneId!, tokenId, x, y });
  };

  const mountToken = (riderId: string, mountId: string | null) => {
    if (!requireOnline()) return;
    const mount = mountId ? (tokens.find((token) => token.id === mountId) ?? null) : null;
    const previousRider = tokens.find((token) => token.id === riderId) ?? null;
    setTokens((current) =>
      current.map((token) => {
        if (token.id !== riderId) return token;
        if (!mountId) return { ...token, mountedOnId: null };
        return {
          ...token,
          mountedOnId: mountId,
          x: mount?.x ?? token.x,
          y: mount?.y ?? token.y,
        };
      })
    );
    getSocket().emit("token:mount", { campaignId, riderId, mountId }, (result) => {
      if (result?.ok) return;
      // Revert the optimistic placement if the server rejected the pairing.
      setTokens((current) =>
        current.map((token) => (token.id === riderId && previousRider ? previousRider : token))
      );
      toast(result?.error ?? "Could not change that mount.", "error");
    });
  };

  const applyFog = (cells: string[], mode: FogMode) => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    setScenes((current) =>
      current.map((scene) => {
        if (scene.id !== activeSceneId) return scene;
        const next = new Set(scene.revealed);
        for (const cell of cells) {
          if (mode === "hide") next.delete(cell);
          else next.add(cell);
        }
        return { ...scene, revealed: [...next] };
      })
    );
    getSocket().emit("fog:update", { campaignId, sceneId: activeSceneId, cells, mode });
  };

  const revealAllFog = () => {
    if (!activeSceneId || !isGm) return;
    if (!requireOnline()) return;
    if (!window.confirm("Reveal the entire map for everyone?")) return;
    setFogTool(null);
    setScenes((current) =>
      current.map((scene) =>
        scene.id === activeSceneId
          ? {
              ...scene,
              revealed: sceneFogCells(scene.width, scene.height, scene.gridSize),
            }
          : scene
      )
    );
    getSocket().emit("fog:reveal-all", { campaignId, sceneId: activeSceneId });
    toast("Revealed the entire map.", "success");
  };

  const createToken = (partial: Partial<Token>) => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    getSocket().emit(
      "token:create",
      { campaignId, sceneId: activeSceneId, token: partial },
      (token) => {
        if (!token) {
          toast("Could not place that token.", "error");
          return;
        }
        setTokens((current) =>
          current.some((item) => item.id === token.id) ? current : [...current, token]
        );
        setSelectedTokenId(token.id);
        toast(`${token.name} placed.`, "success");
      }
    );
  };

  const placeCharacterAt = (characterId: string, x: number, y: number) => {
    const character = characters.find((entry) => entry.id === characterId);
    if (!character) return;
    if (!isGm && character.userId !== user.id) return;
    if (!isGm && placedCharacterIds.includes(character.id)) {
      toast(`${character.name} is already on this scene.`, "info");
      return;
    }
    createToken(characterTokenPayload(character, x, y));
  };

  const createTokens = (partials: Partial<Token>[]) => {
    if (!activeSceneId || !partials.length) return;
    if (!requireOnline()) return;
    const socket = getSocket();
    Promise.all(
      partials.map(
        (partial) =>
          new Promise<Token | null>((resolve) => {
            socket.emit(
              "token:create",
              { campaignId, sceneId: activeSceneId, token: partial },
              (token) => resolve((token as Token | null) ?? null)
            );
          })
      )
    )
      .then((created) => {
        const valid = created.filter((token): token is Token => Boolean(token));
        if (!valid.length) {
          toast("Could not place those tokens.", "error");
          return;
        }
        setTokens((current) => {
          const known = new Set(current.map((token) => token.id));
          return [...current, ...valid.filter((token) => !known.has(token.id))];
        });
        setSelectedTokenId(valid[0].id);
        toast(`${valid.length} ${valid.length === 1 ? "token" : "tokens"} placed.`, "success");
      })
      .catch(() => toast("Could not place those tokens.", "error"));
  };

  const placeMonster = (monster: Monster, count: number, x?: number, y?: number) => {
    if (!activeScene) return;
    const total = Math.max(1, Math.min(20, Math.round(count) || 1));
    const groupId =
      total > 1 ? `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}` : null;
    const columns = Math.ceil(Math.sqrt(total));
    const rows = Math.ceil(total / columns);
    const spacing = Math.max(40, activeScene.gridSize);
    const centerX = x ?? activeScene.width / 2;
    const centerY = y ?? activeScene.height / 2;
    const partials = Array.from({ length: total }, (_, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      return {
        name: total > 1 ? `${monster.name} ${index + 1}`.slice(0, 80) : monster.name,
        x: centerX + (column - (columns - 1) / 2) * spacing,
        y: centerY + (row - (rows - 1) / 2) * spacing,
        size: monster.sizeCells,
        color: "#b06767",
        hpCurrent: monster.hp,
        hpMax: monster.hp,
        ac: monster.ac,
        monsterId: monster.id,
        initiativeBonus: monster.perception,
        groupId,
        groupName: groupId ? monster.name : null,
        conditions: [],
        turnEffects: tokenTurnEffectsFromMonster(monster),
        hidden: false,
        locked: false,
      };
    });
    createTokens(partials);
  };

  const updateToken = (tokenId: string, patch: Partial<Token>) => {
    if (!requireOnline()) return;
    // Read and advance a ref, not render state, so two quick edits (HP -1,
    // -1) send matching expectations before React re-renders.
    const expected = tokenEditExpectation(
      tokensRef.current.find((token) => token.id === tokenId),
      patch
    );
    tokensRef.current = tokensRef.current.map((token) =>
      token.id === tokenId ? { ...token, ...patch } : token
    );
    setTokens((current) =>
      current.map((token) => (token.id === tokenId ? { ...token, ...patch } : token))
    );
    getSocket().emit("token:update", {
      campaignId,
      token: { id: tokenId, ...patch },
      ...(expected ? { expected } : {}),
    });
  };

  const damageToken = (
    tokenId: string,
    {
      amount,
      damageType,
      nonlethal = false,
      critical = false,
      metadata,
      onApplied,
      parts,
      area = false,
    }: {
      amount: number;
      damageType: string;
      nonlethal?: boolean;
      critical?: boolean;
      metadata?: DamageMetadata;
      onApplied?: (applied: number | null) => void;
      parts?: TokenDamagePart[];
      area?: boolean;
    }
  ) => {
    if (!requireOnline()) {
      onApplied?.(null);
      return;
    }
    const payload: Parameters<ClientToServerEvents["token:damage"]>[0] = {
      campaignId,
      tokenId,
      amount,
      damageType,
      nonlethal,
      critical,
      area,
      parts,
    };
    if (metadata?.material) payload.material = metadata.material;
    if (typeof metadata?.magical === "boolean") payload.magical = metadata.magical;
    if (metadata?.precision) payload.precision = true;
    if (metadata?.splash) payload.splash = true;
    getSocket().emit("token:damage", payload, (result) => {
      if (!result) {
        toast("That damage could not be applied.", "error");
        onApplied?.(null);
        return;
      }
      if (result.notes.length) {
        toast(result.notes.join(" "), result.applied > 0 ? "info" : "error");
      }
      onApplied?.(result.applied);
    });
  };

  const deleteToken = (tokenId: string) => {
    if (!requireOnline()) return;
    setTokens((current) => current.filter((token) => token.id !== tokenId));
    if (selectedTokenIds.includes(tokenId)) {
      selectTokens(selectedTokenIds.filter((id) => id !== tokenId));
    }
    getSocket().emit("token:delete", { campaignId, tokenId });
  };

  const sendChat = (content: string, gmOnly: boolean) => {
    if (!requireOnline()) return;
    getSocket().emit("chat:send", { campaignId, content, visibility: gmOnly ? "gm" : "all" });
  };

  const beginAreaPlacement = () => {
    clearMapTools();
    setTemplatePlacement(null);
    setTemplateKind("burst");
    setTemplateSize(20);
    setTemplateDurationRounds(null);
  };

  const beginSpellArea = (request: CastAreaRequest) => {
    const casterToken =
      sceneTokens.find((token) => token.characterId === request.characterId) ?? null;
    clearMapTools();
    setSheetCharacterId(null);
    setTemplatePlacement({ ...request, casterTokenId: casterToken?.id ?? null });
    setTemplateKind(request.kind);
    setTemplateSize(request.size);
    toast(`Choose where ${request.label} lands on the map.`, "info");
  };

  const cancelAreaPlacement = () => {
    setTemplateKind(null);
    setTemplatePlacement(null);
    setTemplateDurationRounds(null);
  };

  const changePointerMode = useCallback(
    (next: boolean) => {
      setPointerMode(next);
      if (next) {
        setFogTool(null);
        setMeasureMode(false);
        setDrawingTool(null);
      } else if (activeScene) {
        getSocket().emit("pointer:hide", { campaignId, sceneId: activeScene.id });
      }
    },
    [activeScene, campaignId]
  );

  const placeTemplate = (template: AoeTemplate) => {
    if (!activeScene || !activeSceneId) return;
    if (!requireOnline()) return;
    const meta = templatePlacement;
    const full: AoeTemplate = {
      ...template,
      label: meta?.label ?? templateLabel(template),
      color: meta?.color ?? TEMPLATE_COLOR,
      spellId: meta?.spellId ?? null,
      casterTokenId: meta?.casterTokenId ?? null,
      durationRounds: meta?.durationRounds ?? (meta ? null : templateDurationRounds),
      transient: meta?.transient ?? false,
      sustained: meta?.sustained ?? false,
      maxDurationRounds: meta?.maxDurationRounds ?? null,
      save: meta?.save ?? null,
      saveDc: meta?.saveDc ?? null,
      basicSave: meta?.basicSave ?? false,
      damageFormula: meta?.damageFormula ?? "",
      damageType: meta?.damageType ?? "",
      damageParts: meta?.damageParts ?? template.damageParts ?? [],
      effect: meta?.effect ?? "",
    };
    getSocket().emit("template:add", {
      campaignId,
      sceneId: activeSceneId,
      template: full,
    });
    const affected = tokensInTemplate(sceneTokens, full, activeScene.gridSize);
    if (meta) {
      const names = affected.map((token) => token.name).join(", ");
      toast(
        names ? `${meta.label} affects ${names}.` : `${meta.label} placed; no tokens in the area.`,
        names ? "success" : "info"
      );
    } else {
      toast(
        affected.length
          ? `Area placed. In the area: ${affected.map((token) => token.name).join(", ")}.`
          : "Area placed; no tokens are in the area.",
        "success"
      );
    }
    cancelAreaPlacement();
  };

  const removeTemplate = (template: AoeTemplate) => {
    if (!activeSceneId || !template.id) return;
    if (!isGm && template.casterUserId !== user.id) return;
    if (!requireOnline()) return;
    setScenes((current) =>
      current.map((scene) =>
        scene.id === activeSceneId
          ? { ...scene, templates: scene.templates.filter((entry) => entry.id !== template.id) }
          : scene
      )
    );
    getSocket().emit("template:remove", {
      campaignId,
      sceneId: activeSceneId,
      templateId: template.id,
    });
  };

  const sustainTemplate = (template: AoeTemplate) => {
    if (!activeSceneId || !template.id) return;
    if (!isGm && template.casterUserId !== user.id) return;
    if (!requireOnline()) return;
    getSocket().emit("template:sustain", {
      campaignId,
      sceneId: activeSceneId,
      templateId: template.id,
    });
    toast(`${templateLabel(template)} sustained for another round.`, "success");
  };

  const closeResolveArea = () => {
    setResolveAreaId(null);
    setResolveDamageTotal(null);
    setResolveDamageParts([]);
    setResolveSaves({});
    setResolveApplied({});
    setResolveApplying({});
    resolveApplyingRef.current.clear();
  };

  const openResolveArea = (template: AoeTemplate) => {
    setResolveAreaId(template.id ?? null);
    setResolveDamageTotal(null);
    setResolveDamageParts([]);
    setResolveSaves({});
    setResolveApplied({});
    setResolveApplying({});
    resolveApplyingRef.current.clear();
  };

  const rollResolveDamage = () => {
    const parts = resolveArea?.damageParts?.length
      ? resolveArea.damageParts
      : resolveArea?.damageFormula
        ? [{ formula: resolveArea.damageFormula, type: resolveArea.damageType ?? "" }]
        : [];
    if (!parts.length) {
      toast("No damage formula is stored for this area.", "info");
      return;
    }
    try {
      const rolled = parts.map((part) => {
        const result = rollFormula(part.formula, {});
        return { ...part, total: result.total ?? 0 };
      });
      setResolveDamageParts(rolled);
      const total = rolled.reduce((sum, part) => sum + part.total, 0);
      setResolveDamageTotal(total);
      toast(`${templateLabel(resolveArea!)} damage: ${total}`, "success");
    } catch {
      toast("That area damage formula could not be rolled.", "error");
    }
  };

  const applyResolveDamage = (token: Token, multiplier: number, critical = false) => {
    if (!resolveArea) return;
    if (resolveDamageTotal === null) {
      toast("Roll area damage before applying it.", "info");
      return;
    }
    if (resolveApplied[token.id] !== undefined || resolveApplyingRef.current.has(token.id)) return;
    const parts = resolveDamageParts.length
      ? resolveDamageParts
      : [
          {
            formula: resolveArea.damageFormula ?? "",
            type: resolveArea.damageType ?? "",
            total: resolveDamageTotal,
          },
        ];
    // Total parts of the same type before applying IWR and rounding half
    // damage once; send all types as one damage event so dying updates once.
    const totalsByType = new globalThis.Map<string, number>();
    for (const part of parts) {
      const type = String(part.type ?? "").toLowerCase();
      totalsByType.set(type, (totalsByType.get(type) ?? 0) + Math.max(0, part.total));
    }
    const amounts = [...totalsByType.entries()]
      .map(([type, total]) => ({ type, amount: Math.max(0, Math.floor(total * multiplier)) }))
      .filter((part) => part.amount > 0);
    if (!amounts.length) return;
    resolveApplyingRef.current.add(token.id);
    setResolveApplying((current) => ({ ...current, [token.id]: true }));
    const total = amounts.reduce((sum, part) => sum + part.amount, 0);
    damageToken(token.id, {
      amount: total,
      damageType: amounts[0]?.type ?? "",
      nonlethal: false,
      critical,
      onApplied: (applied) => {
        resolveApplyingRef.current.delete(token.id);
        setResolveApplying((current) => {
          const next = { ...current };
          delete next[token.id];
          return next;
        });
        if (applied !== null) {
          setResolveApplied((current) => ({ ...current, [token.id]: applied }));
        }
      },
      parts: amounts,
      area: true,
    });
  };

  const rollResolveSave = (
    token: Token,
    save: "fortitude" | "reflex" | "will",
    upgradeSuccess = false
  ) => {
    const character = token.characterId
      ? (characters.find((entry) => entry.id === token.characterId) ?? null)
      : null;
    const damagingArea =
      save === "reflex" && (Boolean(resolveArea?.damageFormula) || resolveDamageParts.length > 0);
    const modifier =
      damagingArea && character?.summary?.reflexAlternates
        ? character.summary.reflexAlternates.vsDamagingAreaEffect
        : character?.summary?.[save];
    if (typeof modifier !== "number") {
      toast(`No ${SAVE_LABELS[save]} modifier is available for ${token.name}.`, "info");
      return;
    }
    const gmOnly = activeScene?.visible === false || Boolean(resolveArea?.hidden);
    roll(
      `1d20${signed(modifier)}`,
      `${token.name}: ${SAVE_LABELS[save]} save`,
      resolveArea?.saveDc ?? null,
      gmOnly,
      null,
      upgradeSuccess,
      (result) => setResolveSaves((current) => ({ ...current, [token.id]: result }))
    );
  };

  const clearTemplates = () => {
    if (!activeSceneId || !isGm) return;
    if (!requireOnline()) return;
    setScenes((current) =>
      current.map((scene) => (scene.id === activeSceneId ? { ...scene, templates: [] } : scene))
    );
    getSocket().emit("template:clear", { campaignId, sceneId: activeSceneId });
  };

  const roll = (
    formula: string,
    label: string,
    dc: number | null,
    gmOnly: boolean,
    requestId?: string | null,
    upgradeSuccess?: boolean,
    onResult?: (result: RollResult) => void,
    meta?: DiceRollMeta
  ) => {
    if (!requireOnline()) return;
    getSocket().emit(
      "dice:roll",
      {
        campaignId,
        formula,
        label,
        dc,
        visibility: gmOnly ? "gm" : "all",
        requestId: requestId ?? null,
        upgradeSuccess: upgradeSuccess === true,
        ...rollMetaPayload(meta),
      },
      (message) => {
        if (!message) {
          toast("That roll could not be made. Check the formula.", "error");
          return;
        }
        if (message.data && "total" in message.data) {
          toast(rollOutcomeText(label, message.data), "success");
          if (!message.data.concealed) onResult?.(message.data);
        }
      }
    );
  };

  const rollInitiative = async () => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    if (
      initiative.length &&
      !(await confirm({
        title: "Re-roll all initiative?",
        message: "Every combatant rolls again. This resets the current order and round.",
        confirmLabel: "Re-roll all",
        danger: true,
      }))
    ) {
      return;
    }
    getSocket().emit("initiative:roll", { campaignId, sceneId: activeSceneId });
  };

  const startCombat = async () => {
    if (!activeSceneId) {
      toast("Choose a scene before starting combat.", "info");
      return;
    }
    if (
      initiative.length > 0 &&
      !(await confirm({
        title: "Restart combat?",
        message: "Starting a new combat replaces the current initiative order.",
        confirmLabel: "Restart combat",
        danger: true,
      }))
    ) {
      return;
    }
    setCombatStartOpen(true);
  };

  const startCombatNow = (pendingTokenIds: string[]) => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    getSocket().emit(
      "initiative:start",
      { campaignId, sceneId: activeSceneId, pendingTokenIds },
      (result) => {
        if (!result?.ok) {
          toast(result?.error ?? "Could not start combat.", "error");
          return;
        }
        setCombatStartOpen(false);
        toast(
          result.pending
            ? `Combat setup: waiting for ${result.pending} initiative roll${
                result.pending === 1 ? "" : "s"
              }.`
            : "Combat started.",
          "success"
        );
      }
    );
  };

  const submitInitiative = (entryId: string) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:submit", { campaignId, entryId }, (result) => {
      if (result?.ok) toast(`Initiative ${result.initiative}.`, "success");
    });
  };

  const beginCombat = () => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:begin", { campaignId }, (result) => {
      if (!result?.ok) {
        toast(result?.error ?? "Could not begin combat.", "error");
        return;
      }
      toast("Combat started. Round 1.", "success");
    });
  };

  const endTurn = () => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:end-turn", { campaignId }, (result) => {
      if (!result?.ok) toast(result?.error ?? "Could not end turn.", "error");
    });
  };

  const delayTurn = (entryId: string) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:delay", { campaignId, entryId }, (result) => {
      if (!result?.ok) toast(result?.error ?? "Could not delay.", "error");
    });
  };

  const returnFromDelayTurn = (entryId: string) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:return", { campaignId, entryId }, (result) => {
      if (!result?.ok) toast(result?.error ?? "Could not return to the order.", "error");
    });
  };

  const setReadied = (entryId: string, readied: boolean) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:ready", { campaignId, entryId, readied }, (result) => {
      if (!result?.ok) toast(result?.error ?? "Could not change Ready.", "error");
    });
  };

  const undoTurn = async () => {
    if (!canUndoTurn) return;
    if (!requireOnline()) return;
    const subject = undoTurnKind === "round" ? "end of round" : "end of turn";
    const detail = undoTurnLabel ? ` (${undoTurnLabel})` : "";
    if (
      !(await confirm({
        title: `Undo the last ${subject}?`,
        message: `This restores HP, conditions, and the turn marker from before the last ${subject}${detail}.`,
        confirmLabel: "Undo",
      }))
    ) {
      return;
    }
    getSocket().emit("initiative:undo-turn", { campaignId }, (result) => {
      if (!result?.ok) {
        toast(result?.error ?? "Could not undo the last turn.", "error");
        return;
      }
      toast(`Undid the last ${subject}.`, "success");
    });
  };

  const resolveStartChoice = (entryId: string, choice: "heroic-recovery" | "recovery-check") => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:resolve-start", { campaignId, entryId, choice }, (result) => {
      if (!result?.ok) {
        toast(result?.error ?? "Could not resolve the start of turn.", "error");
      }
    });
  };

  const endCombat = async () => {
    if (
      !(await confirm({
        title: "End combat?",
        message: "This clears the initiative order for everyone at the table.",
        confirmLabel: "End combat",
        danger: true,
      }))
    ) {
      return;
    }
    if (!requireOnline()) return;
    getSocket().emit("initiative:end", { campaignId }, (result) => {
      if (!result?.ok) {
        toast(result?.error ?? "Could not end combat.", "error");
        return;
      }
      toast("Combat ended.", "success");
    });
  };

  const emitInitiative = (entries: InitiativeEntry[], nextRound = round, nextTurn = turnIndex) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:update", {
      campaignId,
      entries,
      round: nextRound,
      turnIndex: nextTurn,
      ...(initiativeVersionRef.current ? { baseVersion: initiativeVersionRef.current } : {}),
    });
  };

  const addTokenToInitiative = (tokenId: string) => {
    if (!requireOnline()) return;
    getSocket().emit("initiative:add", { campaignId, tokenId });
  };

  const moveInitiativeEntry = (entryId: string, direction: -1 | 1) => {
    const index = initiative.findIndex((entry) => entry.id === entryId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= initiative.length) return;
    const next = [...initiative];
    [next[index], next[target]] = [next[target], next[index]];
    let nextTurn = turnIndex;
    if (turnIndex === index) nextTurn = target;
    else if (turnIndex === target) nextTurn = index;
    emitInitiative(next, round, nextTurn);
  };

  const setInitiativeValue = (entryId: string, value: number) => {
    emitInitiative(
      initiative.map((entry) => (entry.id === entryId ? { ...entry, initiative: value } : entry))
    );
  };

  const sustainTableAreas = (record: CharacterRecord) => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    const areas = (activeScene?.templates ?? []).filter(
      (entry) => entry.sustained && entry.id && entry.casterUserId === record.userId
    );
    for (const area of areas) {
      getSocket().emit("template:sustain", {
        campaignId,
        sceneId: activeSceneId,
        templateId: area.id!,
      });
    }
    if (areas.length) {
      toast(`Sustained ${areas.length} area${areas.length === 1 ? "" : "s"}.`, "success");
    }
  };

  const endTableAreas = (record: CharacterRecord, spellId: string) => {
    if (!activeSceneId) return;
    if (!requireOnline()) return;
    for (const area of activeScene?.templates ?? []) {
      if (!area.id || area.spellId !== spellId || area.casterUserId !== record.userId) continue;
      getSocket().emit("template:remove", {
        campaignId,
        sceneId: activeSceneId,
        templateId: area.id,
      });
    }
  };

  const endTableSustain = async (record: CharacterRecord, spellId: string) => {
    const spell = record.data.play.sustainedSpells.find((entry) => entry.spellId === spellId);
    const nextDraft: CharacterRecord["data"] = {
      ...record.data,
      play: {
        ...record.data.play,
        sustainedSpells: record.data.play.sustainedSpells.filter(
          (entry) => entry.spellId !== spellId
        ),
      },
    };
    try {
      const result = await api<{ character: CharacterRecord }>(`/api/characters/${record.id}`, {
        method: "PUT",
        body: { data: nextDraft, expectedRevision: record.revision },
      });
      setCharacters((current) =>
        current.map((character) =>
          character.id === result.character.id ? result.character : character
        )
      );
      toast(`Ended ${spell?.name ?? "sustained spell"}.`, "success");
    } catch (error) {
      toast(errorMessage(error), "error");
    }
  };

  const addManualInitiative = (name: string, value: number) => {
    const activeId = initiative[turnIndex]?.id ?? null;
    const next = sortInitiativeEntries([
      ...initiative,
      {
        id: `init_manual_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        tokenId: null,
        name,
        initiative: value,
        color: "#c8a96b",
        ownerId: null,
        sceneId: activeSceneId,
        groupId: null,
        perception: undefined,
      },
    ]);
    const nextTurn = activeId
      ? Math.max(
          0,
          next.findIndex((entry) => entry.id === activeId)
        )
      : 0;
    emitInitiative(next, round, nextTurn);
  };

  const requestRoll = (formula: string, label: string, dc: number | null) => {
    getSocket().emit("dice:request", { campaignId, formula, label, dc }, (message) => {
      if (!message) toast("That roll request could not be sent.", "error");
      else toast("Roll request sent to the table.", "success");
    });
  };

  const confirmDeleteToken = (target: Token) => {
    void confirm({
      title: "Delete token?",
      message: `Delete ${target.name} from this scene?`,
      confirmLabel: "Delete",
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      deleteToken(target.id);
      if (selectedTokenId === target.id) setSelectedTokenId(null);
    });
  };

  const tokenMenuToken = tokenMenu
    ? (sceneTokens.find((token) => token.id === tokenMenu.tokenId) ?? null)
    : null;
  const tokenMenuSections = (token: Token): TokenMenuSection[] => {
    const gm = isGm && !previewAsPlayer;
    const canManage = gm || token.ownerId === user.id;
    const inInitiative = initiative.some(
      (entry) =>
        entry.tokenId === token.id || Boolean(token.groupId && entry.groupId === token.groupId)
    );
    const pinned = scenePins?.ids.includes(token.id) ?? false;
    const view: TokenMenuItem[] = [
      {
        key: "details",
        label: "Show details",
        icon: <PanelRight size={14} />,
        onSelect: () => {
          setShowPinnedOnNarrow(false);
          selectToken(token.id);
        },
      },
    ];
    if (token.characterId && !previewAsPlayer) {
      view.push({
        key: "sheet",
        label: "Open character sheet",
        icon: <FileText size={14} />,
        onSelect: () => setSheetCharacterId(token.characterId!),
      });
    }
    view.push({
      key: "pin",
      label: pinned ? "Unpin panel" : "Pin panel",
      icon: <Pin size={14} />,
      onSelect: () => toggleTokenPin(token),
    });
    if (!previewAsPlayer && activeScene) {
      const sceneId = activeScene.id;
      view.push({
        key: "ping",
        label: "Ping here",
        icon: <Crosshair size={14} />,
        onSelect: () =>
          getSocket().emit("pointer", {
            campaignId,
            sceneId,
            x: token.x,
            y: token.y,
          }),
      });
    }
    const combat: TokenMenuItem[] =
      canManage && !previewAsPlayer
        ? [
            {
              key: "initiative",
              label: inInitiative ? "Already in initiative" : "Add to initiative",
              icon: <Swords size={14} />,
              disabled: inInitiative,
              onSelect: () => addTokenToInitiative(token.id),
            },
          ]
        : [];
    const manage: TokenMenuItem[] = gm
      ? [
          {
            key: "visibility",
            label: token.hidden ? "Reveal to players" : "Hide from players",
            icon: token.hidden ? <Eye size={14} /> : <EyeOff size={14} />,
            onSelect: () => updateToken(token.id, { hidden: !token.hidden }),
          },
        ]
      : [];
    const danger: TokenMenuItem[] = gm
      ? [
          {
            key: "delete",
            label: "Delete token…",
            icon: <Trash2 size={14} />,
            onSelect: () => confirmDeleteToken(token),
          },
        ]
      : [];
    return [
      { key: "view", label: "Token", items: view },
      { key: "combat", label: "Combat", items: combat },
      { key: "manage", label: "GM", items: manage },
      { key: "danger", label: "Remove", danger: true, items: danger },
    ];
  };

  // Delete / Backspace removes the GM's current token selection after a
  // confirm. Kept in a ref so the stable hotkey listener sees fresh selection.
  const deleteSelectionRef = useRef<() => boolean>(() => false);
  deleteSelectionRef.current = () => {
    if (!isGm || previewAsPlayer) return false;
    if (selectedTokenIds.length > 1) {
      const count = selectedTokenIds.length;
      void confirm({
        title: "Delete tokens?",
        message: `Delete ${count} selected tokens from this scene?`,
        confirmLabel: "Delete",
        danger: true,
      }).then((ok) => {
        if (ok) bulkDelete();
      });
      return true;
    }
    const target = selectedToken ?? null;
    if (!target) return false;
    confirmDeleteToken(target);
    return true;
  };

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']"))
        return;
      const key = event.key.toLowerCase();
      if (event.key === "Escape") {
        // Let an open modal consume Escape so closing it does not also drop
        // table fullscreen when focus has not moved into the dialog yet.
        if (document.querySelector(".modal-backdrop")) return;
        setWallMode(false);
        setPropMode(false);
        setPendingProp(null);
        setFogTool(null);
        setMeasureMode(false);
        setPointerMode(false);
        setDrawingTool(null);
        setTemplateKind(null);
        setTemplatePlacement(null);
        setTemplateDurationRounds(null);
        setSelectedPropId(null);
        setSelectedTokenId(null);
        setSheetCharacterId(null);
        setFullscreenMode(false);
        return;
      }
      if (key === "f") {
        event.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (key === "m") {
        if (previewAsPlayer) return;
        event.preventDefault();
        setMeasureMode((current) => !current);
        setFogTool(null);
        setPointerMode(false);
        setDrawingTool(null);
        return;
      }
      if (key === "d") {
        if (previewAsPlayer) return;
        event.preventDefault();
        setDrawingTool((current) => (current === "pen" ? null : "pen"));
        setFogTool(null);
        setMeasureMode(false);
        setPointerMode(false);
        return;
      }
      if (key === "e") {
        if (previewAsPlayer) return;
        event.preventDefault();
        setDrawingTool((current) => (current === "eraser" ? null : "eraser"));
        setFogTool(null);
        setMeasureMode(false);
        setPointerMode(false);
        return;
      }
      if (key === "c") {
        event.preventDefault();
        setRightOpen((open) => !open);
        return;
      }
      if (key === "p") {
        event.preventDefault();
        if (event.shiftKey) setPartyOpen((open) => !open);
        else if (!previewAsPlayer) changePointerMode(!pointerMode);
        return;
      }
      if (key === "t") {
        if (previewAsPlayer) return;
        event.preventDefault();
        setAddTokenOpen(true);
        return;
      }
      if (!isGm || previewAsPlayer) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        if (deleteSelectionRef.current()) event.preventDefault();
        return;
      }
      if ((key === "r" || key === "h" || key === "g") && activeScene?.fogEnabled) {
        event.preventDefault();
        const tool = key === "r" ? "reveal" : key === "h" ? "hide" : "drag";
        setPrepTool("fog");
        setFogTool((current) => (current === tool ? null : tool));
        setWallMode(false);
        setPropMode(false);
        setMeasureMode(false);
        setPointerMode(false);
        setDrawingTool(null);
        return;
      }
      if (key === "i" && activeSceneId) {
        event.preventDefault();
        void rollInitiative();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    active,
    activeScene?.fogEnabled,
    activeSceneId,
    campaignId,
    changePointerMode,
    initiative.length,
    isGm,
    pointerMode,
    previewAsPlayer,
    setSelectedTokenId,
    toggleFullscreen,
  ]);

  const expanded = fullscreenMode;
  const activeSceneIndex = scenes.findIndex((scene) => scene.id === activeSceneId);
  const previousScene = activeSceneIndex > 0 ? scenes[activeSceneIndex - 1] : null;
  const nextScene =
    activeSceneIndex >= 0 && activeSceneIndex < scenes.length - 1
      ? scenes[activeSceneIndex + 1]
      : null;
  const defaultPosition = activeScene
    ? suggestedTokenPosition(activeScene, tokens)
    : { x: 100, y: 100 };

  if (!activeScene || !canvasScene) {
    return (
      <div className="table-empty">
        <EmptyState
          icon={<Map size={34} />}
          title="No scene yet"
          description={
            isGm ? "Create your first map to open the table." : "The GM hasn't opened a scene yet."
          }
          action={
            isGm ? (
              <Button variant="primary" onClick={() => setSceneManagerOpen(true)}>
                <Plus size={15} /> Create a scene
              </Button>
            ) : null
          }
        />
        <SceneManagerModal
          open={sceneManagerOpen}
          onClose={() => setSceneManagerOpen(false)}
          canManage={isGm}
          campaignId={campaignId}
          scenes={scenes}
          activeSceneId={activeSceneId}
          onActivate={activateScene}
          onDelete={deleteScene}
          onDuplicate={duplicateScene}
          onReorder={reorderScenes}
          onCreated={(scene) =>
            setScenes((current) =>
              current.some((item) => item.id === scene.id) ? current : [...current, scene]
            )
          }
          onEdit={setEditingScene}
        />
      </div>
    );
  }

  const wallsEnabled = Boolean(campaignSettings.enabled && activeLayers.walls);
  const propsEnabled = Boolean(campaignSettings.enabled && activeLayers.props);
  const wallCount = activeScene.walls.length;

  const renderTokenPanel = (token: Token, pinned = false) => {
    const rollVisibility = tokenRollVisibility[token.id];
    const secretRolls =
      rollVisibility?.hidden === token.hidden && rollVisibility.sceneGmOnly === sceneGmOnly
        ? rollVisibility.secret
        : defaultSecretRolls(token.hidden, sceneGmOnly, isGm);
    return (
      <TokenQuickPanel
        key={token.id}
        token={token}
        campaignId={campaignId}
        characters={characters}
        isGm={isGm}
        canManage={isGm || token.ownerId === user.id}
        lightingEnabled={activeLayers.lighting}
        mount={sceneTokens.find((entry) => entry.id === token.mountedOnId)}
        rider={sceneTokens.find((entry) => entry.mountedOnId === token.id)}
        isPinned={scenePins?.ids.includes(token.id) ?? false}
        isCurrentTurn={isTokenTurn(token)}
        secretRolls={secretRolls}
        onSecretChange={(secret) =>
          setTokenRollVisibility((current) => ({
            ...current,
            [token.id]: { hidden: token.hidden, sceneGmOnly, secret },
          }))
        }
        onTogglePin={() => toggleTokenPin(token)}
        onLocate={() => canvasRef.current?.locateToken(token)}
        onClose={pinned ? () => openPinnedToken(null) : () => setSelectedTokenId(null)}
        onUpdate={(patch) => updateToken(token.id, patch)}
        onDismount={() => mountToken(token.id, null)}
        onDamage={(amount, damageType, nonlethal, critical, metadata) =>
          damageToken(token.id, { amount, damageType, nonlethal, critical, metadata })
        }
        onDelete={() => deleteToken(token.id)}
        onOpenCharacter={setSheetCharacterId}
        onAddToInitiative={() => addTokenToInitiative(token.id)}
        onRoll={roll}
        onChat={sendChat}
      />
    );
  };

  return (
    <div
      className={`vtt core-table-vtt ${partyOpen ? "" : "party-collapsed"} ${rightOpen ? "" : "right-collapsed"} ${sheetCharacterId && !previewAsPlayer ? "sheet-open" : ""} ${fullscreenMode ? "is-fullscreen" : ""} ${previewAsPlayer ? "is-preview" : ""} ${connectionStatus === "online" ? "" : "is-offline"}`}
    >
      {connectionStatus !== "online" ? (
        <div className="vtt-offline-banner" role="status" aria-live="polite">
          <span>
            {connectionStatus === "connecting"
              ? "Connecting to the live table…"
              : "Offline — table changes are disabled until the connection returns."}
          </span>
        </div>
      ) : null}
      {previewAsPlayer ? (
        <div className="map-preview-banner" role="status">
          <span>
            Player preview — hidden tokens, GM-only props and walls, secret chat, and read-only
            controls.
          </span>
          <Button size="sm" variant="secondary" onClick={() => setPreviewAsPlayer(false)}>
            Exit preview
          </Button>
        </div>
      ) : null}
      <MapScreenReaderSummary
        sceneName={activeScene.name}
        width={activeScene.width}
        height={activeScene.height}
        gridSize={activeScene.gridSize}
        tokens={summaryTokens}
        isGm={previewAsPlayer ? false : isGm}
        preview={previewAsPlayer}
        selectedTokenId={selectedTokenId}
        initiative={previewAsPlayer ? previewInitiative.entries : initiative}
        round={round}
        turnIndex={previewAsPlayer ? previewInitiative.turnIndex : turnIndex}
      />
      <CoreToolbar
        isGm={isGm && !previewAsPlayer}
        prepMode={prepTool !== null}
        showFogTools={prepTool === "fog"}
        onPrepMode={(next) => {
          if (next === (prepTool !== null)) return;
          clearMapTools();
          setPrepTool(next ? "fog" : null);
        }}
        activeSceneName={activeScene.name}
        onPreviousScene={previousScene ? () => activateScene(previousScene.id) : undefined}
        onNextScene={nextScene ? () => activateScene(nextScene.id) : undefined}
        onOpenScenes={() => setSceneManagerOpen(true)}
        onAddToken={() => setAddTokenOpen(true)}
        onStartCombat={startCombat}
        combatSetup={round === 0}
        combatRound={
          round > 0 && (previewAsPlayer ? previewInitiative.entries : initiative).length
            ? round
            : null
        }
        onFocusInitiative={() => {
          const bar = document.getElementById(INITIATIVE_BAR_ID);
          if (!bar) return;
          bar.scrollIntoView({ block: "nearest" });
          // Land on the main turn action when there is one, else the bar itself.
          const target =
            bar.querySelector<HTMLElement>(".initiative-next-turn:not(:disabled)") ??
            bar.querySelector<HTMLElement>(".combat-setup-actions button:not(:disabled)") ??
            bar;
          target.focus();
        }}
        bestiaryOpen={bestiaryOpen}
        onToggleBestiary={() => {
          setBestiaryOpen((open) => !open);
          setFogTool(null);
          setMeasureMode(false);
          setPointerMode(false);
          setDrawingTool(null);
        }}
        onOpenEncounters={() => {
          setEncounterBuilderOpen(true);
          setBestiaryOpen(false);
          setFogTool(null);
          setMeasureMode(false);
          setPointerMode(false);
          setDrawingTool(null);
        }}
        fogTool={fogTool}
        onFogTool={(next) => {
          setFogTool(next);
          setMeasureMode(false);
          setPointerMode(false);
          setDrawingTool(null);
        }}
        onRevealAll={revealAllFog}
        brushSize={brushSize}
        onBrushSize={setBrushSize}
        brushShape={brushShape}
        onBrushShape={(shape) => {
          setBrushShape(shape);
          setBrushSize((size) => clampFogBrushSize(shape, size));
        }}
        measureMode={measureMode}
        onMeasureMode={(next) => {
          setMeasureMode(next);
          setFogTool(null);
          setPointerMode(false);
          setDrawingTool(null);
        }}
        areaActive={templateKind !== null}
        onArea={() => {
          setPointerMode(false);
          if (templateKind) cancelAreaPlacement();
          else beginAreaPlacement();
        }}
        connectionStatus={connectionStatus}
        presence={presence}
        partyOpen={partyOpen}
        onPartyOpen={setPartyOpen}
        rightOpen={rightOpen}
        onRightOpen={setRightOpen}
        expanded={expanded}
        onFullscreen={toggleFullscreen}
        myCharacterId={myCharacterId}
        myCharacters={myCharacters.map((character) => ({
          id: character.id,
          name: character.name,
        }))}
        onMyCharacterChange={setMyCharacterChoice}
        onOpenMySheet={() => {
          if (myCharacterId) setSheetCharacterId(myCharacterId);
          else toast("You do not have a character in this campaign yet.", "info");
        }}
        chatUnread={chatUnread}
        tokenViewSwitch={
          lastPinnedToken ? (
            <div className="vtt-pins-view-switch" role="group" aria-label="Token details view">
              <Button
                size="sm"
                aria-pressed={!showPinPane}
                onClick={() => {
                  setShowPinnedOnNarrow(false);
                  setRightOpen(false);
                }}
              >
                Selected
              </Button>
              <Button
                size="sm"
                icon={<Pin size={14} />}
                aria-pressed={showPinPane}
                onClick={() => {
                  openPinnedToken(lastPinnedToken.id);
                  setRightOpen(false);
                }}
              >
                Pinned ({pinnedTokens.length})
              </Button>
            </div>
          ) : undefined
        }
      />

      {isGm && !previewAsPlayer && prepTool ? (
        <MapAuthoringToolbar
          wallsEnabled={wallsEnabled}
          propsEnabled={propsEnabled}
          wallMode={wallMode}
          wallKind={wallKind}
          wallHidden={wallHidden}
          wallCount={wallCount}
          propMode={propMode}
          pendingPropName={pendingProp?.name ?? ""}
          selectedProp={selectedProp}
          tool={prepTool}
          onTool={(next) => {
            if (prepTool === next) return;
            clearMapTools();
            setPrepTool(next);
          }}
          onSceneSettings={() => {
            clearMapTools();
            setEditingScene(activeScene);
          }}
          onWallTool={chooseWallTool}
          onWallHidden={setWallHidden}
          onClearWalls={() => {
            if (window.confirm("Clear every wall and door on this scene?")) saveWalls([]);
          }}
          onOpenPropPalette={() => setPropPaletteOpen(true)}
          onPropMode={choosePropTool}
          onRotateProp={() =>
            updateSelectedProp({ rotation: ((selectedProp?.rotation ?? 0) + 45) % 360 })
          }
          onScaleProp={(factor) => {
            if (!selectedProp) return;
            updateSelectedProp({
              width: Math.max(8, Math.round(selectedProp.width * factor)),
              height: Math.max(8, Math.round(selectedProp.height * factor)),
            });
          }}
          onTogglePropLock={() => updateSelectedProp({ locked: !selectedProp?.locked })}
          onTogglePropVisible={() => updateSelectedProp({ visible: !selectedProp?.visible })}
          onTogglePropLayer={() =>
            updateSelectedProp({
              layer: selectedProp?.layer === "overhead" ? "ground" : "overhead",
            })
          }
          onDeleteProp={() => {
            if (!selectedProp) return;
            saveProps(activeScene.props.filter((prop) => prop.id !== selectedProp.id));
            setSelectedPropId(null);
          }}
          onPreview={() => {
            clearMapTools();
            setSelectedPropId(null);
            setSelectedTokenId(null);
            setPreviewAsPlayer(true);
          }}
        />
      ) : null}

      <div className="vtt-body">
        {partyOpen ? (
          <PartyRail
            characters={characters}
            tokens={tokens}
            presence={presence}
            sceneId={activeSceneId}
            selectedTokenId={selectedTokenId}
            onSelectToken={(id) => {
              setShowPinnedOnNarrow(false);
              setSelectedTokenId(id);
            }}
            onOpenCharacter={previewAsPlayer ? undefined : setSheetCharacterId}
            canDragCharacter={(character) =>
              !previewAsPlayer && (isGm || character.userId === user.id)
            }
          />
        ) : null}

        <div
          className={`vtt-map-and-pins${activePin ? " has-open-pin" : ""}${showPinPane ? " show-pinned-on-narrow" : ""}`}
        >
          <div className={`vtt-center ${bestiaryOpen ? "has-bestiary" : ""}`}>
            <InitiativeBar
              entries={previewAsPlayer ? previewInitiative.entries : initiative}
              round={round}
              turnIndex={previewAsPlayer ? previewInitiative.turnIndex : turnIndex}
              isGm={isGm && !previewAsPlayer}
              myUserId={user.id}
              onStartCombat={startCombat}
              onSubmitInitiative={submitInitiative}
              onBeginCombat={beginCombat}
              onEndTurn={endTurn}
              onDelay={delayTurn}
              onReturnFromDelay={returnFromDelayTurn}
              onSetReadied={setReadied}
              onUndoTurn={undoTurn}
              canUndoTurn={previewAsPlayer ? false : canUndoTurn}
              undoTurnLabel={undoTurnLabel}
              undoTurnKind={undoTurnKind}
              onResolveStart={resolveStartChoice}
              onEndCombat={endCombat}
              onRoll={rollInitiative}
              onEndRound={() => {
                if (!requireOnline()) return;
                getSocket().emit("initiative:end-round", { campaignId }, (result) => {
                  if (!result?.ok) toast(result?.error ?? "Could not end the round.", "error");
                });
              }}
              onRemove={(entryId) => {
                if (!requireOnline()) return;
                getSocket().emit("initiative:remove", { campaignId, entryId });
              }}
              onReroll={(entryId) => {
                if (!requireOnline()) return;
                getSocket().emit("initiative:reroll", { campaignId, entryId });
              }}
              onMove={moveInitiativeEntry}
              onSetValue={setInitiativeValue}
              onAddManual={addManualInitiative}
              onSetTurn={(index) => emitInitiative(initiative, round, index)}
              readOnly={previewAsPlayer}
            />

            {activeCharacter ? (
              <SustainReminder
                key={`${activeCharacter.id}:${round}:${turnIndex}`}
                character={activeCharacter}
                canEnd={!previewAsPlayer && (isGm || activeCharacter.userId === user.id)}
                onEnd={(spellId) => {
                  void endTableSustain(activeCharacter, spellId);
                  endTableAreas(activeCharacter, spellId);
                }}
                onSustain={() => sustainTableAreas(activeCharacter)}
                onOpenSheet={() => setSheetCharacterId(activeCharacter.id)}
              />
            ) : null}

            {templateKind ? (
              <div className="aoe-placement-bar" role="status">
                <div className="aoe-placement-copy">
                  <strong>
                    {templatePlacement
                      ? templatePlacement.label
                      : `Place a ${TEMPLATE_LABELS[templateKind].toLowerCase()}`}
                  </strong>
                  <span className="tiny muted">
                    {templatePlacement
                      ? `${templatePlacement.size} ft. · ${
                          templatePlacement.effect || "click and drag on the map"
                        }`
                      : "Click and drag on the map to place the area."}
                  </span>
                </div>
                {templatePlacement ? (
                  <span className="aoe-placement-size">{templatePlacement.size} ft.</span>
                ) : (
                  <>
                    <Select
                      aria-label="Area shape"
                      value={templateKind}
                      onChange={(event) => setTemplateKind(event.target.value as TemplateKind)}
                    >
                      {(Object.keys(TEMPLATE_LABELS) as TemplateKind[]).map((kind) => (
                        <option key={kind} value={kind}>
                          {TEMPLATE_LABELS[kind]}
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Area size in feet"
                      value={templateSize}
                      onChange={(event) => setTemplateSize(Number(event.target.value))}
                    >
                      {TEMPLATE_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {size} ft.
                        </option>
                      ))}
                    </Select>
                    <Select
                      aria-label="Area duration in rounds"
                      value={templateDurationRounds ?? ""}
                      onChange={(event) =>
                        setTemplateDurationRounds(
                          event.target.value ? Number(event.target.value) : null
                        )
                      }
                    >
                      <option value="">Until cleared</option>
                      {[1, 2, 3, 5, 10].map((rounds) => (
                        <option key={rounds} value={rounds}>
                          {rounds} round{rounds === 1 ? "" : "s"}
                        </option>
                      ))}
                    </Select>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={cancelAreaPlacement}>
                  Cancel
                </Button>
              </div>
            ) : null}

            {previewHiddenScene ? (
              <div className="vtt-preview-hidden-scene" role="status">
                <p>This scene is hidden from players.</p>
                <span>Choose a visible scene or exit preview to keep preparing.</span>
              </div>
            ) : (
              <SceneCanvas
                ref={canvasRef}
                scene={displayScene ?? canvasScene}
                tokens={displayTokens}
                characters={characters}
                isGm={isGm && !previewAsPlayer}
                userId={user.id}
                selectedTokenId={selectedTokenId}
                selectedTokenIds={selectedTokenIds}
                onSelectToken={(id, additive) => {
                  if (id) setShowPinnedOnNarrow(false);
                  selectToken(id, additive);
                }}
                onSelectTokens={(ids, additive) => {
                  if (ids.length) setShowPinnedOnNarrow(false);
                  selectTokens(ids, additive);
                }}
                onOpenCharacter={previewAsPlayer ? undefined : setSheetCharacterId}
                onTokenContextMenu={(tokenId, x, y) => setTokenMenu({ tokenId, x, y })}
                onMoveToken={previewAsPlayer ? () => undefined : moveToken}
                onResizeToken={
                  previewAsPlayer ? undefined : (tokenId, size) => updateToken(tokenId, { size })
                }
                onMountToken={previewAsPlayer ? () => undefined : mountToken}
                onBlockedMove={(message) => toast(message, "info")}
                onFog={previewAsPlayer ? () => undefined : applyFog}
                fogBrush={!previewAsPlayer && activeScene.fogEnabled ? fogBrush : null}
                fogDrag={!previewAsPlayer && activeScene.fogEnabled && fogTool === "drag"}
                brushSize={brushSize}
                brushShape={brushShape}
                measureMode={measureMode}
                wallMode={wallMode && !previewAsPlayer}
                wallKind={wallKind}
                wallHidden={wallHidden}
                onWalls={saveWalls}
                previewMode={previewAsPlayer}
                propMode={propMode && !previewAsPlayer}
                pendingProp={pendingProp}
                selectedPropId={selectedPropId}
                onPlaceProp={placeProp}
                onSelectProp={setSelectedPropId}
                onMoveProp={moveProp}
                pointerMode={previewAsPlayer ? false : pointerMode}
                onPointerMode={previewAsPlayer ? () => undefined : changePointerMode}
                pointerColor={selfPointerColor}
                selfPointerLabel={selfPointerLabel}
                remotePointers={remotePointers}
                onPointer={(x, y) => {
                  if (!previewAsPlayer) {
                    getSocket().emit("pointer", { campaignId, sceneId: activeScene.id, x, y });
                  }
                }}
                onPointerEnd={() => {
                  if (!previewAsPlayer) {
                    getSocket().emit("pointer:hide", { campaignId, sceneId: activeScene.id });
                  }
                }}
                onDropMonster={isGm && !previewAsPlayer ? placeMonster : undefined}
                onDropCharacter={previewAsPlayer ? undefined : placeCharacterAt}
                templateKind={previewAsPlayer ? null : templateKind}
                templateSize={templateSize}
                templateHidden={false}
                onTemplate={placeTemplate}
                drawingTool={previewAsPlayer ? null : drawingTool}
                drawingColor={drawingColor}
                drawingWidth={drawingWidth}
                onDrawingToolChange={(next) => {
                  setDrawingTool(next);
                  if (next) {
                    setFogTool(null);
                    setMeasureMode(false);
                    setPointerMode(false);
                  }
                }}
                onDrawingColorChange={setDrawingColor}
                onDrawingWidthChange={setDrawingWidth}
                onAddDrawing={(points, color, width) =>
                  getSocket().emit("drawing:add", {
                    campaignId,
                    sceneId: activeScene.id,
                    drawing: { points, color, width },
                  })
                }
                onEraseDrawing={(drawingId) =>
                  getSocket().emit("drawing:erase", {
                    campaignId,
                    sceneId: activeScene.id,
                    drawingId,
                  })
                }
                onClearMyDrawings={() =>
                  getSocket().emit("drawing:clear", {
                    campaignId,
                    sceneId: activeScene.id,
                    scope: "mine",
                  })
                }
                onClearAllDrawings={() =>
                  getSocket().emit("drawing:clear", {
                    campaignId,
                    sceneId: activeScene.id,
                    scope: "all",
                  })
                }
              />
            )}

            {displayTemplates.length ? (
              <div className="aoe-active-panel">
                <div className="aoe-active-title">
                  <strong>Active areas</strong>
                  <span>{displayTemplates.length}</span>
                </div>
                <div className="aoe-active-list">
                  {displayTemplates.map((entry, index) => {
                    const remaining = entry.expiresRound
                      ? Math.max(0, entry.expiresRound - round + 1)
                      : null;
                    const sustainedAtMax =
                      entry.sustained && entry.placedRound && entry.maxDurationRounds
                        ? round - entry.placedRound + 1 >= entry.maxDurationRounds
                        : false;
                    return (
                      <div className="aoe-active-row" key={entry.id ?? `${entry.kind}-${index}`}>
                        <span
                          className="aoe-swatch"
                          style={{ background: entry.color ?? TEMPLATE_COLOR }}
                        />
                        <div className="grow">
                          <div className="aoe-active-name">{templateLabel(entry)}</div>
                          {entry.effect ? <span className="tiny muted">{entry.effect}</span> : null}
                        </div>
                        <div className="aoe-active-meta">
                          {entry.sustained ? <span className="aoe-badge">Sustained</span> : null}
                          <span className="tiny muted">
                            {remaining === null ? "until cleared" : `${remaining} rd`}
                          </span>
                        </div>
                        {entry.id &&
                        !previewAsPlayer &&
                        (isGm || entry.casterUserId === user.id) ? (
                          <div className="aoe-row-actions">
                            {entry.sustained && !sustainedAtMax ? (
                              <button
                                type="button"
                                className="aoe-action"
                                aria-label={`Sustain area ${templateLabel(entry)}`}
                                onClick={() => sustainTemplate(entry)}
                              >
                                Sustain
                              </button>
                            ) : null}
                            {isGm && !previewAsPlayer ? (
                              <button
                                type="button"
                                className="aoe-action"
                                aria-label={`Resolve area ${templateLabel(entry)}`}
                                onClick={() => openResolveArea(entry)}
                              >
                                Resolve
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="aoe-clear"
                              aria-label={`Clear area ${templateLabel(entry)}`}
                              onClick={() => removeTemplate(entry)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {isGm && !previewAsPlayer ? (
                  <Button size="sm" variant="ghost" onClick={clearTemplates}>
                    Clear all
                  </Button>
                ) : null}
              </div>
            ) : null}

            {!previewAsPlayer ? (
              <QuickRollDock
                groups={favoriteCharacters}
                disabled={connectionStatus !== "online"}
                onRoll={(favoriteRoll, characterId) => {
                  const owner =
                    favoriteCharacters.length > 1
                      ? favoriteCharacters.find((group) => group.characterId === characterId)
                      : undefined;
                  roll(
                    favoriteRoll.formula,
                    owner ? `${owner.characterName}: ${favoriteRoll.label}` : favoriteRoll.label,
                    null,
                    false,
                    null,
                    favoriteRoll.upgradeSuccess,
                    undefined,
                    favoriteRollMeta(favoriteRoll)
                  );
                }}
              />
            ) : null}

            {isGm && bestiaryOpen && !previewAsPlayer ? (
              <BestiaryPalette
                onAdd={(monster, count) => placeMonster(monster, count)}
                onClose={() => setBestiaryOpen(false)}
              />
            ) : null}

            {selectedToken && !previewAsPlayer ? (
              <div
                className={`vtt-selected-token-panel${selectedToken.id === activePin?.id ? " is-already-open" : ""}`}
              >
                {renderTokenPanel(selectedToken)}
              </div>
            ) : null}
          </div>
          {pinnedTokens.length ? (
            <aside className="vtt-pinned-tokens" aria-label="Pinned tokens">
              <div className="vtt-pinned-controls">
                <Button
                  size="sm"
                  icon={<Pin size={14} />}
                  aria-expanded={Boolean(activePin)}
                  onClick={() => openPinnedToken(activePin ? null : lastPinnedToken.id)}
                  className="vtt-pins-desktop-toggle"
                >
                  Pinned tokens ({pinnedTokens.length})
                </Button>
              </div>
              <div className="vtt-pinned-content" hidden={!activePin}>
                <div
                  ref={pinListRef}
                  className="vtt-pin-list"
                  role="group"
                  aria-label="Choose pinned token"
                >
                  {pinnedTokens.map((token) => (
                    <Button
                      key={token.id}
                      size="sm"
                      aria-pressed={token.id === activePin?.id}
                      onClick={() => openPinnedToken(token.id)}
                    >
                      {token.name}
                      {canSeeCreatureStats(token, isGm) && token.hpCurrent !== null
                        ? ` · ${token.hpCurrent} HP`
                        : ""}
                      {isTokenTurn(token) ? " · Current turn" : ""}
                    </Button>
                  ))}
                </div>
                {pinnedTokens.map((token) => (
                  <div className="vtt-pin-panel" key={token.id} hidden={token.id !== activePin?.id}>
                    {renderTokenPanel(token, true)}
                  </div>
                ))}
              </div>
            </aside>
          ) : null}
        </div>

        <aside className={`vtt-right ${rightOpen ? "" : "vtt-right-hidden"}`}>
          {!previewAsPlayer ? (
            <details className="core-audio">
              <summary>
                <Volume2 size={13} /> Soundtrack
              </summary>
              <SoundPanel
                campaignId={campaignId}
                isGm={isGm}
                tracks={audioTracks}
                state={audioState}
                onTracksChange={setAudioTracks}
              />
            </details>
          ) : null}
          <ChatPanel
            messages={displayMessages}
            presence={presence}
            user={user}
            isGm={isGm && !previewAsPlayer}
            disabled={previewAsPlayer || connectionStatus !== "online"}
            campaignId={campaignId}
            tokens={sceneTokens}
            onSend={sendChat}
            onRoll={(formula, label, dc, gmOnly, requestId, options) =>
              roll(
                formula,
                label,
                dc,
                gmOnly,
                requestId,
                options?.upgradeSuccess,
                undefined,
                options?.meta
              )
            }
            onRequest={requestRoll}
          />
        </aside>
      </div>

      {isGm && !previewAsPlayer && selectedTokenIds.length > 1 ? (
        <button type="button" className="bulk-token-trigger" onClick={() => setBulkOpen(true)}>
          Bulk actions ({selectedTokenIds.length})
        </button>
      ) : null}

      <PropPalette
        open={propPaletteOpen}
        onClose={() => setPropPaletteOpen(false)}
        onChoose={(prop) => {
          setPendingProp(prop);
          setPropPaletteOpen(false);
          clearMapTools("prop");
          setPropMode(true);
        }}
      />

      <BulkTokenPanel
        open={bulkOpen}
        tokens={selectedTokens}
        onClose={() => setBulkOpen(false)}
        onSetHp={(hp) => bulkUpdate({ hpCurrent: hp })}
        onDamage={(amount) => {
          if (!requireOnline()) return;
          for (const token of selectedTokens) {
            getSocket().emit("token:damage", {
              campaignId,
              tokenId: token.id,
              amount,
              damageType: "untyped",
              nonlethal: false,
              critical: false,
            });
          }
        }}
        onAddCondition={bulkAddCondition}
        onClearConditions={() => bulkUpdate({ conditions: [] })}
        onSetHidden={(hidden) => bulkUpdate({ hidden })}
        onSetLocked={(locked) => bulkUpdate({ locked })}
        onDelete={bulkDelete}
      />

      <SceneManagerModal
        open={sceneManagerOpen}
        onClose={() => setSceneManagerOpen(false)}
        canManage={isGm}
        campaignId={campaignId}
        scenes={scenes}
        activeSceneId={activeSceneId}
        onActivate={activateScene}
        onDelete={deleteScene}
        onDuplicate={duplicateScene}
        onReorder={reorderScenes}
        onCreated={(scene) => {
          setScenes((current) =>
            current.some((item) => item.id === scene.id) ? current : [...current, scene]
          );
          setActiveSceneId((current) => current ?? scene.id);
        }}
        onEdit={(scene) => {
          setSceneManagerOpen(false);
          setEditingScene(scene);
        }}
      />
      {isGm ? (
        <SceneEditModal
          open={Boolean(editingScene)}
          onClose={() => setEditingScene(null)}
          scene={editingScene}
          campaignMapLayersEnabled={campaignSettings.enabled}
          campaignMapLayers={campaignSettings.layers}
          onSave={updateScene}
          onDelete={deleteScene}
        />
      ) : null}
      <AddTokenModal
        open={addTokenOpen}
        onClose={() => setAddTokenOpen(false)}
        characters={characters}
        onCreate={createToken}
        onCreateMany={createTokens}
        defaultPosition={defaultPosition}
        gridSize={activeScene.gridSize}
        isGm={isGm && !previewAsPlayer}
        userId={user.id}
        placedCharacterIds={placedCharacterIds}
      />

      <CombatStartModal
        open={combatStartOpen}
        groups={combatPromptGroups}
        onClose={() => setCombatStartOpen(false)}
        onStart={startCombatNow}
      />

      {confirmDialog}
      {tokenMenu && tokenMenuToken ? (
        <TokenContextMenu
          title={tokenMenuToken.name}
          x={tokenMenu.x}
          y={tokenMenu.y}
          sections={tokenMenuSections(tokenMenuToken)}
          onClose={closeTokenMenu}
        />
      ) : null}

      <Modal
        open={encounterBuilderOpen}
        onClose={() => setEncounterBuilderOpen(false)}
        title="Encounters"
        extraWide
      >
        <EncounterBuilder
          campaignId={campaignId}
          isGm={isGm}
          characters={characters}
          scenes={scenes}
          activeSceneId={activeSceneId}
          toast={toast}
          onLaunched={(result) => {
            setEncounterBuilderOpen(false);
            setActiveSceneId(result.sceneId);
            void refreshTable();
          }}
        />
      </Modal>

      {resolveArea ? (
        <Modal
          open
          onClose={closeResolveArea}
          title={`Resolve ${templateLabel(resolveArea)}`}
          subtitle={
            resolveArea.save
              ? `${SAVE_LABELS[resolveArea.save]}${resolveArea.saveDc ? ` DC ${resolveArea.saveDc}` : ""}${resolveArea.basicSave ? " · basic save" : ""}`
              : "Area resolution"
          }
          footer={
            <Button variant="ghost" onClick={closeResolveArea}>
              Close
            </Button>
          }
        >
          <div className="stack">
            {resolveArea.effect ? <p className="small">{resolveArea.effect}</p> : null}
            {resolveArea.damageFormula ? (
              <div className="aoe-resolve-damage">
                <code>{resolveArea.damageFormula}</code>
                {resolveArea.damageType ? (
                  <span className="muted">{resolveArea.damageType}</span>
                ) : null}
                <Button size="sm" variant="secondary" onClick={rollResolveDamage}>
                  Roll damage
                </Button>
                {resolveDamageTotal !== null ? (
                  <strong className="aoe-resolve-total">{resolveDamageTotal}</strong>
                ) : null}
              </div>
            ) : (
              <p className="muted small">No damage formula is stored for this area.</p>
            )}
            <div className="aoe-resolve-targets">
              <h4>Targets</h4>
              {(() => {
                const targets = tokensInTemplate(
                  sceneTokens,
                  resolveArea,
                  activeScene?.gridSize ?? 70
                );
                if (!targets.length) {
                  return <p className="muted small">No tokens are inside this area.</p>;
                }
                return targets.map((token) => {
                  const summary = token.characterId
                    ? (characters.find((entry) => entry.id === token.characterId)?.summary ?? null)
                    : null;
                  const saveResult = resolveSaves[token.id] ?? null;
                  const autoMultiplier =
                    resolveArea.basicSave && saveResult
                      ? basicSaveDamageMultiplier(saveResult.degree)
                      : null;
                  const autoAmount =
                    resolveDamageTotal !== null && autoMultiplier !== null
                      ? Math.max(0, Math.floor(resolveDamageTotal * autoMultiplier))
                      : null;
                  const appliedAmount = resolveApplied[token.id];
                  const applying = Boolean(resolveApplying[token.id]);
                  const alreadyApplied = appliedAmount !== undefined;
                  return (
                    <div className="aoe-resolve-target" key={token.id}>
                      <div className="aoe-resolve-target-info">
                        <div className="aoe-resolve-target-head">
                          <strong>{token.name}</strong>
                          <span className="tiny muted">
                            {token.hpCurrent ?? "?"} / {token.hpMax ?? "?"} HP
                          </span>
                        </div>
                        {saveResult && resolveArea.save ? (
                          <span
                            className={`aoe-resolve-save${
                              saveResult.degree ? ` is-${saveResult.degree}` : ""
                            }`}
                          >
                            {SAVE_LABELS[resolveArea.save]} {saveResult.total}
                            {resolveArea.saveDc ? ` vs DC ${resolveArea.saveDc}` : ""}
                            {saveResult.degree ? ` · ${DEGREE_LABELS[saveResult.degree]}` : ""}
                          </span>
                        ) : null}
                      </div>
                      <div className="aoe-resolve-actions">
                        {resolveArea.save ? (
                          summary ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                rollResolveSave(
                                  token,
                                  resolveArea.save!,
                                  summary?.saveUpgrades?.[resolveArea.save!] ?? false
                                )
                              }
                            >
                              Roll {SAVE_LABELS[resolveArea.save]}
                            </Button>
                          ) : (
                            <span className="tiny muted">No sheet save</span>
                          )
                        ) : null}
                        {autoMultiplier !== null ? (
                          autoMultiplier === 0 ? (
                            <span className="aoe-resolve-no-damage">No damage</span>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={resolveDamageTotal === null || alreadyApplied || applying}
                              onClick={() =>
                                applyResolveDamage(token, autoMultiplier, autoMultiplier > 1)
                              }
                            >
                              {alreadyApplied
                                ? "Applied"
                                : applying
                                  ? "Applying…"
                                  : autoAmount !== null
                                    ? `Apply ${autoAmount}`
                                    : "Apply"}
                            </Button>
                          )
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={resolveDamageTotal === null || alreadyApplied || applying}
                              onClick={() => applyResolveDamage(token, 1)}
                            >
                              Full
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={resolveDamageTotal === null || alreadyApplied || applying}
                              onClick={() => applyResolveDamage(token, 0.5)}
                            >
                              Half
                            </Button>
                          </>
                        )}
                        {alreadyApplied ? (
                          <span className="aoe-resolve-applied">
                            {(appliedAmount ?? 0) > 0
                              ? `Applied ${appliedAmount}`
                              : "No damage applied"}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
            <p className="tiny muted">
              Roll area damage once, then roll each target's save. Basic saves apply the damage
              automatically from the rolled degree; other areas use Full or Half. The first listed
              damage type is used for resistances.
            </p>
          </div>
        </Modal>
      ) : null}
      {sheetCharacterId && !previewAsPlayer ? (
        <CharacterSheetView
          characterId={sheetCharacterId}
          mode="overlay"
          defaultHiddenRolls={isGm}
          sceneTokens={sceneTokens}
          rollTargetId={sheetRollTargetId}
          onRollTargetChange={setSheetRollTargetId}
          combatActive={initiative.length > 0}
          onClose={() => setSheetCharacterId(null)}
          onRoll={(formula, label, dc, gmOnly, requestId, upgradeSuccess, meta) =>
            roll(formula, label, dc, gmOnly, requestId, upgradeSuccess, undefined, meta)
          }
          onCastArea={beginSpellArea}
        />
      ) : null}
      {rollReveals[0] ? (
        <DiceRollOverlay
          key={rollReveals[0].id}
          roll={rollReveals[0].result}
          roller={rollReveals[0].roller}
          quick={diceSetting === "short" || rollReveals.length > 1}
          pending={rollReveals.length - 1}
          onDone={dismissRollReveal}
        />
      ) : null}
    </div>
  );
}
