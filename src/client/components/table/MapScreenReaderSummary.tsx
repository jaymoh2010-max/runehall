import { useMemo } from "react";
import { buildMapSummary, type MapSummaryInput } from "../../../shared/mapSummary";

/**
 * Visually hidden map structure and a polite live region. Screen readers can
 * navigate the structured summary on demand, while scene, selection, token
 * count, and turn changes announce concise updates automatically.
 */
export function MapScreenReaderSummary(props: MapSummaryInput) {
  const summary = useMemo(
    () => buildMapSummary(props),
    [
      props.sceneName,
      props.width,
      props.height,
      props.gridSize,
      props.tokens,
      props.isGm,
      props.preview,
      props.selectedTokenId,
      props.initiative,
      props.round,
      props.turnIndex,
    ]
  );
  return (
    <>
      <section className="sr-only" aria-label="Map summary" data-testid="map-summary">
        <h2>Map summary</h2>
        <p>{summary.title}</p>
        <p>{summary.overview}</p>
        <p>{summary.turn}</p>
        <p>{summary.selection}</p>
        {summary.tokens.length ? (
          <ul>
            {summary.tokens.map((line, index) => (
              <li key={`${index}-${line}`}>{line}</li>
            ))}
          </ul>
        ) : null}
      </section>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="map-live-summary"
      >
        {summary.live}
      </div>
    </>
  );
}
