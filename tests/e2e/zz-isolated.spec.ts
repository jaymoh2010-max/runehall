import { expect, test } from "@playwright/test";

// This file is intentionally self-contained. It registers its own GM and
// creates its own campaign/characters through the API, so it can be run alone:
//
//   npx playwright test tests/e2e/zz-isolated.spec.ts -g "awards"
//
// The large app.spec.ts file remains a serial integration scenario because its
// tests intentionally share one campaign and exercise the long campaign arc.
test("Owlbear-style pointers draw a dot, trail, name tag, and edge guide", async ({
  page,
  browser,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `pointer_gm_${runId}`,
    displayName: "Pointer GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Pointer Isolation ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (await campaignResponse.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const playerRegistered = await playerContext.request.post("/api/auth/register", {
    data: {
      username: `pointer_p_${runId}`,
      displayName: "Pointer Player",
      password: "e2e-password-123",
    },
  });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const joined = await playerContext.request.post("/api/campaigns/join", {
    data: { code: campaign.campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  await page.goto(`/campaigns/${campaign.campaign.id}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: "Pointer", exact: true })).toHaveClass(/is-active/);

  const gmMap = page.locator(".scene-viewport");
  const gmBox = await gmMap.boundingBox();
  expect(gmBox).not.toBeNull();
  await page.mouse.move(gmBox!.x + gmBox!.width * 0.25, gmBox!.y + gmBox!.height * 0.55);
  await page.mouse.down({ button: "left" });
  await expect(page.locator(".scene-ping.is-local .scene-ping-dot")).toBeVisible();
  await expect(page.locator(".scene-ping.is-local em")).toHaveCount(0);

  await playerPage.goto(`/campaigns/${campaign.campaign.id}?tab=table`);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });

  for (let step = 0; step <= 20; step++) {
    const progress = step / 20;
    await page.mouse.move(
      gmBox!.x + gmBox!.width * (0.25 + progress * 0.28),
      gmBox!.y + gmBox!.height * (0.55 + Math.sin(progress * Math.PI) * 0.16)
    );
    await page.waitForTimeout(16);
  }

  await expect(playerPage.locator(".scene-ping:not(.is-local) .scene-ping-name")).toHaveText("GM");
  await expect
    .poll(
      async () =>
        (await playerPage.locator(".scene-pointer-trails path").first().getAttribute("d")) ?? ""
    )
    .toContain("L");

  for (let index = 0; index < 8; index++) {
    await playerPage.getByRole("button", { name: "Zoom in" }).click();
  }
  await page.mouse.move(gmBox!.x + gmBox!.width * 0.9, gmBox!.y + gmBox!.height * 0.12);
  await expect(playerPage.locator(".scene-pointer-edge-hint")).toBeVisible({ timeout: 5_000 });
  await expect(playerPage.locator(".scene-pointer-edge-hint")).toHaveText("GM");

  await page.mouse.up({ button: "left" });
  await expect(playerPage.locator(".scene-ping:not(.is-local)")).toHaveCount(0);
  await playerContext.close();
});

test("awards to one hero leave the rest of the party untouched", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const user = {
    username: `award_gm_${runId}`,
    displayName: "Award GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };

  const registered = await page.request.post("/api/auth/register", { data: user });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaign = await page.request.post("/api/campaigns", {
    data: { name: `Award Isolation ${runId}` },
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  const campaignId = ((await campaign.json()) as { campaign: { id: string } }).campaign.id;

  const createHero = async (name: string) => {
    const response = await page.request.post("/api/characters", {
      data: { name, campaignId },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { character: { id: string } }).character.id;
  };
  const first = await createHero("First Hero");
  const second = await createHero("Second Hero");

  const award = await page.request.post(`/api/campaigns/${campaignId}/awards`, {
    data: {
      target: "character",
      characterId: first,
      kind: "gold",
      currency: { gp: 100, sp: 0, cp: 0 },
    },
  });
  expect(award.ok(), await award.text()).toBe(true);

  const currency = async (id: string) => {
    const response = await page.request.get(`/api/characters/${id}`);
    expect(response.ok()).toBe(true);
    const body = (await response.json()) as {
      character: { data: { currency: { gp: number; sp: number; cp: number } } };
    };
    return body.character.data.currency;
  };

  expect(await currency(first)).toEqual({ gp: 100, sp: 0, cp: 0 });
  expect(await currency(second)).toEqual({ gp: 0, sp: 0, cp: 0 });

  const rejected = await page.request.post(`/api/campaigns/${campaignId}/awards`, {
    data: {
      target: first,
      characterId: first,
      kind: "gold",
      currency: { gp: 1, sp: 0, cp: 0 },
    },
  });
  expect(rejected.status()).toBe(400);
  expect(await currency(second)).toEqual({ gp: 0, sp: 0, cp: 0 });

  const encodedOriginBypass = await page.request.post("/%61pi/auth/login", {
    headers: { origin: "https://evil.example" },
    data: { username: user.username, password: "wrong-password" },
  });
  expect(encodedOriginBypass.status()).toBe(403);
});

test("a character can be dragged from the party rail onto the map", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const user = {
    username: `drag_gm_${runId}`,
    displayName: "Drag GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: user });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaign = await page.request.post("/api/campaigns", {
    data: { name: `Drag Placement ${runId}` },
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  const campaignId = ((await campaign.json()) as { campaign: { id: string } }).campaign.id;

  const character = await page.request.post("/api/characters", {
    data: { name: "Drag Hero", campaignId },
  });
  expect(character.ok(), await character.text()).toBe(true);
  const characterId = ((await character.json()) as { character: { id: string } }).character.id;

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  const avatar = page.locator(".vtt-party-rail").getByRole("button", { name: /Drag Hero/ });
  await expect(avatar).toHaveAttribute("draggable", "true");
  const viewport = page.locator(".scene-viewport");
  const box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  await avatar.dragTo(viewport, {
    targetPosition: { x: box!.width * 0.42, y: box!.height * 0.5 },
  });

  await expect(page.getByRole("button", { name: /Drag Hero, character token/ })).toBeVisible({
    timeout: 15_000,
  });
  const table = (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
    tokens: { name: string; characterId: string | null; x: number; y: number }[];
  };
  const token = table.tokens.find((entry) => entry.name === "Drag Hero");
  expect(token?.characterId).toBe(characterId);
});
