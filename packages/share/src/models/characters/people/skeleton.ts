import { Bone, Vector3 } from 'three'

// Arm angles in degrees, measured forward from the downward vertical.
type Arm = [upper: number, forearm: number, spread: number, reach: number]
interface Stance {
  height: number
  depth: number
  lean: number
  feet: [number, number]
  arm: Arm
  other?: Arm
  heel?: number
}
const standing = {
  height: 0.92,
  depth: 0,
  lean: 0,
  feet: [0.02, 0.02] as [number, number],
}
const poses: Record<string, Stance> = {
  Wave: {
    ...standing,
    feet: [0.054, -0.014],
    arm: [60, 155, 70, -3],
    other: [11, 16, 20, -6],
  },
  Crouch: {
    height: 0.618,
    depth: -0.17,
    lean: 32,
    feet: [0.035, 0.065],
    arm: [31, 68, 11, -19],
  },
  'Arms raised': { ...standing, arm: [157, 184, 23, -9] },
  Stride: {
    height: 0.88,
    depth: 0,
    lean: 5,
    feet: [0.25, -0.24],
    arm: [-26, -12, 15, -8],
    other: [22, 43, 14, -7],
  },
  'Elbows bent': { ...standing, arm: [-9, 85, 22, -23] },
  Kneel: {
    height: 0.5,
    depth: 0,
    lean: 12,
    feet: [0.375, -0.403],
    heel: 83,
    arm: [34, 85, 17, -20],
  },
  'Elbows back': { ...standing, lean: 4, arm: [-24, 25, 23, -12] },
  'One arm bent': {
    ...standing,
    arm: [2, 10, 17, -6],
    other: [6, 110, 20, -26],
  },
  'Lean forward': {
    height: 0.889,
    depth: -0.063,
    lean: 24,
    feet: [0.105, -0.23],
    arm: [14, 49, 14, -11],
  },
  'Cheer high': {
    ...standing,
    feet: [0.06, -0.04],
    lean: -4,
    arm: [165, 192, 38, -6],
  },
  'One arm up': {
    ...standing,
    feet: [0.08, -0.03],
    arm: [158, 186, 28, -5],
    other: [8, 22, 16, -8],
  },
  Clap: {
    ...standing,
    feet: [0.04, 0.01],
    lean: 6,
    arm: [32, 92, 8, -14],
  },
  Relaxed: {
    ...standing,
    feet: [0.09, -0.06],
    lean: -2,
    arm: [4, 14, 12, -4],
    other: [-6, 18, 16, -8],
  },
  'Hands on hips': {
    ...standing,
    feet: [0.06, -0.04],
    lean: -2,
    arm: [-10, 56, 26, -18],
    other: [-8, 52, 24, -16],
  },
}
export const poseChoices = Object.fromEntries(
  Object.keys(poses).map((name, index) => [name, index]),
)
const stances = Object.values(poses)
const rad = Math.PI / 180
const axis = new Vector3(1, 0, 0)
function joint(parent: Bone, offset: Vector3) {
  const bone = new Bone()
  parent.add(bone)
  bone.position.copy(offset)
  return bone
}

// Detail levels share a fixed pose. Mesh builders only read the joint transforms.
export type BodyType = 'male' | 'female'
const rigs: Record<BodyType, ReturnType<typeof buildSkeleton>[]> = {
  male: [],
  female: [],
}
export function figureSkeleton(index: number, body: BodyType) {
  return (rigs[body][index] ??= buildSkeleton(index, body === 'female'))
}

function buildSkeleton(index: number, female: boolean) {
  const stance = stances[index]
  // Lengthen both links before solving the knees, keeping the feet planted.
  const shin = female ? 0.497 : 0.416
  const thigh = female ? 0.515 : 0.431
  const lift =
    (shin + thigh - (0.416 + 0.431)) * (stance.height / standing.height)
  const pelvis = new Bone()
  pelvis.position.set(0, stance.height + lift, stance.depth)
  const spine = joint(pelvis, new Vector3())
  spine.rotation.x = stance.lean * rad
  const neck = joint(spine, new Vector3(0, 0.58, -0.02))
  // Counter-rotate the head to keep the gaze near horizontal.
  const head = joint(neck, new Vector3(0, 0.086, 0))
  head.rotation.x = -spine.rotation.x * 0.76
  function leg(side: number) {
    const heel = side > 0 ? (stance.heel ?? 0) * rad : 0
    const hip = joint(pelvis, new Vector3(side * (female ? 0.103 : 0.09), 0, 0))
    const target = new Vector3(
      side * (female ? 0.093 : 0.103),
      0.075 * Math.cos(heel) + 0.202 * Math.sin(heel),
      stance.feet[side > 0 ? 1 : 0],
    )
    // Two-bone IK: intersect the thigh and shin spheres, choosing the forward knee.
    const delta = target.sub(pelvis.position).sub(hip.position)
    const length = delta.length()
    const along = (length * length + thigh * thigh - shin * shin) / (2 * length)
    const forward = new Vector3(0, delta.z, -delta.y).normalize()
    const bend = delta
      .clone()
      .setLength(along)
      .addScaledVector(
        forward,
        Math.sqrt(Math.max(0, thigh * thigh - along * along)),
      )
    const knee = joint(hip, bend)
    const ankle = joint(knee, delta.sub(bend))
    ankle.rotation.x = heel
    return { hip, knee, ankle }
  }
  function arm(side: number) {
    const [a, b, out, inward] =
      side > 0 && stance.other ? stance.other : stance.arm
    const shoulder = joint(
      neck,
      new Vector3(
        side * (female ? 0.149 : 0.181),
        index === poseChoices['Arms raised'] ? -0.049 : -0.093,
        0,
      ),
    )
    function link(parent: Bone, angle: number, spread: number, length: number) {
      const offset = new Vector3(
        side * Math.sin(spread * rad),
        -Math.cos(spread * rad),
        0,
      )
      offset.applyAxisAngle(axis, -(angle + stance.lean) * rad)
      return joint(parent, offset.multiplyScalar(length))
    }
    const elbow = link(shoulder, a, out, female ? 0.259 : 0.245)
    const wrist = link(elbow, b, inward, female ? 0.266 : 0.254)
    if (index !== poseChoices.Wave) {
      wrist.quaternion.setFromUnitVectors(
        new Vector3(0, -1, 0),
        wrist.position.clone().normalize(),
      )
    }
    return { shoulder, elbow, wrist }
  }
  const legs = [leg(-1), leg(1)],
    arms = [arm(-1), arm(1)]
  pelvis.updateMatrixWorld(true)
  return { pelvis, spine, neck, head, legs, arms }
}
