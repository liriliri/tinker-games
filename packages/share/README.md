# tinker-share

Monorepo-only shared helpers for Tinker games (`private`, not published).

## Scope

This package contains shared helpers and reusable Three.js models. Each game owns its own look: layout, HUD, controls, etc.

Do put here:

- Device / environment detection shared across games
- Three.js models and their textures under `src/models`
- Small utilities with no game-specific knowledge

Do **not** add shared components, styles, or design tokens — those belong to the game that uses them.

### The three tiers

Shared code lives at one of three levels. Pick the lowest one that fits.

| Tier           | Where                             | What belongs there                                                          |
| -------------- | --------------------------------- | --------------------------------------------------------------------------- |
| Game utilities | `src/lib/*.ts`                    | Anything a game may want on its own: `device`, `gamepad`, `math`, `i18n`    |
| 3D toolbox     | `src/lib/three/*.ts`              | Helpers for building baked Three.js models: `geometry`, `shadow`, `texture` |
| Model family   | `src/models/<category>/<family>/` | One family of models, plus the helpers only that family needs               |

`src/lib` is for code with no game and no family knowledge. A helper that only
one model family needs belongs in that family's `share/` folder instead — the
Formula 1 family owns the asset registry, the seeded random numbers and the
procedural material library that its car is built from.

`math.ts` holds the scalar maths (`clamp`, `lerp`, `smoothstep`) and the
plain value-noise pair (`hash2`, `fbm`). The Formula 1 family keeps a
second, lattice-based noise set for surfaces that must tile across u,v; the two
are not interchangeable.

## i18n

The message tables are each game's own copy, so they stay in the game. What is
shared is the runtime behind them: how the locale is detected, how Tinker
hands the language over, and how a message is looked up.

Each game keeps its copy in two JSON files, `src/i18n/en-US.json` and
`src/i18n/zh-CN.json`, and hands them to the runtime once, from its entry
point:

```ts
// src/main.ts in a game
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts: {
      'en-US': '"Helvetica Neue", Arial, sans-serif',
      'zh-CN':
        '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    },
  },
)
```

Every module in the game then reads from that one runtime:

```ts
import { t } from 'tinker-share/lib/i18n'

label.textContent = t('score')
```

The English file is the source of truth, and the two files have to carry the
same keys: a key that is in one and missing from the other looks up as an
empty string at runtime.

| Export                 | Does                                                |
| ---------------------- | --------------------------------------------------- |
| `registerI18n(tables)` | Hand the runtime a game's copy — once, at startup   |
| `t(key)`               | The message for a key                               |
| `t(key, values)`       | The message, with `{{name}}` placeholders filled in |
| `tf(key, values)`      | The same, with the values required                  |
| `table()`              | The whole table for the active locale               |
| `initLanguage()`       | Ask Tinker for the language and switch to it        |
| `getFontFamily()`      | The font stack for the active locale                |

The lookup comes from licia's `I18n`, so a key may also be a dotted path
(`t('species.tetra')`) or a fallback chain (`t(['a.b', 'c'])`).

A game that reads the table itself — rather than through `t` — can import
`detectLocale` and `detectLocaleFallback` directly and keep its own
`copy` table: `{ 'en-US': enUS, 'zh-CN': zhCN }`.

## Device

```ts
import {
  detectDeviceKind,
  isPhone,
  isTablet,
  isTouchDevice,
} from 'tinker-share/lib/device'
```

| Export               | Answers                        | Signal                                                       |
| -------------------- | ------------------------------ | ------------------------------------------------------------ |
| `isPhone()`          | Is this a phone?               | UA Client Hints `mobile`, else `licia/isMobile`              |
| `isTablet()`         | Is this a tablet?              | UA tokens + touch points + Android's missing `Mobile` marker |
| `isTouchDevice()`    | Can the user touch the screen? | `navigator.maxTouchPoints`, `(pointer: coarse)`              |
| `detectDeviceKind()` | Phone, tablet, or desktop?     | The three above, phone first                                 |

The package reports what the device **is**; each game decides what to do about it.

```ts
// A phone or tablet rarely has a keyboard, so it always needs the on-screen
// stick; a desktop only needs it when touch is the primary input.
if (!isPhone() && !isTablet() && !isTouchDevice()) return
```

### Why tablets need more than a UA check

`licia/isMobile` and every other UA parser miss tablets on the same two
devices:

- **iPadOS 13+** sends the desktop macOS UA (`Macintosh; Intel Mac OS X`),
  byte for byte. Only `navigator.maxTouchPoints` gives it away — a real Mac
  reports 0, an iPad reports 5.
- **Android tablets** omit the `Mobile` token that Android phones always
  carry, which is the convention the whole ecosystem relies on.

UA Client Hints cannot help either: `Sec-CH-UA-Mobile` is a boolean, and a
tablet answers `?0`, the same value a desktop sends.

## Model preview

Run `npm run dev` in `packages/share` to open the Vite viewer. Drag to orbit,
scroll to zoom, and right-drag to pan. On touchscreens, use two fingers to
pan or pinch to zoom.

Open a specific model with `/?model=shark&rotate=false`. For a still image
without the viewer UI, use
`/?model=shark&rotate=false&play=false&yaw=-90&zoom=1.2&clean=true`.

| Parameter   | Effect                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `model`     | Catalog ID or display name, case insensitive. Unknown values select the first model.                       |
| `rotate`    | Enable or disable automatic camera rotation.                                                               |
| `play`      | Play or pause the model animation independently of rotation.                                               |
| `time`      | Advance the animation by this many seconds on selection. Pauses by default unless `play=true`.             |
| `yaw`       | Horizontal model angle in degrees. For fish, use 0 for front, -90 for left-facing and 90 for right-facing. |
| `elevation` | Camera elevation in degrees from -90 to 90.                                                                |
| `zoom`      | Positive magnification relative to the fitted view. Defaults to 1.                                         |
| `clean`     | Hide the library and controls and use a plain light background.                                            |

Boolean values accept `true`, `false`, `1` or `0`. URL overrides do not change
saved preferences. Reset restores the initial camera angles and zoom.

See [model conventions](src/models/README.md) for catalog registration and exports.
