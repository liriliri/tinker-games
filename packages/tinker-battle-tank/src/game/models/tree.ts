import { canopy } from 'tinker-share/shaders/environment/canopy'
import { createLeafAlphaMap } from 'tinker-share/textures/masks/leaf'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import each from 'licia/each'
import seedRandom from 'licia/seedRandom'

/** Local Y of the canopy volume centre (used by the volumetric leaf shader). */
const TREE_CANOPY_CENTER_Y = 0.24

/**
 * Fluffy anime canopy (fluffytree-threejs): leaf cards sprayed over a few
 * overlapping sphere clumps. Origin is the underside (place at groundY).
 */
export function createTreeGeometry() {
  // [radius, x, y, z, leafCount] — Blender-style "NOVA COPA Esfera" clumps.
  const clumps: Array<[number, number, number, number, number]> = [
    [0.18, 0, 0.2, 0, 36],
    [0.14, 0.13, 0.22, 0.06, 24],
    [0.14, -0.12, 0.22, -0.05, 24],
    [0.13, 0.03, 0.24, -0.13, 22],
    [0.13, -0.04, 0.24, 0.12, 22],
    [0.12, 0, 0.36, 0, 20],
  ]

  const rnd = seedRandom(918273, 0, 1, true)
  const parts: THREE.BufferGeometry[] = []
  const outward = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const twist = new THREE.Quaternion()
  const zAxis = new THREE.Vector3(0, 0, 1)

  for (const [radius, cx, cy, cz, count] of clumps) {
    // Fibonacci sphere keeps cards evenly covering each clump.
    const golden = Math.PI * (3 - Math.sqrt(5))
    for (let i = 0; i < count; i += 1) {
      const t = count === 1 ? 0.5 : i / (count - 1)
      const y = 1 - t * 2
      const ring = Math.sqrt(Math.max(0, 1 - y * y))
      const theta = golden * i
      outward.set(Math.cos(theta) * ring, y, Math.sin(theta) * ring).normalize()

      const r = radius * (0.82 + rnd() * 0.28)
      const px = cx + outward.x * r
      const py = cy + outward.y * r
      const pz = cz + outward.z * r

      const size = 0.07 + rnd() * 0.05
      const leaf = new THREE.PlaneGeometry(size, size)
      quat.setFromUnitVectors(zAxis, outward)
      twist.setFromAxisAngle(outward, rnd() * Math.PI * 2)
      quat.premultiply(twist)
      // Slight random tilt so the volume reads fluffy, not shell-like.
      leaf.rotateX((rnd() - 0.5) * 0.7)
      leaf.rotateY((rnd() - 0.5) * 0.7)
      leaf.applyQuaternion(quat)
      leaf.translate(px, py, pz)
      parts.push(leaf)
    }
  }

  const merged = mergeGeometries(parts)
  each(parts, (geo) => geo.dispose())
  return merged ?? new THREE.PlaneGeometry(0.1, 0.1)
}

/**
 * Fluffytree volumetric canopy: lit/shadow/highlight gradient from tree centre
 * toward the sun, plus camera-facing normals so leaf cards stay full.
 */
const TREE_SUMMER = {
  lit: 0x21ff08,
  shadow: 0x001d33,
  highlight: 0x8cff00,
} as const
/** Snow-dusted canopy when the stage has snow tiles. */
const TREE_WINTER = {
  lit: 0xeef3f8,
  shadow: 0x5a6b7e,
  highlight: 0xffffff,
} as const

export function createTreeMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uLightDirection: { value: new THREE.Vector3(11, 13, 7).normalize() },
  }
  const uLitColor = { value: new THREE.Color(TREE_SUMMER.lit) }
  const uShadowColor = { value: new THREE.Color(TREE_SUMMER.shadow) }
  const uHighlightColor = { value: new THREE.Color(TREE_SUMMER.highlight) }
  /** 0 = full summer canopy; higher culls more leaf cards (winter). */
  const uLeafSparse = { value: 0 }

  const alphaMap = createLeafAlphaMap()
  const material = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    alphaMap,
    side: THREE.DoubleSide,
    alphaTest: 0.5,
    depthWrite: true,
  })

  canopy.apply(
    material,
    { ...uniforms, uLitColor, uShadowColor, uHighlightColor, uLeafSparse },
    TREE_CANOPY_CENTER_Y,
  )

  return {
    material,
    uniforms,
    /** Swap canopy to snow-dusted white when the stage has snow. */
    setSnowCovered(enabled: boolean) {
      const palette = enabled ? TREE_WINTER : TREE_SUMMER
      uLitColor.value.setHex(palette.lit)
      uShadowColor.value.setHex(palette.shadow)
      uHighlightColor.value.setHex(palette.highlight)
      // Uniform-only — avoid needsUpdate / shader recompile each stage.
      uLeafSparse.value = enabled ? 0.22 : 0
    },
  }
}
