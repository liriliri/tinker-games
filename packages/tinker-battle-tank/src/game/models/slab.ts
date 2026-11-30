import * as THREE from 'three'
import clamp from 'licia/clamp'
import { fbm, hash2, smoothstep } from '../../lib/noise'
import { dataToTexture, heightToNormalData } from '../../lib/texture'

export interface SlabMaps {
  map: THREE.DataTexture
  roughnessMap: THREE.DataTexture
  normalMap: THREE.DataTexture
}

/**
 * Concrete panel slab (ironfrontier-inspired): soft seams, mottling, formwork
 * bands, light dirt. Each UV unit ≈ one world unit of panel.
 */
export function createSlabMaps(size = 512): SlabMaps {
  const albedo = new Uint8Array(size * size * 4)
  const rough = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const crack = new Float32Array(size * size)

  // A few soft hairlines — variation without a cracked look.
  for (let k = 0; k < 7; k += 1) {
    let x = hash2(k, 1, 5) * size
    let y = hash2(k, 2, 5) * size
    let a = hash2(k, 3, 5) * Math.PI * 2
    const len = 50 + hash2(k, 4, 5) * 120
    for (let s = 0; s < len; s += 1) {
      a += (hash2(k * 17 + s, 6, 5) - 0.5) * 0.5
      x += Math.cos(a)
      y += Math.sin(a)
      const w = 0.65 * (1 - s / len) + 0.2
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const px = ((((x + ox) % size) + size) % size) | 0
          const py = ((((y + oy) % size) + size) % size) | 0
          const d = Math.hypot(ox, oy)
          if (d < w + 0.55) {
            const i = py * size + px
            crack[i] = Math.max(crack[i], clamp(w + 0.55 - d, 0, 1) * 0.5)
          }
        }
      }
    }
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size
      const v = y / size
      const index = y * size + x
      const n1 = fbm(u * 3.5, v * 3.5, 31, 5, 4)
      const n2 = fbm(u * 42, v * 42, 32, 3, 42)
      const n3 = fbm(u * 11, v * 11, 33, 4, 11)
      const n4 = fbm(u * 2.2, v * 2.2, 34, 5, 2)
      const n5 = fbm(u * 18, v * 7, 35, 3, 18) // formwork streaks
      const n6 = fbm(u * 9, v * 22, 36, 3, 9)
      const pore = fbm(u * 64, v * 64, 37, 2, 64)

      // Soft panel edge — faint groove only.
      const edge = Math.min(u, 1 - u, v, 1 - v)
      const seam = smoothstep(0.014, 0.004, edge) * 0.4
      const near = smoothstep(0.055, 0.0, edge) * 0.55
      const cr = crack[index]

      // Broad value + fine grain + light formwork ribs.
      const form =
        smoothstep(0.35, 0.72, n5) * 0.55 + smoothstep(0.4, 0.75, n6) * 0.35
      const pits = smoothstep(0.78, 0.92, pore) * 0.55

      height[index] = clamp(
        0.58 +
          (n2 - 0.5) * 0.2 +
          (n1 - 0.5) * 0.14 +
          (form - 0.4) * 0.08 -
          seam * 0.3 -
          cr * 0.2 -
          near * 0.04 -
          pits * 0.1,
        0,
        1,
      )

      const stain = smoothstep(0.45, 0.88, n1)
      const dirt = smoothstep(0.3, 0.82, n4)
      const blotch = smoothstep(0.4, 0.78, n3)
      const speck = n2 > 0.76 ? 0.07 : 0
      const salt = smoothstep(0.62, 0.88, fbm(u * 8, v * 1.4, 38, 3, 8)) * 0.35
      const warm = fbm(u * 5, v * 5, 39, 3, 5)

      // Bright pour; mottling / dirt / salt stay subtle.
      let g = 0.68 + (n3 - 0.5) * 0.1 + speck * 0.35 - stain * 0.05
      g += (blotch - 0.5) * 0.05 + (form - 0.45) * 0.03
      let r = g * (1.02 + warm * 0.03)
      let gg = g * (1.0 + (1 - warm) * 0.015)
      let b = g * (0.96 + (1 - warm) * 0.02)

      const dk = clamp(dirt * 0.28 + near * 0.14 + stain * 0.1, 0, 1)
      r = r * (1 - dk) + 0.55 * dk
      gg = gg * (1 - dk) + 0.52 * dk
      b = b * (1 - dk) + 0.48 * dk

      // Pale efflorescence streaks near seams / damp.
      r = r * (1 - salt) + 0.88 * salt
      gg = gg * (1 - salt) + 0.86 * salt
      b = b * (1 - salt) + 0.82 * salt

      r *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05
      gg *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05
      b *= 1 - seam * 0.12 - cr * 0.1 - pits * 0.05

      const pixel = index * 4
      albedo[pixel] = Math.round(clamp(r, 0, 1) * 255)
      albedo[pixel + 1] = Math.round(clamp(gg, 0, 1) * 255)
      albedo[pixel + 2] = Math.round(clamp(b, 0, 1) * 255)
      albedo[pixel + 3] = 255

      const roughness = clamp(
        0.78 +
          0.14 * n2 -
          stain * 0.12 +
          dirt * 0.08 +
          pits * 0.1 -
          salt * 0.06,
        0,
        1,
      )
      const roughByte = Math.round(roughness * 255)
      rough[pixel] = roughByte
      rough[pixel + 1] = roughByte
      rough[pixel + 2] = roughByte
      rough[pixel + 3] = 255
    }
  }

  return {
    map: dataToTexture(albedo, size, true),
    roughnessMap: dataToTexture(rough, size, false),
    normalMap: dataToTexture(
      heightToNormalData(height, size, 3.6, true),
      size,
      false,
    ),
  }
}

/**
 * Slab material with per-panel UV rotate / flip + tint (ironfrontier variety)
 * so long walls don't tile as one repeating stamp.
 */
export function createSlabMaterial(
  maps: SlabMaps,
  options: { color?: number } = {},
) {
  const material = new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: options.color ?? 0xf7f4ee,
    roughness: 1,
    metalness: 0,
  })

  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      // Per-panel random rotate / flip so neighbouring tiles differ.
      vec2 tid = floor(vMapUv);
      float hs = fract(sin(dot(tid, vec2(12.9898, 78.233))) * 43758.5453);
      float rk = floor(hs * 4.0);
      float fl = fract(hs * 7.13) > 0.5 ? -1.0 : 1.0;
      float ca = cos(rk * 1.5707963);
      float sa = sin(rk * 1.5707963);
      mat2 RT = mat2(ca, sa, -sa, ca);
      vec2 fq = RT * (fract(vMapUv) - 0.5);
      fq.x *= fl;
      vec2 gT = tid + fq + 0.5;
      vec2 gdx = RT * dFdx(vMapUv);
      gdx.x *= fl;
      vec2 gdy = RT * dFdy(vMapUv);
      gdy.x *= fl;
      vec4 sampledDiffuseColor = textureGrad(map, gT, gdx, gdy);
      diffuseColor *= sampledDiffuseColor;
      // Soft cool / warm panel tint.
      vec3 cool = vec3(0.97, 0.98, 1.0);
      vec3 warm = vec3(1.06, 1.03, 0.98);
      diffuseColor.rgb *= mix(cool, warm, fract(hs * 3.71));
      diffuseColor.rgb *= 0.96 + 0.12 * fract(hs * 5.91);
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        vec4 texelRoughness = textureGrad(roughnessMap, gT, gdx, gdy);
        roughnessFactor = roughness * texelRoughness.g;
      #endif
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
      #ifdef USE_NORMALMAP_OBJECTSPACE
        normal = textureGrad(normalMap, gT, gdx, gdy).xyz * 2.0 - 1.0;
        #ifdef FLIP_SIDED
          normal = -normal;
        #endif
        #ifdef DOUBLE_SIDED
          normal = normal * faceDirection;
        #endif
        normal = normalize(normalMatrix * normal);
      #elif defined( USE_NORMALMAP_TANGENTSPACE )
        vec3 mapN = textureGrad(normalMap, gT, gdx, gdy).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale;
        normal = normalize(tbn * mapN);
      #elif defined( USE_BUMPMAP )
        normal = perturbNormalArb( -vViewPosition, normal, dHdxy_fwd(), faceDirection );
      #endif
      `,
    )
  }
  material.customProgramCacheKey = () => 'slab-panel-variety-v1'

  return material
}

/**
 * Rounded box with UVs in world units (ironfrontier `roundedBox`) so slab
 * panel seams stay a consistent size on long walls.
 */
export function createWorldUvRoundedBox(
  w: number,
  h: number,
  d: number,
  radius = 0.08,
  edgeSegs = 2,
) {
  const segs = 2 * edgeSegs + 1
  const geometry = new THREE.BoxGeometry(w, h, d, segs, segs, segs)
  const pos = geometry.attributes.position
  const nor = geometry.attributes.normal
  const uv = geometry.attributes.uv
  const half = [w / 2, h / 2, d / 2]
  const r = Math.min(radius, half[0] * 0.95, half[1] * 0.95, half[2] * 0.95)

  const remap = (val: number, hh: number) => {
    const k = ((val + hh) / (2 * hh)) * segs
    if (k <= edgeSegs) return -hh + (k / edgeSegs) * r
    if (k >= segs - edgeSegs)
      return hh - r + ((k - (segs - edgeSegs)) / edgeSegs) * r
    return -hh + r + (k - edgeSegs) * (2 * hh - 2 * r)
  }

  const v = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 1) {
    v.set(
      remap(pos.getX(i), half[0]),
      remap(pos.getY(i), half[1]),
      remap(pos.getZ(i), half[2]),
    )
    const fx = nor.getX(i)
    const fy = nor.getY(i)
    const fz = nor.getZ(i)
    let uu: number
    let vv: number
    if (Math.abs(fx) > 0.5) {
      uu = fx > 0 ? -v.z : v.z
      vv = v.y
    } else if (Math.abs(fy) > 0.5) {
      uu = v.x
      vv = fy > 0 ? -v.z : v.z
    } else {
      uu = fz > 0 ? v.x : -v.x
      vv = v.y
    }
    uv.setXY(i, uu + 0.5, vv + 0.5)

    c.set(
      Math.max(-half[0] + r, Math.min(half[0] - r, v.x)),
      Math.max(-half[1] + r, Math.min(half[1] - r, v.y)),
      Math.max(-half[2] + r, Math.min(half[2] - r, v.z)),
    )
    n.subVectors(v, c)
    if (n.lengthSq() > 1e-10) {
      n.normalize()
      v.copy(c).addScaledVector(n, r)
      nor.setXYZ(i, n.x, n.y, n.z)
    }
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  return geometry
}
