# Content and licensing review

**Status:** preparation for counsel, 10 December 2026.
**Scope:** the public hosted instance at <https://runehallvtt.com>, the public repository, the generated compendium, and user uploads.
**Not legal advice.** This page records facts and open questions so a qualified reviewer can give advice.

## Current public claims

- `README.md` says the source code is MIT-licensed.
- `README.md` says the generated compendium is built from multiple sources, preserves per-entry source/license metadata, is **not blanket-licensed as Apache-2.0**, and includes OGL 1.0a and ORC-licensed material. It separates the Foundry VTT PF2e system’s Apache-2.0 **code** from its Paizo content permission.
- `THIRD_PARTY_NOTICES.md` carries the same separation and points to `LICENSES.md` as the code/data/art license map.
- The landing page says the source code is MIT-licensed, the compendium is not blanket Apache-2.0, and links the notices.
- The compendium preserves per-entry `source`, `license`, and `remaster` metadata.
- The project ships no Paizo artwork. It does ship open/free map, portrait, token, and audio assets with attribution files.

## Upstream facts

The Foundry VTT PF2e repository’s own README separates the licenses:

- **Code:** HTML, CSS, and JavaScript are Apache-2.0.
- **Content:** Pathfinder Second Edition information is used with permission under the license agreement between Paizo Inc. and Foundry Gaming LLC.
- **Game system information and mechanics:** Open Game License 1.0a.
- **Art:** license information is stored alongside the upstream art; Runehall does not copy that art.

Source: <https://github.com/foundryvtt/pf2e> (README and LICENSE, accessed 10 Dec 2026).

The generated compendium also uses Archives of Nethys for traits, afflictions, and Runesmith runes. `THIRD_PARTY_NOTICES.md` says that content is Pathfinder Second Edition rules content published by Paizo under the ORC License.

## Why this matters

The current public wording can be read as saying the **compendium content** is Apache-2.0. That is not the same as saying the **Foundry code** is Apache-2.0. The content is a mix of Paizo-permission material, OGL 1.0a material, and ORC material, depending on the entry and its source. The per-entry metadata is useful, but a blanket Apache-2.0 statement is likely to mislead users and rightsholders.

Other risk areas:

- **Public hosting** makes the project a redistributor of the compendium and user uploads, not just a local tool.
- **User uploads** may include Paizo art, adventure maps, scanned handouts, or other material the uploader does not own.
- **Pathbuilder imports** are user-supplied character data. The import feature should not imply endorsement or content ownership.
- **Paizo trademarks** (“Pathfinder,” “Paizo,” adventure and setting names) need careful descriptive use and the existing non-affiliation notice.
- **The ORC License** covers mechanics, not Paizo Reserved Material such as art, characters, places, deities, organizations, and story text.
- **The Community Use Policy** is free-use oriented and has its own restrictions; it is not a blanket license for a public, potentially commercial service.
- **Foundry’s Paizo partnership permission** is between Foundry and Paizo. A third party should not assume it inherits that permission.
- **The project is currently free and non-monetized.** That reduces risk but does not eliminate attribution/license compliance.

## Action checklist

### Before promoting the public instance

- [x] Replace the blanket “rules data is Apache-2.0” claim with a precise separation of code, data, and art licenses.
- [ ] Add the exact ORC notice and compatibility statement.
- [ ] Add the OGL 1.0a notice and Section 15 copyright notices for OGL-derived entries, if required by counsel.
- [x] Keep per-entry `source`/`license` metadata and expose it in the Library where practical.
- [ ] Confirm whether the generated compendium can be redistributed as-is from the Foundry packs, or whether the project should regenerate from ORC/AoN sources or another permitted pipeline.
- [ ] Add upload terms: user warrants they have rights; no Paizo art/AP text; operator may remove content.
- [ ] Add a takedown/contact path for rights holders.
- [x] Add a privacy/no-AI page (live at `/privacy`; draft in `docs/PRIVACY.md`).
- [ ] Keep the non-affiliation/trademark notice visible on the landing page and in the app.
- [ ] Do not accept payments, subscriptions, or paid content without a fresh review.

### Engineering follow-up

- [x] Make the license notice a single source of truth used by README, landing page, and `THIRD_PARTY_NOTICES.md`.
- [x] Add a `LICENSES.md` map: source code, generated data, bundled art/audio, fonts, and user uploads.
- [ ] Ensure exports/imports preserve source/license metadata.
- [ ] Ensure campaign export does not package third-party art unless the operator has rights.
- [ ] Add a visible “Report a content/licensing issue” contact path.

## Questions for counsel

1. Does the current generated compendium qualify for ORC/OGL redistribution, and under which notice?
2. Does the Foundry Paizo permission extend to a third-party public tool that consumes the packs, or only to Foundry’s own distribution?
3. Should Runehall regenerate the compendium from AoN/ORC sources instead of the Foundry packs?
4. What exact ORC/OGL/Community Use notices and Section 15 text should appear?
5. Are the bundled map/portrait/token/audio assets cleared for public hosting? (Attribution files exist; counsel should confirm.)
6. What upload terms, takedown process, and repeat-infringer policy are appropriate for a free public instance?
7. Does the Pathbuilder import feature create any additional obligations?
8. Does the free, non-monetized posture change the analysis versus a future paid/managed instance?

## Suggested public wording (draft, not final)

> Runehall is an independent, unofficial tool compatible with Pathfinder Second Edition. It is not affiliated with, endorsed by, or sponsored by Paizo Inc. Pathfinder and all related marks are trademarks of Paizo Inc.
>
> Runehall’s source code is MIT-licensed. Its generated rules compendium is built from multiple sources and preserves each entry’s source/license metadata; it includes Open Game License 1.0a and ORC-licensed material and is not blanket-licensed as Apache-2.0. The Foundry VTT PF2e system’s code is Apache-2.0; its Pathfinder content is used by Foundry under a separate Paizo agreement. Runehall ships no Paizo artwork. See `THIRD_PARTY_NOTICES.md` and `LICENSES.md` for details.
>
> Users are responsible for the maps, art, handouts, and audio they upload. Do not upload material you do not have permission to share.

Do not publish this wording until counsel has reviewed it.
