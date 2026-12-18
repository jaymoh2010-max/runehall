import {
  Box,
  DoorOpen,
  Eye,
  EyeOff,
  Hammer,
  Layers,
  Lock,
  RotateCw,
  ScanEye,
  Square,
  Trash2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { SceneProp, WallKind } from "../../../shared/types";
import { IconButton } from "../ui";

export function MapAuthoringToolbar({
  wallsEnabled,
  propsEnabled,
  wallMode,
  wallKind,
  wallHidden,
  wallCount,
  propMode,
  pendingPropName,
  selectedProp,
  previewMode,
  onWallTool,
  onWallHidden,
  onClearWalls,
  onOpenPropPalette,
  onPropMode,
  onRotateProp,
  onScaleProp,
  onTogglePropLock,
  onTogglePropVisible,
  onTogglePropLayer,
  onDeleteProp,
  onPreview,
}: {
  wallsEnabled: boolean;
  propsEnabled: boolean;
  wallMode: boolean;
  wallKind: WallKind;
  wallHidden: boolean;
  wallCount: number;
  propMode: boolean;
  pendingPropName: string;
  selectedProp: SceneProp | null;
  previewMode: boolean;
  onWallTool: (kind: WallKind) => void;
  onWallHidden: (next: boolean) => void;
  onClearWalls: () => void;
  onOpenPropPalette: () => void;
  onPropMode: (next: boolean) => void;
  onRotateProp: () => void;
  onScaleProp: (factor: number) => void;
  onTogglePropLock: () => void;
  onTogglePropVisible: () => void;
  onTogglePropLayer: () => void;
  onDeleteProp: () => void;
  onPreview: () => void;
}) {
  return (
    <div
      className="scene-edit-tools"
      role="toolbar"
      aria-label="Map authoring tools"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      {wallsEnabled || propsEnabled ? (
        <details className="action-disclosure scene-authoring-menu">
          <summary
            className={`btn btn-secondary btn-sm${wallMode || propMode ? " is-active" : ""}`}
          >
            <Hammer size={14} /> Edit map
          </summary>
          <div className="action-disclosure-panel">
            {wallsEnabled ? (
              <div className="scene-edit-group">
                <IconButton
                  label="Draw walls"
                  className={wallMode && wallKind === "wall" ? "is-active" : ""}
                  aria-pressed={wallMode && wallKind === "wall"}
                  onClick={() => onWallTool("wall")}
                >
                  <Square size={15} />
                </IconButton>
                <IconButton
                  label="Draw doors"
                  className={wallMode && wallKind === "door" ? "is-active" : ""}
                  aria-pressed={wallMode && wallKind === "door"}
                  onClick={() => onWallTool("door")}
                >
                  <DoorOpen size={15} />
                </IconButton>
                <IconButton
                  label="Hidden walls"
                  className={wallHidden ? "is-active" : ""}
                  aria-pressed={wallHidden}
                  onClick={() => onWallHidden(!wallHidden)}
                >
                  {wallHidden ? <EyeOff size={15} /> : <Eye size={15} />}
                </IconButton>
                <IconButton
                  label="Clear all walls"
                  disabled={wallCount === 0}
                  onClick={onClearWalls}
                >
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ) : null}

            {propsEnabled ? (
              <div className="scene-edit-group">
                <IconButton
                  label="Prop palette"
                  className={propMode ? "is-active" : ""}
                  aria-pressed={propMode}
                  onClick={onOpenPropPalette}
                >
                  <Box size={15} />
                </IconButton>
                {pendingPropName ? (
                  <button
                    type="button"
                    className={`scene-edit-prop-name ${propMode ? "is-active" : ""}`}
                    onClick={() => onPropMode(!propMode)}
                    title="Stop placing this prop"
                  >
                    {pendingPropName}
                  </button>
                ) : null}
              </div>
            ) : null}

            {selectedProp ? (
              <div className="scene-edit-group">
                <IconButton label="Rotate prop" onClick={onRotateProp}>
                  <RotateCw size={15} />
                </IconButton>
                <IconButton label="Grow prop" onClick={() => onScaleProp(1.25)}>
                  <ZoomIn size={15} />
                </IconButton>
                <IconButton label="Shrink prop" onClick={() => onScaleProp(0.8)}>
                  <ZoomOut size={15} />
                </IconButton>
                <IconButton
                  label={selectedProp.locked ? "Unlock prop" : "Lock prop"}
                  className={selectedProp.locked ? "is-active" : ""}
                  aria-pressed={selectedProp.locked}
                  onClick={onTogglePropLock}
                >
                  {selectedProp.locked ? <Lock size={14} /> : <Unlock size={14} />}
                </IconButton>
                <IconButton
                  label={selectedProp.visible ? "Hide prop" : "Show prop"}
                  className={selectedProp.visible ? "" : "is-active"}
                  aria-pressed={!selectedProp.visible}
                  onClick={onTogglePropVisible}
                >
                  {selectedProp.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </IconButton>
                <IconButton
                  label={
                    selectedProp.layer === "overhead" ? "Move prop to ground" : "Move prop overhead"
                  }
                  className={selectedProp.layer === "overhead" ? "is-active" : ""}
                  aria-pressed={selectedProp.layer === "overhead"}
                  onClick={onTogglePropLayer}
                >
                  <Layers size={14} />
                </IconButton>
                <IconButton label="Delete prop" onClick={onDeleteProp}>
                  <Trash2 size={14} />
                </IconButton>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      <div className="scene-edit-group">
        <IconButton
          label="Preview as player"
          className={previewMode ? "is-active" : ""}
          aria-pressed={previewMode}
          onClick={onPreview}
        >
          <ScanEye size={15} />
        </IconButton>
      </div>
    </div>
  );
}
