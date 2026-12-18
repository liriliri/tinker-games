import * as T from 'three'
import type { Profile } from './types'
import type { Species } from './profiles'

import { hash2 } from '../../../../lib/noise'
import {
  dataToTexture,
  heightToNormalData,
  writeGray,
} from '../../../../lib/texture'

// Bake seamless linear masks once for all fish, including their mip levels.
function mask(sample: (u: number, v: number) => number) {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = sample((x + 0.5) / size, (y + 0.5) / size)
      writeGray(pixels, (y * size + x) * 4, Math.round(255 * value))
    }
  }
  return dataToTexture(pixels, size, false)
}

const tau = Math.PI * 2
function scaleHeight(u: number, v: number) {
  // Offset alternate rows and curl the trailing edge of each scale.
  const row =
    v * 16 + 0.14 * Math.sin(tau * u) + 0.045 * Math.sin(tau * (3 * u + 2 * v))
  const dy = row - Math.floor(row) - 0.5
  const phase = u * 12 + Math.floor(row) * 0.5 - 1.6 * dy * dy
  const edge = phase - Math.round(phase)
  const variation =
    hash2(
      (Math.round(phase) - Math.floor(row / 2) + 12) % 12,
      Math.floor(row) & 15,
      17,
    ) - 0.5
  return (
    0.69 +
    0.07 * variation +
    0.045 * Math.cos(tau * edge) +
    0.085 * Math.exp(-180 * edge * edge) -
    0.09 * Math.exp(-90 * (edge + 0.12) ** 2) -
    0.08 * dy * dy
  )
}

// Pack relief and pigment into one sample. The fine grain remains visible
// where the overlapping scales fade out near the face and belly.
function skinTexture() {
  const size = 256
  const heights = new Float32Array(size * size)
  for (let i = 0; i < heights.length; i++) {
    const x = i % size,
      y = Math.floor(i / size)
    heights[i] =
      scaleHeight((x + 0.5) / size, (y + 0.5) / size) +
      0.042 * (hash2(x, y, 43) - 0.5)
  }
  const pixels = heightToNormalData(heights, size, 1.35, true)
  for (let i = 0; i < heights.length; i++)
    pixels[i * 4 + 3] = Math.round(heights[i] * 255)
  return dataToTexture(pixels, size, false)
}
const SCALE_MAP = skinTexture()

const RAY_MAP = mask((u, v) => {
  const phase = tau * 14 * v + 0.24 * Math.sin(tau * u)
  const ridge = (0.5 + 0.5 * Math.cos(phase)) ** 6
  return (
    0.69 +
    0.17 * ridge +
    0.035 * Math.cos(phase) +
    0.018 * Math.sin(phase * 3) +
    0.039 * (hash2(u * 256, v * 256, 12) - 0.5)
  )
})

export const satin = new T.MeshStandardMaterial({
  vertexColors: true,
  map: RAY_MAP,
  emissiveMap: RAY_MAP,
  emissive: 0xffc8ac,
  emissiveIntensity: 0.065,
  bumpMap: RAY_MAP,
  bumpScale: 0.009,
  roughness: 0.54,
  color: new T.Color(1.37, 1.31, 1.29),
  side: T.DoubleSide,
})

// Evaluate markings in rest space so they follow the skin without sliding during a stroke.
export function skinFor(kind: Species, profile: Profile) {
  const skin = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
    normalMap: SCALE_MAP,
  })
  skin.customProgramCacheKey = () => kind
  skin.onBeforeCompile = (shader) => {
    const { fineScales: fine, markings, coverage = '' } = profile
    const density =
      profile.scaleDensity ?? (fine ? 'vec2(3.8,2.2)' : 'vec2(2.1,1.16)')
    shader.vertexShader =
      'varying vec2 flankCoords; varying float restHeight;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
 #include <begin_vertex>
 flankCoords=uv; restHeight=position.y;
 vNormalMapUv=uv*${density};
 `,
      )
    shader.fragmentShader =
      'varying vec2 flankCoords; varying float restHeight;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
 #include <color_fragment>
 float x=flankCoords.x,v=flankCoords.y;
 vec3 pigment=diffuseColor.rgb;
 ${markings}
 vec4 relief=texture2D(normalMap,vNormalMapUv);
 float grain=relief.a-.69;
 float coverage=(1.-smoothstep(.22,.63,x))*(1.-smoothstep(.57,.96,abs(v)));
 ${coverage}
 float detail=${fine ? '.24+.18*coverage' : '.20+.80*coverage'};
 diffuseColor.rgb=pigment*(1.+grain*detail*1.25);
 `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
 #include <roughnessmap_fragment>
 roughnessFactor=clamp(roughnessFactor-.07*coverage-.86*grain*detail,.28,.68);
 `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
 vec3 scaleNormal=relief.xyz*2.-1.;
 scaleNormal.xy*=detail;
 normal=normalize(tbn*scaleNormal);
 `,
        )
    if (profile.emission) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (${profile.emission});`,
      )
    }
  }
  return skin
}

// Shift the final pigments so shader markings and vertex colors stay in sync.
export function shiftHue(source: T.MeshStandardMaterial, degrees: number) {
  const material = source.clone()
  const offset = T.MathUtils.euclideanModulo(degrees, 360) / 60
  material.customProgramCacheKey = () => source.customProgramCacheKey() + '-hue'
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer)
    shader.uniforms.hueOffset = { value: offset }
    shader.fragmentShader =
      'uniform float hueOffset;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
      vec3 rgb=diffuseColor.rgb;
      float high=max(max(rgb.r,rgb.g),rgb.b);
      float low=min(min(rgb.r,rgb.g),rgb.b);
      float chroma=high-low;
      if(chroma>.0001){
        float hue=high==rgb.r ? (rgb.g-rgb.b)/chroma :
          high==rgb.g ? 2.+(rgb.b-rgb.r)/chroma : 4.+(rgb.r-rgb.g)/chroma;
        vec3 wave=abs(mod(hue+hueOffset+vec3(0.,4.,2.),6.)-3.);
        diffuseColor.rgb=low+chroma*clamp(wave-1.,0.,1.);
      }
      #include <roughnessmap_fragment>
      `,
      )
  }
  return material
}
