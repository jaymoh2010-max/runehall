import { useMemo } from "react";
import { effectiveMapLayers } from "../../../shared/mapLayers";
import type {
  CharacterRecord,
  MapLayerSettings,
  PointerMarker,
  Scene,
  Token,
} from "../../../shared/types";
import { SceneCanvas } from "../table/SceneCanvas";

export function PlayerMap({
  campaignId,
  mapLayersEnabled,
  mapLayers,
  scene,
  tokens,
  characters,
  userId,
  selectedTokenId,
  selectedTokenIds,
  remotePointers,
  pointerColor,
  selfPointerLabel,
  online,
  onSelectToken,
  onKeyboardSelectToken,
  onSelectTokens,
  onOpenCharacter,
  onMoveToken,
  onPointer,
  onPointerEnd,
}: {
  campaignId: string;
  mapLayersEnabled: boolean;
  mapLayers: MapLayerSettings;
  scene: Scene;
  tokens: Token[];
  characters: CharacterRecord[];
  userId: string;
  selectedTokenId: string | null;
  selectedTokenIds: string[];
  remotePointers: PointerMarker[];
  pointerColor: string;
  selfPointerLabel: string;
  online: boolean;
  onSelectToken: (id: string | null, additive?: boolean) => void;
  onKeyboardSelectToken?: (id: string) => void;
  onSelectTokens: (ids: string[], additive?: boolean) => void;
  onOpenCharacter: (id: string) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
  onPointer: (x: number, y: number) => void;
  onPointerEnd: () => void;
}) {
  const noop = () => undefined;
  const layers = useMemo(
    () => effectiveMapLayers(mapLayersEnabled, mapLayers, scene.mapLayers ?? null),
    [mapLayersEnabled, mapLayers, scene.mapLayers]
  );
  // The phone map must honor the same GM layer switches as the desktop table.
  const canvasScene = useMemo(
    () => ({
      ...scene,
      walls: layers.walls ? scene.walls : [],
      lights: layers.lighting ? (scene.lights ?? []) : [],
      props: layers.props ? scene.props : [],
      wallCollision: layers.collision && layers.walls ? scene.wallCollision : false,
      propCollision: layers.collision && layers.props ? scene.propCollision : false,
      losEnabled: layers.lighting ? scene.losEnabled : false,
    }),
    [scene, layers.walls, layers.lighting, layers.props, layers.collision]
  );
  const canvasTokens = useMemo(
    () =>
      layers.lighting
        ? tokens
        : tokens.map((token) => ({ ...token, lightRadius: 0, visionRadius: 0 })),
    [layers.lighting, tokens]
  );
  return (
    <div className="play-map" data-campaign-id={campaignId} data-online={online ? "1" : "0"}>
      <SceneCanvas
        scene={canvasScene}
        tokens={canvasTokens}
        characters={characters}
        isGm={false}
        userId={userId}
        selectedTokenId={selectedTokenId}
        selectedTokenIds={selectedTokenIds}
        onSelectToken={onSelectToken}
        onKeyboardSelectToken={onKeyboardSelectToken}
        onSelectTokens={onSelectTokens}
        onOpenCharacter={onOpenCharacter}
        onMoveToken={onMoveToken}
        onMountToken={noop}
        onFog={noop}
        fogBrush={null}
        fogDrag={false}
        brushSize={3}
        brushShape="grid"
        measureMode={false}
        wallMode={false}
        wallKind="wall"
        wallHidden={false}
        onWalls={noop}
        propMode={false}
        pendingProp={null}
        selectedPropId={null}
        onPlaceProp={noop}
        onSelectProp={noop}
        onMoveProp={noop}
        pointerMode={false}
        onPointerMode={noop}
        pointerColor={pointerColor}
        selfPointerLabel={selfPointerLabel}
        remotePointers={remotePointers}
        onPointer={onPointer}
        onPointerEnd={onPointerEnd}
        templateKind={null}
        templateSize={0}
        templateHidden={false}
        onTemplate={noop}
        drawingTool={null}
        drawingColor="#e8ca91"
        drawingWidth={2}
        onDrawingToolChange={noop}
        onDrawingColorChange={noop}
        onDrawingWidthChange={noop}
        onAddDrawing={noop}
        onEraseDrawing={noop}
        onClearMyDrawings={noop}
        onClearAllDrawings={noop}
      />
    </div>
  );
}
