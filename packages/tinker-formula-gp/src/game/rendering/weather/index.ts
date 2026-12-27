import * as THREE from 'three'
import type { Sky } from 'tinker-share/shaders/environment/atmosphericSky'
import type { OpponentCar } from '../../car/opponents'
import type { Circuit } from '../../circuit'
import type { Lighting } from '../lighting'
import { RainEffect } from './rainEffect'

export type WeatherId = 'clear' | 'overcast' | 'rain'

export interface WeatherSkyProfile {
  cloudCoverage: number
  cloudDensity: number
  cloudBase: number
  cloudThickness: number
  cloudScale: number
  cloudAbsorption: number
  cloudGain: number
  cloudAmbient: number
  cloudContrast: number
  cloudErosion: number
  cirrusAmount: number
  cirrusOpacity: number
  cirrusGain: number
  /** Optional override; falls back to the turbidity computed by `setTimeOfDay()`. */
  turbidity?: number
  skyTint?: [number, number, number]
  hazeMulti: number
  sunDiscIntensity: number
  sunIrradiance: number
  windSpeed: number
  intensity: number
}

export interface WeatherLightingProfile {
  sunBoost: number
  environmentIntensity: number
  shadowIntensity: number
  fillBoost: number
  exposureScale: number
  aerialStrength: number
  aerialBrightness: number
  aerialHeightScale: number
  aerialSunGlow: number
  sunGlareScale: number
  /** 0-1: how strongly the floodlight towers are lit and light the track. */
  floodlight?: number
}

export interface WeatherFogProfile {
  densityScale: number
  /** 0 keeps the raw sky hue, 1 turns the distance haze completely neutral. */
  desaturate: number
  brightness: number
}

export interface WeatherDef {
  id: WeatherId
  labelKey: string
  /** Optional clock time override (0..24); uses the engine's default when omitted. */
  timeOfDay?: number
  sky: WeatherSkyProfile
  lighting: WeatherLightingProfile
  fog: WeatherFogProfile
  /** Whether the track surface is wet (suppresses dry tyre smoke and road dust). */
  wetSurface?: boolean
  /** Optional effect plugin IDs activated by `WeatherController` (e.g. future `'rain'`, `'spray'`). */
  effects?: readonly string[]
}

export interface WeatherEffectContext {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  sky: Sky
  lighting: Lighting
  weather: WeatherDef
  getCars?: () => readonly OpponentCar[]
  getCircuit?: () => Circuit | undefined
  reducedRainEffects?: () => boolean
  renderReflection?: (camera: THREE.PerspectiveCamera) => void
}

export interface WeatherEffect {
  update?(dt: number, ctx: WeatherEffectContext): void
  beforeRender?(
    renderer: THREE.WebGLRenderer,
    dt: number,
    ctx: WeatherEffectContext,
  ): void
  dispose?(): void
}

export type WeatherEffectFactory = (ctx: WeatherEffectContext) => WeatherEffect

export const DEFAULT_WEATHER_ID: WeatherId = 'clear'

export const WEATHER_DEFS: Record<WeatherId, WeatherDef> = {
  clear: {
    id: 'clear',
    labelKey: 'weatherClear',
    sky: {
      cloudCoverage: 0.56,
      cloudDensity: 0.88,
      cloudBase: 1750,
      cloudThickness: 2600,
      cloudScale: 0.92,
      cloudAbsorption: 0.0055,
      cloudGain: 0.36,
      cloudAmbient: 1.0,
      cloudContrast: 2.6,
      cloudErosion: 0.88,
      cirrusAmount: 0.24,
      cirrusOpacity: 0.26,
      cirrusGain: 0.2,
      turbidity: 1.35,
      skyTint: [0.71, 0.99, 1.52],
      hazeMulti: 2.1,
      sunDiscIntensity: 220,
      sunIrradiance: 22.0,
      windSpeed: 9.0,
      intensity: 0.33,
    },
    lighting: {
      sunBoost: 4.75,
      environmentIntensity: 1.7,
      shadowIntensity: 0.88,
      fillBoost: 1.3,
      exposureScale: 0.88,
      aerialStrength: 0.9,
      aerialBrightness: 0.72,
      aerialHeightScale: 850,
      aerialSunGlow: 0.045,
      sunGlareScale: 0.72,
    },
    fog: {
      densityScale: 0.27,
      desaturate: 0.0,
      brightness: 1.15,
    },
  },
  overcast: {
    id: 'overcast',
    labelKey: 'weatherOvercast',
    sky: {
      cloudCoverage: 0.91,
      cloudDensity: 0.68,
      cloudBase: 1480,
      cloudThickness: 2450,
      cloudScale: 0.92,
      cloudAbsorption: 0.0046,
      cloudGain: 0.36,
      cloudAmbient: 0.90,
      cloudContrast: 2.1,
      cloudErosion: 0.85,
      cirrusAmount: 0.28,
      cirrusOpacity: 0.3,
      cirrusGain: 0.16,
      turbidity: 3.4,
      hazeMulti: 5.0,
      sunDiscIntensity: 0.7,
      sunIrradiance: 14.5,
      windSpeed: 10.0,
      intensity: 0.49,
    },
    lighting: {
      sunBoost: 2.15,
      environmentIntensity: 1.68,
      shadowIntensity: 0.44,
      fillBoost: 1.4,
      exposureScale: 0.79,
      aerialStrength: 0.86,
      aerialBrightness: 0.36,
      aerialHeightScale: 900,
      aerialSunGlow: 0.04,
      sunGlareScale: 0.08,
    },
    fog: {
      densityScale: 1.18,
      desaturate: 0.38,
      brightness: 0.82,
    },
  },
  rain: {
    id: 'rain',
    labelKey: 'weatherRain',
    sky: {
      cloudCoverage: 0.96,
      cloudDensity: 0.85,
      cloudBase: 1200,
      cloudThickness: 2800,
      cloudScale: 0.82,
      cloudAbsorption: 0.0052,
      cloudGain: 0.34,
      cloudAmbient: 0.79,
      cloudContrast: 2.2,
      cloudErosion: 0.68,
      cirrusAmount: 0.15,
      cirrusOpacity: 0.28,
      cirrusGain: 0.1,
      turbidity: 4.5,
      hazeMulti: 5.5,
      sunDiscIntensity: 0.0,
      sunIrradiance: 10.5,
      windSpeed: 15.0,
      intensity: 0.14,
    },
    lighting: {
      sunBoost: 1.7,
      environmentIntensity: 1.35,
      shadowIntensity: 0.4,
      fillBoost: 1.5,
      exposureScale: 0.78,
      aerialStrength: 1.05,
      aerialBrightness: 0.21,
      aerialHeightScale: 780,
      aerialSunGlow: 0.02,
      sunGlareScale: 0.0,
      floodlight: 1,
    },
    fog: {
      densityScale: 2.0,
      desaturate: 0.35,
      brightness: 0.46,
    },
    wetSurface: true,
    effects: ['rain'],
  },
}

export const WEATHER_LIST: readonly WeatherDef[] = [
  WEATHER_DEFS.clear,
  WEATHER_DEFS.overcast,
  WEATHER_DEFS.rain,
]

export function isWeatherId(value: unknown): value is WeatherId {
  return typeof value === 'string' && Object.hasOwn(WEATHER_DEFS, value)
}

export function getWeatherDef(id?: string): WeatherDef {
  return isWeatherId(id) ? WEATHER_DEFS[id] : WEATHER_DEFS[DEFAULT_WEATHER_ID]
}

const effectFactories = new Map<string, WeatherEffectFactory>()

/** Register a pluggable weather effect (e.g. rain particles, wet surface, spray). */
export function registerWeatherEffect(
  id: string,
  factory: WeatherEffectFactory,
): void {
  effectFactories.set(id, factory)
}

registerWeatherEffect('rain', (ctx) => new RainEffect(ctx))

export interface WeatherControllerHooks {
  getCars?: () => readonly OpponentCar[]
  getCircuit?: () => Circuit | undefined
  reducedRainEffects?: () => boolean
  renderReflection?: (camera: THREE.PerspectiveCamera) => void
}

export class WeatherController {
  current: WeatherDef = WEATHER_DEFS[DEFAULT_WEATHER_ID]
  private activeEffects: WeatherEffect[] = []
  private readonly defaultTimeOfDay: number

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly sky: Sky,
    private readonly lighting: Lighting,
    defaultTimeOfDay: number,
    private readonly hooks: WeatherControllerHooks = {},
  ) {
    this.defaultTimeOfDay = defaultTimeOfDay
  }

  get id(): WeatherId {
    return this.current.id
  }

  get isWet(): boolean {
    return Boolean(this.current.wetSurface)
  }

  get sunGlareScale(): number {
    return this.current.lighting.sunGlareScale
  }

  apply(id: WeatherId, refreshEnv = true): WeatherDef {
    const def = getWeatherDef(id)
    this.current = def

    // Reset solar geometry first so `setTimeOfDay` recomputes the baseline turbidity for the elevation.
    this.sky.setTimeOfDay(def.timeOfDay ?? this.defaultTimeOfDay)

    const s = def.sky
    const u = this.sky.uniforms
    u.uCloudCoverage.value = s.cloudCoverage
    u.uCloudDensity.value = s.cloudDensity
    u.uCloudBase.value = s.cloudBase
    u.uCloudThickness.value = s.cloudThickness
    u.uCloudScale.value = s.cloudScale
    u.uCloudAbsorption.value = s.cloudAbsorption
    u.uCloudGain.value = s.cloudGain
    u.uCloudAmbient.value = s.cloudAmbient
    u.uCloudContrast.value = s.cloudContrast
    u.uCloudErosion.value = s.cloudErosion
    u.uCirrusAmount.value = s.cirrusAmount
    u.uCirrusOpacity.value = s.cirrusOpacity
    u.uCirrusGain.value = s.cirrusGain
    if (s.turbidity !== undefined) u.uTurbidity.value = s.turbidity
    u.uHazeMulti.value = s.hazeMulti
    u.uSkyTint.value.fromArray(s.skyTint ?? [1, 1, 1])
    u.uSunDiscIntensity.value = s.sunDiscIntensity
    u.uSunIrradiance.value = s.sunIrradiance
    u.uIntensity.value = s.intensity
    this.sky.windSpeed = s.windSpeed

    // Re-run probe refresh after overriding atmospheric uniforms.
    this.sky.setSun(this.sky.elevation, this.sky.azimuth)

    const l = def.lighting
    this.lighting.sunBoost = l.sunBoost
    this.lighting.setEnvironmentIntensity(l.environmentIntensity)
    this.lighting.shadowIntensity = l.shadowIntensity
    this.lighting.fillBoost = l.fillBoost
    this.lighting.exposureScale = l.exposureScale
    this.lighting.aerialStrength = l.aerialStrength
    this.lighting.aerialBrightness = l.aerialBrightness
    this.lighting.aerialHeightScale = l.aerialHeightScale
    this.lighting.aerialSunGlow = l.aerialSunGlow
    this.lighting.floodlightLevel = l.floodlight ?? 0
    this.lighting.syncToSky()
    this.lighting.invalidateShadows()
    if (refreshEnv) this.lighting.refreshEnvironment()

    this.mountEffects(def)
    return def
  }

  fogDensity(sunUp: number, fogScale = 1): number {
    return (
      (0.00038 + (1 - sunUp) * 0.00029) *
      this.current.fog.densityScale *
      fogScale
    )
  }

  fogColor(skyColor: THREE.Color, target: THREE.Color): THREE.Color {
    const f = this.current.fog
    target.copy(skyColor)
    if (f.desaturate > 0) {
      const luma = 0.2126 * target.r + 0.7152 * target.g + 0.0722 * target.b
      target.r += (luma - target.r) * f.desaturate
      target.g += (luma - target.g) * f.desaturate
      target.b += (luma - target.b) * f.desaturate
    }
    return target.multiplyScalar(f.brightness)
  }

  update(dt: number): void {
    if (!this.activeEffects.length) return
    const ctx = this.effectContext(this.current)
    for (const effect of this.activeEffects) {
      effect.update?.(dt, ctx)
    }
  }

  beforeRender(renderer: THREE.WebGLRenderer, dt: number): void {
    if (!this.activeEffects.length) return
    const ctx = this.effectContext(this.current)
    for (const effect of this.activeEffects) {
      effect.beforeRender?.(renderer, dt, ctx)
    }
  }

  dispose(): void {
    this.clearEffects()
  }

  private effectContext(weather: WeatherDef): WeatherEffectContext {
    return {
      scene: this.scene,
      camera: this.camera,
      sky: this.sky,
      lighting: this.lighting,
      weather,
      getCars: this.hooks.getCars,
      getCircuit: this.hooks.getCircuit,
      renderReflection: this.hooks.renderReflection,
      reducedRainEffects: this.hooks.reducedRainEffects,
    }
  }

  private mountEffects(def: WeatherDef): void {
    this.clearEffects()
    if (!def.effects?.length) return
    const ctx = this.effectContext(def)
    for (const effectId of def.effects) {
      const factory = effectFactories.get(effectId)
      if (factory) this.activeEffects.push(factory(ctx))
    }
  }

  private clearEffects(): void {
    for (const effect of this.activeEffects) {
      effect.dispose?.()
    }
    this.activeEffects = []
  }
}
