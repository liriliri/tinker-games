export const COLORS = {
  background: 0x03070f,
  cyan: 0x4dfed2,
  orange: 0xff9a3c,
  red: 0xff4d6a,
} as const

/** Sprites use the original pixel sizes, enlarged so they read on wide screens. */
export const SPRITE_SCALE = 1.5
/** Procedural textures are drawn at twice their display size to stay sharp. */
export const TEXTURE_PIXEL_RATIO = 2

export const PLAYER_BOTTOM_OFFSET = 94
export const PLAYER_HALF_SIZE = 4 * SPRITE_SCALE
/**
 * The generated fighter is drawn much larger than the original 24px sprite:
 * its art only fills about 70% of the frame, and a small ship reads as a
 * speck on a wide screen.
 */
export const PLAYER_SPRITE_SIZE = 78
export const PLASMA_SPEED = 800
export const PLASMA_SIZE = 96
export const START_EMPS = 3
export const EMP_LIFETIME = 1
/** Radius of the ring in the generated EMP texture, as a fraction of its width. */
export const EMP_RING = 0.42
export const WAVE_END_DELAY = 2
export const IDLE_HINT_DELAY = 8
export const GAME_OVER_INPUT_DELAY = 1.5
export const VOLUME_STEP = 0.1
/** The lock-on reticle closes in from the start size to the end size. */
export const RETICLE_START_SIZE = 220
export const RETICLE_END_SIZE = 64
/** An explosion grows to this many times its base size before it fades out. */
export const BLAST_SIZE = 256
export const BLAST_MAX_SCALE = 2.5
