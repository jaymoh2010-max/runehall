import { expect, test } from "@playwright/test";
import type { CharacterRecord, Token } from "../../src/shared/types";

test("cast Summon Animal, place an eligible creature, and end the spell", async ({ page }) => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const registration = await page.request.post("/api/auth/register", {
    data: {
      username: `summon_gm_${suffix}`,
      displayName: "Summon GM",
      password: "e2e-password-123",
      bootstrapToken: "e2e-bootstrap-token",
    },
  });
  expect(registration.ok(), await registration.text()).toBe(true);
  const campaignResponse = await page.request.post("/api/campaigns", {
    data: { name: `Summon Campaign ${suffix}`, ruleset: "expanded" },
  });
  expect(campaignResponse.ok(), await campaignResponse.text()).toBe(true);
  const { campaign } = (await campaignResponse.json()) as { campaign: { id: string } };
  const characterResponse = await page.request.post("/api/characters", {
    data: { name: "Summon Druid", campaignId: campaign.id },
  });
  expect(characterResponse.ok(), await characterResponse.text()).toBe(true);
  const { character } = (await characterResponse.json()) as { character: CharacterRecord };
  const spellId = "spell:4YnON9JHYqtLzccu";
  const saved = await page.request.put(`/api/characters/${character.id}`, {
    data: {
      expectedRevision: character.revision,
      data: {
        ...character.data,
        classId: "cls:7s57JDCaiYYCAdFx",
        keyAbility: "wis",
        spells: { ...character.data.spells, prepared: [spellId] },
      },
    },
  });
  expect(saved.ok(), await saved.text()).toBe(true);

  await page.goto(`/campaigns/${campaign.id}?tab=table`);
  await expect(page.locator(".core-connection")).toHaveClass(/is-online/);
  await page.getByRole("button", { name: "Add token", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Add a token" })
    .locator(".token-add-row")
    .filter({ hasText: "Summon Druid" })
    .getByRole("button", { name: "Place", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /Summon Druid, character token/ })).toBeVisible();
  await page.goto(`/characters/${character.id}`);
  await page.getByRole("button", { name: "Spells", exact: true }).click();
  const spellRow = page.locator(".pb-spell-row").filter({ hasText: "Summon Animal" }).first();
  await spellRow.getByRole("button", { name: "Cast", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Place Summon Animal" });
  await picker.getByLabel("Search eligible creatures").fill("Eagle");
  await picker
    .getByRole("combobox", { name: "Creature" })
    .selectOption({ label: "Eagle (level -1)" });
  await picker.getByRole("button", { name: "Place summon", exact: true }).click();
  await expect(picker).toBeHidden();
  const readSummons = async () => {
    const response = await page.request.get(`/api/campaigns/${campaign.id}/table`);
    const { tokens } = (await response.json()) as { tokens: Token[] };
    return tokens.filter((token) => token.summoned);
  };
  expect(await readSummons()).toMatchObject([{ name: "Eagle", hpCurrent: 6 }]);
  await page
    .getByTestId("sustained-spells")
    .getByRole("button", { name: "End", exact: true })
    .click();
  await expect.poll(readSummons).toEqual([]);
});
