import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { io, type Socket } from "socket.io-client";

test("campaign source packs can be combined and changed independently", async ({ page }) => {
  const runId = Date.now().toString(36);
  const registration = await page.request.post("/api/auth/register", {
    data: {
      username: `packs_gm_${runId}`,
      displayName: "Source Packs GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registration.ok(), await registration.text()).toBe(true);
  await page.goto("/campaigns");
  await page.getByRole("button", { name: "Create campaign", exact: true }).click();
  await page.getByLabel("Campaign name").fill(`Source Packs ${runId}`);
  const packs = page.getByRole("group", { name: "Additional source packs" });
  await expect(
    packs
      .getByRole("group", { name: "Rulebooks" })
      .getByRole("checkbox", { name: "Impossible Magic" })
  ).toBeVisible();
  await expect(
    packs
      .getByRole("group", { name: "Adventure Paths" })
      .getByRole("checkbox", { name: "Abomination Vaults" })
  ).toBeVisible();
  await packs.getByRole("checkbox", { name: "Age of Ashes" }).check();
  await packs.getByRole("checkbox", { name: "Lost Omens Firebrands" }).check();
  await packs.getByRole("checkbox", { name: "Book of the Dead" }).check();
  await packs.getByRole("checkbox", { name: "Impossible Magic" }).check();
  await page.getByRole("button", { name: "Open the hall" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[^/?]+\?tab=party/);
  const campaignId = new URL(page.url()).pathname.split("/").pop();
  const campaignUrl = `/api/campaigns/${campaignId}`;
  const allPacks = ["age-of-ashes", "firebrands", "book-of-the-dead", "impossible-magic"];

  const archiveResponse = await page.request.get(`${campaignUrl}/export`);
  expect(archiveResponse.ok()).toBe(true);
  const archive = await archiveResponse.json();
  expect(archive.campaign.sourcePacks).toEqual(allPacks);
  const imported = await page.request.post("/api/campaigns/import", { data: archive });
  expect(imported.ok(), await imported.text()).toBe(true);
  expect((await imported.json()).campaign.sourcePacks).toEqual(allPacks);

  const created = await page.request.post("/api/characters", {
    data: { name: "Source Pack Hero", campaignId },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { character } = await created.json();
  expect(character.campaignSourcePacks).toEqual(allPacks);
  const characterUrl = `/api/characters/${character.id}`;
  const builderUrl = `/characters/${character.id}/edit`;
  await page.goto(builderUrl);
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Ancestry/ })
    .click();
  await expect(page.locator(".ancestry-grid").getByText("Skeleton", { exact: true })).toBeVisible();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Background/ })
    .click();
  await expect(page.getByText("Dragon Scholar", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Firebrand Follower", { exact: true }).first()).toBeVisible();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Class/ })
    .click();
  await expect(page.getByText("Necromancer", { exact: true }).first()).toBeVisible();

  const draft = {
    ...character.data,
    ancestryId: "anc:58rL5sg2y4arW1i5", // Skeleton, Book of the Dead
    backgroundId: "bg:GPI5kNu0xfom9kKa", // Dragon Scholar, Age of Ashes
  };
  const saved = await page.request.put(characterUrl, { data: { data: draft, force: true } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const grantCloak = () =>
    page.request.post(`${characterUrl}/items`, {
      data: { itemId: "item:GvAGrcl14Ywcgm2I", mode: "grant" }, // Armored Cloak, Firebrands
    });
  const granted = await grantCloak();
  expect(granted.ok(), await granted.text()).toBe(true);

  const search = await page.request.get(
    "/api/compendium/spells?core=1&legacy=0&sourcePacks=firebrands&q=Fashionista"
  );
  expect((await search.json()).items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "spell:W0YqtSVwfFImGgdK" })])
  );
  const withoutPack = await page.request.get(
    "/api/compendium/spells?core=1&legacy=0&sourcePacks=age-of-ashes&q=Fashionista"
  );
  expect((await withoutPack.json()).items).toEqual([]);

  await page.goto(`/campaigns/${campaignId}?tab=settings`);
  await expect(packs.getByRole("checkbox", { name: "Lost Omens Firebrands" })).toBeChecked();
  await packs.getByRole("checkbox", { name: "Lost Omens Firebrands" }).uncheck();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Campaign settings saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(packs.getByRole("checkbox", { name: "Lost Omens Firebrands" })).not.toBeChecked();
  await expect(packs.getByRole("checkbox", { name: "Age of Ashes" })).toBeChecked();
  await expect(packs.getByRole("checkbox", { name: "Book of the Dead" })).toBeChecked();
  await expect(packs.getByRole("checkbox", { name: "Impossible Magic" })).toBeChecked();

  expect((await grantCloak()).status()).toBe(400);
  const afterRemoval = (await (await page.request.get(characterUrl)).json()).character;
  expect(afterRemoval.data.equipment).toEqual(
    expect.arrayContaining([expect.objectContaining({ itemId: "item:GvAGrcl14Ywcgm2I" })])
  );
  expect(afterRemoval.campaignSourcePacks).toEqual([
    "age-of-ashes",
    "book-of-the-dead",
    "impossible-magic",
  ]);
  const savedAfterRemoval = await page.request.put(characterUrl, {
    data: {
      expectedRevision: afterRemoval.revision,
      data: { ...afterRemoval.data, play: { ...afterRemoval.data.play, hp: 4 } },
    },
  });
  expect(savedAfterRemoval.ok(), await savedAfterRemoval.text()).toBe(true);
  const savedAfterRemovalBody = (await savedAfterRemoval.json()) as {
    character: { data: { play: { hp: number } }; summary: { validationErrors?: number } };
  };
  expect(savedAfterRemovalBody.character.data.play.hp).toBe(4);
  expect(savedAfterRemovalBody.character.summary.validationErrors).toBeGreaterThan(0);
  await page.goto(builderUrl);
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Ancestry/ })
    .click();
  await expect(page.locator(".ancestry-grid").getByText("Skeleton", { exact: true })).toBeVisible();
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Background/ })
    .click();
  await expect(page.getByText("Dragon Scholar", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Firebrand Follower", { exact: true })).toHaveCount(0);
});

test("necromancer Create Thrall places rollable thrall tokens", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `thrall_gm_${runId}`,
      displayName: "Thrall GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Thrall Campaign ${runId}`, ruleset: "expanded" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: `Thrall Necromancer ${runId}`, campaignId },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const character = ((await characterResponse.json()) as { character: any }).character;
  const saved = await page.request.put(`/api/characters/${character.id}`, {
    data: {
      force: true,
      data: {
        ...character.data,
        level: 5,
        classId: "cls:x0vpqoK830wozKMH",
        keyAbility: "int",
        classChoices: {
          ...character.data.classChoices,
          "cf:lM2qUPIKrxDGp5HQ:necromancer-fatal-method": ["cf:vt0idZAV9EDD1UN1"],
          "cf:PGUiN4995rreH3aU:necromancer-grim-fascination": ["cf:qle7hjEReQK0nByC"],
        },
      },
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/characters/${character.id}`);
  await expect(page.getByRole("heading", { name: `Thrall Necromancer ${runId}` })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const createThrall = page.locator(".pb-spell-row").filter({ hasText: "Create Thrall" }).first();
  await expect(createThrall).toBeVisible({ timeout: 15_000 });
  await createThrall.getByRole("button", { name: "Cast", exact: true }).click();
  await expect(page.getByText("Place thralls on the map?")).toBeVisible();
  await page.getByLabel("Thralls to create").selectOption("3");
  await page.getByLabel("Thrall size").selectOption("small");
  await page.getByRole("button", { name: "Place 3 thralls" }).click();
  await expect(page.getByText("3 thralls placed on the map.")).toBeVisible({ timeout: 15_000 });

  const table = (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
    tokens: {
      id: string;
      name: string;
      ownerId: string | null;
      hpCurrent: number | null;
      hpMax: number | null;
      thrall?: {
        ownerCharacterId: string;
        level: number;
        spellAttack: number;
        damageDice: number;
        damageFormula: string;
        damageTypes: string[];
        speed: number;
        maxPerCast: number;
        size: string;
        grimFascination: string;
        puppeteer: boolean;
      } | null;
    }[];
  };
  const thralls = table.tokens.filter((token) => token.thrall);
  expect(thralls).toHaveLength(3);
  for (const thrall of thralls) {
    expect(thrall.name).toBe("Thrall");
    expect(thrall.hpCurrent).toBe(1);
    expect(thrall.hpMax).toBe(1);
    expect(thrall.thrall).toMatchObject({
      ownerCharacterId: character.id,
      level: 5,
      damageDice: 2,
      damageFormula: "2d6",
      speed: 15,
      maxPerCast: 3,
      size: "small",
      grimFascination: "spirit",
      puppeteer: true,
    });
    expect(thrall.thrall?.damageTypes).toEqual(
      expect.arrayContaining(["bludgeoning", "piercing", "slashing", "spirit", "void"])
    );
    expect(thrall.ownerId).toBeTruthy();
  }
  expect(new Set(thralls.map((token) => token.id)).size).toBe(3);

  await page.goto(`/campaigns/${campaignId}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.locator('.scene-token[aria-label*="Thrall"]').first().click();
  const sheet = page.locator(".core-token-panel .thrall-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Temporary character sheet");
  await expect(sheet).toContainText("Level -1");
  await expect(sheet).toContainText("2d6");
  await expect(sheet).toContainText("spirit");
  await sheet.getByRole("button", { name: /Strike \+/ }).click();
  const reveal = page.locator(".dice-roll-overlay");
  await expect(reveal).toBeVisible();
  await expect(reveal).toBeHidden({ timeout: 10_000 });
  await sheet.getByRole("button", { name: "2d6 spirit" }).click();
  await expect(reveal).toBeVisible();
  await expect(reveal).toBeHidden({ timeout: 10_000 });
});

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
  await expect(page.locator(".scene-ping.is-local .scene-ping-name")).toHaveText("GM");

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
  const gmPointerColor = await playerPage
    .locator(".scene-ping:not(.is-local)")
    .evaluate((element) => getComputedStyle(element).getPropertyValue("--pointer-color").trim());
  expect(gmPointerColor).toBe("#f2555a");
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

  // The player's initial tag comes from their display name, and their campaign
  // color stays the same when they point again later.
  await playerPage.keyboard.press("p");
  const playerMap = playerPage.locator(".scene-viewport");
  const playerBox = await playerMap.boundingBox();
  expect(playerBox).not.toBeNull();
  await playerPage.mouse.move(
    playerBox!.x + playerBox!.width * 0.5,
    playerBox!.y + playerBox!.height * 0.5
  );
  await playerPage.mouse.down({ button: "left" });
  await expect(playerPage.locator(".scene-ping.is-local .scene-ping-name")).toHaveText("PP");
  await expect(page.locator(".scene-ping:not(.is-local) .scene-ping-name")).toHaveText("PP");
  const firstPlayerColor = await page
    .locator(".scene-ping:not(.is-local)")
    .evaluate((element) => getComputedStyle(element).getPropertyValue("--pointer-color").trim());
  expect(firstPlayerColor).not.toBe("#f2555a");
  await playerPage.mouse.up({ button: "left" });
  await expect(page.locator(".scene-ping:not(.is-local)")).toHaveCount(0);

  await playerPage.mouse.down({ button: "left" });
  await expect(page.locator(".scene-ping:not(.is-local) .scene-ping-name")).toHaveText("PP");
  const secondPlayerColor = await page
    .locator(".scene-ping:not(.is-local)")
    .evaluate((element) => getComputedStyle(element).getPropertyValue("--pointer-color").trim());
  expect(secondPlayerColor).toBe(firstPlayerColor);
  await playerPage.mouse.up({ button: "left" });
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

test("a GM can resize a bestiary token from the map", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const user = {
    username: `resize_gm_${runId}`,
    displayName: "Resize GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };

  const registered = await page.request.post("/api/auth/register", { data: user });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaign = await page.request.post("/api/campaigns", {
    data: { name: `Token Resize ${runId}` },
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  const campaignId = ((await campaign.json()) as { campaign: { id: string } }).campaign.id;

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  await page.getByRole("button", { name: "Bestiary", exact: true }).click();
  await page.getByPlaceholder(/Search creatures/).fill("Air Scamp");
  const row = page.locator(".vtt-bestiary-row").filter({ hasText: "Air Scamp" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole("button", { name: "Add" }).click();

  const token = page.locator('.scene-token[aria-label*="Air Scamp"]');
  await expect(token).toBeVisible({ timeout: 15_000 });
  await token.click();
  const handle = page.getByRole("button", { name: /Resize Air Scamp token/ });
  await expect(handle).toBeVisible();

  const before = await token.boundingBox();
  const handleBox = await handle.boundingBox();
  expect(before).toBeTruthy();
  expect(handleBox).toBeTruthy();
  const startX = handleBox!.x + handleBox!.width / 2;
  const startY = handleBox!.y + handleBox!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 90, startY + 90, { steps: 8 });
  await page.mouse.up();

  await expect.poll(async () => (await token.boundingBox())!.width).toBeGreaterThan(before!.width);
  const table = (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
    tokens: { name: string; size: number }[];
  };
  expect(table.tokens.find((entry) => entry.name === "Air Scamp")?.size).toBeGreaterThan(1);
});

test("another player cannot roll from a character sheet they do not own", async ({
  page,
  browser,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `roll_gm_${runId}`,
    displayName: "Roll GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaign = await page.request.post("/api/campaigns", {
    data: { name: `Roll Ownership ${runId}` },
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  const created = (await campaign.json()) as {
    campaign: { id: string; inviteCode: string };
  };
  const campaignId = created.campaign.id;
  const character = await page.request.post("/api/characters", {
    data: { name: "Owned Hero", campaignId },
  });
  expect(character.ok(), await character.text()).toBe(true);
  const characterId = ((await character.json()) as { character: { id: string } }).character.id;

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const player = {
    username: `roll_player_${runId}`,
    displayName: "Roll Player",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const playerRegistered = await playerPage.request.post("/api/auth/register", {
    data: player,
  });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const joined = await playerPage.request.post("/api/campaigns/join", {
    data: { code: created.campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  await playerPage.goto(`/characters/${characterId}`);
  await expect(playerPage.getByRole("heading", { name: "Owned Hero" })).toBeVisible({
    timeout: 15_000,
  });
  await playerPage.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await expect(playerPage.getByText("This sheet is read-only.")).toBeVisible();
  await playerPage.getByRole("button", { name: "Roll Perception" }).click();
  await expect(
    playerPage.getByText("Only this character's owner or the GM can roll from this sheet.")
  ).toBeVisible();
  await expect(playerPage.locator(".dice-roll-overlay")).toHaveCount(0);
  await playerContext.close();
});

test("invite import accepts pasted Pathbuilder JSON and enforces the campaign ruleset", async ({
  page,
  browser,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `import_gm_${runId}`,
    displayName: "Import GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaign = await page.request.post("/api/campaigns", {
    data: { name: `Import Ruleset ${runId}`, ruleset: "core" },
  });
  expect(campaign.ok(), await campaign.text()).toBe(true);
  const created = (await campaign.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const build = {
    name: "Paste Hero",
    class: "Fighter",
    level: 1,
    ancestry: "Human",
    heritage: "Versatile Human",
    background: "Warrior",
    keyability: "str",
    abilities: {
      str: 18,
      dex: 14,
      con: 14,
      int: 10,
      wis: 12,
      cha: 8,
      breakdown: {
        ancestryFree: ["Str", "Dex"],
        ancestryBoosts: [],
        ancestryFlaws: [],
        backgroundBoosts: ["Str", "Con"],
        classBoosts: ["Str"],
        mapLevelledBoosts: { "1": ["Str", "Dex", "Con", "Wis"] },
      },
    },
    proficiencies: { athletics: 2, acrobatics: 2 },
    feats: [["Toughness", null, "General Feat", 1]],
    equipment: [["Backpack", 1, "Invested"]],
    weapons: [],
    armor: [],
    money: { gp: 5, sp: 0, cp: 0 },
    spellCasters: [],
    focus: {},
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const player = {
    username: `imp_pl_${runId}`,
    displayName: "Import Player",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const playerRegistered = await playerPage.request.post("/api/auth/register", {
    data: player,
  });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);

  await playerPage.goto(`/join/${created.campaign.inviteCode}`);
  await expect(playerPage.getByRole("heading", { name: "How are you joining?" })).toBeVisible({
    timeout: 15_000,
  });
  await playerPage.getByRole("button", { name: /Import from Pathbuilder/ }).click();
  const jsonField = playerPage.getByLabel("Or paste the JSON");
  await jsonField.fill(JSON.stringify({ success: true, build: { ...build, ancestry: "Strix" } }));
  await playerPage.getByRole("button", { name: /Request GM approval/ }).click();
  const importError = playerPage.locator(".auth-error");
  await expect(importError).toContainText("outside Core Remastered", { timeout: 15_000 });
  await expect(importError).toContainText("Strix");

  await jsonField.fill(JSON.stringify({ success: true, build }));
  await playerPage.getByRole("button", { name: /Request GM approval/ }).click();
  await expect(
    playerPage.getByRole("heading", { name: "Paste Hero is waiting for approval." })
  ).toBeVisible({ timeout: 15_000 });

  const pendingResponse = await page.request.get(
    `/api/campaigns/${created.campaign.id}/join-requests`
  );
  expect(pendingResponse.ok(), await pendingResponse.text()).toBe(true);
  const pendingBody = (await pendingResponse.json()) as {
    requests: { id: string; characterName: string }[];
  };
  const pending = pendingBody.requests.find((entry) => entry.characterName === "Paste Hero");
  expect(pending).toBeDefined();
  const approved = await page.request.post(
    `/api/campaigns/${created.campaign.id}/join-requests/${pending!.id}/approve`
  );
  expect(approved.ok(), await approved.text()).toBe(true);

  await expect(
    playerPage.getByRole("heading", { name: `You're already in Import Ruleset ${runId}.` })
  ).toBeVisible({ timeout: 15_000 });
  await playerContext.close();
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

test("GM long rests the whole party from the party tab", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `rest_gm_${runId}`,
    displayName: "Rest GM",
    password: "e2e-password-123",
  };

  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Rest Isolation ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;

  const createHero = async (name: string) => {
    const response = await page.request.post("/api/characters", {
      data: { name, campaignId },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { character: { id: string } }).character.id;
  };

  const first = await createHero("Bruised Hero");
  await createHero("Fresh Hero");

  const heroResponse = await page.request.get(`/api/characters/${first}`);
  const hero = (await heroResponse.json()) as {
    character: { data: { play: Record<string, unknown> } };
  };
  hero.character.data.play.hp = 0;
  hero.character.data.play.tempHp = 3;
  hero.character.data.play.conditions = [{ name: "Fatigued", value: null, duration: null }];
  const save = await page.request.put(`/api/characters/${first}`, {
    data: { data: hero.character.data, force: true },
  });
  expect(save.ok(), await save.text()).toBe(true);

  await page.goto(`/campaigns/${campaignId}?tab=party`);
  const restButton = page.getByRole("button", { name: "Long rest party" });
  await expect(restButton).toBeVisible();

  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("long rest");
    expect(dialog.message()).not.toContain("campaign date");
    void dialog.accept();
  });
  await restButton.click();
  await expect(page.getByText(/Long rest complete for 2 characters/)).toBeVisible();

  const restedResponse = await page.request.get(`/api/characters/${first}`);
  const rested = (await restedResponse.json()) as {
    character: {
      data: { play: { tempHp: number; conditions: { name: string }[] } };
      summary: { currentHp: number; hp: number };
    };
  };
  expect(rested.character.data.play.tempHp).toBe(0);
  expect(rested.character.data.play.conditions.some((entry) => entry.name === "Fatigued")).toBe(
    false
  );
  expect(rested.character.summary.currentHp).toBe(rested.character.summary.hp);
});

test("action skill checks roll from the character's current skill", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `action_gm_${runId}`,
    displayName: "Action Roll GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const classes = JSON.parse(
    fs.readFileSync(path.resolve("data", "compendium", "classes.json"), "utf8")
  ) as { id: string; name: string }[];
  const fighterId = classes.find((entry) => entry.name === "Fighter")!.id;

  const created = await page.request.post("/api/characters", {
    data: { name: "Action Roll Hero" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const character = (await created.json()) as {
    character: { id: string; data: Record<string, unknown> };
  };
  const draft = character.character.data as {
    classId: string | null;
    level: number;
    keyAbility: string | null;
    skills: { trained: string[] };
  };
  draft.classId = fighterId;
  draft.level = 1;
  draft.keyAbility = "str";
  draft.skills.trained = ["athletics"];
  const saved = await page.request.put(`/api/characters/${character.character.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/characters/${character.character.id}`);
  await expect(page.getByRole("heading", { name: "Action Roll Hero" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByPlaceholder("Search actions").fill("Long Jump");
  const row = page.locator(".pb-action-row").filter({ hasText: "Long Jump" }).first();
  const roll = row.getByRole("button", { name: "Roll Long Jump Athletics check" });
  await expect(roll).toBeVisible();
  await roll.click();
  await expect(page.getByText(/Long Jump \(Athletics\):/)).toBeVisible({ timeout: 15_000 });
});

test("players adjust their purse from the sheet and the GM gets a private chat notice", async ({
  page,
  browser,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `purse_gm_${runId}`,
    displayName: "Purse GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Purse Isolation ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (await campaignResponse.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const player = {
    username: `purse_pl_${runId}`,
    displayName: "Purse Player",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const playerRegistered = await playerPage.request.post("/api/auth/register", { data: player });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const joined = await playerPage.request.post("/api/campaigns/join", {
    data: { code: campaign.campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  const created = await playerPage.request.post("/api/characters", {
    data: { name: "Purse Hero", campaignId: campaign.campaign.id },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const characterId = ((await created.json()) as { character: { id: string } }).character.id;

  await page.goto(`/campaigns/${campaign.campaign.id}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  await playerPage.goto(`/characters/${characterId}`);
  await expect(playerPage.getByRole("heading", { name: "Purse Hero" })).toBeVisible({
    timeout: 15_000,
  });
  await playerPage.getByRole("button", { name: "Inventory", exact: true }).click();
  await playerPage.getByRole("button", { name: "Edit money" }).click();
  await expect(playerPage.getByText("Saving sends the GM a private chat notice.")).toBeVisible();
  await playerPage.getByLabel("Gold coins").fill("12");
  await playerPage.getByRole("button", { name: "Save money" }).click();

  const notice = page.locator(".chat-message.is-system").filter({ hasText: "Purse" });
  await expect(notice).toContainText("Purse Hero's purse", { timeout: 15_000 });
  await expect(notice).toContainText("+12 gp");
  await expect(playerPage.locator(".pb-currency").first()).toContainText("12");

  await playerPage.goto(`/campaigns/${campaign.campaign.id}?tab=table`);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });
  await expect(playerPage.locator(".chat-message.is-system")).toHaveCount(0);
  await playerContext.close();
});

test("invite page lets a player bring an unassigned character", async ({ page, browser }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `join_gm_${runId}`,
    displayName: "Join GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Join Existing ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (await campaignResponse.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const player = {
    username: `join_pl_${runId}`,
    displayName: "Join Player",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const playerRegistered = await playerPage.request.post("/api/auth/register", { data: player });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const created = await playerPage.request.post("/api/characters", {
    data: { name: "Waiting Hero" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const characterId = ((await created.json()) as { character: { id: string } }).character.id;

  await playerPage.goto(`/join/${campaign.campaign.inviteCode}`);
  await expect(playerPage.getByRole("heading", { name: "How are you joining?" })).toBeVisible({
    timeout: 15_000,
  });
  const existingChoice = playerPage.getByRole("button", {
    name: /Bring an existing character/,
  });
  await expect(existingChoice).toBeEnabled();
  await expect(existingChoice).toContainText("1 unassigned hero ready");
  await existingChoice.click();

  const row = playerPage.locator(".join-character-row").filter({ hasText: "Waiting Hero" });
  await expect(row).toBeVisible();
  await row.click();

  await expect(playerPage).toHaveURL(new RegExp(`/characters/${characterId}/edit$`), {
    timeout: 15_000,
  });
  await expect(playerPage.getByLabel("Character name")).toHaveValue("Waiting Hero");
  const attached = await playerPage.request.get(`/api/characters/${characterId}`);
  const body = (await attached.json()) as { character: { campaignId: string | null } };
  expect(body.character.campaignId).toBe(campaign.campaign.id);
  await playerContext.close();
});

test("dashboard accepts a pasted Pathbuilder JSON export", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `paste_gm_${runId}`,
    displayName: "Paste GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  await page.goto("/campaigns");
  await page.getByRole("button", { name: "Import Pathbuilder" }).click();
  const dialog = page.getByRole("dialog", { name: "Import from Pathbuilder" });
  await expect(dialog).toBeVisible();
  const fixture = fs.readFileSync(path.resolve("tests/e2e/fixtures/pathbuilder.json"), "utf8");
  await dialog.getByLabel("Or paste the JSON").fill(fixture);
  const importButton = dialog.getByRole("button", { name: "Import character" });
  await expect(importButton).toBeEnabled();
  await importButton.click();
  await expect(dialog.getByText("Imported Pathbuilder E2E Hero.")).toBeVisible({
    timeout: 15_000,
  });
  await dialog.getByRole("button", { name: "Open builder" }).click();
  await expect(page).toHaveURL(/\/characters\/[^/]+\/edit$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible({
    timeout: 15_000,
  });
});

test("advanced map layers do not leak fog-hidden tokens to players", async ({ page, browser }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `layers_gm_${runId}`,
      displayName: "Layers GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Map Layers ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (await campaignResponse.json()) as {
    campaign: { id: string; inviteCode: string };
  };
  const heroResponse = await page.request.post("/api/characters", {
    data: { name: "Fog Hero", campaignId: campaign.campaign.id },
  });
  expect(heroResponse.ok(), await heroResponse.text()).toBe(true);

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const playerRegistered = await playerContext.request.post("/api/auth/register", {
    data: {
      username: `layers_p_${runId}`,
      displayName: "Layers Player",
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
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const addToken = page.getByRole("dialog", { name: "Add a token" });
  await expect(addToken).toBeVisible();
  await addToken
    .locator(".token-add-row")
    .filter({ has: page.locator("strong", { hasText: /^Fog Hero$/ }) })
    .getByRole("button", { name: "Place" })
    .click();
  await expect(page.locator('.scene-token[aria-label*="Fog Hero"]')).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(page.locator(".scene-token-name")).toHaveCount(0);
  await page.locator('.scene-token[aria-label*="Fog Hero"]').hover();
  await expect(page.getByRole("tooltip")).toContainText("Fog Hero");

  await playerPage.goto(`/campaigns/${campaign.campaign.id}?tab=table`);
  await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
    timeout: 15_000,
  });
  await expect(playerPage.locator('.scene-token[aria-label*="Fog Hero"]')).toHaveCount(0);

  const tableResponse = await page.request.get(`/api/campaigns/${campaign.campaign.id}/table`);
  expect(tableResponse.ok(), await tableResponse.text()).toBe(true);
  const table = (await tableResponse.json()) as { scenes: { id: string }[] };
  const sceneId = table.scenes[0]?.id;
  expect(sceneId).toBeTruthy();

  const campaignPatch = await page.request.patch(`/api/campaigns/${campaign.campaign.id}`, {
    data: {
      mapLayersEnabled: true,
      mapLayers: { walls: false, props: false, lighting: true, collision: false },
    },
  });
  expect(campaignPatch.ok(), await campaignPatch.text()).toBe(true);
  const scenePatch = await page.request.patch(`/api/scenes/${sceneId}`, {
    data: {
      losEnabled: true,
      visionScope: "per-player",
      mapLayers: { walls: false, props: false, lighting: true, collision: false },
    },
  });
  expect(scenePatch.ok(), await scenePatch.text()).toBe(true);

  // The player already has the scene open. The scene update must not reveal the
  // GM-owned token through fog, even though dynamic LOS is now enabled.
  await playerPage.waitForTimeout(300);
  await expect(playerPage.locator('.scene-token[aria-label*="Fog Hero"]')).toHaveCount(0);
  await playerContext.close();
});

test("monster statblocks are visible to the GM only", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registeredGm = await page.request.post("/api/auth/register", {
    data: {
      username: `sb_gm_${runId}`,
      displayName: "Statblock GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registeredGm.ok(), await registeredGm.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Statblock Privacy ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (
    (await campaignResponse.json()) as { campaign: { id: string; inviteCode: string } }
  ).campaign;

  const playerContext = await browser.newContext();
  try {
    const playerRequest = playerContext.request;
    const registeredPlayer = await playerRequest.post("/api/auth/register", {
      data: {
        username: `sb_p_${runId}`,
        displayName: "Statblock Player",
        password: "e2e-password-123",
      },
    });
    expect(registeredPlayer.ok(), await registeredPlayer.text()).toBe(true);
    const joined = await playerRequest.post("/api/campaigns/join", {
      data: { code: campaign.inviteCode },
    });
    expect(joined.ok(), await joined.text()).toBe(true);

    // Reveal the map so the player can select the monster token.
    const tableResponse = await page.request.get(`/api/campaigns/${campaign.id}/table`);
    expect(tableResponse.ok(), await tableResponse.text()).toBe(true);
    const table = (await tableResponse.json()) as { scenes: { id: string }[] };
    const sceneId = table.scenes[0]?.id;
    expect(sceneId).toBeTruthy();
    const scenePatch = await page.request.patch(`/api/scenes/${sceneId}`, {
      data: { fogEnabled: false },
    });
    expect(scenePatch.ok(), await scenePatch.text()).toBe(true);

    const hero = await page.request.post("/api/characters", {
      data: { name: "Pinned Test Hero", campaignId: campaign.id },
    });
    expect(hero.ok(), await hero.text()).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/campaigns/${campaign.id}?tab=table`);
    await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Bestiary", exact: true }).click();
    await page.getByPlaceholder(/Search creatures/).fill("Air Scamp");
    const row = page.locator(".vtt-bestiary-row").filter({ hasText: "Air Scamp" });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: "Close bestiary" }).click();

    const gmToken = page.locator('.scene-token[aria-label*="Air Scamp"]');
    await expect(gmToken).toBeVisible({ timeout: 15_000 });
    await gmToken.click();
    const gmPanel = page.locator(".core-token-panel");
    await expect(gmPanel).toBeVisible();
    await gmPanel.getByText("Monster statblock", { exact: true }).click();
    await expect(gmPanel.locator(".monster-stat-grid")).toBeVisible({ timeout: 15_000 });

    const playerPage = await playerContext.newPage();
    const monsterRequests: string[] = [];
    playerPage.on("request", (request) => {
      if (request.url().includes("/api/compendium/monsters/")) monsterRequests.push(request.url());
    });
    await playerPage.goto(`/campaigns/${campaign.id}?tab=table`);
    await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
      timeout: 15_000,
    });
    const playerToken = playerPage.locator('.scene-token[aria-label*="Air Scamp"]');
    await expect(playerToken).toBeVisible({ timeout: 15_000 });
    await playerToken.click();
    const playerPanel = playerPage.locator(".core-token-panel");
    await expect(playerPanel).toBeVisible();
    await expect(playerPanel).toContainText("Air Scamp");
    await expect(playerPanel.locator(".core-token-statblock")).toHaveCount(0);
    await expect(playerPanel.getByText("Monster statblock")).toHaveCount(0);
    await expect(playerPanel.locator(".monster-stat-grid")).toHaveCount(0);
    await expect(playerPanel.locator(".monster-actions")).toHaveCount(0);
    await expect(playerPanel.locator(".core-token-head .tiny")).toHaveText("Token");
    await playerPage.waitForTimeout(300);
    expect(monsterRequests).toEqual([]);

    await page.getByRole("button", { name: "Add token", exact: true }).click();
    const addToken = page.getByRole("dialog", { name: "Add a token" });
    await addToken
      .locator(".token-add-row")
      .filter({ hasText: "Pinned Test Hero" })
      .getByRole("button", { name: "Place" })
      .click();
    const heroToken = page.getByRole("button", { name: /Pinned Test Hero, character token/ });
    await expect(heroToken).toBeVisible();

    await gmToken.click();
    await gmPanel.getByRole("checkbox", { name: "GM only" }).uncheck();
    await gmPanel.getByRole("button", { name: "Pin token", exact: true }).click();
    const shelf = page.getByRole("complementary", { name: "Pinned tokens", exact: true });
    const pinned = shelf.getByRole("complementary", { name: "Air Scamp token details" });
    await expect(pinned.getByText("Public", { exact: true })).toBeVisible();
    await pinned.getByText("Monster statblock", { exact: true }).click();
    await expect(pinned.locator(".monster-stat-grid")).toBeVisible();
    const monsterHp = await pinned.getByLabel("Current hit points").inputValue();

    await heroToken.click();
    const selected = page.getByRole("complementary", { name: "Pinned Test Hero token details" });
    await expect(selected).toBeVisible();
    await expect(pinned.locator(".monster-stat-grid")).toBeVisible();
    const heroHp = selected.getByLabel("Current hit points");
    const startingHp = Number(await heroHp.inputValue());
    const hpStep = startingHp === 0 ? 1 : -1;
    await selected.getByRole("button", { name: hpStep === 1 ? "+1" : "-1", exact: true }).click();
    await expect(heroHp).toHaveValue(String(startingHp + hpStep));
    await expect(pinned.getByLabel("Current hit points")).toHaveValue(monsterHp);
    // With a sheet pinned beside the map, the selected token starts as vitals only.
    await expect(selected.getByText("Token settings", { exact: true })).toBeHidden();
    await selected.getByRole("button", { name: "Show all controls" }).click();
    await expect(selected.getByText("Token settings", { exact: true })).toBeVisible();
    await expect(pinned.getByRole("button", { name: "Show all controls" })).toBeHidden();

    await pinned.getByRole("button", { name: "Locate on map" }).click();
    await expect(selected).toBeVisible();
    await pinned.getByRole("button", { name: "+9", exact: true }).first().click();
    await expect(page.getByRole("region", { name: /Air Scamp: Jaws attack roll/ })).toBeVisible();

    await selected.getByRole("button", { name: "Pin token", exact: true }).click();
    await shelf.getByRole("button", { name: /Air Scamp.* HP/ }).click();
    await expect(pinned.locator(".monster-stat-grid")).toBeVisible();

    await page.setViewportSize({ width: 900, height: 800 });
    const paneSwitch = page.getByRole("group", { name: "Token details view" });
    await paneSwitch.getByRole("button", { name: "Selected", exact: true }).click();
    await expect(selected).toBeVisible();
    await expect(pinned).toBeHidden();
    await paneSwitch.getByRole("button", { name: "Pinned (2)", exact: true }).click();
    await expect(pinned).toBeVisible();
    await expect(selected).toBeHidden();

    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await page.getByRole("button", { name: "Preview as player" }).click();
    await expect(shelf).toBeHidden();
    await page.getByRole("button", { name: "Exit preview" }).click();
    await expect(pinned).toBeVisible();
  } finally {
    await playerContext.close();
  }
});

test("player-facing fog is fully opaque in dynamic and manual reveal modes", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  try {
    const gm = gmContext.request;
    const registeredGm = await gm.post("/api/auth/register", {
      data: {
        username: `fog_gm_${runId}`,
        displayName: "Fog Opacity GM",
        password: "e2e-password-123",
        bootstrapToken: "e2e-bootstrap-token",
      },
    });
    expect(registeredGm.ok(), await registeredGm.text()).toBe(true);
    const campaignResponse = await gm.post("/api/campaigns", {
      data: { name: `Fog Opacity ${runId}`, ruleset: "expanded" },
    });
    expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
    const campaign = (
      (await campaignResponse.json()) as { campaign: { id: string; inviteCode: string } }
    ).campaign;
    const layers = await gm.patch(`/api/campaigns/${campaign.id}`, {
      data: {
        mapLayersEnabled: true,
        mapLayers: { walls: true, props: true, lighting: true, collision: false },
      },
    });
    expect(layers.ok(), await layers.text()).toBe(true);
    const sceneResponse = await gm.post(`/api/campaigns/${campaign.id}/scenes`, {
      data: {
        name: "Fog Map",
        imageUrl: "/maps/academy-little-fish.jpg",
        width: 1400,
        height: 1000,
        gridSize: 70,
        losEnabled: true,
        activate: true,
      },
    });
    expect(sceneResponse.ok(), await sceneResponse.text()).toBe(true);
    const scene = ((await sceneResponse.json()) as { scene: { id: string } }).scene;

    const player = playerContext.request;
    const registeredPlayer = await player.post("/api/auth/register", {
      data: {
        username: `fog_player_${runId}`,
        displayName: "Fog Opacity Player",
        password: "e2e-password-123",
      },
    });
    expect(registeredPlayer.ok(), await registeredPlayer.text()).toBe(true);
    const joined = await player.post("/api/campaigns/join", {
      data: { code: campaign.inviteCode },
    });
    expect(joined.ok(), await joined.text()).toBe(true);

    const fogPixel = (target: import("@playwright/test").Page) =>
      target.locator(".fog-canvas").evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Fog canvas has no 2D context.");
        const data = context.getImageData(
          Math.floor(canvas.width / 2),
          Math.floor(canvas.height / 2),
          1,
          1
        ).data;
        return [data[0], data[1], data[2], data[3]];
      });

    const playerPage = await playerContext.newPage();
    await playerPage.goto(`/campaigns/${campaign.id}?tab=table`);
    await expect(playerPage.locator(".core-connection")).toHaveClass(/is-online/, {
      timeout: 15_000,
    });
    await expect.poll(() => fogPixel(playerPage)).toEqual([5, 7, 11, 255]);

    const gmPage = await gmContext.newPage();
    await gmPage.goto(`/campaigns/${campaign.id}?tab=table`);
    await expect(gmPage.locator(".core-connection")).toHaveClass(/is-online/, {
      timeout: 15_000,
    });
    await expect.poll(async () => (await fogPixel(gmPage))[3]).toBeLessThan(255);

    const manual = await gm.patch(`/api/scenes/${scene.id}`, { data: { losEnabled: false } });
    expect(manual.ok(), await manual.text()).toBe(true);
    await expect.poll(() => fogPixel(playerPage)).toEqual([5, 7, 11, 255]);

    const dynamic = await gm.patch(`/api/scenes/${scene.id}`, { data: { losEnabled: true } });
    expect(dynamic.ok(), await dynamic.text()).toBe(true);
    await playerPage.goto(`/play/${campaign.id}`);
    await expect(playerPage.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => fogPixel(playerPage)).toEqual([5, 7, 11, 255]);
  } finally {
    await gmContext.close();
    await playerContext.close();
  }
});

test("GM can stack tokens on an occupied player square", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registeredGm = await page.request.post("/api/auth/register", {
    data: {
      username: `stack_gm_${runId}`,
      displayName: "Stack GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registeredGm.ok(), await registeredGm.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Token Stacking ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaign = (
    (await campaignResponse.json()) as {
      campaign: { id: string; inviteCode: string };
    }
  ).campaign;
  // A 19×13 grid puts the scene center on an exact grid-cell center.
  const sceneResponse = await page.request.post(`/api/campaigns/${campaign.id}/scenes`, {
    data: {
      name: "Stacking Court",
      width: 1330,
      height: 910,
      gridSize: 70,
      activate: true,
    },
  });
  expect(sceneResponse.ok(), await sceneResponse.text()).toBe(true);
  const scene = ((await sceneResponse.json()) as { scene: { id: string } }).scene;

  const playerContext = await browser.newContext();
  try {
    const player = playerContext.request;
    const registeredPlayer = await player.post("/api/auth/register", {
      data: {
        username: `stk_p_${runId}`,
        displayName: "Stack Player",
        password: "e2e-password-123",
      },
    });
    expect(registeredPlayer.ok(), await registeredPlayer.text()).toBe(true);
    const joined = await player.post("/api/campaigns/join", {
      data: { code: campaign.inviteCode },
    });
    expect(joined.ok(), await joined.text()).toBe(true);
    const heroName = `Stack Hero ${runId}`;
    const heroResponse = await player.post("/api/characters", {
      data: { name: heroName, campaignId: campaign.id },
    });
    expect(heroResponse.ok(), await heroResponse.text()).toBe(true);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/campaigns/${campaign.id}`);
    await expect(page.locator(".core-connection")).toHaveClass(/is-online/, {
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Add token", exact: true }).click();
    const addDialog = page.getByRole("dialog", { name: "Add a token" });
    await expect(addDialog).toBeVisible();
    const heroRow = addDialog.locator(".token-add-row").filter({ hasText: heroName });
    await expect(heroRow).toBeVisible();
    await heroRow.getByRole("button", { name: "Place" }).click();
    const heroToken = page.locator(`.scene-token[aria-label*="${heroName}"]`);
    await expect(heroToken).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Bestiary", exact: true }).click();
    await page.getByPlaceholder(/Search creatures/).fill("Spider Swarm");
    const monsterRow = page.locator(".vtt-bestiary-row").filter({ hasText: "Spider Swarm" });
    await expect(monsterRow).toBeVisible({ timeout: 15_000 });
    await monsterRow.getByRole("button", { name: "Add" }).click();
    const spiderToken = page.locator('.scene-token[aria-label*="Spider Swarm"]');
    await expect(spiderToken).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Close bestiary" }).click();

    const tokenPositions = async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaign.id}/table`)
      ).json()) as {
        tokens: { id: string; name: string; x: number; y: number; sceneId: string }[];
      };
      const hero = table.tokens.find((entry) => entry.name === heroName);
      const spider = table.tokens.find((entry) => entry.name === "Spider Swarm");
      return { hero, spider };
    };
    const dragCenter = async (locator: typeof heroToken, dx: number, dy: number) => {
      const box = await locator.boundingBox();
      expect(box).toBeTruthy();
      const x = box!.x + box!.width / 2;
      const y = box!.y + box!.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 12 });
      await page.mouse.up();
    };

    // Move the spider off the hero first so the drag back proves stacking works.
    const initialSpiderBox = await spiderToken.boundingBox();
    expect(initialSpiderBox).toBeTruthy();
    await dragCenter(spiderToken, -140, 90);
    await expect
      .poll(async () => {
        const { hero, spider } = await tokenPositions();
        return Boolean(hero && spider && (hero.x !== spider.x || hero.y !== spider.y));
      })
      .toBe(true);
    await expect
      .poll(async () => {
        const box = await spiderToken.boundingBox();
        return box ? Math.abs(box.x - initialSpiderBox!.x) : 0;
      })
      .toBeGreaterThan(20);

    const heroBox = await heroToken.boundingBox();
    const spiderBox = await spiderToken.boundingBox();
    expect(heroBox).toBeTruthy();
    expect(spiderBox).toBeTruthy();
    const spiderCenter = {
      x: spiderBox!.x + spiderBox!.width / 2,
      y: spiderBox!.y + spiderBox!.height / 2,
    };
    await page.mouse.move(spiderCenter.x, spiderCenter.y);
    await page.mouse.down();
    await page.mouse.move(heroBox!.x + heroBox!.width / 2, heroBox!.y + heroBox!.height / 2, {
      steps: 12,
    });
    await page.mouse.up();
    await expect
      .poll(async () => {
        const { hero, spider } = await tokenPositions();
        return Boolean(hero && spider && hero.x === spider.x && hero.y === spider.y);
      })
      .toBe(true);

    // Keyboard movement allows the GM to step back onto the occupied square too.
    await spiderToken.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => {
        const { hero, spider } = await tokenPositions();
        return Boolean(hero && spider && spider.x > hero.x);
      })
      .toBe(true);
    await page.keyboard.press("ArrowLeft");
    await expect
      .poll(async () => {
        const { hero, spider } = await tokenPositions();
        return Boolean(hero && spider && hero.x === spider.x && hero.y === spider.y);
      })
      .toBe(true);
  } finally {
    await playerContext.close();
  }
});

test("sheet exposes recovery and turn-effect controls", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `play_state_${runId}`,
      displayName: "Play State GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Play State ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const heroResponse = await page.request.post("/api/characters", {
    data: { name: "Play State Hero", campaignId },
  });
  expect(heroResponse.ok(), await heroResponse.text()).toBe(true);
  const heroId = ((await heroResponse.json()) as { character: { id: string } }).character.id;

  const readCharacter = async () => {
    const response = await page.request.get(`/api/characters/${heroId}`);
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()) as {
      character: { data: { play: Record<string, unknown> } };
    };
  };

  await page.goto(`/characters/${heroId}`);
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recovery" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Turn effects" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Treat Wounds", exact: true })).toBeDisabled();

  await page.getByLabel("Temporary hit points").fill("5");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect.poll(async () => (await readCharacter()).character.data.play.tempHp).toBe(5);

  const fastHealing = page.getByRole("spinbutton", { name: "Fast healing", exact: true });
  await fastHealing.fill("2");
  await fastHealing.press("Tab");
  await expect.poll(async () => (await readCharacter()).character.data.play.fastHealing).toBe(2);

  await page.getByLabel("Persistent damage formula").fill("1d6");
  await page.getByLabel("Persistent damage type").selectOption("fire");
  await page.getByLabel("Persistent damage flat-check DC").fill("15");
  await page.locator(".turn-effects-add").getByRole("button", { name: "Add" }).click();
  await expect
    .poll(async () => {
      const character = await readCharacter();
      const instances = character.character.data.play.persistentDamage as
        { formula: string; type: string }[] | undefined;
      return instances?.[0]?.formula === "1d6" && instances?.[0]?.type === "fire";
    })
    .toBe(true);

  const recoverySheet = await readCharacter();
  const recoveryDraft = JSON.parse(JSON.stringify(recoverySheet.character.data)) as {
    skills: { trained: string[] };
    play: Record<string, unknown>;
  };
  recoveryDraft.skills.trained = ["medicine"];
  recoveryDraft.play.hp = 1;
  await page.request.put(`/api/characters/${heroId}`, {
    data: { data: recoveryDraft, force: true },
  });
  await page.reload();
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await expect(page.getByRole("button", { name: "Treat Wounds", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Treat Wounds", exact: true }).click();
  await page.getByRole("button", { name: "Roll Treat Wounds", exact: true }).click();
  await expect(page.locator(".pb-recovery-result")).toContainText(
    "Treat Wounds on Play State Hero",
    { timeout: 15_000 }
  );
  await expect
    .poll(async () => (await readCharacter()).character.data.play.treatWoundsImmune)
    .toBe(true);

  const refocusSheet = await page.request.get(`/api/characters/${heroId}`);
  const refocusDraft = JSON.parse(
    JSON.stringify(((await refocusSheet.json()) as { character: { data: unknown } }).character.data)
  ) as {
    spells: { focus: string[] };
    play: Record<string, unknown>;
  };
  refocusDraft.spells.focus = ["spell:zNN9212H2FGfM7VS", "spell:jFmWSIpJGGebm6y"];
  refocusDraft.play.focusPoints = 0;
  refocusDraft.play.focusSpentSinceRefocus = 0;
  await page.request.put(`/api/characters/${heroId}`, {
    data: { data: refocusDraft, force: true },
  });
  await page.reload();
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Status", exact: true }).click();
  const refocusPanel = page.getByTestId("refocus-panel");
  await expect(refocusPanel).toBeVisible();
  await expect(refocusPanel).toContainText("Focus 0 / 2");
  await refocusPanel.getByRole("button", { name: "Refocus", exact: true }).click();
  await expect.poll(async () => (await readCharacter()).character.data.play.focusPoints).toBe(1);
  await expect(refocusPanel).toContainText("Restored 1 Focus Point (0 → 1).");
  await refocusPanel.getByRole("button", { name: "Refocus", exact: true }).click();
  await expect.poll(async () => (await readCharacter()).character.data.play.focusPoints).toBe(2);
  await expect(refocusPanel.getByRole("button", { name: "Refocus", exact: true })).toBeDisabled();
  await expect(refocusPanel).toContainText("Focus pool is full.");
});

test("sheet surfaces Drained HP loss, derived Encumbered, two-hand damage, and Reflex alternatives", async ({
  page,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `sprint9_gm_${runId}`,
      displayName: "Sprint 9 GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const demo = await page.request.post("/api/campaigns/demo");
  expect(demo.status(), await demo.text()).toBe(201);
  const campaignId = ((await demo.json()) as { campaign: { id: string } }).campaign.id;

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

  const bastardSwordId = await equipmentId("Bastard Sword");
  const chainMailId = await equipmentId("Chain Mail");
  const tableResponse = await page.request.get(`/api/campaigns/${campaignId}/table`);
  expect(tableResponse.ok()).toBe(true);
  const table = (await tableResponse.json()) as {
    characters: {
      id: string;
      name: string;
      data: {
        level: number;
        equipment: Record<string, unknown>[];
        play: Record<string, unknown>;
        wealthBudgetCp: number | null;
      };
      summary: { hp: number };
    }[];
  };
  const hero = table.characters.find((entry) => entry.name === "Torvald Ironbraid");
  if (!hero) throw new Error("Demo campaign did not include Torvald Ironbraid");
  const maxHp = hero.summary.hp;
  const level = hero.data.level;
  const draft = JSON.parse(JSON.stringify(hero.data)) as typeof hero.data;
  draft.play.hp = null;
  draft.play.conditions = [];
  draft.wealthBudgetCp = null;
  draft.equipment = [
    ...draft.equipment,
    { itemId: bastardSwordId, quantity: 1, equipped: true, invested: false, runes: [] },
    { itemId: chainMailId, quantity: 10, equipped: false, invested: false, runes: [] },
  ];
  const saved = await page.request.put(`/api/characters/${hero!.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/characters/${hero!.id}`);
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  const bastardRow = page.locator(".pb-weapon-row").filter({ hasText: "Bastard Sword" });
  await expect(bastardRow).toBeVisible({ timeout: 15_000 });
  await expect(bastardRow).toContainText(/Two-handed 1d12/);
  await expect(bastardRow.getByRole("button", { name: /^2H 1d12/ })).toBeVisible();

  // Defense details moved into a collapsible section on the Play tab.
  await page.locator(".pb-defense-fold > summary").click();
  const reflexHint = page.locator(".pb-hint").filter({ hasText: "Reflex alternatives:" });
  await expect(reflexHint).toBeVisible();
  await expect(reflexHint).toContainText("vs damaging effects (Bulwark)");
  await expect(reflexHint).toContainText("vs damaging area effects");
  await page.getByRole("button", { name: "More sheet tools" }).click();
  await page.getByRole("menuitem", { name: "Show the math" }).click();
  const mathDialog = page.getByRole("dialog", { name: "Show the math" });
  await expect(mathDialog).toBeVisible();
  await expect(mathDialog).toContainText("Reflex alternatives:");
  await page.keyboard.press("Escape");
  await expect(mathDialog).toBeHidden();

  await page.getByRole("button", { name: "Status", exact: true }).click();
  const encumberedRow = page.locator(".pb-condition").filter({ hasText: "Encumbered" });
  await expect(encumberedRow).toBeVisible();
  await expect(encumberedRow).toContainText("From carried Bulk");
  await expect(encumberedRow).toContainText(/Clumsy 1 and .?10 feet Speed/);

  const conditionForm = page.locator(".pb-condition-form");
  await conditionForm.getByLabel("Condition name").fill("Drained");
  await conditionForm.getByLabel("Condition value").fill("1");
  await conditionForm.getByRole("button", { name: "Add", exact: true }).click();
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/characters/${hero!.id}`);
      if (!response.ok()) return null;
      const record = (await response.json()) as {
        character: {
          data: {
            play: { hp: number | null; conditions: { name: string; value: number | null }[] };
          };
        };
      };
      const drained = record.character.data.play.conditions.find(
        (condition) => condition.name.toLowerCase() === "drained"
      );
      return drained?.value === 1 ? record.character.data.play.hp : null;
    })
    .toBe(maxHp - level);
  await expect(page.locator(".pb-condition").filter({ hasText: "Drained 1" })).toBeVisible();

  await page.getByRole("button", { name: "Remove Drained", exact: true }).click();
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/characters/${hero!.id}`);
      if (!response.ok()) return null;
      const record = (await response.json()) as {
        character: {
          data: { play: { hp: number | null; conditions: { name: string }[] } };
        };
      };
      return record.character.data.play.conditions.some(
        (condition) => condition.name.toLowerCase() === "drained"
      )
        ? null
        : record.character.data.play.hp;
    })
    .toBe(maxHp - level);
});

test("builder and sheet ledger show a GM prerequisite override and reset clears spell resources", async ({
  page,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `legality_gm_${runId}`,
      displayName: "Legality GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const demo = await page.request.post("/api/campaigns/demo");
  expect(demo.status(), await demo.text()).toBe(201);
  const campaignId = ((await demo.json()) as { campaign: { id: string } }).campaign.id;
  const tableResponse = await page.request.get(`/api/campaigns/${campaignId}/table`);
  expect(tableResponse.ok()).toBe(true);
  const table = (await tableResponse.json()) as {
    characters: {
      id: string;
      name: string;
      data: {
        feats: { skill: Record<string, string> };
        spells: Record<string, unknown>;
      };
    }[];
  };
  const hero = table.characters.find((entry) => entry.name === "Torvald Ironbraid");
  if (!hero) throw new Error("Demo campaign did not include Torvald Ironbraid");
  const battleMedicineId = "feat:wYerMk6F1RZb0Fwt";
  const draft = JSON.parse(JSON.stringify(hero.data)) as typeof hero.data;
  draft.feats.skill["4"] = battleMedicineId;
  draft.spells.slotsUsed = { "1": 1 };
  draft.spells.multiclassSlotsUsed = { "1": 1 };
  draft.spells.innateUsed = { "spell:gpzpAAAJ1Lza2JVl": 1 };
  draft.spells.castLog = [
    { spellId: "spell:gpzpAAAJ1Lza2JVl", resource: "slot", rank: 1, castRank: 1 },
  ];
  const saved = await page.request.put(`/api/characters/${hero.id}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/characters/${hero.id}/edit`);
  await expect(page.locator(".builder-page")).toBeVisible({ timeout: 15_000 });
  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Feats/ })
    .click();
  const featCard = page
    .locator(".feat-slot")
    .filter({ hasText: "Skill feat" })
    .filter({ hasText: "Battle Medicine" });
  await expect(featCard).toBeVisible({ timeout: 15_000 });
  await expect(featCard).toContainText("GM prerequisite override");
  await featCard.getByRole("button", { name: "Change" }).click();
  await page.getByPlaceholder(/Search feats/).fill("Battle Medicine");
  await page
    .locator(".picker-item-name", { hasText: /^Battle Medicine$/ })
    .first()
    .click();
  await page.getByLabel("GM override note").fill("GM story award");
  await page.getByRole("button", { name: "Take with GM override" }).click();
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
  await expect(featCard).toContainText("GM story award");
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/characters/${hero.id}`);
        if (!response.ok()) return null;
        const record = (await response.json()) as {
          character: {
            data: { featPrerequisiteOverrides?: Record<string, string> };
          };
        };
        return record.character.data.featPrerequisiteOverrides?.[battleMedicineId] ?? null;
      },
      { timeout: 15_000 }
    )
    .toBe("GM story award");

  await page
    .locator(".builder-steps")
    .getByRole("button", { name: /^Review/ })
    .click();
  const reviewLedger = page.getByTestId("review-ledger");
  await expect(reviewLedger).toBeVisible();
  await expect(reviewLedger).toContainText("GM override:");
  await expect(reviewLedger).toContainText("Battle Medicine");
  await expect(reviewLedger).toContainText("GM story award");

  await page.goto(`/characters/${hero.id}`);
  await expect(page.locator(".pb-sheet-page")).toBeVisible({ timeout: 15_000 });
  // The legality ledger sits with the build summary on Feats & Features.
  await page.getByRole("button", { name: "Feats & Features", exact: true }).click();
  const sheetLedger = page.getByTestId("legality-ledger");
  await expect(sheetLedger).toBeVisible();
  await expect(sheetLedger).toContainText("GM override: Battle Medicine");
  await expect(sheetLedger).toContainText("GM story award");

  const sheetFeatRow = page.locator(".pb-feat-row").filter({ hasText: "Battle Medicine" });
  await expect(sheetFeatRow).toContainText("GM override");

  await page.getByRole("button", { name: "Spells", exact: true }).click();
  await expect(page.getByText(/Spell ledger: 1 recorded cast/)).toBeVisible();
  await page.getByRole("button", { name: "Reset spell uses", exact: true }).click();
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/characters/${hero.id}`);
        if (!response.ok()) return null;
        const record = (await response.json()) as {
          character: {
            data: {
              spells: {
                slotsUsed: Record<string, number>;
                multiclassSlotsUsed: Record<string, number>;
                innateUsed: Record<string, number>;
                castLog: unknown[];
              };
            };
          };
        };
        const spells = record.character.data.spells;
        return {
          slots: spells.slotsUsed,
          multiclass: spells.multiclassSlotsUsed,
          innate: spells.innateUsed,
          casts: spells.castLog.length,
        };
      },
      { timeout: 15_000 }
    )
    .toEqual({ slots: {}, multiclass: {}, innate: {}, casts: 0 });
});

test("a dying hero with a Hero Point gets an in-table Heroic Recovery prompt", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `dying_gm_${runId}`,
    displayName: "Dying GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);

  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Dying Prompt ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = (
    (await campaignResponse.json()) as {
      campaign: { id: string };
    }
  ).campaign.id;

  const heroResponse = await page.request.post("/api/characters", {
    data: { name: "Dying Hero", campaignId },
  });
  expect(heroResponse.ok(), await heroResponse.text()).toBe(true);
  const heroId = ((await heroResponse.json()) as { character: { id: string } }).character.id;
  const sheetResponse = await page.request.get(`/api/characters/${heroId}`);
  expect(sheetResponse.ok()).toBe(true);
  const sheet = (await sheetResponse.json()) as {
    character: { data: Record<string, unknown> };
  };
  const draft = JSON.parse(JSON.stringify(sheet.character.data)) as {
    play: Record<string, unknown>;
  };
  draft.play.hp = 0;
  draft.play.conditions = [{ name: "Dying", value: 1, duration: null }];
  draft.play.heroPoints = 1;
  const saved = await page.request.put(`/api/characters/${heroId}`, {
    data: { data: draft, force: true },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/campaigns/${campaignId}?tab=table`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const addToken = page.getByRole("dialog", { name: "Add a token" });
  await expect(addToken).toBeVisible();
  await addToken
    .locator(".token-add-row")
    .filter({ has: page.locator("strong", { hasText: /^Dying Hero$/ }) })
    .getByRole("button", { name: "Place" })
    .click();
  await expect(page.getByRole("button", { name: /Dying Hero, character token/ })).toBeVisible({
    timeout: 15_000,
  });

  const initiativeControls = page.locator(".initiative-gm-menu");
  await initiativeControls.getByRole("button", { name: "Combat", exact: true }).click();
  await page.getByRole("menuitem", { name: "Start combat", exact: true }).click();
  const startCombat = page.getByRole("dialog", { name: "Start combat" });
  await expect(startCombat).toBeVisible();
  await startCombat.getByRole("button", { name: /Prompt whole party|Start combat/ }).click();
  const prompt = page.locator(".initiative-start-choice");
  const setupBar = page.locator(".combat-setup-bar");
  await expect(prompt.or(setupBar)).toBeVisible({ timeout: 15_000 });
  if (await setupBar.isVisible()) {
    await page.getByRole("button", { name: "Begin combat" }).click();
  }

  await expect(prompt).toBeVisible({ timeout: 15_000 });
  await expect(prompt).toContainText("Dying Hero is dying.");
  await expect(prompt).toContainText("DC 11");
  await expect(page.getByRole("button", { name: "Next turn", exact: true })).toHaveCount(0);
  await prompt.getByRole("button", { name: /Heroic Recovery/ }).click();
  await expect(prompt).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Next turn", exact: true })).toBeVisible({
    timeout: 15_000,
  });

  const stabilized = await page.request.get(`/api/characters/${heroId}`);
  expect(stabilized.ok()).toBe(true);
  const stabilizedBody = (await stabilized.json()) as {
    character: { data: { play: { heroPoints: number; conditions: { name: string }[] } } };
  };
  expect(stabilizedBody.character.data.play.heroPoints).toBe(0);
  expect(
    stabilizedBody.character.data.play.conditions.some(
      (condition) => condition.name.toLowerCase() === "dying"
    )
  ).toBe(false);
});

test("GM undo restores a deleted token from the table", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.request.post("/api/auth/register", {
    data: {
      username: `undo_gm_${runId}`,
      displayName: "Undo GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Undo Table ${runId}` },
  });
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const heroName = `Undo Hero ${runId}`;
  await page.request.post("/api/characters", {
    data: { name: heroName, campaignId },
  });

  await page.goto(`/campaigns/${campaignId}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  const addToken = page.getByRole("dialog", { name: "Add a token" });
  await expect(addToken).toBeVisible();
  await addToken
    .locator(".token-add-row")
    .filter({ has: page.locator("strong", { hasText: new RegExp(`^${heroName}$`) }) })
    .getByRole("button", { name: "Place" })
    .click();
  await page.locator(`.scene-token[aria-label*="${heroName}"]`).click();
  const panel = page.locator(".core-token-panel");
  await expect(panel).toBeVisible();
  await panel.getByText("Token settings", { exact: true }).click();
  await panel.getByRole("button", { name: "Delete token" }).click();
  await panel.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.locator(".undo-bar")).toContainText("token delete", { timeout: 15_000 });
  await page.locator(".undo-bar").getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(`.scene-token[aria-label*="${heroName}"]`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator(".undo-bar")).toHaveCount(0);

  // The right-click token menu offers the same delete behind a confirm.
  await page.keyboard.press("Escape");
  await page.locator(`.scene-token[aria-label*="${heroName}"]`).click({ button: "right" });
  const tokenMenu = page.getByRole("menu", { name: `${heroName} actions` });
  await expect(tokenMenu).toBeVisible();
  await expect(tokenMenu.getByRole("menuitem", { name: "Hide from players" })).toBeVisible();
  await expect(tokenMenu.getByRole("menuitem", { name: "Open character sheet" })).toBeVisible();
  await tokenMenu.getByRole("menuitem", { name: "Delete token…" }).click();
  await expect(tokenMenu).toHaveCount(0);
  const confirmDelete = page.getByRole("dialog", { name: "Delete token?" });
  await confirmDelete.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(`.scene-token[aria-label*="${heroName}"]`)).toHaveCount(0, {
    timeout: 15_000,
  });
});

test("a player without a character gets a create CTA", async ({ page, browser }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.request.post("/api/auth/register", {
    data: {
      username: `cta_gm_${runId}`,
      displayName: "CTA GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `CTA Campaign ${runId}` },
  });
  const campaign = (await campaignResponse.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await playerContext.request.post("/api/auth/register", {
    data: {
      username: `cta_p_${runId}`,
      displayName: "CTA Player",
      password: "e2e-password-123",
    },
  });
  const joined = await playerContext.request.post("/api/campaigns/join", {
    data: { code: campaign.campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  await playerPage.goto(`/campaigns/${campaign.campaign.id}?tab=party`);
  await expect(playerPage.locator(".campaign-callout")).toContainText("You don't have a character");
  await playerPage
    .locator(".campaign-callout")
    .getByRole("button", { name: "Create a character" })
    .click();
  await expect(playerPage).toHaveURL(/\/characters\/.+\/edit/);
  await expect(playerPage.locator(".builder-page")).toBeVisible({ timeout: 15_000 });
  await playerContext.close();
});

test("campaign load failure offers a retry", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.request.post("/api/auth/register", {
    data: {
      username: `retry_gm_${runId}`,
      displayName: "Retry GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Retry Campaign ${runId}` },
  });
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  let failedOnce = false;
  await page.route(`**/api/campaigns/${campaignId}`, async (route) => {
    if (!failedOnce) {
      failedOnce = true;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "Temporary failure" }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.getByText("Could not open that campaign")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".campaign-page")).toBeVisible({ timeout: 15_000 });
});

test("a new account can start and open the built-in demo campaign", async ({ page }) => {
  test.setTimeout(60_000);
  const loadedImageCount = (images: (HTMLElement | SVGElement)[]) =>
    images.filter((image) => image instanceof HTMLImageElement && image.naturalWidth > 0).length;

  await page.goto("/demo");
  const showcaseImage = page.locator(".demo-hero-art img");
  const showcasePortraits = page.locator(".demo-party-card .demo-portrait");
  await expect(showcasePortraits).toHaveCount(6);
  await expect.poll(() => showcaseImage.evaluateAll(loadedImageCount)).toBe(1);
  await expect.poll(() => showcasePortraits.evaluateAll(loadedImageCount)).toBe(6);

  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `demo_gm_${runId}`,
      displayName: "Demo GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);

  const created = await page.request.post("/api/campaigns/demo");
  expect(created.status(), await created.text()).toBe(201);
  const body = (await created.json()) as {
    campaign: { id: string; name: string };
  };
  expect(body.campaign.name).toBe("The Sunken Vault (demo)");

  await page.goto(`/campaigns/${body.campaign.id}?tab=party`);
  await expect(
    page.getByRole("heading", { name: "The Sunken Vault (demo)", exact: true })
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".party-card")).toHaveCount(4);
  const partyPortraits = page.locator('.party-card img[src^="/portraits/"]');
  await expect(partyPortraits).toHaveCount(4);
  await expect.poll(() => partyPortraits.evaluateAll(loadedImageCount)).toBe(4);
  await expect(page.locator(".campaign-first-run")).toBeVisible();
  await expect(page.getByText("Alden Voss", { exact: true })).toBeVisible();

  await page
    .locator(".campaign-tabs")
    .getByRole("button", { name: /^Table/ })
    .click();
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("heading", { name: "Gloomwater Cavern — The Sunken Vault" })
  ).toBeVisible();
  const heroTokens = page.locator('.scene-token img[src^="/portraits/"]');
  const monsterTokens = page.locator('.scene-token img[src^="/tokens/demo/"]');
  await expect(heroTokens).toHaveCount(4);
  await expect(monsterTokens).toHaveCount(3);
  await expect.poll(() => heroTokens.or(monsterTokens).evaluateAll(loadedImageCount)).toBe(7);

  await page.getByRole("button", { name: "Encounters", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Encounters" });
  await expect(dialog.getByLabel("Encounter name")).toHaveValue("Cavern Ambush", {
    timeout: 15_000,
  });
  await expect(dialog.getByText("Cavern Troll", { exact: false }).first()).toBeVisible();
});

test("optional signup recovery email is private and can be changed or removed", async ({
  page,
}) => {
  const username = `recovery_${Date.now().toString(36)}`;
  const unauthenticated = await page.request.get("/api/auth/recovery-email");
  expect(unauthenticated.status()).toBe(401);
  await page.goto("/register");
  await page.getByLabel("Username").fill(username);
  await page.getByRole("textbox", { name: /Display name/ }).fill("Recovery Email Test");
  const signupEmail = page.getByRole("textbox", { name: /Recovery email/ });
  await expect(signupEmail).not.toHaveAttribute("required");
  await signupEmail.fill("Signup@EXAMPLE.TEST");
  await expect(page.getByText(/Only for recovering a lost password/)).toBeVisible();
  await page.locator('input[autocomplete="new-password"]').first().fill("e2e-password-123");
  await page.getByLabel("Confirm password").fill("e2e-password-123");
  const registration = await page.request.get("/api/auth/config");
  if ((await registration.json()).registration.bootstrap) {
    await page.getByLabel(/Bootstrap token/).fill("e2e-bootstrap-token");
  }
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  const session = await page.request.get("/api/auth/me");
  expect((await session.json()).user).not.toHaveProperty("recoveryEmail");
  const invalid = await page.request.put("/api/auth/recovery-email", {
    data: { recoveryEmail: "not-an-address" },
  });
  expect(invalid.status()).toBe(400);

  await page.goto("/account");
  const email = page.getByRole("textbox", { name: /Recovery email/ });
  const save = page.getByRole("button", { name: "Save recovery email" });
  await expect(email).toHaveValue("Signup@example.test");
  await email.fill("");
  await save.click();
  await expect(page.getByText("Recovery email removed.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(email).toHaveValue("");
  await email.fill("new-address@example.test");
  await save.click();
  await expect(page.getByText("Recovery email saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(email).toHaveValue("new-address@example.test");
});

test("automation coverage and privacy pages explain the trust layer", async ({ page }) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `trust_${runId}`,
      displayName: "Trust Reader",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);

  await page.goto("/automation");
  await expect(page.getByRole("heading", { name: "Automation coverage" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Feats/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Partly automated" })).toBeVisible();
  await expect(
    page.getByText("No structured automation known", { exact: false }).first()
  ).toBeVisible();
  await page.locator(".automation-row-title a").first().click();
  await expect(page.locator(".compendium-entry-page")).toBeVisible();
  await expect(page.getByText("Automation", { exact: true })).toBeVisible();

  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Your table stays yours." })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 760 });
  await expect(page.getByRole("link", { name: "Open your campaigns" })).toBeInViewport({
    ratio: 1,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByText("No AI processing", { exact: false })).toBeVisible();
  await expect(
    page.getByText("Oracle Cloud Infrastructure", { exact: false }).first()
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Licensing" })).toBeVisible();
  await expect(page.locator('a[href*="github.com"], a[href*="gitlab.com"]')).toHaveCount(0);
  await page.getByRole("link", { name: "license map" }).click();
  await expect(page).toHaveURL(/\/licenses$/);
  await expect(page.getByRole("heading", { name: "License map", level: 1 })).toBeVisible();
  await expect(page.locator('a[href*="github.com"], a[href*="gitlab.com"]')).toHaveCount(0);
  await page.getByRole("link", { name: "Third-party notices" }).click();
  await expect(page).toHaveURL(/\/third-party-notices$/);
  await expect(page.getByRole("heading", { name: "Third-party notices", level: 1 })).toBeVisible();
  await expect(page.locator('a[href*="github.com"], a[href*="gitlab.com"]')).toHaveCount(0);
});

test("public pages point traffic to the site and omit self-hosting calls to action", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("4–10 players", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Local-first", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /self-host/i })).toHaveCount(0);
  await expect(page.locator('a[href*="github.com"], a[href*="gitlab.com"]')).toHaveCount(0);
  await page.goto("/demo");
  await expect(page.getByRole("link", { name: /self-host/i })).toHaveCount(0);
  await expect(page.locator('a[href*="github.com"], a[href*="gitlab.com"]')).toHaveCount(0);
});

test("public rules and automation reference pages work without an account", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.locator(".landing-footer").getByRole("link", { name: "Rules", exact: true }).click();
  await expect(page).toHaveURL(/\/rules$/);
  await expect(page.getByRole("heading", { name: "Rules at the table" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create account" })).toBeVisible();
  await page.getByRole("link", { name: "Automation coverage" }).first().click();
  await expect(page).toHaveURL(/\/automation$/);
  await expect(page.getByRole("heading", { name: "Automation coverage" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Feats/ })).toBeVisible();
  await page.goto("/privacy");
  await page.getByRole("link", { name: /automation coverage/i }).click();
  await expect(page).toHaveURL(/\/automation$/);
  await expect(page.getByRole("heading", { name: "Automation coverage" })).toBeVisible();
  await context.close();
});

test("player shell exposes map, sheet, chat, and handouts on phone and tablet", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `shell_gm_${runId}`,
    displayName: "Shell GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Shell Table ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Shell Hero", campaignId },
  });
  const characterBody = await characterResponse.text();
  expect(characterResponse.ok(), characterBody).toBe(true);
  const shellHeroId = (JSON.parse(characterBody) as { character: { id: string } }).character.id;
  const swordResponse = await page.request.get(
    `/api/compendium/equipment?q=${encodeURIComponent("Longsword")}&limit=10`
  );
  const swordBody = await swordResponse.text();
  expect(swordResponse.ok(), swordBody).toBe(true);
  const sword = (JSON.parse(swordBody) as { items: { id: string; name: string }[] }).items.find(
    (entry) => entry.name === "Longsword"
  );
  expect(sword).toBeTruthy();
  const heroResponse = await page.request.get(`/api/characters/${shellHeroId}`);
  const heroBody = await heroResponse.text();
  expect(heroResponse.ok(), heroBody).toBe(true);
  const heroData = (JSON.parse(heroBody) as { character: { data: Record<string, unknown> } })
    .character.data;
  const savedHero = await page.request.put(`/api/characters/${shellHeroId}`, {
    data: {
      data: {
        ...heroData,
        equipment: [{ itemId: sword!.id, quantity: 1, equipped: true, invested: false, runes: [] }],
        wealthBudgetCp: null,
      },
      force: true,
    },
  });
  const savedHeroBody = await savedHero.text();
  expect(savedHero.ok(), savedHeroBody).toBe(true);
  const secondCampaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Shell Table B ${runId}` },
  });
  expect(secondCampaignResponse.ok(), await secondCampaignResponse.text()).toBe(true);
  const secondCampaignId = ((await secondCampaignResponse.json()) as { campaign: { id: string } })
    .campaign.id;
  const secondCharacterResponse = await page.request.post("/api/characters", {
    data: { name: "Shell Hero B", campaignId: secondCampaignId },
  });
  expect(secondCharacterResponse.ok(), await secondCharacterResponse.text()).toBe(true);

  await page.goto(`/characters/${shellHeroId}`);
  await page.getByRole("button", { name: "Add Fortitude to favorites" }).click();
  await expect(page.getByText("Saved.", { exact: true }).first()).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  const phoneViewLink = page.getByRole("link", { name: "Phone view" });
  await expect(phoneViewLink).toBeVisible();
  await expect(phoneViewLink).toHaveAttribute("href", `/play/${campaignId}`);
  await expect(page.getByRole("button", { name: "Safety" })).toHaveCount(0);
  const avatar = page.locator(".vtt-party-rail").getByRole("button", { name: /Shell Hero/ });
  const viewport = page.locator(".scene-viewport");
  const box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  await avatar.dragTo(viewport, {
    targetPosition: { x: box!.width * 0.5, y: box!.height * 0.5 },
  });
  await expect(page.getByRole("button", { name: /Shell Hero, character token/ })).toBeVisible({
    timeout: 15_000,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/play/${campaignId}`);
  await expect(page.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".play-tabs")).toBeVisible();
  await expect(page.locator(".scene-viewport")).toBeVisible();

  const tabHeight = await page
    .locator(".play-tabs button")
    .first()
    .evaluate((element) => element.getBoundingClientRect().height);
  expect(tabHeight).toBeGreaterThanOrEqual(44);

  const keyboardToken = page.getByRole("button", { name: /Shell Hero, character token/ });
  await keyboardToken.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Shell Hero details" })).toHaveCount(0);
  const beforeKeyboardMove = (await (
    await page.request.get(`/api/campaigns/${campaignId}/table`)
  ).json()) as { tokens: { id: string; name: string; x: number }[] };
  const keyboardHero = beforeKeyboardMove.tokens.find((token) => token.name === "Shell Hero");
  expect(keyboardHero).toBeTruthy();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as { tokens: { id: string; x: number }[] };
      return table.tokens.find((token) => token.id === keyboardHero!.id)?.x ?? 0;
    })
    .toBeGreaterThan(keyboardHero!.x);

  await page.getByRole("button", { name: /Shell Hero, character token/ }).click();
  const tokenSheet = page.getByRole("dialog", { name: "Shell Hero details" });
  await expect(tokenSheet).toBeVisible();
  await expect(tokenSheet.getByRole("button", { name: "Open sheet" })).toBeVisible();
  await tokenSheet.getByRole("button", { name: "Close token details" }).click();
  await expect(tokenSheet).toBeHidden();

  await page.getByRole("button", { name: "Sheet" }).click();
  await expect(page.getByRole("heading", { name: "Shell Hero" })).toBeVisible();
  await expect(
    page.locator(".play-attack").filter({ hasText: "Longsword" }).locator(".action-cost")
  ).toHaveText("1 action");
  const favorites = page.locator(".play-sheet .favorites-tray");
  await favorites.getByRole("button", { name: "Roll Fortitude save" }).click();
  await expect(favorites).toBeVisible();
  await expect(page.getByRole("button", { name: "Open sheet" })).toHaveCount(0);
  // Rolling from the play sheet stays on the Sheet tab (no jump to Chat).
  await page
    .locator(".play-sheet")
    .getByRole("button", { name: /^Roll Perception/ })
    .click();
  await expect(page.getByRole("heading", { name: "Shell Hero" })).toBeVisible();
  await expect(
    page
      .locator(".play-attack")
      .filter({ hasText: "Longsword" })
      .getByRole("button", {
        name: /Longsword second attack/,
      })
  ).toBeVisible();
  await page.getByRole("button", { name: "Map" }).click();

  const surface = page.locator(".scene-surface");
  const before = await surface.evaluate((element) => getComputedStyle(element).transform);
  await page.locator(".scene-viewport").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const make = (type: string, pointerId: number, x: number, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType: "touch",
        isPrimary: pointerId === 1,
        clientX: rect.left + x,
        clientY: rect.top + y,
      });
    element.dispatchEvent(make("pointerdown", 1, rect.width * 0.4, rect.height * 0.5));
    element.dispatchEvent(make("pointerdown", 2, rect.width * 0.6, rect.height * 0.5));
    element.dispatchEvent(make("pointermove", 1, rect.width * 0.25, rect.height * 0.5));
    element.dispatchEvent(make("pointermove", 2, rect.width * 0.75, rect.height * 0.5));
    element.dispatchEvent(make("pointerup", 1, rect.width * 0.25, rect.height * 0.5));
    element.dispatchEvent(make("pointerup", 2, rect.width * 0.75, rect.height * 0.5));
  });
  const after = await surface.evaluate((element) => getComputedStyle(element).transform);
  expect(after).not.toBe(before);

  await page.getByRole("button", { name: "Chat" }).click();
  await expect(page.getByText("Table talk", { exact: false }).first()).toBeVisible();
  await expect(page.locator(".chat-log")).toContainText("Fortitude save");
  await expect(page.locator(".chat-log")).toContainText("Perception check");
  await page.getByRole("button", { name: "Handouts" }).click();
  await expect(page.getByText("No handouts yet", { exact: false })).toBeVisible();

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator(".play-tabs")).toBeVisible();
  await expect(page.locator(".play-header")).toBeVisible();
  await page.getByRole("button", { name: "Sheet" }).click();
  await expect(page.getByRole("heading", { name: "Shell Hero" })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 844 });
  const campaignPicker = page.getByLabel("Switch campaign");
  await expect(campaignPicker).toBeVisible();
  expect((await campaignPicker.boundingBox())?.width).toBeGreaterThan(100);
  await campaignPicker.selectOption(secondCampaignId);
  await expect(page.locator(".play-header")).toContainText(`Shell Table B ${runId}`, {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Sheet" }).click();
  await expect(page.getByRole("heading", { name: "Shell Hero B" })).toBeVisible();
});

test("GM authors walls, doors, props, token light, bulk actions, and player preview", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gm = {
    username: `author_gm_${runId}`,
    displayName: "Author GM",
    password: "e2e-password-123",
    bootstrapToken: "e2e-bootstrap-token",
  };
  const registered = await page.request.post("/api/auth/register", { data: gm });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Author Table ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const layersResponse = await page.request.patch(`/api/campaigns/${campaignId}`, {
    data: {
      mapLayersEnabled: true,
      mapLayers: { walls: true, props: true, lighting: true, collision: true },
    },
  });
  expect(layersResponse.ok(), await layersResponse.text()).toBe(true);
  for (const name of ["Author One", "Author Two"]) {
    const character = await page.request.post("/api/characters", {
      data: { name, campaignId },
    });
    expect(character.ok(), await character.text()).toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator(".scene-viewport")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });
  await expect(page.locator(".scene-edit-tools")).toBeHidden();
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.getByRole("button", { name: "Props", exact: true }).click();

  const viewport = page.locator(".scene-viewport");
  let box = await viewport.boundingBox();
  expect(box).toBeTruthy();

  await page.getByRole("button", { name: "Prop palette" }).click();
  await expect(page.getByRole("dialog", { name: "Prop palette" })).toBeVisible();
  await page.getByRole("button", { name: "Place Crate" }).click();
  await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.55);
  await expect(page.locator(".scene-prop")).toHaveCount(1);
  await page.getByRole("button", { name: "Rotate prop" }).click();
  await expect(page.locator(".scene-prop").first()).toHaveAttribute("style", /rotate\(45deg\)/);
  await page.getByRole("button", { name: "Grow prop" }).click();
  await page.getByRole("button", { name: "Hide prop" }).click();
  await expect(page.locator(".scene-prop").first()).toHaveClass(/is-hidden/);

  await page.getByRole("button", { name: "Preview as player" }).click();
  await expect(page.getByText("Player preview", { exact: false })).toBeVisible();
  await expect(page.locator(".scene-edit-tools")).toHaveCount(0);
  await expect(page.locator(".scene-prop")).toHaveCount(0);
  await page.getByRole("button", { name: "Exit preview" }).click();
  await expect(page.locator(".scene-edit-tools")).toBeVisible();

  await page.getByRole("button", { name: "Walls", exact: true }).click();
  await expect(page.getByRole("button", { name: "Prop palette" })).toBeHidden();
  box = await viewport.boundingBox();
  expect(box).toBeTruthy();
  await page.getByRole("button", { name: "Draw walls" }).click();
  await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.38, box!.y + box!.height * 0.2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".wall-layer .wall-line")).toHaveCount(1);
  await page.getByRole("button", { name: "Draw doors" }).click();
  await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.38, box!.y + box!.height * 0.3, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".wall-layer .wall-line.door")).toHaveCount(1);
  await page.getByRole("button", { name: "Draw doors" }).click();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Clear all walls" }).click();
  await expect(page.locator(".wall-layer .wall-line")).toHaveCount(0);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".scene-edit-tools")).toBeHidden();
  box = await viewport.boundingBox();
  expect(box).toBeTruthy();

  const firstAvatar = page.locator(".vtt-party-rail").getByRole("button", { name: /Author One/ });
  const secondAvatar = page.locator(".vtt-party-rail").getByRole("button", { name: /Author Two/ });
  await firstAvatar.dragTo(viewport, {
    targetPosition: { x: box!.width * 0.5, y: box!.height * 0.5 },
  });
  await expect(page.getByRole("button", { name: /Author One, character token/ })).toBeVisible({
    timeout: 15_000,
  });
  await secondAvatar.dragTo(viewport, {
    // Keep the second token clear of the token details panel on the right.
    targetPosition: { x: box!.width * 0.38, y: box!.height * 0.5 },
  });
  await expect(page.getByRole("button", { name: /Author Two, character token/ })).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole("button", { name: /Author One, character token/ }).click();
  await page.getByText("Token settings", { exact: true }).click();
  await expect(page.getByText("Light and vision", { exact: false })).toBeVisible();
  await page.getByLabel("Token vision radius").fill("90");
  await page.getByLabel("Token vision radius").press("Enter");
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as {
        tokens: { name: string; visionRadius: number }[];
      };
      return table.tokens.find((token) => token.name === "Author One")?.visionRadius;
    })
    .toBe(90);

  await page.getByRole("button", { name: /Author One, character token/ }).click();
  await page
    .getByRole("button", { name: /Author Two, character token/ })
    .click({ modifiers: ["Shift"] });
  await expect(page.getByRole("button", { name: /Bulk actions \(2\)/ })).toBeVisible();
  await page.getByRole("button", { name: /Bulk actions \(2\)/ }).click();
  const bulk = page.getByRole("dialog", { name: "Bulk token actions" });
  await expect(bulk).toBeVisible();
  await bulk.locator('input[type="number"]').first().fill("0");
  await bulk.getByRole("button", { name: "Set current HP" }).click();
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as {
        tokens: { name: string; hpCurrent: number | null }[];
      };
      return table.tokens
        .filter((token) => token.name.startsWith("Author "))
        .map((token) => token.hpCurrent)
        .join(",");
    })
    .toBe("0,0");
});

async function registerAuditUser(page: Page, prefix: string) {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const response = await page.request.post("/api/auth/register", {
    data: {
      username: `${prefix}_${runId}`,
      displayName: "Audit User",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return (response.headers()["set-cookie"] ?? "").split(";")[0];
}

test("the builder applies a wounded hero's level-up HP increase only once", async ({ page }) => {
  await registerAuditUser(page, "audit_hp");
  const created = await page.request.post("/api/campaigns/demo");
  expect(created.ok(), await created.text()).toBe(true);
  const campaignId = ((await created.json()) as { campaign: { id: string } }).campaign.id;
  const details = await page.request.get(`/api/campaigns/${campaignId}`);
  expect(details.ok(), await details.text()).toBe(true);
  const characters = ((await details.json()) as { characters: { id: string; name: string }[] })
    .characters;
  const hero = characters.find((entry) => entry.name === "Alden Voss")!;
  const before = (
    (await (await page.request.get(`/api/characters/${hero.id}`)).json()) as {
      character: { data: { play: { hp: number | null } }; summary: { hp: number } };
    }
  ).character;
  expect(before.data.play.hp).not.toBeNull();
  expect(before.data.play.hp!).toBeLessThan(before.summary.hp);

  await page.goto(`/characters/${hero.id}/edit`);
  await page.getByLabel("Level", { exact: true }).selectOption("5");
  await expect
    .poll(async () => {
      const current = (
        (await (await page.request.get(`/api/characters/${hero.id}`)).json()) as {
          character: { data: { level: number } };
        }
      ).character;
      return current.data.level;
    })
    .toBe(5);
  const after = (
    (await (await page.request.get(`/api/characters/${hero.id}`)).json()) as {
      character: { data: { play: { hp: number | null } }; summary: { hp: number } };
    }
  ).character;
  expect(after.data.play.hp).toBe(before.data.play.hp! + (after.summary.hp - before.summary.hp));
});

test("turn undo, duplicated scene HP, settings, and phone navigation stay consistent", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const cookie = await registerAuditUser(page, "audit_table");
  await page.goto("/campaigns");
  const origin = new URL(page.url()).origin;
  const created = await page.request.post("/api/campaigns/demo");
  expect(created.ok(), await created.text()).toBe(true);
  const campaignId = ((await created.json()) as { campaign: { id: string } }).campaign.id;
  const tableRequest = async () =>
    (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
      tokens: {
        id: string;
        name: string;
        sceneId: string;
        characterId: string | null;
        hpCurrent: number | null;
        x: number;
        y: number;
      }[];
      initiative: { id: string; name: string }[];
      turnIndex: number;
      undoLabel: string | null;
    };
  let table = await tableRequest();
  const alden = table.tokens.find((entry) => entry.name === "Alden Voss")!;
  const nym = table.tokens.find((entry) => entry.name === "Nym Quickstep")!;
  const copied = await page.request.post(`/api/scenes/${alden.sceneId}/duplicate`);
  expect(copied.ok(), await copied.text()).toBe(true);
  const twin = (
    (await copied.json()) as { tokens: { id: string; characterId: string | null }[] }
  ).tokens.find((entry) => entry.characterId === alden.characterId)!;

  const socket: Socket = io(origin, {
    transports: ["websocket"],
    extraHeaders: { Cookie: cookie, Origin: origin },
    reconnection: false,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const ack = <T>(event: string, payload: Record<string, unknown>) =>
      new Promise<T>((resolve, reject) => {
        socket
          .timeout(4000)
          .emit(event, { campaignId, ...payload }, (error: Error | null, result: T) => {
            if (error) reject(error);
            else resolve(result);
          });
      });
    await ack("campaign:join", {});
    const damaged = await ack<{ applied: number }>("token:damage", {
      tokenId: alden.id,
      amount: 3,
    });
    expect(damaged.applied).toBe(3);
    await expect
      .poll(async () => {
        const next = await tableRequest();
        return [
          next.tokens.find((entry) => entry.id === alden.id)?.hpCurrent,
          next.tokens.find((entry) => entry.id === twin.id)?.hpCurrent,
        ].join(",");
      })
      .toBe("17,17");

    const entry = (token: typeof alden, index: number) => ({
      id: `audit-${index}`,
      tokenId: token.id,
      name: token.name,
      initiative: 20 - index,
      sceneId: token.sceneId,
      ownerId: null,
    });
    const entries = [entry(alden, 0), entry(nym, 1)];
    socket.emit("initiative:update", { campaignId, entries, round: 1, turnIndex: 0 });
    await expect.poll(async () => (await tableRequest()).initiative[0]?.id).toBe("audit-0");
    const endTurn = await ack<{ ok: boolean }>("initiative:end-turn", {});
    expect(endTurn.ok).toBe(true);
    socket.emit("initiative:update", {
      campaignId,
      entries: entries.toReversed(),
      round: 1,
      turnIndex: 0,
    });
    await expect.poll(async () => (await tableRequest()).initiative[0]?.id).toBe("audit-1");
    const undo = await ack<{ ok: boolean }>("initiative:undo-turn", {});
    expect(undo.ok).toBe(true);
    await expect
      .poll(async () => {
        const next = await tableRequest();
        return next.initiative[next.turnIndex]?.name;
      })
      .toBe(alden.name);

    const secondTurn = await ack<{ ok: boolean }>("initiative:end-turn", {});
    expect(secondTurn.ok).toBe(true);
    const moveToken = table.tokens.find((entry) => entry.id === nym.id)!;
    socket.emit("token:move", {
      campaignId,
      sceneId: moveToken.sceneId,
      tokenId: moveToken.id,
      x: moveToken.x + 10,
      y: moveToken.y,
    });
    await expect.poll(async () => (await tableRequest()).undoLabel).toBe("token move");
    const rejected = await ack<{ ok: boolean }>("initiative:undo-turn", {});
    expect(rejected.ok).toBe(false);
    expect((await tableRequest()).undoLabel).toBe("token move");
  } finally {
    socket.disconnect();
  }

  const settingsPath = `/campaigns/${campaignId}?tab=settings`;
  const otherPage = await page.context().newPage();
  await Promise.all([page.goto(settingsPath), otherPage.goto(settingsPath)]);
  const nameInput = (target: Page) =>
    target.locator(".settings-card input:not([type=checkbox])").first();
  await expect(nameInput(page)).toHaveValue("The Sunken Vault (demo)");
  await nameInput(page).fill("Renamed at table A");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect
    .poll(async () => {
      const current = (
        (await (await page.request.get(`/api/campaigns/${campaignId}`)).json()) as {
          campaign: { name: string };
        }
      ).campaign;
      return current.name;
    })
    .toBe("Renamed at table A");
  await expect(otherPage.getByRole("heading", { name: "Renamed at table A" })).toBeVisible();
  await expect(nameInput(otherPage)).toHaveValue("Renamed at table A");
  await otherPage.locator(".settings-card textarea").first().fill("Premise from table B");
  await otherPage.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect
    .poll(async () => {
      const current = (
        (await (await page.request.get(`/api/campaigns/${campaignId}`)).json()) as {
          campaign: { name: string; description: string };
        }
      ).campaign;
      return current.description;
    })
    .toBe("Premise from table B");
  expect(
    (
      (await (await page.request.get(`/api/campaigns/${campaignId}`)).json()) as {
        campaign: { name: string };
      }
    ).campaign.name
  ).toBe("Renamed at table A");
  await otherPage.close();

  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/campaigns");
  const libraryLink = page.locator('.topnav-link[href="/library"]');
  await expect(libraryLink).toBeInViewport();
  await libraryLink.click();
  await expect(page).toHaveURL(/\/library$/);
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("link", { name: "Account & security" })).toBeVisible();
});

test("an existing member can bring an unassigned hero from the invite link", async ({
  browser,
}) => {
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const gmContext = await browser.newContext();
  const playerContext = await browser.newContext();
  const gmPage = await gmContext.newPage();
  const playerPage = await playerContext.newPage();
  const gmRegistered = await gmPage.request.post("/api/auth/register", {
    data: {
      username: `join_gm_${runId}`,
      displayName: "Join GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(gmRegistered.ok(), await gmRegistered.text()).toBe(true);
  const campaignCreated = await gmPage.request.post("/api/campaigns", {
    data: { name: `Existing member invite ${runId}` },
  });
  expect(campaignCreated.ok(), await campaignCreated.text()).toBe(true);
  const { campaign } = (await campaignCreated.json()) as {
    campaign: { id: string; inviteCode: string };
  };
  const playerRegistered = await playerPage.request.post("/api/auth/register", {
    data: {
      username: `join_p_${runId}`,
      displayName: "Join Player",
      password: "e2e-password-123",
    },
  });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const heroCreated = await playerPage.request.post("/api/characters", {
    data: { name: "Benchwarmer" },
  });
  expect(heroCreated.ok(), await heroCreated.text()).toBe(true);
  const joined = await playerPage.request.post("/api/campaigns/join", {
    data: { code: campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  await playerPage.goto(`/join/${campaign.inviteCode}`);
  await expect(playerPage.getByRole("heading", { name: /You're already in/ })).toBeVisible();
  await playerPage.getByRole("button", { name: "Bring Benchwarmer" }).click();
  await expect(playerPage).toHaveURL(/\/characters\/char_[^/]+\/edit$/);
  await expect
    .poll(async () => {
      const result = (await (await playerPage.request.get("/api/characters")).json()) as {
        characters: { name: string; campaignId: string | null }[];
      };
      return result.characters.find((character) => character.name === "Benchwarmer")?.campaignId;
    })
    .toBe(campaign.id);
  await gmContext.close();
  await playerContext.close();
});

test("UVTT import previews and creates a calibrated scene with walls, doors, and lights", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `uvtt_gm_${runId}`,
      displayName: "UVTT GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `UVTT Isolation ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/, { timeout: 15_000 });

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  const scenes = page.getByRole("dialog", { name: "Scenes" });
  await expect(scenes).toBeVisible();
  await scenes.getByRole("button", { name: "New scene" }).click();
  await scenes.locator('input[type="file"]').setInputFiles("tests/fixtures/uvtt-sample.dd2vtt");

  const preview = scenes.getByTestId("uvtt-preview");
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(scenes.locator(".uvtt-summary")).toContainText("5 wall segments, 2 doors, 2 lights");
  await expect(scenes.locator(".uvtt-summary")).toContainText("6 × 4 squares at 50px grid");
  await expect(scenes.locator(".uvtt-summary")).toContainText("Ambient light: darkness");
  await expect(scenes.getByLabel("Scene name")).toHaveValue("uvtt-sample");
  await expect(scenes.getByLabel("Grid size (px)")).toHaveValue("50");
  const gridOption = scenes.getByRole("checkbox", { name: "Use UVTT grid (50px)" });
  const wallsOption = scenes.getByRole("checkbox", { name: "Import walls (5)" });
  const doorsOption = scenes.getByRole("checkbox", { name: "Import doors (2)" });
  const lightsOption = scenes.getByRole("checkbox", { name: "Import map lights (2)" });
  const ambientOption = scenes.getByRole("checkbox", {
    name: "Use map ambient light (darkness)",
  });
  const layersOption = scenes.getByRole("checkbox", {
    name: "Enable walls and lighting layers",
  });
  const collisionOption = scenes.getByRole("checkbox", { name: "Walls block movement" });
  await expect(gridOption).toBeChecked();
  await expect(wallsOption).not.toBeChecked();
  await expect(doorsOption).not.toBeChecked();
  await expect(lightsOption).not.toBeChecked();
  await expect(ambientOption).not.toBeChecked();
  await expect(layersOption).not.toBeChecked();
  await expect(collisionOption).not.toBeChecked();
  await expect(preview.locator(".uvtt-wall-line")).toHaveCount(0);
  await expect(preview.locator(".uvtt-door-line")).toHaveCount(0);
  await expect(preview.locator(".uvtt-light-ring")).toHaveCount(0);
  await gridOption.uncheck();
  await expect(scenes.getByLabel("Grid size (px)")).toHaveValue("70");
  await gridOption.check();
  await expect(scenes.getByLabel("Grid size (px)")).toHaveValue("50");
  await scenes.getByLabel("Scene name").fill("UVTT Simple");
  await scenes.getByRole("button", { name: "Create scene" }).click();
  await expect(scenes).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "UVTT Simple" })).toBeVisible({
    timeout: 15_000,
  });
  const simpleTable = (await (
    await page.request.get(`/api/campaigns/${campaignId}/table`)
  ).json()) as {
    scenes: {
      name: string;
      width: number;
      height: number;
      gridSize: number;
      walls: unknown[];
      lights: unknown[];
      losEnabled: boolean;
      ambientLight: string;
      mapLayers: { walls: boolean; props: boolean; lighting: boolean; collision: boolean };
    }[];
  };
  const simpleScene = simpleTable.scenes.find((entry) => entry.name === "UVTT Simple");
  expect(simpleScene).toMatchObject({
    width: 300,
    height: 200,
    gridSize: 50,
    losEnabled: false,
    ambientLight: "bright",
    mapLayers: { walls: false, props: false, lighting: false, collision: false },
  });
  expect(simpleScene?.walls).toHaveLength(0);
  expect(simpleScene?.lights).toHaveLength(0);

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await expect(scenes).toBeVisible();
  await scenes.getByRole("button", { name: "New scene" }).click();
  await scenes.locator('input[type="file"]').setInputFiles("tests/fixtures/uvtt-sample.dd2vtt");
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await wallsOption.check();
  await expect(layersOption).toBeChecked();
  await doorsOption.check();
  await lightsOption.check();
  await ambientOption.check();
  await expect(preview.locator(".uvtt-wall-line")).toHaveCount(5);
  await expect(preview.locator(".uvtt-door-line")).toHaveCount(2);
  await expect(preview.locator(".uvtt-light-ring")).toHaveCount(2);
  await expect(collisionOption).toBeEnabled();
  await collisionOption.check();
  await expect(collisionOption).toBeChecked();
  await collisionOption.uncheck();
  await wallsOption.uncheck();
  await expect(preview.locator(".uvtt-wall-line")).toHaveCount(0);
  await wallsOption.check();
  await expect(preview.locator(".uvtt-wall-line")).toHaveCount(5);
  await doorsOption.uncheck();
  await expect(preview.locator(".uvtt-door-line")).toHaveCount(0);
  await doorsOption.check();
  await lightsOption.uncheck();
  await expect(preview.locator(".uvtt-light-ring")).toHaveCount(0);
  await lightsOption.check();
  await layersOption.uncheck();
  await expect(collisionOption).toBeDisabled();
  await layersOption.check();
  await scenes.getByLabel("Scene name").fill("UVTT Crypt");
  await scenes.getByRole("button", { name: "Create scene" }).click();
  await expect(scenes).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "UVTT Crypt" })).toBeVisible({
    timeout: 15_000,
  });

  const table = (await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json()) as {
    scenes: {
      id: string;
      name: string;
      width: number;
      height: number;
      gridSize: number;
      gridOffsetX: number;
      gridOffsetY: number;
      walls: {
        id: string;
        kind: string;
        open?: boolean;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
      }[];
      lights: {
        id: string;
        x: number;
        y: number;
        brightRadius: number;
        dimRadius: number;
        color: string;
        intensity: number;
      }[];
      losEnabled: boolean;
      ambientLight: string;
      mapLayers: { walls: boolean; props: boolean; lighting: boolean; collision: boolean };
    }[];
  };
  const scene = table.scenes.find((entry) => entry.name === "UVTT Crypt");
  expect(scene).toBeTruthy();
  expect(scene).toMatchObject({
    width: 300,
    height: 200,
    gridSize: 50,
    gridOffsetX: 0,
    gridOffsetY: 0,
    losEnabled: true,
    ambientLight: "darkness",
    mapLayers: { walls: true, props: false, lighting: true, collision: false },
  });
  expect(scene!.walls).toHaveLength(7);
  expect(scene!.walls.filter((wall) => wall.kind === "door")).toHaveLength(2);
  expect(scene!.walls.filter((wall) => wall.kind === "door" && wall.open)).toHaveLength(1);
  expect(scene!.walls[0]).toMatchObject({ kind: "wall", x1: 25, y1: 25, x2: 175, y2: 25 });
  expect(scene!.lights).toHaveLength(2);
  expect(scene!.lights[0]).toMatchObject({
    x: 75,
    y: 75,
    brightRadius: 75,
    dimRadius: 150,
    color: "#cd7b39",
    intensity: 0.8,
  });

  const wallLayer = page.locator(".wall-layer");
  await expect(wallLayer.locator(".wall-line")).toHaveCount(7);
  await expect(wallLayer.locator(".wall-line.door")).toHaveCount(2);
  await expect(wallLayer.locator(".wall-line.door.is-open")).toHaveCount(1);

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await expect(scenes).toBeVisible();
  const row = scenes.locator(".scene-manager-row").filter({ hasText: "UVTT Crypt" });
  await row.getByRole("button", { name: "Edit" }).click();
  const editDialog = page
    .locator(".modal")
    .filter({ has: page.locator("h2", { hasText: "UVTT Crypt" }) });
  await expect(editDialog).toBeVisible();
  const lightsField = editDialog.locator(".field").filter({ hasText: "Map lights" });
  await expect(lightsField).toContainText("2 lights");
  await lightsField.getByRole("button", { name: "Clear lights" }).click();
  await expect(lightsField).toContainText("will be cleared on save");
  await editDialog.getByRole("button", { name: "Save scene" }).click();
  await expect(editDialog).toBeHidden({ timeout: 15_000 });
  await expect
    .poll(async () => {
      const next = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as { scenes: { id: string; lights: unknown[] }[] };
      return next.scenes.find((entry) => entry.id === scene!.id)?.lights.length ?? -1;
    })
    .toBe(0);
});

test("next-session schedule, RSVP, ICS, and recap export", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `sg_${runId}`,
      displayName: "Schedule GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const created = await page.request.post("/api/campaigns", {
    data: { name: `Schedule Isolation ${runId}` },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { campaign } = (await created.json()) as {
    campaign: { id: string; inviteCode: string };
  };

  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  const playerRegistered = await playerPage.request.post("/api/auth/register", {
    data: {
      username: `sp_${runId}`,
      displayName: "Schedule Player",
      password: "e2e-password-123",
    },
  });
  expect(playerRegistered.ok(), await playerRegistered.text()).toBe(true);
  const joined = await playerPage.request.post("/api/campaigns/join", {
    data: { code: campaign.inviteCode },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  await page.goto(`/campaigns/${campaign.id}?tab=party`);
  await expect(page.getByRole("heading", { name: "Who's at the table?" })).toBeVisible({
    timeout: 15_000,
  });
  const scheduleCard = page.locator(".session-schedule-card");
  await expect(scheduleCard).toContainText("No next session scheduled yet.");
  await scheduleCard.getByRole("button", { name: "Schedule next session" }).click();
  const scheduleDialog = page.getByRole("dialog", { name: "Next session" });
  await expect(scheduleDialog).toBeVisible();
  await scheduleDialog.getByLabel("Date and time").fill("2026-12-20T19:00");
  await scheduleDialog.getByLabel("Duration (minutes)").fill("150");
  await scheduleDialog.getByLabel("Note for players").fill("Bring dice and snacks");
  await scheduleDialog.getByRole("button", { name: "Save schedule" }).click();
  await expect(scheduleDialog).toBeHidden({ timeout: 15_000 });
  await expect(scheduleCard).toContainText("About 150 minutes - Bring dice and snacks");
  await expect(scheduleCard.getByRole("button", { name: "Edit schedule" })).toBeVisible();

  const savedSchedule = (await (
    await playerPage.request.get(`/api/campaigns/${campaign.id}/schedule`)
  ).json()) as {
    schedule: { nextSessionAt: number | null; durationMinutes: number; note: string };
  };
  expect(savedSchedule.schedule.nextSessionAt).toBeGreaterThan(0);
  expect(savedSchedule.schedule.durationMinutes).toBe(150);
  expect(savedSchedule.schedule.note).toBe("Bring dice and snacks");

  await playerPage.goto(`/campaigns/${campaign.id}?tab=party`);
  await expect(playerPage.getByRole("heading", { name: "Who's at the table?" })).toBeVisible({
    timeout: 15_000,
  });
  const playerCard = playerPage.locator(".session-schedule-card");
  await expect(playerCard).toContainText("Bring dice and snacks");
  await playerCard
    .getByRole("group", { name: "RSVP for next session" })
    .getByRole("button", { name: "Yes", exact: true })
    .click();
  await expect(
    playerCard
      .getByRole("group", { name: "RSVP for next session" })
      .getByRole("button", { name: "Yes", exact: true })
  ).toHaveAttribute("aria-pressed", "true");
  await expect(scheduleCard.locator(".session-rsvp-summary")).toContainText(
    "Yes: Schedule Player",
    { timeout: 15_000 }
  );

  const icsDownloadPromise = playerPage.waitForEvent("download");
  await playerCard.getByRole("button", { name: "Add to calendar (.ics)" }).click();
  const icsDownload = await icsDownloadPromise;
  expect(icsDownload.suggestedFilename()).toBe("next-session.ics");
  const icsPath = await icsDownload.path();
  expect(icsPath).toBeTruthy();
  const icsText = fs.readFileSync(icsPath!, "utf8");
  expect(icsText).toContain("BEGIN:VEVENT");
  expect(icsText).toContain("Bring dice and snacks");

  const recapDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export recap" }).click();
  const recapDownload = await recapDownloadPromise;
  expect(recapDownload.suggestedFilename()).toMatch(/-recap\.md$/);
  const recapPath = await recapDownload.path();
  expect(recapPath).toBeTruthy();
  const recapText = fs.readFileSync(recapPath!, "utf8");
  expect(recapText).toContain("# Schedule Isolation");
  expect(recapText).toContain("Bring dice and snacks");
  expect(recapText).toContain("## Session log");

  await playerPage.goto(`/play/${campaign.id}`);
  await playerPage.getByRole("button", { name: "Sheet", exact: true }).click();
  await expect(playerPage.locator(".session-schedule-card")).toContainText("Bring dice and snacks");
  await expect(playerPage.getByRole("button", { name: "Safety", exact: true })).toHaveCount(0);
  await playerContext.close();
});

test("companion workspace adds a statblock, rolls, places a linked token, and advances manually", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `cg_${runId}`,
      displayName: "Companion GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Companion Isolation ${runId}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const campaignId = ((await campaignResponse.json()) as { campaign: { id: string } }).campaign.id;
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Companion Ranger", campaignId },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const characterId = ((await characterResponse.json()) as { character: { id: string } }).character
    .id;

  await page.goto(`/characters/${characterId}`);
  await expect(page.getByRole("heading", { name: "Companion Ranger" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  const workspace = page.getByTestId("companion-workspace");
  await expect(workspace).toBeVisible();
  await workspace.getByRole("button", { name: "Add companion" }).click();
  const dialog = page.getByRole("dialog", { name: "Add companion" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Companion name").fill("Ember");
  await dialog.getByLabel("Search companion bestiary").fill("Air Scamp");
  const result = dialog.locator(".companion-monster-option").filter({ hasText: "Air Scamp" });
  await expect(result).toBeVisible({ timeout: 15_000 });
  await result.click();
  await expect(dialog.getByText(/Linked to Air Scamp/)).toBeVisible();
  await dialog.getByLabel("Commands & reminders").fill("Strike\nDefend");
  await dialog.getByRole("button", { name: "Save companion" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  const card = workspace.locator(".companion-row").filter({ hasText: "Ember" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Animal companion · level 1");
  await expect(card).toContainText("Strike");
  await expect(
    card.locator(".companion-attack-row").filter({ hasText: "Jaws" }).locator(".action-cost")
  ).toHaveText("1 action");
  await card
    .locator("details summary")
    .filter({ hasText: /\d+ abilities/ })
    .click();
  await expect(
    card.locator(".companion-ability").filter({ hasText: "Sirocco Breath" }).locator(".action-cost")
  ).toHaveText("2 actions");
  await expect(
    card.locator(".companion-ability").filter({ hasText: "Fog Vision" }).locator(".action-cost")
  ).toHaveText("Passive");
  await expect(card.getByRole("button", { name: "Attack" }).first()).toBeVisible({
    timeout: 15_000,
  });
  await card.getByRole("button", { name: "Attack" }).first().click();
  const reveal = page.locator(".dice-roll-overlay");
  await expect(reveal).toBeVisible();
  await expect(reveal).toBeHidden({ timeout: 10_000 });

  await card.getByRole("button", { name: "Place token" }).click();
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as {
        tokens: {
          name: string;
          companionId?: string | null;
          hpMax: number | null;
          ac: number | null;
        }[];
      };
      const token = table.tokens.find((entry) => entry.companionId && entry.name === "Ember");
      return token ? `${token.hpMax}/${token.ac}` : null;
    })
    .not.toBeNull();

  await card.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit companion" });
  await editDialog.getByLabel("Level").fill("3");
  await editDialog.getByLabel("HP maximum").fill("20");
  await editDialog.getByLabel("HP current").fill("15");
  await editDialog.getByRole("spinbutton", { name: "AC", exact: true }).fill("16");
  await editDialog.getByRole("button", { name: "Save companion" }).click();
  await expect(editDialog).toBeHidden({ timeout: 15_000 });
  const characterAfter = (await (
    await page.request.get(`/api/characters/${characterId}`)
  ).json()) as {
    character: {
      data: {
        companions: {
          id: string;
          name: string;
          level: number;
          hpMax: number | null;
          hpCurrent: number | null;
          ac: number | null;
          commands: string;
        }[];
      };
    };
  };
  const saved = characterAfter.character.data.companions.find((entry) => entry.name === "Ember");
  expect(saved).toMatchObject({
    level: 3,
    hpMax: 20,
    hpCurrent: 15,
    ac: 16,
    commands: "Strike\nDefend",
  });
  await expect
    .poll(async () => {
      const table = (await (
        await page.request.get(`/api/campaigns/${campaignId}/table`)
      ).json()) as {
        tokens: {
          name: string;
          hpCurrent: number | null;
          hpMax: number | null;
          ac: number | null;
        }[];
      };
      const token = table.tokens.find((entry) => entry.name === "Ember");
      return token ? `${token.hpCurrent}/${token.hpMax}/${token.ac}` : null;
    })
    .toBe("15/20/16");
  const table = await (await page.request.get(`/api/campaigns/${campaignId}/table`)).json();
  const duplicate = await page.request.post(`/api/scenes/${table.activeSceneId}/duplicate`);
  expect(duplicate.ok(), await duplicate.text()).toBe(true);
  expect((await duplicate.json()).tokens).toContainEqual(
    expect.objectContaining({
      name: "Ember",
      companionId: saved!.id,
    })
  );
  const archiveUrl = `/api/campaigns/${campaignId}/export`;
  const archive = await (await page.request.get(archiveUrl)).json();
  const imported = await page.request.post("/api/campaigns/import", { data: archive });
  expect(imported.ok(), await imported.text()).toBe(true);
  const importedId = (await imported.json()).campaign.id;
  const importedArchive = await (
    await page.request.get(`/api/campaigns/${importedId}/export`)
  ).json();
  const importedCompanion = importedArchive.characters[0].data.companions[0];
  expect(importedCompanion.id).not.toBe(saved!.id);
  expect(importedArchive.tokens).toHaveLength(2);
  for (const token of importedArchive.tokens) {
    expect(token).toMatchObject({ name: "Ember", companionId: importedCompanion.id });
  }
  page.once("dialog", (confirmation) => confirmation.accept());
  await card.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(card).toBeHidden();
  const afterRemoval = await (await page.request.get(archiveUrl)).json();
  for (const token of afterRemoval.tokens) {
    expect(token).toMatchObject({ name: "Ember", companionId: null, ownerId: null });
  }
});

test("sheet exports Runehall, Pathbuilder, and Foundry character files", async ({ page }) => {
  test.setTimeout(60_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `ex_${runId}`,
      displayName: "Export GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const fixture = fs.readFileSync(path.resolve("tests/e2e/fixtures/pathbuilder.json"), "utf8");
  const imported = await page.request.post("/api/characters/import/pathbuilder", {
    data: { json: fixture },
  });
  expect(imported.ok(), await imported.text()).toBe(true);
  const importedHero = ((await imported.json()) as { character: { id: string; name: string } })
    .character;
  expect(importedHero.name).toBe("Pathbuilder E2E Hero");

  await page.goto(`/characters/${importedHero.id}`);
  await expect(page.getByRole("heading", { name: "Pathbuilder E2E Hero" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();

  for (const [buttonName, suffix, check] of [
    [
      "Export Runehall JSON",
      ".runehall.json",
      (payload: { format?: string; data?: { name?: string } }) => {
        expect(payload.format).toBe("runehall-character");
        expect(payload.data?.name).toBe("Pathbuilder E2E Hero");
      },
    ],
    [
      "Export Pathbuilder JSON",
      ".pathbuilder.json",
      (payload: { success?: boolean; build?: { name?: string } }) => {
        expect(payload.success).toBe(true);
        expect(payload.build?.name).toBe("Pathbuilder E2E Hero");
      },
    ],
    [
      "Export Foundry JSON",
      ".foundry.json",
      (payload: { type?: string; flags?: { runehall?: { format?: string } } }) => {
        expect(payload.type).toBe("character");
        expect(payload.flags?.runehall?.format).toBe("runehall-foundry-actor");
      },
    ],
  ] as const) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: buttonName }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`Pathbuilder-E2E-Hero${suffix}`);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exported = JSON.parse(fs.readFileSync(downloadPath!, "utf8")) as Record<string, unknown>;
    check(exported as never);
    if (suffix === ".pathbuilder.json") {
      const roundTrip = await page.request.post("/api/characters/import/pathbuilder", {
        data: { json: exported },
      });
      expect(roundTrip.ok(), await roundTrip.text()).toBe(true);
      const body = (await roundTrip.json()) as {
        character: { id: string; name: string; data: { ancestryId: string | null } };
        report: { unmatched: string[] };
      };
      expect(body.character.name).toBe("Pathbuilder E2E Hero");
      expect(body.character.data.ancestryId).toBeTruthy();
      expect(body.report.unmatched).toEqual([]);
      await page.request.delete(`/api/characters/${body.character.id}`);
    }
  }
});

test("move-campaign wizard validates the destination and moves an owned hero", async ({ page }) => {
  test.setTimeout(60_000);
  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registered = await page.request.post("/api/auth/register", {
    data: {
      username: `mv_${runId}`,
      displayName: "Move GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const sourceResponse = await page.request.post("/api/campaigns", {
    data: { name: `Move Source ${runId}`, ruleset: "expanded" },
  });
  expect(sourceResponse.ok(), await sourceResponse.text()).toBe(true);
  const source = (
    (await sourceResponse.json()) as { campaign: { id: string; name: string; inviteCode: string } }
  ).campaign;
  const targetName = `Move Core Target ${runId}`;
  const targetResponse = await page.request.post("/api/campaigns", {
    data: { name: targetName, ruleset: "core" },
  });
  expect(targetResponse.ok(), await targetResponse.text()).toBe(true);
  const target = ((await targetResponse.json()) as { campaign: { id: string; name: string } })
    .campaign;
  const ally = await page.request.post("/api/characters", {
    data: { name: "Destination Ally", campaignId: target.id },
  });
  expect(ally.ok(), await ally.text()).toBe(true);

  const created = await page.request.post("/api/characters", {
    data: { name: "Wandering Hero", campaignId: source.id },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const hero = ((await created.json()) as { character: { id: string } }).character;
  const expanded = await page.request.post("/api/characters", {
    data: { name: "Expanded Exile", campaignId: source.id },
  });
  expect(expanded.ok(), await expanded.text()).toBe(true);
  const expandedHero = ((await expanded.json()) as { character: { id: string } }).character;
  const expandedRecord = (await (
    await page.request.get(`/api/characters/${expandedHero.id}`)
  ).json()) as { character: { revision: number; data: Record<string, unknown> } };
  const savedExpanded = await page.request.put(`/api/characters/${expandedHero.id}`, {
    data: {
      expectedRevision: expandedRecord.character.revision,
      data: {
        ...expandedRecord.character.data,
        ancestryId: "anc:Cg1AMgp3zrGmimWd",
      },
    },
  });
  expect(savedExpanded.ok(), await savedExpanded.text()).toBe(true);

  await page.goto("/campaigns");
  await expect(page.getByRole("heading", { name: "My Campaigns" })).toBeVisible({
    timeout: 15_000,
  });
  const inviteUrl = new URL(`/join/${source.inviteCode}`, page.url());
  await page.getByRole("button", { name: "Join campaign", exact: true }).first().click();
  const join = page.getByRole("dialog", { name: "Join a campaign" });
  await join.getByLabel("Campaign invite code or link").fill(inviteUrl.href);
  await join.getByRole("button", { name: "Join the table" }).click();
  await expect(
    page.getByRole("heading", { name: `You're already in ${source.name}.` })
  ).toBeVisible();
  await page.goto("/campaigns");

  const exileCard = page.locator(".character-card").filter({ hasText: "Expanded Exile" });
  await exileCard.getByLabel("Expanded Exile actions").click();
  await exileCard.getByRole("button", { name: "Move Expanded Exile to another campaign" }).click();
  const failedDialog = page.getByRole("dialog", { name: "Move campaign" });
  await expect(failedDialog).toBeVisible();
  await failedDialog.getByLabel("Destination campaign").selectOption({ label: targetName });
  await failedDialog.getByRole("button", { name: /Next: review/ }).click();
  await expect(failedDialog.getByText(/old campaign/i)).toBeVisible();
  await failedDialog.getByRole("button", { name: /Move character/ }).click();
  await expect(failedDialog.locator(".auth-error")).toContainText("outside Core Remastered", {
    timeout: 15_000,
  });
  await failedDialog.getByRole("button", { name: "Close" }).click();
  await expect(failedDialog).toBeHidden();

  const heroCard = page.locator(".character-card").filter({ hasText: "Wandering Hero" });
  await heroCard.getByLabel("Wandering Hero actions").click();
  await heroCard.getByRole("button", { name: "Move Wandering Hero to another campaign" }).click();
  const dialog = page.getByRole("dialog", { name: "Move campaign" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Destination campaign").selectOption({ label: targetName });
  await expect(dialog).toContainText("Core Remastered");
  await dialog.getByRole("button", { name: /Next: review/ }).click();
  await expect(dialog).toContainText(source.name);
  await expect(dialog).toContainText(targetName);
  await expect(dialog).toContainText("unlinked");
  await dialog.getByRole("button", { name: /Move character/ }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect
    .poll(async () => {
      const record = (await (await page.request.get(`/api/characters/${hero.id}`)).json()) as {
        character: { campaignId: string | null };
      };
      return record.character.campaignId;
    })
    .toBe(target.id);
  const sourceAfter = await page.request.get(`/api/campaigns/${source.id}/table`);
  const targetAfter = await page.request.get(`/api/campaigns/${target.id}/table`);
  const sourceTable = (await sourceAfter.json()) as { characters: { id: string }[] };
  const targetTable = (await targetAfter.json()) as { characters: { id: string }[] };
  expect(sourceTable.characters.some((entry) => entry.id === hero.id)).toBe(false);
  expect(targetTable.characters.some((entry) => entry.id === hero.id)).toBe(true);

  // The sheet stays on the same character ID when moved; Recovery must reload the party.
  await page.goto(`/characters/${hero.id}`);
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await expect(page.getByRole("option", { name: "Destination Ally" })).toBeAttached();
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await page.getByRole("button", { name: "Move campaign", exact: true }).click();
  await dialog.getByLabel("Destination campaign").selectOption(source.id);
  await dialog.getByRole("button", { name: /Next: review/ }).click();
  await dialog.getByRole("button", { name: /Move character/ }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Status", exact: true }).click();
  await expect(page.getByRole("option", { name: "Expanded Exile" })).toBeAttached();
  await expect(page.getByRole("option", { name: "Destination Ally" })).toHaveCount(0);

  await page.goto(`/campaigns/${source.id}?tab=table`);
  await page.getByRole("combobox", { name: "Character for My sheet" }).selectOption(hero.id);
  await page.getByRole("button", { name: "My sheet", exact: true }).click();
  await page.getByRole("button", { name: "Notes & Bio", exact: true }).click();
  await page.getByRole("button", { name: "Move campaign", exact: true }).click();
  await dialog.getByLabel("Destination campaign").selectOption(target.id);
  await dialog.getByRole("button", { name: /Next: review/ }).click();
  await dialog.getByRole("button", { name: /Move character/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Open dice tray", exact: true })).toHaveCount(0);
});
