import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "./ui";
import {
  characterExportLabel,
  downloadCharacterExport,
  type CharacterExportFormat,
} from "../characterExport";
import { errorMessage, useToasts } from "../stores";

const FORMATS: CharacterExportFormat[] = ["runehall", "pathbuilder", "foundry"];

export function CharacterExportButtons({
  characterId,
  characterName,
  beforeExport,
}: {
  characterId: string;
  characterName: string;
  beforeExport?: () => Promise<boolean>;
}) {
  const toast = useToasts((state) => state.push);
  const [busy, setBusy] = useState<CharacterExportFormat | null>(null);

  const runExport = async (format: CharacterExportFormat) => {
    if (busy) return;
    setBusy(format);
    try {
      if (beforeExport && !(await beforeExport())) return;
      const filename = await downloadCharacterExport(characterId, format, characterName);
      toast(`${characterExportLabel(format)} export downloaded (${filename}).`, "success");
    } catch (error) {
      toast(errorMessage(error), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="row wrap portability-actions">
      {FORMATS.map((format) => (
        <Button
          key={format}
          size="sm"
          variant={format === "runehall" ? "secondary" : "ghost"}
          icon={<Download size={14} />}
          loading={busy === format}
          disabled={Boolean(busy) && busy !== format}
          aria-label={`Export ${characterExportLabel(format)} JSON`}
          onClick={() => void runExport(format)}
        >
          {format === "runehall"
            ? "Runehall JSON"
            : format === "pathbuilder"
              ? "Pathbuilder JSON"
              : "Foundry JSON"}
        </Button>
      ))}
    </div>
  );
}
