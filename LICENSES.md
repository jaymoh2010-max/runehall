# License map

This file records where each part of Runehall comes from. It is a factual map, not legal advice.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the full upstream notices.

## Source code

Runehall's source code is licensed under the MIT License. See [LICENSE](LICENSE).

## Generated rules compendium

The generated compendium in `data/compendium/` is built from multiple sources and preserves each
entry's `source`, `license`, and `remaster` metadata where available.

- **Foundry VTT PF2e:** the upstream project's code is Apache-2.0. Its Pathfinder content is used by
  Foundry under a separate agreement with Paizo Inc. Runehall consumes generated data, not Foundry's
  code or artwork.
- **Archives of Nethys:** traits, afflictions, and the Runesmith rune list are generated from the
  Archives of Nethys index. Pathfinder Second Edition rules content is published by Paizo under the
  ORC License.
- **Mixed licensing:** the compendium includes Open Game License 1.0a and ORC-licensed material. It
  is **not** blanket-licensed as Apache-2.0. Check each entry's metadata and the upstream notices.

## Bundled art and audio

- Maps, portraits, tokens, props, and audio live under `public/` and carry attribution files where
  required (for example `public/maps/ATTRIBUTION.md` and `public/portraits/ATTRIBUTION.md`).
- The bundled soundtrack library in `public/audio-library/` mixes CC0 1.0 works with CC BY 4.0 works
  by Kevin MacLeod, Scott Buckley, and Alexander Nakarada. Required CC BY credits are recorded in
  `THIRD_PARTY_NOTICES.md` and stored per track in `audio_library_tracks`.
- Runehall does not ship Paizo artwork or paid adventure text.
- Demo screenshots under `public/demo/` are captures of synthetic demo data using the bundled
  open/free asset libraries.

## Fonts

The bundled Cinzel and Source Sans 3 font files come from the `@fontsource` packages and remain
under their upstream licenses (SIL Open Font License for the font software).

## npm packages

Runehall uses open-source npm packages including React, Vite, Fastify, Socket.IO, Zustand, React
Router, Lucide, sanitize-html, qrcode.react, and TypeScript. Their licenses remain with their
respective authors; see `node_modules/<package>/LICENSE` after installation.

## User uploads

Users are responsible for the maps, portraits, handouts, token art, and audio they upload. Do not
upload material you do not have permission to share. The operator may remove content in response to
a rights-holder request.

## Trademarks

Runehall is an independent, unofficial tool compatible with Pathfinder Second Edition. It is not
affiliated with, endorsed by, or sponsored by Paizo Inc. Pathfinder and all related marks are
trademarks of Paizo Inc.
