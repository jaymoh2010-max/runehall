import type { UvttImport } from "../shared/uvtt";

const MIME_EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/** Convert the embedded base64 image of a parsed UVTT file to an uploadable File. */
export function uvttImageFile(fileName: string, map: UvttImport): File {
  const binary = atob(map.image.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const base =
    fileName
      .replace(/\.(dd2vtt|uvtt|df2vtt)$/i, "")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .trim()
      .slice(0, 80) || "uvtt-map";
  const extension = MIME_EXTENSION[map.image.mimeType] ?? "png";
  return new File([bytes], `${base}.${extension}`, { type: map.image.mimeType });
}
