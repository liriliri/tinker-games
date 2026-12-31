import { figureSkeleton, poseChoices, type BodyType } from './skeleton'
import { figureStyles, spectatorUpperBody } from './spectator'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import * as THREE from 'three'
import { FigureKit, type Section } from './figureKit'
import models from './models'
import { defineProp } from '../../defineModel'
// The default spectator waves. Other indices retain the track crew poses.
export const SKIN_TONES = [0xc59a74, 0x9a6a45, 0xe0b491, 0x74492c, 0xb07f55]
export const FIGURE_POSES = Object.keys(poseChoices).length
const maleStyles = ['Cap & jacket', 'Short hair & tee'] as const
const femaleStyles = [
  'Pink track jacket',
  'Denim & pleats',
  'Long hair & jeans',
  'Long hair & skirt',
  'Ponytail & jacket',
] as const
export const FIGURE_STYLES = [
  ...maleStyles.map((label) => ({
    ...figureStyles[label],
    label,
    body: 'male' as const,
  })),
  ...femaleStyles.map((label) => ({
    ...figureStyles[label],
    label,
    body: 'female' as const,
  })),
]
export const CREW_STYLES = FIGURE_STYLES.flatMap((style, i) =>
  style.outfit === 'jacket' ? [i] : [],
)
export function figureGeometry(
  pose: number,
  detail: DetailLevel = 'low',
  styleIndex = 0,
): THREE.BufferGeometry {
  const compact = detail === 'low'
  const style = FIGURE_STYLES[styleIndex]
  const { body } = style
  const female = body === 'female'
  const pleats = style.outfit === 'denim'
  const track = style.outfit === 'track'
  const open = track || pleats
  const skirt = style.outfit === 'skirt'
  const trouser = open ? 0x242e38 : 0x30435b
  const pants = style.outfit === 'tee' ? 0x998464 : trouser
  const high = detail === 'high'
  const refined = detail !== 'low'
  const density = high ? 3 : refined ? 2 : 1
  const k = new FigureKit(density)
  // Instance colours apply separately to the jacket and skin.
  const MKIT = 1,
    MSKIN = 2

  const limb = (
    x: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    r0: number,
    r1: number,
    colour: number,
    mask: number,
  ): void => {
    const dy = b.y - a.y,
      dz = b.z - a.z
    const len = Math.max(0.02, Math.hypot(dy, dz))
    k.cyl(r0, len, 5, {
      x,
      y: (a.y + b.y) / 2,
      z: (a.z + b.z) / 2,
      rx: Math.atan2(dz, dy),
      r2: r1,
      colour,
      mask,
    })
  }
  function build() {
    const geometry = k.build()
    if (female) geometry.scale(0.815, 0.88, 0.84)
    return geometry
  }
  const rig = figureSkeleton(pose, body)
  const V = THREE.Vector3
  const position = (bone: THREE.Bone) =>
    new V().setFromMatrixPosition(bone.matrixWorld)
  const hip = position(rig.pelvis),
    neck = position(rig.neck)
  // Follow both thighs so the hem moves with a stride or bent knees.
  if (skirt || pleats) {
    const knees = rig.legs.map((leg) => position(leg.knee))
    // Drape the hem over each knee separately. The rear panel stays under
    // the hips when crouching instead of following the kneecaps forward.
    const count = compact ? 8 : pleats ? (high ? 60 : 36) : 12 * density
    const waist: THREE.Vector3[] = []
    const fold: THREE.Vector3[] = []
    const hem: THREE.Vector3[] = []
    for (let i = 0; i < count; i++) {
      const angle = (i * Math.PI * 2) / count
      const x = Math.sin(angle)
      const z = Math.cos(angle)
      const knee = knees[0]
        .clone()
        .lerp(knees[1], THREE.MathUtils.smoothstep(x, -0.22, 0.22))
      if (pleats) {
        const inset = !compact && i % 3 === 1 ? 0.032 : 0
        const thigh = knee.clone().sub(hip)
        waist.push(new V(x * 0.178, hip.y + 0.019, hip.z + z * 0.126))
        fold.push(
          new V(
            x * (0.202 - inset * 0.18),
            hip.y + thigh.y * 0.14,
            hip.z + thigh.z * 0.14 + z * 0.14,
          ),
        )
        hem.push(
          new V(
            x * (0.267 - inset),
            hip.y + thigh.y * 0.54 + z * thigh.z * 0.28,
            hip.z + thigh.z * 0.54 + z * (0.179 - inset),
          ),
        )
        continue
      }
      const forward = Math.max(0, knee.z - hip.z)
      const lift = Math.max(0, knee.y - hip.y + 0.4)
      waist.push(new V(0.178 * x, hip.y + 0.024, hip.z + 0.129 * z))
      const bend = THREE.MathUtils.smoothstep(lift, 0.04, 0.29)
      const front = Math.max(0, z) * bend
      fold.push(
        new V(
          0.234 * x,
          (hip.y + knee.y) * 0.5 + 0.052 + 0.076 * front,
          (hip.z + knee.z) * 0.5 + 0.155 * z + 0.13 * front,
        ),
      )
      hem.push(
        new V(
          0.267 * x,
          Math.max(
            0.045,
            knee.y + 0.035 + 0.122 * front + Math.min(0, z) * lift * 0.5,
          ),
          knee.z +
            z * (0.168 + Math.max(0, -z) * forward * 0.65) -
            0.138 * front,
        ),
      )
    }
    const cloth: THREE.Vector3[] = []
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count
      cloth.push(hem[i], hem[j], fold[i], fold[i], hem[j], fold[j])
      cloth.push(fold[i], fold[j], waist[i], waist[i], fold[j], waist[j])
    }
    k.triangles(cloth, pleats ? 0x373940 : 0x21314d)
    if (!compact) k.triangles(cloth.reverse(), 0x141f31)
    if (!compact && !pleats) {
      k.loft(
        [
          [hip.y, hip.z, 0.194, 0.14],
          [hip.y + 0.038, hip.z, 0.192, 0.139],
        ],
        0x151e30,
      )
    }
  }
  if (compact) {
    for (const leg of rig.legs) {
      const ankle = position(leg.ankle),
        knee = position(leg.knee)
      limb(
        ankle.x,
        ankle,
        knee,
        0.05,
        0.063,
        skirt ? 0xffffff : pants,
        skirt ? MSKIN : 0,
      )
      if (!skirt) limb(knee.x, knee, hip, 0.066, 0.086, pants, 0)
    }
    limb(
      0,
      hip,
      neck,
      female ? 0.168 : 0.18,
      female ? 0.165 : 0.22,
      0xffffff,
      MKIT,
    )
    k.box(0.18, 0.26, 0.21, { y: neck.y + 0.17, z: neck.z, mask: MSKIN })
    k.box(0.2, 0.09, 0.23, {
      y: neck.y + 0.27,
      z: neck.z,
      colour: style.hair === 'cap' ? 0x14233b : style.colour,
    })
    if (style.hair === 'long' || style.hair === 'ponytail')
      k.box(
        style.hair === 'long' ? 0.29 : 0.09,
        style.hair === 'long' ? 0.42 : 0.33,
        0.12,
        {
          y: neck.y + (style.hair === 'long' ? 0 : 0.07),
          z: neck.z - (style.hair === 'long' ? 0.136 : 0.11),
          colour: style.colour,
        },
      )
    return build()
  }
  // Rigid attachments use the bone transform for positions and its rotation for normals.
  function attach(
    start: number,
    bone: THREE.Bone,
    origin: THREE.Vector3,
    end = k.pos.length,
  ) {
    const m = bone.matrixWorld
    const v = new V()
    for (let i = start; i < end; i += 3) {
      v.fromArray(k.pos, i).sub(origin).applyMatrix4(m).toArray(k.pos, i)
      v.fromArray(k.nrm, i).transformDirection(m).toArray(k.nrm, i)
    }
  }
  const navy = 0x182943,
    red = 0xe51b34,
    white = 0xf6f5f3
  const h = hip.y,
    p = hip.z
  const wave = pose === poseChoices.Wave
  for (const side of [-1, 1]) {
    const leg = rig.legs[side > 0 ? 1 : 0]
    const ankle = position(leg.ankle),
      knee = position(leg.knee),
      root = position(leg.hip)
    const shin = knee.clone().sub(ankle),
      thigh = root.clone().sub(knee)
    const lower = Math.atan2(shin.z, shin.y),
      upper = Math.atan2(thigh.z, thigh.y)
    function section(
      point: THREE.Vector3,
      pitch: number,
      w: number,
      d: number,
    ): Section {
      return [point.y, point.z, w, d, point.x, pitch]
    }
    const calf = (t: number, w: number, d: number) =>
      section(ankle.clone().addScaledVector(shin, t), lower, w, d)
    const quad = (t: number, w: number, d: number) =>
      section(knee.clone().addScaledVector(thigh, t), upper, w, d)
    k.loft([calf(0, 0.034, 0.036), calf(0.2, 0.037, 0.041)], white, MSKIN, 3)
    if (!skirt)
      k.loft(
        [calf(0.17, 0.047, 0.049), calf(0.27, 0.051, 0.055)],
        0x21344d,
        0,
        3,
      )
    // Chamfer the kneecap on deep bends to avoid a pointed outer corner.
    const bend = lower - upper
    const cap: Section[] =
      bend > 1
        ? [
            section(
              knee.clone().addScaledVector(shin, -0.074),
              lower - bend * 0.23,
              0.061,
              0.065,
            ),
            section(
              knee.clone().addScaledVector(thigh, 0.074),
              upper + bend * 0.23,
              0.064,
              0.069,
            ),
          ]
        : [section(knee, (lower + upper) / 2, 0.061, 0.068)]
    k.loft(
      [
        calf(skirt ? 0.18 : 0.26, 0.047, 0.051),
        calf(0.65, 0.064, 0.068),
        calf(0.8, 0.061, 0.06),
        ...cap,
        quad(0.2, 0.069, 0.075),
        ...(skirt
          ? [quad(0.32, 0.067, 0.073)]
          : [quad(0.72, female ? 0.092 : 0.084, 0.092), quad(1, 0.087, 0.099)]),
      ],
      skirt ? white : pants,
      skirt ? MSKIN : 0,
      3,
    )
    const shoeStart = k.pos.length
    const x = ankle.x,
      z = ankle.z
    const foot = (offset: number) => x + side * offset * 0.29
    k.loft(
      [
        [0, z + 0.058, 0.058, 0.142, foot(0.058)],
        [0.012, z + 0.058, 0.063, 0.146, foot(0.058)],
        [0.028, z + 0.058, 0.062, 0.145, foot(0.058)],
      ],
      white,
      0,
      5,
    )
    k.loft(
      [
        [0.027, z + 0.058, 0.062, 0.145, foot(0.058)],
        [0.054, z + 0.058, 0.06, 0.144, foot(0.058)],
        [0.075, z + 0.032, 0.055, 0.11, foot(0.032)],
        [0.112, z, 0.047, 0.06, x],
      ],
      pleats ? 0xebeef4 : open ? 0x17202a : navy,
      0,
      5,
    )
    if (refined)
      for (let j = 0; j < 5; j += high ? 1 : 2)
        k.box(0.055, 0.005, 0.008, {
          x: foot(0.064 + j * 0.017),
          y: 0.111 - j * 0.0075,
          z: z + 0.064 + j * 0.017,
          ry: side * 0.27,
          colour: 0x93a0ae,
        })
    attach(shoeStart, leg.ankle, new V(x, 0.075, z))
  }
  if (pleats) {
    k.loft(
      [
        [h - 0.118, p, 0.061, 0.043, -0.226],
        [h - 0.103, p, 0.077, 0.049, -0.226],
        [h + 0.02, p, 0.071, 0.044, -0.222],
      ],
      0x172430,
      0,
      4,
    )
    k.box(0.134, 0.045, 0.015, {
      x: -0.225,
      y: h - 0.016,
      z: p + 0.046,
      colour: 0x344659,
    })
  }
  if (!skirt)
    k.loft(
      [
        [h - 0.083, p, female ? 0.192 : 0.154, female ? 0.108 : 0.093],
        [
          h + (open ? 0.009 : 0.06),
          p,
          female ? 0.165 : 0.18,
          open ? 0.11 : 0.12,
        ],
      ],
      pants,
    )
  const bodyStart = k.pos.length
  const headStart = spectatorUpperBody(
    k,
    detail === 'high' ? 'high' : 'medium',
    style,
    female,
  )
  attach(bodyStart, rig.spine, new V(), headStart)
  attach(headStart, rig.head, rig.neck.position.clone().add(rig.head.position))
  function finger(
    from: THREE.Vector3,
    to: THREE.Vector3,
    r: number,
    end: number,
  ) {
    const dir = to.clone().sub(from)
    const g = new THREE.CylinderGeometry(
      end,
      r,
      dir.length() + 0.014,
      7 * density,
    ).toNonIndexed()
    g.computeVertexNormals()
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new V(0, 1, 0),
        dir.normalize(),
      ),
    )
    const mid = from.clone().lerp(to, 0.5)
    k.add(g, { ...mid, colour: white, mask: MSKIN, dispose: true })
  }
  // Sweep a single sleeve through the shoulder, elbow and ribbed cuff.
  // Carry the section frame around each bend so the colour seams stay aligned.
  function sleeve(
    side: number,
    shoulder: THREE.Vector3,
    elbow: THREE.Vector3,
    wrist: THREE.Vector3,
  ) {
    const upper = elbow.clone().sub(shoulder).normalize()
    const lower = wrist.clone().sub(elbow).normalize()
    let axis = new V(side, 0, 0)
    const radial = new V(0, 0, 1)
    const sides = high ? 14 : refined ? 10 : 6
    function ring(
      center: THREE.Vector3,
      normal: THREE.Vector3,
      radius: number,
      fold = 0,
    ) {
      if (female) radius *= 0.73
      radial.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(axis, normal),
      )
      axis = normal
      const across = new V().crossVectors(axis, radial)
      return Array.from({ length: sides }, (_, i) => {
        const a = (i * Math.PI) / (sides / 2)
        return center
          .clone()
          .addScaledVector(axis, refined ? fold * Math.sin(a + 0.5) : 0)
          .addScaledVector(radial, radius * Math.cos(a))
          .addScaledVector(across, radius * Math.sin(a))
      })
    }
    let prev = ring(
      new V(side * (female ? 0.1 : 0.125), -0.065, 0).applyMatrix4(
        rig.neck.matrixWorld,
      ),
      axis,
      0.079,
    )
    function band(
      next: THREE.Vector3[],
      colour: number,
      mask = 0,
      close = false,
    ) {
      const points: THREE.Vector3[] = []
      for (let i = 0; i < next.length; i++) {
        const j = (i + 1) % next.length
        points.push(prev[i], prev[j], next[i], next[i], prev[j], next[j])
        if (close && i > 0 && j !== 0) points.push(next[0], next[i], next[j])
      }
      k.triangles(points, colour, mask)
      prev = next
    }
    const cap = axis.clone().add(upper).normalize()
    const casual = style.outfit !== 'jacket' && !open
    const shoulderColour = open ? white : red
    const shoulderMask = pleats ? MKIT : 0
    band(
      ring(shoulder, cap, 0.089),
      casual ? white : shoulderColour,
      casual ? MKIT : shoulderMask,
    )
    band(
      ring(shoulder.clone().addScaledVector(upper, 0.081), upper, 0.079, 0.022),
      casual ? white : shoulderColour,
      casual ? MKIT : shoulderMask,
    )
    if (casual) {
      const cuff = shoulder.clone().addScaledVector(upper, 0.16)
      band(ring(cuff, upper, 0.075), white, MKIT)
      band(ring(cuff, upper, 0.059), white, MKIT)
    }
    // Round the outside of the elbow without pinching the inside of the fold.
    const angle = upper.angleTo(lower)
    const pivot = new V().crossVectors(upper, lower).normalize()
    const tangentHalf = Math.tan(angle / 2)
    const radius = Math.min(0.105, 0.084 / tangentHalf)
    const start = elbow.clone().addScaledVector(upper, -radius * tangentHalf)
    const inward = new V().crossVectors(pivot, upper).multiplyScalar(radius)
    const steps = (angle > 0.7 ? 4 : 2) * density
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      const tangent = upper.clone().applyAxisAngle(pivot, angle * t)
      const center = start
        .clone()
        .add(inward)
        .sub(inward.clone().applyAxisAngle(pivot, angle * t))
      const top = t <= 0.5
      band(
        ring(center, tangent, 0.065 - 0.004 * t),
        casual ? white : top && !open ? red : 0xf5f5ff,
        casual ? MSKIN : top && !open ? 0 : MKIT,
      )
    }
    if (casual) {
      band(ring(wrist, lower, 0.035), white, MSKIN, true)
      return
    }
    if (high && wrist.distanceTo(elbow) > 0.19) {
      band(
        ring(wrist.clone().addScaledVector(lower, -0.098), lower, 0.053, 0.019),
        0xf8faff,
        MKIT,
      )
      band(
        ring(wrist.clone().addScaledVector(lower, -0.072), lower, 0.056, 0.009),
        0xe1eafa,
        MKIT,
      )
    }
    band(
      ring(wrist.clone().addScaledVector(lower, -0.054), lower, 0.05),
      0xf5f5ff,
      MKIT,
    )
    band(
      ring(wrist.clone().addScaledVector(lower, -0.041), lower, 0.041),
      0xdde3f0,
      MKIT,
    )
    band(ring(wrist, lower, 0.039), 0xbccae1, MKIT, true)
  }
  for (const side of [-1, 1]) {
    const i = side === 1 ? 1 : 0
    const raised = wave && side < 0
    const arm = rig.arms[i]
    const shoulder = position(arm.shoulder),
      elbow = position(arm.elbow),
      wrist = position(arm.wrist)
    sleeve(side, shoulder, elbow, wrist)
    const handStart = k.pos.length
    if (raised) {
      k.loft(
        [
          [1.56, 0.156, 0.026, 0.021, -0.393],
          [1.59, 0.16, 0.031, 0.022, -0.398],
          [1.633, 0.164, 0.047, 0.021, -0.405],
          [1.667, 0.166, 0.043, 0.016, -0.414],
        ],
        0xffffff,
        MSKIN,
        4,
      )
      for (let j = 0; j < 4; j++) {
        const x = -0.445 + j * 0.021
        const y = [1.723, 1.757, 1.771, 1.761][j]
        const end = x - 0.019 + j * 0.003
        if (!refined) {
          finger(
            new V(x, 1.659, 0.166),
            new V(end, y - 0.006, 0.171),
            0.011,
            0.008,
          )
          continue
        }
        k.loft(
          [
            [1.658, 0.166, 0.011, 0.014, x],
            [y - 0.013, 0.171, 0.008, 0.01, end],
            [y - 0.004, 0.171, 0.007, 0.009, end - 0.001],
            [y, 0.171, 0.004, 0.005, end - 0.002],
          ],
          white,
          MSKIN,
          3,
        )
      }
      k.loft(
        [
          [1.604, 0.168, 0.014, 0.016, -0.38],
          [1.636, 0.179, 0.019, 0.017, -0.363],
          [1.694, 0.181, 0.01, 0.009, -0.342],
          [1.7, 0.181, 0.006, 0.005, -0.34],
        ],
        white,
        MSKIN,
        3,
      )
      attach(handStart, arm.wrist, new V(-0.394, 1.57, 0.158))
    } else if (wave) {
      k.loft(
        [
          [0.855, 0.13, 0.027, 0.017, 0.214],
          [0.9, 0.12, 0.04, 0.023, 0.228],
          [0.94, 0.109, 0.03, 0.023, 0.241],
        ],
        white,
        MSKIN,
        4,
      )
      if (!refined)
        k.loft(
          [
            [0.799, 0.15, 0.03, 0.009, 0.202],
            [0.871, 0.13, 0.037, 0.018, 0.22],
          ],
          0xffebdc,
          MSKIN,
          4,
        )
      else
        for (let j = 0; j < 4; j++) {
          const x = 0.19 + j * 0.016
          const y = 0.795 + 0.006 * j
          k.loft(
            [
              [y, 0.154, 0.006, 0.007, x - 0.014],
              [y + 0.023, 0.134, 0.009, 0.01, x],
              [0.871, 0.13, 0.01, 0.015, x + 0.006],
            ],
            0xffebdc,
            MSKIN,
            3,
          )
        }
      finger(
        new V(0.205, 0.905, 0.13),
        new V(0.175, 0.847, 0.153),
        0.015,
        0.009,
      )
      attach(handStart, arm.wrist, new V(0.24, 0.93, 0.11))
    } else {
      // The wrist frame follows the forearm, with the thumb on the inside.
      k.loft(
        [
          [-0.127, 0.007, 0.019, 0.026, -side * 0.012],
          [-0.093, 0, 0.023, 0.037],
          [-0.048, 0, 0.026, 0.042],
          [0.005, 0, 0.027, 0.029],
        ],
        white,
        MSKIN,
        3,
      )
      finger(
        new V(-side * 0.011, -0.028, 0.023),
        new V(-side * 0.031, -0.083, 0.042),
        0.015,
        0.01,
      )
      attach(handStart, arm.wrist, new V())
    }
  }
  return build()
}
export function figureMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.8,
    emissive: 0xffffff,
    emissiveIntensity: 1.0,
  })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aKit;\nattribute vec3 aSkin;\nattribute float aMask;\n' +
          'attribute float aFill;\nvarying float vApexFill;',
      )
      .replace(
        '#include <color_vertex>',
        `
          #include <color_vertex>
          vApexFill = aFill;
          vColor.xyz *= aMask < 0.5 ? vec3( 1.0 ) : ( aMask < 1.5 ? aKit : aSkin );`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vApexFill;',
      )
      // The fill tints the kit hue instead of turning the figure white.
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vApexFill * diffuseColor.rgb;',
      )
  }
  m.userData.figureTint = true
  m.customProgramCacheKey = () => 'apex-figure-kit-fill'
  return m
}

function defineFigure(body: BodyType) {
  const info = body === 'male' ? models.figure : models.femaleFigure
  const choices = Object.fromEntries(
    FIGURE_STYLES.flatMap((style, i) =>
      style.body === body ? [[style.label, i]] : [],
    ),
  )
  const initial = Object.keys(choices)[0]
  const resolveStyle = (i?: number) =>
    i !== undefined && FIGURE_STYLES[i]?.body === body ? i : choices[initial]
  return defineProp<{
    pose?: number
    detail?: DetailLevel
    style?: number
  }>(info, {
    parameters: {
      ...DETAIL_PARAMETERS,
      style: { label: 'Style', initial, choices },
      pose: { label: 'Pose', initial: 'Wave', choices: poseChoices },
    },
    geometryKey: ({ pose = 0, detail = DEFAULT_DETAIL, style }) =>
      `model/figure-${pose}-${resolveStyle(style)}/${detail}`,
    materialKey: 'model/figure',
    build: ({ pose = 0, detail = DEFAULT_DETAIL, style }) => {
      const index = resolveStyle(style)
      const look = FIGURE_STYLES[index]
      const geo = figureGeometry(pose, detail, index)
      const count = geo.attributes.position.count
      for (const [name, color] of [
        ['aKit', 'tint' in look ? look.tint : 0x2065bd],
        ['aSkin', 0xffa675],
      ] as const) {
        const c = new THREE.Color(color)
        const attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3)
        for (let i = 0; i < count; i++) attr.setXYZ(i, c.r, c.g, c.b)
        geo.setAttribute(name, attr)
      }
      geo.setAttribute(
        'aFill',
        new THREE.BufferAttribute(new Float32Array(count), 1),
      )
      return geo
    },
    surface: figureMaterial,
  })
}
export const figure = defineFigure('male')
export const femaleFigure = defineFigure('female')
