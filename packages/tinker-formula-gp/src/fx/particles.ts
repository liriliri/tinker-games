/**
 * FORMULA GP — particle and volumetric FX.
 *
 * NOTE: `size` is a WORLD-SPACE RADIUS IN METRES everywhere in this module.
 */

import * as THREE from 'three'
import { makeRng, hashSeed, seamlessFbm, type Rng } from 'tinker-share/models/vehicles/formula1'
import { clamp } from 'tinker-share/lib/math'

// -- Public shapes --

type ParticleSurface = 'track' | 'kerb' | 'runoff' | 'gravel' | 'grass'

interface ParticlesOptions {
  playerIndex?: number
  tarmacShimmer?: number
  speedStreaks?: number
  maxSmoke?: number
  maxDust?: number
  maxSpark?: number
  maxSpray?: number
  maxDebris?: number
  maxHaze?: number
  maxWind?: number
  sunScale?: number
  ambientScale?: number
}

interface SmokeOptions {
  colour?: readonly number[]
  density?: number
  scale?: number
  rise?: number
}

interface LockupHazeOptions {
  colour?: readonly number[]
}

interface DustOptions {
  surface?: ParticleSurface
  colour?: readonly number[]
  size?: number
  grow?: number
  lifetime?: number
  rise?: number
  density?: number
}

interface SparksOptions {
  floor?: number
  spread?: number
  rise?: number
  tangent?: { readonly x: number; readonly z: number }
  stride?: number
  jitter?: number
  colour?: readonly number[]
  drag?: number
}

interface SprayOptions {
  colour?: readonly number[]
}

interface DebrisOptions {
  floor?: number
  jitter?: number
  spread?: number
  rise?: number
  size?: number
  lifetime?: number
  colour?: readonly number[]
  drag?: number
}

interface MarblesOptions {
  floor?: number
}

interface CarbonShardsOptions {
  floor?: number
}

interface HeatHazeOptions {
  jitter?: number
  rise?: number
  size?: number
  grow?: number
  lifetime?: number
  colour?: readonly number[]
  alpha?: number
}

interface ParticlesPostFX {
  readonly aoPass?: {
    readonly enabled?: boolean
    readonly depthTexture?: THREE.Texture | null
  } | null
}

interface ParticleCircuit {
  halfWidth: number
  readonly samples?: ReadonlyArray<{ readonly width: number }>
  sampleIndex(s: number): number
  curvatureAt(s: number): number
}

interface ParticleVehicle {
  readonly speed: number
  readonly position: THREE.Vector3
  readonly yaw: number
  readonly u: number
  readonly v: number
  readonly trackS: number
  readonly trackLateral: number
  readonly slipRatio: ArrayLike<number>
  readonly slipAngle: ArrayLike<number>
  readonly brakeTemp: ArrayLike<number>
  readonly lockup: ArrayLike<number>
  readonly suspension: ArrayLike<number>
  readonly controls: {
    readonly brake: number
    readonly throttle: number
  }
  readonly circuit?: ParticleCircuit | null
}

export interface ParticleCar {
  readonly index: number
  readonly vehicle: ParticleVehicle
}

interface PoolOptions {
  count: number
  map: THREE.Texture
  atlas?: number
  blending: THREE.Blending
  opacity?: number
  fadeIn?: number
  fadeOut?: number
  spin?: number
  soft?: number
  sorted?: boolean
  maxPx?: number
  turbulence?: number
  turbScale?: number
  wind?: number
  growDecay?: number
  defines?: string[]
  renderOrder?: number
  stretch?: number
  bounce?: number
  camRel?: number
  maxStreak?: number
  depthWrite?: boolean
  refract?: number
}

interface ParticleSpawnOptions {
  size: number
  grow?: number
  lifetime: number
  colour: readonly number[]
  seed: number
  alpha?: number
  drag?: number
  gravity?: number
  floor?: number
}

interface SmokeLobe {
  x: number
  y: number
  r: number
  w: number
}

// -- Local sprite bakes --

function dataTexture(
  px: Uint8Array,
  w: number,
  h: number,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.DataTexture {
  const t = new THREE.DataTexture(
    px,
    w,
    h,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  t.colorSpace = colorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

const B = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)))

/** 2x2 atlas of four smoke puffs. Alpha is the density; RED carries a smoothed thickness for self-shadowing. */
function smokePuffAtlas(cell = 256): THREE.DataTexture {
  const size = cell * 2
  const px = new Uint8Array(size * size * 4)
  const rng = makeRng(hashSeed('fx/smokePuff'))
  const cells: Array<{ lobes: SmokeLobe[]; seed: number }> = []
  for (let c = 0; c < 4; c++) {
    const lobes: SmokeLobe[] = []
    const n = 4 + ((rng() * 3) | 0)
    for (let i = 0; i < n; i++) {
      lobes.push({
        x: (rng() - 0.5) * 0.42,
        y: (rng() - 0.5) * 0.42,
        r: 0.3 + rng() * 0.26,
        w: 0.55 + rng() * 0.45,
      })
    }
    cells.push({ lobes, seed: 100 + c * 37 })
  }

  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const c = cells[cy * 2 + cx]
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const u = (x + 0.5) / cell - 0.5
          const v = (y + 0.5) / cell - 0.5
          let d = 0
          for (const l of c.lobes) {
            const dr = Math.hypot(u - l.x, v - l.y) / l.r
            d += Math.max(0, 1 - dr * dr) * l.w
          }
          d = Math.min(1, d * 0.85)
          const n1 = seamlessFbm(x / cell, y / cell, {
            freq: 4,
            octaves: 4,
            seed: c.seed,
          })
          const n2 = seamlessFbm(x / cell + 0.31, y / cell + 0.17, {
            freq: 11,
            octaves: 4,
            seed: c.seed + 11,
          })
          const n3 = seamlessFbm(x / cell + 0.62, y / cell + 0.44, {
            freq: 27,
            octaves: 3,
            seed: c.seed + 23,
          })
          let a =
            d * (0.35 + 1.05 * n1) * (0.6 + 0.75 * n2) * (0.78 + 0.42 * n3)
          const edge = Math.max(Math.abs(u), Math.abs(v)) * 2
          a *= Math.max(0, 1 - Math.pow(edge, 4))
          // SOFT KNEE, NOT A CLAMP: `min(1, a * 1.5)` saturated everything but the rim
          // and the sprite read as a flat-topped disc. An exponential knee never reaches 1.
          a = 1 - Math.exp(-a * 1.75)
          const thick = Math.min(
            1,
            Math.pow(d, 0.75) * (0.55 + 0.75 * n1) * 1.25,
          )
          const i = ((cy * cell + y) * size + (cx * cell + x)) * 4
          px[i] = B(thick)
          px[i + 1] = B(0.5 + n1 * 0.5)
          px[i + 2] = B(n2)
          px[i + 3] = B(a)
        }
      }
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

function debrisAtlas(cell = 64): THREE.DataTexture {
  const size = cell * 2
  const px = new Uint8Array(size * size * 4)
  const shape = (k: number, u: number, v: number): number => {
    const r = Math.hypot(u, v)
    if (k === 0) return r < 0.42 ? 1 : 0 // marble
    if (k === 1) {
      // angular stone
      const a = Math.atan2(v, u)
      const rr = 0.3 + 0.1 * Math.cos(a * 5 + 0.7) + 0.05 * Math.cos(a * 3)
      return r < rr ? 1 : 0
    }
    if (k === 2)
      return Math.abs(u) < 0.055 - Math.abs(v) * 0.08 && Math.abs(v) < 0.44
        ? 1
        : 0 // blade
    return Math.abs(u * 0.9 + v * 0.35) < 0.3 - Math.abs(v) * 0.5 &&
      Math.abs(v) < 0.4
      ? 1
      : 0 // shard
  }
  for (let cy = 0; cy < 2; cy++) {
    for (let cx = 0; cx < 2; cx++) {
      const k = cy * 2 + cx
      for (let y = 0; y < cell; y++) {
        for (let x = 0; x < cell; x++) {
          const u = (x + 0.5) / cell - 0.5
          const v = (y + 0.5) / cell - 0.5
          let a = 0
          for (let sy = -1; sy <= 1; sy++) {
            for (let sx = -1; sx <= 1; sx++)
              a += shape(k, u + sx / (cell * 2.2), v + sy / (cell * 2.2))
          }
          a /= 9
          const lit = 0.55 + 0.45 * clamp(0.5 - v * 1.6, 0, 1)
          const i = ((cy * cell + y) * size + (cx * cell + x)) * 4
          px[i] = B(lit)
          px[i + 1] = B(lit)
          px[i + 2] = B(lit)
          px[i + 3] = B(a)
        }
      }
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

/** Swirl normal + radial mask for the refraction pool. RG = xy gradient, A = mask. */
function swirlNormal(size = 128): THREE.DataTexture {
  const px = new Uint8Array(size * size * 4)
  const h = (x: number, y: number): number =>
    seamlessFbm(x / size, y / size, { freq: 4, octaves: 4, seed: 77 })
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5,
        v = (y + 0.5) / size - 0.5
      const gx = h(x + 1, y) - h(x - 1, y)
      const gy = h(x, y + 1) - h(x, y - 1)
      const r = Math.hypot(u, v) * 2
      const mask = Math.pow(clamp(1 - r, 0, 1), 1.5)
      const i = (y * size + x) * 4
      px[i] = B(0.5 + gx * 3.5)
      px[i + 1] = B(0.5 + gy * 3.5)
      px[i + 2] = 128
      px[i + 3] = B(mask)
    }
  }
  return dataTexture(px, size, size, THREE.NoColorSpace)
}

// -- Shaders --

const VERT = /* glsl */ `
attribute float aSize;
attribute float aLife;      // 0 = born, 1 = dead
attribute vec3  aColour;
attribute float aSeed;
attribute vec3  aVel;
attribute float aAlpha;

uniform float uPixelScale;   // drawingBufferHeight / (2 tan(fov/2))
uniform float uStretch;      // seconds of velocity the streak spans (0 = round)
uniform vec2  uHalfRes;
uniform vec3  uCamVel;       // world m/s of the camera itself
uniform float uCamRel;       // 1 = streak along APPARENT motion, 0 = world motion
uniform float uMaxStreak;    // pixel cap on the streak (also caps sprite fill)
uniform float uMaxPx;        // 0 = unbounded; else fade the sprite out as it fills
                             // the frame, so nothing can sit ON the lens

varying float vLife;
varying vec3  vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2  vDir;
varying float vAlpha;
varying float vBig;

void main() {
  vLife = aLife;
  vColour = aColour;
  vSeed = aSeed;
  vAlpha = aAlpha;
  vRadius = aSize;

  if ( aLife >= 1.0 ) {                 // parked: never rasterise
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    gl_PointSize = 0.0;
    return;
  }

  float lenPx = 0.0;
  vec2 dir = vec2( 0.0, 1.0 );

#ifdef STRETCH
  // Streak along APPARENT motion, not world motion: a shutter smear is the path
  // traced across the SENSOR, so the velocity that matters is relative to the camera.
  vec3 sVel = aVel - uCamVel * uCamRel;
  vec4 mvH = modelViewMatrix * vec4( position, 1.0 );
  vec4 mvT = modelViewMatrix * vec4( position - sVel * uStretch, 1.0 );
  vec4 cH = projectionMatrix * mvH;
  vec4 cT = projectionMatrix * mvT;
  vec2 d = ( cH.xy / max( cH.w, 1e-4 ) - cT.xy / max( cT.w, 1e-4 ) ) * uHalfRes;
  lenPx = min( length( d ), uMaxStreak );
  if ( lenPx > 0.75 ) dir = d / lenPx; else lenPx = 0.0;
#endif

  // The sprite stays centred on the particle's TRUE position and the capsule is
  // ONE-SIDED inside it (see FRAG). Centring it mid-streak pushes a ground-skimming
  // spark BELOW the tarmac and the depth test eats it.
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;

  float px = aSize * uPixelScale / max( -mv.z, 0.35 );
  // SCREEN-SIZE CEILING. A world-space sprite the camera drives INTO grows without
  // bound: the measured peak shimmer sprite was 1347 px across and the measured peak
  // chip radius on 'hud' was 119 px. The ceiling is measured BEFORE the streak.
  vBig = 1.0;
  if ( uMaxPx > 0.0 ) {
    vBig = clamp( ( uMaxPx * 1.75 - px ) / ( uMaxPx * 0.75 ), 0.0, 1.0 );
    px = min( px, uMaxPx * 1.75 );
  }
#ifdef STRETCH
  px += lenPx * 2.0;
#endif
  vSizePx = clamp( px, 1.0, 1024.0 );
  vLenPx = lenPx;
  vDir = dir;
  gl_PointSize = vSizePx;
}
`

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec2  uAtlas;        // (cols, rows)
uniform float uFadeIn;
uniform float uFadeOut;
uniform float uOpacity;
uniform float uSpin;

uniform vec3  uSunDir;       // VIEW space, fragment -> sun
uniform vec3  uSunColour;
uniform vec3  uAmbColour;
uniform vec3  uGroundColour;

uniform sampler2D uDepth;
uniform vec2  uRes;
uniform float uNear;
uniform float uFar;
uniform float uSoft;
uniform float uSoftOn;

uniform vec3  uFogColour;
uniform float uFogDensity;

uniform sampler2D uScene;
uniform float uRefract;
uniform float uTime;

varying float vLife;
varying vec3  vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2  vDir;
varying float vAlpha;
varying float vBig;

float viewDepth( float d ) {
  // perspectiveDepthToViewZ, returned positive (metres in front of the eye).
  return ( uNear * uFar ) / ( uFar - ( uFar - uNear ) * d );
}

void main() {
  if ( vLife >= 1.0 ) discard;

  vec2 pc = gl_PointCoord;
  pc.y = 1.0 - pc.y;                 // POINTS coords are top-left origin
  vec2 q = pc - 0.5;

  float alpha;
  vec3  albedo = vec3( 1.0 );
  float thick = 0.0;
  float nz = 0.0;
  // How much of THIS fragment is the incandescent filament rather than its halo.
  float hotMask = 0.0;

#ifdef STRETCH
  vec2 p = q * vSizePx;
  float along  = dot( p, vDir );
  float across = dot( p, vec2( -vDir.y, vDir.x ) );
  // ONE-SIDED capsule: the head sits at the sprite centre (= the particle's real world position) and the tail runs back along -vDir (which points tail -> head).
  float L = vLenPx;
  float t = clamp( along, -L, 0.0 );
  float dist = length( vec2( along - t, across ) );
  float R = max( 0.75, ( vSizePx - 2.0 * vLenPx ) * 0.5 );
  float core = clamp( 1.0 - dist / R, 0.0, 1.0 );
  float head = clamp( 1.0 + along / max( L, 1.0 ), 0.0, 1.0 );
  // OPTICAL HALO. A 2-3 px core is a firefly and the bloom prefilter's Karis average
  // throws fireflies away. The halo radius is a LENS property, not a particle one.
  float glow = exp( -dist / clamp( R * 1.4, 1.15, 3.2 ) );
  alpha = pow( core, 1.6 ) * mix( 0.05, 1.0, head * head )
        + glow * 0.20 * mix( 0.02, 1.0, head * head );
  // COLOUR IS A FUNCTION OF RADIUS, NOT JUST OF AGE. Adding orange at the centre on
  // top of an already orange EMBER body put the chip in one flat orange band.
  hotMask = pow( core, 3.5 ) * head;
  albedo = vec3( 1.0 ) + vec3( 0.35 ) * pow( core, 8.0 ) * head;
  nz = sqrt( max( 0.0, 1.0 - min( 1.0, core ) ) );
#else
  float ang = vSeed * 6.2831853 + uSpin * vLife * ( vSeed - 0.5 ) * 5.0;
  float ca = cos( ang ), sa = sin( ang );
  vec2 r = vec2( ca * q.x - sa * q.y, sa * q.x + ca * q.y ) + 0.5;
  if ( r.x < 0.0 || r.x > 1.0 || r.y < 0.0 || r.y > 1.0 ) discard;
  float cellIdx = floor( vSeed * uAtlas.x * uAtlas.y * 0.999 );
  vec2 cell = vec2( mod( cellIdx, uAtlas.x ), floor( cellIdx / uAtlas.x ) );
  vec2 uv = ( cell + r ) / uAtlas;
  vec4 tex = texture2D( uMap, uv );
  alpha = tex.a;
  albedo = vec3( 1.0 );
  thick = tex.r;
  float rr = min( 1.0, dot( q * 2.0, q * 2.0 ) );
  nz = sqrt( 1.0 - rr );
  #ifdef CHIP
    // A chip is a solid object: alpha only anti-aliases the silhouette; it must not self-shadow like a gas.
    albedo = vec3( 0.55 + tex.r * 0.70 );
    alpha = smoothstep( 0.30, 0.62, alpha );
    thick = 0.10;
  #endif
#endif

  if ( alpha <= 0.0 ) discard;

  float fade = smoothstep( 0.0, uFadeIn, vLife ) * ( 1.0 - smoothstep( uFadeOut, 1.0, vLife ) ) * vBig;

  // --- soft particles ------------------------------------------------------
#ifdef SOFT
  if ( uSoftOn > 0.5 ) {
    float sceneD = texture2D( uDepth, gl_FragCoord.xy / uRes ).x;
    float sceneZ = viewDepth( sceneD );
    float myZ = vViewZ - nz * vRadius;
    float soft = clamp( ( sceneZ - myZ ) / uSoft, 0.0, 1.0 );
    fade *= soft * soft * ( 3.0 - 2.0 * soft );
  }
#endif

  // --- lighting ------------------------------------------------------------
#ifdef LIT
  vec3 n = vec3( q * 2.0, nz );
  float ndl = dot( n, uSunDir );
  float wrap = max( 0.0, ndl * 0.6 + 0.4 );
  float trans = pow( max( 0.0, -ndl * 0.7 + 0.3 ), 3.0 );   // sun through the puff
  float shadow = mix( 1.0, 0.30, thick );                   // dense core self-shadows
  vec3 lit = uAmbColour * ( 0.62 + 0.38 * nz )
           + uGroundColour * ( 0.30 - 0.22 * nz )
           + uSunColour * wrap * shadow
           + uSunColour * trans * 0.85 * ( 1.0 - thick * 0.55 );
  albedo *= lit;
#endif

#ifdef EMBER
  // Titanium burns white-hot then cools through orange to a deep red. The exponent is
  // > 0.5 so a chip HOLDS its white-hot phase for the first ~15% of its life.
  float k = pow( vLife, 0.90 * ( 0.72 + vSeed * 0.62 ) );
  // TITANIUM, NOT MAGNESIUM. The birth colour is 7:1 red:blue and 5.4x the bloom
  // threshold: a dragging skid stacks 100 of them additively into white ribbons.
  vec3 hot  = vec3( 9.0, 4.6, 1.3 );
  vec3 mid  = vec3( 4.4, 1.35, 0.20 );
  vec3 cool = vec3( 1.5, 0.22, 0.03 );
  vec3 body = k < 0.45 ? mix( hot, mid, k / 0.45 ) : mix( mid, cool, ( k - 0.45 ) / 0.55 );
  // WHITE-HOT CORE, ORANGE FALLOFF. Titanium leaves the plank at ~3000 K, so the
  // filament is nearly white and the orange is the cooler shell plus lens glow.
  float chill = 1.0 - smoothstep( 0.06, 0.42, vLife );
  float lum = dot( body, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 whiteHot = mix( body, vec3( lum ), 0.86 ) * 2.5;
  albedo *= mix( body, whiteHot, hotMask * chill );
#endif

#ifdef REFRACT
  // Heat shimmer: offset the framebuffer copy through a scrolling swirl normal, in screen space.
  vec2 sub = texture2D( uMap, fract( uv * 1.6 + vec2( uTime * 0.11 + vSeed, uTime * 0.27 ) ) ).rg - 0.5;
  float amp = alpha * vAlpha * ( 1.0 - abs( vLife * 2.0 - 1.0 ) );
  vec2 suv = clamp( gl_FragCoord.xy / uRes + sub * uRefract * amp, 0.002, 0.998 );
  vec3 bg = texture2D( uScene, suv ).rgb;
  // vAlpha IS THE COMPOSITE WEIGHT, not just the offset amplitude. Compositing at
  // the swirl mask's own alpha replaced the background with a shifted copy of it.
  gl_FragColor = vec4( bg * vColour, alpha * fade * uOpacity * vAlpha );
  return;
#endif

  // --- fog -----------------------------------------------------------------
  float fogF = 1.0 - exp( -vViewZ * vViewZ * uFogDensity * uFogDensity );
#ifdef ADDITIVE
  fade *= 1.0 - fogF;
#else
  albedo = mix( albedo, uFogColour, fogF * 0.9 );
#endif

  float a = alpha * fade * uOpacity * vAlpha;
  if ( a < 0.0035 ) discard;
  gl_FragColor = vec4( albedo * vColour, a );
}
`

// -- Pool --

const SORT_BUCKETS = 512
const SORT_RANGE = 260 // metres; anything further sorts into the far bucket

class Pool {
  count: number
  cursor: number
  live: number
  sorted: boolean
  turbulence: number
  turbScale: number
  bounce: number
  wind: number
  growDecay: number
  pos: Float32Array
  vel: Float32Array
  size: Float32Array
  grow: Float32Array
  life: Float32Array
  rate: Float32Array
  colour: Float32Array
  seed: Float32Array
  alpha: Float32Array
  drag: Float32Array
  gravity: Float32Array
  floor: Float32Array
  phase: Float32Array
  settled: Uint8Array
  index: Uint16Array
  geometry: THREE.BufferGeometry
  material: THREE.ShaderMaterial
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  keys: Uint16Array | null = null
  counts: Uint32Array | null = null

  constructor(scene: THREE.Scene, o: PoolOptions) {
    const count = (this.count = o.count)
    this.cursor = 0
    this.live = 0
    this.sorted = !!o.sorted
    this.turbulence = o.turbulence ?? 0
    this.turbScale = o.turbScale ?? 0.35
    this.bounce = o.bounce ?? 0
    this.wind = o.wind ?? 0
    // Gas expands fast at birth then stalls; a constant rate gives a featureless dome.
    this.growDecay = o.growDecay ?? 0

    this.pos = new Float32Array(count * 3)
    this.vel = new Float32Array(count * 3)
    this.size = new Float32Array(count)
    this.grow = new Float32Array(count)
    this.life = new Float32Array(count).fill(1)
    this.rate = new Float32Array(count)
    this.colour = new Float32Array(count * 3)
    this.seed = new Float32Array(count)
    this.alpha = new Float32Array(count)
    this.drag = new Float32Array(count)
    this.gravity = new Float32Array(count)
    this.floor = new Float32Array(count).fill(-1e5)
    this.phase = new Float32Array(count)
    /** 1 once a particle has come to rest on `floor` — see the bounce in step(). */
    this.settled = new Uint8Array(count)

    const g = new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aVel',
      new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aSize',
      new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aLife',
      new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setAttribute(
      'aColour',
      new THREE.BufferAttribute(this.colour, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    )
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1))
    g.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage),
    )
    this.index = new Uint16Array(count)
    g.setIndex(
      new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage),
    )
    g.setDrawRange(0, 0)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    this.geometry = g

    const defines: Record<string, string> = {}
    for (const d of o.defines ?? []) defines[d] = ''

    this.material = new THREE.ShaderMaterial({
      defines,
      uniforms: {
        uMap: { value: o.map },
        uAtlas: { value: new THREE.Vector2(o.atlas ?? 1, o.atlas ?? 1) },
        uPixelScale: { value: 900 },
        uStretch: { value: o.stretch ?? 0 },
        uHalfRes: { value: new THREE.Vector2(800, 450) },
        uCamVel: { value: new THREE.Vector3() },
        uCamRel: { value: o.camRel ?? 0 },
        uMaxStreak: { value: o.maxStreak ?? 120 },
        uMaxPx: { value: o.maxPx ?? 0 },
        uFadeIn: { value: o.fadeIn ?? 0.1 },
        uFadeOut: { value: o.fadeOut ?? 0.45 },
        uOpacity: { value: o.opacity ?? 1 },
        uSpin: { value: o.spin ?? 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColour: { value: new THREE.Color(1.6, 1.5, 1.35) },
        uAmbColour: { value: new THREE.Color(0.55, 0.62, 0.78) },
        uGroundColour: { value: new THREE.Color(0.18, 0.17, 0.16) },
        uDepth: { value: null },
        uRes: { value: new THREE.Vector2(1600, 900) },
        uNear: { value: 0.25 },
        uFar: { value: 6000 },
        uSoft: { value: o.soft ?? 1.2 },
        uSoftOn: { value: 0 },
        uFogColour: { value: new THREE.Color(0.62, 0.71, 0.82) },
        uFogDensity: { value: 0.00035 },
        uScene: { value: null },
        uRefract: { value: o.refract ?? 0 },
        uTime: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: o.depthWrite ?? false,
      depthTest: true,
      blending: o.blending,
    })

    this.points = new THREE.Points(g, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = o.renderOrder ?? 20
    scene.add(this.points)

    if (this.sorted) {
      this.keys = new Uint16Array(count)
      this.counts = new Uint32Array(SORT_BUCKETS + 1)
    }
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, o: ParticleSpawnOptions): void {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.count
    const i3 = i * 3
    this.pos[i3] = p.x
    this.pos[i3 + 1] = p.y
    this.pos[i3 + 2] = p.z
    this.vel[i3] = v.x
    this.vel[i3 + 1] = v.y
    this.vel[i3 + 2] = v.z
    this.size[i] = o.size
    this.grow[i] = o.grow ?? 0
    this.life[i] = 0
    this.rate[i] = 1 / Math.max(0.05, o.lifetime)
    this.colour[i3] = o.colour[0]
    this.colour[i3 + 1] = o.colour[1]
    this.colour[i3 + 2] = o.colour[2]
    this.seed[i] = o.seed
    this.alpha[i] = o.alpha ?? 1
    this.drag[i] = o.drag ?? 1.2
    this.gravity[i] = o.gravity ?? 0
    this.floor[i] = o.floor ?? -1e5
    this.phase[i] = o.seed * 62.83
    this.settled[i] = 0
  }

  /** Integrate one step. `t` is the running FX clock (turbulence phase). */
  step(dt: number, t: number, windX: number, windZ: number): void {
    const {
      pos,
      vel,
      life,
      rate,
      drag,
      gravity,
      size,
      grow,
      floor,
      phase,
      settled,
    } = this
    const turb = this.turbulence
    const ts = this.turbScale
    const wind = this.wind
    const gd = this.growDecay > 0 ? Math.exp(-this.growDecay * dt) : 0
    for (let i = 0; i < this.count; i++) {
      if (life[i] >= 1) continue
      life[i] += rate[i] * dt
      const i3 = i * 3
      const d = Math.exp(-drag[i] * dt)

      if (turb > 0) {
        // Cheap divergence-light swirl: three orthogonal sine lobes in world space so neighbours curl together.
        const px = pos[i3] * ts,
          py = pos[i3 + 1] * ts * 1.7,
          pz = pos[i3 + 2] * ts
        const ph = phase[i]
        const a = turb * (1 - life[i] * 0.55) * dt
        vel[i3] +=
          (Math.sin(py + t * 1.7 + ph) + 0.6 * Math.cos(pz * 2.3 - t * 1.1)) * a
        vel[i3 + 1] +=
          (Math.sin(pz + t * 1.3 + ph * 0.7) +
            0.6 * Math.cos(px * 2.1 + t * 0.9)) *
          a *
          0.7
        vel[i3 + 2] +=
          (Math.sin(px + t * 1.5 + ph * 1.3) +
            0.6 * Math.cos(py * 1.9 - t * 1.4)) *
          a
      }

      vel[i3] = vel[i3] * d + wind * windX * dt
      vel[i3 + 1] = vel[i3 + 1] * d + gravity[i] * dt
      vel[i3 + 2] = vel[i3 + 2] * d + wind * windZ * dt

      pos[i3] += vel[i3] * dt
      pos[i3 + 1] += vel[i3 + 1] * dt
      pos[i3 + 2] += vel[i3 + 2] * dt

      if (this.bounce > 0 && pos[i3 + 1] < floor[i]) {
        pos[i3 + 1] = floor[i]
        if (vel[i3 + 1] < 0) {
          vel[i3 + 1] = -vel[i3 + 1] * this.bounce
          vel[i3] *= 0.62
          vel[i3 + 2] *= 0.62
          // A spark that has stopped skipping dies quickly rather than sliding — but ONCE.
          // An unguarded `rate *= 1.9` compounded as 1.9^n and the shower was dead in 4 frames.
          if (vel[i3 + 1] < 0.5 && !settled[i]) {
            settled[i] = 1
            rate[i] *= 1.9
          }
        }
      }

      size[i] += grow[i] * dt
      if (gd > 0) grow[i] *= gd
      if (size[i] < 0.004) life[i] = 1
    }
  }

  reindex(cam: THREE.Vector3): void {
    const { life, pos, index } = this
    const n = this.count
    let live = 0

    if (!this.sorted) {
      for (let i = 0; i < n; i++) if (life[i] < 1) index[live++] = i
    } else {
      const keys = this.keys!
      const counts = this.counts!.fill(0)
      const scale = SORT_BUCKETS / SORT_RANGE
      for (let i = 0; i < n; i++) {
        if (life[i] >= 1) continue
        const i3 = i * 3
        const dx = pos[i3] - cam.x,
          dy = pos[i3 + 1] - cam.y,
          dz = pos[i3 + 2] - cam.z
        let k = (Math.sqrt(dx * dx + dy * dy + dz * dz) * scale) | 0
        if (k >= SORT_BUCKETS) k = SORT_BUCKETS - 1
        k = SORT_BUCKETS - 1 - k // bucket 0 = farthest, drawn first
        keys[i] = k
        counts[k]++
        live++
      }
      let acc = 0
      for (let b = 0; b < SORT_BUCKETS; b++) {
        const c = counts[b]
        counts[b] = acc
        acc += c
      }
      for (let i = 0; i < n; i++) if (life[i] < 1) index[counts[keys[i]]++] = i
    }

    this.live = live
    this.geometry.setDrawRange(0, live)
    if (live > 0) {
      this.geometry.index!.needsUpdate = true
      this.geometry.getAttribute('position').needsUpdate = true
      this.geometry.getAttribute('aVel').needsUpdate = true
      this.geometry.getAttribute('aSize').needsUpdate = true
      this.geometry.getAttribute('aLife').needsUpdate = true
      this.geometry.getAttribute('aColour').needsUpdate = true
      this.geometry.getAttribute('aSeed').needsUpdate = true
      this.geometry.getAttribute('aAlpha').needsUpdate = true
    }
    this.points.visible = live > 0
  }

  clear(): void {
    this.life.fill(1)
    this.live = 0
    this.geometry.setDrawRange(0, 0)
    this.points.visible = false
  }

  dispose(): void {
    this.points.parent?.remove(this.points)
    this.geometry.dispose()
    this.material.dispose()
  }
}

// -- Spark bounce light --

/**
 * SPARK BOUNCE LIGHT — additive particles add their own radiance to the frame but never
 * to the surface they skitter across, so the road under a shower needs its own flat
 * additive patch (no shadow pass, no second exposure path).
 *
 * Three slots, one draw call each, to the three strongest showers on screen. The quad
 * carries the same NEGATIVE polygonOffset the track's decals use and rides 30 mm proud;
 * `transparent` keeps it out of the G-buffer, so it cannot contaminate AO, DOF or
 * motion-blur depth.
 */
const GLOW_LEN = 4.4 // metres of road behind the diffuser
const GLOW_WIDE = 2.6 // metres across at its widest

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
varying float vZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`

const GLOW_FRAG = /* glsl */ `
uniform vec3  uColour;
uniform float uIntensity;
uniform float uFogDensity;
varying vec2 vUv;
varying float vZ;
void main() {
  // v = 0 at the diffuser, 1 at the far end of the trail. WHERE THE PEAK SITS IS THE
  // WHOLE FIXTURE: the first calibration peaked at v = 0.05 — 0.26 m behind the diffuser
  // — so the bright part lived UNDER the floor, occluded by the car.
  float v = vUv.y;
  float halfW = mix( 0.30, 1.0, pow( v, 0.55 ) );
  float across = clamp( 1.0 - abs( vUv.x * 2.0 - 1.0 ) / halfW, 0.0, 1.0 );
  float along = pow( 1.0 - v, 1.5 ) * smoothstep( 0.0, 0.17, v );
  float a = across * across * along;
  a *= exp( -vZ * vZ * uFogDensity * uFogDensity );
  if ( a < 0.002 ) discard;
  // GAIN. 'uIntensity' is a strike weight running to ~1.05 and the tarmac sits at
  // 0.03-0.06 linear, so 0.42 puts the peak at ~0.21 red over a 0.05 road — a warm pool
  // that stays under the 1.25 bloom threshold.
  gl_FragColor = vec4( uColour * ( a * uIntensity * 0.42 ), 1.0 );
}
`

interface GlowCandidate {
  x: number
  y: number
  z: number
  yaw: number
  w: number
  key: number
}

type GlowSlot = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

class SparkGlow {
  scene: THREE.Scene
  geometry: THREE.PlaneGeometry
  slots: GlowSlot[]
  _cand: GlowCandidate[]
  _n: number

  constructor(scene: THREE.Scene, slots = 3) {
    this.scene = scene
    // Local XZ plane: x across the car, y (uv.y) running BACKWARDS along it.
    const g = new THREE.PlaneGeometry(GLOW_WIDE, GLOW_LEN, 1, 1)
    g.rotateX(-Math.PI / 2)
    // After the rotation the plane's +v edge points at -Z locally, and the car
    // faces -Z, so +v is FORWARD. Flip it so the patch trails the car.
    g.rotateY(Math.PI)
    this.geometry = g

    this.slots = []
    for (let i = 0; i < slots; i++) {
      const m = new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: {
          uColour: { value: new THREE.Color(1.0, 0.4, 0.11) },
          uIntensity: { value: 0 },
          uFogDensity: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        toneMapped: false,
      })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.renderOrder = 19
      mesh.userData.excludeFromGBuffer = true
      mesh.matrixAutoUpdate = false
      scene.add(mesh)
      this.slots.push(mesh)
    }

    // Fixed-size candidate list — emission must never allocate.
    this._cand = []
    for (let i = 0; i < 12; i++)
      this._cand.push({ x: 0, y: 0, z: 0, yaw: 0, w: 0, key: 0 })
    this._n = 0
  }

  request(
    pos: THREE.Vector3,
    yaw: number,
    w: number,
    camera: THREE.PerspectiveCamera | null,
  ): void {
    if (this._n >= this._cand.length) return
    const c = this._cand[this._n++]
    const back = GLOW_LEN * 0.5
    c.x = pos.x + Math.sin(yaw) * back
    c.y = pos.y
    c.z = pos.z + Math.cos(yaw) * back
    c.yaw = yaw
    c.w = w
    // Rank by screen presence, not raw strength; 12 m is the chase camera's standoff.
    let d = 12
    if (camera) d = Math.max(6, camera.position.distanceTo(pos))
    c.key = w * (12 / d)
  }

  /** Assign the queued showers to slots. Call once per frame, after emission. */
  commit(fogDensity: number): void {
    const n = this._n
    const cand = this._cand
    // Partial selection sort — n is at most 12.
    for (let s = 0; s < this.slots.length; s++) {
      const mesh = this.slots[s]
      if (s >= n) {
        mesh.visible = false
        continue
      }
      let best = s
      for (let i = s + 1; i < n; i++) if (cand[i].key > cand[best].key) best = i
      if (best !== s) {
        const t = cand[s]
        cand[s] = cand[best]
        cand[best] = t
      }
      const c = cand[s]
      mesh.position.set(c.x, c.y, c.z)
      mesh.rotation.set(0, c.yaw, 0)
      mesh.updateMatrix()
      mesh.material.uniforms.uIntensity.value = c.w
      mesh.material.uniforms.uFogDensity.value = fogDensity
      mesh.visible = true
    }
    this._n = 0
  }

  hide(): void {
    for (const m of this.slots) m.visible = false
    this._n = 0
  }

  dispose(): void {
    for (const m of this.slots) {
      m.parent?.remove(m)
      m.material.dispose()
    }
    this.geometry.dispose()
    this.slots.length = 0
  }
}

// -- Particles --

const _p = new THREE.Vector3()
const _v = new THREE.Vector3()
const _q = new THREE.Vector3()
// ALIASING. Callers pass `_p` / `_v` straight into an emitter (module-level scratch
// — no per-frame allocation), so an emitter must never write its per-particle jitter
// into the vector it is still reading its ORIGIN from. y — which has no zero-mean term
// — climbed by up to 0.03 m per particle, lifting the burst.
const _sp = new THREE.Vector3()
const _sv = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _rgt = new THREE.Vector3()
const _cam = new THREE.Vector3()
const _sun = new THREE.Vector3()
const _tmp = new THREE.Vector3()
const _res = new THREE.Vector2()
const _amb = new THREE.Color()

/** Dust/dirt albedo per surface, multiplied by scene lighting in the shader. */
const SURFACE_DUST: Record<ParticleSurface, readonly number[]> = {
  track: [0.3, 0.295, 0.285],
  kerb: [0.36, 0.34, 0.33],
  runoff: [0.44, 0.42, 0.39],
  gravel: [0.62, 0.48, 0.32],
  grass: [0.33, 0.36, 0.19],
}
/**
 * SKID-BLOCK STATIONS — where an F1 car actually throws sparks. The titanium skids
 * are two strips inset into the 1.0 m wide plank, ~0.30 m either side of the floor
 * centreline, one pair at the front end of the plank and one pair at the rear:
 * FOUR contact points, not one.
 *
 * `wr` / `tr` are the bilinear weights that read a skid's own suspension travel out
 * of the four corner travels (`[FL,FR,RL,RR]`, compression positive) — longitudinally
 * from the axle lines at z -1.62 / +1.98, laterally from the contact patches at
 * x -0.80 / +0.80. Going through the plane instead of a front/rear average is what
 * makes ROLL dig the outside skid into the road and lift the inside one. `bite` is
 * the travel at which that skid reaches the tarmac; the car runs rake (28 mm front /
 * 78 mm rear static ride height).
 *
 * CALIBRATED with `tools/_fxlat.mjs` (150 frames per staged shot, per-skid bilinear
 * travel in mm), valid only against the suspension rates and aero map:
 *
 *   shot    speed        front skid p10/p50/p90/max   rear skid p10/p50/p90/max
 *   hud     93-106 m/s   17.1 / 18.9 / 21.7 / 26.8    22.3 / 23.1 / 24.8 / 30.4
 *   chase   50-55  m/s    2.8 /  5.4 /  7.8 / 13.5     4.1 /  8.6 / 11.2 / 18.9
 *   tv      48-51  m/s    2.6 /  5.3 /  7.4 / 11.0     4.8 /  9.1 / 11.9 / 18.0
 *
 * The pair below puts the DRS straight 1-4 mm INSIDE both bites while mid-corner at
 * chase/tv stays 3-4 mm CLEAR even at its 99th-percentile compression: peak aero
 * squat happens at peak SPEED, so an F1 car sparks down the straights and over
 * crests, and goes dark through a 190 km/h corner. Margins are a rule: bite must sit
 * 1-2 mm under the straight-line p50 and 3 mm over the mid-corner p99.
 */
interface SkidStation {
  z: number
  x: number
  wr: number
  tr: number
  bite: number
}

const SKID: readonly SkidStation[] = [
  { z: -0.95, x: -0.3, wr: 0.186, tr: 0.3125, bite: 0.0176 },
  { z: -0.95, x: 0.3, wr: 0.186, tr: 0.6875, bite: 0.0176 },
  { z: 1.55, x: -0.3, wr: 0.881, tr: 0.3125, bite: 0.0222 },
  { z: 1.55, x: 0.3, wr: 0.881, tr: 0.6875, bite: 0.0222 },
]
/**
 * ROAD MICRO-PROFILE. The suspension model runs on a perfectly smooth road, so a skid
 * held just inside its bite point would drag at a constant depth and the shower would
 * come out as a steady torch. Two irrational-ratio wavelengths (23.7 m and 8.3 m) on
 * arc length lock the flicker to GROUND POSITION rather than to time. +-0.55 mm.
 */
const BUMP_AMP = 0.00055
function roadBump(s: number): number {
  return (
    (Math.sin(s * 0.2651) * 0.62 + Math.sin(s * 0.757 + 2.1) * 0.38) * BUMP_AMP
  )
}
/** FogExp2 carries a density; plain Fog does not (treated as 0). */
function fogDensityOf(fog: THREE.Fog | THREE.FogExp2 | null): number {
  return fog && 'density' in fog ? fog.density : 0
}
/** Metres of plank intrusion at which a strike is throwing its full shower. */
const SKID_SATURATE = 0.0016
/** How fast a strike dies once the skid lifts again, 1/s. At 20 a strike is a ~120 ms shower. */
const SKID_DECAY = 20
/** Upper bound on one strike, so an impact flash cannot drain the pool. */
const SKID_MAX = 1.6
/**
 * A kerb stands this far proud of the tarmac, so it bites that much earlier.
 *
 * 11 mm was under a quarter of a real sawtooth kerb's 40-50 mm rise: in the `chase`
 * capture the car straddled the inside kerb of a right-hander with 1.8 mm of
 * right-hand suspension travel, giving -4.6 mm of intrusion, so the single most
 * reliable spark source threw nothing at all. 20 mm puts that frame 6.4 mm inside the bite.
 */
const KERB_PROUD = 0.02

const SURFACE_CHIP: Record<ParticleSurface, readonly number[]> = {
  track: [0.1, 0.1, 0.11],
  kerb: [0.24, 0.23, 0.23],
  runoff: [0.34, 0.33, 0.31],
  gravel: [0.5, 0.4, 0.28],
  grass: [0.22, 0.3, 0.12],
}

interface CarState {
  pos: THREE.Vector3
  lockS: number
  lockT: number
  kerb: number
  skid: Float32Array
  strike: Float32Array
  skidReady: boolean
  glow?: number
}

export class Particles {
  scene: THREE.Scene
  rng: Rng
  enabled: boolean
  time: number
  wetness: number
  windX: number
  windZ: number
  playerIndex: number

  tarmacShimmer: number

  speedStreaks: number
  sunScale: number
  ambientScale: number
  smoke: Pool
  dust: Pool
  spray: Pool
  spark: Pool
  debris: Pool
  haze: Pool
  wind: Pool
  pools: Pool[]
  renderer: THREE.WebGLRenderer | null = null
  camera: THREE.PerspectiveCamera | null = null
  postfx: ParticlesPostFX | null = null
  _textures: THREE.DataTexture[]

  _glow: SparkGlow
  _carState: Map<ParticleCar, CarState>
  _teleport: boolean
  _speed01: number
  _playerPos: THREE.Vector3
  _playerVel: THREE.Vector3
  _shimmerAcc: number
  _windAcc: number
  _refractOK: boolean
  _camVel: THREE.Vector3
  _camPrev: THREE.Vector3
  _camPrevValid: boolean
  _sceneCopy: THREE.WebGLRenderTarget | null = null
  _sunLight: THREE.DirectionalLight | null = null
  _hemi: THREE.HemisphereLight | null = null

  constructor(scene: THREE.Scene, o: ParticlesOptions = {}) {
    this.scene = scene
    this.rng = makeRng(hashSeed('particles'))
    this.enabled = true
    this.time = 0
    this.wetness = 0
    this.windX = 0.9
    this.windZ = -0.4
    this.playerIndex = o.playerIndex ?? 0

    this.tarmacShimmer = o.tarmacShimmer ?? 1

    this.speedStreaks = o.speedStreaks ?? 1

    const puff = smokePuffAtlas()
    const chips = debrisAtlas()
    const swirl = swirlNormal()
    this._textures = [puff, chips, swirl]

    const A = THREE.AdditiveBlending
    const N = THREE.NormalBlending

    this.smoke = new Pool(scene, {
      count: o.maxSmoke ?? 2400,
      map: puff,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.07,
      fadeOut: 0.28,
      spin: 1.0,
      soft: 1.2,
      sorted: true,
      turbulence: 1.7,
      turbScale: 0.3,
      wind: 1,
      growDecay: 1.15,
      defines: ['LIT', 'SOFT'],
      renderOrder: 20,
    })

    this.dust = new Pool(scene, {
      count: o.maxDust ?? 1400,
      map: puff,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.06,
      fadeOut: 0.26,
      spin: 0.8,
      soft: 0.9,
      sorted: true,
      maxPx: 240,
      turbulence: 1.1,
      turbScale: 0.5,
      wind: 0.7,
      growDecay: 1.4,
      defines: ['LIT', 'SOFT'],
      renderOrder: 20,
    })

    this.spray = new Pool(scene, {
      count: o.maxSpray ?? 1200,
      map: puff,
      atlas: 2,
      blending: N,
      opacity: 0.0,
      fadeIn: 0.05,
      fadeOut: 0.28,
      spin: 1.2,
      soft: 0.8,
      sorted: true,
      turbulence: 1.8,
      turbScale: 0.6,
      wind: 1,
      growDecay: 1.2,
      defines: ['LIT', 'SOFT'],
      renderOrder: 21,
    })

    this.spark = new Pool(scene, {
      // POOL BUDGET. 20 cars scraping their planks at racing pace asked for
      // ~5500 sparks/second against a 1100-slot ring at ~0.5 s of life: every
      // spark was recycled after ~60 ms, so none ever got to arc, bounce or cool.
      // 12000 slots holds the player's shower (~180/frame x 0.55 s ~= 5900) plus
      // a couple of nearby cars.
      // GRAIN IS THE WHOLE EFFECT: a titanium shower is HUNDREDS of fine chips.
      // At ~18 chips a frame the capture came back as ten isolated smooth
      // lozenges — the defect is sampling density, not colour.
      // THE SPRITE STREAK AND THE POST SMEAR COMPOSE. Measured on 'hud' at
      // 336 km/h: with post's motion blur off the shower resolves into ~100
      // separate filaments; on, the same frame is a dozen fat ribbons. Post
      // smears along the TARMAC's screen velocity and the tarmac runs at 93 m/s
      // while a chip does ~35 m/s relative to the camera, so post alone over-smears
      // by ~2.7x on top of the sprite's share. 0.0035 s / 18 px leaves the composite
      // at the length the chip actually travelled during the shutter.
      count: o.maxSpark ?? 12000,
      map: puff,
      atlas: 2,
      blending: A,
      opacity: 1.0,
      fadeIn: 0.02,
      fadeOut: 0.52,
      soft: 0.06,
      stretch: 0.0035,
      bounce: 0.42,
      camRel: 1,
      maxStreak: 18,
      maxPx: 11,
      defines: ['STRETCH', 'EMBER', 'SOFT', 'ADDITIVE'],
      renderOrder: 22,
    })

    this.debris = new Pool(scene, {
      count: o.maxDebris ?? 500,
      map: chips,
      atlas: 2,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.01,
      fadeOut: 0.8,
      spin: 3.5,
      soft: 0.25,
      bounce: 0.3,
      depthWrite: true,
      defines: ['CHIP', 'LIT', 'SOFT'],
      renderOrder: 19,
    })

    this.haze = new Pool(scene, {
      // maxPx: a refractive sprite is the one family that CANNOT be allowed to fill
      // the frame — it carries a copy of the framebuffer, so a big one is a smear.
      // 150 px fades out from 262 px.
      // SOFT: without a depth fade a 2 m disc pops on and off as its depth crosses.
      count: o.maxHaze ?? 300,
      map: swirl,
      atlas: 1,
      blending: N,
      opacity: 1.0,
      fadeIn: 0.14,
      fadeOut: 0.3,
      spin: 0.4,
      refract: 0.013,
      turbulence: 0.55,
      soft: 1.6,
      maxPx: 150,
      defines: ['REFRACT', 'SOFT'],
      renderOrder: 23,
    })

    this.wind = new Pool(scene, {
      count: o.maxWind ?? 420,
      map: puff,
      atlas: 2,
      blending: A,
      opacity: 0.0,
      fadeIn: 0.14,
      fadeOut: 0.3,
      soft: 0.6,
      stretch: 0.055,
      maxStreak: 70,
      defines: ['STRETCH', 'SOFT', 'ADDITIVE'],
      renderOrder: 22,
    })

    this.pools = [
      this.debris,
      this.smoke,
      this.dust,
      this.spray,
      this.spark,
      this.wind,
      this.haze,
    ]

    this._glow = new SparkGlow(scene, 3)

    this._carState = new Map<ParticleCar, CarState>()
    this._teleport = false
    this._speed01 = 0
    this._playerPos = new THREE.Vector3()
    this._playerVel = new THREE.Vector3()
    this._shimmerAcc = 0
    this._windAcc = 0
    this._refractOK = false
    this._camVel = new THREE.Vector3()
    this._camPrev = new THREE.Vector3()
    this._camPrevValid = false

    this.sunScale = o.sunScale ?? 0.34
    this.ambientScale = o.ambientScale ?? 0.8
  }

  // -- render context ------------------------------------------------------

  /**
   * Wire up the renderer-dependent features. Optional: without it the module still
   * works, it just loses soft-particle depth fade and heat refraction. The depth source
   * is GTAOPass's `depthTexture`: hides `isPoints`, so opaque-only and stale.
   */
  attachRenderer(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    postfx: ParticlesPostFX | null = null,
  ): this {
    this.renderer = renderer
    this.camera = camera
    this.postfx = postfx
    this._initRefraction()
    return this
  }

  _initRefraction(): void {
    if (!this.renderer || this._sceneCopy) return
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    try {
      this._sceneCopy = new THREE.WebGLRenderTarget(
        Math.max(2, s.x),
        Math.max(2, s.y),
        {
          type: THREE.HalfFloatType,
          format: THREE.RGBAFormat,
          colorSpace: THREE.LinearSRGBColorSpace,
          depthBuffer: false,
          stencilBuffer: false,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
        },
      )
      this.renderer.initRenderTarget(this._sceneCopy!)
      this.haze.material.uniforms.uScene.value = this._sceneCopy.texture
      // Grab the framebuffer immediately before the haze sprites draw, so the copy already contains the car and the track.
      this.haze.points.onBeforeRender = (renderer) => {
        if (!this._refractOK || this.haze.live === 0) return
        const rt = renderer.getRenderTarget()
        if (rt && rt.samples > 0) return // cannot blit from an MSAA FBO
        try {
          renderer.copyFramebufferToTexture(this._sceneCopy!.texture)
        } catch {
          this._refractOK = false
        }
      }
      this._refractOK = true
    } catch {
      this._refractOK = false
    }
  }

  _resizeRefraction(w: number, h: number): void {
    if (!this._sceneCopy) return
    if (w === this._sceneCopy.width && h === this._sceneCopy.height) return
    this._sceneCopy.setSize(Math.max(2, w), Math.max(2, h))
    try {
      this.renderer!.initRenderTarget(this._sceneCopy!)
    } catch {
      this._refractOK = false
    }
  }

  // -- emission ------------------------------------------------------------

  _j(v: number, amount: number): number {
    return v + (this.rng() - 0.5) * amount
  }

  /** Tyre smoke. `opts.colour` overrides the tint, `opts.density` (0..1) scales
   * opacity and lifetime, `opts.rise` the buoyancy. */
  emitSmoke(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: SmokeOptions = {},
  ): void {
    const n = this._count(amount)
    const col = o.colour ?? [0.8, 0.805, 0.82]
    const density = o.density ?? 1
    const scale = o.scale ?? 1
    for (let i = 0; i < n; i++) {
      const r = this.rng()
      _sp.set(this._j(pos.x, 0.34), pos.y + r * 0.14, this._j(pos.z, 0.34))
      _sv.set(
        this._j(vel.x, 3.0),
        (o.rise ?? 1.0) * (0.7 + this.rng() * 1.5),
        this._j(vel.z, 3.0),
      )
      this.smoke.spawn(_sp, _sv, {
        size: (0.15 + this.rng() * 0.16) * scale,
        grow: (1.5 + this.rng() * 1.2) * scale,
        lifetime: (1.3 + this.rng() * 1.5) * (0.6 + density * 0.7),
        colour: col,
        // The puff atlas' soft knee tops out at ~0.83 instead of clipping to 1,
        // so every alpha in this file is scaled by ~1.2 to hold the same optical depth.
        alpha: (0.18 + this.rng() * 0.16) * density,
        seed: this.rng(),
        drag: 1.35,
        gravity: 0.3,
      })
    }
  }

  /** The pale-blue cloud that hangs in the air where a car locked up. Anchored in
   * world space, so the car drives out of its own smoke. */
  emitLockupHaze(
    pos: THREE.Vector3,
    amount: number,
    o: LockupHazeOptions = {},
  ): void {
    const n = this._count(amount)
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, 1.0),
        pos.y + 0.12 + this.rng() * 0.5,
        this._j(pos.z, 1.0),
      )
      _sv.set(this._j(0, 1.1), 0.3 + this.rng() * 0.55, this._j(0, 1.1))
      this.smoke.spawn(_sp, _sv, {
        size: 0.45 + this.rng() * 0.55,
        grow: 1.3 + this.rng() * 1.0,
        lifetime: 4.5 + this.rng() * 4.0,
        colour: o.colour ?? [0.66, 0.72, 0.88],
        alpha: 0.066 + this.rng() * 0.06,
        seed: this.rng(),
        drag: 0.55,
        gravity: 0.16,
      })
    }
  }

  /** Dirt lifted off a surface. `opts.surface` picks the colour; `size`, `grow` and
   * `lifetime` scale the plume (a run-off excursion throws a real cloud, the film
   * off a clean lap must not). */
  emitDust(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: DustOptions = {},
  ): void {
    const n = this._count(amount)
    const col = o.colour ?? SURFACE_DUST[o.surface ?? 'runoff']
    const size = o.size ?? 0.14
    const grow = o.grow ?? 1.2
    const life = o.lifetime ?? 1.4
    // BUOYANCY. A gravel or grass excursion throws a cloud upward, but the film a
    // clean lap lifts off dry tarmac does not: a puff climbs 1.3 m and hangs in mid-air.
    const rise = o.rise ?? 1.0
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, 0.42),
        pos.y + this.rng() * 0.12,
        this._j(pos.z, 0.42),
      )
      _sv.set(
        this._j(vel.x, 3.6),
        rise * (1.0 + this.rng() * 2.4),
        this._j(vel.z, 3.6),
      )
      this.dust.spawn(_sp, _sv, {
        size: size + this.rng() * size * 1.55,
        grow: grow * (1 + this.rng() * 0.9),
        lifetime: life * (1 + this.rng() * 1.05),
        colour: col,
        alpha: (0.24 + this.rng() * 0.2) * (o.density ?? 1),
        seed: this.rng(),
        drag: 1.5,
        gravity: -0.9,
      })
    }
  }

  /**
   * Titanium plank / kerb sparks: stretched, black-body cooled, bouncing.
   *
   * `vel` is the WORLD velocity the particles are launched with — for plank sparks a
   * fraction of the car's own velocity, NOT a relative velocity: getting that wrong
   * made the streaks fly backwards through the world. `o.tangent` (unit, direction of
   * travel) biases the launch cone into a flat fan, not a fountain.
   */
  emitSparks(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: SparksOptions = {},
  ): void {
    const n = this._count(amount)
    const floor = o.floor ?? pos.y
    const spread = o.spread ?? 6.0
    const rise = o.rise ?? 3.0
    // Across-track axis: perpendicular to travel, in the ground plane.
    let ax = 1,
      az = 0,
      tx = 0,
      tz = 0
    if (o.tangent) {
      ax = o.tangent.z
      az = -o.tangent.x
      const m = Math.hypot(ax, az) || 1
      ax /= m
      az /= m
      tx = o.tangent.x / m
      tz = o.tangent.z / m
    }
    // SUB-FRAME EMISSION. At 93 m/s the car covers 1.55 m in one 1/60 step, so spawning
    // a frame's batch at one point lays the shower down as clumps 1.55 m apart.
    const stride = o.stride ?? 0
    for (let i = 0; i < n; i++) {
      const across = (this.rng() - 0.5) * (o.jitter ?? 0.3)
      const back = this.rng() * stride
      _sp.set(
        pos.x + ax * across - tx * back,
        pos.y + this.rng() * 0.02,
        pos.z + az * across - tz * back,
      )
      // LATERAL KICK IS BIMODAL: a uniform fan gives every chip the same sideways
      // push and the shower resolves into two parallel ribbons. One chip in seven
      // catches an edge and flies wide.
      const w = this.rng() - 0.5
      const s = (Math.abs(w) < 0.43 ? w * 0.55 : w * 2.0) * spread
      // RISE IS BIMODAL: a uniform 0..rise kick gives every chip the same little hop
      // and the shower reads as a fountain. Most chips skitter flat; the rest take the whole range.
      const hop = this.rng()
      const up = (hop < 0.78 ? hop * 0.26 : 0.2 + (hop - 0.78) * 3.6) * rise
      // LAUNCH SPEED IS NOT UNIFORM: a single fraction of the car's velocity keeps
      // the batch in lockstep, overlapping additively as two solid jets.
      const kv = 0.72 + this.rng() * 0.46
      _sv.set(vel.x * kv + ax * s, up, vel.z * kv + az * s)
      // SIZE AND LIFE ARE HEAVILY SKEWED, NOT UNIFORM: a uniform 0.026..0.060 range is
      // only 2.3:1, so every chip drew at nearly the same width. r^3 over 0.0055..0.0375
      // measured a p10 of 0.17 px and a p90 of 5.2 px of screen RADIUS on 'hud'.
      const rs = this.rng()
      const rl = this.rng()
      this.spark.spawn(_sp, _sv, {
        size: 0.0075 + rs * rs * 0.014,
        grow: -0.0015,
        lifetime: 0.2 + rl * rl * 0.62,
        colour: o.colour ?? [1, 1, 1],
        // 0.40..0.82 is 2:1 and its mean sits high, so every chip drew at nearly the same
        // brightness. A grinding contact tears off chips of different mass and the small
        // ones carry less material: r^1.7 over 0.22..0.98 is 4.5:1.
        alpha: 0.22 + Math.pow(this.rng(), 1.7) * 0.76,
        // Real gravity, and a flatter launch (see `rise` at the call site), keeps the fan
        // in the road plane: a chase camera foreshortens the longitudinal component.
        seed: this.rng(),
        drag: o.drag ?? 0.85,
        gravity: -9.81,
        floor,
      })
    }
  }

  emitSpray(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: SprayOptions = {},
  ): void {
    const n = this._count(amount)
    for (let i = 0; i < n; i++) {
      _sp.set(this._j(pos.x, 0.3), pos.y + 0.08, this._j(pos.z, 0.3))
      _sv.set(this._j(vel.x, 4.5), 1.6 + this.rng() * 3.6, this._j(vel.z, 4.5))
      this.spray.spawn(_sp, _sv, {
        size: 0.16 + this.rng() * 0.26,
        grow: 1.5 + this.rng() * 1.1,
        lifetime: 0.75 + this.rng() * 0.85,
        colour: o.colour ?? [0.78, 0.83, 0.92],
        alpha: 0.26 + this.rng() * 0.21,
        seed: this.rng(),
        drag: 1.7,
        gravity: -2.4,
      })
    }
  }

  emitDebris(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: DebrisOptions = {},
  ): void {
    const n = this._count(amount)
    const floor = o.floor ?? pos.y
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, o.jitter ?? 0.25),
        pos.y + 0.04 + this.rng() * 0.1,
        this._j(pos.z, o.jitter ?? 0.25),
      )
      _sv.set(
        this._j(vel.x, o.spread ?? 5),
        (o.rise ?? 2.5) + this.rng() * 3.5,
        this._j(vel.z, o.spread ?? 5),
      )
      this.debris.spawn(_sp, _sv, {
        size: (o.size ?? 0.03) * (0.6 + this.rng() * 0.9),
        grow: 0,
        lifetime: o.lifetime ?? 1.4 + this.rng() * 1.6,
        colour: o.colour ?? SURFACE_CHIP.gravel,
        alpha: 1,
        seed: this.rng(),
        drag: o.drag ?? 0.3,
        gravity: -16,
        floor,
      })
    }
  }

  emitMarbles(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: MarblesOptions = {},
  ): void {
    this.emitDebris(pos, vel, amount, {
      colour: [0.075, 0.072, 0.07],
      size: 0.024,
      spread: 3.2,
      rise: 1.6,
      lifetime: 2.4 + this.rng() * 1.6,
      floor: o.floor,
      drag: 0.5,
    })
  }

  emitCarbonShards(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: CarbonShardsOptions = {},
  ): void {
    const n = this._count(amount)
    const floor = o.floor ?? pos.y
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, 0.35),
        pos.y + 0.2 + this.rng() * 0.4,
        this._j(pos.z, 0.35),
      )
      _sv.set(this._j(vel.x, 8), 1.5 + this.rng() * 5.5, this._j(vel.z, 8))
      this.debris.spawn(_sp, _sv, {
        size: 0.055 + this.rng() * 0.075,
        grow: 0,
        lifetime: 2.6 + this.rng() * 2.2,
        colour: [0.055, 0.058, 0.065],
        alpha: 1,
        seed: 0.75 + this.rng() * 0.25, // biased into the shard atlas cell
        drag: 1.15,
        gravity: -9.5,
        floor,
      })
    }
  }

  emitContact(pos: THREE.Vector3, vel: THREE.Vector3, severity = 1): void {
    const s = clamp(severity, 0, 1)
    this.emitCarbonShards(pos, vel, 6 + s * 22)
    this.emitSparks(pos, vel, 14 + s * 50, { spread: 9 })
    this.emitDust(pos, vel, 4 + s * 12, { surface: 'track', density: 0.8 })
  }

  emitHeatHaze(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    amount: number,
    o: HeatHazeOptions = {},
  ): void {
    if (!this._refractOK) return
    const n = this._count(amount)
    for (let i = 0; i < n; i++) {
      _sp.set(
        this._j(pos.x, o.jitter ?? 0.18),
        pos.y + this.rng() * 0.12,
        this._j(pos.z, o.jitter ?? 0.18),
      )
      _sv.set(
        this._j(vel.x, 1.6),
        (o.rise ?? 1.2) + this.rng() * 1.0,
        this._j(vel.z, 1.6),
      )
      this.haze.spawn(_sp, _sv, {
        size: o.size ?? 0.16 + this.rng() * 0.2,
        grow: o.grow ?? 0.55,
        lifetime: o.lifetime ?? 0.7 + this.rng() * 0.7,
        colour: o.colour ?? [1, 1, 1],
        alpha: o.alpha ?? 1,
        seed: this.rng(),
        drag: 1.1,
        gravity: 0.5,
      })
    }
  }

  /** Fractional amounts accumulate probabilistically so low rates still emit. */
  _count(amount: number): number {
    if (amount <= 0) return 0
    const n = Math.floor(amount)
    return n + (this.rng() < amount - n ? 1 : 0)
  }

  // -- car-driven emission -------------------------------------------------

  /** Reads a car's physics state and emits everything it should be producing.
   * `wetness` is 0..1 from the weather system. */
  driveFromCar(car: ParticleCar, dt: number, wetness = 0): void {
    if (!this.enabled) return
    const v = car.vehicle
    const speed = v.speed

    // A capture or a reset teleports the whole field; drop the stale trail once.
    let st = this._carState.get(car)
    if (!st) {
      st = {
        pos: new THREE.Vector3().copy(v.position),
        lockS: -1,
        lockT: 0,
        kerb: 0,

        skid: new Float32Array(4),
        strike: new Float32Array(4),
        skidReady: false,
      }
      this._carState.set(car, st)
    }
    const moved = st.pos.distanceToSquared(v.position)
    st.pos.copy(v.position)
    if (moved > 36) {
      // A move of > 6 m in one 1/60 step is a restage: differencing the travel
      // history across it would read as a 100 m/s floor strike.
      st.skidReady = false
      st.strike.fill(0)
      if (!this._teleport) {
        this._teleport = true
        this.reset()
      }
      return
    }

    if (speed < 0.8) return

    // Distance LOD: cars the camera cannot see do not need a full FX budget.
    let lod = 1
    if (this.camera) {
      const d = this.camera.position.distanceTo(v.position)
      if (d > 220) return
      lod = d > 130 ? 0.18 : d > 70 ? 0.5 : 1
    }

    if (car.index === this.playerIndex) {
      this._playerPos.copy(v.position)
      this._speed01 = clamp(speed / 88, 0, 1)
    }

    const yaw = v.yaw
    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
    _rgt.set(Math.cos(yaw), 0, -Math.sin(yaw))

    const circuit = v.circuit
    // THE TRACK EDGE IS LOCAL, NOT GLOBAL. `circuit.halfWidth` is the WIDEST the
    // circuit ever gets (7.6 m here); every corner carries its own `sample.width`
    // (6.2-7.6 m) and circuit.js lays the kerb, the verge and the run-off against
    // that local edge. The global maximum reported the car 1.1 m from the edge.
    let hw = 6.7
    if (circuit) {
      hw = circuit.halfWidth
      const smp = circuit.samples?.[circuit.sampleIndex(v.trackS ?? 0)]
      if (smp && smp.width > 0) hw = smp.width
    }
    const lat = Math.abs(v.trackLateral ?? 0)
    const kerbBand = lat > hw - 0.2 && lat < hw + 1.5
    let surface: ParticleSurface = 'track'
    if (lat > hw + 1.5) {
      const k = circuit ? Math.abs(circuit.curvatureAt(v.trackS)) : 0
      surface = lat < hw + 7 ? 'runoff' : k > 0.0045 ? 'gravel' : 'grass'
    } else if (kerbBand) surface = 'kerb'

    const groundY = v.position.y
    const speedFade = clamp((speed - 8) / 18, 0, 1)
    const backwash = -speed * 0.24

    // --- rear tyres: wheelspin, scrub haze, marbles, surface dirt ------------
    for (let i = 2; i < 4; i++) {
      const side = i === 2 ? -1 : 1
      _p.copy(v.position)
        .addScaledVector(_fwd, -1.98)
        .addScaledVector(_rgt, side * 0.8)
      _p.y += 0.1
      _v.copy(_fwd)
        .multiplyScalar(backwash)
        .addScaledVector(_rgt, side * speed * 0.05)

      const spin = clamp(v.slipRatio[i] - 0.22, 0, 1.4)
      const slide = clamp(Math.abs(v.slipAngle[i]) - 0.14, 0, 0.8)
      const heat = spin * 1.5 + slide * 2.2

      if (surface === 'track' || surface === 'kerb') {
        if (heat > 0.02) {
          const amt = heat * 34 * speedFade * lod * dt * 60
          this.emitSmoke(_p, _v, amt, {
            density: clamp(0.28 + heat * 1.5, 0, 1.35),
            scale: 1 + clamp(heat, 0, 1) * 0.5,
            rise: 0.85,
          })
          if (heat > 0.45)
            this.emitLockupHaze(_p, heat * 1.4 * lod * dt * 60 * 0.1)
          if (heat > 0.25 && this.rng() < heat * 5 * dt) {
            this.emitMarbles(_p, _v, 1 + this.rng() * 2, { floor: groundY })
          }
        }
        // Even a clean fast lap lifts a fine film of dust and rubber dust.
        //
        // BUDGET. This is the only emitter that fires on EVERY car on EVERY frame, so
        // its rate sets the floor of the whole FX budget: at `speed * 0.020` it was 1.7
        // puffs per rear tyre per frame, ~1300/s against a 1400-deep pool — the pool sat
        // permanently full, so nothing could spawn into it and 1400 sprites growing to
        // ~2 m radius covered the corner in pale haze.
        //
        // SIZE, NOT RATE: at grow 0.85 (jittered to 1.6) over a 0.6 s life a single film
        // puff reached ~0.9 m of RADIUS — 340 px across in the `hud` capture.
        //
        // SCRUB SCALES THE FILM, IT DOES NOT SWITCH ON SMOKE: the `heat` gate only opens
        // at 8 degrees of slip angle, past the peak of the tyre curve, so a car balanced
        // ON the limit (measured 5-6 degrees at `chase`/`tv`) produced the same wake.
        if (speed > 30 && lod > 0.4) {
          const scrub =
            clamp((Math.abs(v.slipAngle[i]) - 0.045) * 6.5, 0, 1) +
            clamp(v.slipRatio[i] - 0.1, 0, 0.4)
          // `size`, `grow` and `lifetime` are deliberately NOT on the scrub term:
          // those three set a puff's final radius, and the tuned trio
          // (0.080 / 0.34 / 0.55) tops out at ~1.1 m across. Scrub buys COUNT and OPACITY.
          this.emitDust(
            _p,
            _v,
            speed * (0.0135 + 0.026 * scrub) * lod * dt * 60,
            {
              surface: 'track',
              density: 0.13 + 0.13 * scrub,
              grow: 0.34,
              lifetime: 0.55,
              size: 0.08,
              rise: 0.2 + 0.3 * scrub,
            },
          )
        }
      } else {
        const off = speed * (surface === 'gravel' ? 0.55 : 0.34) * lod * dt * 60
        this.emitDust(_p, _v, off, {
          surface,
          density: surface === 'gravel' ? 1.15 : 0.85,
        })
        if (surface === 'gravel' || surface === 'grass') {
          this.emitDebris(_p, _v, speed * 0.1 * lod * dt * 60, {
            colour: SURFACE_CHIP[surface],
            floor: groundY,
            size: surface === 'gravel' ? 0.032 : 0.026,
            spread: 6,
            rise: 2.5,
          })
        }
      }

      if (wetness > 0.12 && speed > 10) {
        this.emitSpray(_p, _v, wetness * speed * 0.3 * lod * dt * 60)
      }

      if (v.brakeTemp[i] > 620 && v.controls.brake > 0.4 && lod > 0.4) {
        _q.copy(v.position)
          .addScaledVector(_fwd, -1.98)
          .addScaledVector(_rgt, side * 0.55)
        _q.y += 0.3
        // Explicit small parcels: the emitter's defaults are sized for a gravel
        // excursion, and brake dust put 1.5 m grey domes on the rear wheels.
        this.emitDust(_q, _v, 4.5 * lod * dt * 60, {
          colour: [0.2, 0.17, 0.16],
          density: 0.34,
          size: 0.065,
          grow: 0.45,
          lifetime: 0.7,
          rise: 0.55,
        })
      }
    }

    // --- front tyres: lockups (the money shot) -------------------------------
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1
      const lock = v.lockup[i]
      _p.copy(v.position)
        .addScaledVector(_fwd, 1.62)
        .addScaledVector(_rgt, side * 0.83)
      _p.y += 0.09
      _v.copy(_fwd).multiplyScalar(-speed * 0.16)

      if (
        lock > 0.06 &&
        speed > 10 &&
        (surface === 'track' || surface === 'kerb')
      ) {
        const amt = lock * 60 * speedFade * lod * dt * 60
        this.emitSmoke(_p, _v, amt, {
          colour: [0.84, 0.855, 0.9],
          density: clamp(0.35 + lock * 1.6, 0, 1.5),
          scale: 1.15,
          rise: 0.7,
        })

        this.emitLockupHaze(_p, lock * 5.0 * lod * dt * 60 * 0.12)
        if (this.rng() < lock * 3 * dt)
          this.emitMarbles(_p, _v, 1 + this.rng() * 2, { floor: groundY })
      }
      if (v.brakeTemp[i] > 700 && v.controls.brake > 0.45 && lod > 0.4) {
        _q.copy(v.position)
          .addScaledVector(_fwd, 1.62)
          .addScaledVector(_rgt, side * 0.6)
        _q.y += 0.28
        this.emitDust(_q, _v, 5 * lod * dt * 60, {
          colour: [0.22, 0.185, 0.17],
          density: 0.38,
          size: 0.06,
          grow: 0.42,
          lifetime: 0.65,
          rise: 0.6,
        })
        this.emitHeatHaze(_q, _v, 1.2 * lod * dt * 60, {
          size: 0.1,
          alpha: 0.55,
          rise: 0.9,
          lifetime: 0.4,
        })
      }
      if (wetness > 0.12 && speed > 10)
        this.emitSpray(_p, _v, wetness * speed * 0.16 * lod * dt * 60)
    }

    // --- titanium skid-block sparks -----------------------------------------
    // SPARKS ARE AN EVENT, NOT A FUNCTION OF SPEED: what makes a car spark is the
    // PLANK REACHING THE ROAD. Each skid has its own travel (see SKID) and bite point,
    // and a strike that persists for the 60-150 ms the titanium drags.
    //
    // KERB PROUD IS A PLANK TEST, NOT A CAR TEST: a skid sits 0.30 m off the centreline
    // while the wheel that puts the car on the kerb is at 0.80 m. circuit.js laps the
    // kerb's inner edge 0.10 m over the road ribbon, so the kerb top starts at
    // `width - 0.10` and a skid is fully proud 0.30 m past it.
    //
    // `st.kerb` is the CAR-level smoothed gate for kerb dust and the launch fan, with a
    // rise/decay that keeps a brushed kerb from strobing.
    const kerbRamp =
      clamp((lat + 0.8 - (hw - 0.1)) / 0.7, 0, 1) * (lat < hw + 1.6 ? 1 : 0)
    if (kerbRamp > st.kerb) st.kerb = Math.min(kerbRamp, st.kerb + dt * 7)
    else st.kerb = Math.max(kerbRamp, st.kerb - dt * 9)
    // Signed lateral of a skid: +ve lateral is the driver's right and car-local +X is the car's right, so the skid's offset is `trackLateral + S.x`.
    const carLat = v.trackLateral ?? 0
    const skidOverKerb = (sx: number): number =>
      clamp((Math.abs(carLat + sx) - (hw - 0.1)) / 0.3, 0, 1)
    const skidSpeed = clamp((speed - 14) / 26, 0, 1)
    // The road the plank is actually riding, sampled where the plank is. One
    // evaluation per car per frame — the skid rows are 2.5 m apart, so same bump.
    const bump = roadBump(v.trackS ?? 0)

    let glowStrike = 0,
      glowX = 0

    for (let k = 0; k < 4; k++) {
      const S = SKID[k]
      const colL = v.suspension[0] * (1 - S.wr) + v.suspension[2] * S.wr
      const colR = v.suspension[1] * (1 - S.wr) + v.suspension[3] * S.wr
      const travel = colL * (1 - S.tr) + colR * S.tr
      const prev = st.skid[k]
      st.skid[k] = travel
      // Collapse rate, m/s. First frame after a (re)stage has no history.
      const closing = st.skidReady ? (travel - prev) / Math.max(dt, 1e-4) : 0

      const onKerb = skidOverKerb(S.x)
      const intrusion = travel - S.bite + onKerb * KERB_PROUD + bump
      // Depth sets how wide the shower is; the closing SPEED sets the flash at
      // the instant of impact — a strike reads as a burst, a drag as a trickle.
      let strike = st.strike[k] * Math.exp(-dt * SKID_DECAY)
      if (intrusion > 0) {
        const depth = clamp(intrusion / SKID_SATURATE, 0, 1)
        strike = Math.min(
          SKID_MAX,
          Math.max(strike, depth * (0.4 + 1.6 * clamp(closing / 0.18, 0, 1))),
        )
      }
      st.strike[k] = strike
      if (strike < 0.08 || skidSpeed <= 0) continue

      // ATTACHMENT: on the road surface under the skid itself, not the body origin.
      _p.copy(v.position).addScaledVector(_fwd, -S.z).addScaledVector(_rgt, S.x)
      _p.y = groundY + 0.01
      // VELOCITY BASIS. A chip scraped off the plank leaves it moving with the car and
      // then air-brakes, so its WORLD velocity is a forward-decaying fraction of it.
      _v.copy(_fwd)
        .multiplyScalar(v.u * 0.62)
        .addScaledVector(_rgt, v.v * 0.62)
      // RATE. `strike` runs 0.4 for a drag and up to SKID_MAX for an impact. A shower is
      // a DENSITY: at 9.5 the DRS straight came back as about ten fat lozenges. 170 puts
      // ~190 chips a frame (~6300 alive) and the shower reads as a continuous spray.
      this.emitSparks(_p, _v, strike * 170 * skidSpeed * lod * dt * 60, {
        floor: groundY + 0.01,
        tangent: _fwd,
        // A plank scrape throws chips ALONG the floor, not out to the side: a 5.5 m/s
        // lateral fan over a 0.5 s life read as pyrotechnics. A kerb sprays wider.
        spread: 2.4 + onKerb * 2.6,
        rise: 0.85 + onKerb * 1.4,
        // The plank is 300 mm wide and the skid it wears is not a point: 0.16 m launched
        // the shower from two pencil-thin jets. 0.34 m is the real footprint.
        jitter: 0.34,
        stride: speed * dt,
      })
      glowStrike += strike * skidSpeed
      glowX += S.x * strike * skidSpeed
      if (onKerb > 0.35 && this.rng() < 8 * dt) {
        this.emitDust(_p, _v, 2, { surface: 'kerb', density: 0.5 })
      }
    }
    st.skidReady = true

    // --- bounce light under the shower --------------------------------------
    // Hundreds of incandescent chips skittering down a metre of road ARE a light source,
    // but additive billboards add radiance to the frame, never to the surface they bounce
    // off. One flat additive patch, keyed to the same `strike`. It is SMOOTHED because a
    // strike is a 120 ms burst and an unfiltered patch would strobe.
    st.glow = st.glow ?? 0
    const glowTarget = clamp(glowStrike * 0.62, 0, 1.25)
    st.glow +=
      (glowTarget - st.glow) * Math.min(1, dt * (glowTarget > st.glow ? 26 : 9))
    if (st.glow > 0.012 && lod > 0.45) {
      // Behind the rear skids, offset toward whichever pair is digging in.
      const off = glowStrike > 1e-4 ? clamp(glowX / glowStrike, -0.3, 0.3) : 0
      _q.copy(v.position)
        .addScaledVector(_fwd, -2.05)
        .addScaledVector(_rgt, off)
      // RIDE HEIGHT. `groundY` is the road under the car's CG; the patch is a FLAT quad
      // and the road it lies on is crowned, cambered and cresting, so 14 mm was measured
      // (green-tinted debug capture, 'hud') to be entirely buried. 55 mm clears it.
      _q.y = groundY + 0.055
      this._glow.request(_q, yaw, st.glow * lod, this.camera)
    }

    // --- exhaust heat haze ---------------------------------------------------
    if (lod > 0.9 && this._refractOK) {
      const throttle = v.controls.throttle ?? 0
      const plume = 0.35 + throttle * 0.9
      _p.copy(v.position).addScaledVector(_fwd, -2.52)
      _p.y += 0.47
      _v.copy(_fwd).multiplyScalar(-2.5 - speed * 0.1)
      this.emitHeatHaze(_p, _v, plume * 16 * dt, {
        size: 0.13 + throttle * 0.1,
        jitter: 0.1,
        rise: 1.6,
        grow: 0.75,
        lifetime: 0.55 + throttle * 0.35,
        alpha: 0.55 + throttle * 0.45,
      })

      if (speed < 30) {
        _p.copy(v.position).addScaledVector(_fwd, 0.2)
        _p.y += 0.62
        this.emitHeatHaze(_p, _v, 5 * dt, {
          size: 0.22,
          jitter: 0.55,
          rise: 1.1,
          alpha: 0.35,
        })
      }
    }
  }

  // -- ambient effects -----------------------------------------------------

  _ambient(dt: number): void {
    if (!this.camera) return
    const cam = this.camera
    cam.getWorldDirection(_tmp)

    if (this.tarmacShimmer > 0 && this._refractOK) {
      this._shimmerAcc += dt * 11 * this.tarmacShimmer
      const n = Math.floor(this._shimmerAcc)
      this._shimmerAcc -= n
      // SHIMMER IS A FAR-FIELD PHENOMENON: you see the road boil at 100 m, never on your
      // own bonnet — the effect is an integral along a long grazing path through hot air.
      const closing = Math.min(60, this._camVel.length() * 1.35)
      for (let i = 0; i < n; i++) {
        const dist = 58 + closing + this.rng() * 95
        _p.copy(cam.position).addScaledVector(_tmp, dist)
        _p.x += (this.rng() - 0.5) * dist * 0.24
        _p.z += (this.rng() - 0.5) * dist * 0.24
        _p.y = this._playerPos.y + 0.15 + this.rng() * 0.85
        _v.set(0, 0.35 + this.rng() * 0.35, 0)
        this.haze.spawn(_p, _v, {
          size: 0.7 + this.rng() * 1.3,
          grow: 0.45,
          lifetime: 1.1 + this.rng() * 0.9,
          colour: [1, 1, 1],
          alpha: 0.1,
          seed: this.rng(),
          drag: 0.6,
          gravity: 0.2,
        })
      }
    }

    if (this.speedStreaks > 0 && this._speed01 > 0.45) {
      const k = (this._speed01 - 0.45) / 0.55
      this._windAcc += dt * 190 * k * k * this.speedStreaks
      const n = Math.floor(this._windAcc)
      this._windAcc -= n
      const vmag = 30 + this._speed01 * 70
      for (let i = 0; i < n; i++) {
        const a = this.rng() * Math.PI * 2
        const rad = 5.0 + this.rng() * 9.0 // out at the frame edges, clear of the car
        _p.copy(cam.position).addScaledVector(_tmp, 8 + this.rng() * 18)
        _p.x += Math.cos(a) * rad
        _p.y += Math.sin(a) * rad * 0.62
        _p.z += Math.sin(a) * rad * 0.5
        _v.copy(_tmp).multiplyScalar(-vmag)
        this.wind.spawn(_p, _v, {
          size: 0.01 + this.rng() * 0.014,
          grow: 0,
          lifetime: 0.28 + this.rng() * 0.22,
          colour: [0.72, 0.8, 0.95],
          alpha: 0.35 + this.rng() * 0.4,
          seed: this.rng(),
          drag: 0.05,
          gravity: 0,
        })
      }
      this.wind.material.uniforms.uOpacity.value = 0.16 * k
    } else {
      this.wind.material.uniforms.uOpacity.value = 0
    }
  }

  // -- frame update --------------------------------------------------------

  setViewport(heightPx: number, fovDeg: number): this {
    // gl_PointSize is in DRAWING-BUFFER pixels, so fold the pixel ratio in.
    const dpr = this.renderer ? this.renderer.getPixelRatio() : 1
    const scale =
      (heightPx * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5))
    for (const p of this.pools) p.material.uniforms.uPixelScale.value = scale
    return this
  }

  setWetness(w: number): this {
    this.wetness = clamp(w, 0, 1)
    this.spray.material.uniforms.uOpacity.value = clamp(
      this.wetness * 1.6,
      0,
      1,
    )
    // Wet tarmac cannot smoke and does not shed dust.
    this.smoke.material.uniforms.uOpacity.value = 1 - this.wetness * 0.85
    this.dust.material.uniforms.uOpacity.value = 1 - this.wetness * 0.9
    return this
  }

  reset(): this {
    for (const p of this.pools) p.clear()
    this._glow.hide()
    this._shimmerAcc = this._windAcc = 0
    // Per-car trail state is stale after a restage too — the skid travel history is differenced.
    for (const st of this._carState.values()) {
      st.skidReady = false
      st.strike.fill(0)
      st.kerb = 0
      st.glow = 0
    }
    return this
  }

  /** Finite-difference the camera's own world velocity, which the streak-rendered
   * families need to smear along apparent rather than world motion. A cut or a
   * restage teleports the rig, so superluminal goes. */
  _trackCamera(dt: number): void {
    if (!this.camera || dt <= 1e-5) return
    this.camera.getWorldPosition(_cam)
    if (this._camPrevValid) {
      _q.subVectors(_cam, this._camPrev).divideScalar(dt)
      if (_q.lengthSq() > 4e4) _q.set(0, 0, 0) // > 200 m/s: a teleport
      this._camVel.lerp(_q, 0.5) // one-pole smoothing
    }
    this._camPrev.copy(_cam)
    this._camPrevValid = true
  }

  update(dt: number): void {
    this._teleport = false
    this.time += dt
    this._trackCamera(dt)
    this._ambient(dt)
    this._syncLighting()
    this._glow.commit(fogDensityOf(this.scene.fog))

    const cam = this.camera ? this.camera.position : _cam.set(0, 0, 0)
    for (const p of this.pools) {
      p.step(dt, this.time, this.windX, this.windZ)
      p.reindex(cam)
    }
  }

  /** Pull the sun, ambient, fog and depth buffer out of the live scene. */
  _syncLighting(): void {
    const scene = this.scene
    if (!this._sunLight || !this._sunLight.parent) {
      const sunLight = scene.getObjectByProperty('isDirectionalLight', true)
      this._sunLight = (sunLight as THREE.DirectionalLight | undefined) ?? null
      const hemiLight = scene.getObjectByProperty('isHemisphereLight', true)
      this._hemi = (hemiLight as THREE.HemisphereLight | undefined) ?? null
    }

    let sunI = 3.0
    if (this._sunLight) {
      _sun.copy(this._sunLight.position)
      if (this._sunLight.target) _sun.sub(this._sunLight.target.position)
      _sun.normalize()
      sunI = this._sunLight.intensity
    } else {
      _sun.set(0.4, 0.85, 0.3).normalize()
    }
    if (this.camera) _sun.transformDirection(this.camera.matrixWorldInverse)

    const fog = scene.fog
    let depth: THREE.Texture | null = null
    if (this.postfx?.aoPass?.enabled)
      depth = this.postfx.aoPass.depthTexture ?? null

    let res: THREE.Vector2 | null = null
    if (this.renderer) {
      res = this.renderer.getDrawingBufferSize(_res)
      this._resizeRefraction(res.x, res.y)
    }

    // `scene.fog.color` is locked to the sky radiance, the cheapest honest proxy for the ambient a smoke puff sees — the real ambient is the PMREM sky.
    if (fog) _amb.copy(fog.color).multiplyScalar(this.ambientScale)
    else if (this._hemi)
      _amb.copy(this._hemi.color).multiplyScalar(this._hemi.intensity)
    else _amb.setRGB(0.45, 0.52, 0.68)

    for (const p of this.pools) {
      const u = p.material.uniforms
      u.uSunDir.value.copy(_sun)
      if (this._sunLight) {
        // Smoke is optically thin: the direct term is a fraction of what a surface receives, or the puffs blow out white.
        u.uSunColour.value
          .copy(this._sunLight.color)
          .multiplyScalar(sunI * this.sunScale)
      }
      u.uAmbColour.value.copy(_amb)
      if (this._hemi)
        u.uGroundColour.value.copy(this._hemi.groundColor).multiplyScalar(0.8)
      if (fog) {
        u.uFogColour.value.copy(fog.color)
        u.uFogDensity.value = fogDensityOf(fog)
      } else {
        u.uFogDensity.value = 0
      }
      u.uTime.value = this.time
      u.uCamVel.value.copy(this._camVel)
      u.uDepth.value = depth
      u.uSoftOn.value = depth ? 1 : 0
      if (res) {
        u.uRes.value.set(res.x, res.y)
        u.uHalfRes.value.set(res.x * 0.5, res.y * 0.5)
      }
      if (this.camera) {
        u.uNear.value = this.camera.near
        u.uFar.value = this.camera.far
      }
    }
  }

  dispose(): void {
    for (const p of this.pools) p.dispose()
    this._glow.dispose()
    for (const t of this._textures) t.dispose()
    this._sceneCopy?.dispose()
    this._carState.clear()
  }
}
