import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const axeSource = fs.readFileSync(path.resolve("node_modules/axe-core/axe.min.js"), "utf8");

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: string[]; failureSummary: string }[];
}

async function audit(page: Page, label: string): Promise<AxeViolation[]> {
  await page.evaluate(() => document.fonts.ready);
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            context: Document,
            options: Record<string, unknown>
          ) => Promise<{ violations: AxeViolation[] }>;
        };
      }
    ).axe;
    const result = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      },
      resultTypes: ["violations"],
    });
    return result.violations.map((violation) => ({
      ...violation,
      nodes: violation.nodes.slice(0, 6).map((node) => ({
        target: node.target,
        failureSummary: node.failureSummary ?? "",
      })),
    }));
  });
  if (violations.length) {
    console.log(`Axe violations on ${label}:\n${JSON.stringify(violations, null, 2)}`);
  }
  return violations;
}

test("Axe finds no WCAG A/AA violations on public and table pages", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });

  for (const [label, url] of [
    ["landing", "/"],
    ["rules", "/rules"],
    ["privacy", "/privacy"],
  ] as const) {
    await page.goto(url);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(300);
    expect(await audit(page, label), `Axe violations on ${label}`).toEqual([]);
  }

  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `axe_${runId}`,
      displayName: "Axe GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Accessible Table ${runId}`, ruleset: "expanded" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Axe Hero", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const sceneResponse = await page.request.post(`/api/campaigns/${campaign.id}/scenes`, {
    data: {
      name: "Accessible Hall",
      imageUrl: "/maps/academy-little-fish.jpg",
      width: 1600,
      height: 1000,
      gridSize: 70,
      activate: true,
    },
  });
  expect(sceneResponse.ok(), await sceneResponse.text()).toBe(true);

  await page.goto("/campaigns");
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(300);
  expect(await audit(page, "campaigns dashboard"), "Axe violations on campaigns dashboard").toEqual(
    []
  );

  await page.goto(`/campaigns/${campaign.id}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.waitForTimeout(500);
  expect(await audit(page, "campaign table"), "Axe violations on campaign table").toEqual([]);

  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a token" });
  await expect(dialog).toBeVisible();
  expect(await audit(page, "add token dialog"), "Axe violations on add token dialog").toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "High contrast" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
  await page.waitForTimeout(300);
  expect(
    await audit(page, "high-contrast campaign table"),
    "Axe violations on high-contrast campaign table"
  ).toEqual([]);

  await page.goto(`/play/${campaign.id}`);
  await expect(page.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
  expect(await audit(page, "player shell"), "Axe violations on player shell").toEqual([]);
});
