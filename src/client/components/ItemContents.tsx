import type { EquipmentContent } from "../../shared/types";

function ContentsList({ contents }: { contents: EquipmentContent[] }) {
  return (
    <ul className="item-contents-list">
      {contents.map((entry, index) => (
        <li key={`${entry.itemId ?? entry.name}:${index}`}>
          <span>{entry.name}</span>
          {entry.quantity !== 1 ? (
            <span className="item-contents-quantity">×{entry.quantity}</span>
          ) : null}
          {entry.contents?.length ? <ContentsList contents={entry.contents} /> : null}
        </li>
      ))}
    </ul>
  );
}

export function ItemContents({
  contents,
  title = "Contents",
}: {
  contents?: EquipmentContent[] | null;
  title?: string;
}) {
  if (!contents?.length) return null;
  return (
    <div className="item-contents">
      <strong>{title}</strong>
      <ContentsList contents={contents} />
    </div>
  );
}
