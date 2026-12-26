export type GameState = 'boot' | 'play' | 'victory flash'
export type ScreenFlashPhase = 'fade-in' | 'hold' | 'fade-out'

export const BALL_RADIUS = 0.25

/**
 * The ball is a mirror, so its silhouette is what the eye reads. Half the
 * segments of a smooth sphere still cost a third of the triangles.
 */
export const BALL_SEGMENT_WIDTH = 32
export const BALL_SEGMENT_HEIGHT = 24

export const CAMERA_FOV = 60
const CAMERA_BASE_DISTANCE = 6.2
export const CAMERA_LIGHT_HEIGHT = 1.3

/** Zoom out on tall (portrait) viewports so horizontal coverage stays playable. */
export function getCameraDistance(
  aspect = window.innerWidth / window.innerHeight,
) {
  if (aspect >= 1) {
    return CAMERA_BASE_DISTANCE
  }
  return CAMERA_BASE_DISTANCE / aspect
}

export const TONE_MAPPING_EXPOSURE = 1.42
export const VICTORY_FLASH_PEAK_EXPOSURE = 4.2
export const VICTORY_FLASH_FADE_IN_MS = 520
export const VICTORY_FLASH_FADE_OUT_MS = 920
export const VICTORY_FLASH_MIN_HOLD_MS = 100
/**
 * The render resolution multiplier never goes above this, so a 3x phone
 * does not pay for nine times the pixels of a 1x one.
 */
const MAX_PIXEL_RATIO = 2
/** The drawing buffer never gets an edge longer than this. */
const MAX_RENDER_EDGE = 2048
/** Anisotropic filtering past this is not worth the samples on a top-down view. */
export const MAX_ANISOTROPY = 4

/**
 * The device pixel ratio the canvas draws at: the device ratio, capped so a 3x
 * screen does not pay for nine times the pixels, and pulled back further when
 * even that would push an edge past the budget.
 */
export function getRenderPixelRatio(
  width = window.innerWidth,
  height = window.innerHeight,
): number {
  const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
  const edge = Math.max(width, height)
  return Math.min(ratio, MAX_RENDER_EDGE / edge)
}

export const SHADOW_WARMUP_FRAMES = 4
export const SHADOW_MAP_SIZE = 2048
/**
 * The cube map is only read by a ball that is ~45px wide, so a small one is
 * indistinguishable and costs a quarter of the fill.
 */
export const ENV_MAP_SIZE = 64
/** Limit the six-pass reflection refresh to 20 Hz while the ball moves. */
export const ENV_MAP_UPDATE_INTERVAL_MS = 50
/**
 * How far the ball has to travel before its reflection is re-baked. The cube
 * map is small and blurry, so a stale reflection is invisible, while every
 * refresh costs six extra passes over the whole scene.
 */
export const ENV_MAP_MOVE_THRESHOLD = 0.2

const POINT_LIGHT_INTENSITY = 2.0
export const PLAY_LIGHT_INTENSITY = POINT_LIGHT_INTENSITY * 0.85
export const AMBIENT_LIGHT_INTENSITY = 0.52
export const SHADOW_INTENSITY = 1.15
export const SHADOW_NORMAL_BIAS = 0.0002
export const SHADOW_RADIUS = 1
/** How far the ball has to travel before its shadow map is baked again. */
export const SHADOW_MOVE_EPSILON = 0.01

/** Average frame interval that triggers a lower render scale. */
export const SLOW_FRAME_MS = 21
/** Average interval below which a 60 Hz display can try a higher scale. */
export const FAST_FRAME_MS = 19.5
/** The steps the render scale falls back through. */
export const RENDER_SCALE_STEPS = [1, 0.8, 0.65, 0.5]
/** How often the frame time is looked at. */
export const SCALE_CHECK_FRAMES = 45
/** How many frames to wait after a scale change before judging it. */
export const SCALE_COOLDOWN_FRAMES = 30
/** Room the shadow camera leaves for the shadows the walls cast. */
const SHADOW_CAMERA_MARGIN = 1.2

/**
 * The span of the shadow camera. It only has to cover what the camera can see,
 * so it follows the viewport instead of the level size: a bigger maze then
 * does not spread the same shadow map over more ground.
 */
export function getShadowCameraSpan(
  aspect = window.innerWidth / window.innerHeight,
): number {
  const halfHeight =
    getCameraDistance(aspect) * Math.tan((CAMERA_FOV * Math.PI) / 360)
  return Math.max(halfHeight, halfHeight * aspect) + SHADOW_CAMERA_MARGIN
}

export const ROLLING_SOUND_MIN_SPEED = 0.05
export const ROLLING_SOUND_MAX_SPEED = 2.5
export const ROLLING_SOUND_MAX_VOLUME = 0.7
export const ROLLING_SOUND_SPEED_SMOOTHING = 0.18
export const ROLLING_SOUND_VOLUME_SMOOTHING = 0.12
export const HIT_SOUND_MIN_IMPULSE = 0.35
export const HIT_SOUND_MAX_IMPULSE = 2.5
export const HIT_SOUND_MIN_VOLUME = 0.15
export const HIT_SOUND_MAX_VOLUME = 0.65
export const HIT_SOUND_COOLDOWN_MS = 70
