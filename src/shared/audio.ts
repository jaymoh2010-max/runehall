import type { AudioMood } from "./types";

export const AUDIO_MOODS: { id: AudioMood; label: string; hint: string }[] = [
  { id: "battle", label: "Battle", hint: "Skirmishes, raids, and front-line combat" },
  { id: "intense", label: "Intense", hint: "Boss fights, desperate stands, and high stakes" },
  { id: "ambush", label: "Ambush", hint: "Surprise attacks, stealth, and tense skirmishes" },
  { id: "exploration", label: "Exploration", hint: "Wilderness, ruins, and discovery" },
  { id: "travel", label: "Peaceful Travel", hint: "Roads, long journeys, and travel montages" },
  { id: "town", label: "City & Town", hint: "Bustling streets, markets, and settlements" },
  { id: "tavern", label: "Tavern", hint: "Inns, feasts, and rowdy downtime" },
  { id: "relaxing", label: "Relaxing", hint: "Camp scenes, calm ambience, and rest" },
  { id: "mystery", label: "Mystery", hint: "Secrets, intrigue, and creeping tension" },
  { id: "caverns", label: "Dark Caverns", hint: "Dungeons, underground depths, and ancient tombs" },
];

export function isAudioMood(value: unknown): value is AudioMood {
  return AUDIO_MOODS.some((mood) => mood.id === value);
}

export function audioMoodLabel(value: AudioMood): string {
  return AUDIO_MOODS.find((mood) => mood.id === value)?.label ?? "Music";
}
