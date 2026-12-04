import type { CharacterEquipment, Equipment, EquipmentContent } from "../../../shared/types";
import { Button, Modal } from "../ui";

function ContentsTree({
  contents,
  path,
  busyPath,
  onTake,
  canTake,
}: {
  contents: EquipmentContent[];
  path: number[];
  busyPath: string | null;
  onTake: (path: number[]) => void;
  canTake: boolean;
}) {
  return (
    <ul className="kit-contents-list">
      {contents.map((entry, index) => {
        const entryPath = [...path, index];
        const key = entryPath.join(".");
        const hasChildren = Boolean(entry.contents?.length);
        return (
          <li key={`${entry.itemId ?? entry.name}:${key}`}>
            <div className="kit-content-row">
              <span>
                <strong>{entry.name}</strong>
                {entry.quantity > 1 ? <span className="muted"> ×{entry.quantity}</span> : null}
                {hasChildren ? <span className="muted small"> · container</span> : null}
              </span>
              {canTake ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyPath !== null}
                  onClick={() => onTake(entryPath)}
                >
                  {busyPath === key
                    ? "Taking…"
                    : hasChildren
                      ? "Take 1"
                      : entry.quantity > 1
                        ? "Take 1"
                        : "Take"}
                </Button>
              ) : null}
            </div>
            {hasChildren ? (
              <ContentsTree
                contents={entry.contents ?? []}
                path={entryPath}
                busyPath={busyPath}
                onTake={onTake}
                canTake={canTake}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function KitContentsModal({
  open,
  onClose,
  item,
  entry,
  contents,
  canEdit,
  busyPath,
  onTake,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  item: Equipment | null;
  entry: CharacterEquipment | null;
  contents: EquipmentContent[] | null;
  canEdit: boolean;
  busyPath: string | null;
  onTake: (path: number[]) => void;
  mode: "page" | "overlay";
}) {
  const stackBlocked = Boolean(entry && entry.quantity !== 1);
  const canTake = canEdit && !stackBlocked;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item?.name ?? "Kit contents"}
      subtitle="Unpack items one at a time"
      elevated={mode === "overlay"}
      footer={
        <Button variant="ghost" onClick={onClose} disabled={Boolean(busyPath)}>
          Close
        </Button>
      }
    >
      {!entry || !item ? (
        <p className="muted small">That kit is no longer in your inventory.</p>
      ) : stackBlocked ? (
        <p className="muted small">
          Split this kit stack before unpacking. Each kit tracks its own remaining contents.
        </p>
      ) : !contents?.length ? (
        <p className="muted small">This kit is empty.</p>
      ) : (
        <>
          <p className="muted small">
            Taking an item removes it from the kit and adds it to your inventory. Taking a container
            also takes everything still inside it. The kit&apos;s bundle Bulk stays 1 until it is
            empty.
          </p>
          <ContentsTree
            contents={contents}
            path={[]}
            busyPath={busyPath}
            onTake={onTake}
            canTake={canTake}
          />
        </>
      )}
    </Modal>
  );
}
