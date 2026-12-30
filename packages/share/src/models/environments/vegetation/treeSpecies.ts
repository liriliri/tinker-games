import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { mergeGeometries } from '../../../lib/models/geometry'
import { chainCompile } from '../../../lib/shaders/chainCompile'
import { makeRng } from '../../../lib/textures/noise'
import { createInstance, defineModel } from '../../defineModel'
import type { ModelInfo } from '../../types'
import { leafTexture, type LeafKind } from './leafTexture'
import { createBarkMaterial, type BarkKind } from './bark'

interface TreeProfile {
  seed: number
  crownBase: number
  spread: number
  clusterSize: number
  trunkRadius: number
  branchCount: number
  conifer?: boolean
  shrub?: boolean
}

type PreviewOptions = Partial<
  Omit<TreeProfile, 'conifer' | 'shrub'> & { height: number }
>

interface Limb {
  start: THREE.Vector3
  end: THREE.Vector3
  baseRadius: number
  tipRadius: number
  bend?: THREE.Vector3
}

interface CrownCluster {
  center: THREE.Vector3
  direction: THREE.Vector3
  conifer: boolean
  size: number
  angle: number
  shade: number
}

const UP = new THREE.Vector3(0, 1, 0)
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

function growTree(profile: TreeProfile) {
  const random = makeRng(profile.seed)
  const limbs: Limb[] = []
  const crown: CrownCluster[] = []
  const trunk = [
    new THREE.Vector3(),
    new THREE.Vector3(0.17, 3.4, -0.11),
    new THREE.Vector3(-0.16, 6.1, 0.16),
    new THREE.Vector3(0.12, 8.9, 0.05),
  ]

  function limb(
    start: THREE.Vector3,
    end: THREE.Vector3,
    baseRadius: number,
    tipRadius: number,
  ) {
    limbs.push({ start, end, baseRadius, tipRadius })
  }

  function cluster(center: THREE.Vector3, from: THREE.Vector3, size: number) {
    crown.push({
      center,
      direction: center.clone().sub(from).normalize(),
      conifer: profile.conifer === true,
      size: size * (0.85 + random() * 0.3),
      angle: random() * Math.PI * 2,
      shade: 0.78 + random() * 0.2,
    })
  }

  if (profile.shrub) {
    // Shrub stems emerge at ground level and fan outward into overlapping crowns.
    for (let i = 0; i < profile.branchCount; i++) {
      const angle = i * GOLDEN_ANGLE + random() * 0.5
      const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
      const reach = profile.spread * (0.6 + random() * 0.4)
      const rise = (profile.conifer ? 2.1 : 2.8) + random() * 1.45
      const base = direction.clone().multiplyScalar(0.12 + random() * 0.28)
      const bend = base.clone().addScaledVector(direction, reach * 0.48)
      bend.y = profile.crownBase + rise * 0.48
      const tip = base.clone().addScaledVector(direction, reach)
      tip.y = profile.crownBase + rise
      const radius = profile.trunkRadius * (0.65 + random() * 0.35)
      limbs.push({
        start: base,
        end: tip,
        bend,
        baseRadius: radius,
        tipRadius: radius * 0.1,
      })
      cluster(tip, bend, profile.clusterSize)
      for (const side of [-1, 1]) {
        const yaw = angle + side * (0.6 + random() * 0.36)
        const twig = bend
          .clone()
          .add(
            new THREE.Vector3(
              Math.cos(yaw) * reach * 0.45,
              rise * (0.2 + random() * 0.24),
              Math.sin(yaw) * reach * 0.45,
            ),
          )
        limb(bend, twig, radius * 0.3, radius * 0.05)
        cluster(twig, bend, profile.clusterSize * 0.87)
      }
    }
    return { limbs, crown }
  }

  const trunkTaper = [1, 0.69, 0.39, 0.04]
  for (let i = 1; i < trunk.length; i++) {
    limb(
      trunk[i - 1],
      trunk[i],
      profile.trunkRadius * trunkTaper[i - 1],
      profile.trunkRadius * trunkTaper[i],
    )
  }

  const conifer = profile.conifer === true
  const crownDepth = Math.min(
    conifer ? 6.8 : 4.3,
    trunk[3].y - 0.25 - profile.crownBase,
  )
  for (let i = 0; i < profile.branchCount; i++) {
    const level = i / (profile.branchCount - 1)
    const angle = i * GOLDEN_ANGLE + random() * 0.45
    const y = profile.crownBase + level * crownDepth
    const lower = y < trunk[1].y ? 0 : y < trunk[2].y ? 1 : 2
    const t = (y - trunk[lower].y) / (trunk[lower + 1].y - trunk[lower].y)
    const start = trunk[lower].clone().lerp(trunk[lower + 1], t)
    const reach =
      profile.spread *
      (conifer
        ? (1 - 0.84 * level) * (0.93 + 0.16 * Math.sin(i * 1.9))
        : 0.5 + 0.5 * Math.sin(Math.PI * (0.22 + level * 0.75)))
    const direction = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
    const bend = start.clone().addScaledVector(direction, reach * 0.55)
    bend.y += conifer ? -0.36 + level * 0.54 : 0.45 + random() * 0.4
    const end = bend.clone().addScaledVector(direction, reach * 0.45)
    end.y += conifer ? 0.13 + random() * 0.28 : 0.54 + random() * 0.32
    const radius = profile.trunkRadius * (0.53 - 0.27 * level)
    const sway = Math.sin(angle * 2.3) * reach * (conifer ? 0.045 : 0.1)
    bend.x -= direction.z * sway
    bend.z += direction.x * sway
    limbs.push({
      start,
      end,
      bend,
      baseRadius: radius,
      tipRadius: radius * 0.12,
    })
    const clusterSize =
      profile.clusterSize *
      (conifer ? (1 - level * 0.55) * (0.94 + 0.12 * Math.cos(i * 2.7)) : 1)
    cluster(end, bend, clusterSize)

    for (const side of [-1, 1]) {
      const yaw = angle + side * (0.55 + random() * 0.42)
      const twig = bend
        .clone()
        .add(
          new THREE.Vector3(
            Math.cos(yaw),
            (conifer ? 0.24 : 0.8) + random() * 0.45,
            Math.sin(yaw),
          ).multiplyScalar(reach * 0.4),
        )
      limb(bend, twig, radius * 0.31, radius * 0.07)
      cluster(twig, bend, clusterSize * 0.9)
    }
  }

  cluster(trunk[3], trunk[2], profile.clusterSize * (conifer ? 0.46 : 0.9))
  return { limbs, crown }
}

/** Folded leaf shapes distributed through the crown instead of large cards. */
function solidCanopy(crown: CrownCluster[], kind: LeafKind) {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const random = makeRng(kind === 'oak' ? 977 : 1579)
  const base = new THREE.Color(kind === 'oak' ? 0x526935 : 0x627c3f)
  const tip = new THREE.Color(kind === 'oak' ? 0x82994c : 0x92a855)
  const color = new THREE.Color()
  const origin = new THREE.Vector3()
  const vertex = new THREE.Vector3()
  const rotation = new THREE.Euler()
  for (const { center, size, angle, shade } of crown) {
    for (let i = 0; i < 36; i++) {
      const azimuth = angle + i * GOLDEN_ANGLE + random() * 0.45
      const y = ((i + 0.5) / 36) * 2 - 1
      const radius = size * (0.12 + 0.4 * Math.cbrt(random()))
      const horizontal = Math.sqrt(1 - y * y) * radius
      origin
        .set(
          Math.cos(azimuth) * horizontal,
          y * radius * 0.77,
          Math.sin(azimuth) * horizontal,
        )
        .add(center)
      const length = size * (0.22 + random() * 0.24)
      const width = length * (kind === 'oak' ? 0.32 : 0.24)
      rotation.set(
        -0.5 + random() * 1.1,
        azimuth,
        (random() - 0.5) * 0.8,
        'YXZ',
      )
      color
        .copy(base)
        .lerp(tip, random() * 0.8)
        .multiplyScalar(shade * (0.78 + (y + 1) * 0.18))
      const start = positions.length / 3
      for (const [x, h, z] of [
        [0, 0, -0.52],
        [-1, 0, -0.04],
        [0, 0.17, 0.02],
        [1, 0, -0.04],
        [0, -0.07, 0.48],
      ]) {
        vertex
          .set(x * width, h * length, z * length)
          .applyEuler(rotation)
          .add(origin)
        positions.push(vertex.x, vertex.y, vertex.z)
        colors.push(color.r, color.g, color.b)
      }
      for (const i of [0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3])
        indices.push(start + i)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  )
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function curvedLimbGeometry(
  start: THREE.Vector3,
  bend: THREE.Vector3,
  end: THREE.Vector3,
  baseRadius: number,
  tipRadius: number,
  sides: number,
  segments: number,
) {
  const curve = new THREE.CatmullRomCurve3([start, bend, end])
  const length = curve.getLength()
  const geometry = new THREE.CylinderGeometry(1, 1, 1, sides, segments, true)
  const position = geometry.attributes.position
  const uv = geometry.attributes.uv
  const orientation = new THREE.Quaternion()
  const point = new THREE.Vector3()
  const ringSize = sides + 1
  for (let ring = 0; ring <= segments; ring++) {
    const t = 1 - ring / segments
    const center = curve.getPoint(t)
    orientation.setFromUnitVectors(UP, curve.getTangent(t))
    const radius = THREE.MathUtils.lerp(tipRadius, baseRadius, (1 - t) ** 0.78)
    for (let side = 0; side < ringSize; side++) {
      const i = ring * ringSize + side
      point
        .set(position.getX(i) * radius, 0, position.getZ(i) * radius)
        .applyQuaternion(orientation)
        .add(center)
      position.setXYZ(i, point.x, point.y, point.z)
      uv.setY(i, (start.y + t * length) / 1.4)
    }
  }
  geometry.computeVertexNormals()
  // Duplicate vertices on the bark UV seam need the same normal.
  const normals = geometry.attributes.normal
  const seam = new THREE.Vector3()
  for (let ring = 0; ring <= segments; ring++) {
    const first = ring * ringSize
    const last = first + sides
    point.fromBufferAttribute(normals, first)
    seam.fromBufferAttribute(normals, last)
    point.add(seam).normalize()
    normals.setXYZ(first, point.x, point.y, point.z)
    normals.setXYZ(last, point.x, point.y, point.z)
  }
  return geometry
}

function bakeTree(
  limbs: Limb[],
  crown: CrownCluster[],
  detail: 'close' | 'near' | 'far',
  pine = false,
  solidLeaves?: LeafKind,
) {
  const far = detail === 'far'
  const close = detail === 'close'
  const branchSides = far ? 3 : !close ? 4 : pine ? 6 : 8
  const branches = limbs.map((limb, index) => {
    const { start, end, bend, baseRadius, tipRadius } = limb
    if (bend)
      return curvedLimbGeometry(
        start,
        bend,
        end,
        baseRadius,
        tipRadius,
        branchSides,
        far ? 2 : 4,
      )
    const axis = end.clone().sub(start)
    const length = axis.length()
    const root = close && index === 0 && start.lengthSq() === 0
    const twig = close && pine && baseRadius < 0.05
    const geometry = new THREE.CylinderGeometry(
      tipRadius,
      baseRadius,
      length,
      root ? 14 : far ? 3 : twig ? 5 : close ? 9 : 6,
      root ? 8 : 1,
      true,
    )
    if (root) {
      const position = geometry.attributes.position
      const uv = geometry.attributes.uv
      for (let i = 0; i < position.count; i++) {
        const angle = uv.getX(i) * Math.PI * 2
        const flare = Math.max(0, 1 - uv.getY(i) * 4) ** 2
        const ribs =
          0.54 + 0.24 * Math.cos(angle * 3) + 0.16 * Math.sin(angle * 5)
        const scale = 1 + flare * ribs
        position.setX(i, position.getX(i) * scale)
        position.setZ(i, position.getZ(i) * scale)
      }
      geometry.computeVertexNormals()
    }
    geometry
      .applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize()),
      )
      .translate(
        (start.x + end.x) / 2,
        (start.y + end.y) / 2,
        (start.z + end.z) / 2,
      )
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++)
      uv.setY(i, (start.y + uv.getY(i) * length) / 1.4)
    return geometry
  })
  const cards: THREE.BufferGeometry[] = []
  const colors: number[] = []
  for (const { center, direction, conifer, size, angle, shade } of solidLeaves
    ? []
    : crown) {
    if (close) {
      const branchYaw = Math.atan2(direction.x, direction.z)
      // Fan flattened sprays off the branch instead of stacking regular
      // crosses at its end. Rows taper around the transparent texture corners.
      for (let j = 0; j < 6; j++) {
        const upper = j >= 3
        const fan = (j % 3) - 1
        const phase = angle + j * GOLDEN_ANGLE
        const yaw = branchYaw + fan * 0.91 + Math.sin(phase) * 0.29
        const width =
          ((upper ? 0.64 : 0.88) + 0.13 * Math.sin(phase * 1.7)) *
          (conifer ? 0.84 : 1)
        const reach = (upper ? 0.28 : 0.43) + 0.11 * Math.cos(phase)
        const spray = new THREE.PlaneGeometry(1, 1, 2, 2)
        const position = spray.attributes.position
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i)
          const y = position.getY(i)
          const taper = y < 0 ? 1 + y * 0.85 : 1 - y * 0.48
          position.setXYZ(
            i,
            x * taper * width,
            y * (upper ? 0.73 : 0.96),
            -0.55 * x * x + 0.21 * y * y,
          )
          const light = shade * ((upper ? 1.02 : 0.83) + y * 0.24)
          colors.push(light, light, light)
        }
        spray.computeVertexNormals()
        // Trim the empty corners of the pine needle texture after computing
        // normals so the remaining faces keep the original lighting.
        if (pine) {
          // The first and last triangles of the 2×2 grid are transparent.
          const index = spray.getIndex()!
          spray.setIndex(
            new THREE.BufferAttribute(index.array.subarray(3, -3), 1),
          )
        }
        spray
          .rotateY(Math.sin(phase) * 0.32)
          .rotateX(
            (upper ? 0.67 : 1.39) +
              0.24 * Math.sin(phase) +
              (conifer ? 0.23 : 0),
          )
          .translate(
            0,
            (upper ? 0.24 : -0.15) + direction.y * reach,
            reach - 0.25,
          )
          .rotateY(yaw)
          .scale(size, size, size)
          .translate(center.x, center.y, center.z)
        cards.push(spray)
      }
      continue
    }
    for (let face = 0; face < (far ? 1 : 2); face++) {
      const card = new THREE.PlaneGeometry(
        size * (conifer && !far ? 0.83 : 1),
        size * 0.88,
        far ? 1 : 2,
        1,
      )
      const position = card.attributes.position
      if (!far) {
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i)
          position.setZ(i, -Math.abs(x) * 0.36)
        }
        card.computeVertexNormals()
      }
      const offset = far ? 0 : size * (face === 0 ? 0.14 : -0.12)
      card
        .rotateX(
          conifer && !far
            ? face === 0
              ? 0.67
              : -0.95
            : face === 0
              ? 0.26
              : -0.58,
        )
        .rotateY(angle + (face * Math.PI) / 2)
        .translate(
          center.x + direction.x * offset,
          center.y + direction.y * offset,
          center.z + direction.z * offset,
        )
      cards.push(card)
      for (let i = 0; i < position.count; i++) {
        const light = shade * (i < position.count / 2 ? 1 : 0.84)
        colors.push(light, light, light)
      }
    }
  }
  const leaves = solidLeaves
    ? solidCanopy(crown, solidLeaves)
    : mergeGeometries(cards)
  if (!solidLeaves)
    leaves.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const wood = mergeGeometries(branches)
  for (const geometry of [...branches, ...cards]) geometry.dispose()
  return { branches: wood, leaves }
}

function scaleTree(geometry: ReturnType<typeof bakeTree>, scale: number): void {
  geometry.branches.scale(scale, scale, scale)
  geometry.leaves.scale(scale, scale, scale)
}

function heightScale(geometry: ReturnType<typeof bakeTree>, height: number) {
  geometry.leaves.computeBoundingBox()
  return height / geometry.leaves.boundingBox!.max.y
}

interface TreeSpeciesOptions {
  profile: TreeProfile
  height?: number
  leaves: LeafKind
  bark: BarkKind
  solidClose?: boolean
}

export function createTreeSpecies(
  info: ModelInfo,
  { profile, height = 10, leaves, bark, solidClose }: TreeSpeciesOptions,
) {
  const pine = leaves === 'pine'
  const leafMap = () => leafTexture(leaves)
  const barkMaterial = () => createBarkMaterial(bark)

  function leafMaterial() {
    const material = new THREE.MeshStandardMaterial({
      map: leafMap(),
      vertexColors: true,
      alphaTest: pine ? 0.3 : 0.385,
      side: THREE.DoubleSide,
      roughness: 0.95,
    })
    chainCompile(
      material,
      pine ? 'pine-transmission' : 'leaf-transmission',
      (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_pars_fragment>',
          `#include <lights_physical_pars_fragment>
void treeLeafDirect(
  const in IncidentLight light, const in vec3 position,
  const in vec3 normal, const in vec3 view, const in vec3 coatNormal,
  const in PhysicalMaterial material, inout ReflectedLight reflected
) {
  IncidentLight softened = light;
  softened.color *= ${pine ? '0.88' : '1.0'};
  RE_Direct_Physical(softened, position, normal, view, coatNormal, material, reflected);
  float facing = dot(normal, light.direction);
  // Each card represents leaves or needles pointing in many directions.
  float wrap = saturate((facing + 0.45) / 1.45);
  reflected.directDiffuse += light.color * BRDF_Lambert(material.diffuseColor) *
    max(wrap - max(facing, 0.0), 0.0) * ${pine ? '0.65' : '0.30'};
  float back = saturate(-facing);
  float forward = smoothstep(0.15, 0.95, -dot(view, light.direction));
  vec3 transmission = material.diffuseColor * vec3(1.12, 1.0, 0.62);
  reflected.directDiffuse += light.color * transmission *
    (back * mix(0.3, 1.0, forward) * ${pine ? '0.09' : '0.22'});
}
#undef RE_Direct
#define RE_Direct treeLeafDirect
`,
        )
      },
    )
    return material
  }

  function geometries() {
    let far: ReturnType<typeof bakeTree> | undefined
    let close: ReturnType<typeof bakeTree> | undefined
    let texturedClose: ReturnType<typeof bakeTree> | undefined
    return assets.get(
      `model/tree/${info.id}`,
      () => {
        const { limbs, crown } = growTree(profile)
        const near = bakeTree(limbs, crown, 'near')
        const scale = heightScale(near, height)
        scaleTree(near, scale)
        return {
          near,
          get close() {
            if (!close) {
              close = bakeTree(
                limbs,
                crown,
                'close',
                pine,
                solidClose ? leaves : undefined,
              )
              scaleTree(close, scale)
            }
            return close
          },
          get texturedClose() {
            if (!solidClose) return this.close
            if (!texturedClose) {
              texturedClose = bakeTree(limbs, crown, 'close', pine)
              scaleTree(texturedClose, scale)
            }
            return texturedClose
          },
          get far() {
            if (!far) {
              far = bakeTree(limbs, crown, 'far')
              scaleTree(far, scale)
            }
            return far
          },
        }
      },
      ({ near }) => {
        const baked = far ? [near, far] : [near]
        if (close) baked.push(close)
        if (texturedClose) baked.push(texturedClose)
        for (const { branches, leaves } of baked) {
          branches.dispose()
          leaves.dispose()
        }
      },
    )
  }

  function createTree(options?: PreviewOptions, preview = false) {
    const geometry = options
      ? buildTree(
          { ...profile, ...options },
          options.height ?? height,
          preview ? 'close' : 'near',
          pine,
        )
      : preview
        ? geometries().texturedClose
        : geometries().near
    const branches = new THREE.Mesh(
      geometry.branches,
      assets.material(`model/tree/bark/${bark}`, barkMaterial),
    )
    const leaves = new THREE.Mesh(
      geometry.leaves,
      assets.material(`model/tree/leaves/${info.id}`, leafMaterial),
    )
    branches.castShadow = branches.receiveShadow = true
    leaves.castShadow = leaves.receiveShadow = true
    return createInstance(new THREE.Group().add(branches, leaves), {
      origin: 'ground',
      owned: (mesh) => (options ? [mesh.geometry] : []),
    })
  }

  const model = defineModel({
    ...info,
    parameters: {
      height: {
        label: 'Height (m)',
        initial: height,
        min: profile.shrub ? 0.3 : 3,
        max: profile.shrub ? 5 : 24,
        step: 0.1,
      },
      crownBase: {
        label: 'Crown base',
        initial: profile.crownBase,
        min: profile.shrub ? 0 : 1.5,
        max: profile.shrub ? 2 : 6.5,
        step: 0.05,
      },
      spread: {
        label: 'Branch spread',
        initial: profile.spread,
        min: 1,
        max: 6,
        step: 0.05,
      },
      branchCount: {
        label: 'Main branches',
        initial: profile.branchCount,
        min: 3,
        max: 32,
        step: 1,
      },
      trunkRadius: {
        label: profile.shrub ? 'Stem radius' : 'Trunk radius',
        initial: profile.trunkRadius,
        min: profile.shrub ? 0.04 : 0.08,
        max: profile.shrub ? 0.35 : 0.65,
        step: 0.01,
      },
      clusterSize: {
        label: 'Leaf cluster size',
        initial: profile.clusterSize,
        min: 0.5,
        max: 4,
        step: 0.05,
      },
      seed: {
        label: 'Seed',
        initial: profile.seed,
        min: 0,
        max: 65535,
        step: 1,
      },
    },
    create: createTree,
    createPreview: (options?: PreviewOptions) => createTree(options, true),
  })
  return { model, geometries, barkMaterial, leafMaterial }
}

function buildTree(
  profile: TreeProfile,
  height: number,
  detail: 'close' | 'near',
  pine: boolean,
) {
  const { limbs, crown } = growTree(profile)
  const geometry = bakeTree(limbs, crown, detail, pine)
  scaleTree(geometry, heightScale(geometry, height))
  return geometry
}
