---
name: lint
description: Check code against Tinker game plugin coding standards
argument-hint: <game-name-or-file-path>
---

# Lint Game Code

Check a Tinker game against `AGENTS.md` standards. **Walk every checklist item below in order — do not skip any category** (Comments and Licia are easy to miss).

## Arguments

- Game folder (e.g. `tinker-2048`) → all `.ts` / `.css` / `.html` under `packages/<name>/`
- Or a single file path

## Checklist

Report each hit as `[Category] path:line — …`.

### 1. Naming
- Package dir + npm name: `tinker-*` kebab-case
- Class files are **lowercase by default** — the file name names the part, not the class (`game.ts`, `hud.ts`, `gameUI.ts`, `scene.ts`)
- **PascalCase is required only** when a file exports a single class and that class is instantiated more than once — the file is then named after the class (`Block.ts`, `Brick.ts`, `Enemy.ts`)
- Class identifiers always stay PascalCase, whatever the file is called (`game.ts` → `export class Game`)
- Functions/vars: camelCase; constants: `UPPER_SNAKE`; types/interfaces: PascalCase
- Scene keys: `export const SCENE_*` in the scene file that owns the key (e.g. `SCENE_GAME` in the game scene file). Other files import that constant. No `game/scenes/keys.ts`, and not a class static

### 2. Layout
- Required: `src/main.ts`, `index.html`, `icon.png` (200×200), `package.json`, `vite.config.ts`
- All game code lives under `src/game/` — Phaser 2D adds `src/game/scenes/` (Phaser scenes) and `src/game/objects/` (scene-level display components); Three.js / canvas 3D keeps `game/` flat or adds domain folders (`src/game/rendering/`, …)
- UI layer: `src/ui/` (widget factories for 2D, DOM/CSS UI for 3D); shared helpers: `src/lib/`; message tables: `src/i18n/`
- Never `utils/` / `helpers/` folders
- Legacy `src/scenes/` + `src/gameObjects/` remain in packages not yet migrated — report them as pending migration, not as the standard

### 3. Package
- Root `description`: short English blurb of what the game does — **the only English description**
- Do **not** set `tinker.description` (Tinker falls back to root `description`)
- `keywords`: always `["tinker", "game"]`
- `tinker` field: `name`, `main` (`dist/index.html`), `icon`, `category` (`entertainment` for games), `locales.zh-CN` (`name` + `description`)
- Scripts: `dev`, `build`, `format` (Prettier on `src/**/*.ts` and root html/json/ts)
- Shared libs (`phaser`, `three`, `licia`, `howler`, `planck`, `vite`, …) live at monorepo root — do not re-add in the game package
- Game-specific deps only in that package (prefer `devDependencies`)

### 4. Lib
- Pure helpers in `src/lib/` (scale, storage, input, audio, …); shared runtime lives in `tinker-share`
- No `lib/index.ts` barrel; name files by purpose
- Tiny one-offs → `lib/util.ts`; only split when the domain is large enough
- Game rules / engine logic → `src/game/`, not mixed into scenes or UI

### 5. TypeScript
- No `any` — use proper / union types
- Prefer types next to their domain (`game/`, `game/scenes/`, …); shared cross-cutting types → `src/types.ts` only when needed
- Import types from the definition site — never re-export-only

### 6. i18n
- Tables in `src/i18n/en-US.json` + `src/i18n/zh-CN.json` — same keys in both
- Keys are camelCase names, not English text — `t('raceSetup')`, never `t('RACE SETUP')`
- Runtime is shared: `t` / `tf` from `tinker-share/lib/i18n` — **no local `src/lib/i18n.ts`**
- `registerI18n(...)` once in `src/main.ts`, then `await initLanguage()`
- Rule tables carry message keys (`labelKey`), not display text
- UI strings via `t()` — not scattered literals in `.ts` or `index.html`
- Locale detection is shared — `tinker.getLanguage()`, `Intl` fallback `zh-*` → `zh-CN`; in-game switchers use `detectLocale()`
- Package listing copy: root `description` + `tinker.locales.zh-CN.description`

### 7. Comments
- English only
- **Why, not what** — delete comments that restate the next line / function name
- At most **1-2 sentences** per comment; keep the conclusion and the key numbers, drop the tuning story
- Keep non-obvious rationale (engine quirks, math, tradeoffs, upstream bugs)

### 8. Fonts & assets
- System / bundled local fonts only — no remote font URLs (`fonts.google`, CDN `@import`, …)
- Games are pure web pages; rely on standard web APIs (optional `tinker` for locale/theme only)

### 9. Dependencies & stack
- 2D → Phaser 3; 3D → Three.js; build → Vite 5; language → TypeScript 5
- Prefer `licia/*` over hand-rolled helpers (see Licia below)
- Do not introduce React / MobX / Tailwind unless the game already uses them

### 10. Licia
- Prefer `licia/*` over hand-rolled helpers (map/each/isStr/trim/clamp, etc.)
- `import x from 'licia/x'` (per-module) — do not reimplement what licia already has

## Output

```
[Category] file:line — description
```

No issues → **No violations found.** End with category totals.

## Steps

1. Glob / read target sources; check **all 10** categories.
2. Report violations; **fix** clear ones (especially Comments / Licia / i18n).
3. From the game package dir:

```bash
npm run format && npm run build
```

Then from repo root:

```bash
npx tsc --noEmit
```

4. Only edit git-tracked files — never `references/` or gitignored paths. Fix this game’s TS errors and re-run until clean.
