import type { SurfaceMaps } from 'tinker-share/textures/share/texture'
import * as THREE from 'three'
import clamp from 'licia/clamp'

/**
 * Slab material with per-panel UV rotate / flip + tint (ironfrontier variety)
 * so long walls don't tile as one repeating stamp.
 */
export function createSlabMaterial(
  maps: SurfaceMaps,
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
      clamp(v.x, -half[0] + r, half[0] - r),
      clamp(v.y, -half[1] + r, half[1] - r),
      clamp(v.z, -half[2] + r, half[2] - r),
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
