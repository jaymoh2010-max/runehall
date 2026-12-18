import { expect, test } from "@playwright/test";

async function registerGm(page: import("@playwright/test").Page, prefix: string) {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const user = {
    username: `${prefix}_${runId}`,
    displayName: "Sprint 16 GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: user });
  expect(registered.ok(), await registered.text()).toBe(true);
  return runId;
}

test("keyboard map, screen-reader summary, and tiled large map work", async ({ page }) => {
  test.setTimeout(90_000);
  const runId = await registerGm(page, "keys");
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Keyboard Table ${runId}`, ruleset: "expanded" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Keyboard Hero", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const sceneResponse = await page.request.post(`/api/campaigns/${campaign.id}/scenes`, {
    data: {
      name: "Tiled Hall",
      imageUrl: "/maps/academy-little-fish.jpg",
      width: 6000,
      height: 4000,
      gridSize: 70,
      activate: true,
    },
  });
  expect(sceneResponse.ok(), await sceneResponse.text()).toBe(true);
  const scene = ((await sceneResponse.json()) as { scene: { id: string } }).scene;

  await page.goto(`/campaigns/${campaign.id}`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  const tiles = page.getByTestId("scene-map-tiles");
  await expect(tiles).toBeVisible();
  await expect(tiles).toHaveAttribute("data-total-tiles", "24");
  const viewport = page.locator(".scene-viewport");
  await viewport.focus();
  for (let index = 0; index < 14; index += 1) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }
  await expect
    .poll(async () => Number(await tiles.getAttribute("data-visible-tiles")))
    .toBeLessThan(24);
  await page.getByRole("button", { name: "Fit scene" }).click();

  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const addToken = page.getByRole("dialog", { name: "Add a token" });
  await expect(addToken).toBeVisible();
  await addToken
    .locator(".token-add-row")
    .filter({ has: page.locator("strong", { hasText: /^Keyboard Hero$/ }) })
    .getByRole("button", { name: "Place" })
    .click();
  const token = page.locator('.scene-token[aria-label*="Keyboard Hero"]');
  await expect(token).toBeVisible({ timeout: 15_000 });

  const summary = page.getByTestId("map-summary");
  await expect(summary).toContainText("Current map: Tiled Hall");
  await expect(summary).toContainText("Keyboard Hero");
  await expect(page.getByTestId("map-live-summary")).toContainText("Tiled Hall: 1 token.");

  const surface = page.locator(".scene-surface");
  await viewport.focus();
  await page.keyboard.press("Escape");
  await expect(summary).toContainText("No token selected.");
  const beforePan = await surface.evaluate((element) => getComputedStyle(element).transform);
  await page.keyboard.press("ArrowLeft");
  await expect
    .poll(async () => surface.evaluate((element) => getComputedStyle(element).transform))
    .not.toBe(beforePan);
  const zoomLabel = page.locator(".scene-zoom span");
  const beforeZoom = await zoomLabel.textContent();
  await viewport.focus();
  await page.keyboard.press("+");
  await expect.poll(async () => zoomLabel.textContent()).not.toBe(beforeZoom);
  await viewport.focus();
  await page.keyboard.press("0");
  await expect(page.locator(".scene-viewport [role='status']")).toContainText(
    "Map fitted to the viewport."
  );

  await token.focus();
  await page.keyboard.press("Enter");
  await expect(token).toHaveClass(/is-selected/);
  await expect(summary).toContainText("Selected: Keyboard Hero");
  await expect(page.getByTestId("map-live-summary")).toContainText("Selected Keyboard Hero.");

  const before = (await (await page.request.get(`/api/campaigns/${campaign.id}/table`)).json()) as {
    tokens: { id: string; name: string; x: number; y: number; sceneId: string }[];
  };
  const beforeToken = before.tokens.find(
    (entry) => entry.name === "Keyboard Hero" && entry.sceneId === scene.id
  );
  expect(beforeToken).toBeTruthy();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaign.id}/table`)
      ).json()) as { tokens: { id: string; x: number }[] };
      return table.tokens.find((entry) => entry.id === beforeToken!.id)?.x ?? 0;
    })
    .toBeGreaterThan(beforeToken!.x);
  await expect(page.locator(".scene-viewport [role='status']")).toContainText("moved to column");

  await page.goto(`/play/${campaign.id}`);
  await expect(page.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("map-summary")).toContainText("Tiled Hall");
  await expect(page.getByTestId("map-summary")).toContainText("Keyboard Hero");
});

test("high contrast preference persists and 200% zoom stays usable", async ({ page }) => {
  test.setTimeout(90_000);
  const runId = await registerGm(page, "contrast");
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Contrast Table ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Contrast Hero", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const hero = ((await characterResponse.json()) as { character: { id: string } }).character;

  await page.goto("/campaigns");
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible({
    timeout: 15_000,
  });
  const toggle = page.getByRole("button", { name: "High contrast" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
  const highPanel = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--panel").trim()
  );
  expect(highPanel).toBe("#11161f");
  await page.reload();
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "high");
  await expect(page.getByRole("button", { name: "High contrast" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.getByRole("button", { name: "High contrast" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-contrast", "normal");

  await page.emulateMedia({ contrast: "more" });
  await page.evaluate(() => localStorage.removeItem("runehall:display:v1"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "High contrast" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.emulateMedia({ contrast: "no-preference" });

  await page.setViewportSize({ width: 640, height: 360 });
  for (const path of [
    "/campaigns",
    `/campaigns/${campaign.id}`,
    `/characters/${hero.id}`,
    "/account",
  ]) {
    await page.goto(path);
    await page.waitForTimeout(900);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow, `${path} overflowed horizontally at 640px`).toBeLessThanOrEqual(1);
  }

  await page.goto(`/characters/${hero.id}`);
  await expect(page.getByRole("button", { name: /^Target: / })).toBeVisible({
    timeout: 15_000,
  });

  await page.goto(`/campaigns/${campaign.id}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reveal", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Measure", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a token" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(641);
  expect(box!.y + box!.height).toBeLessThanOrEqual(361);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
});

test("PWA manifest and service worker cache the app shell for offline use", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest"
  );
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    name: string;
    display: string;
    start_url: string;
    icons: { sizes: string; type: string }[];
  };
  expect(manifest.name).toContain("Runehall");
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", type: "image/png" }),
      expect.objectContaining({ sizes: "512x512", type: "image/png" }),
    ])
  );

  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          if (!("serviceWorker" in navigator)) return false;
          const registration = await navigator.serviceWorker.ready;
          return Boolean(registration.active && navigator.serviceWorker.controller);
        }),
      { timeout: 20_000 }
    )
    .toBe(true);
  const readCache = () =>
    page.evaluate(async () => {
      const keys = await caches.keys();
      const cache = await caches.open("runehall-shell-v1");
      const requests = await cache.keys();
      return {
        keys,
        paths: requests.map((request) => new URL(request.url).pathname),
      };
    });
  const installed = await readCache();
  expect(installed.keys).toContain("runehall-shell-v1");
  expect(installed.paths).toEqual(
    expect.arrayContaining(["/", "/offline.html", "/manifest.webmanifest"])
  );
  expect(installed.paths.some((path) => path.startsWith("/assets/index-"))).toBe(true);
  expect(installed.paths.some((path) => path.startsWith("/api/"))).toBe(false);

  // Navigating to a non-shell static page online must not replace the cached app shell.
  await page.goto("/offline.html");
  await expect(page.getByRole("heading", { name: "Runehall is offline" })).toBeVisible();
  await context.setOffline(true);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Your party. Your characters. One hall." })
  ).toBeVisible({ timeout: 15_000 });
  await context.setOffline(false);

  // Warm a lazy public route so its route chunk is cached too, then verify offline.
  await page.goto("/rules");
  await expect(page.getByRole("heading", { name: "Rules at the table" })).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => fetch("/api/health").catch(() => undefined));
  const warmed = await readCache();
  expect(warmed.paths.some((path) => path.startsWith("/api/"))).toBe(false);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Rules at the table" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".brand-word")).toContainText("Runehall");
  await context.setOffline(false);
});

test("phone layouts keep public headers, journal, table, builder, Library, and account in the viewport", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const runId = await registerGm(page, "responsive");
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Responsive Table ${runId}`, ruleset: "expanded" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign;
  const journalResponse = await page.request.post(`/api/campaigns/${campaign.id}/journal`, {
    data: {
      title: "Responsive chronicle",
      content: "A shared note that renders in the journal detail card.",
      kind: "note",
      visible: true,
    },
  });
  expect(journalResponse.ok(), await journalResponse.text()).toBe(true);
  const sceneResponse = await page.request.post(`/api/campaigns/${campaign.id}/scenes`, {
    data: {
      name: "Responsive Hall",
      imageUrl: "/maps/academy-little-fish.jpg",
      width: 1600,
      height: 1000,
      gridSize: 70,
      activate: true,
    },
  });
  expect(sceneResponse.ok(), await sceneResponse.text()).toBe(true);

  const assertNoOverflow = async (label: string) => {
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow, `${label} overflowed horizontally`).toBeLessThanOrEqual(1);
  };

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/demo", "/privacy", "/licenses", "/third-party-notices"]) {
    await page.goto(path);
    await expect(page.locator(".landing-nav")).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator(".landing-nav").getByRole("link", { name: "Open your campaigns" })
    ).toBeVisible();
    await assertNoOverflow(`${path} at 390px`);
  }

  await page.goto(`/campaigns/${campaign.id}?tab=journal`);
  await expect(
    page.getByRole("heading", { name: `Responsive Table ${runId}`, exact: true })
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".journal-detail")).toBeVisible();
  await expect(page.getByRole("button", { name: "Duplicate", exact: true })).toBeVisible();
  await assertNoOverflow("journal at 390px");

  await page.setViewportSize({ width: 320, height: 844 });
  await page.reload();
  await expect(page.locator(".journal-detail")).toBeVisible({ timeout: 15_000 });
  await assertNoOverflow("journal at 320px");

  await page.goto(`/campaigns/${campaign.id}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".campaign-top-actions")).toBeVisible();
  await assertNoOverflow("campaign table at 320px");

  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Responsive Character", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const { character } = (await characterResponse.json()) as { character: { id: string } };
  await page.goto(`/characters/${character.id}/edit`);
  const ancestrySearch = page.getByRole("textbox", { name: "Search ancestries" });
  await expect(ancestrySearch).toBeVisible();
  expect((await ancestrySearch.boundingBox())?.width).toBeGreaterThan(240);
  await assertNoOverflow("builder at 320px");

  await page.goto("/library");
  await expect(page.getByRole("tablist", { name: "Library categories" })).toBeHidden();
  await page.getByLabel("Library category").selectOption("spells");
  await expect(page.getByRole("textbox", { name: "Search spells" })).toBeVisible();
  await page.getByText("Filters", { exact: true }).click();
  await expect(page.getByRole("switch", { name: "Include legacy" })).toBeVisible();
  await assertNoOverflow("Library at 320px");

  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Account and security" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Change portrait" })).toBeVisible();
  await assertNoOverflow("account at 320px");
});
