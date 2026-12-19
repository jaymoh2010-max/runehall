# Design tokens

The tokens live in `src/client/styles.tokens.css`, in the `tokens` cascade layer. High-contrast mode overrides the color tokens in `src/client/styles.a11y.css`.

## Color

- `--accent`, `--accent-bright`, `--accent-deep`: the brand orange (`#e85d16` family). These were called `--gold*` until Sprint D, but the color has always been orange. High contrast swaps in a light amber.
- The `tone="gold"` prop on `Badge` and `Tag` is a component API name and still maps to the accent color.
- Surfaces (`--ink`, `--panel*`), lines (`--line*`), text (`--text*`, `--muted*`), and the status hues (`--red`, `--green`, `--blue`, `--violet` and their `-deep` pairs) are unchanged.

## Type scale

Font sizes use `var(--fs-NN)`, where `NN` is the size in hundredths of a rem (`--fs-72` is `0.72rem`). The dense steps are 0.04rem apart from 0.56 to 0.92 for UI chrome. Larger steps cover body text and headings:

`--fs-50` `--fs-56` `--fs-60` `--fs-64` `--fs-68` `--fs-72` `--fs-76` `--fs-80` `--fs-84` `--fs-88` `--fs-92` `--fs-100` `--fs-105` `--fs-110` `--fs-115` `--fs-120` `--fs-125` `--fs-135` `--fs-140` `--fs-145` `--fs-150` `--fs-165` `--fs-170`

Use a step for new UI. Responsive headings keep `clamp()`, and a few deliberate `px` sizes remain, such as 16px inputs that stop iOS from zooming on focus.

## Stacking (z-index)

Values below 20 order siblings inside a single component and stay literal. Anything that escapes its container uses a layer token, with `calc(var(--z-...) + n)` for ordering within a layer:

| Token                | Value | Used by                                               |
| -------------------- | ----- | ----------------------------------------------------- |
| `--z-sticky`         | 20    | sticky bars and rails (+2..+5 for nested sticky bars) |
| `--z-popover`        | 30    | in-page popovers, phone token sheet, phone header +6  |
| `--z-header`         | 40    | app top bar, map preview banner, action disclosures   |
| `--z-dropdown`       | 50    | user menu; +10 context menus/undo bar; +20 search     |
| `--z-fullscreen`     | 80    | fullscreen table                                      |
| `--z-modal`          | 100   | modal backdrop                                        |
| `--z-hover-card`     | 130   | hover cards above modals                              |
| `--z-toast`          | 200   | toasts                                                |
| `--z-sheet-overlay`  | 1100  | sheet overlay; +100 pickers/dice; +200 builder        |
| `--z-modal-elevated` | 1400  | modals opened from the sheet overlay                  |
| `--z-dice`           | 2500  | dice roll overlay                                     |
| `--z-skip-link`      | 4000  | skip link (always on top)                             |

## Cascade layers

`src/client/styles.layers.css` is the single stylesheet entry. It declares `@layer tokens, app, overrides;`:

- `tokens`: `styles.tokens.css`, the `:root` design tokens. Because it's the lowest layer, any app rule that sets a token wins without extra specificity; high contrast is one example.
- `app`: every existing stylesheet in its original order. The cascade inside a single layer, including `!important`, works exactly as it did unlayered, so this move changed nothing visually. Lazily loaded stylesheets join `app` through small wrappers in `src/client/styles/layers/`. Import a wrapper, never a raw stylesheet, or the raw file ends up unlayered and beats every layer.
- `overrides`: reserved. Put a deliberate, targeted fix here instead of raising specificity or adding `!important`. Note that `!important` reverses layer order: an important declaration in `app` beats one in `overrides`.

Splitting `app` further (reset, components, pages) is possible. Each move can change which rule wins, so check it with the visual baselines.

## Visual baselines

`npm run visual` builds the app and compares 14 screenshots against `tests/visual/__screenshots__/<platform>/`: public pages, the dashboard, four sheet tabs, the builder, the library, the GM table, a modal, the phone sheet, and high contrast. Baselines depend on the OS font renderer, so they are stored per platform and aren't part of `npm run e2e`. Run it before and after any CSS refactor. Use `VISUAL_MAX_DIFF_PIXELS=0` for an exact match and `npm run visual:update` to accept intended changes.
