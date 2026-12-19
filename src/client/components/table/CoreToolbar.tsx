import type { ReactNode } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDashed,
  Eye,
  EyeOff,
  Grid3X3,
  Map,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RectangleHorizontal,
  Ruler,
  Skull,
  Sun,
  Swords,
  UserRound,
  Users,
} from "lucide-react";
import type { PresenceUser } from "../../../shared/types";
import { Avatar, Button, IconButton, Select } from "../ui";
import { FOG_BRUSH_SIZES, fogBrushLabel, type FogBrushShape, type FogTool } from "./fogBrush";

export function CoreToolbar({
  isGm,
  prepMode,
  showFogTools,
  onPrepMode,
  activeSceneName,
  onPreviousScene,
  onNextScene,
  onOpenScenes,
  onAddToken,
  onStartCombat,
  combatSetup,
  combatRound,
  onFocusInitiative,
  bestiaryOpen,
  onToggleBestiary,
  onOpenEncounters,
  fogTool,
  onFogTool,
  onRevealAll,
  brushSize,
  onBrushSize,
  brushShape,
  onBrushShape,
  measureMode,
  onMeasureMode,
  areaActive,
  onArea,
  connectionStatus,
  presence,
  partyOpen,
  onPartyOpen,
  rightOpen,
  onRightOpen,
  expanded,
  onFullscreen,
  myCharacterId,
  myCharacters,
  onMyCharacterChange,
  onOpenMySheet,
  tokenViewSwitch,
  chatUnread = 0,
}: {
  isGm: boolean;
  prepMode: boolean;
  showFogTools: boolean;
  onPrepMode: (next: boolean) => void;
  activeSceneName: string;
  onPreviousScene?: () => void;
  onNextScene?: () => void;
  onOpenScenes: () => void;
  onAddToken: () => void;
  onStartCombat: () => void;
  combatSetup: boolean;
  /** The current round while combat is running, otherwise null. */
  combatRound: number | null;
  onFocusInitiative: () => void;
  bestiaryOpen: boolean;
  onToggleBestiary: () => void;
  onOpenEncounters: () => void;
  fogTool: FogTool | null;
  onFogTool: (next: FogTool | null) => void;
  onRevealAll: () => void;
  brushSize: number;
  onBrushSize: (size: number) => void;
  brushShape: FogBrushShape;
  onBrushShape: (shape: FogBrushShape) => void;
  measureMode: boolean;
  onMeasureMode: (next: boolean) => void;
  areaActive: boolean;
  onArea: () => void;
  connectionStatus: "connecting" | "online" | "offline";
  presence: PresenceUser[];
  partyOpen: boolean;
  onPartyOpen: (open: boolean) => void;
  rightOpen: boolean;
  onRightOpen: (open: boolean) => void;
  expanded: boolean;
  onFullscreen: () => void;
  myCharacterId: string | null;
  myCharacters: { id: string; name: string }[];
  onMyCharacterChange: (characterId: string) => void;
  onOpenMySheet: () => void;
  tokenViewSwitch?: ReactNode;
  /** Messages that arrived while chat was hidden. */
  chatUnread?: number;
}) {
  const chatBadge =
    !rightOpen && chatUnread > 0 ? (
      <span className="core-chat-unread">
        <span aria-hidden="true">{chatUnread > 99 ? "99+" : chatUnread}</span>
        <span className="sr-only">, {chatUnread} new</span>
      </span>
    ) : null;
  return (
    <div className="vtt-toolbar core-toolbar">
      <div className="vtt-toolbar-left">
        {isGm ? (
          <>
            <div className="gm-table-mode" role="group" aria-label="GM table mode">
              <Button size="sm" aria-pressed={!prepMode} onClick={() => onPrepMode(false)}>
                Play
              </Button>
              <Button size="sm" aria-pressed={prepMode} onClick={() => onPrepMode(true)}>
                Prep
              </Button>
            </div>
            <IconButton
              label="Previous scene"
              onClick={onPreviousScene}
              disabled={!onPreviousScene}
            >
              <ChevronLeft size={14} />
            </IconButton>
            <IconButton label="Next scene" onClick={onNextScene} disabled={!onNextScene}>
              <ChevronRight size={14} />
            </IconButton>
          </>
        ) : null}
        <div className="vtt-scene-label">
          <Map size={14} />
          <h2>{activeSceneName}</h2>
        </div>
        {isGm ? (
          <Button size="sm" variant="ghost" icon={<Grid3X3 size={14} />} onClick={onOpenScenes}>
            Scenes
          </Button>
        ) : null}
        <div className="toolbar-sep" />
        <Button
          size="sm"
          variant="ghost"
          icon={<Plus size={14} />}
          onClick={onAddToken}
          title={isGm ? "Place a token (T)" : "Place your character on this scene (T)"}
        >
          {isGm ? "Add token" : "Place token"}
        </Button>
        {isGm ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className={bestiaryOpen ? "is-active" : ""}
              icon={<BookOpen size={14} />}
              onClick={onToggleBestiary}
              title="Open the bestiary"
            >
              Bestiary
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<Skull size={14} />}
              onClick={onOpenEncounters}
              title="Prepare and launch encounters"
            >
              Encounters
            </Button>
            {combatRound ? (
              <Button
                size="sm"
                variant="secondary"
                className="core-combat-round is-active"
                icon={<Swords size={14} />}
                onClick={onFocusInitiative}
                title="Combat is running. Jump to the initiative bar"
              >
                Round {combatRound}
              </Button>
            ) : (
              <Button
                size="sm"
                variant={prepMode ? "ghost" : "secondary"}
                className={combatSetup ? "is-active" : ""}
                icon={<Swords size={14} />}
                onClick={combatSetup ? onFocusInitiative : onStartCombat}
                title={
                  combatSetup
                    ? "Combat setup is open. Jump to the initiative bar"
                    : "Start combat and call for player initiative"
                }
              >
                {combatSetup ? "Combat setup" : "Start combat"}
              </Button>
            )}
          </>
        ) : combatRound ? (
          <span className="core-combat-round-pill" title="Combat is running">
            <Swords size={13} aria-hidden="true" />
            Round {combatRound}
          </span>
        ) : null}
      </div>

      <div className="vtt-toolbar-center">
        {isGm && showFogTools ? (
          <>
            <div className="toolbar-sep" />
            <Button
              size="sm"
              variant="ghost"
              className={fogTool === "reveal" ? "is-active" : ""}
              aria-pressed={fogTool === "reveal"}
              icon={<Eye size={14} />}
              onClick={() => onFogTool(fogTool === "reveal" ? null : "reveal")}
              title="Reveal fog (R)"
            >
              Reveal
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={fogTool === "hide" ? "is-active" : ""}
              aria-pressed={fogTool === "hide"}
              icon={<EyeOff size={14} />}
              onClick={() => onFogTool(fogTool === "hide" ? null : "hide")}
              title="Hide fog (H)"
            >
              Hide
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={fogTool === "drag" ? "is-active" : ""}
              aria-pressed={fogTool === "drag"}
              icon={<RectangleHorizontal size={14} />}
              onClick={() => onFogTool(fogTool === "drag" ? null : "drag")}
              title="Drag to reveal an area (G)"
            >
              Drag reveal
            </Button>
            {fogTool === "reveal" || fogTool === "hide" ? (
              <>
                <div className="fog-shape-toggle" role="group" aria-label="Fog brush shape">
                  <IconButton
                    label="Grid fog brush"
                    className={brushShape === "grid" ? "is-active" : ""}
                    aria-pressed={brushShape === "grid"}
                    onClick={() => onBrushShape("grid")}
                  >
                    <Grid3X3 size={14} />
                  </IconButton>
                  <IconButton
                    label="Circular fog brush"
                    className={brushShape === "circle" ? "is-active" : ""}
                    aria-pressed={brushShape === "circle"}
                    onClick={() => onBrushShape("circle")}
                  >
                    <CircleDashed size={14} />
                  </IconButton>
                </div>
                <Select
                  value={brushSize}
                  onChange={(event) => onBrushSize(Number(event.target.value))}
                  className="brush-select"
                  aria-label="Fog brush size"
                  title="Fog brush size"
                >
                  {FOG_BRUSH_SIZES[brushShape].map((size) => (
                    <option key={size} value={size}>
                      {fogBrushLabel(brushShape, size)}
                    </option>
                  ))}
                </Select>
              </>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              icon={<Sun size={14} />}
              onClick={onRevealAll}
              title="Reveal the entire map"
            >
              Reveal all
            </Button>
          </>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          className={measureMode ? "is-active" : ""}
          icon={<Ruler size={14} />}
          onClick={() => onMeasureMode(!measureMode)}
          title="Measure distance (M)"
        >
          Measure
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={areaActive ? "is-active" : ""}
          icon={<Circle size={14} />}
          onClick={onArea}
          title="Place a spell area"
        >
          Area
        </Button>
      </div>

      <div className="vtt-toolbar-right">
        {tokenViewSwitch}
        {myCharacters.length > 1 ? (
          <Select
            value={myCharacterId ?? ""}
            onChange={(event) => onMyCharacterChange(event.target.value)}
            className="core-sheet-picker"
            aria-label="Character for My sheet"
            title="Choose which of your characters to open"
          >
            {myCharacters.map((character) => (
              <option key={character.id} value={character.id}>
                {character.name}
              </option>
            ))}
          </Select>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          icon={<UserRound size={14} />}
          disabled={!myCharacterId}
          onClick={onOpenMySheet}
          title="Open your character sheet"
        >
          My sheet
        </Button>
        <div className="core-presence" role="group" aria-label="Players online">
          {presence.slice(0, 4).map((person) => (
            <Avatar key={person.userId} name={person.displayName} size={24} />
          ))}
          {presence.length > 4 ? <span className="avatar-more">+{presence.length - 4}</span> : null}
        </div>
        <span
          className={`core-connection is-${connectionStatus}`}
          title={`Live table: ${connectionStatus}`}
        >
          {connectionStatus === "online"
            ? "Live"
            : connectionStatus === "connecting"
              ? "Connecting"
              : "Offline"}
        </span>
        <IconButton
          label={partyOpen ? "Hide party" : "Show party"}
          onClick={() => onPartyOpen(!partyOpen)}
        >
          <Users size={14} />
        </IconButton>
        {isGm ? (
          <IconButton
            label={
              rightOpen ? "Hide chat" : chatBadge ? `Show chat, ${chatUnread} new` : "Show chat"
            }
            aria-expanded={rightOpen}
            onClick={() => onRightOpen(!rightOpen)}
            className="core-chat-toggle"
          >
            <MessageSquare size={14} />
            {chatBadge}
          </IconButton>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            icon={<MessageSquare size={14} />}
            aria-expanded={rightOpen}
            onClick={() => onRightOpen(!rightOpen)}
            className="core-chat-toggle"
          >
            {rightOpen ? "Hide chat" : "Show chat"}
            {chatBadge}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className={`core-fullscreen-toggle ${expanded ? "is-active" : ""}`}
          icon={expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          onClick={onFullscreen}
          title={expanded ? "Exit table fullscreen (F)" : "Enter table fullscreen (F)"}
          aria-pressed={expanded}
          aria-keyshortcuts="F"
        >
          {expanded ? "Exit full screen" : "Full screen"}
        </Button>
      </div>
    </div>
  );
}
