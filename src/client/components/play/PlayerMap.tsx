import type { CharacterRecord, PointerMarker, Scene, Token } from "../../../shared/types";
import { SceneCanvas } from "../table/SceneCanvas";

export function PlayerMap({
  campaignId,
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
  onSelectTokens,
  onOpenCharacter,
  onMoveToken,
  onPointer,
  onPointerEnd,
}: {
  campaignId: string;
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
  onSelectTokens: (ids: string[], additive?: boolean) => void;
  onOpenCharacter: (id: string) => void;
  onMoveToken: (tokenId: string, x: number, y: number) => void;
  onPointer: (x: number, y: number) => void;
  onPointerEnd: () => void;
}) {
  const noop = () => undefined;
  return (
    <div className="play-map" data-campaign-id={campaignId} data-online={online ? "1" : "0"}>
      <SceneCanvas
        scene={scene}
        tokens={tokens}
        characters={characters}
        isGm={false}
        userId={userId}
        selectedTokenId={selectedTokenId}
        selectedTokenIds={selectedTokenIds}
        onSelectToken={onSelectToken}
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
