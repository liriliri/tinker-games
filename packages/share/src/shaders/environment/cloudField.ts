import * as THREE from 'three'
import { clamp, lerp, smoothstep } from '../../lib/math'
import {
  hashSeed,
  makeRng,
  seamlessFbm,
  type Rng,
} from '../../lib/textures/noise'

function lattice(size: number, rng: Rng, gradients: boolean) {
  const values = new Float32Array(size ** 3 * 3)
  for (let i = 0; i < values.length; i += 3) {
    if (gradients) {
      const z = rng.range(-1, 1)
      const angle = rng() * Math.PI * 2
      const radius = Math.sqrt(1 - z * z)
      values[i] = radius * Math.cos(angle)
      values[i + 1] = radius * Math.sin(angle)
      values[i + 2] = z
    } else {
      values[i] = rng()
      values[i + 1] = rng()
      values[i + 2] = rng()
    }
  }
  const mask = size - 1
  return {
    values,
    index: (x: number, y: number, z: number) =>
      (((z & mask) * size + (y & mask)) * size + (x & mask)) * 3,
  }
}

const fade = (t: number) => t ** 3 * (t * (t * 6 - 15) + 10)

function perlin(size: number, rng: Rng) {
  const { values, index } = lattice(size, rng, true)
  return (u: number, v: number, w: number) => {
    const x = u * size
    const y = v * size
    const z = w * size
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    const fx = x - ix
    const fy = y - iy
    const fz = z - iz
    const sx = fade(fx)
    const sy = fade(fy)
    const sz = fade(fz)
    let result = 0
    for (let dz = 0; dz < 2; dz++) {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = index(ix + dx, iy + dy, iz + dz)
          const dot =
            values[i] * (fx - dx) +
            values[i + 1] * (fy - dy) +
            values[i + 2] * (fz - dz)
          result +=
            dot * (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz)
        }
      }
    }
    return result
  }
}

function worley(size: number, rng: Rng) {
  const { values, index } = lattice(size, rng, false)
  return (u: number, v: number, w: number) => {
    const x = u * size
    const y = v * size
    const z = w * size
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    let closest = 1
    for (let cz = iz - 1; cz <= iz + 1; cz++) {
      for (let cy = iy - 1; cy <= iy + 1; cy++) {
        for (let cx = ix - 1; cx <= ix + 1; cx++) {
          const i = index(cx, cy, cz)
          const dx = cx + values[i] - x
          const dy = cy + values[i + 1] - y
          const dz = cz + values[i + 2] - z
          closest = Math.min(closest, dx * dx + dy * dy + dz * dz)
        }
      }
    }
    return 1 - Math.sqrt(closest)
  }
}

function cloudNoise(seed: number): THREE.Data3DTexture {
  const size = 48
  const data = new Uint8Array(size ** 3 * 2)
  const rng = makeRng(seed)
  const base = perlin(4, rng)
  const breakup = perlin(8, rng)
  const cells = worley(4, rng)
  const detail = worley(16, rng)
  let i = 0
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + 0.5) / size
        const v = (y + 0.5) / size
        const w = (z + 0.5) / size
        const gradient = 0.55 + 0.6 * base(u, v, w) + 0.32 * breakup(u, v, w)
        const threshold = 0.32 - 0.42 * cells(u, v, w)
        data[i++] = Math.round(
          clamp((gradient - threshold) / (1 - threshold), 0, 1) * 255,
        )
        data[i++] = Math.round(detail(u, v, w) * 255)
      }
    }
  }
  const texture = new THREE.Data3DTexture(data, size, size, size)
  texture.format = THREE.RGFormat
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function weatherMap(seed: number): THREE.DataTexture {
  const size = 128
  const data = new Uint8Array(size ** 2 * 4)
  const rng = makeRng(seed)
  const systems = Array.from({ length: 19 }, (_, i) => {
    const angle = rng() * Math.PI
    const tall = i % 3 !== 0
    return {
      x: rng(),
      z: rng(),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      width: tall ? rng.range(0.048, 0.114) : rng.range(0.11, 0.24),
      depth: rng.range(0.035, 0.095),
      intensity: rng.range(0.76, 1),
      type: tall ? rng.range(0.56, 1) : rng.range(0.08, 0.34),
      lift: rng.range(0.12, 0.88),
    }
  })
  let i = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size
      const v = (y + 0.5) / size
      const variation = seamlessFbm(u, v, { freq: 12, octaves: 2, seed }) - 0.5
      let coverage = 0
      let type = 0.5
      let lift = 0.5
      for (const s of systems) {
        const dx = u - s.x - Math.round(u - s.x)
        const dz = v - s.z - Math.round(v - s.z)
        const a = (dx * s.cos + dz * s.sin) / s.width
        const b = (dz * s.cos - dx * s.sin) / s.depth
        const strength =
          (1 - smoothstep(0.1, 1.3, a * a + b * b + variation)) * s.intensity
        if (strength <= coverage) continue
        coverage = strength
        type = s.type
        lift = s.lift
      }
      data[i++] = Math.round(coverage * 255)
      data[i++] = Math.round(lerp(0.5, type, coverage) * 255)
      data[i++] = Math.round(lerp(0.5, lift, coverage) * 255)
      data[i++] = 255
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Periodic coverage/type/base-height map and RG Perlin–Worley/erosion volume. */
export function createCloudField(seed: number) {
  return {
    weather: weatherMap(hashSeed('cloud-weather', seed)),
    noise: cloudNoise(hashSeed('cloud-noise', seed)),
  }
}

/** Shape sampling for a cloud layer; the caller supplies world/height scales. */
export const cloudFieldGLSL = /* glsl */ `
uniform sampler2D uCloudWeather;
uniform highp sampler3D uCloudNoise;

vec3 sampleCloudWeather( vec2 uv ) {
  return textureLod( uCloudWeather, uv, 0.0 ).rgb;
}

float sampleCloudBody( vec3 uvw, float coverage, out float localHeight ) {
  vec2 noise = textureLod( uCloudNoise, uvw, 0.0 ).rg;
  float detail = textureLod( uCloudNoise, uvw * 2.0 + vec3( 0.31, 0.17, 0.51 ), 0.0 ).r;
  localHeight = mix( noise.r, detail, 0.23 );
  float shape = localHeight + ( noise.g - 0.40 ) * 0.14;
  float edge = 0.83 - coverage * 0.39;
  return smoothstep( edge, edge + 0.27, shape );
}

float erodeCloudBody( vec3 uvw, float density, float strength ) {
  float erosion = textureLod( uCloudNoise, uvw, 0.0 ).g * strength;
  return clamp( ( density - erosion ) / max( 1.0 - erosion, 0.001 ), 0.0, 1.0 );
}

float cloudLayerBody( vec3 q, float h, float coverageScale ) {
  if ( h <= 0.0 || h >= 1.0 ) return 0.0;
  vec3 weather = sampleCloudWeather( q.xz / 96000.0 + vec2( 0.37, 0.59 ) );
  float coverage = clamp( weather.r * coverageScale * 2.45, 0.0, 1.0 );
  if ( coverage < 0.03 ) return 0.0;
  float baseHeight = 0.04 + weather.b * 0.20;
  float y = ( h - baseHeight ) / ( 1.0 - baseHeight );
  if ( y <= 0.0 ) return 0.0;
  vec3 shapeUV = vec3( q.x + h * 240.0, q.y * 1.25, q.z - h * 180.0 ) / 9400.0;
  float localHeight;
  float mass = sampleCloudBody( shapeUV, coverage, localHeight );
  float top = mix( 0.43, 0.94, weather.g ) + ( localHeight - 0.5 ) * 0.38;
  float base = smoothstep( 0.0, mix( 0.20, 0.12, weather.g ), y );
  float crown = 1.0 - smoothstep( top * 0.45, top, y );
  return base * crown * mass * smoothstep( 0.03, 0.35, coverage );
}
`
