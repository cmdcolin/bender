# Design system

- **Rules:** skillet-shared's `DESIGN.md`, shared with videoskillet: shape, the
  chosen and running looks, hover and switches
- **Tokens:** `skillet-shared/tokens.css`, shared with videoskillet (neutrals,
  borders, type, spacing, corners, the chosen fill, shadows, scrim), and
  `src/theme.css` (bender's accent, control heights, row gaps, card corners)
- **Element defaults:** `skillet-shared/base.css`, shared with videoskillet
  (border-box, reduced motion, control fonts, pointer cursor, focus ring)
- **Buttons and dropdowns:** `src/ui/button.module.css`, where every look and
  state a control can take is a class
- **Dialogs:** `src/ui/components/Dialog.tsx` opens a native `<dialog>` as a
  modal; `src/ui/components/dialog.module.css` holds the card, its head, title,
  close chip, prose line and link
- **Check:** `pnpm controls` lists every button and select on the panel by
  rendered height; `src/ui/buttonKinds.test.ts` fails on a module that restyles
  a kind it composes

## Sizes

| Token           | Mouse | Touch | Used by                         | Defined in |
| --------------- | ----- | ----- | ------------------------------- | ---------- |
| `--ctl-h`       | 22px  | 32px  | action, outline, cap, select    | theme.css  |
| `--ctl-h-sm`    | 18px  | 32px  | chip, pick, selectSm            | theme.css  |
| `--gap-ctl`     | 6px   | 8px   | a row of action-height controls | theme.css  |
| `--gap-ctl-sm`  | 4px   | 6px   | a row of chips or picks         | theme.css  |
| `--ctl-radius`  | 3px   | 3px   | every control and panel         | tokens.css |
| `--card-radius` | 6px   | 6px   | dialogs                         | theme.css  |

## Spacing

`tokens.css` holds one scale for gaps, padding and margins, in px:

| `--space-2xs` | `--space-xs` | `--space-sm` | `--space-md` | `--space-lg` | `--space-xl` | `--space-2xl` |
| ------------- | ------------ | ------------ | ------------ | ------------ | ------------ | ------------- |
| 2px           | 4px          | 6px          | 8px          | 12px         | 16px         | 24px          |

- Pick the nearest step. A 1px hairline, a negative bleed that cancels a
  parent's padding, and an instrument case's drawn geometry stay literal.
- A dialog pads its content by `--space-lg`.

The kinds set `line-height: 1.2` and no vertical padding, so the token alone
sets a control's height whatever font the system supplies.

## Depth

- `--shadow-modal` under a dialog, `--shadow-pop` under a floating card or menu
- `--scrim` behind a modal
- `--caps-track` spaces a dialog or card title
- `--screen` fills a scope, meter or tape window; `--fs-2xs` sets a diagram
  label

## Kinds

- **action:** a filled verb that closes or commits a dialog (done, record wav).
  Variants: `actionOn` (running), `actionQuiet`, `actionPicked`, and the bend
  board's two-row keys `actionKey`, `actionKeyHeld`, `actionKeyFixed`,
  `actionKeyQuiet`
- **solid:** the panel's rows and stage headings and the row over the
  instruments, a flat fill with bright text. Variants: `solidOn` for something
  running (a drift, the arc, a morph in flight), `solidChosen` for the open
  presets, `solidWaiting`, `solidDanger`, `solidIcon`, `solidSelect`,
  `solidJoined(On)`
- **outline:** chrome in a faint outline at the body size. Variants: `outlineOn`
  for something running (a meter or key that is running), `outlineChosen` for an
  open drawer or view (meters, bend keys), `outlineWaiting`, `outlineDanger`,
  `outlineIcon`, `outlineSelect`. `outline`, `outlineOn`, `outlineChosen` and
  `outlineIcon` are shared with videoskillet's `ui.module.css` through the
  `outline-kind` and `outline-states` sync regions
- **chip:** every plain verb in a panel (cuts, rolls, + mod, tap, add a stage,
  ×). Variants: `chipOn`, `chipOff`, `chipDanger`, `chipLit` for a row that
  moves on its own, `chipBound` for a row a controller holds, `chipEmpty` for an
  offer with nothing left to give
- **pick:** one of a set where exactly one is on (ROMs, slider choices).
  Variants: `pickOn`, `pickLg(On)` for presets, `pickJoined(On)` for a
  ToggleButtonGroup, `pickJoinedLit` for its `lit` option (a pedal's `on`),
  `pickEmpty`, `pickRecOn` / `pickRecIdle` for a pattern's record switch
- **cap:** a switch on an instrument's case. The case sets `--switch`,
  `--switch-hover`, `--case-edge` and `--cap-lit`; off a case a cap takes the
  chip's quiet border. Variants: `capOn`, `capSnug(On)` for a glyph,
  `capJoined(On)`, `capIdle`, `capMuted` for a muted speaker in the alarm red
- **select / selectSm:** a dropdown at the action or chip height. Variant:
  `selectSmOn`
- **quiet:** a borderless text button (a "look at it in silence", a row's
  shuffle). Variants: `quietDotted` for an underlined word, `quietX` for a ×
  glyph, `quietXDanger` for a × that removes. On touch a pseudo-element
  stretches the target to `--ctl-h` without moving anything
- **field:** a text input at the action height, on the page's black. Variants:
  `fieldSm` at the chip height, `fieldDeck` level with a row of deck keys
- **deck:** a fixed-size tape-deck key, glyph over legend. Variants: `deckOn`,
  `deckRed(On)`, `deckWord(On)`, `deckRow(On)`

## Rules

- Compose a kind or variant and set nothing beyond layout (margin, position,
  width, `font-family`). A module that sets a property the kind sets loses, in
  the dev server and in the production build alike, because `button.module.css`
  comes later in the bundle.
- A new look goes in `button.module.css` as a variant, next to the kind it
  extends.
- Every button has a border and the `--ctl-radius` corner. Only the quiet kind,
  a glyph or word inside a row, goes without one.
- A two-state switch is a ToggleButtonGroup with both states named, such as a
  pedal's `on | off`, never a lone glyph whose fill carries the state.
- A chosen item, a pick or a chip, takes `--chosen-bg` with an `--fg4` edge. The
  accent is for something that sounds or runs, such as a pedal's `on`.
- Hover brightens the text and the edge and never borrows a chosen look.
- A stage panel's header sets `--cap-h` to `--ctl-h-sm`, so its caps sit level
  with its chips and its menus keep their height.
- Hover looks sit under `@media (hover: hover)`, so a tapped control on a phone
  does not stay lit.
- Colours come from tokens. A literal colour belongs to an instrument's case
  (the toy's plastic, the FM board's green), set as a variable on that case.
- The `:focus-visible` rule in base.css outlines every focused control. A module
  that sets a different focus style must turn that outline off in its rule.
- A keyboard case is the size container named `case`, and its decorations query
  `@container case`. The deck inside it is an unnamed container of its own.
