import { SKILL_BY_ID, type ActionRef, type SkillId } from "./types";

/** Perception is a check like a skill, but it is not one of the 16 skills. */
export type ActionCheckSkill = SkillId | "perception";

export interface ActionSkillCheck {
  skill: ActionCheckSkill;
  name: string;
  /** A flat adjustment printed in the action, such as Wind Them Up's -5. */
  modifier?: number;
}

function skill(id: SkillId): ActionSkillCheck {
  return { skill: id, name: SKILL_BY_ID[id].name };
}

function perception(): ActionSkillCheck {
  return { skill: "perception", name: "Perception" };
}

/**
 * Actions whose check is unambiguous. Multi-skill activities such as Recall
 * Knowledge, Earn Income, and Identify Magic are intentionally omitted: the
 * player must choose the skill from the task or topic, so guessing one here
 * would be worse than leaving the roll to the Skills rail.
 */
const ACTION_CHECKS: Record<string, ActionSkillCheck[]> = {
  "administer first aid": [skill("medicine")],
  "arrest a fall": [skill("acrobatics")],
  "assume a role": [skill("deception")],
  "avoid notice": [skill("stealth")],
  balance: [skill("acrobatics")],
  board: [skill("acrobatics"), skill("athletics")],
  "boarding assault": [skill("acrobatics")],
  "borrow an arcane spell": [skill("arcana")],
  "bribe contact": [skill("deception"), skill("diplomacy")],
  "clear a path": [skill("athletics")],
  climb: [skill("athletics")],
  "cobble together": [skill("crafting")],
  coerce: [skill("intimidation")],
  "command an animal": [skill("nature")],
  "conceal an object": [skill("stealth")],
  "cover tracks": [skill("survival")],
  craft: [skill("crafting")],
  "craft disharmonic instrument": [skill("crafting")],
  "create a diversion": [skill("deception")],
  "create forgery": [skill("society")],
  deconstruct: [skill("crafting")],
  demoralize: [skill("intimidation")],
  "devour ambient magic": [skill("arcana"), skill("nature")],
  "disable a device": [skill("thievery")],
  disarm: [skill("athletics")],
  discover: [perception()],
  "drink blood": [skill("athletics")],
  "encouraging words": [skill("diplomacy")],
  escape: [skill("acrobatics"), skill("athletics")],
  feint: [skill("deception")],
  "force open": [skill("athletics")],
  "forge documents": [skill("society")],
  "fortify camp": [skill("crafting")],
  "gain contact": [skill("diplomacy"), skill("society")],
  "gather information": [skill("diplomacy")],
  gossip: [skill("diplomacy")],
  "grab an edge": [skill("acrobatics")],
  grapple: [skill("athletics")],
  "grim swagger": [skill("deception"), skill("intimidation")],
  grow: [skill("crafting")],
  hide: [skill("stealth")],
  "high jump": [skill("athletics")],
  "identify alchemy": [skill("crafting")],
  impersonate: [skill("deception")],
  "influence rumor": [skill("diplomacy")],
  lie: [skill("deception")],
  "long jump": [skill("athletics")],
  "make an impression": [skill("diplomacy")],
  "maneuver in flight": [skill("acrobatics")],
  "map the area": [skill("survival")],
  overdrive: [skill("crafting")],
  "palm an object": [skill("thievery")],
  perform: [skill("performance")],
  "pick a lock": [skill("thievery")],
  "pointed question": [skill("diplomacy")],
  "puncture flesh": [skill("athletics")],
  "raconteurs reload": [skill("deception"), skill("intimidation")],
  reconnoiter: [perception()],
  repair: [skill("crafting")],
  reposition: [skill("athletics")],
  request: [skill("diplomacy")],
  "royal grace": [skill("diplomacy"), skill("society")],
  search: [perception()],
  seek: [perception()],
  "sense direction": [skill("survival")],
  "sense motive": [perception()],
  "shift spell": [skill("arcana")],
  shove: [skill("athletics")],
  sneak: [skill("stealth")],
  squeeze: [skill("acrobatics")],
  steal: [skill("thievery")],
  subsist: [skill("society"), skill("survival")],
  swim: [skill("athletics")],
  track: [skill("survival")],
  "treat disease": [skill("medicine")],
  "treat poison": [skill("medicine")],
  "treat wounds": [skill("medicine")],
  "tumble through": [skill("acrobatics")],
  trip: [skill("athletics")],
  "wind them up": [{ ...skill("thievery"), modifier: -5 }],
  witticism: [skill("performance")],
};

function normalizeActionName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The skill checks an action asks the character to make. Returns an empty list
 * when the action has no check or when the rules require the player to choose
 * among more than two skills.
 */
export function actionSkillChecks(action: ActionRef): ActionSkillCheck[] {
  return ACTION_CHECKS[normalizeActionName(action.name)] ?? [];
}
