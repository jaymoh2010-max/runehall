export type CharacterExportFormat = "runehall" | "pathbuilder" | "foundry";

const EXPORT_LABELS: Record<CharacterExportFormat, string> = {
  runehall: "Runehall",
  pathbuilder: "Pathbuilder",
  foundry: "Foundry",
};

export function characterExportLabel(format: CharacterExportFormat): string {
  return EXPORT_LABELS[format];
}

function filenameFrom(response: Response, fallback: string): string {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/i.exec(disposition);
  if (match?.[1]) return match[1];
  return fallback;
}

/**
 * Download a character export served by the authenticated API. The server
 * resolves the current saved draft and campaign ruleset, so callers only need
 * the character id and format.
 */
export async function downloadCharacterExport(
  characterId: string,
  format: CharacterExportFormat,
  fallbackName = "character"
): Promise<string> {
  const response = await fetch(
    `/api/characters/${encodeURIComponent(characterId)}/export/${format}`,
    {
      credentials: "include",
      headers: { Accept: "application/json" },
    }
  );
  const text = await response.text();
  if (!response.ok) {
    let message = `Export failed (${response.status}).`;
    try {
      const payload = JSON.parse(text) as { error?: unknown };
      if (typeof payload.error === "string" && payload.error) message = payload.error;
    } catch {
      // Keep the status-based fallback.
    }
    throw new Error(message);
  }
  const safeName =
    fallbackName
      .replace(/[^a-z0-9-_ ]/gi, "")
      .trim()
      .replace(/\s+/g, "-") || "character";
  const suffix =
    format === "runehall"
      ? ".runehall.json"
      : format === "pathbuilder"
        ? ".pathbuilder.json"
        : ".foundry.json";
  const filename = filenameFrom(response, `${safeName}${suffix}`);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
