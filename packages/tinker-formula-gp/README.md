# tinker-formula-gp

Race a 20-car grid at full speed - DRS, ERS and live weather on a procedural circuit. A procedural 3D Formula racing game for [TINKER](https://github.com/liriliri/tinker).

![Screenshot](https://raw.githubusercontent.com/liriliri/tinker-games/master/packages/tinker-formula-gp/screenshot.png)

## Highlights

- **Two ways to race** - Quick Race with a full grid or a solo Time Trial
- **20 cars, 10 teams** - every car carries its own procedurally painted livery, race number and helmet
- **Real race mechanics** - DRS, ERS deployment, gearbox, brake temperatures and fuel burn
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
5. Open DRS with `F` and deploy ERS with `R`
6. Change camera with `C`, look back with `V`, and recover the car with `X`

## Controls

| Action             | Keyboard                          | Gamepad                                |
| ------------------ | --------------------------------- | -------------------------------------- |
| Steer              | `A` / `D` or `←` / `→`            | Left stick                             |
| Throttle / brake   | `W` / `S` or `↑` / `↓`            | RT / LT (`A` also gives full throttle) |
| DRS                | `F`                               | X                                      |
| ERS                | `R`                               | Y                                      |
| Change camera      | `C`                               | —                                      |
| Look back          | `V`                               | —                                      |
| Recover car        | `X`                               | —                                      |
| Skip formation lap | `Space`                           | —                                      |
| Pause              | `P` or `Esc`                      | —                                      |

The gearbox shifts automatically. To reverse, stop, release the brake, then press and hold it again. Release the brake while reversing to stop and return to first gear.

Use the arrow keys and `Enter` in the main and pause menus. Click options in Setup or Settings. Settings offers four graphics quality levels. English and Simplified Chinese follow the system language.

## Disclaimer

**Formula GP** has no affiliation with F1, the FIA or Formula One; the teams, drivers, circuits and event names are fictional.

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

## Race preparation

One Worker handles track and texture preparation. The track selector caches
layout, terrain buffers and the AI racing line for the race. Track requests
take priority over queued texture work. Exterior road planning uses the
placed trackside exclusions, and static mesh partitioning uses the built
geometry. Both calculations run through the same Worker during loading.

## Debug

- `?renderer=webgl` - force the WebGL 2 renderer
- `Tab` (hold) - show the debug HUD (fps, draw calls, triangles, sim and render time)

Formula GP uses Three.js WebGPURenderer and TSL for menus and races. On systems without WebGPU, Three.js automatically uses its WebGL 2 backend with the same rendering pipeline. The TAA setting uses temporal reprojection with scene motion vectors and depth.
