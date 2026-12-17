# tinker-share

Monorepo-only shared helpers for Tinker games (`private`, not published).

## Scope

This package contains shared helpers and reusable Three.js models. Each game owns its own look: layout, HUD, controls, etc.

Do put here:

- Device / environment detection shared across games
- Three.js models and their textures under `src/models`
- Small utilities with no game-specific knowledge

Do **not** add shared components, styles, or design tokens — those belong to the game that uses them.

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

Register new models in `src/preview/models.ts` with a display name, group and
a factory returning a Three.js root and an optional animation callback. Keep preview setup separate from the
model exports used by games.
