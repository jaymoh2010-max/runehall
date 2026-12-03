import { expect, test } from "@playwright/test";

// This file is intentionally self-contained. It registers its own GM and
// creates its own campaign/characters through the API, so it can be run alone:
//
//   npx playwright test tests/e2e/zz-isolated.spec.ts -g "awards"
//
// The large app.spec.ts file remains a serial integration scenario because its
// tests intentionally share one campaign and exercise the long campaign arc.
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
