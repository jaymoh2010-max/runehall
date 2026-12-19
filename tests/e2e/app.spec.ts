import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { currencyToCp } from "../../src/shared/inventory";
import { emptyCharacterDraft } from "../../src/shared/rules";

test.describe.configure({ mode: "serial" });

const runId = Date.now().toString(36);
const compendiumClasses = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "classes.json"), "utf8")
) as {
  id: string;
  name: string;
  choiceGroups: { key: string; options: { id: string; name: string }[] }[];
}[];
const compendiumSpells = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "spells.json"), "utf8")
) as { id: string; name: string }[];
const compendiumEquipment = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "equipment.json"), "utf8")
) as { id: string; name: string }[];
const compendiumDeities = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "deities.json"), "utf8")
) as { id: string; name: string }[];
const compendiumFeats = JSON.parse(
  fs.readFileSync(path.resolve("data", "compendium", "feats.json"), "utf8")
) as { id: string; name: string }[];
const sorcererId = compendiumClasses.find((entry) => entry.name === "Sorcerer")!.id;
const clericId = compendiumClasses.find((entry) => entry.name === "Cleric")!.id;
const fighterId = compendiumClasses.find((entry) => entry.name === "Fighter")!.id;
const psychicId = compendiumClasses.find((entry) => entry.name === "Psychic")!.id;
const fireballId = compendiumSpells.find((entry) => entry.name === "Fireball")!.id;
const shieldId = compendiumSpells.find((entry) => entry.name === "Shield")!.id;
const forceBarrageId = compendiumSpells.find((entry) => entry.name === "Force Barrage")!.id;
const wizardDedicationId = "feat:oQ6EZRFXbHWCx08C";
const basicWizardSpellcastingId = "feat:SHUfHzElHZPXJFiP";
const abadarId = compendiumDeities.find((entry) => entry.name === "Abadar")!.id;
const domainInitiateId = compendiumFeats.find((entry) => entry.name === "Domain Initiate")!.id;
const advancedDomainId = compendiumFeats.find((entry) => entry.name === "Advanced Domain")!.id;
const scroll3Id = compendiumEquipment.find(
  (entry) => entry.name === "Scroll of 3rd-rank Spell"
)!.id;
const wand3Id = compendiumEquipment.find(
  (entry) => entry.name === "Magic Wand (3rd-Rank Spell)"
)!.id;
const lightningWandId = compendiumEquipment.find(
  (entry) => entry.name === "Wand of Crackling Lightning (3rd-Rank Spell)"
)!.id;
const wideningWandId = compendiumEquipment.find(
  (entry) => entry.name === "Wand of Widening (1st-Rank Spell)"
)!.id;
const healingStaffId = compendiumEquipment.find((entry) => entry.name === "Staff of Healing")!.id;
const longswordId = compendiumEquipment.find((entry) => entry.name === "Longsword")!.id;
const pulverizingWakeId = compendiumSpells.find((entry) => entry.name === "Pulverizing Wake")!.id;
const elementBloodlineId = "cf:RXRnJcG4XSabZ35a";
const admin = {
  username: `e2e_gm_${runId}`,
  displayName: "E2E GM",
  password: "e2e-password-123",
};
const player = {
  username: `e2e_player_${runId}`,
  displayName: "E2E Player",
  password: "e2e-password-123",
};
const importer = {
  username: `e2e_import_${runId}`,
  displayName: "E2E Importer",
  password: "e2e-password-123",
};
const campaignName = `E2E Campaign ${runId}`;

let campaignPath = "";
let inviteCode = "";
let fighterSheetPath = "";

async function register(page: Page, user: typeof admin, bootstrapToken?: string): Promise<void> {
  await page.goto("/register");
  await expect(page.getByRole("heading", { name: "Join the hall" })).toBeVisible();
  if (bootstrapToken) {
    const tokenField = page.getByLabel("Bootstrap token");
    await expect(tokenField).toBeVisible({ timeout: 15_000 });
    await tokenField.fill(bootstrapToken);
  }
  await page.getByLabel("Username").fill(user.username);
  await page.getByLabel("Display name").fill(user.displayName);
  await page.getByLabel(/^Password/).fill(user.password);
  await page.getByLabel("Confirm password").fill(user.password);
  await page.getByRole("button", { name: /Create account/ }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

async function signIn(page: Page, user: typeof admin): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Username").fill(user.username);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

async function openNewCharacter(page: Page, name: string): Promise<void> {
  await openNewCharacterInCampaign(page, name, campaignName);
}

async function openNewCharacterInCampaign(
  page: Page,
  name: string,
  campaign: string
): Promise<void> {
  await page.goto("/campaigns");
  await page.getByRole("button", { name: "New character" }).click();
  const dialog = page.getByRole("dialog", { name: "Forge a new hero" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Character name").fill(name);
  await dialog.getByLabel("Campaign").selectOption({ label: campaign });
  await dialog.getByRole("button", { name: "Start building" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+\/edit$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });
}

async function goToStep(page: Page, name: string): Promise<void> {
  const label = name === "Abilities" ? "Ability scores" : name === "Gear" ? "Equipment" : name;
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: new RegExp(`^${label}`) })
    .click();
}

async function setBoost(page: Page, section: string, picks: string[]): Promise<void> {
  const card = page.locator(".boost-section").filter({ hasText: section });
  for (let index = 0; index < picks.length; index += 1) {
    await card.locator("select").nth(index).selectOption(picks[index]);
  }
}

async function pickSpell(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder(/Search spells/).fill(name);
  await page
    .locator(".picker-item-name", {
      hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    })
    .first()
    .click();
  await page.getByRole("button", { name: `Learn ${name}` }).click();
}

async function pickFeat(page: Page, slot: string, name: string): Promise<void> {
  const card = page.locator(".feat-slot").filter({ hasText: slot });
  await card.getByRole("button", { name: "Choose" }).click();
  await page.getByPlaceholder(/Search feats/).fill(name);
  await page
    .locator(".picker-item-name", {
      hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    })
    .first()
    .click();
  await page.getByRole("button", { name: `Take ${name}` }).click();
}

async function trainClassSkills(page: Page, skills: string[]): Promise<void> {
  const card = page.locator(".skill-picker").filter({ hasText: "Class skill choices" });
  for (const skill of skills) {
    await card.locator(".skill-choice").filter({ hasText: skill }).click();
  }
}

test("first account becomes the administrator and opens Hall controls", async ({ page }) => {
  await register(page, admin, "e2e-bootstrap-token");
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible();

  await page.getByRole("link", { name: "Admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Hall controls" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Audit retention" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Server health" })).toBeVisible();
  await expect(page.getByText("Version", { exact: true }).first()).toBeVisible();
});

test("administrator updates audit retention, exports CSV, and filters the log", async ({
  page,
}) => {
  await signIn(page, admin);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Hall controls" })).toBeVisible();
  await expect(page).toHaveTitle("Admin · Runehall");

  await page.getByLabel("Keep entries for (days)").fill("30");
  await page.getByRole("button", { name: "Save retention" }).click();
  await expect(page.getByText("30-day retention")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^runehall-audit-\d{4}-\d{2}-\d{2}\.csv$/);
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  const csv = fs.readFileSync(downloadPath!, "utf8");
  expect(
    csv.startsWith("id,created_at,actor_id,actor_name,action,target_type,target_id,detail,ip\r\n")
  ).toBe(true);
  expect(csv).toContain(",auth.register,");
  expect(csv).toContain(",admin.audit_retention,");

  await page.getByPlaceholder("Filter action, e.g. auth.login").fill("auth.register");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.locator(".admin-audit-action")).toHaveText(["auth.register"]);
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(
    page.locator(".admin-audit-action").filter({ hasText: "admin.audit_retention" })
  ).toHaveCount(1);
});

test("icon-only navigation keeps accessible names", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await signIn(page, admin);
  for (const name of ["My Campaigns", "Library", "Rules", "Admin"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
});

test("GM creates a campaign and builds a character through the lazy routes", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.getByRole("button", { name: "Create campaign", exact: true }).click();

  const campaignDialog = page.getByRole("dialog", { name: "Create a campaign" });
  await expect(campaignDialog).toBeVisible();
  await campaignDialog.getByLabel("Campaign name").fill(campaignName);
  await campaignDialog.getByLabel("Premise").fill("A browser test walks into a tavern.");
  await campaignDialog.getByRole("button", { name: "Open the hall" }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+(\?tab=party)?$/);
  campaignPath = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: campaignName })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 768 });
  expect(
    await page
      .locator(".campaign-tabs")
      .evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  const inviteDialog = page.getByRole("dialog", { name: "Invite players" });
  await expect(inviteDialog).toBeVisible();
  inviteCode = await inviteDialog.locator(".invite-code-input").inputValue();
  expect(inviteCode).toMatch(/^[A-Z0-9]{7}$/);
  await expect(inviteDialog.locator(".invite-qr-art svg")).toBeVisible();
  await expect(
    inviteDialog.getByRole("button", { name: "Create a hall invite for one player" })
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inviteDialog).toBeHidden();
  await expect(page.locator(".campaign-first-run")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No heroes yet" })).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole("link", { name: "All campaigns" }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
  await page.getByRole("button", { name: "New character" }).click();

  const characterDialog = page.getByRole("dialog", { name: "Forge a new hero" });
  await expect(characterDialog).toBeVisible();
  await characterDialog.getByLabel("Character name").fill("E2E Hero");
  await characterDialog.getByLabel("Campaign").selectOption({ label: campaignName });
  await characterDialog.getByRole("button", { name: "Start building" }).click();

  await expect(page).toHaveURL(/\/characters\/[^/]+\/edit$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Hero" })).toBeVisible({
    timeout: 15_000,
  });
  const builderChecklist = page.locator(".levelup-checklist");
  await expect(builderChecklist.getByText(/required choices? remaining/)).toBeVisible();
  await builderChecklist.getByRole("button", { name: /Show details/ }).click();
  await expect(builderChecklist.getByText("Choose an ancestry.")).toBeVisible();

  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Ancestry/ })
    .click();
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Heritage/ })
    .click();
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Skills/ })
    .click();
  const heritageTraining = page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" });
  await heritageTraining.getByRole("combobox").selectOption("stealth");
  await expect(page.locator(".skill-fixed").getByText("Stealth · Trained")).toBeVisible();

  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Class/ })
    .click();
  await page.locator(".class-grid").getByRole("button", { name: /Druid/ }).click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /Animal Order/ })
    .click();
  await expect(page.getByText("Animal Companion").first()).toBeVisible();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Feats/ })
    .click();
  await expect(page.locator(".granted-feats").getByText("Animal Companion")).toBeVisible();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Spells/ })
    .click();
  await expect(
    page.locator(".spell-section").filter({ hasText: "Granted spells" }).getByText("Heal Animal")
  ).toBeVisible();
  const focusCard = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Focus spells" }) });
  await expect(focusCard.getByText("Heal Animal")).toBeVisible();
  await expect(focusCard.getByText("Granted", { exact: true })).toBeVisible();
  await expect(focusCard.getByRole("button", { name: "Remove Heal Animal" })).toHaveCount(0);

  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Equipment/ })
    .click();
  await expect(page.getByText("Starting wealth", { exact: true })).toBeVisible();
  const takeCoins = page.getByRole("button", { name: /Take .* as coins/ });
  await expect(takeCoins).toBeVisible();
  await takeCoins.click();
  await expect(page.getByRole("button", { name: /Take .* as coins/ })).toHaveCount(0);

  const levelPlanSelect = page.locator(".level-select");
  await expect(levelPlanSelect.locator("option")).toHaveCount(20);
  await expect(levelPlanSelect.locator("option").last()).toHaveText("Level 20");

  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Hero" })).toBeVisible();
  await expect(page.getByText("Initiative").first()).toBeVisible();

  await expect(page.locator(".pb-sheet-page")).toBeVisible();
  const overviewTab = page.getByRole("button", { name: "Play", exact: true });
  await expect(overviewTab).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { name: "Strikes" })).toBeVisible();
  await page.getByRole("button", { name: "Conditions", exact: true }).click();
  await expect(page.getByRole("button", { name: "Status", exact: true })).toHaveAttribute(
    "aria-current",
    "true"
  );
  // The build summary and level plan live with feats now.
  await page.getByRole("button", { name: "Feats & Features", exact: true }).click();
  await expect(page.getByText("Character plan")).toBeVisible();
  await expect(page.locator(".pb-plan-level-head").filter({ hasText: "Level 1" })).toBeVisible();
  await page.getByRole("button", { name: "Show all 20 levels" }).click();
  await expect(page.locator(".pb-plan-level-head").filter({ hasText: "Level 20" })).toBeVisible();
  await overviewTab.click();
  await expect(page.getByRole("button", { name: "Inventory", exact: true })).toBeVisible();
  // Every rollable stat in the vitals band carries a dice mark.
  await expect(
    page.getByRole("button", { name: "Roll Fortitude save" }).locator(".pb-roll-mark")
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Roll a STR check" }).locator(".pb-roll-mark")
  ).toBeVisible();
  const athleticsRow = page.locator(".pb-skill-row").filter({ hasText: "Athletics" });
  await athleticsRow.getByRole("button", { name: "Roll Athletics" }).click();
  await expect(page.getByText(/Athletics:/)).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.getByPlaceholder("Search the item database")).toBeVisible();
  await page.getByPlaceholder("Search the item database").fill("Backpack");
  const backpackRow = page.locator(".pb-item-row").filter({ hasText: "Backpack" }).first();
  await expect(backpackRow).toBeVisible({
    timeout: 15_000,
  });
  await expect(backpackRow).toContainText(/Remastered|Legacy/);
  await backpackRow.getByRole("link").click();
  const itemPreview = page.getByRole("dialog", { name: "Item" });
  await expect(itemPreview).toBeVisible();
  await expect(itemPreview.locator(".compendium-detail h2")).toContainText("Backpack");
  await expect(page).toHaveURL(/\/characters\/[^/]+$/);
  await page.keyboard.press("Escape");
  await expect(itemPreview).toBeHidden();

  await page.getByPlaceholder("Search the item database").fill("Adventurer's Pack");
  const packRow = page.locator(".pb-item-row").filter({ hasText: "Adventurer's Pack" }).first();
  await expect(packRow).toBeVisible({ timeout: 15_000 });
  await packRow.getByRole("link").click();
  await expect(itemPreview.locator(".compendium-detail h2")).toContainText("Adventurer's Pack");
  const packContents = itemPreview.locator(".item-contents");
  await expect(packContents).toContainText("Backpack");
  await expect(packContents).toContainText("Chalk");
  await expect(packContents).toContainText("×10");
  await page.keyboard.press("Escape");
  await expect(itemPreview).toBeHidden();

  const packSearchRow = page
    .locator(".pb-item-row")
    .filter({ hasText: "Adventurer's Pack" })
    .first();
  await expect(packSearchRow.getByRole("button", { name: "Buy" })).toBeEnabled();
  await packSearchRow.getByRole("button", { name: "Buy" }).click();
  await expect(page.getByText(/Bought 1× Adventurer's Pack/)).toBeVisible();
  const packInventoryRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Adventurer's Pack" })
    .first();
  await expect(packInventoryRow).toBeVisible();
  await packInventoryRow.getByRole("button", { name: "Contents" }).click();
  const kitDialog = page.getByRole("dialog", { name: "Adventurer's Pack" });
  await expect(kitDialog).toBeVisible();
  const chalkRow = kitDialog.locator(".kit-content-row").filter({ hasText: "Chalk" });
  await expect(chalkRow).toContainText("×10");
  await chalkRow.getByRole("button", { name: "Take 1" }).click();
  await expect(kitDialog.locator(".kit-content-row").filter({ hasText: "Chalk" })).toContainText(
    "×9"
  );
  await expect(
    page.locator(".pb-inventory-row").filter({ hasText: "Chalk" }).first()
  ).toBeVisible();
  await kitDialog
    .locator(".modal-foot")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(kitDialog).toBeHidden();

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByPlaceholder("Search actions").fill("Stride");
  const strideRow = page.locator(".pb-action-row").filter({ hasText: "Stride" }).first();
  await expect(strideRow).toBeVisible({ timeout: 15_000 });
  await expect(strideRow.locator(".action-cost")).toHaveText("1 action");

  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await page.getByLabel("Notes").fill("E2E sheet notes");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Edit build" }).click();
  await expect(page.getByLabel("Character name")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Back to sheet" }).click();
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
});

test("sheet keeps local edits when another save wins the revision race", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.routeWebSocket(/socket\.io/, (socket) => socket.close());

  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const characters = (await list.json()) as {
    characters: { id: string; name: string }[];
  };
  const hero = characters.characters.find((entry) => entry.name === "E2E Hero");
  expect(hero).toBeTruthy();

  await page.goto(`/characters/${hero!.id}`);
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "More sheet tools" }).click();
  await page.getByRole("menuitem", { name: "Show the math" }).click();
  const mathDialog = page.getByRole("dialog", { name: "Show the math" });
  await expect(mathDialog).toBeVisible();
  await expect(mathDialog.getByRole("heading", { name: "Vitals" })).toBeVisible();
  await expect(mathDialog.getByText("Armor Class", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mathDialog).toBeHidden();

  const before = await page.request.get(`/api/characters/${hero!.id}`);
  const record = (await before.json()).character as {
    revision: number;
    data: { details: { notes: string } };
  };
  const serverData = {
    ...record.data,
    details: { ...record.data.details, notes: "Server note" },
  };
  const serverSave = await page.request.put(`/api/characters/${hero!.id}`, {
    data: { data: serverData, expectedRevision: record.revision },
  });
  expect(serverSave.ok()).toBe(true);

  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await page.getByLabel("Notes").fill("Local note");
  await page.getByRole("button", { name: "Save details" }).click();

  const conflictDialog = page.getByRole("dialog", { name: "This sheet changed elsewhere" });
  await expect(conflictDialog).toBeVisible({ timeout: 15_000 });
  await conflictDialog.getByRole("button", { name: "Keep my changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 15_000 });

  const after = await page.request.get(`/api/characters/${hero!.id}`);
  const saved = (await after.json()).character as { data: { details: { notes: string } } };
  expect(saved.data.details.notes).toBe("Local note");
});

test("sheet item browser filters by category, subtype, and level", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const characters = (await list.json()) as {
    characters: { id: string; name: string }[];
  };
  const hero = characters.characters.find((entry) => entry.name === "E2E Hero");
  expect(hero).toBeTruthy();

  await page.goto(`/characters/${hero!.id}`);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const categories = page.getByRole("group", { name: "Item categories" });
  await categories.getByRole("button", { name: "Weapons", exact: true }).click();
  const subcategories = page.getByRole("group", { name: "Item subcategories" });
  await subcategories.getByRole("button", { name: "Martial", exact: true }).click();
  await page.getByPlaceholder("Search the item database").fill("Longsword");
  const longsword = page.locator(".pb-item-row").filter({ hasText: "Longsword" }).first();
  await expect(longsword).toBeVisible({ timeout: 15_000 });
  await expect(longsword.locator(".pb-item-name span")).toContainText("Martial weapon");

  await page.getByLabel("Item level").selectOption("16+");
  await expect(page.locator(".pb-item-row").filter({ hasText: "Longsword" })).toHaveCount(0, {
    timeout: 15_000,
  });

  await page.getByLabel("Item level").selectOption("all");
  await categories.getByRole("button", { name: "Runes", exact: true }).click();
  await page.getByPlaceholder("Search the item database").fill("Striking");
  const rune = page.locator(".pb-item-row").filter({ hasText: "Striking" }).first();
  await expect(rune).toBeVisible({ timeout: 15_000 });
  await expect(rune.locator(".pb-item-name span")).toContainText("Rune");

  await page.getByRole("button", { name: "Reset item filters" }).click();
  await expect(page.getByPlaceholder("Search the item database")).toHaveValue("");
  await expect(categories.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
});

test("GM downloads a self-contained campaign archive", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`${campaignPath}?tab=settings`);
  await expect(page.getByRole("heading", { name: "Campaign archive" })).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export with files" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.runehall\.self-contained\.json$/);
  await expect(page.getByText("Self-contained campaign archive exported.")).toBeVisible();
});

test("lazy library, compendium entry, rules, and account routes load", async ({ page }) => {
  await signIn(page, admin);
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();

  await page.getByRole("tab", { name: "Spells" }).click();
  const libraryList = page.locator(".library-list");
  await expect(libraryList.locator(".library-row").first()).toBeVisible();
  const listMetrics = await libraryList.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(listMetrics.overflowY).toBe("auto");
  expect(listMetrics.scrollHeight).toBeGreaterThan(listMetrics.clientHeight);
  await libraryList.evaluate((element) => {
    element.scrollTop = 400;
  });
  expect(await libraryList.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.getByPlaceholder(/Search spells/).fill("Fireball");
  const spellRow = page.getByRole("button", { name: /Fireball/ }).first();
  await expect(spellRow).toBeVisible();
  await spellRow.click();
  await expect(page).toHaveURL(/entry=/);
  await page.getByRole("link", { name: "Open full page" }).click();
  await expect(page).toHaveURL(/\/library\/spell\//);
  await expect(page.getByRole("heading", { name: "Fireball", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: "Back to the library" }).click();
  await expect(page).toHaveURL(/tab=spells/);
  await expect(page).toHaveURL(/q=Fireball/);
  await expect(page.getByRole("tab", { name: "Spells" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByPlaceholder(/Search spells/)).toHaveValue("Fireball");
  await expect(page.getByRole("heading", { name: "Fireball", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Domains" }).click();
  await expect(page).toHaveURL(/tab=domains/);
  await page.getByPlaceholder(/Search domains/).fill("Air");
  await page.getByRole("button", { name: /Air/ }).first().click();
  await expect(page.getByRole("heading", { name: "Air", level: 2 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Pushing Gust" })).toBeVisible();

  await page.getByRole("tab", { name: "Classes" }).click();
  await page.getByPlaceholder(/Search classes/).fill("Wizard");
  await page
    .getByRole("button", { name: /Wizard/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Wizard", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Conditions" }).click();
  await page.getByPlaceholder(/Search conditions/).fill("Frightened");
  await page
    .getByRole("button", { name: /Frightened/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Frightened", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Hazards" }).click();
  await page.getByPlaceholder(/Search hazards/).fill("Hidden Pit");
  await page
    .getByRole("button", { name: /Hidden Pit/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Hidden Pit", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Vehicles" }).click();
  await page.getByPlaceholder(/Search vehicles/).fill("Airship");
  await page
    .getByRole("button", { name: /Airship/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Airship", level: 2 })).toBeVisible();
  const vehicleDetail = page.getByRole("region", { name: "Entry detail" });
  await expect(vehicleDetail.getByText("210", { exact: true })).toBeVisible();
  // Vehicles without source prose show a derived statblock summary instead.
  await expect(vehicleDetail.getByText(/Level 12 Gargantuan vehicle/)).toBeVisible();

  await page.getByRole("tab", { name: "Familiars" }).click();
  await page.getByPlaceholder(/Search familiars/).fill("Absorb Familiar");
  await page
    .getByRole("button", { name: /Absorb Familiar/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Absorb Familiar", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Boons & Curses" }).click();
  await page.getByPlaceholder(/Search boons/).fill("Achaekek - Major Boon");
  await page
    .getByRole("button", { name: /Achaekek - Major Boon/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Achaekek - Major Boon", level: 2 })
  ).toBeVisible();

  await page.getByRole("tab", { name: "Traits" }).click();
  await page.getByPlaceholder(/Search traits/).fill("Aberration");
  await page
    .getByRole("button", { name: /Aberration/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Aberration", level: 2 })).toBeVisible();

  await page.getByRole("tab", { name: "Afflictions" }).click();
  await page.getByPlaceholder(/Search afflictions/).fill("Bog Rot");
  await page
    .getByRole("button", { name: /Bog Rot/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Bog Rot", level: 2 })).toBeVisible();
  await expect(page.getByText("DC 13 Fortitude")).toBeVisible();

  await page.getByPlaceholder(/Search afflictions/).fill("Arsenic");
  await page
    .getByRole("button", { name: /Arsenic/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Arsenic", level: 2 })).toBeVisible();
  await expect(page.locator(".spell-meta-grid strong").filter({ hasText: "Poison" })).toBeVisible();
  await expect(page.getByText("DC 18 Fortitude")).toBeVisible();
  await expect(page.getByText("3 gp", { exact: true })).toBeVisible();

  await page.goto("/rules");
  await expect(page.getByRole("heading", { name: "Rules at the table" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How Runehall works" })).toBeVisible();
  await page.getByRole("tab", { name: "How it works" }).click();
  await expect(page).toHaveURL(/tab=how/);
  await expect(
    page.getByRole("heading", {
      name: "Runehall does the arithmetic. Your table makes the decisions.",
    })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Feature map" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hotkeys and table controls" })).toBeVisible();
  await page.getByRole("tab", { name: "GM tools" }).click();
  await expect(page).toHaveURL(/tab=gm/);
  await expect(
    page.getByRole("heading", { name: "You run the table. Runehall keeps the record." })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Roles and permissions" })).toBeVisible();
  await expect(page.getByText("What the GM cannot do (by design)")).toBeVisible();
  await page.getByRole("tab", { name: "Actions" }).click();
  await expect(page).toHaveURL(/tab=actions/);
  await page.getByRole("button", { name: /^Aid/ }).click();
  await expect(page.getByRole("heading", { name: "Aid", level: 2 })).toBeVisible();
  await page.getByRole("textbox", { name: "Search actions" }).fill("Stride");
  await expect(page).toHaveURL(/[?&]q=Stride/);
  await expect(page.getByRole("heading", { name: "Stride", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Aid", level: 2 })).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search input" }).click();
  await expect(page.getByRole("textbox", { name: "Search actions" })).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]q=/);

  await page.goto("/rules?tab=conditions&q=Blinded");
  await expect(page.getByRole("tab", { name: "Conditions" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(page.getByRole("textbox", { name: "Search conditions" })).toHaveValue("Blinded");
  await expect(page.getByRole("heading", { name: "Blinded", level: 2 })).toBeVisible();

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Account and security" })).toBeVisible();
  await expect(page).toHaveTitle("Account · Runehall");
});

test("Library search keeps fast typing in sync with the URL", async ({ page }) => {
  await signIn(page, admin);
  await page.goto("/library?tab=spells");

  const search = page.getByPlaceholder(/Search spells/);
  await search.pressSequentially("Magic Missile", { delay: 5 });
  await expect(search).toHaveValue("Magic Missile");
  await expect(page).toHaveURL(/[?&]q=Magic/);

  await search.fill("");
  await expect(search).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]q=/);
});

test("Library clear search resets the local input and URL", async ({ page }) => {
  await signIn(page, admin);
  await page.goto("/library?tab=spells&q=NoSuchSpell");

  const search = page.getByPlaceholder(/Search spells/);
  await expect(search).toHaveValue("NoSuchSpell");
  await page.getByRole("button", { name: "Clear search input" }).click();
  await expect(search).toHaveValue("");
  await expect(page).not.toHaveURL(/[?&]q=/);
});

test("player imports a Pathbuilder character and joins after GM approval", async ({
  page,
  browser,
}) => {
  await register(page, importer);
  await page.goto(`/join/${inviteCode}`);
  await expect(page.getByRole("heading", { name: "How are you joining?" })).toBeVisible();

  await page.getByRole("button", { name: /Import from Pathbuilder/ }).click();
  await page
    .getByLabel("Pathbuilder JSON file")
    .setInputFiles("tests/e2e/fixtures/pathbuilder.json");
  const requestButton = page.getByRole("button", { name: "Request GM approval" });
  await expect(requestButton).toBeEnabled();
  await requestButton.click();
  await expect(
    page.getByRole("heading", { name: "Pathbuilder E2E Hero is waiting for approval." })
  ).toBeVisible({ timeout: 15_000 });

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, admin);
  await adminPage.goto(`${campaignPath}?tab=settings`);
  await expect(adminPage.getByRole("heading", { name: "Join requests" })).toBeVisible();
  await expect(adminPage.getByText("Pathbuilder E2E Hero")).toBeVisible();
  await expect(adminPage.getByText(/Imported by E2E Importer/)).toBeVisible();

  await adminPage.getByRole("button", { name: "Approve" }).click();
  await expect(adminPage.getByText(/Imported by E2E Importer/)).toHaveCount(0, {
    timeout: 15_000,
  });

  await adminPage.goto(`${campaignPath}?tab=party`);
  await expect(adminPage.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible({
    timeout: 15_000,
  });

  await page.reload();
  await expect(page.getByText(/You're already in/)).toBeVisible({ timeout: 15_000 });
  await adminContext.close();
});

test("player sees the core table without GM tools", async ({ page, browser }) => {
  await signIn(page, importer);
  await page.goto(campaignPath);
  await expect(page.getByText("Player's table")).toBeVisible();
  for (const tab of ["Table", "Party", "Journal", "Settings"]) {
    await expect(
      page.locator(".campaign-tabs").getByRole("button", { name: new RegExp(`^${tab}`) })
    ).toBeVisible();
  }

  await page.goto(campaignPath + "?tab=table");
  await expect(page.getByRole("heading", { name: "The First Step" })).toBeVisible();
  const topbarBox = await page.locator(".topbar").boundingBox();
  expect(topbarBox).toBeTruthy();
  const partyAvatar = page.locator(".vtt-party-rail .party-avatar-button").first();
  await expect(partyAvatar).toBeVisible();
  await partyAvatar.hover();
  const partyCard = page.locator(".vtt-party-rail .party-popover").first();
  await expect(partyCard).toBeVisible();
  await expect
    .poll(async () => (await partyCard.boundingBox())?.y ?? -1)
    .toBeGreaterThanOrEqual(topbarBox!.y + topbarBox!.height - 1);
  await expect(page.getByRole("button", { name: "Add token", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bestiary", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scenes", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Place token", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "My sheet", exact: true })).toBeVisible();

  const chatToggle = page
    .locator(".core-toolbar")
    .getByRole("button", { name: /^(Show|Hide) chat$/ });
  if ((await chatToggle.getAttribute("aria-expanded")) === "false") await chatToggle.click();
  await expect(chatToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".vtt-right")).toBeVisible();
  await chatToggle.click();
  await expect(chatToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".vtt-right")).toBeHidden();
  await chatToggle.click();
  await expect(page.locator(".vtt-right")).toBeVisible();

  await page.getByRole("button", { name: "Place token", exact: true }).click();
  const placeDialog = page.getByRole("dialog", { name: "Place your token" });
  await expect(placeDialog).toBeVisible();
  await expect(placeDialog.getByText("Bestiary", { exact: true })).toHaveCount(0);
  await expect(placeDialog.getByText("Pathbuilder E2E Hero")).toBeVisible();
  await expect(placeDialog.getByText("E2E Hero", { exact: true })).toHaveCount(0);
  await placeDialog
    .locator(".token-add-row")
    .filter({ hasText: "Pathbuilder E2E Hero" })
    .getByRole("button", { name: "Place", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /Pathbuilder E2E Hero, character token/ })
  ).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Place token", exact: true }).click();
  const placedDialog = page.getByRole("dialog", { name: "Place your token" });
  await expect(placedDialog).toBeVisible();
  await expect(
    placedDialog
      .locator(".token-add-row")
      .filter({ hasText: "Pathbuilder E2E Hero" })
      .getByRole("button", { name: "On scene" })
  ).toBeDisabled();
  await placedDialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "My sheet", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible();
  const dockedSheet = page.locator(".pb-sheet-overlay");
  const dockedBox = await dockedSheet.boundingBox();
  const viewportSize = page.viewportSize();
  expect(dockedBox).toBeTruthy();
  expect(viewportSize).toBeTruthy();
  expect(dockedBox!.x).toBeGreaterThan(0);
  expect(dockedBox!.width).toBeLessThan(viewportSize!.width / 2);
  expect(dockedBox!.x + dockedBox!.width).toBeLessThanOrEqual(viewportSize!.width + 1);
  await expect(page.locator(".scene-viewport")).toBeVisible();
  const mapBox = await page.locator(".scene-viewport").boundingBox();
  expect(mapBox).toBeTruthy();
  expect(mapBox!.x + mapBox!.width).toBeLessThanOrEqual(dockedBox!.x + 1);

  const expandSheet = dockedSheet.getByRole("button", { name: "Full screen", exact: true });
  await expect(expandSheet).toBeVisible();
  await expandSheet.click();
  await expect(dockedSheet).toHaveClass(/is-expanded/);
  const expandedBox = await dockedSheet.boundingBox();
  expect(expandedBox).toBeTruthy();
  expect(expandedBox!.width).toBeGreaterThanOrEqual(viewportSize!.width - 1);
  await expect(dockedSheet.locator(".pb-band")).toBeVisible();
  await expect(dockedSheet.getByRole("button", { name: "Roll Perception" })).toBeVisible();
  await dockedSheet.getByRole("button", { name: "Exit full screen", exact: true }).click();
  await expect(dockedSheet).not.toHaveClass(/is-expanded/);
  const restoredBox = await dockedSheet.boundingBox();
  expect(restoredBox).toBeTruthy();
  expect(restoredBox!.width).toBeLessThan(viewportSize!.width / 2);

  await page.getByRole("button", { name: "Feats & Features", exact: true }).click();
  const overlayFeat = page.locator(".pb-feat-row").filter({ hasText: "Toughness" });
  await expect(overlayFeat).toBeVisible();
  await overlayFeat.getByRole("link").click();
  const overlayPreview = page.getByRole("dialog", { name: "Feat" });
  await expect(overlayPreview).toBeVisible();
  await expect(overlayPreview.locator(".compendium-detail h2")).toContainText("Toughness");
  await overlayPreview.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(overlayPreview).toBeHidden();
  await expect(page.getByRole("button", { name: "Minimize sheet" })).toBeVisible();
  const closeSheet = page.getByRole("button", { name: "Close sheet" });
  await expect(closeSheet).toBeVisible();
  await closeSheet.click();
  await expect(page.getByRole("heading", { name: "The First Step" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dice tray", exact: true })).toBeVisible();
  // Starred rolls live on the map's quick-roll bar, not in a chat tab.
  await expect(page.getByRole("button", { name: "Favorites", exact: true })).toHaveCount(0);

  await page.goto(campaignPath + "?tab=party");
  await expect(page.getByRole("heading", { name: "Who's at the table?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sheet" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Level up" })).toHaveCount(0);

  await page.goto(campaignPath + "?tab=settings");
  await expect(page.getByLabel("Free Archetype variant")).toBeDisabled();
  await expect(page.getByLabel("Automatic Bonus Progression")).toBeDisabled();
  const forbiddenVariant = await page.request.patch(
    `/api/campaigns/${campaignPath.split("/").pop()}`,
    { data: { freeArchetype: true, automaticBonusProgression: true } }
  );
  expect(forbiddenVariant.status()).toBe(403);

  const characterList = await page.request.get(
    `/api/characters?campaignId=${campaignPath.split("/").pop()}`
  );
  const ownedCharacters = (await characterList.json()) as {
    characters: { id: string; name: string }[];
  };
  const gmHero = ownedCharacters.characters.find((entry) => entry.name === "E2E Hero");
  expect(gmHero).toBeTruthy();
  await page.goto(`/characters/${gmHero!.id}`);
  await expect(page.getByLabel("Current hit points")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Edit build" })).toHaveCount(0);
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await expect(page.getByText("This sheet is read-only.")).toBeVisible();
  await page.getByRole("button", { name: "Roll Perception" }).click();
  await expect(
    page.getByText("Only this character's owner or the GM can roll from this sheet.")
  ).toBeVisible();
  await expect(page.locator(".dice-roll-overlay")).toHaveCount(0);

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, admin);
  await adminPage.goto(campaignPath + "?tab=settings");
  await expect(adminPage.getByRole("heading", { name: "Members" })).toBeVisible();
  await expect(
    adminPage.locator(".member-list").getByText(importer.displayName).first()
  ).toBeVisible();

  await adminPage.goto(campaignPath + "?tab=table");
  await expect(adminPage.getByRole("button", { name: "Add token", exact: true })).toBeVisible();
  await expect(adminPage.getByRole("button", { name: "Bestiary", exact: true })).toBeVisible();
  await adminPage.getByRole("button", { name: /Pathbuilder E2E Hero, character token/ }).click();
  const adminTokenPanel = adminPage.locator(".core-token-panel");
  await expect(adminTokenPanel).toBeVisible();
  await adminTokenPanel.getByText("Token settings", { exact: true }).click();
  await adminTokenPanel.getByRole("button", { name: "Delete token" }).click();
  await adminTokenPanel.getByRole("button", { name: "Confirm delete" }).click();
  await expect(
    adminPage.getByRole("button", { name: /Pathbuilder E2E Hero, character token/ })
  ).toHaveCount(0);
  await adminContext.close();
});

test("sheet HP corrections and GM conditions stay live", async ({ page, browser }) => {
  await signIn(page, importer);
  await page.goto(`${campaignPath}?tab=party`);
  const heroCard = page.locator(".party-card").filter({ hasText: "Pathbuilder E2E Hero" });
  await expect(heroCard).toBeVisible();
  await heroCard.getByRole("link", { name: "Sheet" }).click();
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible();
  const characterId = page.url().split("/characters/")[1]?.split(/[/?#]/)[0];
  expect(characterId).toBeTruthy();

  const hpInput = page.getByLabel("Current hit points");
  await hpInput.fill("0");
  await hpInput.press("Enter");
  await page.getByRole("button", { name: "Status", exact: true }).click();
  const conditionList = page.locator(".pb-condition-list");
  await expect(conditionList.getByText("Dying", { exact: false })).toBeVisible();
  await expect(conditionList.getByText("Unconscious", { exact: false })).toBeVisible();

  await page.getByLabel("Condition name").fill("Frightened");
  await page.getByLabel("Condition value").fill("2");
  await page.locator(".pb-condition-form").getByRole("button", { name: "Add" }).click();
  await expect(conditionList.getByText("Frightened 2", { exact: false })).toBeVisible();

  await hpInput.fill("1");
  await hpInput.press("Enter");
  await expect(conditionList.getByText("Wounded 1", { exact: false })).toBeVisible();
  await expect(page.locator(".pb-save")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible();
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await expect(
    page.locator(".pb-condition-list").getByText("Wounded 1", { exact: false })
  ).toBeVisible();

  const hpBefore = await page.request.get(`/api/characters/${characterId}`);
  const hpRecord = (await hpBefore.json()) as { character: { summary: { hp: number } } };
  const expectedHp = Math.min(hpRecord.character.summary.hp, 16);
  const increaseHp = page.getByRole("button", { name: "+5", exact: true });
  for (let click = 0; click < 3; click += 1) await increaseHp.click();
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/characters/${characterId}`);
      const record = (await response.json()) as {
        character: { summary: { currentHp: number } };
      };
      return record.character.summary.currentHp;
    })
    .toBe(expectedHp);
  await expect(hpInput).toHaveValue(String(expectedHp));

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, admin);
  const sheetResponse = await adminPage.request.get(`/api/characters/${characterId}`);
  const sheet = (await sheetResponse.json()) as { character: { data: unknown } };
  const originalData = sheet.character.data;
  const withCondition = structuredClone(originalData) as {
    play: { conditions: { name: string; value: number | null; duration: number | null }[] };
  };
  withCondition.play.conditions.push({ name: "Off-Guard", value: null, duration: null });
  const addResponse = await adminPage.request.put(`/api/characters/${characterId}`, {
    data: { data: withCondition, force: true },
  });
  expect(addResponse.ok()).toBe(true);
  await expect(conditionList.getByText("Off-Guard", { exact: false })).toBeVisible({
    timeout: 15_000,
  });

  const removeResponse = await adminPage.request.put(`/api/characters/${characterId}`, {
    data: { data: originalData, force: true },
  });
  expect(removeResponse.ok()).toBe(true);
  await expect(conditionList.getByText("Off-Guard", { exact: false })).toHaveCount(0, {
    timeout: 15_000,
  });

  await adminContext.close();
});

test("players buy and grant themselves gear with a private GM chat notice", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  await page.goto(`${campaignPath}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const characters = (await list.json()) as { characters: { id: string; name: string }[] };
  const hero = characters.characters.find((entry) => entry.name === "Pathbuilder E2E Hero");
  expect(hero).toBeTruthy();

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await signIn(playerPage, importer);
  await playerPage.goto(`/characters/${hero!.id}`);
  await playerPage.getByRole("button", { name: "Inventory", exact: true }).click();
  await playerPage.getByPlaceholder("Search the item database").fill("Backpack");
  const row = playerPage.locator(".pb-item-row").filter({ hasText: "Backpack" }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.getByRole("button", { name: "Grant" })).toBeVisible();

  await row.getByRole("button", { name: "Buy" }).click();
  await expect(playerPage.getByText(/Bought 1× Backpack/)).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Grant" }).click();
  await expect(playerPage.getByText(/Granted 1× Backpack/)).toBeVisible({ timeout: 15_000 });
  await expect(
    playerPage.locator(".pb-inventory-row").filter({ hasText: "Backpack" }).first()
  ).toContainText("×3");
  await expect(
    playerPage.locator(".pb-inventory-group").filter({ hasText: "Containers" })
  ).toBeVisible();

  const notice = page
    .locator(".chat-message.is-system")
    .filter({ hasText: "Pathbuilder E2E Hero granted themselves 1× Backpack without paying." });
  await expect(notice).toBeVisible({ timeout: 15_000 });

  await playerPage.goto(`${campaignPath}?tab=table`);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });
  await expect(playerPage.locator(".chat-message.is-system")).toHaveCount(0);
  await playerContext.close();
});

test("GM awards gold to the party and an item to one hero", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const listResponse = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const list = (await listResponse.json()) as {
    characters: {
      id: string;
      name: string;
      data: {
        currency: { gp: number; sp: number; cp: number };
        equipment: { itemId: string; quantity: number }[];
      };
    }[];
  };
  const characters = list.characters;
  const beforeCp = new Map(
    characters.map((character) => [character.id, currencyToCp(character.data.currency)])
  );
  const playerHero = characters.find((character) => character.name === "Pathbuilder E2E Hero");
  expect(playerHero).toBeTruthy();
  const backpackResponse = await page.request.get(`/api/compendium/equipment?q=Backpack&limit=10`);
  const backpackItems = (await backpackResponse.json()) as {
    items: { id: string; name: string }[];
  };
  const backpack = backpackItems.items.find((item) => item.name === "Backpack");
  expect(backpack).toBeTruthy();
  const beforeBackpacks =
    playerHero!.data.equipment.find((entry) => entry.itemId === backpack!.id)?.quantity ?? 0;
  const beforeBackpacksByCharacter = new Map(
    characters.map((character) => [
      character.id,
      character.data.equipment.find((entry) => entry.itemId === backpack!.id)?.quantity ?? 0,
    ])
  );

  await page.goto(`${campaignPath}?tab=party`);
  await page.getByRole("button", { name: "Award treasure" }).click();
  const awardDialog = page.getByRole("dialog", { name: "Award treasure" });
  await expect(awardDialog).toBeVisible();
  await awardDialog.getByLabel("Gold pieces").fill("10");
  await expect(awardDialog.getByText(/split across \d+ characters/)).toBeVisible();
  await awardDialog.getByRole("button", { name: "Award", exact: true }).click();
  await expect(awardDialog).toBeHidden({ timeout: 15_000 });

  const afterGoldResponse = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const afterGold = (await afterGoldResponse.json()) as {
    characters: { id: string; data: { currency: { gp: number; sp: number; cp: number } } }[];
  };
  let gainedCp = 0;
  for (const character of afterGold.characters) {
    const gained = currencyToCp(character.data.currency) - (beforeCp.get(character.id) ?? 0);
    expect(gained).toBeGreaterThanOrEqual(0);
    gainedCp += gained;
  }
  expect(gainedCp).toBe(1000);

  await page.getByRole("button", { name: "Award treasure" }).click();
  await expect(awardDialog).toBeVisible();
  await awardDialog.getByRole("button", { name: "Item", exact: true }).click();
  await awardDialog.getByLabel("Recipient").selectOption(playerHero!.id);
  await awardDialog.getByPlaceholder("Search items to award").fill("Backpack");
  await awardDialog.locator(".award-item-row").filter({ hasText: "Backpack" }).first().click();
  await awardDialog.getByRole("button", { name: "Award", exact: true }).click();
  await expect(awardDialog).toBeHidden({ timeout: 15_000 });

  const afterItemResponse = await page.request.get(`/api/characters/${playerHero!.id}`);
  const afterItem = (await afterItemResponse.json()) as {
    character: { data: { equipment: { itemId: string; quantity: number }[] } };
  };
  const afterBackpacks =
    afterItem.character.data.equipment.find((entry) => entry.itemId === backpack!.id)?.quantity ??
    0;
  expect(afterBackpacks).toBe(beforeBackpacks + 1);

  // A single-recipient award must not touch anyone else's inventory.
  const afterItemListResponse = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const afterItemList = (await afterItemListResponse.json()) as {
    characters: {
      id: string;
      data: { equipment: { itemId: string; quantity: number }[] };
    }[];
  };
  for (const character of afterItemList.characters) {
    if (character.id === playerHero!.id) continue;
    const quantity =
      character.data.equipment.find((entry) => entry.itemId === backpack!.id)?.quantity ?? 0;
    expect(quantity).toBe(beforeBackpacksByCharacter.get(character.id) ?? 0);
  }

  const plateResponse = await page.request.get(`/api/compendium/equipment?q=Full%20Plate&limit=5`);
  const plateItems = (await plateResponse.json()) as {
    items: { id: string; name: string }[];
  };
  const fullPlate = plateItems.items.find((item) => item.name === "Full Plate");
  expect(fullPlate).toBeTruthy();
  const purchase = await page.request.post(`/api/characters/${playerHero!.id}/items`, {
    data: { itemId: fullPlate!.id, quantity: 1, mode: "buy" },
  });
  expect(purchase.status()).toBe(400);
  expect(await purchase.text()).toContain("Not enough coins");
});

test("GM starts and ends a session from the party tab", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(`${campaignPath}?tab=party`);
  await page.getByRole("button", { name: "Start session" }).click();
  await expect(page.getByText("Session 1", { exact: false }).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("Hero Points were restored to 1")).toBeVisible();

  await page.getByRole("button", { name: "End session 1" }).click();
  const dialog = page.getByRole("dialog", { name: "End session 1" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Title").fill("The Drowned Abbey");
  await dialog
    .getByLabel("Session summary")
    .fill("The party found the crown and lost the ferryman.");
  await dialog.getByRole("button", { name: "End session" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText("The Drowned Abbey")).toBeVisible();
  await expect(page.getByText("The party found the crown and lost the ferryman.")).toBeVisible();
});

test("players add and remove custom inventory items", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, importer);
  const campaignId = campaignPath.split("/").pop();
  const listResponse = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const list = (await listResponse.json()) as {
    characters: { id: string; name: string }[];
  };
  const hero = list.characters.find((character) => character.name === "Pathbuilder E2E Hero");
  expect(hero).toBeTruthy();

  await page.goto(`/characters/${hero!.id}`);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByRole("button", { name: "Add custom item" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add custom item" });
  await expect(addDialog).toBeVisible();
  await addDialog.getByLabel("Item name").fill("Family compass");
  await addDialog.getByLabel("Description").fill("A brass compass with a scratched lid.");
  await addDialog.getByRole("button", { name: "Add item" }).click();
  await expect(addDialog).toBeHidden({ timeout: 15_000 });

  const customGroup = page.locator(".pb-inventory-group").filter({ hasText: "Custom" });
  await expect(customGroup).toContainText("Family compass");
  await customGroup.getByRole("button", { name: /Family compass/ }).click();
  const viewDialog = page.getByRole("dialog", { name: "Family compass" });
  await expect(viewDialog).toContainText("A brass compass with a scratched lid.");
  await viewDialog.locator(".modal-foot").getByRole("button", { name: "Close" }).click();

  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.locator(".pb-inventory-group").filter({ hasText: "Custom" })).toContainText(
    "Family compass"
  );
  await page
    .locator(".pb-inventory-group")
    .filter({ hasText: "Custom" })
    .getByRole("button", { name: /Family compass/ })
    .click();
  const reopened = page.getByRole("dialog", { name: "Family compass" });
  await reopened.getByRole("button", { name: "Remove from inventory" }).click();
  await expect(reopened).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(".pb-inventory-group").filter({ hasText: "Custom" })).toHaveCount(0);

  await page.getByPlaceholder("Search the item database").fill("Full Plate");
  const plateRow = page.locator(".pb-item-row").filter({ hasText: "Full Plate" }).first();
  await expect(plateRow).toBeVisible({ timeout: 15_000 });
  await expect(plateRow.getByRole("button", { name: "Buy" })).toBeDisabled();
});

test("players adjust, sell, and drop inventory stacks and track afflictions", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, importer);
  const campaignId = campaignPath.split("/").pop();
  const listResponse = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const list = (await listResponse.json()) as {
    characters: { id: string; name: string }[];
  };
  const hero = list.characters.find((character) => character.name === "Pathbuilder E2E Hero");
  expect(hero).toBeTruthy();

  await page.goto(`/characters/${hero!.id}`);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByPlaceholder("Search the item database").fill("Rope");
  const searchRow = page.locator(".pb-item-row").filter({ hasText: "Rope" }).first();
  await expect(searchRow).toBeVisible({ timeout: 15_000 });
  await searchRow.getByRole("button", { name: "Buy" }).click();
  await expect(page.getByText(/Bought 1× Rope/).first()).toBeVisible({ timeout: 15_000 });

  const inventoryRow = page.locator(".pb-inventory-row").filter({ hasText: "Rope" }).first();
  await inventoryRow.getByRole("button", { name: "Increase quantity" }).click();
  await expect(inventoryRow).toContainText("×2");
  await inventoryRow.getByRole("button", { name: "Decrease quantity" }).click();
  await expect(inventoryRow).toContainText("×1");

  page.once("dialog", (dialog) => dialog.accept());
  await inventoryRow.getByRole("button", { name: "Sell", exact: true }).click();
  await expect(page.getByText(/Sold 1× Rope for/)).toBeVisible({ timeout: 15_000 });
  await expect(inventoryRow).toHaveCount(0);

  await searchRow.getByRole("button", { name: "Buy" }).click();
  await expect(page.getByText(/Bought 1× Rope/).first()).toBeVisible({ timeout: 15_000 });
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Rope" })
    .first()
    .getByRole("button", { name: "Drop", exact: true })
    .click();
  await expect(page.getByText(/Dropped 1× Rope/)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".pb-inventory-row").filter({ hasText: "Rope" })).toHaveCount(0);

  await searchRow.getByRole("button", { name: "Buy" }).click();
  await expect(page.getByText(/Bought 1× Rope/).first()).toBeVisible({ timeout: 15_000 });
  await inventoryRow.getByRole("button", { name: "Give", exact: true }).click();
  const giveDialog = page.getByRole("dialog", { name: /Give Rope/ });
  await expect(giveDialog).toBeVisible();
  const recipient = giveDialog.getByLabel("Recipient");
  await expect(recipient.locator("option")).not.toHaveCount(1);
  await recipient.selectOption({ index: 1 });
  await giveDialog.getByRole("button", { name: "Give item" }).click();
  await expect(page.getByText(/Gave 1x Rope to/)).toBeVisible({ timeout: 15_000 });
  await expect(inventoryRow).toHaveCount(0);

  await page.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("button", { name: "Add affliction" }).click();
  const afflictionDialog = page.getByRole("dialog", { name: "Add affliction" });
  await expect(afflictionDialog).toBeVisible();
  await afflictionDialog.getByRole("button", { name: "Browse compendium" }).click();
  const afflictionPicker = page.getByRole("dialog", { name: "Add from compendium" });
  await expect(afflictionPicker).toBeVisible();
  await afflictionPicker.getByLabel("Search compendium afflictions").fill("Lich Dust");
  const lichResult = afflictionPicker.locator(".picker-item").filter({ hasText: "Lich Dust" });
  await expect(lichResult).toBeVisible({ timeout: 15_000 });
  await lichResult.click();
  await expect(afflictionDialog).toBeVisible();
  await expect(afflictionDialog.getByLabel("Name")).toHaveValue("Lich Dust");
  await expect(afflictionDialog.getByLabel("Recovery DC")).toHaveValue("28");
  await afflictionDialog.getByRole("button", { name: "Add affliction" }).click();
  const lichCard = page.locator(".pb-affliction").filter({ hasText: "Lich Dust" });
  await expect(lichCard).toContainText("Stage 1/2");
  await expect(lichCard).toContainText("DC 28");
  await lichCard.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(lichCard).toHaveCount(0);

  await page.getByRole("button", { name: "Add affliction" }).click();
  await expect(afflictionDialog).toBeVisible();
  await afflictionDialog.getByLabel("Name").fill("E2E venom");
  await afflictionDialog.getByLabel("Recovery DC").fill("16");
  await afflictionDialog.getByRole("button", { name: "Add affliction" }).click();
  await expect(afflictionDialog).toBeHidden({ timeout: 15_000 });

  const afflictionCard = page.locator(".pb-affliction").filter({ hasText: "E2E venom" });
  await expect(afflictionCard).toContainText("Stage 1/3");
  await afflictionCard.getByRole("button", { name: /save/ }).click();
  await expect(page.getByText(/vs DC 16/)).toBeVisible({ timeout: 15_000 });
  if (await afflictionCard.count()) {
    await afflictionCard.getByRole("button", { name: "Remove", exact: true }).click();
  }
  await expect(page.getByText("No active afflictions.")).toBeVisible({ timeout: 15_000 });
});

test("bomb attacks consume their inventory stack", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, importer);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Bomb Test", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = ((await created.json()) as { character: { id: string } }).character;

  const search = await page.request.get(
    `/api/compendium/equipment?q=${encodeURIComponent("Alchemist's Fire (Lesser)")}&limit=10`
  );
  const bomb = ((await search.json()) as { items: { id: string; name: string }[] }).items.find(
    (item) => item.name === "Alchemist's Fire (Lesser)"
  );
  expect(bomb).toBeTruthy();

  const recordResponse = await page.request.get(`/api/characters/${character.id}`);
  const record = ((await recordResponse.json()) as { character: { data: Record<string, unknown> } })
    .character;
  const data = {
    ...record.data,
    equipment: [{ itemId: bomb!.id, quantity: 2, equipped: true, invested: false, runes: [] }],
    wealthBudgetCp: null,
  };
  const saved = await page.request.put(`/api/characters/${character.id}`, {
    data: { data, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.id}`);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const row = page.locator(".pb-weapon-row").filter({ hasText: "Alchemist's Fire (Lesser)" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator(".pb-item-title .action-cost")).toHaveText("1 action");
  await row.getByRole("button", { name: "Throw Alchemist's Fire (Lesser)" }).click();
  await expect(page.getByText(/Used 1 Alchemist's Fire \(Lesser\)/).first()).toBeVisible({
    timeout: 15_000,
  });

  const afterResponse = await page.request.get(`/api/characters/${character.id}`);
  const after = (
    (await afterResponse.json()) as {
      character: { data: { equipment: { itemId: string; quantity: number }[] } };
    }
  ).character;
  expect(after.data.equipment.find((entry) => entry.itemId === bomb!.id)?.quantity).toBe(1);
  await page.request.delete(`/api/characters/${character.id}`);
});

test("etches and detaches equipment runes from the sheet", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, importer);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Rune Lifecycle", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = ((await created.json()) as { character: { id: string } }).character;

  async function equipmentId(name: string): Promise<string> {
    const response = await page.request.get(
      `/api/compendium/equipment?q=${encodeURIComponent(name)}&limit=10`
    );
    expect(response.ok()).toBe(true);
    const payload = (await response.json()) as { items: { id: string; name: string }[] };
    const match = payload.items.find((item) => item.name === name);
    expect(match, name).toBeTruthy();
    return match!.id;
  }

  const swordId = await equipmentId("Longsword");
  const potencyId = await equipmentId("Weapon Potency (+1)");
  const flamingId = await equipmentId("Flaming");

  const recordResponse = await page.request.get(`/api/characters/${character.id}`);
  const record = ((await recordResponse.json()) as { character: { data: Record<string, unknown> } })
    .character;
  const data = {
    ...record.data,
    equipment: [
      { itemId: swordId, quantity: 1, equipped: true, invested: false, runes: [] },
      { itemId: potencyId, quantity: 1, equipped: false, invested: false, runes: [] },
      { itemId: flamingId, quantity: 1, equipped: false, invested: false, runes: [] },
    ],
    wealthBudgetCp: null,
  };
  const saved = await page.request.put(`/api/characters/${character.id}`, {
    data: { data, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.id}`);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const swordRow = page.locator(".pb-inventory-row").filter({ hasText: "Longsword" });
  await swordRow.getByRole("button", { name: "Runes for Longsword" }).click();
  const dialog = page.getByRole("dialog", { name: "Runes for Longsword" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Etch Weapon Potency (+1) onto Longsword" }).click();
  await expect(dialog.getByRole("button", { name: "Detach Weapon Potency (+1)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Etch Flaming onto Longsword" }).click();
  await expect(dialog.getByRole("button", { name: "Detach Flaming" })).toBeVisible();
  await dialog.getByRole("button", { name: "Detach Flaming" }).click();
  await expect(dialog.getByRole("button", { name: "Detach Flaming" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Etch Flaming onto Longsword" })).toBeVisible();

  const afterResponse = await page.request.get(`/api/characters/${character.id}`);
  const after = (
    (await afterResponse.json()) as {
      character: {
        data: {
          equipment: { itemId: string; quantity: number; runes?: string[] }[];
        };
      };
    }
  ).character;
  expect(after.data.equipment.find((item) => item.itemId === swordId)?.runes).toEqual([potencyId]);
  expect(after.data.equipment.find((item) => item.itemId === flamingId)?.quantity).toBe(1);
  await page.request.delete(`/api/characters/${character.id}`);
});

test("Pathbuilder JSON import creates a character from the dashboard", async ({ page }) => {
  await signIn(page, admin);
  await page.getByRole("button", { name: "Import Pathbuilder" }).click();

  const dialog = page.getByRole("dialog", { name: "Import from Pathbuilder" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel("Pathbuilder JSON file")
    .setInputFiles("tests/e2e/fixtures/pathbuilder.json");
  await expect(dialog.getByRole("button", { name: "Import character" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Import character" }).click();

  await expect(dialog.getByText("Imported Pathbuilder E2E Hero.")).toBeVisible();
  await dialog.getByRole("button", { name: "Open builder" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+\/edit$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible({
    timeout: 15_000,
  });
});

test("thaumaturge sheet exposes Fling Magic damage rolls", async ({ page }) => {
  await signIn(page, admin);
  const thaumaturge = compendiumClasses.find((entry) => entry.name === "Thaumaturge")!;
  const implementGroup = thaumaturge.choiceGroups.find((group) =>
    group.options.some((option) => option.name === "Wand")
  )!;
  const wand = implementGroup.options.find((option) => option.name === "Wand")!;
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Fling Magic" },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };

  const draft = emptyCharacterDraft("E2E Fling Magic");
  draft.classId = thaumaturge.id;
  draft.level = 9;
  draft.keyAbility = "cha";
  draft.classChoices[implementGroup.key] = [wand.id];
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Fling Magic" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const card = page.locator(".pb-class-action").filter({ hasText: "Fling Magic" });
  await expect(card).toBeVisible();
  await expect(card.locator(".action-cost")).toHaveText("2 actions");
  await expect(card.getByText("7d4 damage")).toBeVisible();
  await expect(card.getByRole("button", { name: "Roll Fling Magic 7d4 damage" })).toBeVisible();
  await expect(card.getByText(/Basic Reflex DC \d+/)).toBeVisible();

  await page.request.delete(`/api/characters/${character.character.id}`);
});

test("GM places a token, chats, rolls, and opens the scenes manager", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  expect(list.ok()).toBe(true);
  const characters = (await list.json()) as { characters: { id: string; name: string }[] };
  const hero = characters.characters.find((entry) => entry.name === "E2E Hero");
  expect(hero).toBeTruthy();
  const full = await page.request.get(`/api/characters/${hero!.id}`);
  expect(full.ok()).toBe(true);
  const record = (await full.json()) as {
    character: { data: { play: Record<string, unknown> } };
  };
  const sustained = {
    id: "sustain_e2e",
    spellId: "spell:test-sustain",
    name: "Flaming Sphere",
    rank: 2,
    duration: "sustained up to 1 minute",
  };
  const updated = await page.request.put(`/api/characters/${hero!.id}`, {
    data: {
      data: {
        ...record.character.data,
        play: { ...record.character.data.play, sustainedSpells: [sustained] },
      },
      force: true,
    },
  });
  expect(updated.ok()).toBe(true);

  await page.goto(campaignPath);
  await expect(page.getByRole("heading", { name: campaignName })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The First Step" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  const fogSize = page.getByLabel("Fog brush size");
  await expect(fogSize).toBeHidden();
  await expect(page.getByRole("button", { name: "Reveal", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.getByRole("button", { name: "Reveal", exact: true }).click();
  await expect(fogSize).toHaveValue("3");
  await page.getByRole("button", { name: "Circular fog brush" }).click();
  await expect(page.getByRole("button", { name: "Circular fog brush" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(fogSize.locator("option")).toHaveText(["15 ft", "25 ft", "35 ft", "45 ft"]);
  await fogSize.selectOption({ label: "45 ft" });
  await expect(fogSize).toHaveValue("9");
  const preview = page.getByTestId("fog-brush-preview");
  const viewport = page.locator(".scene-viewport");
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).toBeTruthy();
  await page.mouse.move(
    viewportBox!.x + viewportBox!.width * 0.5,
    viewportBox!.y + viewportBox!.height * 0.5
  );
  await expect(preview).toBeVisible();
  await expect(preview).toHaveClass(/is-circle/);
  await page.mouse.down();
  await page.mouse.up();
  await page.getByRole("button", { name: "Reveal", exact: true }).click();
  await expect(fogSize).toBeHidden();
  await page.getByRole("button", { name: "Reveal", exact: true }).click();
  await page.getByRole("button", { name: "Grid fog brush" }).click();
  await expect(fogSize).toHaveValue("5");
  await expect(fogSize.locator("option")).toHaveText(["1×1", "3×3", "5×5"]);
  await page.getByRole("button", { name: "Reveal", exact: true }).click();

  const readScene = async () => {
    const table = (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
      scenes: {
        name: string;
        revealed: string[];
        width: number;
        height: number;
        gridSize: number;
      }[];
    };
    const scene = table.scenes.find((entry) => entry.name === "The First Step");
    expect(scene).toBeTruthy();
    return scene!;
  };

  const revealedBeforeDrag = (await readScene()).revealed.length;
  await page.getByRole("button", { name: "Drag reveal" }).click();
  await expect(page.getByRole("button", { name: "Drag reveal" })).toHaveClass(/is-active/);
  await expect(fogSize).toBeHidden();
  await page.mouse.move(
    viewportBox!.x + viewportBox!.width * 0.34,
    viewportBox!.y + viewportBox!.height * 0.34
  );
  await page.mouse.down();
  await page.mouse.move(
    viewportBox!.x + viewportBox!.width * 0.46,
    viewportBox!.y + viewportBox!.height * 0.46,
    { steps: 6 }
  );
  const dragPreview = page.getByTestId("fog-drag-preview");
  await expect(dragPreview).toBeVisible();
  await page.mouse.up();
  await expect(dragPreview).toBeHidden();
  await expect
    .poll(async () => (await readScene()).revealed.length)
    .toBeGreaterThan(revealedBeforeDrag);
  await page.getByRole("button", { name: "Drag reveal" }).click();

  const sceneBeforeRevealAll = await readScene();
  const expectedAll =
    Math.ceil(sceneBeforeRevealAll.width / sceneBeforeRevealAll.gridSize) *
    Math.ceil(sceneBeforeRevealAll.height / sceneBeforeRevealAll.gridSize);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reveal all", exact: true }).click();
  await expect.poll(async () => (await readScene()).revealed.length).toBe(expectedAll);

  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const addToken = page.getByRole("dialog", { name: "Add a token" });
  await expect(addToken).toBeVisible();
  await addToken
    .locator(".token-add-row")
    .filter({ has: page.locator("strong", { hasText: /^E2E Hero$/ }) })
    .getByRole("button", { name: "Place" })
    .click();
  await expect(page.getByRole("button", { name: /E2E Hero, character token/ })).toBeVisible({
    timeout: 15_000,
  });

  const initiativeControls = page.locator(".initiative-gm-menu");
  const openCombatMenu = () =>
    initiativeControls.getByRole("button", { name: "Combat", exact: true }).click();
  const confirmDialog = async (title: string, action: string) => {
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: action, exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  await openCombatMenu();
  // The menu takes keyboard focus and supports arrow navigation.
  await expect(page.getByRole("menuitem", { name: "Start combat", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Roll initiative", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Combat controls" })).toHaveCount(0);
  await expect(
    initiativeControls.getByRole("button", { name: "Combat", exact: true })
  ).toBeFocused();
  await openCombatMenu();
  await page.getByRole("menuitem", { name: "Roll initiative", exact: true }).click();
  await expect(page.locator(".initiative-chip.is-active")).toBeVisible({ timeout: 15_000 });
  const heroInitiative = page.locator(".core-initiative-row").filter({
    has: page.locator(".initiative-name", { hasText: /^E2E Hero$/ }),
  });
  await heroInitiative.locator(".initiative-order").click();
  await expect(heroInitiative).toHaveClass(/is-active/);
  const sustainReminder = page.getByTestId("table-sustain-reminder");
  await expect(sustainReminder).toContainText("Flaming Sphere");
  await sustainReminder.getByRole("button", { name: "Sustain", exact: true }).click();
  await expect(sustainReminder).toContainText("Sustained this turn");
  await sustainReminder.getByRole("button", { name: "End sustained Flaming Sphere" }).click();
  await expect(sustainReminder).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(".action-pip")).toHaveCount(0);
  const roundBefore = Number((await page.locator(".initiative-round strong").textContent()) ?? "0");
  await expect(
    page.getByRole("button", { name: "Round " + roundBefore, exact: true })
  ).toBeVisible();
  await openCombatMenu();
  await page.getByRole("menuitem", { name: /End round/ }).click();
  await expect(page.locator(".initiative-round strong")).toHaveText(String(roundBefore + 1));

  await openCombatMenu();
  await page.getByRole("menuitem", { name: "Restart combat", exact: true }).click();
  await confirmDialog("Restart combat?", "Restart combat");
  const combatStart = page.getByRole("dialog", { name: "Start combat" });
  await expect(combatStart).toBeVisible();
  await combatStart.getByRole("button", { name: /Prompt whole party|Start combat/ }).click();
  await expect(page.locator(".combat-setup-bar")).toContainText("Combat setup");
  await page.getByRole("button", { name: "Begin combat" }).click();
  await expect(page.locator(".initiative-round strong")).toHaveText("1");
  await page.getByRole("button", { name: "Next turn", exact: true }).click();
  await expect(page.locator(".initiative-round strong")).toHaveText("2");

  const undoEndTurn = page.getByRole("button", { name: /Undo end turn · E2E Hero/ });
  await expect(undoEndTurn).toBeEnabled();
  await undoEndTurn.click();
  await confirmDialog("Undo the last end of turn?", "Undo");
  await expect(page.locator(".initiative-round strong")).toHaveText("1");

  // Cancelling the in-app confirm leaves combat running.
  await openCombatMenu();
  await page.getByRole("menuitem", { name: "End combat", exact: true }).click();
  await confirmDialog("End combat?", "Cancel");
  await expect(page.locator(".initiative-chip").first()).toBeVisible();

  await openCombatMenu();
  await page.getByRole("menuitem", { name: "End combat", exact: true }).click();
  await confirmDialog("End combat?", "End combat");
  await expect(page.locator(".initiative-chip")).toHaveCount(0);
  await expect(page.locator(".initiative-round")).toHaveCount(0);

  await page.getByRole("button", { name: /E2E Hero, character token/ }).click();
  const quickPanel = page.locator(".core-token-panel");
  await expect(quickPanel).toBeVisible();
  await expect(quickPanel.getByLabel("Current hit points")).toBeVisible();
  await quickPanel.getByRole("button", { name: "Open sheet" }).click();
  await expect(page.getByRole("heading", { name: "E2E Hero" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Minimize sheet" })).toBeVisible();
  await expect(
    page.locator(".pb-dc-control").getByRole("button", { name: "Secret" })
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Roll Perception" }).click();
  const sheetRollReveal = page.locator(".dice-roll-overlay");
  await expect(sheetRollReveal).toBeVisible();
  await expect(sheetRollReveal).toContainText("Perception");
  await expect(page.getByRole("heading", { name: "E2E Hero" })).toBeHidden();
  await expect(sheetRollReveal).toBeHidden({ timeout: 8_000 });
  await expect(page.getByRole("heading", { name: "The First Step" })).toBeVisible();

  await page.getByPlaceholder(/Message the table/).fill("E2E table hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("E2E table hello")).toBeVisible();

  await page.getByRole("button", { name: "Dice tray" }).click();
  await page.getByPlaceholder("1d20+5").fill("1d20");
  await page.getByPlaceholder("Perception").fill("E2E roll");
  await page.getByRole("button", { name: "Roll", exact: true }).click();
  const manualRollReveal = page.locator(".dice-roll-overlay");
  await expect(manualRollReveal).toBeVisible();
  await expect(manualRollReveal).toContainText("E2E roll");
  await expect(manualRollReveal).toBeHidden({ timeout: 8_000 });
  await page.getByRole("button", { name: "Table talk" }).click();
  await expect(page.locator(".chat-roll").getByText("E2E roll", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Scenes" }).click();
  const scenes = page.getByRole("dialog", { name: "Scenes" });
  await expect(scenes).toBeVisible();

  await scenes.getByRole("button", { name: "New scene" }).click();
  await expect(scenes.getByText("Map library")).toBeVisible();
  const builtinCard = scenes.getByRole("button", { name: /The Wooden Duck/ });
  await expect(builtinCard).toBeVisible();
  await builtinCard.click();
  await expect(scenes.getByLabel("Scene name")).toHaveValue("The Wooden Duck");
  await scenes.getByRole("button", { name: "Create scene" }).click();
  await expect(scenes).toBeHidden();
  await expect(page.getByRole("heading", { name: "The Wooden Duck" })).toBeVisible({
    timeout: 15_000,
  });

  const table = page.locator(".vtt");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(table).toHaveClass(/is-fullscreen/);
  await expect(page.locator("body")).toHaveClass(/table-fullscreen-active/);
  await expect(page.getByRole("button", { name: "Exit full screen", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scenes" }).click();
  await expect(scenes).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scenes).toBeHidden();
  await expect(table).toHaveClass(/is-fullscreen/);
  await page.keyboard.press("f");
  await expect(table).not.toHaveClass(/is-fullscreen/);
  await expect(page.locator("body")).not.toHaveClass(/table-fullscreen-active/);
  await expect(page.getByRole("button", { name: "Full screen", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Scenes" }).click();
  await expect(scenes).toBeVisible();
  await scenes.getByRole("button", { name: "Edit" }).first().click();
  const sceneEditor = page.getByRole("dialog", { name: /Edit/ });
  await expect(sceneEditor.getByText("Grid calibration")).toBeVisible();
  await expect(sceneEditor.getByLabel("Grid size in pixels")).toHaveValue("70");
  await page.keyboard.press("Escape");
  await expect(sceneEditor).toBeHidden();

  await page.locator("summary").filter({ hasText: "Soundtrack" }).click();
  await page.getByRole("button", { name: "Show soundtrack" }).click();
  await expect(page.getByRole("button", { name: "Upload audio" })).toBeVisible();
});

test("starred sheet rolls appear on Play and the quick-roll bar", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const characters = (await list.json()) as { characters: { id: string; name: string }[] };
  const hero = characters.characters.find((entry) => entry.name === "E2E Hero");
  expect(hero).toBeTruthy();

  await page.goto(`/characters/${hero!.id}`);
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  const athleticsRow = page.locator(".pb-skill-row").filter({ hasText: "Athletics" });
  await athleticsRow.getByRole("button", { name: "Add Athletics to favorites" }).click();
  await expect(
    athleticsRow.getByRole("button", { name: "Remove Athletics from favorites" })
  ).toHaveAttribute("aria-pressed", "true");
  const fortitudeRow = page.locator(".pb-plaque").filter({ hasText: "Fortitude" });
  await fortitudeRow.getByRole("button", { name: "Add Fortitude to favorites" }).click();
  await expect(
    fortitudeRow.getByRole("button", { name: "Remove Fortitude from favorites" })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Saved.").first()).toBeVisible({ timeout: 15_000 });
  // The Play tab gathers everything starred at the top.
  const starred = page.getByRole("region", { name: "Starred rolls" });
  await expect(starred).toContainText("Athletics");
  await expect(starred).toContainText("Fortitude");

  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  const dock = page.getByRole("region", { name: "Quick rolls" });
  await expect(dock).toContainText("Athletics");
  await expect(dock).toContainText("Fortitude");
  // Plain checks cost no actions, so their chips carry no action-cost icon.
  const athleticsChip = dock.locator(".quick-dock-item").filter({ hasText: "Athletics" });
  await expect(athleticsChip.locator(".action-cost")).toHaveCount(0);
  await athleticsChip.getByRole("button").click();

  const rollMessage = page.locator(".chat-roll").filter({ hasText: "Athletics check" });
  await expect(rollMessage).toBeVisible({ timeout: 15_000 });
  await expect(rollMessage.locator(".roll-card")).toContainText("1d20");
});

test("roll reveals are shared and queue in rolled order", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await signIn(playerPage, importer);
  await playerPage.goto(campaignPath);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Dice tray" }).click();
  await page.getByPlaceholder("1d20+5").fill("1d20");
  await page.getByPlaceholder("Perception").fill("GM queued roll");
  await page.getByRole("checkbox", { name: /Secret GM roll/i }).uncheck();

  await playerPage.getByRole("button", { name: "Dice tray" }).click();
  await playerPage.getByPlaceholder("1d20+5").fill("1d20");
  await playerPage.getByPlaceholder("Perception").fill("Player opening roll");

  await playerPage.getByRole("button", { name: "Roll", exact: true }).click();

  const gmReveal = page.locator(".dice-roll-overlay");
  await expect(gmReveal).toContainText("E2E Importer rolls");
  await expect(gmReveal).toContainText("Player opening roll");

  const playerReveal = playerPage.locator(".dice-roll-overlay");
  await expect(playerReveal).toContainText("E2E Importer rolls");
  await expect(playerReveal).toContainText("Player opening roll");

  // Fire the GM roll from the page even though the shared reveal covers the tray.
  await page.evaluate(() => {
    const tray = document.querySelector(".dice-tray");
    const rollButton = Array.from(tray?.querySelectorAll("button") ?? []).find(
      (entry) => entry.textContent?.trim() === "Roll"
    );
    rollButton?.click();
  });

  // The first reveal keeps playing, then the queued GM roll follows.
  await expect(gmReveal).toContainText("Player opening roll");
  await expect(gmReveal).toContainText("GM queued roll", { timeout: 8_000 });
  await expect(gmReveal).toContainText("E2E GM rolls");

  await expect(playerReveal).toContainText("GM queued roll", { timeout: 8_000 });
  await expect(playerReveal).toContainText("E2E GM rolls");

  await playerContext.close();
});

test("GM rolls default to secret", async ({ page, browser }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await signIn(playerPage, importer);
  await playerPage.goto(campaignPath);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Dice tray" }).click();
  const secretToggle = page.getByRole("checkbox", { name: /Secret GM roll/i });
  await expect(secretToggle).toBeChecked();
  await page.getByPlaceholder("1d20+5").fill("1d20");
  await page.getByPlaceholder("Perception").fill("Hidden GM roll");
  await page.getByRole("button", { name: "Roll", exact: true }).click();

  const gmReveal = page.locator(".dice-roll-overlay");
  await expect(gmReveal).toContainText("Hidden GM roll");
  await expect(playerPage.locator(".dice-roll-overlay")).toHaveCount(0);
  await expect(playerPage.getByText("Hidden GM roll")).toHaveCount(0);

  await page.getByRole("button", { name: "Dismiss roll" }).click();
  await expect(gmReveal).toHaveCount(0);

  await secretToggle.uncheck();
  await page.getByPlaceholder("Perception").fill("Public GM roll");
  await page.getByRole("button", { name: "Roll", exact: true }).click();
  const playerReveal = playerPage.locator(".dice-roll-overlay");
  await expect(playerReveal).toContainText("Public GM roll");
  await expect(playerReveal).toContainText("E2E GM rolls");

  await playerContext.close();
});

test("GM prompts only selected players for initiative", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const heroToken = page.getByRole("button", { name: /E2E Hero, character token/ });
  const playerToken = page.getByRole("button", { name: /Pathbuilder E2E Hero, character token/ });
  const airToken = page.locator('.scene-token[aria-label*="Air Scamp"]');
  let addedPlayer = false;
  let addedAir = false;
  const placeCharacterToken = async (name: string) => {
    await page.getByRole("button", { name: "Add token", exact: true }).click();
    const addToken = page.getByRole("dialog", { name: "Add a token" });
    await expect(addToken).toBeVisible();
    await addToken
      .locator(".token-add-row")
      .filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) })
      .getByRole("button", { name: "Place" })
      .click();
    await expect(addToken).toBeHidden();
  };
  if (!(await heroToken.count())) {
    await placeCharacterToken("E2E Hero");
    await expect(heroToken).toBeVisible({ timeout: 15_000 });
  }
  if (!(await playerToken.count())) {
    addedPlayer = true;
    await placeCharacterToken("Pathbuilder E2E Hero");
    await expect(playerToken).toBeVisible({ timeout: 15_000 });
  }
  if (!(await airToken.count())) {
    addedAir = true;
    await page.getByRole("button", { name: "Bestiary", exact: true }).click();
    await page.getByPlaceholder(/Search creatures/).fill("Air Scamp");
    const airRow = page.locator(".vtt-bestiary-row").filter({ hasText: "Air Scamp" });
    await expect(airRow).toBeVisible({ timeout: 15_000 });
    await airRow.getByRole("button", { name: "Add", exact: true }).click();
    await expect(airToken).toBeVisible({ timeout: 15_000 });
    if (await page.getByPlaceholder(/Search creatures/).isVisible()) {
      await page.getByRole("button", { name: "Bestiary", exact: true }).click();
    }
  }

  await page.getByRole("button", { name: "Start combat", exact: true }).click();
  const combatStart = page.getByRole("dialog", { name: "Start combat" });
  await expect(combatStart).toBeVisible();
  await expect(combatStart.getByText("E2E Importer")).toBeVisible();
  await expect(combatStart.getByText("E2E GM")).toBeVisible();

  await combatStart.getByRole("button", { name: "Clear" }).click();
  await combatStart
    .locator(".combat-prompt-row")
    .filter({ hasText: "E2E Importer" })
    .getByRole("checkbox")
    .check();
  await combatStart.getByRole("button", { name: "Prompt selected" }).click();
  await expect(combatStart).toBeHidden({ timeout: 15_000 });
  await expect(page.locator(".combat-setup-bar")).toContainText("Waiting for 1 initiative roll");
  await expect(page.locator(".initiative-pending")).toHaveCount(1);
  await expect(
    page.locator(".initiative-chip").filter({ hasText: "Pathbuilder E2E Hero" })
  ).toBeVisible();

  const campaignId = campaignPath.split("/").pop();
  const characterList = (await (
    await page.request.get(`/api/characters?campaignId=${campaignId}`)
  ).json()) as {
    characters: { name: string; summary: { initiative: number; perception: number } | null }[];
  };
  const playerCharacter = characterList.characters.find(
    (character) => character.name === "Pathbuilder E2E Hero"
  );
  expect(typeof playerCharacter?.summary?.initiative).toBe("number");
  const playerBonus = playerCharacter?.summary?.initiative ?? 0;

  const monsterList = (await (
    await page.request.get(`/api/compendium/monsters?q=Air%20Scamp&limit=10`)
  ).json()) as { items: { name: string; perception: number }[] };
  const airScamp = monsterList.items.find((monster) => monster.name === "Air Scamp");
  expect(airScamp).toBeTruthy();
  const airBonus = airScamp?.perception ?? 0;

  const readInitiative = async () =>
    (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
      initiative: { name: string; initiative: number; perception?: number; pending?: boolean }[];
    };

  const setup = await readInitiative();
  const pendingPlayer = setup.initiative.find((entry) => entry.name === "Pathbuilder E2E Hero");
  const autoAir = setup.initiative.find((entry) => entry.name === "Air Scamp");
  expect(pendingPlayer?.pending).toBe(true);
  expect(pendingPlayer?.perception).toBe(playerBonus);
  expect(autoAir?.pending ?? false).toBe(false);
  expect(autoAir?.perception).toBe(airBonus);
  expect(autoAir?.initiative ?? 0).toBeGreaterThanOrEqual(1 + airBonus);
  expect(autoAir?.initiative ?? 0).toBeLessThanOrEqual(20 + airBonus);

  await page.getByRole("button", { name: "Begin combat", exact: true }).click();
  await expect(page.locator(".initiative-round strong")).toHaveText("1");

  const rolled = await readInitiative();
  const rolledPlayer = rolled.initiative.find((entry) => entry.name === "Pathbuilder E2E Hero");
  expect(rolledPlayer?.pending ?? false).toBe(false);
  expect(rolledPlayer?.perception).toBe(playerBonus);
  expect(rolledPlayer?.initiative ?? 0).toBeGreaterThanOrEqual(1 + playerBonus);
  expect(rolledPlayer?.initiative ?? 0).toBeLessThanOrEqual(20 + playerBonus);

  await page
    .locator(".initiative-gm-menu")
    .getByRole("button", { name: "Combat", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "End combat", exact: true }).click();
  const endCombatDialog = page.getByRole("dialog", { name: "End combat?" });
  await endCombatDialog.getByRole("button", { name: "End combat", exact: true }).click();
  await expect(page.locator(".initiative-chip")).toHaveCount(0);

  const deleteToken = async (token: typeof airToken, name: string) => {
    await token.first().click();
    const quickPanel = page.locator(".core-token-panel");
    await expect(quickPanel).toBeVisible();
    await expect(quickPanel).toContainText(name);
    await quickPanel.getByText("Token settings", { exact: true }).click();
    await quickPanel.getByRole("button", { name: "Delete token" }).click();
    await quickPanel.getByRole("button", { name: "Confirm delete" }).click();
    await expect(token).toHaveCount(0, { timeout: 15_000 });
  };
  if (addedAir) await deleteToken(airToken, "Air Scamp");
  if (addedPlayer) await deleteToken(playerToken, "Pathbuilder E2E Hero");
});

test("prompted player initiative rolls show their dice to the table", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const playerToken = page.getByRole("button", { name: /Pathbuilder E2E Hero, character token/ });
  let addedPlayer = false;
  if (!(await playerToken.count())) {
    addedPlayer = true;
    await page.getByRole("button", { name: "Add token", exact: true }).click();
    const addToken = page.getByRole("dialog", { name: "Add a token" });
    await expect(addToken).toBeVisible();
    await addToken
      .locator(".token-add-row")
      .filter({ has: page.locator("strong", { hasText: /^Pathbuilder E2E Hero$/ }) })
      .getByRole("button", { name: "Place" })
      .click();
    await expect(addToken).toBeHidden();
    await expect(playerToken).toBeVisible({ timeout: 15_000 });
  }

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await signIn(playerPage, importer);
  await playerPage.goto(campaignPath);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Start combat", exact: true }).click();
  const combatStart = page.getByRole("dialog", { name: "Start combat" });
  await expect(combatStart).toBeVisible();
  await combatStart.getByRole("button", { name: "Clear" }).click();
  await combatStart
    .locator(".combat-prompt-row")
    .filter({ hasText: "E2E Importer" })
    .getByRole("checkbox")
    .check();
  await combatStart.getByRole("button", { name: "Prompt selected" }).click();
  await expect(combatStart).toBeHidden({ timeout: 15_000 });

  await playerPage
    .getByRole("button", { name: "Roll Pathbuilder E2E Hero", exact: true })
    .click({ timeout: 15_000 });

  // The prompted roll is a normal public roll: both tables get the dice reveal.
  const playerReveal = playerPage.locator(".dice-roll-overlay");
  await expect(playerReveal).toContainText("Initiative (Pathbuilder E2E Hero)", {
    timeout: 15_000,
  });
  await expect(playerReveal).toContainText("E2E Importer rolls");
  const gmReveal = page.locator(".dice-roll-overlay");
  await expect(gmReveal).toContainText("Initiative (Pathbuilder E2E Hero)", { timeout: 15_000 });
  await expect(gmReveal).toContainText("E2E Importer rolls");
  await page.getByRole("button", { name: "Dismiss roll" }).click();
  await expect(gmReveal).toHaveCount(0);
  await playerContext.close();

  // The last prompted roll starts round one automatically.
  await expect(page.locator(".initiative-round strong")).toHaveText("1", { timeout: 15_000 });
  await page
    .locator(".initiative-gm-menu")
    .getByRole("button", { name: "Combat", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "End combat", exact: true }).click();
  const endCombatDialog = page.getByRole("dialog", { name: "End combat?" });
  await endCombatDialog.getByRole("button", { name: "End combat", exact: true }).click();
  await expect(page.locator(".initiative-chip")).toHaveCount(0);

  if (addedPlayer) {
    await playerToken.first().click();
    const quickPanel = page.locator(".core-token-panel");
    await expect(quickPanel).toBeVisible();
    await quickPanel.getByText("Token settings", { exact: true }).click();
    await quickPanel.getByRole("button", { name: "Delete token" }).click();
    await quickPanel.getByRole("button", { name: "Confirm delete" }).click();
    await expect(playerToken).toHaveCount(0, { timeout: 15_000 });
  }
});

test("drawing tools add and erase shared map annotations", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Draw on the map (D)" }).click();
  const viewport = page.locator(".scene-viewport");
  const box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  const startX = box!.x + box!.width * 0.45;
  const startY = box!.y + box!.height * 0.52;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 40, startY + 16, { steps: 8 });
  await page.mouse.up();

  const stroke = page.locator(".scene-drawing-svg polyline");
  await expect(stroke).toHaveCount(1, { timeout: 10_000 });

  await page.getByRole("button", { name: "Erase drawings (E)" }).click();
  await page.mouse.click(startX + 20, startY + 8);
  await expect(stroke).toHaveCount(0, { timeout: 10_000 });
  await page.getByRole("button", { name: "Select and pan" }).click();
});

test("area templates place on the map and stay listed until cleared", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  await page.getByRole("button", { name: "Area", exact: true }).click();
  const bar = page.locator(".aoe-placement-bar");
  await expect(bar).toBeVisible();
  await bar.getByLabel("Area shape").selectOption("cone");
  await bar.getByLabel("Area size in feet").selectOption("30");
  await bar.getByLabel("Area duration in rounds").selectOption("2");

  const viewport = page.locator(".scene-viewport");
  const box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  const placementBox = await bar.boundingBox();
  const startX = box!.x + box!.width * 0.38;
  // The placement panel overlays the top of the map. Keep the drag below it
  // instead of assuming the panel never covers the 52% mark.
  const startY = Math.min(
    box!.y + box!.height - 50,
    Math.max(
      box!.y + box!.height * 0.52,
      (placementBox?.y ?? box!.y) + (placementBox?.height ?? 0) + 30
    )
  );
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 120, startY + 40, { steps: 8 });
  await page.mouse.up();

  const areaLabel = page.locator(".template-layer text").filter({ hasText: "Cone 30 ft." });
  await expect(areaLabel).toBeVisible({ timeout: 10_000 });
  const panel = page.locator(".aoe-active-panel");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Cone 30 ft.")).toBeVisible();
  await expect(panel.getByText("2 rd", { exact: true })).toBeVisible();

  await panel.getByRole("button", { name: "Clear area Cone 30 ft." }).click();
  await expect(panel).toBeHidden({ timeout: 10_000 });
  await expect(areaLabel).toBeHidden();
});

test("GM adds an elite monster token from the bestiary", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Bestiary", exact: true }).click();
  await expect(page.getByPlaceholder(/Search creatures/)).toBeVisible();
  await page.getByPlaceholder(/Search creatures/).fill("Goblin Warrior");
  await page.locator('select:has(option[value="elite"])').selectOption("elite");
  const row = page.locator(".vtt-bestiary-row").filter({ hasText: "Goblin Warrior (Elite)" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Open Goblin Warrior (Elite) statblock" }).click();
  const statblock = page.getByRole("dialog", { name: "Goblin Warrior (Elite)" });
  await expect(statblock).toBeVisible();
  await expect(statblock.locator(".monster-stat-grid")).toBeVisible();
  await expect(statblock.getByRole("heading", { name: "Abilities" })).toBeVisible();
  await expect(
    statblock
      .locator(".monster-attack-row")
      .filter({ hasText: "Dogslicer" })
      .locator(".action-cost")
  ).toHaveText("1 action");
  await expect(
    statblock
      .locator(".monster-abilities summary")
      .filter({ hasText: "Goblin Scuttle" })
      .locator(".action-cost")
  ).toHaveText("Reaction");
  await statblock.getByRole("button", { name: "Close" }).click();
  await expect(statblock).toBeHidden();
  await row.getByRole("button", { name: "Add" }).click();

  const monsterToken = page.locator('.scene-token[aria-label*="Goblin Warrior (Elite)"]');
  await expect(monsterToken).toBeVisible({ timeout: 15_000 });
  await monsterToken.click();
  const quickPanel = page.locator(".core-token-panel");
  await expect(quickPanel).toBeVisible();
  await expect(quickPanel).toContainText("Goblin Warrior (Elite)");
  await quickPanel.getByText("Monster statblock", { exact: true }).click();
  await expect(quickPanel.locator(".monster-stat-grid")).toBeVisible({ timeout: 15_000 });
  await expect(quickPanel.getByLabel("Armor class")).toBeVisible();
  await expect(quickPanel.getByRole("button", { name: "Add to initiative" })).toBeVisible();
  const hpField = quickPanel.getByLabel("Current hit points");
  const beforeHp = Number(await hpField.inputValue());
  await quickPanel.getByLabel("Damage amount").fill("4");
  await quickPanel.getByLabel("Damage type", { exact: true }).selectOption("fire");
  await quickPanel.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(hpField).toHaveValue(String(beforeHp - 4), { timeout: 15_000 });
});

test("GM rolls monster strikes and spells from the token panel", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  await page.getByRole("button", { name: "Bestiary", exact: true }).click();
  await page.getByPlaceholder(/Search creatures/).fill("Air Scamp");
  const row = page.locator(".vtt-bestiary-row").filter({ hasText: "Air Scamp" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Add", exact: true }).click();

  const token = page.locator('.scene-token[aria-label*="Air Scamp"]');
  await expect(token).toBeVisible({ timeout: 15_000 });
  await token.click();
  const panel = page.locator(".core-token-panel");
  const actions = panel.locator(".monster-actions");
  await expect(actions.getByText("Monster actions")).toBeVisible();
  await expect(actions.getByRole("checkbox", { name: "GM only" })).toBeChecked();
  await expect(actions.getByText("Arcane Innate Spells")).toBeVisible();
  await expect(actions.getByRole("button", { name: "Spell attack +9" })).toBeVisible();
  await expect(
    actions.locator(".monster-action-row").filter({ hasText: "Jaws" }).locator(".action-cost")
  ).toHaveText("1 action");
  await expect(
    actions
      .locator(".monster-spell-row")
      .filter({ hasText: "Gust of Wind" })
      .locator(".action-cost")
  ).toHaveText("2 actions");
  await expect(
    actions
      .locator(".monster-action-row")
      .filter({ hasText: "Sirocco Breath" })
      .locator(".action-cost")
  ).toHaveText("2 actions");

  await actions.getByRole("button", { name: "2nd", exact: true }).first().click();
  const strikeRoll = page.getByRole("dialog", { name: /Air Scamp: Jaws attack \(2nd\) roll/ });
  await expect(strikeRoll).toBeVisible();
  await expect(strikeRoll).toBeHidden({ timeout: 8_000 });

  await actions.getByRole("button", { name: "Spell attack +9" }).click();
  const spellRoll = page.getByRole("dialog", { name: /Air Scamp: Spell attack roll/ });
  await expect(spellRoll).toBeVisible();
  await expect(spellRoll).toBeHidden({ timeout: 8_000 });

  await actions.getByRole("button", { name: "2d6 bludgeoning", exact: true }).click();
  const damageRoll = page.getByRole("dialog", {
    name: /Air Scamp: Gust of Wind damage \(bludgeoning\) roll/,
  });
  await expect(damageRoll).toBeVisible();
  await expect(damageRoll).toBeHidden({ timeout: 8_000 });

  await actions.getByRole("checkbox", { name: "GM only" }).check();
  await actions.getByRole("button", { name: "+9", exact: true }).first().click();
  const secretRoll = page.getByRole("dialog", { name: /Air Scamp: Jaws attack roll/ });
  await expect(secretRoll).toBeVisible();
  await expect(secretRoll).toBeHidden({ timeout: 8_000 });
});

test("GM prepares and launches an encounter from the table", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Encounters", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Encounters" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "New encounter", exact: true }).click();
  await dialog.getByLabel("Encounter name").fill("E2E Ambush");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Encounter saved.")).toBeVisible();

  await dialog.getByPlaceholder("Search monsters…").fill("Goblin Warrior");
  const monsterRow = dialog.locator(".encounter-monster-row").filter({ hasText: "Goblin Warrior" });
  await expect(monsterRow).toBeVisible({ timeout: 15_000 });
  await monsterRow.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.locator(".encounter-roster-row")).toHaveCount(1, { timeout: 15_000 });

  const campaignId = campaignPath.split("/").pop();
  const readTable = async () =>
    (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
      tokens: { name: string }[];
      initiative: { id: string }[];
      round: number;
      turnIndex: number;
    };

  await dialog.getByRole("button", { name: "Launch", exact: true }).click();
  const launchDialog = page.getByRole("dialog", { name: /Launch E2E Ambush/ });
  await expect(launchDialog).toBeVisible();
  await launchDialog.getByRole("button", { name: "Launch encounter", exact: true }).click();
  await expect(launchDialog).toBeHidden({ timeout: 15_000 });
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  const freshTable = await readTable();
  expect(freshTable.tokens.some((token) => token.name.startsWith("Goblin Warrior"))).toBe(true);
  expect(freshTable.round).toBe(1);

  await page.getByRole("button", { name: "Encounters", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Encounter name")).toHaveValue("E2E Ambush", {
    timeout: 15_000,
  });

  await dialog.getByRole("button", { name: "Custom NPC", exact: true }).click();
  const customDialog = page.getByRole("dialog", { name: "Add a custom NPC" });
  await expect(customDialog).toBeVisible();
  await customDialog.getByLabel("Name", { exact: true }).fill("Wave Two Brute");
  await customDialog.getByLabel("Count", { exact: true }).fill("1");
  await customDialog.getByLabel("Wave").fill("2");
  await customDialog.getByLabel("HP", { exact: true }).fill("22");
  await customDialog.getByLabel("AC", { exact: true }).fill("15");
  await customDialog.getByLabel("Perception").fill("6");
  await customDialog.getByRole("button", { name: "Add to encounter", exact: true }).click();
  await expect(customDialog).toBeHidden();
  await expect(dialog.locator(".encounter-roster-row")).toHaveCount(2, { timeout: 15_000 });

  const beforeReinforce = await readTable();
  await dialog.getByRole("button", { name: "Launch", exact: true }).click();
  await expect(launchDialog).toBeVisible();
  await launchDialog.getByRole("button", { name: "Add to current order", exact: true }).click();
  await launchDialog.locator(".encounter-wave-option").filter({ hasText: "Wave 2" }).click();
  await launchDialog.getByRole("button", { name: "Launch wave", exact: true }).click();
  await expect(launchDialog).toBeHidden({ timeout: 15_000 });
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  const reinforced = await readTable();
  expect(reinforced.tokens.some((token) => token.name.startsWith("Wave Two Brute"))).toBe(true);
  expect(reinforced.round).toBe(beforeReinforce.round);
  expect(reinforced.initiative[reinforced.turnIndex]?.id).toBe(
    beforeReinforce.initiative[beforeReinforce.turnIndex]?.id
  );
  expect(reinforced.initiative.length).toBe(beforeReinforce.initiative.length + 1);

  const encountersResponse = await page.request.get(`/api/campaigns/${campaignId}/encounters`);
  const encounters = (await encountersResponse.json()) as {
    encounters: { id: string; name: string }[];
  };
  const encounter = encounters.encounters.find((entry) => entry.name === "E2E Ambush");
  if (encounter) {
    await page.request.delete(`/api/campaigns/${campaignId}/encounters/${encounter.id}`);
  }
});

test("builder completes a level-1 Fighter and reaches the sheet", async ({ page }) => {
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Fighter");

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Warrior" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Fighter/ })
    .click();

  await goToStep(page, "Abilities");
  await setBoost(page, "Ancestry boosts", ["str", "con"]);
  await setBoost(page, "Background boosts", ["str", "con"]);
  await setBoost(page, "Class boost", ["str"]);
  for (const [index, ability] of ["str", "dex", "con", "wis"].entries()) {
    await page.getByLabel(`Free boost ${index + 1}`).selectOption(ability);
  }
  await expect(page.locator(".ability-score").first()).toHaveText("18");

  await goToStep(page, "Skills");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" })
    .getByRole("combobox")
    .selectOption("stealth");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Fighter training" })
    .getByRole("combobox")
    .selectOption("athletics");
  await trainClassSkills(page, ["Acrobatics", "Medicine", "Survival"]);

  await goToStep(page, "Feats");
  await pickFeat(page, "Ancestry feat", "Haughty Obstinacy");
  await pickFeat(page, "Class feat", "Exacting Strike");
  await expect(page.locator(".feat-slot").filter({ hasText: "Ancestry feat" })).toContainText(
    "Haughty Obstinacy"
  );

  await goToStep(page, "Spells");
  await expect(page.getByText("No spellcasting preparation required.")).toBeVisible();
  await goToStep(page, "Gear");
  await page.getByRole("button", { name: /Take .* as coins/ }).click();
  await page.getByTitle("Choose portrait").click();
  const portraitDialog = page.getByRole("dialog", { name: "Choose a portrait" });
  await expect(portraitDialog).toBeVisible();

  // Upload a wide image and crop a small square from its corner, then zoom out past its edges.
  const wideImage = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#2a6";
    context.fillRect(0, 0, 800, 400);
    context.fillStyle = "#c33";
    context.fillRect(600, 0, 200, 200);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    portraitDialog.getByRole("button", { name: "Upload & crop" }).first().click(),
  ]);
  await chooser.setFiles({
    name: "wide.png",
    mimeType: "image/png",
    buffer: Buffer.from(wideImage, "base64"),
  });
  const cropBox = portraitDialog.getByRole("group", { name: /Crop area/ });
  await expect(cropBox).toBeVisible();
  await expect(portraitDialog.getByText("crop 400px")).toBeVisible();
  const stage = portraitDialog.locator(".portrait-crop-stage");
  const handle = portraitDialog.locator(".portrait-crop-handle.is-se");
  const handleBox = (await handle.boundingBox())!;
  const stageBox = (await stage.boundingBox())!;
  // Shrink from the bottom-right corner, then drag the square into the top-right corner.
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x - stageBox.width * 0.2, handleBox.y - stageBox.height * 0.4, {
    steps: 5,
  });
  await page.mouse.up();
  const smallBox = (await cropBox.boundingBox())!;
  expect(smallBox.width).toBeLessThan(stageBox.width * 0.4);
  await page.mouse.move(smallBox.x + smallBox.width / 2, smallBox.y + smallBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width + 50, stageBox.y - 50, { steps: 5 });
  await page.mouse.up();
  const cornerBox = (await cropBox.boundingBox())!;
  expect(cornerBox.x + cornerBox.width).toBeCloseTo(stageBox.x + stageBox.width, -1);
  await portraitDialog.getByRole("button", { name: "Fit whole image" }).click();
  await expect(portraitDialog.getByText("crop 800px")).toBeVisible();
  await portraitDialog.getByRole("button", { name: "Back to library" }).click();

  await portraitDialog.getByLabel("Filter portraits by ancestry").selectOption("Orc");
  await portraitDialog.getByLabel("Filter portraits by role").selectOption("divine");
  const orcPortrait = portraitDialog
    .locator(".portrait-library-card")
    .filter({ hasText: "Ancestor shaman" });
  await expect(orcPortrait).toBeVisible();
  await orcPortrait.click();
  await expect(portraitDialog).toBeHidden();
  await goToStep(page, "Review");
  await expect(page.getByRole("heading", { name: "Your hero is ready" })).toBeVisible();

  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  fighterSheetPath = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: "E2E Fighter" })).toBeVisible();
  await expect(page.getByText("Fighter").first()).toBeVisible();
});

test("legacy portrait files still load for imported characters", async ({ page }) => {
  for (const path of ["/portraits/hewitt-01.webp", "/portraits/flare-10.webp"]) {
    const response = await page.request.get(path);
    expect(response.ok(), path).toBe(true);
    expect(response.headers()["content-type"], path).toContain("image/webp");
  }
});

test("details edits surface an unsaved state and save explicitly", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(fighterSheetPath);
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  const notes = page.getByLabel("Notes");
  await notes.fill("Details regression note");
  await expect(page.locator(".pb-save")).toHaveText("Unsaved details");
  await page.getByRole("button", { name: "Save details" }).first().click();
  await expect(page.locator(".pb-save")).toHaveText("Saved", { timeout: 15_000 });

  await page.reload();
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await expect(page.getByLabel("Notes")).toHaveValue("Details regression note");
});

test("builder tracks commander tactics and prepares the daily folio", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  const expandedCampaign = `E2E Commander ${runId}`;
  const created = await page.request.post("/api/campaigns", {
    data: { name: expandedCampaign, ruleset: "expanded" },
  });
  expect(created.ok()).toBe(true);
  await openNewCharacterInCampaign(page, "E2E Commander", expandedCampaign);

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Warrior" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Commander/ })
    .click();

  await goToStep(page, "Abilities");
  await setBoost(page, "Ancestry boosts", ["str", "con"]);
  await setBoost(page, "Background boosts", ["str", "con"]);
  for (const [index, ability] of ["int", "str", "con", "wis"].entries()) {
    await page.getByLabel(`Free boost ${index + 1}`).selectOption(ability);
  }

  await goToStep(page, "Skills");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" })
    .getByRole("combobox")
    .selectOption("stealth");
  await trainClassSkills(page, ["Acrobatics", "Medicine"]);

  await goToStep(page, "Feats");
  await pickFeat(page, "Ancestry feat", "Haughty Obstinacy");
  await pickFeat(page, "Class feat", "Plant Banner");
  const tacticsCard = page.locator(".commander-tactics");
  await expect(tacticsCard).toBeVisible();
  for (const tactic of ["Alley-Oop", "Double Team", "Reload!"]) {
    await tacticsCard.getByLabel("Add tactic to folio").selectOption({ label: tactic });
  }
  await expect(tacticsCard).toContainText("3/5 folio");
  for (let index = 0; index < 3; index += 1) {
    await tacticsCard.getByRole("button", { name: "Prepare", exact: true }).first().click();
  }
  await expect(tacticsCard).toContainText("3/3 prepared");

  await goToStep(page, "Spells");
  await expect(page.getByText("No spellcasting preparation required.")).toBeVisible();
  await goToStep(page, "Gear");
  await page.getByRole("button", { name: /Take .* as coins/ }).click();
  await goToStep(page, "Review");
  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Commander" })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const prepared = page.locator(".pb-subsection").filter({ hasText: "Prepared tactics" });
  await expect(prepared).toContainText("3/3");
  await expect(prepared).toContainText("Alley-Oop");
  await expect(prepared).toContainText("Double Team");
  await expect(prepared).toContainText("Reload!");
});

test("builder tracks the Runesmith repertoire and invokes etched runes", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  const expandedCampaign = `E2E Runesmith ${runId}`;
  const created = await page.request.post("/api/campaigns", {
    data: { name: expandedCampaign, ruleset: "expanded" },
  });
  expect(created.ok()).toBe(true);
  await openNewCharacterInCampaign(page, "E2E Runesmith", expandedCampaign);

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Warrior" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Runesmith/ })
    .click();

  const runesCard = page.locator(".runesmith-runes");
  await expect(runesCard).toBeVisible();
  const repertoireSelect = runesCard.getByLabel("Add rune to repertoire");
  for (const rune of [
    "Atryl, Rune of Fire",
    "Baruiel, Rune of Hold's Bravery",
    "Camonica, Rune of Perplexity",
    "Esvadir, Rune of Whetstones",
  ]) {
    await repertoireSelect.selectOption({ label: `${rune} (level 1)` });
  }
  await expect(runesCard).toContainText("4/4 known");

  const etchSelect = runesCard.getByLabel("Etch a rune");
  await etchSelect.selectOption({ label: "Atryl, Rune of Fire" });
  await etchSelect.selectOption({ label: "Baruiel, Rune of Hold's Bravery" });
  await expect(runesCard).toContainText("2/2 etched");
  await runesCard.getByLabel("Target").nth(0).fill("Self");
  await runesCard.getByLabel("Target").nth(1).fill("My longsword");

  await goToStep(page, "Review");
  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const etched = page.locator(".pb-subsection").filter({ hasText: "Etched runes" });
  await expect(etched).toContainText("Atryl, Rune of Fire");
  await expect(etched).toContainText("My longsword");
  await etched.getByRole("button", { name: "Invoke" }).first().click();
  await expect(etched).toContainText("1/2");
  const etchedRows = etched.locator(".pb-feat-row");
  await expect(etchedRows).toHaveCount(1);
  await expect(etchedRows).toContainText("Baruiel, Rune of Hold's Bravery");
  await expect(etchedRows).not.toContainText("Atryl, Rune of Fire");

  await etched.getByRole("button", { name: "Etch rune" }).click();
  const etchDialog = page.getByRole("dialog", { name: "Etch rune" });
  await expect(etchDialog).toBeVisible();
  await etchDialog.getByRole("button", { name: "Etch Atryl, Rune of Fire" }).click();
  await expect(etchDialog).toBeHidden();
  await expect(etchedRows).toHaveCount(2);
  await expect(etched).toContainText("Atryl, Rune of Fire");

  await etchedRows
    .filter({ hasText: "Atryl, Rune of Fire" })
    .getByRole("button", { name: "Re-etch" })
    .click();
  const reEtchDialog = page.getByRole("dialog", { name: "Re-etch rune" });
  await expect(reEtchDialog).toBeVisible();
  await reEtchDialog
    .getByRole("button", { name: "Re-etch with Camonica, Rune of Perplexity" })
    .click();
  await expect(reEtchDialog).toBeHidden();
  await expect(etchedRows.filter({ hasText: "Camonica, Rune of Perplexity" })).toHaveCount(1);
  await expect(etchedRows.filter({ hasText: "Atryl, Rune of Fire" })).toHaveCount(0);
});

test("prose-only backgrounds fill their curated skill and feat grants", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const expandedCampaign = `E2E Backgrounds ${runId}`;
  const created = await page.request.post("/api/campaigns", {
    data: { name: expandedCampaign, ruleset: "expanded" },
  });
  expect(created.ok()).toBe(true);
  await openNewCharacterInCampaign(page, "E2E Backgrounds", expandedCampaign);

  await goToStep(page, "Background");
  await page.getByPlaceholder(/Search backgrounds/).fill("Beast Seeker");
  await page.locator(".selection-grid .selection-card").filter({ hasText: "Beast Seeker" }).click();
  const detail = page.locator(".selection-detail");
  await expect(detail).toContainText("Titan Wrestler");
  await expect(detail).toContainText("Legendary Beast Lore");
  await detail.getByLabel("Choose Athletics or Thievery").selectOption("athletics");
  await expect(detail.getByLabel("Choose Athletics or Thievery")).toHaveValue("athletics");
  await detail.getByLabel("Choose your starting feat").selectOption("feat:KxaYlC50zzHysJj8");
  await expect(detail.getByLabel("Choose your starting feat")).toHaveValue("feat:KxaYlC50zzHysJj8");
});

test("builder warns before replacing a class with dependent choices", async ({ page }) => {
  await signIn(page, admin);
  await page.goto(`${fighterSheetPath}/edit`);
  await page.waitForLoadState("networkidle");
  await goToStep(page, "Class");

  let dialogMessage = "";
  page.once("dialog", async (dialog) => {
    dialogMessage = dialog.message();
    await dialog.dismiss();
  });
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Ranger/ })
    .click();
  expect(dialogMessage).toContain("Change to Ranger?");
  expect(dialogMessage).toContain("class feats");

  await expect(page.locator(".class-grid .selection-card.is-selected")).toContainText("Fighter");
});

test("builder completes a level-1 Cleric with split divine-font preparation", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Cleric");

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Acolyte" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Cleric/ })
    .click();
  await page.getByRole("button", { name: "Choose deity" }).click();
  await expect(page.getByRole("button", { name: /Laws of Mortality/ })).toHaveCount(0);
  await page.getByPlaceholder(/Search deities/).fill("Abadar");
  await page
    .locator(".picker-item-name", { hasText: /^Abadar$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Follow Abadar" }).click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /Warpriest/ })
    .click();

  await goToStep(page, "Abilities");
  await setBoost(page, "Ancestry boosts", ["wis", "con"]);
  await setBoost(page, "Background boosts", ["wis", "con"]);
  for (const [index, ability] of ["wis", "dex", "con", "cha"].entries()) {
    await page.getByLabel(`Free boost ${index + 1}`).selectOption(ability);
  }

  await goToStep(page, "Skills");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" })
    .getByRole("combobox")
    .selectOption("stealth");
  await trainClassSkills(page, ["Athletics", "Medicine"]);

  await goToStep(page, "Feats");
  await pickFeat(page, "Ancestry feat", "Haughty Obstinacy");

  await goToStep(page, "Spells");
  for (const cantrip of ["Guidance", "Light", "Stabilize", "Detect Magic", "Forbidding Ward"]) {
    await page.getByRole("button", { name: "Add cantrip" }).click();
    await pickSpell(page, cantrip);
  }
  await expect(page.getByRole("button", { name: "Add cantrip" })).toBeDisabled();

  const rankOne = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 1 spell list" }) });
  await rankOne.getByRole("button", { name: "Add rank 1 spell to spell list" }).click();
  await pickSpell(page, "Bless");
  await rankOne.getByRole("button", { name: "Add rank 1 spell to spell list" }).click();
  await pickSpell(page, "Heal");

  const blessRow = rankOne.getByRole("group", { name: "Bless spell list row" });
  await blessRow.getByRole("button", { name: "Prepare Bless at rank 1" }).click();
  await blessRow.getByRole("button", { name: "Prepare Bless at rank 1" }).click();
  await expect(blessRow.getByRole("button", { name: "Prepare Bless at rank 1" })).toBeDisabled();

  const healRow = rankOne.getByRole("group", { name: "Heal spell list row" });
  for (let index = 0; index < 4; index += 1) {
    await healRow.getByRole("button", { name: "Prepare Heal at rank 1" }).click();
  }
  const preparedRankOne = page.getByTestId("prepared-rank-1");
  await expect(preparedRankOne.getByTestId("prepared-1-heal")).toContainText("Font");
  await expect(preparedRankOne.getByTestId("prepared-1-heal")).toContainText("4");
  await expect(page.getByTestId("rank-summary-1")).toContainText(
    "2 / 2 ordinary · 4 / 4 font (6 total)"
  );
  await expect(rankOne.getByText(/prepared \(includes font\)/)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Divine font" })).toHaveValue("heal");

  await goToStep(page, "Gear");
  await page.getByRole("button", { name: /Take .* as coins/ }).click();
  await goToStep(page, "Review");
  await expect(page.getByRole("heading", { name: "Your hero is ready" })).toBeVisible();

  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Cleric" })).toBeVisible();
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  await expect(page.getByRole("link", { name: /Bless/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Heal/ }).first()).toBeVisible();
  await expect(page.locator(".pb-stat-grid").getByText("Spell DC")).toBeVisible();
  const fontRow = page.locator(".pb-slot-row").filter({ hasText: "Divine font" });
  await expect(fontRow).toContainText("/ 4");
  await expect(page.locator(".pb-slot-row").filter({ hasText: "Rank 1" }).first()).toContainText(
    "/ 2"
  );
  const preparedHeal = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Prepared" })
    .filter({ hasText: "Heal" })
    .first();
  await expect(preparedHeal.getByText("Basic Fortitude save")).toBeVisible();
  await expect(preparedHeal.getByRole("button", { name: "Attack", exact: true })).toHaveCount(0);
  await expect(preparedHeal.getByRole("button", { name: /Heal 2 actions/ })).toBeVisible();
  await preparedHeal.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Heal at rank 1/)).toBeVisible({ timeout: 15_000 });
  await expect(fontRow).toContainText("3 / 4");
  await preparedHeal.getByRole("button", { name: /Heal 2 actions/ }).click();
  await expect(page.locator(".dice-roll-overlay")).toBeVisible();
  await expect(page.locator(".dice-roll-overlay")).toBeHidden({ timeout: 8_000 });
  await expect(page.locator(".pb-save")).toHaveText("Saved");
});

test("builder grants advanced domain spells for clerics", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Domain Cleric", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Domain Cleric");
  draft.level = 8;
  draft.classId = clericId;
  draft.keyAbility = "wis";
  draft.deityId = abadarId;
  draft.feats.class["2"] = domainInitiateId;
  draft.feats.class["8"] = advancedDomainId;
  draft.grantChoices["grant:cleric-domain"] = ["domain:cities"];
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}/edit`);
  await expect(page.getByRole("heading", { name: "E2E Domain Cleric" })).toBeVisible({
    timeout: 15_000,
  });
  await goToStep(page, "Class");
  const advancedDomain = page
    .locator(".choice-group")
    .filter({ hasText: "Advanced Domain: choose an advanced domain spell." });
  await expect(advancedDomain).toBeVisible();
  const savedDomain = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/characters/${character.character.id}`) &&
      response.request().method() === "PUT" &&
      response.ok(),
    { timeout: 15_000 }
  );
  await advancedDomain.getByRole("button", { name: /Cities Advanced Domain/ }).click();
  await savedDomain;

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Domain Cleric" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  await expect(page.getByText("Pulse of Civilization").first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".pb-save")).toHaveText("Saved");
});

test("builder splits animist prepared and apparition spellcasting", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  const expandedCampaign = `E2E Expanded ${runId}`;
  const created = await page.request.post("/api/campaigns", {
    data: { name: expandedCampaign, ruleset: "expanded" },
  });
  expect(created.ok()).toBe(true);
  await openNewCharacterInCampaign(page, "E2E Animist", expandedCampaign);

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Acolyte" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Animist/ })
    .click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /Liturgist/ })
    .click();

  await goToStep(page, "Abilities");
  await setBoost(page, "Ancestry boosts", ["wis", "con"]);
  await setBoost(page, "Background boosts", ["wis", "con"]);
  for (const [index, ability] of ["wis", "dex", "con", "cha"].entries()) {
    await page.getByLabel(`Free boost ${index + 1}`).selectOption(ability);
  }

  await goToStep(page, "Skills");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" })
    .getByRole("combobox")
    .selectOption("stealth");
  await page.getByLabel("Animist training skill 1").selectOption("nature");
  await trainClassSkills(page, ["Athletics", "Medicine"]);

  await goToStep(page, "Feats");
  await pickFeat(page, "Ancestry feat", "Haughty Obstinacy");

  await goToStep(page, "Spells");
  for (const cantrip of ["Guidance", "Light"]) {
    await page.getByRole("button", { name: "Add cantrip" }).click();
    await pickSpell(page, cantrip);
  }
  await expect(page.getByRole("button", { name: "Add cantrip" })).toBeDisabled();

  const rankOne = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 1 prepared list" }) });
  await rankOne.getByRole("button", { name: "Add rank 1 spell to prepared list" }).click();
  await pickSpell(page, "Bless");
  await rankOne.getByRole("button", { name: "Add rank 1 spell to prepared list" }).click();
  await pickSpell(page, "Heal");
  const blessRow = rankOne.getByRole("group", { name: "Bless prepared list row" });
  await blessRow.getByRole("button", { name: "Prepare Bless at rank 1" }).click();
  await expect(blessRow.getByRole("button", { name: "Prepare Bless at rank 1" })).toBeDisabled();

  const apparitionSelect = page.getByLabel("Apparition to attune");
  await apparitionSelect.selectOption({ label: "Witness to Ancient Battles" });
  await expect(page.getByText("1 / 2 attuned")).toBeVisible({ timeout: 15_000 });
  await apparitionSelect.selectOption({ label: "Steward of Stone and Fire" });
  await expect(page.getByText("2 / 2 attuned")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Embodiment of Battle/).first()).toBeVisible();

  await goToStep(page, "Gear");
  await page.getByRole("button", { name: /Take .* as coins/ }).click();
  await goToStep(page, "Review");
  await expect(page.getByRole("heading", { name: "Your hero is ready" })).toBeVisible();

  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Animist" })).toBeVisible();
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  await expect(page.getByTestId("attuned-apparitions")).toContainText("Witness to Ancient Battles");
  await expect(page.getByTestId("attuned-apparitions")).toContainText("Steward of Stone and Fire");
  await expect(page.getByRole("link", { name: /Shield/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Sure Strike/ }).first()).toBeVisible();

  const preparedSlot = page.locator(".pb-slot-row").filter({ hasText: "Rank 1" }).first();
  const apparitionSlot = page.locator(".pb-slot-row").filter({ hasText: "Apparition rank 1" });
  await expect(preparedSlot).toContainText("1 / 1");
  await expect(apparitionSlot).toContainText("1 / 1");

  const sureStrike = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Apparition" })
    .filter({ hasText: "Sure Strike" })
    .first();
  await sureStrike.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Sure Strike at rank 1/)).toBeVisible({ timeout: 15_000 });
  await expect(apparitionSlot).toContainText("0 / 1");
  await expect(preparedSlot).toContainText("1 / 1");
  await expect(page.locator(".pb-save")).toHaveText("Saved");
});

test("builder learns a spontaneous spell at more than one rank", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Ranked Sorcerer", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Ranked Sorcerer");
  draft.level = 11;
  draft.classId = sorcererId;
  draft.keyAbility = "cha";
  draft.spells.tradition = "primal";
  draft.classChoices["cf:2goYo6VNbwC6aKF1:sorcerer-bloodline"] = [elementBloodlineId];
  draft.spells.known = [fireballId];
  draft.spells.knownRanks = { [fireballId]: [3, 5] };
  draft.equipment.push({
    itemId: scroll3Id,
    quantity: 1,
    equipped: false,
    invested: false,
    runes: [],
  });
  draft.equipment.push({
    itemId: wand3Id,
    quantity: 1,
    equipped: true,
    invested: false,
    runes: [],
  });
  draft.equipment.push({
    itemId: lightningWandId,
    quantity: 1,
    equipped: true,
    invested: false,
    runes: [],
  });
  draft.equipment.push({
    itemId: wideningWandId,
    quantity: 1,
    equipped: true,
    invested: false,
    runes: [],
  });
  draft.equipment.push({
    itemId: healingStaffId,
    quantity: 1,
    equipped: true,
    invested: false,
    runes: [],
  });
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}/edit`);
  await expect(page.getByRole("heading", { name: "E2E Ranked Sorcerer" })).toBeVisible({
    timeout: 15_000,
  });
  await goToStep(page, "Spells");

  const rankThree = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 3 repertoire" }) });
  const rankFive = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 5 repertoire" }) });
  await expect(rankThree.getByText("Fireball")).toBeVisible();
  await expect(rankFive.getByText("Fireball")).toBeVisible();

  await rankFive.getByRole("button", { name: "Add rank 5 spell to repertoire" }).click();
  await pickSpell(page, "Fear");
  await expect(rankFive.getByText("Fear")).toBeVisible();
  await expect(rankFive.getByText("base rank 1")).toBeVisible();

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Ranked Sorcerer" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const fireball = page.locator(".pb-spell-row").filter({ hasText: "Fireball" }).first();
  await expect(fireball.locator(".action-cost")).toHaveText("2 actions");
  await expect(fireball.getByText("Basic Reflex save")).toBeVisible();
  await expect(fireball.getByRole("button", { name: "Attack", exact: true })).toHaveCount(0);
  const rankChoices = fireball.locator("select");
  await expect(rankChoices.locator('option[value="3:slot"]')).toHaveCount(1);
  await expect(rankChoices.locator('option[value="5:slot"]')).toHaveCount(1);
  await expect(rankChoices.locator('option[value="4:slot:3"]')).toHaveCount(1);
  await expect(rankChoices.locator('option[value="6:slot:3"]')).toHaveCount(1);
  await expect(rankChoices.locator('option[value="6:slot:5"]')).toHaveCount(1);
  await rankChoices.selectOption("4:slot:3");
  await fireball.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Fireball at rank 3 using a rank 4 slot/)).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const scrollRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Scroll of 3rd-rank Spell" });
  await expect(scrollRow).toBeVisible();
  await scrollRow.getByRole("button", { name: /Cast spell from/ }).click();
  await page.getByPlaceholder(/Search spells/).fill("Fireball");
  await page
    .locator(".picker-item-name", { hasText: /^Fireball$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Cast from scroll" }).click();
  await expect(page.getByText(/Cast Fireball from a scroll at rank 3/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(scrollRow).toBeHidden({ timeout: 15_000 });
  const wandRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Magic Wand (3rd-Rank Spell)" });
  await expect(wandRow).toBeVisible();
  await wandRow.getByRole("button", { name: /Cast spell from/ }).click();
  await page.getByPlaceholder(/Search spells/).fill("Fireball");
  await page
    .locator(".picker-item-name", { hasText: /^Fireball$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Cast from wand" }).click();
  await expect(page.getByText(/Cast Fireball from a magic wand at rank 3/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(wandRow.getByRole("button", { name: /used today/i })).toBeDisabled();
  const fixedWandRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Wand of Crackling Lightning (3rd-Rank Spell)" });
  await expect(fixedWandRow).toBeVisible();
  await fixedWandRow.getByRole("button", { name: /Cast Lightning Bolt from/ }).click();
  await expect(page.getByText(/Cast Lightning Bolt from a magic wand at rank 3/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(fixedWandRow.getByRole("button", { name: /used today/i })).toBeDisabled();
  const flexibleWandRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Wand of Widening (1st-Rank Spell)" });
  await expect(flexibleWandRow).toBeVisible();
  await flexibleWandRow.getByRole("button", { name: /Cast spell from/ }).click();
  await page.getByPlaceholder(/Search spells/).fill("Grease");
  await page
    .locator(".picker-item-name", { hasText: /^Grease$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Cast from wand" }).click();
  await expect(
    page.getByText(/Cast Grease from Wand of Widening \(1st-Rank Spell\) at rank 1/)
  ).toBeVisible({ timeout: 15_000 });
  await expect(flexibleWandRow.getByRole("button", { name: /used today/i })).toBeDisabled();
  // Grease has no structured area in the compendium, so the sheet opens the
  // cast-result dialog instead of map placement.
  const greaseResult = page.getByRole("dialog", { name: "Grease", exact: true });
  await expect(greaseResult).toContainText("Cast from Wand of Widening (1st-Rank Spell) at rank 1");
  await greaseResult.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  const staffRow = page.locator(".pb-inventory-row").filter({ hasText: "Staff of Healing" });
  await expect(staffRow).toBeVisible();
  await staffRow.getByRole("button", { name: "View Staff of Healing effects" }).click();
  const staffEffects = page.getByRole("dialog", { name: "Staff of Healing effects" });
  await expect(staffEffects).toContainText("+1 item bonus to the Hit Points");
  await page.keyboard.press("Escape");
  await expect(staffEffects).toBeHidden();
  await staffRow.getByRole("button", { name: "Charge Staff of Healing" }).click();
  await page.getByRole("button", { name: "Prepare Staff of Healing for today" }).click();
  await expect(page.getByText(/Prepared Staff of Healing with 6 charges/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(staffRow).toContainText("6 / 6 charges");
  await staffRow.getByRole("button", { name: "Cast spell from Staff of Healing" }).click();
  await page.getByRole("button", { name: /^Heal · 1 charge$/ }).click();
  await expect(page.getByText(/Cast Heal from Staff of Healing using 1 charge/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(staffRow).toContainText("5 / 6 charges");
  const staffCastResult = page.getByRole("dialog", { name: "Heal", exact: true });
  await expect(staffCastResult).toContainText("Cast from Staff of Healing at rank 1");
  await staffCastResult.getByRole("button", { name: /Heal 2 actions/ }).click();
  await expect(page.locator(".dice-roll-overlay")).toBeVisible();
  await expect(page.locator(".dice-roll-overlay")).toBeHidden({ timeout: 8_000 });
  await staffCastResult.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await staffRow.getByRole("button", { name: "Cast spell from Staff of Healing" }).click();
  await page.getByRole("button", { name: "Cast Heal using a rank 1 slot" }).click();
  await expect(
    page.getByText(/Cast Heal from Staff of Healing using a rank 1 spell slot and 1 staff charge/)
  ).toBeVisible({ timeout: 15_000 });
  await expect(staffRow).toContainText("4 / 6 charges");
  await expect(staffCastResult).toContainText("Cast from Staff of Healing at rank 1");
  await staffCastResult.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".pb-save")).toHaveText("Saved");

  await page.reload();
  await expect(page.getByRole("heading", { name: "E2E Ranked Sorcerer" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const savedWandRow = page
    .locator(".pb-inventory-row")
    .filter({ hasText: "Magic Wand (3rd-Rank Spell)" });
  await expect(savedWandRow.getByRole("button", { name: /used today/i })).toBeDisabled();
});

test("casting an area spell prompts map placement and lists the effect", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, admin);
  await page.goto(campaignPath);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  const picker = page.getByLabel("Character for My sheet");
  if (await picker.count()) {
    await picker.selectOption({ label: "E2E Ranked Sorcerer" });
  }
  await page.getByRole("button", { name: "My sheet" }).click();
  const sheet = page.locator(".pb-sheet-overlay");
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByText("E2E Ranked Sorcerer").first()).toBeVisible({
    timeout: 15_000,
  });
  await sheet.getByRole("button", { name: "Spells", exact: true }).click();
  const fireball = sheet.locator(".pb-spell-row").filter({ hasText: "Fireball" }).first();
  await expect(fireball).toBeVisible({ timeout: 15_000 });
  await fireball.getByRole("button", { name: "Cast", exact: true }).click();

  const prompt = page.getByRole("dialog", { name: "Place area on the map?" });
  await expect(prompt).toBeVisible({ timeout: 15_000 });
  await expect(prompt).toContainText("instantaneous");
  await expect(prompt.getByRole("button", { name: "Skip" })).toBeVisible();
  await prompt.getByRole("button", { name: "Place area" }).click();

  const bar = page.locator(".aoe-placement-bar");
  await expect(bar).toBeVisible({ timeout: 15_000 });
  await expect(bar).toContainText("Fireball");
  await expect(bar).toContainText("20 ft.");
  await expect(sheet).toBeHidden();

  const viewport = page.locator(".scene-viewport");
  const box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  const startX = box!.x + box!.width * 0.46;
  const startY = box!.y + box!.height * 0.48;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 80, startY + 20, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator(".template-layer text").filter({ hasText: "Fireball" })).toBeVisible({
    timeout: 10_000,
  });
  const panel = page.locator(".aoe-active-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Fireball");
  await expect(panel.getByText("1 rd", { exact: true })).toBeVisible();
  await expect(panel.getByText(/Reflex DC|damage/)).toBeVisible();

  await panel.getByRole("button", { name: "Resolve area Fireball" }).click();
  const resolve = page.getByRole("dialog", { name: "Resolve Fireball" });
  await expect(resolve).toContainText(/\d+d6/);
  await resolve.getByRole("button", { name: "Roll damage" }).click();
  await expect(resolve.locator(".aoe-resolve-total")).toBeVisible();
  await resolve.getByRole("button", { name: "Roll Reflex", exact: true }).click();
  const saveReveal = page.locator(".dice-roll-overlay");
  await expect(saveReveal).toBeVisible();
  await expect(saveReveal).toBeHidden({ timeout: 8_000 });
  await expect(resolve.locator(".aoe-resolve-save")).toContainText("Reflex");
  await resolve.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(resolve).toBeHidden();

  await panel.getByRole("button", { name: "Clear area Fireball" }).click();
  await expect(panel).toBeHidden({ timeout: 10_000 });
});

test("sheet casts psychic psi cantrip amps with focus", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const expandedCampaign = `E2E Psychic ${runId}`;
  const createdCampaign = await page.request.post("/api/campaigns", {
    data: { name: expandedCampaign, ruleset: "expanded" },
  });
  expect(createdCampaign.ok()).toBe(true);
  const campaignId = (await createdCampaign.json()) as { campaign: { id: string } };
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Psychic", campaignId: campaignId.campaign.id },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Psychic");
  draft.level = 1;
  draft.classId = psychicId;
  draft.keyAbility = "int";
  draft.play.focusPoints = 2;
  draft.classChoices["cf:0fv6NVMZZ0peGL9e:psychic-conscious-mind"] = ["cf:1rlBo3LcwIuPDCvz"];
  draft.classChoices["cf:79ZetrRF6S01P4Vf:psychic-subconscious-mind"] = ["cf:Qrhw4SILfT8YNQgB"];
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}/edit`);
  await expect(page.getByRole("heading", { name: "E2E Psychic" })).toBeVisible({
    timeout: 15_000,
  });
  await goToStep(page, "Spells");
  await expect(page.getByRole("heading", { name: "Psi amps" })).toBeVisible();
  await expect(
    page.locator(".spell-section").filter({ has: page.getByRole("heading", { name: "Psi amps" }) })
  ).toContainText("Telekinetic Projectile");

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Psychic" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const projectile = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Telekinetic Projectile" })
    .first();
  await expect(projectile.getByText(/Amp \(1 Focus\):/)).toBeVisible();
  await expect(projectile.getByRole("button", { name: "Attack", exact: true })).toBeVisible();
  await expect(projectile.getByRole("button", { name: /Damage 2d6 untyped/ })).toBeVisible();
  const focusRow = page.locator(".pb-slot-row").filter({ hasText: "Focus" });
  await expect(focusRow).toContainText("2 / 2");
  const rankChoice = projectile.locator("select");
  await expect(rankChoice.locator("option")).toHaveText([
    "Rank 1 · cantrip",
    "Rank 1 · Amp (1 Focus)",
  ]);
  await rankChoice.selectOption("1:amp");
  await projectile.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Telekinetic Projectile at rank 1 · amped/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(focusRow).toContainText("1 / 2");
  await expect(page.locator(".pb-save")).toHaveText("Saved");
});

test("sheet offers the weapon Strike for a spell that uses one", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Strike Caster" },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Strike Caster");
  draft.level = 9;
  draft.classId = fighterId;
  draft.keyAbility = "str";
  draft.spells.focus = [pulverizingWakeId];
  draft.equipment.push({
    itemId: longswordId,
    quantity: 1,
    equipped: true,
    invested: false,
    runes: [],
  });
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Strike Caster" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const row = page.locator(".pb-spell-row").filter({ hasText: "Pulverizing Wake" }).first();
  await expect(row).toBeVisible();
  await expect(row).toContainText("Basic Fortitude save");
  await expect(row.getByRole("button", { name: "Attack", exact: true })).toHaveCount(0);
  const strike = row.getByRole("button", { name: /Strike \+\d+/ });
  await expect(strike).toBeVisible();
  await strike.click();
  await expect(page.locator(".dice-roll-overlay")).toBeVisible();
  await expect(page.locator(".dice-roll-overlay")).toBeHidden({ timeout: 8_000 });
});

test("sheet tracks rituals and innate spells", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  expect(list.ok()).toBe(true);
  const characters = (await list.json()) as {
    characters: { id: string; name: string }[];
  };
  const cleric = characters.characters.find((entry) => entry.name === "E2E Cleric");
  expect(cleric).toBeTruthy();
  const full = await page.request.get(`/api/characters/${cleric!.id}`);
  expect(full.ok()).toBe(true);
  const record = (await full.json()) as { character: { data: Record<string, unknown> } };
  const draft = structuredClone(record.character.data) as {
    spells: {
      rituals: string[];
      innate: string[];
      innateUsed: Record<string, number>;
      innateMax: Record<string, number>;
    };
  };
  draft.spells.rituals = ["spell:joEruBVz31Uxczzq", "spell:kqhPt9344UkcGVYO"];
  draft.spells.innate = ["spell:gpzpAAAJ1Lza2JVl", "spell:TFitdEOpQC4SzKQQ"];
  draft.spells.innateUsed = {};
  draft.spells.innateMax = { "spell:TFitdEOpQC4SzKQQ": 2 };
  const saved = await page.request.put(`/api/characters/${cleric!.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${cleric!.id}`);
  await expect(page.getByRole("heading", { name: "E2E Cleric" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const ritualRow = page.locator(".pb-spell-row").filter({ hasText: "Angelic Messenger" });
  await expect(ritualRow).toBeVisible();
  await expect(ritualRow).toContainText("Rituals");
  await ritualRow.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name: "Angelic Messenger" })).toBeVisible();
  await expect(page.getByText("Religion (expert; you must be an angel)").first()).toBeVisible();
  await page.getByLabel(/Primary check/).selectOption("religion");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pb-save")).toHaveText("Saved");
  await ritualRow.getByRole("button", { name: "Details" }).click();
  await expect(page.getByLabel(/Primary check/)).toHaveValue("religion");
  await page.keyboard.press("Escape");

  const resurrectRow = page.locator(".pb-spell-row").filter({ hasText: "Resurrect" });
  await expect(resurrectRow).toBeVisible();
  await resurrectRow.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name: "Resurrect" })).toBeVisible();
  await expect(page.getByText("Religion (expert)").first()).toBeVisible();
  const secondary = page
    .locator("p")
    .filter({ hasText: /Secondary casters/ })
    .first();
  await expect(secondary).toContainText("2");
  await expect(secondary).toContainText("Medicine, Society");
  await page.keyboard.press("Escape");
  const innateRow = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Detect Magic" })
    .filter({ hasText: "Innate" });
  await expect(innateRow).toBeVisible();
  await expect(innateRow).toContainText("Innate");
  await expect(innateRow).toContainText("At will");
  const runicWeaponRow = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Runic Weapon" })
    .filter({ hasText: "Innate" });
  await expect(runicWeaponRow).toBeVisible();
  await expect(runicWeaponRow).toContainText("2 left");
  await runicWeaponRow.getByRole("button", { name: "Cast" }).click();
  await expect(runicWeaponRow).toContainText("1 left", { timeout: 15_000 });
});

test("builder completes a level-1 Wizard using granted curriculum spells", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Wizard");

  await goToStep(page, "Ancestry");
  await page.locator(".ancestry-grid .selection-card").filter({ hasText: "Human" }).first().click();
  await goToStep(page, "Heritage");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Skilled Human" })
    .click();
  await goToStep(page, "Background");
  await page
    .locator(".selection-grid .selection-card")
    .filter({ hasText: "Acolyte" })
    .first()
    .click();
  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Wizard/ })
    .click();

  const schoolGroup = page.locator(".choice-group").filter({
    has: page.getByRole("heading", { name: "Select an arcane school." }),
  });
  // Core campaigns only list core schools.
  await expect(schoolGroup.getByRole("button", { name: /Red Mantis Magic School/ })).toHaveCount(0);
  await schoolGroup.getByRole("button", { name: /School of Battle Magic/ }).click();
  const thesisGroup = page.locator(".choice-group").filter({
    has: page.getByRole("heading", { name: "Select an arcane thesis." }),
  });
  await thesisGroup.getByRole("button", { name: /Spell Blending/ }).click();

  await goToStep(page, "Abilities");
  await setBoost(page, "Ancestry boosts", ["int", "con"]);
  await setBoost(page, "Background boosts", ["int", "con"]);
  for (const [index, ability] of ["int", "dex", "con", "wis"].entries()) {
    await page.getByLabel(`Free boost ${index + 1}`).selectOption(ability);
  }

  await goToStep(page, "Skills");
  await page
    .locator(".skill-picker")
    .filter({ hasText: "Skilled Human training" })
    .getByRole("combobox")
    .selectOption("stealth");
  await trainClassSkills(page, [
    "Athletics",
    "Acrobatics",
    "Medicine",
    "Nature",
    "Diplomacy",
    "Society",
  ]);

  await goToStep(page, "Feats");
  await pickFeat(page, "Ancestry feat", "Haughty Obstinacy");

  await goToStep(page, "Spells");
  const cantripsCard = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Cantrips", exact: true }) });
  await expect(cantripsCard.getByText("Shield", { exact: true })).toBeVisible();
  // Only one curriculum cantrip is added at 1st level; the school's other
  // cantrip remains available in the curriculum picker.
  const curriculumCard = page.locator(".spell-section").filter({
    has: page.getByRole("heading", { name: "School curriculum" }),
  });
  await expect(
    curriculumCard.getByRole("button", { name: "Telekinetic Projectile", exact: true })
  ).toHaveAttribute("aria-pressed", "false");

  const rankOne = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 1 spellbook" }) });
  await expect(rankOne.getByText("Force Barrage", { exact: true })).toBeVisible();
  await expect(rankOne.getByText("Breathe Fire", { exact: true })).toBeVisible();

  await expect(page.getByTestId("spellbook-budget")).toContainText(
    /Free picks: 0 \/ 10 cantrips, 0 \/ 5 ranked spells/
  );

  // A granted curriculum spell cannot be added again from the picker.
  await rankOne.getByRole("button", { name: "Add rank 1 spell to spellbook" }).click();
  await page.getByPlaceholder(/Search spells/).fill("Force Barrage");
  await expect(page.locator(".picker-item-name", { hasText: /^Force Barrage$/ })).toHaveCount(0);
  await expect(page.getByText(/hidden because already granted or selected/)).toBeVisible();
  await page.keyboard.press("Escape");

  const builderBarrageRow = rankOne.getByRole("group", { name: "Force Barrage spellbook row" });
  await builderBarrageRow.getByRole("button", { name: "Prepare Force Barrage at rank 1" }).click();
  await expect(page.getByTestId("rank-summary-1")).toContainText("1 / 3 prepared");
  await expect(page.getByTestId("rank-summary-1")).toContainText("1 curriculum slot");

  await goToStep(page, "Gear");
  await page.getByRole("button", { name: /Take .* as coins/ }).click();
  await goToStep(page, "Review");
  await expect(page.getByRole("heading", { name: "Your hero is ready" })).toBeVisible();

  await page.getByRole("link", { name: "Open character sheet" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "E2E Wizard" })).toBeVisible();
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  await expect(page.getByRole("link", { name: /Force Barrage/ })).toBeVisible();
  await page.getByRole("button", { name: "Learn spell" }).click();
  // Only the option list scrolls; the whole picker body must stay put so the
  // detail pane stays visible while browsing.
  const pickerBody = page.locator(".picker-modal-body");
  const pickerList = page.locator(".picker-modal-body .picker-scroll");
  await expect
    .poll(() => pickerList.evaluate((el) => el.scrollHeight > el.clientHeight + 1))
    .toBe(true);
  expect(await pickerBody.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
  await page.getByPlaceholder(/Search spells/).fill("Grease");
  await page
    .locator(".picker-item-name", { hasText: /^Grease$/ })
    .first()
    .click();
  await page.getByRole("button", { name: /Learn for 1 gp · DC 15/ }).click();
  await expect(page.getByText(/Learned Grease for 1 gp/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: /Grease/ }).first()).toBeVisible();

  await page.getByRole("button", { name: "More sheet tools" }).click();
  await page.getByRole("menuitem", { name: "Long rest" }).click();
  const restDialog = page.getByRole("dialog", { name: "Take a long rest" });
  await expect(restDialog).toBeVisible();
  await restDialog.getByRole("button", { name: "Take long rest" }).click();

  const prepDialog = page.getByRole("dialog", { name: "Daily preparations" });
  await expect(prepDialog).toBeVisible({ timeout: 15_000 });
  await prepDialog.getByLabel("Cantrip to prepare").selectOption({ label: "Shield · curriculum" });
  await prepDialog.getByRole("button", { name: "Prepare selected cantrip" }).click();
  await prepDialog.getByRole("button", { name: "Apply daily preparations" }).click();
  await expect(prepDialog).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId("prep-pending-banner")).toHaveCount(0);

  const preparedCantrip = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Prepared cantrips" })
    .filter({ hasText: "Shield" });
  await expect(preparedCantrip).toBeVisible();
  await preparedCantrip.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Shield at rank 1/)).toBeVisible({ timeout: 15_000 });
});

test("sheet casts a dedication cantrip from a multiclass archetype", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Dedicated Fighter", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Dedicated Fighter");
  draft.level = 4;
  draft.classId = fighterId;
  draft.keyAbility = "str";
  draft.feats.class["2"] = wizardDedicationId;
  draft.feats.class["4"] = basicWizardSpellcastingId;
  draft.spells.multiclassCantrips = [shieldId];
  draft.spells.multiclassSpells = [forceBarrageId];
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "E2E Dedicated Fighter" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const row = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Shield" })
    .filter({ hasText: "Multiclass" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Shield/)).toBeVisible({ timeout: 15_000 });
  const rankedRow = page
    .locator(".pb-spell-row")
    .filter({ hasText: "Force Barrage" })
    .filter({ hasText: "Multiclass" });
  await expect(rankedRow).toBeVisible();
  await rankedRow.getByRole("button", { name: "Cast" }).click();
  await expect(page.getByText(/Cast Force Barrage/)).toBeVisible({ timeout: 15_000 });
});

test("builder grants a Cloistered Cleric domain focus spell", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Domain Cleric");

  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Cleric/ })
    .click();
  await page.getByRole("button", { name: "Choose deity" }).click();
  await expect(page.getByRole("button", { name: /Laws of Mortality/ })).toHaveCount(0);
  await page.getByPlaceholder(/Search deities/).fill("Abadar");
  await page
    .locator(".picker-item-name", { hasText: /^Abadar$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Follow Abadar" }).click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /Cloistered Cleric/ })
    .click();

  const domainGroup = page
    .locator(".choice-group")
    .filter({ hasText: "Domain Initiate: choose a domain." });
  await expect(domainGroup).toBeVisible();
  await expect(domainGroup.getByRole("button", { name: /Cities Domain/ })).toBeVisible();
  await expect(domainGroup.getByRole("button", { name: /Fire Domain/ })).toHaveCount(0);
  await domainGroup.getByRole("button", { name: /Cities Domain/ }).click();

  await goToStep(page, "Spells");
  await expect(
    page
      .locator(".spell-section")
      .filter({ hasText: "Granted spells" })
      .getByText("Face in the Crowd")
  ).toBeVisible();
  const focusCard = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Focus spells" }) });
  await expect(focusCard.getByText("Face in the Crowd")).toBeVisible();
  await expect(focusCard.getByText("Granted", { exact: true })).toBeVisible();
});

test("builder filters Champion devotion spells by deity font", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Champion");

  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Champion/ })
    .click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /^Justice/ })
    .click();
  await page.getByRole("button", { name: "Choose deity" }).click();
  await page.getByPlaceholder(/Search deities/).fill("Iomedae");
  await page
    .locator(".picker-item-name", { hasText: /^Iomedae$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Follow Iomedae" }).click();

  const devotionGroup = page
    .locator(".choice-group")
    .filter({ hasText: "Choose your devotion spell." });
  await expect(devotionGroup).toBeVisible();
  await expect(devotionGroup.getByRole("button", { name: /Lay on Hands/ })).toBeVisible();
  await expect(devotionGroup.getByRole("button", { name: /Touch of the Void/ })).toHaveCount(0);
  await devotionGroup.getByRole("button", { name: /Lay on Hands/ }).click();

  await goToStep(page, "Spells");
  const focusCard = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Focus spells" }) });
  await expect(focusCard.getByText("Lay on Hands")).toBeVisible();
  await expect(focusCard.getByText("Granted", { exact: true })).toBeVisible();
});

test("builder grants the chosen Elemental Sorcerer element", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await openNewCharacter(page, "E2E Elemental Sorcerer");

  await goToStep(page, "Class");
  await page
    .locator(".class-grid")
    .getByRole("button", { name: /Sorcerer/ })
    .click();
  await page
    .locator(".choice-options")
    .getByRole("button", { name: /Bloodline: Elemental/ })
    .click();

  const elementGroup = page
    .locator(".choice-group")
    .filter({ hasText: "Elemental bloodline: choose an element." });
  await expect(elementGroup).toBeVisible();
  await elementGroup
    .locator(".choice-option")
    .filter({ has: page.locator(".choice-option-head strong", { hasText: /^Fire$/ }) })
    .click();

  await goToStep(page, "Spells");
  const granted = page.locator(".spell-section").filter({ hasText: "Granted spells" });
  await expect(granted.getByText("Ignition")).toBeVisible();
  await expect(granted.getByText("Breathe Fire")).toBeVisible();
  const cantrips = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Cantrips", exact: true }) });
  await expect(cantrips.getByText("Ignition")).toBeVisible();
  const rankOne = page
    .locator(".spell-section")
    .filter({ has: page.getByRole("heading", { name: "Rank 1 repertoire" }) });
  await expect(rankOne.getByText("Breathe Fire")).toBeVisible();
});

test("account lists active sessions and can sign out other devices", async ({ page, browser }) => {
  await signIn(page, admin);
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Active sessions" })).toBeVisible();
  await expect(page.locator(".account-session").filter({ hasText: "This device" })).toBeVisible();

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await signIn(secondPage, admin);
  await page.reload();
  await expect(page.locator(".account-session").filter({ hasText: "This device" })).toBeVisible();
  await expect(page.locator(".account-session")).not.toHaveCount(1);

  await page.getByRole("button", { name: "Sign out other devices" }).click();
  await expect(page.getByText(/Signed out \d+ other device/)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".account-session")).toHaveCount(1);
  const me = await secondPage.request.get("/api/auth/me");
  expect(await me.json()).toEqual({ user: null });

  await secondContext.close();
});

test("administrator suspends an account and revokes its sessions", async ({ page }) => {
  await signIn(page, admin);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Accounts", exact: true })).toBeVisible();
  const importerRow = page.locator(".admin-user-row").filter({ hasText: "E2E Importer" });
  await expect(importerRow).toBeVisible({ timeout: 15_000 });

  page.once("dialog", (dialog) => dialog.accept("E2E moderation check"));
  await importerRow.getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByText("E2E Importer suspended.")).toBeVisible({ timeout: 15_000 });
  await expect(importerRow.getByText("Suspended", { exact: true })).toBeVisible();
  await expect(importerRow.getByText("Reason: E2E moderation check")).toBeVisible();

  const blocked = await page.request.post("/api/auth/login", {
    data: { username: importer.username, password: importer.password },
  });
  expect(blocked.status()).toBe(403);

  page.once("dialog", (dialog) => dialog.accept());
  await importerRow.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("E2E Importer can sign in again.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(importerRow.getByText("Suspended", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Reason: E2E moderation check")).toHaveCount(0);
});

test("GM enables Automatic Bonus Progression and a character chooses its skill", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  await page.goto(`${campaignPath}?tab=settings`);
  await page.getByLabel("Automatic Bonus Progression").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Campaign settings saved.")).toBeVisible({ timeout: 15_000 });

  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E ABP Hero", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E ABP Hero");
  draft.level = 3;
  draft.classId = fighterId;
  draft.keyAbility = "str";
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}/edit`);
  await expect(page.getByRole("heading", { name: "E2E ABP Hero" })).toBeVisible({
    timeout: 15_000,
  });
  await goToStep(page, "Feats");
  await expect(page.getByText("Automatic skill potency")).toBeVisible();
  const potency = page.getByLabel("Automatic Bonus Progression skill 1 at plus 1");
  await expect(potency).toBeVisible();
  await potency.selectOption("athletics");
  await expect(potency).toHaveValue("athletics");
  await page.request.delete(`/api/characters/${character.character.id}`);
});

test("Fighter weapon mastery follows the chosen weapon group", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const created = await page.request.post("/api/characters", {
    data: { name: "E2E Weapon Master", campaignId },
  });
  expect(created.ok()).toBe(true);
  const character = (await created.json()) as { character: { id: string } };
  const draft = emptyCharacterDraft("E2E Weapon Master");
  draft.level = 5;
  draft.classId = fighterId;
  draft.keyAbility = "str";
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok()).toBe(true);

  await page.goto(`/characters/${character.character.id}/edit`);
  await expect(page.getByRole("heading", { name: "E2E Weapon Master" })).toBeVisible({
    timeout: 15_000,
  });
  await goToStep(page, "Class");
  const group = page.getByLabel("Fighter weapon mastery group");
  await expect(group).toBeVisible();
  await group.selectOption("sword");
  await expect(group).toHaveValue("sword");
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/characters/${character.character.id}`);
        const body = (await response.json()) as {
          character: { data: { weaponGroup?: string | null } };
        };
        return body.character.data.weaponGroup ?? null;
      },
      { timeout: 15_000 }
    )
    .toBe("sword");
  await page.request.delete(`/api/characters/${character.character.id}`);
});

test("optional roll targeting and GM-confirmed roll-card apply with undo", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const readTable = async () =>
    (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
      tokens: { id: string; name: string; hpCurrent: number | null; hpMax: number | null }[];
    };
  const beforeTable = await readTable();
  const beforeIds = new Set(beforeTable.tokens.map((token) => token.id));
  await page.goto(campaignPath);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Bestiary", exact: true }).click();
  await page.getByPlaceholder(/Search creatures/).fill("Hobgoblin Archer");
  const bestiaryRow = page
    .locator(".vtt-bestiary-row")
    .filter({ hasText: "Hobgoblin Archer" })
    .first();
  await expect(bestiaryRow).toBeVisible({ timeout: 15_000 });
  await bestiaryRow.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(
      async () => (await readTable()).tokens.find((entry) => !beforeIds.has(entry.id))?.name ?? null
    )
    .not.toBeNull();
  await page.getByRole("button", { name: "Close bestiary" }).click();
  const targetToken = (await readTable()).tokens.find((entry) => !beforeIds.has(entry.id))!;
  const targetNameRegex = new RegExp(targetToken.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const startHp = targetToken.hpCurrent ?? targetToken.hpMax ?? 0;
  expect(startHp).toBeGreaterThan(0);

  const openSorcererSheet = async () => {
    const picker = page.getByLabel("Character for My sheet");
    if (await picker.count()) {
      await picker.selectOption({ label: "E2E Ranked Sorcerer" });
    }
    await page.getByRole("button", { name: "My sheet", exact: true }).click();
    const sheet = page.locator(".pb-sheet-overlay");
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    await expect(sheet.getByText("E2E Ranked Sorcerer").first()).toBeVisible({
      timeout: 15_000,
    });
    return sheet;
  };

  const rollFireballDamage = async (sheet: Locator) => {
    await sheet.getByRole("button", { name: "Spells", exact: true }).click();
    const fireball = sheet.locator(".pb-spell-row").filter({ hasText: "Fireball" }).first();
    await expect(fireball).toBeVisible({ timeout: 15_000 });
    const damageButton = fireball.getByRole("button", { name: /^Damage / }).first();
    await expect(damageButton).toBeVisible();
    await damageButton.click();
    const reveal = page.locator(".dice-roll-overlay");
    await expect(reveal).toBeVisible();
    await expect(reveal).toBeHidden({ timeout: 10_000 });
  };

  let sheet = await openSorcererSheet();
  await expect(sheet.getByRole("button", { name: "Target: none" })).toBeVisible();
  await rollFireballDamage(sheet);
  const untargetedCard = page
    .locator(".chat-roll")
    .filter({ hasText: "Fireball damage (fire)" })
    .filter({ hasNot: page.locator(".roll-card-targets") })
    .last();
  await expect(untargetedCard).toBeVisible({ timeout: 15_000 });
  await expect(untargetedCard.locator(".roll-card-targets")).toHaveCount(0);

  sheet = await openSorcererSheet();
  await sheet.getByRole("button", { name: "Target: none" }).click();
  const targetPicker = page.getByRole("dialog", { name: "Roll target" });
  await expect(targetPicker).toBeVisible();
  const targetOption = targetPicker
    .locator(".roll-target-option")
    .filter({
      has: page.locator("strong").filter({ hasText: targetNameRegex }),
    })
    .first();
  await expect(targetOption).toBeVisible({ timeout: 15_000 });
  await targetOption.click();
  await expect(targetPicker).toBeHidden();
  await expect(sheet.getByRole("button", { name: `Target: ${targetToken.name}` })).toBeVisible();
  await rollFireballDamage(sheet);
  const targetedCard = page
    .locator(".chat-roll")
    .filter({ hasText: `Target: ${targetToken.name}` })
    .last();
  await expect(targetedCard).toBeVisible({ timeout: 15_000 });
  await expect(targetedCard).toContainText("Fireball damage (fire)");

  sheet = await openSorcererSheet();
  await expect(sheet.getByRole("button", { name: `Target: ${targetToken.name}` })).toBeVisible();
  await sheet.getByRole("button", { name: "Minimize sheet" }).click();
  await expect(sheet).toBeHidden();

  await untargetedCard.getByRole("button", { name: /^Apply/ }).click();
  const untargetedDialog = page.getByRole("dialog", { name: "Apply roll card" });
  await expect(untargetedDialog).toBeVisible();
  await expect(untargetedDialog.getByText("Rolled untargeted")).toBeVisible();
  await expect(untargetedDialog.getByText("Choose at least one target token.")).toBeVisible();
  await untargetedDialog.getByRole("checkbox", { name: targetNameRegex }).check();
  await expect(untargetedDialog.locator(".roll-apply-preview-row")).toBeVisible({
    timeout: 15_000,
  });
  await untargetedDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(untargetedDialog).toBeHidden();
  const afterCancelTable = await readTable();
  expect(afterCancelTable.tokens.find((entry) => entry.id === targetToken.id)?.hpCurrent).toBe(
    targetToken.hpCurrent
  );

  await targetedCard.getByRole("button", { name: /^Apply/ }).click();
  const applyDialog = page.getByRole("dialog", { name: "Apply roll card" });
  await expect(applyDialog).toBeVisible();
  const amountInput = applyDialog.getByLabel("Damage amount");
  await expect(amountInput).not.toHaveValue("");
  const rolledTotal = Number(await amountInput.inputValue());
  expect(rolledTotal).toBeGreaterThan(0);
  await expect(applyDialog.getByLabel("Damage type")).toHaveValue("fire");
  await expect(applyDialog.getByRole("checkbox", { name: targetNameRegex })).toBeChecked();
  const previewRow = applyDialog.locator(".roll-apply-preview-row");
  await expect(previewRow).toBeVisible({ timeout: 15_000 });
  await expect(previewRow).toContainText(new RegExp(`HP ${startHp} → \\d+`));
  const beforeConfirmTable = await readTable();
  expect(beforeConfirmTable.tokens.find((entry) => entry.id === targetToken.id)?.hpCurrent).toBe(
    targetToken.hpCurrent
  );
  const confirmApply = applyDialog.getByRole("button", { name: "Confirm apply" });
  await expect(confirmApply).toBeEnabled();
  await confirmApply.click();
  await expect(applyDialog).toBeHidden({ timeout: 15_000 });

  const undoBar = page.locator(".undo-bar");
  await expect(undoBar).toBeVisible({ timeout: 15_000 });
  await expect(undoBar).toContainText(`${rolledTotal} fire damage to ${targetToken.name}`);
  await expect
    .poll(async () => {
      const table = await readTable();
      return table.tokens.find((entry) => entry.id === targetToken.id)?.hpCurrent ?? null;
    })
    .toBeLessThan(startHp);
  await undoBar.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(undoBar).toBeHidden({ timeout: 15_000 });
  await expect
    .poll(async () => {
      const table = await readTable();
      return table.tokens.find((entry) => entry.id === targetToken.id)?.hpCurrent ?? null;
    })
    .toBe(targetToken.hpCurrent);

  const addedToken = page.locator(`.scene-token[aria-label*="${targetToken.name}"]`).first();
  await addedToken.focus();
  await page.keyboard.press("Enter");
  const tokenPanel = page.locator(".core-token-panel");
  await expect(tokenPanel).toBeVisible({ timeout: 15_000 });
  await tokenPanel.getByText("Token settings", { exact: true }).click();
  await tokenPanel.getByRole("button", { name: "Delete token" }).click();
  await tokenPanel.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.locator(`.scene-token[aria-label*="${targetToken.name}"]`)).toHaveCount(0);
});

async function accessibleNameIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
    const labelText = (element: Element) => {
      if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
      ) {
        return clean(
          Array.from(element.labels ?? [])
            .map((label) => label.textContent)
            .join(" ")
        );
      }
      return "";
    };
    const nameFor = (element: Element) => {
      let name = clean(element.getAttribute("aria-label"));
      if (!name) {
        const ids = clean(element.getAttribute("aria-labelledby")).split(" ").filter(Boolean);
        name = clean(ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
      }
      if (!name) name = labelText(element);
      if (!name) name = clean(element.textContent);
      if (!name) {
        name = clean(
          Array.from(element.querySelectorAll("img[alt]"))
            .map((img) => img.getAttribute("alt") ?? "")
            .join(" ")
        );
      }
      if (!name) name = clean(element.getAttribute("title"));
      if (!name && element instanceof HTMLInputElement && element.type === "image") {
        name = clean(element.alt);
      }
      return name;
    };
    const selector =
      "button, a[href], input:not([type='hidden']), select, textarea, [role='button'], [role='link']";
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter(
        (element) => element.getClientRects().length > 0 && !element.closest("[aria-hidden='true']")
      )
      .filter((element) => !nameFor(element))
      .map(
        (element) =>
          `${element.tagName.toLowerCase()} .${element.className || "(no class)"} ${element.outerHTML.slice(0, 180)}`
      );
  });
}

test("key pages give every visible control an accessible name", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, admin);
  const campaignId = campaignPath.split("/").pop();
  const list = await page.request.get(`/api/characters?campaignId=${campaignId}`);
  const characters = (await list.json()) as { characters: { id: string; name: string }[] };
  const hero = characters.characters.find((entry) => entry.name === "E2E Hero");
  expect(hero).toBeTruthy();

  const spots: { label: string; url: string }[] = [
    { label: "dashboard", url: "/campaigns" },
    { label: "table", url: campaignPath },
    { label: "party", url: `${campaignPath}?tab=party` },
    { label: "journal", url: `${campaignPath}?tab=journal` },
    { label: "settings", url: `${campaignPath}?tab=settings` },
    { label: "sheet", url: `/characters/${hero!.id}` },
    { label: "builder", url: `/characters/${hero!.id}/edit` },
    { label: "library", url: "/library" },
    { label: "rules", url: "/rules" },
    { label: "rules how", url: "/rules?tab=how" },
    { label: "rules gm", url: "/rules?tab=gm" },
    { label: "automation", url: "/automation" },
    { label: "privacy", url: "/privacy" },
    { label: "player shell map", url: `/play/${campaignId}` },
    { label: "account", url: "/account" },
    { label: "admin", url: "/admin" },
  ];
  const issues: string[] = [];
  const scan = async (label: string) => {
    const found = await accessibleNameIssues(page);
    if (found.length) issues.push(`${label}:\n  ${found.join("\n  ")}`);
  };
  for (const spot of spots) {
    await page.goto(spot.url);
    await page.waitForTimeout(900);
    const found = await accessibleNameIssues(page);
    if (found.length) issues.push(`${spot.label} (${spot.url}):\n  ${found.join("\n  ")}`);
  }

  await page.goto(`/characters/${hero!.id}`);
  await page.waitForTimeout(900);
  for (const tab of ["Play", "Inventory", "Spells", "Feats & Features", "Notes & Bio", "Status"]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await page.waitForTimeout(250);
    await scan(`sheet ${tab} tab`);
  }
  await page.getByRole("button", { name: "More sheet tools" }).click();
  await page.getByRole("menuitem", { name: "Long rest" }).click();
  await expect(page.getByRole("dialog", { name: "Take a long rest" })).toBeVisible();
  await scan("long rest dialog");
  await page
    .getByRole("dialog", { name: "Take a long rest" })
    .getByRole("button", { name: "Cancel" })
    .click();

  await page.goto(`/characters/${hero!.id}/edit`);
  await page.waitForTimeout(900);
  for (const step of [
    "Ancestry",
    "Heritage",
    "Background",
    "Class",
    "Abilities",
    "Skills",
    "Feats",
    "Spells",
    "Gear",
    "Details",
    "Review",
  ]) {
    await goToStep(page, step);
    await page.waitForTimeout(250);
    await scan(`builder ${step} step`);
  }

  await page.goto(campaignPath);
  await page.waitForTimeout(1200);
  const heroToken = page.getByRole("button", { name: /E2E Hero, character token/ });
  if (await heroToken.count()) {
    await heroToken.first().click();
    await page.waitForTimeout(300);
    await scan("token quick panel");

    const quickPanel = page.locator(".core-token-panel");
    await quickPanel.getByRole("button", { name: "Open sheet" }).click();
    const sheet = page.locator(".pb-sheet-overlay");
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.classList.contains("pb-sheet-overlay") ?? false)
      )
      .toBe(true);
    await page.keyboard.press("Tab");
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.closest(".pb-sheet-overlay") !== null)
      )
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(quickPanel.getByRole("button", { name: "Open sheet" })).toBeFocused();

    await page.getByRole("button", { name: "Close token details" }).click();
  }
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add a token" })).toBeVisible();
  await scan("add token dialog");
  await page.keyboard.press("Escape");

  expect(issues, issues.join("\n")).toEqual([]);
});
