# AGENTS.md

Guidelines for developing TINKER game plugins.

## Project layout

Monorepo with npm workspaces. Each game is a separate package under `packages/`.

```
packages/
  share/           # tinker-share: code shared between games
  tinker-xxx/
    src/
      main.ts       # Entry point
      game/         # All game code
        scenes/     # Phaser scenes (2D)
        objects/    # Scene-level display components (2D)
      ui/           # UI layer: reusable widgets (2D) or DOM UI (3D)
      lib/          # Helper library: scale, storage, input, audio
      i18n/         # Message tables
    index.html
    icon.png        # 200x200 px
    package.json
    vite.config.ts
```

## Top-level directories

Under `src/` only four roles exist:

- `game/` — everything game-specific: rules, engine logic, scenes and display components
- `ui/` — the UI layer: reusable widget factories (2D) or DOM UI (3D)
- `lib/` — the helper library: scale, storage, input, audio
- `i18n/` — the message tables (`en-US.json`, `zh-CN.json`)

Phaser 2D games split `game/` into `game/scenes/` (Phaser scenes) and
`game/objects/` (scene-level display components); Three.js games keep
`game/` flat or add domain folders (`game/rendering/`, `game/levels/`, …).

## Adding a new game

1. Create `packages/tinker-xxx/`.
2. Copy structure from an existing game (tinker-2048 for Phaser 2D, tinker-ball-maze for Three.js 3D).
3. Update `package.json`: name, root `description`, `keywords`, `tinker.name`, `tinker.category`, `tinker.locales`.
4. Replace `icon.png` (200x200 px).
5. Implement game logic.
6. Run `npm install` from root to link workspaces.

## Naming convention

- Directory name and npm package name both use: `tinker-xxx` (e.g., `tinker-2048`, `tinker-ball-maze`)

## Shared code

`packages/share` is the `tinker-share` package: helpers that more than one
game uses. It is private and never published. A game imports it as
`tinker-share/<path>`.

What goes in share:

- Runtime behaviour that carries no game-specific knowledge — device
  detection, the i18n lookup, the render scale
- Three.js models, procedural textures and shaders

What stays in the game:

- Design constants, layout, HUD, controls and styles
- The message tables (`src/i18n/*.json`)
- The design size the game is authored against

The render scale is the clearest case: `tinker-share/lib/scale` holds the
algorithm, and each game's `src/lib/scale.ts` holds its own design size and
re-exports `s()`. Check share before writing a helper a second time.

See `packages/share/README.md` for the full list.

## TINKER configuration

Declare `tinker` field in each game's `package.json`:

```json
{
  "description": "Short English blurb of what the game does",
  "keywords": ["tinker", "game"],
  "tinker": {
    "name": "Game Name",
    "main": "dist/index.html",
    "icon": "icon.png",
    "category": "entertainment",
    "locales": {
      "zh-CN": { "name": "游戏名", "description": "中文描述" }
    }
  }
}
```

Notes: English description lives only at root `description` — do not also set `tinker.description`. Games use `category: "entertainment"`. `keywords` is always `["tinker", "game"]`.

## Build commands (per game)

```bash
npm run dev      # Browser dev server (Vite HMR)
npm run build    # Build (dist/)
```

## Tech stack

- 2D games: Phaser 3
- 3D games: Three.js
- Build: Vite 8
- Language: TypeScript 5

## Notes

- Games are pure web pages. They run identically in Tinker and browsers.
- No Tinker API is used — games rely only on standard web APIs.
