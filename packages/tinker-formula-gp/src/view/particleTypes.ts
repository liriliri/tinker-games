/** Particle contracts: surface kinds, spawn options and the car view they read. */
import * as THREE from 'three'

export type ParticleSurface = 'track' | 'kerb' | 'runoff' | 'gravel' | 'grass'

export interface ParticlesOptions {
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

export interface SmokeOptions {
  colour?: readonly number[]
  density?: number
  scale?: number
  rise?: number
}

export interface LockupHazeOptions {
  colour?: readonly number[]
}

export interface DustOptions {
  surface?: ParticleSurface
  colour?: readonly number[]
  size?: number
  grow?: number
  lifetime?: number
  rise?: number
  density?: number
}

export interface SparksOptions {
  floor?: number
  spread?: number
  rise?: number
  tangent?: { readonly x: number; readonly z: number }
  stride?: number
  jitter?: number
  colour?: readonly number[]
  drag?: number
}

export interface SprayOptions {
  colour?: readonly number[]
}

export interface DebrisOptions {
  floor?: number
  jitter?: number
  spread?: number
  rise?: number
  size?: number
  lifetime?: number
  colour?: readonly number[]
  drag?: number
}

export interface MarblesOptions {
  floor?: number
}

export interface CarbonShardsOptions {
  floor?: number
}

export interface HeatHazeOptions {
  jitter?: number
  rise?: number
  size?: number
  grow?: number
  lifetime?: number
  colour?: readonly number[]
  alpha?: number
}

export interface ParticlesPostFX {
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

export interface PoolOptions {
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

export interface ParticleSpawnOptions {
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

export interface SmokeLobe {
  x: number
  y: number
  r: number
  w: number
}

// -- Local sprite bakes --
