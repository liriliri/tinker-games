# tinker-block-breaker

Smash rainbow brick walls across 200 stages in a neon take on the classic ball-and-paddle game, with lettered power-ups, critters and guardian bosses. A colourful arcade toy for [TINKER](https://github.com/liriliri/tinker).

![Screenshot](https://raw.githubusercontent.com/liriliri/tinker-games/master/packages/tinker-block-breaker/screenshot.png)

## Highlights

- **200 stages** — the first ten are hand-built and the rest come from symmetric patterns, so a stage always looks the same
- **Eight kinds of brick** — plain, steel (two hits), unbreakable, phantom (fades out and comes back), bomb, plague (grows new bricks), gold, and a star brick that opens a secret stage
- **Sixteen power-ups** — broken bricks drop lettered capsules: triple and eight balls, burning balls, slow and fast balls, magnet, big, small, twin and ghost paddles, lasers, a safety field, an extra life, a critter zap and stacking score multipliers
- **Guardians** — every 20th stage ends with a boss that fires back and has to be broken
- **Critters** — five kinds that drift, dart, break bricks, explode or lay new ones
- **One fixed pace** — a start-stage picker unlocks every ten stages, and an extra life arrives every 25,000 points. A dev build (`npm run dev`) opens all 200 stages instead, so any stage can be checked without playing through the ones before it
- **Play your way** — steer with the mouse, a finger or the arrow keys, tap or press `Space` to launch and fire, `P` pauses, and a gamepad works too
- **Fully offline** — the sound effects ship with the plugin, so nothing is fetched at runtime
- **Bilingual interface** — English and Simplified Chinese

## Installation

Play directly in [browser](https://tinker.liriliri.io/games/block-breaker/), or install via TINKER: download from `https://tinker.liriliri.io/`, then run `npm i -g tinker-block-breaker`.

## How to Play

1. Open the **Block Breaker** plugin in TINKER, pick a starting stage, then press **Play**.
2. Move to steer the paddle and tap, click or press `Space` to launch the ball. The same action fires the lasers once you catch the `L` power-up.
3. Clear every breakable brick to finish the stage. Unbreakable green X bricks stay, and phantom bricks come back a few seconds after they fade.
4. Catch a falling letter with the paddle to trigger its power-up. Red letters make the game harder, so let those fall.
5. Hit the star brick while it shows to slip into a secret stage, and break the guardian on every 20th stage to move on.
6. You lose a life when your **last** ball drops out — losing one of several balls is part of the split reward, not a punishment. Three lives are shown in the side panel, and a new one arrives every 25,000 points.
