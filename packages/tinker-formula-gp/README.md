# tinker-formula-gp

Race a 20-car grid at full speed - DRS, ERS, tyre wear and live weather, with every pixel generated in code. A procedural 3D Formula racing game for [TINKER](https://github.com/liriliri/tinker).

![Screenshot](https://raw.githubusercontent.com/liriliri/tinker-games/master/packages/tinker-formula-gp/screenshot.png)

## Highlights

- **Two ways to race** - Quick Race with a full grid or a solo Time Trial
- **20 cars, 10 teams** - every car carries its own procedurally painted livery, race number and helmet
- **Real race mechanics** - DRS, ERS deployment, gearbox, brake temperatures, fuel burn, tyre wear and pit stops under an 80 km/h limiter
- **Weather that changes the race** - dry, light cloud, overcast, light rain, heavy rain or drying, with the grip following the track
- **Camera views** - high chase, chase, cockpit and bumper, with post-processing and synthesised audio
- **Nothing to download** - cars, liveries, circuit, sky and audio are all built in code

## Installation

Play directly in [browser](https://tinker.liriliri.io/games/formula-gp/), or install via TINKER: download from `https://tinker.liriliri.io/`, then run `npm i -g tinker-formula-gp`.

## How to Play

1. Open the **Formula GP** plugin in TINKER
2. Pick **Quick Race** for a full-grid race or **Time Trial** to run alone
3. Choose your driver and livery, then set the weather, difficulty and race distance
4. Steer with `A` / `D` or the arrow keys; throttle and brake with `W` / `S`
5. Shift up with `E` and down with `Q`; open DRS with `F` and deploy ERS with `R`
6. Change camera with `C`, look back with `V`, and recover the car with `X`

## Controls

| Action             | Keyboard                          | Gamepad                                |
| ------------------ | --------------------------------- | -------------------------------------- |
| Steer              | `A` / `D` or `←` / `→`            | Left stick                             |
| Throttle / brake   | `W` / `S` or `↑` / `↓`            | RT / LT (`A` also gives full throttle) |
| Shift up / down    | `E` / `Q` (or right / left Shift) | RB / LB                                |
| DRS                | `F`                               | X                                      |
| ERS                | `R`                               | Y                                      |
| Change camera      | `C`                               | —                                      |
| Look back          | `V`                               | —                                      |
| Recover car        | `X`                               | —                                      |
| Request pit stop   | `B`                               | —                                      |
| Skip formation lap | `Space`                           | —                                      |
| Pause              | `P` or `Esc`                      | —                                      |

With the automatic gearbox, keep holding brake after stopping to reverse. Press throttle to stop reversing and drive forward again. With manual gears, shift down from first while stopped and off the throttle, then use the throttle to reverse.

Use the arrow keys and `Enter` in the main and pause menus. Click options in Setup or Settings. Settings offers four graphics quality levels. English and Simplified Chinese follow the system language.

## Credits

TypeScript rewrite of [jolbol1/apex-gp](https://github.com/jolbol1/apex-gp): the algorithms, constants and shaders are kept identical, with types and the TINKER plugin configuration added. Upstream is ISC licensed - Copyright (c) 2026 jolbol1 and contributors.

This port is renamed **Formula GP** (the upstream project is APEX GP, kept for attribution). It has no affiliation with F1, the FIA or Formula One; the teams, drivers, circuits and event names are fictional.

## Development

```bash
npm install        # run in the repository root to link the workspace
npm run dev        # Vite dev server
npm run build      # output to dist/
```

The car model, its livery painters and the shared procedural texture helpers live in `tinker-share`, so other games can reuse them. This package defines the ten teams, twenty drivers and the grid order in `src/game/car/teams.ts`.

`three` is pinned to `^0.185.1` across the whole repository, because `src/game/rendering/lighting.ts` rewrites `THREE.ShaderChunk` and depends on that version's `CSMShader`.

## Layout

```
src/
  main.ts            entry point
  game/              engine loop, race session and rules
    car/             vehicle dynamics, opponent AI and championship roster
    rendering/       lighting, post-processing and render quality
      cameras/       cockpit and follow cameras
      effects/       particle effects and shaders
      environment/   sky and weather
      track/         circuit geometry, terrain and trackside scenery
  i18n/              translation tables
  lib/               input, synthesised audio, diagnostics and Three.js helpers
  ui/                menus and heads-up display
```

## Debug

- `?ui=0` - hide the title and menus
- `?obcaudit=1` - print the `onBeforeCompile` single-slot audit
- `Tab` (hold) - show the debug HUD (fps, draw calls, triangles, sim and render time)
