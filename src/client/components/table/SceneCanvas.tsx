import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type Ref,
} from "react";
import { Maximize, Minus, Move, Plus, Ruler } from "lucide-react";
import type {
  CharacterRecord,
  Monster,
  PointerMarker,
  Scene,
  SceneDrawing,
  SceneProp,
  ScenePropLayer,
  Token,
  Wall,
  WallKind,
} from "../../../shared/types";
import type { PropPreset } from "../../../shared/props";
import { canEraseDrawing, drawingHitByPoint, DRAWING_POINT_LIMIT } from "../../../shared/drawings";
import { canSeeCreatureStats } from "../../../shared/tokenVisibility";
import { creatureAvatarDataUrl } from "../../../shared/creatureAvatar";
import { measureGridDistance } from "../../../shared/measurement";
import { blockingPropForMove } from "../../../shared/collision";
import { mountBlockReason, tokenAtPoint } from "../../../shared/mounting";
import { findPathAroundProps } from "../../../shared/pathfinding";
import { blockingWallForMove, nearestWall } from "../../../shared/walls";
import { computeVision } from "../../../shared/vision";
import { BUILTIN_MAPS } from "../../../shared/builtinMaps";
import { mapTilesFor, visibleMapTiles, visibleSceneRect } from "../../../shared/mapTiles";
import { lightColorRgba } from "../../../shared/lighting";
import { evaluateCover } from "../../../shared/cover";
import { loadExplored, saveExplored } from "./explored";
import {
  fogBrushCells,
  fogBrushLabel,
  fogRectCells,
  type FogBrushShape,
  type FogMode,
} from "./fogBrush";
import { tokenFootprintCells, tokenVisibleInFog } from "../../../shared/fogVisibility";
import { initialsForName, Tag } from "../ui";
import { HoverCard } from "../HoverCard";
import { DrawingToolbar, type DrawingTool } from "./DrawingToolbar";
import { ScenePointerEdgeHints, ScenePointerLayer, type ScenePointerEntry } from "./ScenePointers";
import { BESTIARY_DRAG_TYPE, type BestiaryDragPayload } from "./bestiaryDrag";
import { CHARACTER_DRAG_TYPE, type CharacterDragPayload } from "./characterDrag";
import { TOKEN_SIZE_MAX, TOKEN_SIZE_MIN, tokenSizeFromPointer } from "./tokenResize";
import {
  templateLabel,
  templateRadiusPx,
  TEMPLATE_COLOR,
  TEMPLATE_LABELS,
  type AoeTemplate,
  type TemplateKind,
} from "../../../shared/templates";

interface DragPath {
  /** Polyline including the token's starting position. */
  points: { x: number; y: number }[];
  feet: number;
  reachedGoal: boolean;
  unreachable: boolean;
}

export interface SceneCanvasHandle {
  locateToken: (token: Pick<Token, "x" | "y">) => void;
}

interface SceneCanvasProps {
  ref?: Ref<SceneCanvasHandle>;
  scene: Scene;
  tokens: Token[];
  characters: CharacterRecord[];
  isGm: boolean;
  userId: string;
  selectedTokenId: string | null;
  selectedTokenIds: string[];
  onSelectToken: (id: string | null, additive?: boolean) => void;
  /** Optional keyboard-only token selection handler (e.g. phone view map). */
  onKeyboardSelectToken?: (id: string) => void;
  onSelectTokens: (ids: string[], additive?: boolean) => void;
  onOpenCharacter?: (id: string) => void;
  /** Right-click on a token: open its action menu at the pointer. */
  onTokenContextMenu?: (tokenId: string, clientX: number, clientY: number) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
  /** GM-only: change a token's square footprint without opening the editor. */
  onResizeToken?: (tokenId: string, size: number) => void;
  /** Set or clear the token's mount. `mountId` is null when dismounting. */
  onMountToken: (riderId: string, mountId: string | null) => void;
  /** Report a drop that cannot be completed, usually stacking two tokens. */
  onBlockedMove?: (message: string) => void;
  onFog: (cells: string[], mode: FogMode) => void;
  fogBrush: FogMode | null;
  fogDrag: boolean;
  brushSize: number;
  brushShape: FogBrushShape;
  measureMode: boolean;
  wallMode: boolean;
  wallKind: WallKind;
  wallHidden: boolean;
  onWalls: (walls: Wall[]) => void;
  previewMode?: boolean;
  propMode: boolean;
  pendingProp: PropPreset | null;
  selectedPropId: string | null;
  onPlaceProp: (x: number, y: number) => void;
  onSelectProp: (propId: string | null) => void;
  onMoveProp: (propId: string, x: number, y: number) => void;
  pointerMode: boolean;
  onPointerMode: (next: boolean) => void;
  pointerColor: string;
  selfPointerLabel: string;
  remotePointers: PointerMarker[];
  onPointer: (x: number, y: number) => void;
  onPointerEnd: () => void;
  onDropMonster?: (monster: Monster, count: number, x: number, y: number) => void;
  onDropCharacter?: (characterId: string, x: number, y: number) => void;
  templateKind: TemplateKind | null;
  templateSize: number;
  templateHidden: boolean;
  onTemplate: (template: AoeTemplate) => void;
  drawingTool: DrawingTool | null;
  drawingColor: string;
  drawingWidth: number;
  onDrawingToolChange: (tool: DrawingTool | null) => void;
  onDrawingColorChange: (color: string) => void;
  onDrawingWidthChange: (width: number) => void;
  onAddDrawing: (points: number[], color: string, width: number) => void;
  onEraseDrawing: (drawingId: string) => void;
  onClearMyDrawings: () => void;
  onClearAllDrawings: () => void;
}

interface Pan {
  x: number;
  y: number;
}

export function SceneCanvas({
  ref,
  scene,
  tokens,
  characters,
  isGm,
  userId,
  selectedTokenId,
  selectedTokenIds,
  onSelectToken,
  onKeyboardSelectToken,
  onSelectTokens,
  onOpenCharacter,
  onTokenContextMenu,
  onMoveToken,
  onResizeToken,
  onMountToken,
  onBlockedMove,
  onFog,
  fogBrush,
  fogDrag,
  brushSize,
  brushShape,
  measureMode,
  wallMode,
  wallKind,
  wallHidden,
  onWalls,
  previewMode = false,
  propMode,
  pendingProp,
  selectedPropId,
  onPlaceProp,
  onSelectProp,
  onMoveProp,
  pointerMode,
  onPointerMode,
  pointerColor,
  selfPointerLabel,
  remotePointers,
  onPointer,
  onPointerEnd,
  onDropMonster,
  onDropCharacter,
  templateKind,
  templateSize,
  templateHidden,
  onTemplate,
  drawingTool,
  drawingColor,
  drawingWidth,
  onDrawingToolChange,
  onDrawingColorChange,
  onDrawingWidthChange,
  onAddDrawing,
  onEraseDrawing,
  onClearMyDrawings,
  onClearAllDrawings,
}: SceneCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const fogCanvasRef = useRef<HTMLCanvasElement>(null);
  const lightCanvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState<Pan>({ x: 40, y: 40 });
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [mapAnnouncement, setMapAnnouncement] = useState("");
  const keyboardHelpId = useId();
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const [dragging, setDragging] = useState<{
    tokenId: string;
    positions: Record<string, { x: number; y: number }>;
    paths: Record<string, DragPath>;
    feet: number;
    squares: number;
  } | null>(null);
  const [tokenResize, setTokenResize] = useState<{
    tokenId: string;
    size: number;
  } | null>(null);
  const tokenResizeRef = useRef<{ tokenId: string; size: number } | null>(null);
  const [panning, setPanning] = useState<{
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const [measuring, setMeasuring] = useState<{
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null>(null);
  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null>(null);
  const [fogPreview, setFogPreview] = useState<Set<string>>(() => new Set(scene.revealed));
  const [fogCursor, setFogCursor] = useState<{ x: number; y: number } | null>(null);
  const [fogRect, setFogRect] = useState<{
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null>(null);
  const [exploredCells, setExploredCells] = useState<Set<string>>(() => new Set());
  const [wallDraft, setWallDraft] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const wallClickStart = useRef<{ x: number; y: number } | null>(null);
  const [propDrag, setPropDrag] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
    startClientX: number;
    startClientY: number;
    x: number;
    y: number;
  } | null>(null);
  const [templateDraft, setTemplateDraft] = useState<{
    x: number;
    y: number;
    direction: number;
  } | null>(null);
  const templateDraftRef = useRef<{ x: number; y: number; direction: number } | null>(null);
  const painting = useRef<{ mode: FogMode; cells: Set<string> } | null>(null);
  const fittedScene = useRef<string | null>(null);
  const dragTarget = useRef<{ tokenId: string; x: number; y: number } | null>(null);
  const drawingPoints = useRef<number[] | null>(null);
  const lastDrawingPoint = useRef<{ x: number; y: number } | null>(null);
  const erasingDrawings = useRef(false);
  const erasedDrawingIds = useRef<Set<string>>(new Set());
  const [drawingPreview, setDrawingPreview] = useState<number[] | null>(null);
  const [localPointer, setLocalPointer] = useState<{ x: number; y: number } | null>(null);
  const localPointerRef = useRef<{ x: number; y: number } | null>(null);
  const pointerHeld = useRef(false);
  const pointerSentAt = useRef(0);
  const pointerKeepAlive = useRef<number | null>(null);
  const onPointerEndRef = useRef(onPointerEnd);
  onPointerEndRef.current = onPointerEnd;

  const clearPointerState = useCallback(() => {
    pointerHeld.current = false;
    localPointerRef.current = null;
    setLocalPointer(null);
    if (pointerKeepAlive.current !== null) {
      window.clearInterval(pointerKeepAlive.current);
      pointerKeepAlive.current = null;
    }
  }, []);

  useEffect(() => {
    if (pointerHeld.current) onPointerEndRef.current();
    clearPointerState();
  }, [pointerMode, scene.id, clearPointerState]);

  useEffect(
    () => () => {
      if (pointerKeepAlive.current !== null) window.clearInterval(pointerKeepAlive.current);
    },
    []
  );

  const cols = Math.max(1, Math.ceil(scene.width / scene.gridSize));
  const rows = Math.max(1, Math.ceil(scene.height / scene.gridSize));
  const drawings = scene.drawings ?? [];
  const hasMineDrawings = drawings.some((drawing) => drawing.ownerId === userId);
  const pointerEntries = useMemo<ScenePointerEntry[]>(() => {
    const entries: ScenePointerEntry[] = remotePointers
      .filter((pointer) => pointer.sceneId === scene.id)
      .map((pointer) => ({
        id: pointer.userId,
        label: pointer.label,
        color: pointer.color,
        x: pointer.x,
        y: pointer.y,
      }));
    if (localPointer) {
      entries.push({
        id: userId,
        label: selfPointerLabel,
        color: pointerColor,
        x: localPointer.x,
        y: localPointer.y,
        local: true,
      });
    }
    return entries;
  }, [remotePointers, scene.id, localPointer, userId, pointerColor, selfPointerLabel]);
  const portraitMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const character of characters)
      map.set(character.id, character.summary?.portraitUrl ?? null);
    return map;
  }, [characters]);
  const characterMap = useMemo(() => {
    const map = new Map<string, CharacterRecord>();
    for (const character of characters) map.set(character.id, character);
    return map;
  }, [characters]);
  const tokenLights = useMemo(
    () =>
      tokens
        .filter((token) => !token.hidden && (token.lightRadius ?? 0) > 0)
        .map((token) => {
          const radius = ((token.lightRadius ?? 0) / 5) * scene.gridSize;
          return {
            x: token.x,
            y: token.y,
            radius,
            dimRadius: radius * 2,
            color: token.lightColor ?? "#ffd27d",
            intensity: 1,
            shadows: true,
          };
        }),
    [tokens, scene.gridSize]
  );
  const mapLights = useMemo(
    () =>
      (scene.lights ?? []).map((light) => ({
        x: light.x,
        y: light.y,
        radius: light.brightRadius,
        dimRadius: light.dimRadius,
        color: light.color,
        intensity: light.intensity,
        shadows: light.shadows,
      })),
    [scene.lights]
  );
  const allLights = useMemo(() => [...tokenLights, ...mapLights], [tokenLights, mapLights]);
  const vision = useMemo(() => {
    if (isGm || !scene.fogEnabled || !scene.losEnabled) return null;
    const perPlayer = scene.visionScope === "per-player" && !previewMode;
    const origins = tokens
      .filter((token) => !token.hidden && (token.visionRadius ?? 60) > 0)
      .filter((token) =>
        perPlayer
          ? token.ownerId === userId
          : Boolean(token.characterId) || token.ownerId === userId
      )
      .map((token) => ({
        x: token.x,
        y: token.y,
        radius: ((token.visionRadius ?? 60) / 5) * scene.gridSize,
        mode: token.visionMode ?? "normal",
      }));
    return computeVision(scene, scene.walls, origins, {
      ambientLight: scene.ambientLight ?? "bright",
      lights: allLights,
    });
  }, [
    isGm,
    previewMode,
    userId,
    scene.fogEnabled,
    scene.losEnabled,
    scene.visionScope,
    scene.ambientLight,
    scene.width,
    scene.height,
    scene.gridSize,
    scene.gridOffsetX,
    scene.gridOffsetY,
    scene.walls,
    tokens,
    allLights,
  ]);

  /**
   * Tokens hidden by fog must not be focusable or hoverable. Manual fog uses
   * the revealed cells; dynamic LOS additionally keeps explored areas (the
   * dim "remembered" map) interactive without letting unrevealed rooms leak.
   */
  const fogHiddenTokenIds = useMemo(() => {
    if (isGm || !scene.fogEnabled) return new Set<string>();
    if (!scene.losEnabled) {
      return new Set(
        tokens
          .filter((token) => token.ownerId !== userId && !tokenVisibleInFog(scene, token))
          .map((token) => token.id)
      );
    }
    const visibleCells = new Set<string>([...(vision?.visible ?? []), ...exploredCells]);
    return new Set(
      tokens
        .filter(
          (token) =>
            token.ownerId !== userId &&
            !tokenFootprintCells(scene, token).some((cell) => visibleCells.has(cell))
        )
        .map((token) => token.id)
    );
  }, [isGm, scene, tokens, vision, exploredCells, userId]);

  useEffect(() => {
    if (!wallMode) {
      setWallDraft(null);
      wallClickStart.current = null;
    }
  }, [wallMode]);

  useEffect(() => {
    drawingPoints.current = null;
    lastDrawingPoint.current = null;
    erasingDrawings.current = false;
    erasedDrawingIds.current.clear();
    setDrawingPreview(null);
  }, [drawingTool, scene.id]);

  useEffect(() => {
    const resize = tokenResizeRef.current;
    if (!resize) return;
    const toolActive =
      previewMode ||
      templateKind ||
      measureMode ||
      propMode ||
      wallMode ||
      fogBrush ||
      fogDrag ||
      pointerMode ||
      drawingTool;
    if (toolActive || selectedTokenId !== resize.tokenId) {
      tokenResizeRef.current = null;
      setTokenResize(null);
    }
  }, [
    scene.id,
    isGm,
    previewMode,
    templateKind,
    measureMode,
    propMode,
    wallMode,
    fogBrush,
    fogDrag,
    pointerMode,
    drawingTool,
    selectedTokenId,
  ]);

  useEffect(() => {
    setExploredCells(loadExplored(scene, userId));
  }, [
    scene.campaignId,
    scene.id,
    scene.width,
    scene.height,
    scene.gridSize,
    scene.gridOffsetX,
    scene.gridOffsetY,
    scene.imageUrl,
    userId,
  ]);

  useEffect(() => {
    if (isGm || !scene.fogEnabled || !scene.losEnabled || !vision?.visible.size) return;
    setExploredCells((current) => {
      let changed = false;
      const next = new Set(current);
      for (const cell of vision.visible) {
        if (!next.has(cell)) {
          next.add(cell);
          changed = true;
        }
      }
      if (!changed) return current;
      saveExplored(scene, userId, next);
      return next;
    });
  }, [vision, isGm, scene, userId]);

  useEffect(() => {
    setFogPreview(new Set(scene.revealed));
  }, [scene.revealed]);

  useEffect(() => {
    if (!fogBrush || !isGm) setFogCursor(null);
  }, [fogBrush, isGm]);

  useEffect(() => {
    if (!fogDrag || !isGm) setFogRect(null);
  }, [fogDrag, isGm]);

  useEffect(() => {
    setMeasuring(null);
  }, [scene.id, measureMode]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const scale = Math.min((rect.width - 40) / scene.width, (rect.height - 40) / scene.height);
    const nextZoom = Math.max(0.08, Math.min(2.5, scale));
    const nextPan = {
      x: (rect.width - scene.width * nextZoom) / 2,
      y: (rect.height - scene.height * nextZoom) / 2,
    };
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  }, [scene.width, scene.height]);

  useImperativeHandle(
    ref,
    () => ({
      locateToken(token) {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const zoom = zoomRef.current;
        const nextPan = {
          x: viewport.clientWidth / 2 - token.x * zoom,
          y: viewport.clientHeight / 2 - token.y * zoom,
        };
        panRef.current = nextPan;
        setPan(nextPan);
      },
    }),
    []
  );

  const applyZoom = useCallback(
    (factor: number, anchorX?: number, anchorY?: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      const currentZoom = zoomRef.current;
      const currentPan = panRef.current;
      const nextZoom = Math.max(0.08, Math.min(4, currentZoom * factor));
      if (nextZoom === currentZoom) return;
      const x = anchorX ?? rect.width / 2;
      const y = anchorY ?? rect.height / 2;
      const sceneX = (x - currentPan.x) / currentZoom;
      const sceneY = (y - currentPan.y) / currentZoom;
      const margin = 48;
      const scaledWidth = scene.width * nextZoom;
      const scaledHeight = scene.height * nextZoom;
      const clampAxis = (value: number, viewportSize: number, contentSize: number) => {
        if (contentSize <= viewportSize - margin * 2) {
          return (viewportSize - contentSize) / 2;
        }
        return Math.max(viewportSize - contentSize - margin, Math.min(margin, value));
      };
      const nextPan = {
        x: clampAxis(x - sceneX * nextZoom, rect.width, scaledWidth),
        y: clampAxis(y - sceneY * nextZoom, rect.height, scaledHeight),
      };
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    },
    [scene.width, scene.height]
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onNativeWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      applyZoom(
        event.deltaY < 0 ? 1.12 : 0.89,
        event.clientX - rect.left,
        event.clientY - rect.top
      );
    };
    viewport.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onNativeWheel);
  }, [applyZoom]);

  useEffect(() => {
    if (fittedScene.current === scene.id) return;
    fittedScene.current = scene.id;
    const timer = window.setTimeout(fit, 30);
    return () => window.clearTimeout(timer);
  }, [scene.id, fit]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      setViewportSize((current) =>
        current.width === width && current.height === height ? current : { width, height }
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = fogCanvasRef.current;
    if (!canvas) return;
    // Render the mask at up to 2048px on the long edge. Using a scene-
    // resolution canvas (rather than one pixel per grid cell) is what lets
    // revealed cells align correctly when the grid has a non-zero offset.
    const fogScale = Math.min(1, 2048 / Math.max(scene.width, scene.height));
    const width = Math.max(1, Math.ceil(scene.width * fogScale));
    const height = Math.max(1, Math.ceil(scene.height * fogScale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (!scene.fogEnabled) return;
    const cellSize = scene.gridSize * fogScale;
    const cellRect = (cell: string) => {
      const [cx, cy] = cell.split(",").map(Number);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
      return {
        x: (scene.gridOffsetX + cx * scene.gridSize) * fogScale,
        y: (scene.gridOffsetY + cy * scene.gridSize) * fogScale,
        size: cellSize,
      };
    };
    if (isGm || !scene.losEnabled) {
      // The GM sees the map dimmed under fog to keep authoring possible.
      // Players must never see unexplored map detail ghosting through.
      context.fillStyle = isGm ? "rgba(5, 7, 11, 0.78)" : "#05070b";
      context.fillRect(0, 0, width, height);
      for (const cell of fogPreview) {
        const rect = cellRect(cell);
        if (rect) context.clearRect(rect.x, rect.y, rect.size, rect.size);
      }
      return;
    }
    context.fillStyle = "#05070b";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "rgba(5, 7, 11, 0.7)";
    for (const cell of exploredCells) {
      const rect = cellRect(cell);
      if (!rect) continue;
      context.clearRect(rect.x, rect.y, rect.size, rect.size);
      context.fillRect(rect.x, rect.y, rect.size, rect.size);
    }
    context.fillStyle = "rgba(5, 7, 11, 0.32)";
    for (const cell of vision?.dim ?? []) {
      const rect = cellRect(cell);
      if (!rect) continue;
      context.clearRect(rect.x, rect.y, rect.size, rect.size);
      context.fillRect(rect.x, rect.y, rect.size, rect.size);
    }
    for (const cell of vision?.bright ?? []) {
      const rect = cellRect(cell);
      if (rect) context.clearRect(rect.x, rect.y, rect.size, rect.size);
    }
  }, [
    fogPreview,
    vision,
    exploredCells,
    isGm,
    scene.width,
    scene.height,
    scene.gridSize,
    scene.gridOffsetX,
    scene.gridOffsetY,
    scene.fogEnabled,
    scene.losEnabled,
  ]);

  useEffect(() => {
    const canvas = lightCanvasRef.current;
    if (!canvas) return;
    const scale = Math.min(1, 2048 / Math.max(scene.width, scene.height));
    const width = Math.max(1, Math.ceil(scene.width * scale));
    const height = Math.max(1, Math.ceil(scene.height * scale));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (!allLights.length) return;
    context.globalCompositeOperation = "lighter";
    for (const light of allLights) {
      const brightRadius = Math.max(0, light.radius) * scale;
      const dimRadius = Math.max(brightRadius, light.dimRadius ?? light.radius * 2) * scale;
      if (dimRadius <= 0) continue;
      const intensity = Math.max(0, Math.min(2, light.intensity ?? 1));
      const brightStop = dimRadius > 0 ? Math.max(0, Math.min(1, brightRadius / dimRadius)) : 0.5;
      const x = light.x * scale;
      const y = light.y * scale;
      const gradient = context.createRadialGradient(x, y, 0, x, y, dimRadius);
      gradient.addColorStop(0, lightColorRgba(light.color, Math.min(0.55, 0.32 * intensity)));
      gradient.addColorStop(
        brightStop,
        lightColorRgba(light.color, Math.min(0.3, 0.14 * intensity))
      );
      gradient.addColorStop(1, lightColorRgba(light.color, 0));
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(x, y, dimRadius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalCompositeOperation = "source-over";
  }, [allLights, scene.width, scene.height]);

  const scenePoint = (clientX: number, clientY: number) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left) / zoom,
      y: (clientY - rect.top) / zoom,
    };
  };

  const updateFogCursor = (clientX: number, clientY: number) => {
    const point = scenePoint(clientX, clientY);
    const cx = Math.floor((point.x - scene.gridOffsetX) / scene.gridSize);
    const cy = Math.floor((point.y - scene.gridOffsetY) / scene.gridSize);
    const x = scene.gridOffsetX + (cx + 0.5) * scene.gridSize;
    const y = scene.gridOffsetY + (cy + 0.5) * scene.gridSize;
    setFogCursor((current) => (current?.x === x && current?.y === y ? current : { x, y }));
  };

  const fogCellAt = (clientX: number, clientY: number) => {
    const point = scenePoint(clientX, clientY);
    return {
      x: Math.max(
        0,
        Math.min(cols - 1, Math.floor((point.x - scene.gridOffsetX) / scene.gridSize))
      ),
      y: Math.max(
        0,
        Math.min(rows - 1, Math.floor((point.y - scene.gridOffsetY) / scene.gridSize))
      ),
    };
  };

  const snap = (value: number, offset: number) => {
    const cell = Math.round((value - offset - scene.gridSize / 2) / scene.gridSize);
    return offset + cell * scene.gridSize + scene.gridSize / 2;
  };

  const snapWall = (x: number, y: number) => {
    const grid = Math.max(1, scene.gridSize);
    return {
      x: Math.max(
        0,
        Math.min(scene.width, scene.gridOffsetX + Math.round((x - scene.gridOffsetX) / grid) * grid)
      ),
      y: Math.max(
        0,
        Math.min(
          scene.height,
          scene.gridOffsetY + Math.round((y - scene.gridOffsetY) / grid) * grid
        )
      ),
    };
  };

  const onViewportDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropMonster && !onDropCharacter) return;
    const types = Array.from(event.dataTransfer.types);
    if (!types.includes(BESTIARY_DRAG_TYPE) && !types.includes(CHARACTER_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const onViewportDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const point = scenePoint(event.clientX, event.clientY);
    const half = scene.gridSize / 2;
    const x = snap(Math.max(half, Math.min(scene.width - half, point.x)), scene.gridOffsetX);
    const y = snap(Math.max(half, Math.min(scene.height - half, point.y)), scene.gridOffsetY);
    const rawCharacter = event.dataTransfer.getData(CHARACTER_DRAG_TYPE);
    if (rawCharacter && onDropCharacter) {
      event.preventDefault();
      try {
        const payload = JSON.parse(rawCharacter) as CharacterDragPayload;
        if (payload?.characterId) onDropCharacter(payload.characterId, x, y);
      } catch {
        // Ignore malformed drag payloads.
      }
      return;
    }
    if (!onDropMonster) return;
    const raw = event.dataTransfer.getData(BESTIARY_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    try {
      const payload = JSON.parse(raw) as BestiaryDragPayload;
      if (!payload?.monster?.id) return;
      const count = Math.max(1, Math.min(20, Math.round(Number(payload.count) || 1)));
      const cells = Math.max(1, Math.round(Number(payload.monster.sizeCells) || 1));
      const monsterHalf = (cells * scene.gridSize) / 2;
      const monsterX = snap(
        Math.max(monsterHalf, Math.min(scene.width - monsterHalf, point.x)),
        scene.gridOffsetX
      );
      const monsterY = snap(
        Math.max(monsterHalf, Math.min(scene.height - monsterHalf, point.y)),
        scene.gridOffsetY
      );
      onDropMonster(payload.monster, count, monsterX, monsterY);
    } catch {
      // Ignore malformed drag payloads.
    }
  };

  const normalizeDrawPoint = (clientX: number, clientY: number) => {
    const point = scenePoint(clientX, clientY);
    return {
      x: Math.max(0, Math.min(scene.width, Math.round(point.x * 10) / 10)),
      y: Math.max(0, Math.min(scene.height, Math.round(point.y * 10) / 10)),
    };
  };

  const eraseDrawingAt = (x: number, y: number) => {
    const tolerance = 10 / Math.max(zoom, 0.35);
    const drawings = scene.drawings ?? [];
    for (let index = drawings.length - 1; index >= 0; index--) {
      const drawing = drawings[index];
      if (!canEraseDrawing(drawing, userId, isGm)) continue;
      if (erasedDrawingIds.current.has(drawing.id)) continue;
      if (!drawingHitByPoint(drawing, x, y, tolerance)) continue;
      erasedDrawingIds.current.add(drawing.id);
      onEraseDrawing(drawing.id);
      return;
    }
  };

  const onDrawingPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawingTool || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const point = normalizeDrawPoint(event.clientX, event.clientY);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (drawingTool === "pen") {
      drawingPoints.current = [point.x, point.y];
      lastDrawingPoint.current = point;
      setDrawingPreview([point.x, point.y]);
      return;
    }
    erasingDrawings.current = true;
    erasedDrawingIds.current.clear();
    eraseDrawingAt(point.x, point.y);
  };

  const onDrawingPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drawingPoints.current) {
      event.preventDefault();
      event.stopPropagation();
      const point = normalizeDrawPoint(event.clientX, event.clientY);
      const last = lastDrawingPoint.current;
      const threshold = 1.5 / Math.max(zoom, 0.25);
      if (last && Math.hypot(point.x - last.x, point.y - last.y) < threshold) return;
      const points = drawingPoints.current;
      if (points.length >= DRAWING_POINT_LIMIT * 2) return;
      points.push(point.x, point.y);
      lastDrawingPoint.current = point;
      setDrawingPreview([...points]);
      return;
    }
    if (erasingDrawings.current) {
      event.preventDefault();
      event.stopPropagation();
      const point = normalizeDrawPoint(event.clientX, event.clientY);
      eraseDrawingAt(point.x, point.y);
    }
  };

  const finishDrawing = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    const points = drawingPoints.current;
    drawingPoints.current = null;
    lastDrawingPoint.current = null;
    setDrawingPreview(null);
    if (commit && points && points.length >= 2) {
      onAddDrawing(points, drawingColor, drawingWidth);
    }
    erasingDrawings.current = false;
    erasedDrawingIds.current.clear();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const touchPoints = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{
    distance: number;
    zoom: number;
    panX: number;
    panY: number;
    centerX: number;
    centerY: number;
  } | null>(null);
  const pinching = useRef(false);

  const onPinchDownCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touchPoints.current.size !== 2) return;
    const points = [...touchPoints.current.values()];
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const distance = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
    pinchStart.current = {
      distance: Math.max(1, distance),
      zoom: zoomRef.current,
      panX: panRef.current.x,
      panY: panRef.current.y,
      centerX: (points[0].x + points[1].x) / 2 - rect.left,
      centerY: (points[0].y + points[1].y) / 2 - rect.top,
    };
    pinching.current = true;
    setPanning(null);
  };

  const onPinchMoveCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch" || !touchPoints.current.has(event.pointerId)) return;
    touchPoints.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const start = pinchStart.current;
    if (!pinching.current || !start || touchPoints.current.size < 2) return;
    event.preventDefault();
    event.stopPropagation();
    const points = [...touchPoints.current.values()];
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
    const nextZoom = Math.max(0.15, Math.min(3, start.zoom * (distance / start.distance)));
    const centerX = (points[0].x + points[1].x) / 2 - rect.left;
    const centerY = (points[0].y + points[1].y) / 2 - rect.top;
    const contentX = (start.centerX - start.panX) / start.zoom;
    const contentY = (start.centerY - start.panY) / start.zoom;
    setZoom(nextZoom);
    setPan({ x: centerX - contentX * nextZoom, y: centerY - contentY * nextZoom });
  };

  const onPinchUpCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    touchPoints.current.delete(event.pointerId);
    if (touchPoints.current.size < 2) {
      pinching.current = false;
      pinchStart.current = null;
    }
  };

  const onViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pinching.current) return;
    if (pointerMode) {
      if (event.button !== 0 && event.button !== 2) return;
      event.preventDefault();
      const point = scenePoint(event.clientX, event.clientY);
      pointerHeld.current = true;
      pointerSentAt.current = performance.now();
      localPointerRef.current = point;
      setLocalPointer(point);
      onPointer(point.x, point.y);
      // Keep the marker alive while the player holds still; the receiver
      // expires stale pointers after a few seconds.
      if (pointerKeepAlive.current !== null) window.clearInterval(pointerKeepAlive.current);
      pointerKeepAlive.current = window.setInterval(() => {
        const held = localPointerRef.current;
        if (held) onPointer(held.x, held.y);
      }, 1000);
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (propMode && isGm) {
      if (pendingProp) {
        const point = scenePoint(event.clientX, event.clientY);
        onPlaceProp(
          Math.max(0, Math.min(scene.width, snap(point.x, scene.gridOffsetX))),
          Math.max(0, Math.min(scene.height, snap(point.y, scene.gridOffsetY)))
        );
        return;
      }
      onSelectProp(null);
    }
    if (wallMode && isGm) {
      const point = scenePoint(event.clientX, event.clientY);
      const snapped = snapWall(point.x, point.y);
      wallClickStart.current = { x: event.clientX, y: event.clientY };
      setWallDraft({
        x1: snapped.x,
        y1: snapped.y,
        x2: snapped.x,
        y2: snapped.y,
      });
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    if (templateKind) {
      const point = scenePoint(event.clientX, event.clientY);
      const draft = {
        x: snap(point.x, scene.gridOffsetX),
        y: snap(point.y, scene.gridOffsetY),
        direction: 0,
      };
      templateDraftRef.current = draft;
      setTemplateDraft(draft);
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    if (fogDrag && isGm) {
      const cell = fogCellAt(event.clientX, event.clientY);
      setFogRect({ startX: cell.x, startY: cell.y, x: cell.x, y: cell.y });
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    if (fogBrush && isGm) {
      const point = scenePoint(event.clientX, event.clientY);
      const cx = Math.floor((point.x - scene.gridOffsetX) / scene.gridSize);
      const cy = Math.floor((point.y - scene.gridOffsetY) / scene.gridSize);
      const cells = new Set(fogBrushCells(cx, cy, brushSize, brushShape, cols, rows));
      updateFogCursor(event.clientX, event.clientY);
      painting.current = { mode: fogBrush, cells };
      setFogPreview((current) => {
        const next = new Set(current);
        for (const cell of cells) {
          if (fogBrush === "reveal") next.add(cell);
          else next.delete(cell);
        }
        return next;
      });
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    if (measureMode) {
      const point = scenePoint(event.clientX, event.clientY);
      setMeasuring({ startX: point.x, startY: point.y, x: point.x, y: point.y });
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    // With no map tool active, a token handles its own selection and drag.
    if (target.closest(".scene-token")) return;
    if (event.shiftKey) {
      const point = scenePoint(event.clientX, event.clientY);
      setMarquee({ startX: point.x, startY: point.y, x: point.x, y: point.y });
      viewportRef.current?.setPointerCapture(event.pointerId);
      return;
    }
    setPanning({
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    });
    viewportRef.current?.setPointerCapture(event.pointerId);
  };

  const onViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (fogRect) {
      const cell = fogCellAt(event.clientX, event.clientY);
      setFogRect((current) =>
        current && (current.x !== cell.x || current.y !== cell.y)
          ? { ...current, x: cell.x, y: cell.y }
          : current
      );
      return;
    }
    if (fogBrush && isGm) updateFogCursor(event.clientX, event.clientY);
    if (pointerMode && pointerHeld.current) {
      const point = scenePoint(event.clientX, event.clientY);
      localPointerRef.current = point;
      setLocalPointer(point);
      const now = performance.now();
      if (now - pointerSentAt.current >= 50) {
        pointerSentAt.current = now;
        onPointer(point.x, point.y);
      }
      return;
    }
    if (wallDraft) {
      const point = scenePoint(event.clientX, event.clientY);
      const snapped = snapWall(point.x, point.y);
      setWallDraft((current) => (current ? { ...current, x2: snapped.x, y2: snapped.y } : current));
      return;
    }
    if (templateDraftRef.current) {
      const point = scenePoint(event.clientX, event.clientY);
      const draft = templateDraftRef.current;
      const next = {
        ...draft,
        direction: Math.atan2(point.y - draft.y, point.x - draft.x),
      };
      templateDraftRef.current = next;
      setTemplateDraft(next);
      return;
    }
    if (painting.current) {
      const point = scenePoint(event.clientX, event.clientY);
      const cx = Math.floor((point.x - scene.gridOffsetX) / scene.gridSize);
      const cy = Math.floor((point.y - scene.gridOffsetY) / scene.gridSize);
      const cells = fogBrushCells(cx, cy, brushSize, brushShape, cols, rows);
      for (const cell of cells) painting.current.cells.add(cell);
      setFogPreview((current) => {
        const next = new Set(current);
        for (const cell of cells) {
          if (painting.current?.mode === "reveal") next.add(cell);
          else next.delete(cell);
        }
        return next;
      });
      return;
    }
    if (panning) {
      setPan({
        x: panning.panX + event.clientX - panning.startX,
        y: panning.panY + event.clientY - panning.startY,
      });
      return;
    }
    if (marquee) {
      const point = scenePoint(event.clientX, event.clientY);
      setMarquee((current) => (current ? { ...current, x: point.x, y: point.y } : current));
      return;
    }
    if (measuring) {
      const point = scenePoint(event.clientX, event.clientY);
      setMeasuring((current) => (current ? { ...current, x: point.x, y: point.y } : current));
    }
  };

  const onViewportPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerMode && pointerHeld.current) {
      clearPointerState();
      onPointerEnd();
      if (viewportRef.current?.hasPointerCapture(event.pointerId)) {
        viewportRef.current.releasePointerCapture(event.pointerId);
      }
      return;
    }
    if (fogRect) {
      const end = fogCellAt(event.clientX, event.clientY);
      const cells = fogRectCells(fogRect.startX, fogRect.startY, end.x, end.y, cols, rows);
      setFogRect(null);
      onFog(cells, "reveal");
      viewportRef.current?.releasePointerCapture(event.pointerId);
      return;
    }
    if (wallDraft) {
      const draft = wallDraft;
      const start = wallClickStart.current;
      wallClickStart.current = null;
      setWallDraft(null);
      viewportRef.current?.releasePointerCapture(event.pointerId);
      const screenDistance = start
        ? Math.hypot(event.clientX - start.x, event.clientY - start.y)
        : 0;
      if (screenDistance < 6) {
        const point = scenePoint(event.clientX, event.clientY);
        const hit = nearestWall(scene.walls, point.x, point.y, 10 / Math.max(zoom, 0.4));
        if (hit) {
          const toggleHidden = hit.kind !== "door" || event.shiftKey;
          onWalls(
            scene.walls.map((wall) =>
              wall.id === hit.id
                ? toggleHidden
                  ? { ...wall, hidden: !wall.hidden }
                  : { ...wall, open: !wall.open }
                : wall
            )
          );
        }
        return;
      }
      const endPoint = scenePoint(event.clientX, event.clientY);
      const end = snapWall(endPoint.x, endPoint.y);
      if (Math.hypot(end.x - draft.x1, end.y - draft.y1) < scene.gridSize / 4) return;
      const wall: Wall = {
        id: `wall_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        x1: draft.x1,
        y1: draft.y1,
        x2: end.x,
        y2: end.y,
        kind: wallKind,
        hidden: wallHidden,
        ...(wallKind === "door" ? { open: false } : {}),
      };
      onWalls([...scene.walls, wall].slice(-500));
      return;
    }
    if (templateDraftRef.current) {
      const draft = templateDraftRef.current;
      templateDraftRef.current = null;
      setTemplateDraft(null);
      if (templateKind) {
        onTemplate({
          kind: templateKind,
          size: templateSize,
          x: draft.x,
          y: draft.y,
          direction: draft.direction,
          hidden: templateHidden,
        });
      }
      viewportRef.current?.releasePointerCapture(event.pointerId);
      return;
    }
    if (painting.current) {
      const painted = painting.current;
      painting.current = null;
      onFog([...painted.cells], painted.mode);
      viewportRef.current?.releasePointerCapture(event.pointerId);
      return;
    }
    if (panning) {
      setPanning(null);
      viewportRef.current?.releasePointerCapture(event.pointerId);
    }
    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.x);
      const maxX = Math.max(marquee.startX, marquee.x);
      const minY = Math.min(marquee.startY, marquee.y);
      const maxY = Math.max(marquee.startY, marquee.y);
      const ids = tokens
        .filter(
          (token) =>
            !fogHiddenTokenIds.has(token.id) &&
            token.x >= minX &&
            token.x <= maxX &&
            token.y >= minY &&
            token.y <= maxY
        )
        .map((token) => token.id);
      onSelectTokens(ids, event.ctrlKey || event.metaKey);
      setMarquee(null);
      viewportRef.current?.releasePointerCapture(event.pointerId);
    }
    if (measuring) {
      setMeasuring(null);
      viewportRef.current?.releasePointerCapture(event.pointerId);
    }
  };

  const onViewportPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A cancelled pointer (browser gesture, lost capture, alt-tab) must not
    // commit the in-progress fog, wall, template, marquee, measurement, or
    // pan gesture.
    if (pointerHeld.current) onPointerEnd();
    clearPointerState();
    setFogCursor(null);
    setFogRect(null);
    setWallDraft(null);
    wallClickStart.current = null;
    templateDraftRef.current = null;
    setTemplateDraft(null);
    if (painting.current) {
      painting.current = null;
      setFogPreview(new Set(scene.revealed));
    }
    if (panning) setPan({ x: panning.panX, y: panning.panY });
    setPanning(null);
    setMarquee(null);
    setMeasuring(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onPropPointerDown = (event: ReactPointerEvent<HTMLDivElement>, prop: SceneProp) => {
    if (!isGm || !propMode) return;
    event.stopPropagation();
    onSelectProp(prop.id);
    if (prop.locked) return;
    const point = scenePoint(event.clientX, event.clientY);
    setPropDrag({
      id: prop.id,
      offsetX: point.x - prop.x,
      offsetY: point.y - prop.y,
      startClientX: event.clientX,
      startClientY: event.clientY,
      x: prop.x,
      y: prop.y,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPropPointerMove = (event: ReactPointerEvent<HTMLDivElement>, prop: SceneProp) => {
    if (!propDrag || propDrag.id !== prop.id) return;
    event.stopPropagation();
    const point = scenePoint(event.clientX, event.clientY);
    setPropDrag((current) =>
      current
        ? {
            ...current,
            x: point.x - current.offsetX,
            y: point.y - current.offsetY,
          }
        : current
    );
  };

  const onPropPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!propDrag) return;
    event.stopPropagation();
    const drag = propDrag;
    setPropDrag(null);
    event.currentTarget.releasePointerCapture(event.pointerId);
    const moved =
      Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) > 4;
    if (!moved) {
      onSelectProp(drag.id);
      return;
    }
    const x = Math.max(0, Math.min(scene.width, snap(drag.x, scene.gridOffsetX)));
    const y = Math.max(0, Math.min(scene.height, snap(drag.y, scene.gridOffsetY)));
    onMoveProp(drag.id, x, y);
  };

  const onPropPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    setPropDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onTokenPointerDown = (event: ReactPointerEvent<HTMLDivElement>, token: Token) => {
    if (pinching.current || previewMode) return;
    // Let the active map tool receive the gesture; otherwise the token's drag
    // handler would swallow the click before the viewport can start an AoE or
    // measurement on top of a creature.
    if (
      templateKind ||
      measureMode ||
      (propMode && isGm) ||
      (wallMode && isGm) ||
      (fogBrush && isGm) ||
      fogDrag
    ) {
      return;
    }
    event.stopPropagation();
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    if (additive) {
      onSelectToken(token.id, true);
      return;
    }
    if (!selectedTokenIds.includes(token.id) || selectedTokenIds.length === 1) {
      onSelectToken(token.id);
    }
    if (event.button !== 0) return;
    if (!isGm && (token.ownerId !== userId || token.locked)) return;
    const movingIds = new Set(selectedTokenIds);
    movingIds.add(token.id);
    if (token.groupId) {
      for (const member of tokens) {
        if (member.groupId === token.groupId) movingIds.add(member.id);
      }
    }
    const positions: Record<string, { x: number; y: number }> = {
      [token.id]: { x: token.x, y: token.y },
    };
    for (const id of movingIds) {
      const member = tokens.find((entry) => entry.id === id);
      if (!member) continue;
      if (!isGm && (member.ownerId !== userId || member.locked)) continue;
      positions[id] = { x: member.x, y: member.y };
    }
    dragTarget.current = null;
    setDragging({ tokenId: token.id, positions, paths: {}, feet: 0, squares: 0 });
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const onTokenPointerMove = (event: ReactPointerEvent<HTMLDivElement>, token: Token) => {
    if (pinching.current) return;
    if (dragging?.tokenId !== token.id) return;
    const point = scenePoint(event.clientX, event.clientY);
    const half = (token.size * scene.gridSize) / 2;
    const nextX = snap(Math.max(half, Math.min(scene.width - half, point.x)), scene.gridOffsetX);
    const nextY = snap(Math.max(half, Math.min(scene.height - half, point.y)), scene.gridOffsetY);
    if (
      dragTarget.current &&
      dragTarget.current.tokenId === token.id &&
      dragTarget.current.x === nextX &&
      dragTarget.current.y === nextY
    ) {
      return;
    }
    dragTarget.current = { tokenId: token.id, x: nextX, y: nextY };
    const dx = nextX - token.x;
    const dy = nextY - token.y;
    const distance = measureGridDistance(dx, dy, scene.gridSize);
    const members = Object.keys(dragging.positions)
      .map((id) => tokens.find((entry) => entry.id === id))
      .filter((entry): entry is Token => Boolean(entry));
    const props = scene.props ?? [];
    const positions: Record<string, { x: number; y: number }> = {};
    const paths: Record<string, DragPath> = {};
    for (const member of members) {
      const memberHalf = (member.size * scene.gridSize) / 2;
      const target = {
        x: Math.max(memberHalf, Math.min(scene.width - memberHalf, member.x + dx)),
        y: Math.max(memberHalf, Math.min(scene.height - memberHalf, member.y + dy)),
      };
      positions[member.id] = target;
      if ((!scene.propCollision || !props.length) && !scene.wallCollision) continue;
      const blockedProp = scene.propCollision
        ? blockingPropForMove(
            props,
            member,
            { x: member.x, y: member.y },
            target,
            scene.gridSize,
            true
          )
        : null;
      const blockedWall = scene.wallCollision
        ? blockingWallForMove(scene.walls, { x: member.x, y: member.y }, target)
        : null;
      if (!blockedProp && !blockedWall) continue;
      const result = findPathAroundProps({
        props,
        propCollision: scene.propCollision,
        walls: scene.walls,
        wallCollision: scene.wallCollision,
        gridSize: scene.gridSize,
        gridOffsetX: scene.gridOffsetX,
        gridOffsetY: scene.gridOffsetY,
        width: scene.width,
        height: scene.height,
        tokenSize: member.size,
        from: { x: member.x, y: member.y },
        to: target,
      });
      if (!result.points.length) {
        positions[member.id] = { x: member.x, y: member.y };
        paths[member.id] = {
          points: [{ x: member.x, y: member.y }],
          feet: 0,
          reachedGoal: false,
          unreachable: result.unreachable,
        };
        continue;
      }
      positions[member.id] = result.points[result.points.length - 1];
      paths[member.id] = {
        points: [{ x: member.x, y: member.y }, ...result.points],
        feet: result.feet,
        reachedGoal: result.reachedGoal,
        unreachable: result.unreachable,
      };
    }
    setDragging({
      tokenId: token.id,
      positions,
      paths,
      feet: distance.feet,
      squares: distance.squares,
    });
  };

  const endTokenDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragTarget.current = null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onTokenResizePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, token: Token) => {
    if (!isGm || !onResizeToken) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.button !== 0) return;
    const resize = { tokenId: token.id, size: token.size };
    tokenResizeRef.current = resize;
    setTokenResize(resize);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onTokenResizePointerMove = (event: ReactPointerEvent<HTMLButtonElement>, token: Token) => {
    const resize = tokenResizeRef.current;
    if (!resize || resize.tokenId !== token.id) return;
    event.preventDefault();
    event.stopPropagation();
    const point = scenePoint(event.clientX, event.clientY);
    const size = tokenSizeFromPointer({
      pointer: point,
      center: { x: token.x, y: token.y },
      gridSize: scene.gridSize,
      min: TOKEN_SIZE_MIN,
      max: TOKEN_SIZE_MAX,
    });
    if (size === resize.size) return;
    const next = { ...resize, size };
    tokenResizeRef.current = next;
    setTokenResize(next);
  };

  const onTokenResizePointerUp = (event: ReactPointerEvent<HTMLButtonElement>, token: Token) => {
    const resize = tokenResizeRef.current;
    if (!resize || resize.tokenId !== token.id) return;
    event.preventDefault();
    event.stopPropagation();
    tokenResizeRef.current = null;
    setTokenResize(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (onResizeToken && resize.size !== token.size) onResizeToken(token.id, resize.size);
  };

  const onTokenResizePointerCancel = (
    event: ReactPointerEvent<HTMLButtonElement>,
    token: Token
  ) => {
    if (tokenResizeRef.current?.tokenId !== token.id) return;
    event.stopPropagation();
    tokenResizeRef.current = null;
    setTokenResize(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onTokenResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, token: Token) => {
    if (!onResizeToken) return;
    let delta = 0;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") delta = 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") delta = -1;
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation();
    const size = Math.max(TOKEN_SIZE_MIN, Math.min(TOKEN_SIZE_MAX, token.size + delta));
    if (size !== token.size) onResizeToken(token.id, size);
  };

  const onTokenPointerUp = (event: ReactPointerEvent<HTMLDivElement>, token: Token) => {
    if (pinching.current) return;
    if (dragging?.tokenId !== token.id) return;
    const position = dragging.positions[token.id] ?? { x: token.x, y: token.y };
    if (Math.hypot(position.x - token.x, position.y - token.y) < 0.5) {
      endTokenDrag(event);
      return;
    }

    const movingIds = new Set(Object.keys(dragging.positions));
    const target = tokenAtPoint(tokens, position.x, position.y, scene.gridSize, movingIds);
    const currentMountId = token.mountedOnId ?? null;

    // The GM may stack tokens on an occupied square (for example, a swarm on
    // top of a hero). Players still need a valid mount to share a square.
    if (target && target.id !== currentMountId && !isGm) {
      const reason = mountBlockReason(token, target, tokens);
      if (reason) {
        onBlockedMove?.(reason);
        endTokenDrag(event);
        return;
      }
      if (!window.confirm(`Mount ${target.name}? ${token.name} will ride on their token.`)) {
        endTokenDrag(event);
        return;
      }
      onMountToken(token.id, target.id);
      // Group members still move with the primary token, but only the dragged
      // token itself becomes the rider.
      for (const [tokenId, memberPosition] of Object.entries(dragging.positions)) {
        if (tokenId === token.id) continue;
        const member = tokens.find((entry) => entry.id === tokenId);
        if (!member || Math.hypot(memberPosition.x - member.x, memberPosition.y - member.y) < 0.5)
          continue;
        onMoveToken(tokenId, memberPosition.x, memberPosition.y);
      }
      endTokenDrag(event);
      return;
    }

    if (target && target.id === currentMountId) {
      // Dropping a rider back onto its mount keeps the pair together.
      endTokenDrag(event);
      return;
    }

    if (currentMountId) onMountToken(token.id, null);
    for (const [tokenId, memberPosition] of Object.entries(dragging.positions)) {
      const member = tokens.find((entry) => entry.id === tokenId);
      if (!member || Math.hypot(memberPosition.x - member.x, memberPosition.y - member.y) < 0.5)
        continue;
      onMoveToken(tokenId, memberPosition.x, memberPosition.y);
    }
    endTokenDrag(event);
  };

  const onTokenPointerCancel = (event: ReactPointerEvent<HTMLDivElement>, token: Token) => {
    if (dragging?.tokenId !== token.id) return;
    // Discard the previewed drag; do not emit token:move.
    endTokenDrag(event);
  };

  const dragPosition = (token: Token) =>
    dragging?.positions[token.id] ?? { x: token.x, y: token.y };

  const drawingPointString = (points: number[]) => {
    const pairs: string[] = [];
    for (let index = 0; index + 1 < points.length; index += 2) {
      pairs.push(`${points[index]},${points[index + 1]}`);
    }
    return pairs.join(" ");
  };

  const renderPropLayer = (layer: ScenePropLayer) => {
    const props = (scene.props ?? [])
      .filter((prop) => prop.layer === layer && (isGm || prop.visible))
      .sort((a, b) => a.z - b.z);
    if (!props.length) return null;
    return (
      <div className={`scene-prop-layer ${layer}`}>
        {props.map((prop) => {
          const position = propDrag?.id === prop.id ? propDrag : prop;
          const selected = prop.id === selectedPropId;
          return (
            <div
              key={prop.id}
              className={`scene-prop ${selected ? "is-selected" : ""} ${prop.visible ? "" : "is-hidden"} ${prop.locked ? "is-locked" : ""}`}
              style={{
                left: position.x,
                top: position.y,
                width: prop.width,
                height: prop.height,
                transform: `translate(-50%, -50%) rotate(${prop.rotation}deg)`,
                zIndex: prop.z,
              }}
              onPointerDown={(event) => onPropPointerDown(event, prop)}
              onPointerMove={(event) => onPropPointerMove(event, prop)}
              onPointerUp={onPropPointerUp}
              onPointerCancel={onPropPointerCancel}
            >
              <img src={prop.imageUrl} alt="" draggable={false} />
            </div>
          );
        })}
      </div>
    );
  };

  const measurement = measuring
    ? measureGridDistance(
        measuring.x - measuring.startX,
        measuring.y - measuring.startY,
        scene.gridSize
      )
    : null;
  const measureSquares = measurement ? Math.max(1, measurement.squares) : 0;
  const measureFeet = measurement ? Math.max(5, measurement.feet) : 0;
  const templateStroke = 2 / Math.max(zoom, 0.4);
  const renderTemplate = (value: AoeTemplate, draft = false): ReactElement => {
    const radius = templateRadiusPx(value.size, scene.gridSize);
    const color = value.color ?? TEMPLATE_COLOR;
    const fill = lightColorRgba(color, draft ? 0.2 : 0.14);
    const hiddenDash = value.hidden
      ? `${6 / Math.max(zoom, 0.4)} ${4 / Math.max(zoom, 0.4)}`
      : undefined;
    if (value.kind === "burst" || value.kind === "emanation") {
      return (
        <circle
          cx={value.x}
          cy={value.y}
          r={radius}
          fill={fill}
          stroke={color}
          strokeWidth={templateStroke}
          strokeDasharray={hiddenDash}
          opacity={value.hidden ? 0.55 : 1}
        />
      );
    }
    if (value.kind === "square") {
      const half = radius / 2;
      return (
        <rect
          x={value.x - half}
          y={value.y - half}
          width={radius}
          height={radius}
          rx={4 / Math.max(zoom, 0.4)}
          fill={fill}
          stroke={color}
          strokeWidth={templateStroke}
          strokeDasharray={hiddenDash}
          opacity={value.hidden ? 0.55 : 1}
        />
      );
    }
    if (value.kind === "cone") {
      const spread = Math.PI / 2;
      const a1 = value.direction - spread / 2;
      const a2 = value.direction + spread / 2;
      const p1x = value.x + Math.cos(a1) * radius;
      const p1y = value.y + Math.sin(a1) * radius;
      const p2x = value.x + Math.cos(a2) * radius;
      const p2y = value.y + Math.sin(a2) * radius;
      return (
        <path
          d={`M ${value.x} ${value.y} L ${p1x} ${p1y} A ${radius} ${radius} 0 0 1 ${p2x} ${p2y} Z`}
          fill={fill}
          stroke={color}
          strokeWidth={templateStroke}
          strokeDasharray={hiddenDash}
          opacity={value.hidden ? 0.55 : 1}
        />
      );
    }
    const half = scene.gridSize / 2;
    const px = Math.cos(value.direction + Math.PI / 2) * half;
    const py = Math.sin(value.direction + Math.PI / 2) * half;
    const ex = value.x + Math.cos(value.direction) * radius;
    const ey = value.y + Math.sin(value.direction) * radius;
    return (
      <polygon
        points={`${value.x + px},${value.y + py} ${ex + px},${ey + py} ${ex - px},${ey - py} ${value.x - px},${value.y - py}`}
        fill={fill}
        stroke={color}
        strokeWidth={templateStroke}
        strokeDasharray={hiddenDash}
        opacity={value.hidden ? 0.55 : 1}
      />
    );
  };
  const draftTemplate: AoeTemplate | null =
    templateDraft && templateKind
      ? { kind: templateKind, size: templateSize, hidden: templateHidden, ...templateDraft }
      : null;
  const visibleTemplates = isGm
    ? scene.templates
    : scene.templates.filter((entry) => !entry.hidden);
  const coverObserver = selectedTokenId
    ? (tokens.find((token) => token.id === selectedTokenId) ?? null)
    : null;
  const activePath = dragging ? (dragging.paths[dragging.tokenId] ?? null) : null;
  const activePathEnd = activePath?.points[activePath.points.length - 1] ?? null;
  const activePathLabel = activePath
    ? `${activePath.feet} ft${activePath.reachedGoal ? "" : activePath.unreachable ? " · no path" : " · speed limit"}`
    : null;
  const draggedToken = dragging
    ? (tokens.find((token) => token.id === dragging.tokenId) ?? null)
    : null;
  const dragEnd = dragging && draggedToken ? dragging.positions[dragging.tokenId] : null;
  const dragTargetToken =
    dragging && draggedToken && dragEnd
      ? tokenAtPoint(
          tokens,
          dragEnd.x,
          dragEnd.y,
          scene.gridSize,
          new Set(Object.keys(dragging.positions))
        )
      : null;
  const dragTargetReason =
    !isGm && draggedToken && dragTargetToken
      ? mountBlockReason(draggedToken, dragTargetToken, tokens)
      : null;
  const builtinMapColor = BUILTIN_MAPS.some((map) => map.imageUrl === scene.imageUrl && map.color);
  const mapTiles = useMemo(
    () => (scene.imageUrl ? mapTilesFor(scene.width, scene.height) : []),
    [scene.imageUrl, scene.width, scene.height]
  );
  const visibleTiles = useMemo(() => {
    if (!mapTiles.length) return [];
    if (!viewportSize.width || !viewportSize.height) return mapTiles;
    const view = visibleSceneRect(pan.x, pan.y, zoom, viewportSize.width, viewportSize.height);
    return visibleMapTiles(mapTiles, view);
  }, [mapTiles, pan.x, pan.y, zoom, viewportSize.width, viewportSize.height]);
  const mapImageBackground = scene.imageUrl ? `url(${JSON.stringify(scene.imageUrl)})` : "none";
  const fogRectPreview = fogRect
    ? {
        left: scene.gridOffsetX + Math.min(fogRect.startX, fogRect.x) * scene.gridSize,
        top: scene.gridOffsetY + Math.min(fogRect.startY, fogRect.y) * scene.gridSize,
        width: (Math.abs(fogRect.x - fogRect.startX) + 1) * scene.gridSize,
        height: (Math.abs(fogRect.y - fogRect.startY) + 1) * scene.gridSize,
      }
    : null;

  const canKeyboardMoveToken = (token: Token) =>
    !previewMode &&
    !fogHiddenTokenIds.has(token.id) &&
    (isGm || (token.ownerId === userId && !token.locked));

  const onViewportKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      target !== event.currentTarget &&
      target.closest(
        "input, textarea, select, [contenteditable='true'], a, button:not(.scene-token)"
      )
    ) {
      return;
    }
    const key = event.key;
    if (key === "+" || key === "=" || key === "-" || key === "_" || key === "0") {
      event.preventDefault();
      event.stopPropagation();
      if (key === "0") {
        fit();
        setMapAnnouncement("Map fitted to the viewport.");
      } else {
        const zoomIn = key === "+" || key === "=";
        applyZoom(zoomIn ? 1.12 : 0.89);
        setMapAnnouncement(zoomIn ? "Zoomed in." : "Zoomed out.");
      }
      return;
    }
    const dx = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
    const dy = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();

    const selected = selectedTokenId
      ? (tokens.find((token) => token.id === selectedTokenId) ?? null)
      : null;
    const panStep = 72;
    if (event.shiftKey || !selected || !canKeyboardMoveToken(selected)) {
      const nextPan = {
        x: panRef.current.x + dx * panStep,
        y: panRef.current.y + dy * panStep,
      };
      panRef.current = nextPan;
      setPan(nextPan);
      setMapAnnouncement("Map panned.");
      return;
    }

    const movingIds = new Set<string>([selected.id]);
    for (const token of tokens) {
      if (token.groupId && token.groupId === selected.groupId) movingIds.add(token.id);
      if (token.mountedOnId === selected.id) movingIds.add(token.id);
    }
    const movable = tokens.filter(
      (token) =>
        movingIds.has(token.id) && (token.id === selected.id || canKeyboardMoveToken(token))
    );
    const movingSet = new Set(movable.map((token) => token.id));
    const updates: { id: string; x: number; y: number }[] = [];
    for (const token of movable) {
      const half = (token.size * scene.gridSize) / 2;
      const nextX = Math.max(half, Math.min(scene.width - half, token.x + dx * scene.gridSize));
      const nextY = Math.max(half, Math.min(scene.height - half, token.y + dy * scene.gridSize));
      if (nextX === token.x && nextY === token.y) {
        setMapAnnouncement("The map edge blocks that move.");
        return;
      }
      const from = { x: token.x, y: token.y };
      const to = { x: nextX, y: nextY };
      if (
        scene.propCollision &&
        blockingPropForMove(scene.props ?? [], token, from, to, scene.gridSize, true)
      ) {
        const message = "A prop blocks that move.";
        setMapAnnouncement(message);
        onBlockedMove?.(message);
        return;
      }
      if (scene.wallCollision && blockingWallForMove(scene.walls, from, to)) {
        const message = "A wall or closed door blocks that move.";
        setMapAnnouncement(message);
        onBlockedMove?.(message);
        return;
      }
      if (!isGm) {
        const occupied = tokenAtPoint(tokens, nextX, nextY, scene.gridSize, movingSet);
        if (occupied) {
          const message =
            mountBlockReason(token, occupied, tokens) ??
            "That square is occupied. Drag onto a token to mount it.";
          setMapAnnouncement(message);
          onBlockedMove?.(message);
          return;
        }
      }
      updates.push({ id: token.id, x: nextX, y: nextY });
    }
    if (!updates.length) return;
    if (selected.mountedOnId) onMountToken(selected.id, null);
    for (const update of updates) onMoveToken(update.id, update.x, update.y);
    const primary = updates.find((update) => update.id === selected.id);
    if (primary) {
      const column = Math.floor((primary.x - scene.gridOffsetX) / scene.gridSize) + 1;
      const row = Math.floor((primary.y - scene.gridOffsetY) / scene.gridSize) + 1;
      setMapAnnouncement(`${selected.name} moved to column ${column}, row ${row}.`);
    }
  };

  return (
    <div
      ref={viewportRef}
      role="region"
      aria-label={`${scene.name || "Scene"} interactive map`}
      aria-describedby={keyboardHelpId}
      tabIndex={0}
      onKeyDown={onViewportKeyDown}
      className={`scene-viewport ${fogBrush || fogDrag ? "is-fogging" : ""} ${measureMode ? "is-measuring" : ""} ${wallMode ? "is-walling" : ""} ${propMode ? "is-propping" : ""} ${pendingProp ? "is-placing-prop" : ""} ${templateKind ? "is-templating" : ""} ${drawingTool ? "is-drawing" : ""} ${drawingTool === "eraser" ? "is-erasing" : ""} ${pointerMode ? "is-pointing" : ""}`}
      onPointerDown={onViewportPointerDown}
      onPointerMove={onViewportPointerMove}
      onPointerUp={onViewportPointerUp}
      onPointerCancel={onViewportPointerCancel}
      onPointerDownCapture={onPinchDownCapture}
      onPointerMoveCapture={onPinchMoveCapture}
      onPointerUpCapture={onPinchUpCapture}
      onPointerCancelCapture={onPinchUpCapture}
      onPointerLeave={() => setFogCursor(null)}
      onDragOver={onViewportDragOver}
      onDrop={onViewportDrop}
      onContextMenu={(event) => {
        event.preventDefault();
        if (pointerMode) return;
        const point = scenePoint(event.clientX, event.clientY);
        if (wallMode && isGm) {
          const hit = nearestWall(scene.walls, point.x, point.y, 10 / Math.max(zoom, 0.4));
          if (hit) {
            onWalls(scene.walls.filter((wall) => wall.id !== hit.id));
            return;
          }
        }
        onPointer(point.x, point.y);
      }}
    >
      <p id={keyboardHelpId} className="sr-only">
        Use Tab to move between map tokens. Press Enter or Space to select a token. Arrow keys move
        the selected token one grid square when you can move it, otherwise they pan the map. Shift
        plus an arrow key always pans. Occupied squares block players unless they mount; the GM may
        stack tokens on them. Plus and minus zoom, and zero fits the map. Escape clears the
        selection and active map tools.
      </p>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {mapAnnouncement}
      </div>
      <div
        ref={surfaceRef}
        className="scene-surface"
        style={
          {
            width: scene.width,
            height: scene.height,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            "--scene-zoom": zoom,
          } as CSSProperties
        }
      >
        {scene.imageUrl ? (
          <div
            className={`scene-map-tiles ${scene.imageUrl.startsWith("/maps/") ? "is-builtin-map" : ""} ${builtinMapColor ? "is-color-map" : ""}`}
            data-testid="scene-map-tiles"
            data-total-tiles={mapTiles.length}
            data-visible-tiles={visibleTiles.length}
            aria-hidden="true"
          >
            {visibleTiles.map((tile) => (
              <div
                key={tile.id}
                className="scene-map-tile"
                data-tile={`${tile.column}:${tile.row}`}
                style={{
                  left: tile.x,
                  top: tile.y,
                  width: tile.width,
                  height: tile.height,
                  backgroundImage: mapImageBackground,
                  backgroundSize: `${scene.width}px ${scene.height}px`,
                  backgroundPosition: `${-tile.x}px ${-tile.y}px`,
                }}
              />
            ))}
          </div>
        ) : (
          <div className="scene-blank" />
        )}
        {renderPropLayer("ground")}
        <div
          className="scene-grid"
          style={{
            backgroundSize: `${scene.gridSize}px ${scene.gridSize}px`,
            backgroundPosition: `${scene.gridOffsetX}px ${scene.gridOffsetY}px`,
          }}
        />
        <canvas
          ref={lightCanvasRef}
          className="light-canvas"
          aria-hidden="true"
          style={{ width: scene.width, height: scene.height }}
        />
        {dragging && Object.keys(dragging.paths).length ? (
          <svg className="path-layer" width={scene.width} height={scene.height} aria-hidden="true">
            {Object.entries(dragging.paths).map(([tokenId, path]) => {
              const end = path.points[path.points.length - 1];
              return (
                <g key={tokenId}>
                  <polyline
                    points={path.points.map((entry) => `${entry.x},${entry.y}`).join(" ")}
                    fill="none"
                    stroke="#e5ca91"
                    strokeWidth={2 / Math.max(zoom, 0.4)}
                    strokeDasharray={`${8 / Math.max(zoom, 0.4)} ${5 / Math.max(zoom, 0.4)}`}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx={end.x} cy={end.y} r={4 / Math.max(zoom, 0.4)} fill="#e5ca91" />
                </g>
              );
            })}
          </svg>
        ) : null}
        {tokens.map((token) => {
          const resizingSize = tokenResize?.tokenId === token.id ? tokenResize.size : null;
          const size = (resizingSize ?? token.size) * scene.gridSize;
          const position = dragPosition(token);
          const fogHidden = fogHiddenTokenIds.has(token.id);
          // Never render a fog-hidden token to a player. The previous CSS only
          // disabled pointer events, which still leaked the token art through fog.
          if (fogHidden) return null;
          const defaultArt =
            !token.imageUrl && !token.characterId ? (token.defaultImageUrl ?? null) : null;
          const portrait =
            token.imageUrl ||
            (token.characterId
              ? portraitMap.get(token.characterId)
              : (defaultArt ?? creatureAvatarDataUrl(token.name, token.monsterId ?? token.name)));
          const canDrag =
            !fogHidden && !previewMode && (isGm || (token.ownerId === userId && !token.locked));
          const isSelected = selectedTokenIds.includes(token.id) || selectedTokenId === token.id;
          const canResize =
            Boolean(onResizeToken) &&
            isGm &&
            selectedTokenId === token.id &&
            !fogHidden &&
            !previewMode &&
            !dragging &&
            !templateKind &&
            !measureMode &&
            !propMode &&
            !wallMode &&
            !fogBrush &&
            !fogDrag &&
            !pointerMode &&
            !drawingTool;
          const resizeHandleSize = 14 / Math.max(zoom, 0.4);
          const mountedOn = token.mountedOnId
            ? (tokens.find((entry) => entry.id === token.mountedOnId) ?? null)
            : null;
          const dropClass =
            dragTargetToken?.id === token.id
              ? isGm
                ? " is-stack-target"
                : dragTargetReason
                  ? " is-stack-blocked"
                  : " is-mount-target"
              : "";
          const showCreatureStats = canSeeCreatureStats(token, isGm);
          const character = token.characterId ? characterMap.get(token.characterId) : null;
          const summary = character?.summary;
          const conditions = token.conditions
            .map((condition) =>
              [
                condition.name,
                condition.value ? ` ${condition.value}` : "",
                condition.duration ? ` (${condition.duration}r)` : "",
              ].join("")
            )
            .join(", ");
          const cover =
            coverObserver && coverObserver.id !== token.id
              ? evaluateCover({
                  attacker: coverObserver,
                  target: token,
                  walls: scene.walls,
                  props: (scene.props ?? []).filter((prop) => isGm || prop.visible),
                  ambientLight: scene.ambientLight ?? "bright",
                  lights: allLights,
                })
              : null;
          const coverSummary =
            cover && (cover.cover !== "none" || cover.concealment !== "none")
              ? `${cover.summary} vs. ${coverObserver?.name ?? "observer"}`
              : null;
          const tokenMeta = [
            showCreatureStats && token.hpMax !== null && token.hpCurrent !== null
              ? `HP ${token.hpCurrent}/${token.hpMax}`
              : "",
            showCreatureStats && token.ac !== null ? `AC ${token.ac}` : "",
            conditions ? `Conditions: ${conditions}` : "",
            coverSummary ?? "",
          ].filter(Boolean);
          return (
            <HoverCard
              key={token.id}
              title={token.name}
              subtitle={
                summary
                  ? `Level ${summary.level} ${summary.className || "adventurer"}${token.groupName ? ` · ${token.groupName}` : ""}`
                  : (token.groupName ?? (token.hidden && isGm ? "Hidden token" : "Token"))
              }
              meta={tokenMeta.length ? <span>{tokenMeta.join(" · ")}</span> : undefined}
              body={
                summary ? (
                  <span>
                    {[summary.ancestry, summary.heritage].filter(Boolean).join(" · ") ||
                      "Party member"}
                  </span>
                ) : undefined
              }
              footer={
                isGm
                  ? "Right-click for token actions"
                  : character
                    ? "Double-click for the character sheet · right-click for actions"
                    : "Right-click for actions"
              }
              disabled={Boolean(dragging) || Boolean(tokenResize) || fogHidden}
            >
              <div
                className={`scene-token ${isSelected ? "is-selected" : ""} ${canDrag ? "can-drag" : ""} ${token.hidden && isGm ? "is-hidden" : ""} ${token.ownerId === userId && !isGm ? "is-own" : ""} ${fogHidden ? "is-fog-hidden" : ""} ${mountedOn && dragging?.tokenId !== token.id ? "is-mounted-rider" : ""}${dropClass}`}
                style={{
                  width: size,
                  height: size,
                  left: position.x - size / 2,
                  top: position.y - size / 2,
                  borderColor: token.color,
                  ...(defaultArt
                    ? {
                        background: `radial-gradient(circle at 50% 32%, ${token.color}99, #0d121a 72%)`,
                      }
                    : {}),
                }}
                onPointerDown={fogHidden ? undefined : (event) => onTokenPointerDown(event, token)}
                onPointerMove={fogHidden ? undefined : (event) => onTokenPointerMove(event, token)}
                onPointerUp={fogHidden ? undefined : (event) => onTokenPointerUp(event, token)}
                onPointerCancel={
                  fogHidden ? undefined : (event) => onTokenPointerCancel(event, token)
                }
                onContextMenu={
                  fogHidden || !onTokenContextMenu || pointerMode || drawingTool
                    ? undefined
                    : (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onTokenContextMenu(token.id, event.clientX, event.clientY);
                      }
                }
                onDoubleClick={
                  fogHidden || !token.characterId
                    ? undefined
                    : () => onOpenCharacter?.(token.characterId!)
                }
                onKeyDown={
                  fogHidden
                    ? undefined
                    : (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          (onKeyboardSelectToken ?? onSelectToken)(token.id);
                        }
                      }
                }
                tabIndex={fogHidden ? -1 : 0}
                role={fogHidden ? undefined : "button"}
                aria-hidden={fogHidden || undefined}
                aria-label={
                  fogHidden
                    ? undefined
                    : `${token.name}${token.characterId ? ", character token" : ""}${
                        mountedOn ? `, riding ${mountedOn.name}` : ""
                      }${
                        showCreatureStats && token.hpMax !== null && token.hpCurrent !== null
                          ? `, ${token.hpCurrent} of ${token.hpMax} hit points`
                          : ""
                      }`
                }
              >
                {portrait ? (
                  <img
                    src={portrait}
                    alt=""
                    draggable={false}
                    className={defaultArt ? "is-default-token-art" : undefined}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    style={{ background: `linear-gradient(145deg, ${token.color}55, #11161f)` }}
                  >
                    {initialsForName(token.name)}
                  </span>
                )}
                {showCreatureStats && token.hpMax !== null && token.hpCurrent !== null ? (
                  <span className="token-hp">
                    <span
                      style={{
                        width: `${Math.max(0, Math.min(100, (token.hpCurrent / Math.max(1, token.hpMax)) * 100))}%`,
                      }}
                    />
                  </span>
                ) : null}
                {token.locked ? <span className="token-lock" title="Locked"></span> : null}
                {resizingSize ? (
                  <span className="scene-token-resize-label">
                    {resizingSize}×{resizingSize}
                  </span>
                ) : null}
                {canResize ? (
                  <button
                    type="button"
                    className="scene-token-resize"
                    aria-label={`Resize ${token.name} token`}
                    title={`Resize token (${token.size}×${token.size})`}
                    style={{
                      width: resizeHandleSize,
                      height: resizeHandleSize,
                      right: -resizeHandleSize / 2,
                      bottom: -resizeHandleSize / 2,
                    }}
                    onPointerDown={(event) => onTokenResizePointerDown(event, token)}
                    onPointerMove={(event) => onTokenResizePointerMove(event, token)}
                    onPointerUp={(event) => onTokenResizePointerUp(event, token)}
                    onPointerCancel={(event) => onTokenResizePointerCancel(event, token)}
                    onKeyDown={(event) => onTokenResizeKeyDown(event, token)}
                  />
                ) : null}
              </div>
            </HoverCard>
          );
        })}
        {measuring ? (
          <svg className="measure-layer" width={scene.width} height={scene.height}>
            <line
              x1={measuring.startX}
              y1={measuring.startY}
              x2={measuring.x}
              y2={measuring.y}
              stroke="#e5ca91"
              strokeWidth={2 / Math.max(zoom, 0.4)}
              strokeDasharray={`${8 / Math.max(zoom, 0.4)} ${5 / Math.max(zoom, 0.4)}`}
            />
            <circle
              cx={measuring.startX}
              cy={measuring.startY}
              r={4 / Math.max(zoom, 0.4)}
              fill="#e5ca91"
            />
            <circle cx={measuring.x} cy={measuring.y} r={4 / Math.max(zoom, 0.4)} fill="#e5ca91" />
          </svg>
        ) : null}
        {renderPropLayer("overhead")}
        {scene.fogEnabled ? (
          <canvas
            ref={fogCanvasRef}
            className={`fog-canvas ${fogBrush && isGm ? "is-brush" : ""}`}
            style={{ width: scene.width, height: scene.height }}
          />
        ) : null}
        {fogBrush && isGm && fogCursor ? (
          <div
            className={`fog-brush-preview is-${brushShape} is-${fogBrush}`}
            data-testid="fog-brush-preview"
            aria-hidden="true"
            style={{
              left: fogCursor.x,
              top: fogCursor.y,
              width: brushSize * scene.gridSize,
              height: brushSize * scene.gridSize,
            }}
          />
        ) : null}
        {fogDrag && isGm && fogRectPreview ? (
          <div
            className="fog-drag-preview"
            data-testid="fog-drag-preview"
            aria-hidden="true"
            style={fogRectPreview}
          />
        ) : null}
        {isGm && (scene.walls.length || wallDraft) ? (
          <svg className="wall-layer" width={scene.width} height={scene.height} aria-hidden="true">
            {scene.walls.map((wall) => {
              const open = wall.kind === "door" && wall.open;
              return (
                <line
                  key={wall.id}
                  x1={wall.x1}
                  y1={wall.y1}
                  x2={wall.x2}
                  y2={wall.y2}
                  className={`wall-line ${wall.kind} ${open ? "is-open" : ""} ${wall.hidden ? "is-hidden" : ""}`}
                  stroke={
                    wall.hidden
                      ? "#b58ad6"
                      : open
                        ? "#7fbe95"
                        : wall.kind === "door"
                          ? "#d08a5a"
                          : "#e5ca91"
                  }
                  strokeWidth={3 / Math.max(zoom, 0.4)}
                  strokeDasharray={
                    wall.hidden
                      ? `${5 / Math.max(zoom, 0.4)} ${4 / Math.max(zoom, 0.4)}`
                      : wall.kind === "door"
                        ? `${8 / Math.max(zoom, 0.4)} ${5 / Math.max(zoom, 0.4)}`
                        : undefined
                  }
                  opacity={wall.hidden ? 0.65 : 1}
                  strokeLinecap="round"
                />
              );
            })}
            {wallDraft ? (
              <line
                x1={wallDraft.x1}
                y1={wallDraft.y1}
                x2={wallDraft.x2}
                y2={wallDraft.y2}
                className={`wall-line is-draft ${wallHidden ? "is-hidden" : ""}`}
                stroke={wallHidden ? "#b58ad6" : "#f0d9a8"}
                strokeWidth={2.5 / Math.max(zoom, 0.4)}
                strokeDasharray={`${7 / Math.max(zoom, 0.4)} ${5 / Math.max(zoom, 0.4)}`}
                opacity={wallHidden ? 0.7 : 1}
                strokeLinecap="round"
              />
            ) : null}
          </svg>
        ) : null}
        {visibleTemplates.length || draftTemplate ? (
          <svg className="template-layer" width={scene.width} height={scene.height}>
            {visibleTemplates.map((entry, index) => (
              <g key={entry.id ?? `${entry.kind}-${index}`}>
                {renderTemplate(entry)}
                <text
                  x={entry.x + 8}
                  y={entry.y - 8}
                  fill={entry.color ?? TEMPLATE_COLOR}
                  stroke="#05070b"
                  strokeWidth={3 / Math.max(zoom, 0.4)}
                  paintOrder="stroke"
                  fontSize={12 / Math.max(zoom, 0.4)}
                  fontWeight={600}
                  opacity={entry.hidden ? 0.75 : 1}
                >
                  {templateLabel(entry)}
                </text>
              </g>
            ))}
            {draftTemplate ? (
              <g>
                {renderTemplate(draftTemplate, true)}
                <text
                  x={draftTemplate.x + 8}
                  y={draftTemplate.y - 8}
                  fill="#f0d9a8"
                  fontSize={14 / Math.max(zoom, 0.4)}
                  fontWeight={600}
                >
                  {templateLabel(draftTemplate)}
                </text>
              </g>
            ) : null}
          </svg>
        ) : null}
        {marquee ? (
          <svg className="marquee-layer" width={scene.width} height={scene.height}>
            <rect
              x={Math.min(marquee.startX, marquee.x)}
              y={Math.min(marquee.startY, marquee.y)}
              width={Math.abs(marquee.x - marquee.startX)}
              height={Math.abs(marquee.y - marquee.startY)}
              fill="rgba(200,169,107,0.12)"
              stroke="#e5ca91"
              strokeWidth={2 / Math.max(zoom, 0.4)}
              strokeDasharray={`${6 / Math.max(zoom, 0.4)} ${4 / Math.max(zoom, 0.4)}`}
            />
          </svg>
        ) : null}
        {measuring ? (
          <div
            className="measure-label"
            title={
              measurement?.usesDiagonals
                ? "PF2e diagonals cost 5 ft, then 10 ft, alternating. The count restarts for each ruler measurement."
                : undefined
            }
            style={{
              left: (measuring.startX + measuring.x) / 2,
              top: (measuring.startY + measuring.y) / 2 - 8,
            }}
          >
            {measureSquares} sq · {measureFeet} ft.
          </div>
        ) : null}
        {activePath && activePathEnd ? (
          <div
            className={`measure-label path-label ${activePath.reachedGoal ? "" : "is-short"}`}
            title={
              activePath.reachedGoal
                ? "Shortest path around blocking props and walls."
                : "The destination cannot be reached around the blocking props and walls."
            }
            style={{ left: activePathEnd.x, top: activePathEnd.y - 8 }}
          >
            {activePathLabel}
          </div>
        ) : null}
        {dragging && draggedToken && dragEnd && dragging.feet > 0 ? (
          <div
            className="measure-label drag-label"
            title="Distance moved since you started this drag. PF2e diagonals alternate 5 ft and 10 ft."
            style={{
              left: dragEnd.x,
              top: dragEnd.y - (draggedToken.size * scene.gridSize) / 2 - 4,
            }}
          >
            Moved {dragging.feet} ft · {dragging.squares} sq
          </div>
        ) : null}
        <div
          className={`scene-drawing-layer ${drawingTool ? "is-active" : ""}`}
          onPointerDown={onDrawingPointerDown}
          onPointerMove={onDrawingPointerMove}
          onPointerUp={(event) => finishDrawing(event, true)}
          onPointerCancel={(event) => finishDrawing(event, false)}
          onContextMenu={(event) => {
            if (!drawingTool) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <svg
            className="scene-drawing-svg"
            width={scene.width}
            height={scene.height}
            aria-hidden="true"
          >
            {drawings.map((drawing) =>
              drawing.points.length === 2 ? (
                <circle
                  key={drawing.id}
                  cx={drawing.points[0]}
                  cy={drawing.points[1]}
                  r={Math.max(1.5, drawing.width / 2)}
                  fill={drawing.color}
                  opacity={0.92}
                >
                  <title>{drawing.ownerName}</title>
                </circle>
              ) : (
                <polyline
                  key={drawing.id}
                  points={drawingPointString(drawing.points)}
                  fill="none"
                  stroke={drawing.color}
                  strokeWidth={drawing.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.92}
                >
                  <title>{drawing.ownerName}</title>
                </polyline>
              )
            )}
            {drawingPreview && drawingPreview.length === 2 ? (
              <circle
                cx={drawingPreview[0]}
                cy={drawingPreview[1]}
                r={Math.max(1.5, drawingWidth / 2)}
                fill={drawingColor}
                opacity={0.92}
              />
            ) : drawingPreview ? (
              <polyline
                points={drawingPointString(drawingPreview)}
                fill="none"
                stroke={drawingColor}
                strokeWidth={drawingWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.92}
              />
            ) : null}
          </svg>
        </div>
      </div>

      <ScenePointerLayer
        pointers={pointerEntries}
        gridSize={scene.gridSize}
        pan={pan}
        zoom={zoom}
      />

      <ScenePointerEdgeHints
        pointers={pointerEntries}
        pan={pan}
        zoom={zoom}
        viewportRef={viewportRef}
      />

      {previewMode ? null : (
        <DrawingToolbar
          isGm={isGm}
          tool={drawingTool}
          pointerMode={pointerMode}
          color={drawingColor}
          width={drawingWidth}
          hasMine={hasMineDrawings}
          hasAny={drawings.length > 0}
          onTool={onDrawingToolChange}
          onPointerMode={onPointerMode}
          onColor={onDrawingColorChange}
          onWidth={onDrawingWidthChange}
          onClearMine={onClearMyDrawings}
          onClearAll={onClearAllDrawings}
        />
      )}

      <div className="scene-zoom" onPointerDown={(event) => event.stopPropagation()}>
        <button
          type="button"
          onClick={() => applyZoom(0.89)}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <Minus size={14} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => applyZoom(1.12)} title="Zoom in" aria-label="Zoom in">
          <Plus size={14} />
        </button>
        <button type="button" onClick={fit} title="Fit scene" aria-label="Fit scene">
          <Maximize size={14} />
        </button>
      </div>
      <div className="scene-hints">
        {fogBrush ? (
          <Tag tone="gold">
            <Move size={11} /> {fogBrush === "reveal" ? "Reveal" : "Hide"} fog (
            {brushShape === "circle" ? "circle " : ""}
            {fogBrushLabel(brushShape, brushSize)})
          </Tag>
        ) : null}
        {fogDrag ? (
          <Tag tone="gold">
            <Move size={11} /> Drag a rectangle to reveal
          </Tag>
        ) : null}
        {measureMode ? (
          <Tag tone="gold">
            <Ruler size={11} /> Measuring
          </Tag>
        ) : null}
        {pointerMode ? (
          <Tag tone="gold">
            <Move size={11} /> Hold left or right mouse to point · release to clear
          </Tag>
        ) : null}
        {templateKind ? (
          <Tag tone="gold">
            <Move size={11} /> {TEMPLATE_LABELS[templateKind]} template
            {templateHidden ? " · hidden" : ""} · click and drag
          </Tag>
        ) : null}
        {wallMode ? (
          <Tag tone="gold">
            <Move size={11} /> {wallKind === "door" ? "Door" : "Wall"}
            {wallHidden ? " · hidden" : ""} · drag to draw · click a door to open · shift-click a
            door to hide · click a wall to hide/reveal · right-click to delete
          </Tag>
        ) : null}
        {drawingTool ? (
          <Tag tone="gold">
            {drawingTool === "pen"
              ? "Draw mode · drag to annotate"
              : "Eraser · click a stroke to remove it"}{" "}
            · Esc to stop
          </Tag>
        ) : null}
        {propMode ? (
          <Tag tone="gold">
            <Move size={11} />{" "}
            {pendingProp
              ? `Click to place ${pendingProp.name}`
              : "Props · drag to move · click to select"}
          </Tag>
        ) : null}
        {!fogBrush &&
        !measureMode &&
        !pointerMode &&
        !templateKind &&
        !wallMode &&
        !propMode &&
        !drawingTool ? (
          <span>
            Drag to pan · Shift-drag to select · wheel or +/- zoom · 0 fit · Arrows move token or
            pan
          </span>
        ) : null}
      </div>
    </div>
  );
}
