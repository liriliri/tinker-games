import * as THREE from 'three'
import { composeShader } from '../composeShader'
import atmosphereGLSL from './atmosphericSky/atmosphere.glsl?raw'
import noiseGLSL from './atmosphericSky/noise.glsl?raw'
import SKY_VERT from './atmosphericSky/sky.vert?raw'
import skyFragmentTemplate from './atmosphericSky/fragment.frag?raw'
import { cloudFieldGLSL, createCloudField } from './cloudField'

// -- Atmosphere constants (shared by the GLSL and JS implementations) --
const R_GROUND = 6360e3
const R_TOP = 6420e3
const BETA_R = [5.802e-6, 13.558e-6, 33.1e-6] // Rayleigh scattering, per metre
// Mie scattering / extinction — same mild Angstrom slope as the GLSL.
const BETA_M_S = [3.996e-6 * 0.93, 3.996e-6, 3.996e-6 * 1.09]
const BETA_M_E = [4.44e-6 * 0.93, 4.44e-6, 4.44e-6 * 1.09]
const BETA_O = [0.65e-6, 1.881e-6, 0.085e-6]
const H_RAYLEIGH = 8000
const H_MIE = 1200

// -- GLSL --

export const detailedSkyDefines = {
  ATMO_STEPS: 24,
  ATMO_LIGHT_STEPS: 8,
  CLOUD_STEPS: 216,
  CLOUD_FINE_DETAIL: 1,
  CLOUD_LIGHT_STEPS: 12,
  CLOUD_DS_FRAC: '0.016',
  CLOUD_LOD_RATE: '0.000072',
  CLOUD_RANGE: '116000.0',
  CLOUD_SKIP_MAX: '2.2',
} as const

export const atmosphericSkyFragment = composeShader(skyFragmentTemplate, {
  ATMOSPHERE_GLSL: atmosphereGLSL,
  NOISE_GLSL: noiseGLSL,
  CLOUD_FIELD_GLSL: cloudFieldGLSL,
})

// Solar geometry for a mid-latitude summer afternoon: 10.4 -> high morning,
// 15.2 -> 36 degrees, 17.6 -> golden hour, 19.4 -> below the horizon.
const LATITUDE = THREE.MathUtils.degToRad(45)
const DECLINATION = THREE.MathUtils.degToRad(10)

// -- Sky --

const _v3 = new THREE.Vector3()

function luminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}

interface Uniform<T> {
  value: T
}

interface SkyUniforms {
  [key: string]:
    Uniform<number> | Uniform<THREE.Vector3> | Uniform<THREE.Texture>
  uSunDir: Uniform<THREE.Vector3>
  uSunIrradiance: Uniform<number>
  uMultiScatter: Uniform<number>
  uHazeMulti: Uniform<number>
  uSkyTint: Uniform<THREE.Vector3>
  uMieG: Uniform<number>
  uTurbidity: Uniform<number>
  uGroundColour: Uniform<THREE.Vector3>
  uIntensity: Uniform<number>
  uMaxRadiance: Uniform<number>
  uViewAltitude: Uniform<number>
  uSunAngularRadius: Uniform<number>
  uSunDiscIntensity: Uniform<number>
  uCloudWeather: Uniform<THREE.DataTexture>
  uCloudNoise: Uniform<THREE.Data3DTexture>
  uCloudCoverage: Uniform<number>
  uCloudDensity: Uniform<number>
  uCloudBase: Uniform<number>
  uCloudThickness: Uniform<number>
  uCloudScale: Uniform<number>
  uCloudOffset: Uniform<THREE.Vector3>
  uCloudAbsorption: Uniform<number>
  uCloudGain: Uniform<number>
  uCloudAmbient: Uniform<number>
  uCloudContrast: Uniform<number>
  uCloudErosion: Uniform<number>
  uSkyZenith: Uniform<THREE.Vector3>
  uSkyHorizon: Uniform<THREE.Vector3>
  uCirrusHeight: Uniform<number>
  uCirrusAmount: Uniform<number>
  uCirrusOpacity: Uniform<number>
  uCirrusGain: Uniform<number>
  uDitherFrame: Uniform<number>
  uDisableDither: Uniform<number>
  uNight: Uniform<number>
  uMoonDir: Uniform<THREE.Vector3>
  uMoonIntensity: Uniform<number>
}

export interface SkyOptions {
  timeOfDay?: number
  multiScatter?: number
  hazeMulti?: number
  sunIrradiance?: number
  intensity?: number
  maxRadiance?: number
  altitude?: number
  sunDiscIntensity?: number
  cloudSeed?: number
  cloudCoverage?: number
  cloudDensity?: number
  cloudBase?: number
  cloudThickness?: number
  cloudScale?: number
  cloudAbsorption?: number
  cloudGain?: number
  cloudAmbient?: number
  cloudContrast?: number
  cloudErosion?: number
  cirrusHeight?: number
  cirrusAmount?: number
  cirrusOpacity?: number
  cirrusGain?: number
  windSpeed?: number
  northOffset?: number
}

interface SkyRadianceOptions {
  irradiance: number
  multiScatter: number
  mieG: number
  altitude: number
  turbidity: number
  hazeMulti: number
}

export class Sky {
  uniforms: SkyUniforms
  material: THREE.ShaderMaterial
  envMaterial: THREE.ShaderMaterial
  mesh: THREE.Mesh
  envMesh: THREE.Mesh
  /** Unit vector origin -> sun. Read-only for consumers. */
  sunDirection: THREE.Vector3
  windSpeed: number
  time: number
  northOffset: number
  /** Cached radiance probes, refreshed whenever the sky changes. */
  zenithRadiance: THREE.Color
  horizonRadiance: THREE.Color
  sunHazeRadiance: THREE.Color
  sunTransmittance: THREE.Color
  elevation = 0
  azimuth = 0

  constructor(opts: SkyOptions = {}) {
    const cloudField = createCloudField(opts.cloudSeed ?? 8207)
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0.3, 0.55, -0.78).normalize() },
      uSunIrradiance: { value: opts.sunIrradiance ?? 22.0 },
      uMultiScatter: { value: opts.multiScatter ?? 1.35 },
      /** Achromatic aerosol multiple scattering that forms the pale horizon band. */
      uHazeMulti: { value: opts.hazeMulti ?? 6.2 },
      uSkyTint: { value: new THREE.Vector3(1, 1, 1) },
      uMieG: { value: 0.76 },
      /** Aerosol loading; 2.4 is the clean-air reference. */
      uTurbidity: { value: 2.7 },
      uGroundColour: { value: new THREE.Vector3(0.14, 0.13, 0.11) },
      uIntensity: { value: opts.intensity ?? 0.21 },
      uMaxRadiance: { value: opts.maxRadiance ?? 40 },
      uViewAltitude: { value: opts.altitude ?? 220 },

      uSunAngularRadius: { value: 0.0055 },
      // Brightest item in frame; the soft ceiling lands it near 21.
      uSunDiscIntensity: { value: opts.sunDiscIntensity ?? 220 },

      uCloudWeather: { value: cloudField.weather },
      uCloudNoise: { value: cloudField.noise },
      uCloudCoverage: { value: opts.cloudCoverage ?? 0.42 },
      uCloudDensity: { value: opts.cloudDensity ?? 0.95 },
      uCloudBase: { value: opts.cloudBase ?? 1750 },
      uCloudThickness: { value: opts.cloudThickness ?? 1500 },
      uCloudScale: { value: opts.cloudScale ?? 1.0 },
      uCloudOffset: { value: new THREE.Vector3() },
      uCloudAbsorption: { value: opts.cloudAbsorption ?? 0.0055 },
      /** Scattering albedo scale for the direct cloud term. */
      uCloudGain: { value: opts.cloudGain ?? 0.52 },
      /** Fraction of the sky's own radiance a cloud parcel scatters back. <= 1. */
      uCloudAmbient: { value: opts.cloudAmbient ?? 1.0 },
      /** Hard ceiling on cloud radiance as a multiple of the brightest sky probe. */
      uCloudContrast: { value: opts.cloudContrast ?? 3.4 },
      /** How hard the detail octaves carve the silhouette. 0 = smooth blobs. */
      uCloudErosion: { value: opts.cloudErosion ?? 1.0 },
      uSkyZenith: { value: new THREE.Vector3(0.12, 0.2, 0.38) },
      uSkyHorizon: { value: new THREE.Vector3(0.5, 0.6, 0.75) },

      // High cirrus: two analytic ice sheets above the cumulus layer.
      uCirrusHeight: { value: opts.cirrusHeight ?? 8600 },
      // Amount for the lower sheet; the upper sheet adds 0.74x.
      uCirrusAmount: { value: opts.cirrusAmount ?? 0.5 },
      uCirrusOpacity: { value: opts.cirrusOpacity ?? 0.5 },
      // Direct-scattering albedo scale for the ice sheet.
      uCirrusGain: { value: opts.cirrusGain ?? 0.2 },

      uDitherFrame: { value: 0 },
      uDisableDither: { value: 0 },

      uNight: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, 0.7).normalize() },
      uMoonIntensity: { value: 14 },
    }

    const materialOptions = {
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: atmosphericSkyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }
    this.material = new THREE.ShaderMaterial({
      ...materialOptions,
      // CLOUD_DS_FRAC must stay below the vertical noise wavelength to avoid slabs.
      defines: {
        ATMO_STEPS: 16,
        ATMO_LIGHT_STEPS: 5,
        CLOUD_STEPS: 128,
        CLOUD_LIGHT_STEPS: 6,
        // CLOUD_RANGE covers a full grazing chord; CLOUD_SKIP_MAX caps empty-space strides.
        CLOUD_DS_FRAC: '0.045',
        CLOUD_LOD_RATE: '0.000111',
        CLOUD_RANGE: '116000.0',
        CLOUD_SKIP_MAX: '2.6',
      },
      // Vertex depth is 1, so the depth test skips covered pixels before the raymarch.
      depthTest: true,
      toneMapped: true,
    })

    // Low-step PMREM twin sharing the same uniform objects.
    this.envMaterial = new THREE.ShaderMaterial({
      ...materialOptions,
      defines: {
        ATMO_STEPS: 10,
        ATMO_LIGHT_STEPS: 3,
        CLOUD_STEPS: 26,
        CLOUD_LIGHT_STEPS: 2,
        CLOUD_DS_FRAC: '0.34',
        CLOUD_LOD_RATE: '0.000200',
        CLOUD_RANGE: '40000.0',
        CLOUD_SKIP_MAX: '4.0',
      },
      depthTest: false,
      toneMapped: false,
    })

    const geo = new THREE.BoxGeometry(2, 2, 2)
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.frustumCulled = false
    // Draw last in the opaque list.
    this.mesh.renderOrder = 1000
    this.mesh.name = 'Sky'

    this.envMesh = new THREE.Mesh(geo, this.envMaterial)
    this.envMesh.frustumCulled = false
    this.envMesh.name = 'SkyEnv'

    this.sunDirection = this.uniforms.uSunDir.value

    this.windSpeed = opts.windSpeed ?? 9.0 // metres/second of cloud drift
    this.time = 0
    this.northOffset = opts.northOffset ?? 0

    this.zenithRadiance = new THREE.Color()
    this.horizonRadiance = new THREE.Color()
    this.sunHazeRadiance = new THREE.Color()
    this.sunTransmittance = new THREE.Color(1, 1, 1)

    this.setTimeOfDay(opts.timeOfDay ?? 12)
  }

  // -- sun placement --

  /** Position the sun from elevation/azimuth in DEGREES. */
  setSun(elevationDeg: number, azimuthDeg: number): this {
    const phi = THREE.MathUtils.degToRad(90 - elevationDeg)
    const theta = THREE.MathUtils.degToRad(azimuthDeg)
    this.uniforms.uSunDir.value.setFromSphericalCoords(1, phi, theta)
    this.elevation = elevationDeg
    this.azimuth = azimuthDeg
    this._afterSunMove()
    return this
  }

  /** Set clock time (0..24) with real solar geometry for a 45-degree latitude summer day, then retune air clarity for the elevation. */
  setTimeOfDay(hours: number): this {
    const clock = THREE.MathUtils.euclideanModulo(hours, 24)
    const H = THREE.MathUtils.degToRad((clock - 12) * 15)
    const sinEl =
      Math.sin(DECLINATION) * Math.sin(LATITUDE) +
      Math.cos(DECLINATION) * Math.cos(LATITUDE) * Math.cos(H)
    const el = Math.asin(THREE.MathUtils.clamp(sinEl, -1, 1))
    const cosEl = Math.max(1e-4, Math.cos(el))
    let cosA =
      (Math.sin(DECLINATION) - Math.sin(el) * Math.sin(LATITUDE)) /
      (cosEl * Math.cos(LATITUDE))
    cosA = THREE.MathUtils.clamp(cosA, -1, 1)
    // Azimuth from north, mirrored about solar noon.
    let az = THREE.MathUtils.radToDeg(Math.acos(cosA))
    if (H > 0) az = 360 - az
    // Thicker, hazier air near the horizon; ozone does the twilight colour, so
    // turbidity only handles dust/aerosol. Must be set BEFORE setSun(), which
    // refreshes the probes.
    const low = THREE.MathUtils.clamp(
      1 - THREE.MathUtils.radToDeg(el) / 25,
      0,
      1,
    )
    this.uniforms.uTurbidity.value = 2.4 + low * 2.2
    this.uniforms.uMieG.value = 0.74 + low * 0.06

    this.setSun(THREE.MathUtils.radToDeg(el), az + this.northOffset)
    return this
  }

  private _afterSunMove(): void {
    const y = this.sunDirection.y
    // Night ramps in once the sun is a few degrees down (civil twilight).
    this.uniforms.uNight.value = THREE.MathUtils.clamp((-y - 0.02) / 0.16, 0, 1)
    // Keep the moon roughly opposite the sun so night races are cross-lit.
    this.uniforms.uMoonDir.value
      .set(
        -this.sunDirection.x,
        Math.max(0.35, -y * 0.8 + 0.4),
        -this.sunDirection.z,
      )
      .normalize()
    this._refreshProbes()
  }

  private _refreshProbes(): void {
    const sun = this.sunDirection
    const alt = this.uniforms.uViewAltitude.value
    const irr = this.uniforms.uSunIrradiance.value
    const ms = this.uniforms.uMultiScatter.value
    const g = this.uniforms.uMieG.value
    const haze = this.uniforms.uHazeMulti.value
    const opts: SkyRadianceOptions = {
      altitude: alt,
      irradiance: irr,
      multiScatter: ms,
      mieG: g,
      turbidity: this.uniforms.uTurbidity.value,
      hazeMulti: haze,
    }

    sampleSkyRadiance(_v3.set(0, 1, 0), sun, opts, this.zenithRadiance)

    // Horizon average: four cardinal directions relative to the sun azimuth.
    const sx = sun.x
    const sz = sun.z
    const len = Math.hypot(sx, sz) || 1
    const ax = sx / len
    const az = sz / len
    const tmp = new THREE.Color()
    this.horizonRadiance.setRGB(0, 0, 0, THREE.LinearSRGBColorSpace)
    const dirs: ReadonlyArray<readonly [number, number, number]> = [
      [ax, 0.09, az],
      [-ax, 0.09, -az],
      [-az, 0.09, ax],
      [az, 0.09, -ax],
    ]
    for (const d of dirs) {
      sampleSkyRadiance(_v3.set(d[0], d[1], d[2]).normalize(), sun, opts, tmp)
      this.horizonRadiance.add(tmp)
    }
    this.horizonRadiance.multiplyScalar(0.25)

    // The bright lobe just above the sun — the colour aerial perspective picks
    // up when you look into the light.
    sampleSkyRadiance(
      _v3.set(ax, 0.14, az).normalize(),
      sun,
      opts,
      this.sunHazeRadiance,
    )

    atmosphereTransmittance(alt, sun.y, opts.turbidity, this.sunTransmittance)

    const zen = this.zenithRadiance
    const hor = this.horizonRadiance
    this.uniforms.uSkyZenith.value.set(zen.r, zen.g, zen.b)
    this.uniforms.uSkyHorizon.value.set(hor.r, hor.g, hor.b)
  }

  /** Direct sunlight colour (linear, normalised to peak 1) — the real atmospheric transmittance along the sun ray, so sunsets redden correctly. */
  sunColour(target: THREE.Color = new THREE.Color()): THREE.Color {
    const t = this.sunTransmittance
    const m = Math.max(t.r, t.g, t.b, 1e-5)
    return target.setRGB(t.r / m, t.g / m, t.b / m, THREE.LinearSRGBColorSpace)
  }

  /** Relative direct-sun brightness, 0 at/below the horizon and 1 with the sun overhead — luminous transmittance, not a curve fit, so it dims correctly at dusk. */
  sunIntensity(): number {
    if (this.sunDirection.y <= 0.0) return 0
    const t = this.sunTransmittance
    const lum = luminance(t)
    // Cosine falloff of the disc plus extinction, normalised to ~1 at zenith.
    return THREE.MathUtils.clamp(lum * 1.06, 0, 1)
  }

  /** Ambient sky tint for the hemisphere fill and fog: hue-accurate, unit level. */
  skyColour(target: THREE.Color = new THREE.Color()): THREE.Color {
    target.copy(this.zenithRadiance).lerp(this.horizonRadiance, 0.55)
    const m = Math.max(target.r, target.g, target.b, 1e-5)
    return target.multiplyScalar(1 / m)
  }

  /** Average sky radiance in the SAME scene-referred units the sky mesh emits (after `uIntensity`) — the number the renderer actually sees. */
  averageLuminance(): number {
    const z = this.zenithRadiance
    const h = this.horizonRadiance
    return (
      (0.45 * luminance(z) + 0.55 * luminance(h)) *
      this.uniforms.uIntensity.value
    )
  }

  update(dt: number): void {
    this.time += dt
    const d = this.time * this.windSpeed
    this.uniforms.uCloudOffset.value.set(d, 0, d * 0.42)
    // Slide the IGN dither one frame along its own sequence (period 64);
    // postfx's TAA resolve keeps ~10 frames of history, so the residual
    // averages out instead of burning in.
    this.uniforms.uDitherFrame.value =
      (this.uniforms.uDitherFrame.value + 1) % 64
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.envMaterial.dispose()
    this.uniforms.uCloudWeather.value.dispose()
    this.uniforms.uCloudNoise.value.dispose()
  }
}

// -- JS mirror of the GLSL atmosphere --

type Vec3Tuple = [number, number, number]

function densities(h: number, mie: number, out: Vec3Tuple): Vec3Tuple {
  out[0] = Math.exp(-h / H_RAYLEIGH)
  out[1] = Math.exp(-h / H_MIE) * mie
  out[2] = Math.max(0, 1 - Math.abs(h - 25000) / 15000)
  return out
}

function extinctionOf(od: readonly number[], out: Vec3Tuple): Vec3Tuple {
  for (let i = 0; i < 3; i++) {
    out[i] = Math.exp(
      -(BETA_R[i] * od[0] + BETA_M_E[i] * od[1] + BETA_O[i] * od[2]),
    )
  }
  return out
}

function raySphereIntersection(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  r: number,
  side: -1 | 1,
): number {
  const b = ox * dx + oy * dy + oz * dz
  const c = ox * ox + oy * oy + oz * oz - r * r
  const disc = b * b - c
  if (disc < 0) return -1
  return -b + side * Math.sqrt(disc)
}

const _od: Vec3Tuple = [0, 0, 0]
const _ex: Vec3Tuple = [0, 0, 0]
const _ts: Vec3Tuple = [0, 0, 0]
const _lightDensity: Vec3Tuple = [0, 0, 0]
const _viewDensity: Vec3Tuple = [0, 0, 0]

function transmittanceAt(
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  steps: number,
  out: Vec3Tuple,
  mie: number,
): Vec3Tuple {
  if (raySphereIntersection(px, py, pz, dx, dy, dz, R_GROUND, -1) > 0) {
    out[0] = out[1] = out[2] = 0
    return out
  }
  const t = raySphereIntersection(px, py, pz, dx, dy, dz, R_TOP, 1)
  if (t <= 0) {
    out[0] = out[1] = out[2] = 1
    return out
  }
  const ds = t / steps
  _od[0] = _od[1] = _od[2] = 0
  for (let i = 0; i < steps; i++) {
    const s = (i + 0.5) * ds
    const qx = px + dx * s
    const qy = py + dy * s
    const qz = pz + dz * s
    const d = densities(Math.hypot(qx, qy, qz) - R_GROUND, mie, _lightDensity)
    _od[0] += d[0] * ds
    _od[1] += d[1] * ds
    _od[2] += d[2] * ds
  }
  return extinctionOf(_od, out)
}

/** Transmittance of the whole atmosphere along the sun ray from `altitude`. Used for the key-light colour. */
function atmosphereTransmittance(
  altitude: number,
  sunY: number,
  turbidity: number,
  target: THREE.Color,
): THREE.Color {
  const oy = R_GROUND + altitude
  const dy = sunY
  const dh = Math.sqrt(Math.max(0, 1 - dy * dy))
  const out = transmittanceAt(0, oy, 0, dh, dy, 0, 8, _ts, turbidity / 2.4)
  return target.setRGB(out[0], out[1], out[2], THREE.LinearSRGBColorSpace)
}

/** Sky radiance along `dir` — the JS twin of `atmosphereRadiance()` in the shader. */
function sampleSkyRadiance(
  dir: THREE.Vector3,
  sun: THREE.Vector3,
  opts: SkyRadianceOptions,
  target: THREE.Color,
): THREE.Color {
  const steps = 12
  const lightSteps = 4
  const {
    irradiance: irr,
    multiScatter: ms,
    mieG: g,
    altitude: alt,
    hazeMulti: haze,
  } = opts
  const mie = opts.turbidity / 2.4

  const ox = 0
  const oy = R_GROUND + alt
  const oz = 0
  const dx = dir.x
  const dy = dir.y
  const dz = dir.z

  let tMax = raySphereIntersection(ox, oy, oz, dx, dy, dz, R_TOP, 1)
  const tg = raySphereIntersection(ox, oy, oz, dx, dy, dz, R_GROUND, -1)
  if (tg > 0) tMax = Math.min(tMax, tg)

  const mu = dx * sun.x + dy * sun.y + dz * sun.z
  const pr = (3 / (16 * Math.PI)) * (1 + mu * mu)
  const g2 = g * g
  const pm =
    (1 / (4 * Math.PI)) *
    ((1 - g2) / Math.pow(Math.max(1 + g2 - 2 * g * mu, 1e-4), 1.5))

  const sumR: Vec3Tuple = [0, 0, 0]
  const sumM: Vec3Tuple = [0, 0, 0]
  const od: Vec3Tuple = [0, 0, 0]
  let prev = 0
  for (let i = 0; i < steps; i++) {
    const f1 = (i + 1) / steps
    const t1 = tMax * f1 * f1
    const seg = t1 - prev
    const s = prev + seg * 0.5
    prev = t1
    const px = ox + dx * s
    const py = oy + dy * s
    const pz = oz + dz * s
    const d = densities(Math.hypot(px, py, pz) - R_GROUND, mie, _viewDensity)
    od[0] += d[0] * seg
    od[1] += d[1] * seg
    od[2] += d[2] * seg
    extinctionOf(od, _ex)
    transmittanceAt(px, py, pz, sun.x, sun.y, sun.z, lightSteps, _ts, mie)
    for (let c = 0; c < 3; c++) {
      sumR[c] += d[0] * seg * _ex[c] * _ts[c]
      sumM[c] += d[1] * seg * _ex[c] * _ts[c]
    }
  }

  const out: Vec3Tuple = [0, 0, 0]
  // Same spectrally flat aerosol multiple-scattering term as the GLSL — see
  // `multi` in atmosphereRadiance(). Without it the horizon PROBE (and so the
  // fog colour, cloud ambient and exposure meter) would describe a sky the
  // camera is not looking at.
  for (let c = 0; c < 3; c++) {
    const single = sumR[c] * BETA_R[c] * pr + sumM[c] * BETA_M_S[c] * pm
    const multi =
      (sumR[c] * BETA_R[c] + sumM[c] * BETA_M_S[c] * 0.5) *
        (ms / (4 * Math.PI)) +
      sumM[c] * ((BETA_M_S[1] * haze) / (4 * Math.PI))
    out[c] = (single + multi) * irr
  }
  return target.setRGB(out[0], out[1], out[2], THREE.LinearSRGBColorSpace)
}
