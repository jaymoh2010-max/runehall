export interface FirstRunInput {
  playerCount: number;
  characterCount: number;
  scenes: { name: string; imageUrl: string | null }[];
  journalCount: number;
  sessionSummaryCount: number;
}

export type FirstRunAction = "invite" | "character" | "table" | "journal";

export interface FirstRunStep {
  id: FirstRunAction;
  label: string;
  description: string;
  actionLabel: string;
  done: boolean;
}

/** The four setup steps a new campaign should make visible. */
export function firstRunSteps(input: FirstRunInput): FirstRunStep[] {
  const hasMappedScene =
    input.scenes.length > 1 ||
    input.scenes.some(
      (scene) => Boolean(scene.imageUrl) || (scene.name && scene.name !== "The First Step")
    );
  return [
    {
      id: "invite",
      label: "Invite your players",
      description: "Share the link or QR code. Accounts are required; there is no guest mode.",
      actionLabel: "Invite",
      done: input.playerCount > 0,
    },
    {
      id: "character",
      label: "Create the first character",
      description: "Build a hero or import a Pathbuilder sheet.",
      actionLabel: "Create",
      done: input.characterCount > 0,
    },
    {
      id: "table",
      label: "Set the first scene",
      description: "Upload a map or pick a built-in tactical map.",
      actionLabel: "Open table",
      done: hasMappedScene,
    },
    {
      id: "journal",
      label: "Write a handout or session note",
      description: "Give the table something to read before the first session.",
      actionLabel: "Open journal",
      done: input.journalCount > 0 || input.sessionSummaryCount > 0,
    },
  ];
}

export function firstRunComplete(steps: FirstRunStep[]): boolean {
  return steps.every((step) => step.done);
}
