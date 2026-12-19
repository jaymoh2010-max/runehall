import { expect, test, type Page } from "@playwright/test";
import type { CharacterRecord } from "../../src/shared/types";

/*
 * Screenshot baselines for CSS refactors. The server starts with an empty
 * data directory, so fixed names produce the same pages every run. Anything
 * time-dependent is masked.
 */

test.describe.configure({ mode: "serial" });

const DRUID_CLASS = "cls:7s57JDCaiYYCAdFx";

let campaignId = "";
let characterId = "";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  // Let toasts and entrance transitions clear before capturing.
  await page.waitForTimeout(400);
}

/** Dates, relative times, and live presence change between runs. */
function dynamic(page: Page) {
  return [
    page.locator("time"),
    page.locator(".toast-stack"),
    page.locator("[data-visual-mask]"),
    // Invite codes are random per campaign.
    page.getByTitle("Copy invite code"),
    page.locator(".invite-chip strong"),
    page.getByText(/\b(ago|just now|today|yesterday)\b/i),
    page.getByText(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{4}\b/),
    page.getByText(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{1,2}, \d{4}\b/),
  ];
}

/**
 * Random invite codes change the width of their buttons, which would shift
 * the mask edge. Pin those two elements only; every other rule is the app's.
 */
const STABILIZE = `
  [title="Copy invite code"] { width: 96px !important; overflow: hidden !important; }
  .invite-chip strong { display: inline-block !important; width: 72px !important; overflow: hidden !important; }
`;

async function snap(page: Page, name: string, fullPage = true) {
  await page.addStyleTag({ content: STABILIZE });
  await settle(page);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage, mask: dynamic(page) });
}

test("public pages", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await snap(page, "landing");
  await page.goto("/login");
  await snap(page, "login");
  await page.goto("/rules");
  await snap(page, "rules", false);
});

test("seed and signed-in pages", async ({ page }) => {
  test.setTimeout(120_000);
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: "visual_gm",
      displayName: "Visual GM",
      password: "visual-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: "Visual Table" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const created = await page.request.post("/api/characters", {
    data: { name: "Visual Druid", campaignId },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { character } = (await created.json()) as { character: CharacterRecord };
  characterId = character.id;
  const healSearch = await page.request.get("/api/compendium/spells?q=Heal&limit=20");
  const heal = ((await healSearch.json()) as { items: { id: string; name: string }[] }).items.find(
    (entry) => entry.name === "Heal"
  );
  const swordSearch = await page.request.get("/api/compendium/equipment?q=Longsword&limit=10");
  const sword = (
    (await swordSearch.json()) as { items: { id: string; name: string }[] }
  ).items.find((entry) => entry.name === "Longsword");
  expect(heal && sword).toBeTruthy();
  const saved = await page.request.put(`/api/characters/${characterId}`, {
    data: {
      expectedRevision: character.revision,
      data: {
        ...character.data,
        classId: DRUID_CLASS,
        keyAbility: "wis",
        spells: { ...character.data.spells, prepared: [heal!.id] },
        equipment: [{ itemId: sword!.id, quantity: 1, equipped: true, invested: false, runes: [] }],
        wealthBudgetCp: null,
        play: {
          ...character.data.play,
          conditions: [{ name: "Frightened", value: 1, duration: null }],
        },
      },
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/campaigns");
  await snap(page, "dashboard");

  await page.goto(`/characters/${characterId}`);
  await expect(page.getByRole("heading", { name: "Visual Druid" }).first()).toBeVisible();
  await snap(page, "sheet-play");
  for (const [tab, name] of [
    ["Spells", "sheet-spells"],
    ["Inventory", "sheet-inventory"],
    ["Status", "sheet-status"],
  ] as const) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await snap(page, name);
  }

  await page.goto(`/characters/${characterId}/edit`);
  await snap(page, "builder", false);

  await page.goto("/library");
  await snap(page, "library", false);
});

test("campaign table and modal", async ({ page }) => {
  await page.request.post("/api/auth/login", {
    data: { username: "visual_gm", password: "visual-password-123" },
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/campaigns/${campaignId}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await snap(page, "table-gm", false);
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Add a token" })).toBeVisible();
  await snap(page, "table-add-token-modal", false);
});

test("phone shell and high contrast", async ({ page }) => {
  await page.request.post("/api/auth/login", {
    data: { username: "visual_gm", password: "visual-password-123" },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/play/${campaignId}`);
  await expect(page.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Sheet", exact: true }).click();
  await expect(page.locator(".play-sheet h2").first()).toHaveText("Visual Druid");
  await snap(page, "phone-sheet");

  await page.emulateMedia({ contrast: "more" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/characters/${characterId}`);
  await expect(page.getByRole("heading", { name: "Visual Druid" }).first()).toBeVisible();
  await snap(page, "sheet-play-high-contrast");
});
