import { expect, test } from "@playwright/test";
import type { CharacterRecord } from "../../src/shared/types";

test("phone sheet tracks HP, conditions, and spell casting", async ({ page }) => {
  test.setTimeout(90_000);
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registration = await page.request.post("/api/auth/register", {
    data: {
      username: `phone_gm_${suffix}`,
      displayName: "Phone GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registration.ok(), await registration.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Phone Sheet ${suffix}` },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const { campaign } = (await campaignResponse.json()) as { campaign: { id: string } };
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Phone Druid", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const { character } = (await characterResponse.json()) as { character: CharacterRecord };
  const spellSearch = await page.request.get(
    `/api/compendium/spells?q=${encodeURIComponent("Heal")}&limit=20`
  );
  expect(spellSearch.ok(), await spellSearch.text()).toBe(true);
  const heal = ((await spellSearch.json()) as { items: { id: string; name: string }[] }).items.find(
    (entry) => entry.name === "Heal"
  );
  expect(heal).toBeTruthy();
  const saved = await page.request.put(`/api/characters/${character.id}`, {
    data: {
      expectedRevision: character.revision,
      data: {
        ...character.data,
        classId: "cls:7s57JDCaiYYCAdFx",
        keyAbility: "wis",
        spells: { ...character.data.spells, prepared: [heal!.id] },
      },
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  const readCharacter = async () => {
    const response = await page.request.get(`/api/characters/${character.id}`);
    return ((await response.json()) as { character: CharacterRecord }).character;
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/play/${campaign.id}`);
  await expect(page.locator(".play-shell")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Sheet", exact: true }).click();
  const sheet = page.locator(".play-sheet");
  await expect(sheet.getByRole("heading", { name: "Phone Druid" })).toBeVisible();

  // HP: damage, heal, and temporary HP all persist through the revision-checked save.
  const hpText = sheet.locator(".play-vital.is-hp strong");
  await expect(hpText).toHaveText(/\d+ \/ \d+/);
  const [, maxText] = ((await hpText.textContent()) ?? "").split("/");
  const maxHp = Number(maxText.trim());
  expect(maxHp).toBeGreaterThan(3);
  const amount = sheet.getByLabel("HP amount");
  await amount.fill("3");
  await sheet.getByRole("button", { name: "Damage", exact: true }).click();
  await expect(hpText).toHaveText(`${maxHp - 3} / ${maxHp}`);
  await expect.poll(async () => (await readCharacter()).data.play.hp).toBe(maxHp - 3);
  await amount.fill("2");
  await sheet.getByRole("button", { name: "Heal", exact: true }).click();
  await expect(hpText).toHaveText(`${maxHp - 1} / ${maxHp}`);
  await amount.fill("5");
  await sheet.getByRole("button", { name: "Temp", exact: true }).click();
  await expect(sheet.locator(".play-temp-hp")).toHaveText("+5 temporary");
  await expect.poll(async () => (await readCharacter()).data.play.tempHp).toBe(5);

  // Conditions: add a valued condition, raise it, then lower it away.
  const conditions = sheet.getByRole("region", { name: "Conditions" });
  await conditions.getByLabel("Add condition").selectOption("Frightened");
  await conditions.getByRole("button", { name: "Add", exact: true }).click();
  await expect(conditions.locator(".play-condition")).toHaveText(/Frightened 1/);
  await conditions.getByRole("button", { name: "Raise Frightened" }).click();
  await expect(conditions.locator(".play-condition")).toHaveText(/Frightened 2/);
  await expect
    .poll(async () => (await readCharacter()).data.play.conditions)
    .toMatchObject([{ name: "Frightened", value: 2 }]);
  await conditions.getByRole("button", { name: "Remove Frightened" }).click();
  await expect(conditions.locator(".play-condition")).toHaveCount(0);
  await expect.poll(async () => (await readCharacter()).data.play.conditions).toEqual([]);

  // Spells: casting spends a slot and announces the cast in chat.
  const spells = sheet.getByRole("region", { name: "Spells" });
  const healRow = spells.locator(".play-spell").filter({ hasText: "Heal" }).first();
  await expect(healRow).toBeVisible();
  await healRow.getByRole("button", { name: "Cast Heal" }).click();
  await expect
    .poll(async () => (await readCharacter()).data.spells.slotsUsed["1"] ?? 0)
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".chat-log")).toContainText("Phone Druid casts Heal");
});
