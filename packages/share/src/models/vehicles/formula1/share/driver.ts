import * as THREE from 'three'
import { mergeGeometries } from '../../../../lib/three/geometry'
import { GRIP_X, GRIP_Z, wheelGeometry, instrument } from './chassis/steering'
import { assets } from './assets'
import type { DetailLevel, Team } from './types'

const UP = new THREE.Vector3(0, 1, 0)

function torso(high: boolean) {
  const n = high ? 18 : 8
  const chest = new THREE.SphereGeometry(1, n, n).scale(0.172, 0.12, 0.216)
  chest.rotateX(-0.49).translate(0, 0.454, -0.22)
  const shoulders = new THREE.CapsuleGeometry(0.091, 0.204, 3, n)
  shoulders.rotateZ(Math.PI / 2).translate(0, 0.538, -0.109)
  const g = mergeGeometries([chest, shoulders])
  g.setAttribute(
    'color',
    new THREE.BufferAttribute(
      new Float32Array(g.attributes.position.count * 3).fill(1),
      3,
    ),
  )
  return g
}

function harness() {
  const pieces: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(0.084, 0.038, 0.049).translate(0, 0.455, -0.37),
  ]
  for (const side of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.132, 0.555, -0.035),
      new THREE.Vector3(side * 0.128, 0.626, -0.127),
      new THREE.Vector3(side * 0.119, 0.561, -0.237),
      new THREE.Vector3(side * 0.064, 0.494, -0.325),
      new THREE.Vector3(side * 0.022, 0.45, -0.38),
    ])
    const strap = new THREE.TubeGeometry(path, 16, 0.011, 6)
    const pos = strap.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const p = path.getPointAt(Math.floor(i / 7) / 16)
      pos.setX(i, p.x + (pos.getX(i) - p.x) * 2.5)
    }
    strap.computeVertexNormals()
    pieces.push(strap)
  }
  return mergeGeometries(pieces)
}

function sleeve(length: number, radius: number, high: boolean) {
  const profile = [
    [-0.55, 0.08],
    [-0.52, 0.65],
    [-0.46, 0.94],
    [-0.34, 1],
    [-0.21, 0.93],
    [-0.08, 0.99],
    [0.03, 0.89],
    [0.08, 0.94],
    [0.26, 0.8],
    [0.31, 0.84],
    [0.35, 0.74],
    [0.36, 0.78],
    [0.43, 0.77],
    [0.44, 0.72],
    [0.51, 0.63],
    [0.54, 0.08],
  ]
  const g = new THREE.LatheGeometry(
    profile.map(([y, r]) => new THREE.Vector2(r * radius, y * length)),
    high ? 14 : 7,
  )
  const position = g.attributes.position
  const colors = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / length
    const shade = y > 0.355 && y < 0.435 ? 0.064 : y > 0.435 ? 0.18 : 1
    colors.fill(shade, i * 3, i * 3 + 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return g
}

const upperLength = 0.266,
  foreLength = 0.268
function arm(
  side: number,
  high: boolean,
  suit: THREE.Material,
  group: THREE.Group,
) {
  const upper = new THREE.Mesh(
    assets.geometry('driver/upper/' + high, () =>
      sleeve(upperLength, 0.055, high),
    ),
    suit,
  )
  const fore = new THREE.Mesh(
    assets.geometry('driver/fore/' + high, () =>
      sleeve(foreLength, 0.046, high),
    ),
    suit,
  )
  group.add(upper, fore)
  const shoulder = new THREE.Vector3(side * 0.153, 0.535, -0.112)
  const wrist = new THREE.Vector3(),
    elbow = new THREE.Vector3(),
    axis = new THREE.Vector3(),
    bend = new THREE.Vector3()
  function fit(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    mesh.position.lerpVectors(a, b, 0.5)
    mesh.quaternion.setFromUnitVectors(UP, axis.subVectors(b, a).normalize())
  }
  return (wheel: THREE.Mesh) => {
    wrist
      .set(side * (GRIP_X + 0.011), -0.006, GRIP_Z + 0.025)
      .applyMatrix4(wheel.matrix)
    const reach = axis.subVectors(wrist, shoulder).length()
    axis.normalize()
    // Intersect the two arm-length spheres, choosing the elbow below and outside the wrist.
    const along =
      (reach * reach + upperLength ** 2 - foreLength ** 2) / (2 * reach)
    bend.set(side * 0.32, -1, 0)
    bend.addScaledVector(axis, -bend.dot(axis)).normalize()
    elbow
      .copy(shoulder)
      .addScaledVector(axis, along)
      .addScaledVector(
        bend,
        Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)),
      )
    fit(upper, shoulder, elbow)
    fit(fore, elbow, wrist)
  }
}

export function createDriver(team: Team, detail: DetailLevel) {
  const high = detail === 'high'
  const root = new THREE.Group()
  root.name = 'driver'
  const suit = new THREE.MeshStandardMaterial({
    color: team.primary,
    roughness: 0.78,
    vertexColors: true,
  })
  const controls = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.54,
  })
  const straps =
    high &&
    new THREE.MeshStandardMaterial({
      color: 0x181a22,
      roughness: 0.82,
    })
  const wheel = new THREE.Mesh(
    assets.geometry('driver/wheel/' + detail, () => wheelGeometry(high)),
    controls,
  )
  wheel.name = 'steeringWheel'
  wheel.position.set(0, 0.596, -0.566)
  wheel.rotation.x = -0.32
  root.add(
    wheel,
    new THREE.Mesh(
      assets.geometry('driver/suit/' + detail, () => torso(high)),
      suit,
    ),
  )
  if (straps)
    root.add(new THREE.Mesh(assets.geometry('driver/harness', harness), straps))
  const panel = new THREE.MeshBasicMaterial({
    map: instrument(1),
    toneMapped: false,
  })
  const screen = new THREE.Mesh(
    assets.geometry(
      'driver/screen',
      () => new THREE.PlaneGeometry(0.129, 0.074),
    ),
    panel,
  )
  screen.position.set(0, 0.022, 0.017)
  wheel.add(screen)
  const left = arm(-1, high, suit, root),
    right = arm(1, high, suit, root)
  let last = NaN,
    gear = 1
  function steer(input: number) {
    if (input === last) return
    last = input
    wheel.rotation.z = -THREE.MathUtils.clamp(input, -1, 1) * 1.55
    wheel.updateMatrix()
    left(wheel)
    right(wheel)
  }
  steer(0)
  return {
    root,
    wheel,
    steer,
    setGear(value: number) {
      if (gear === value) return
      gear = value
      panel.map = instrument(gear)
    },
    dispose() {
      suit.dispose()
      controls.dispose()
      if (straps) straps.dispose()
      panel.dispose()
    },
  }
}
