import * as T from 'three'
import {
  abs,
  exp,
  float,
  fract,
  length,
  mix,
  pow,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { surface } from './share/geometry'
import models from './models'
import { fishDefinition } from './share/definition'
import type { Anatomy, Profile } from './share/types'

const membrane = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.43,
})

// The rounded lobes share a dark socket, pale rim and radiating blue ribs.
function fan(length: number, span: number, socket: number, rays: number) {
  const root = new T.Color(0x327188),
    edge = new T.Color(0x9dd6e6),
    tint = new T.Color()
  const geo = surface(36, 96, (u, a) => {
    const v = Math.cos(a)
    const rib = Math.pow(0.5 + 0.5 * Math.cos((v + 1) * rays * Math.PI), 7)
    tint
      .copy(root)
      .lerp(edge, u ** 0.81)
      .multiplyScalar(1 - 0.33 * rib)
    const width = socket * (1 - u) + span * Math.sin(u * 1.67)
    return [
      -length * u * (1 - 0.21 * v * v),
      width * v,
      0.055 * Math.sin(a) * (1 - u) * (1 + 0.18 * rib),
      tint,
    ]
  })
  return new T.Mesh(geo, membrane)
}

function addSpines({ section, addFlexible }: Anatomy) {
  const pieces: T.BufferGeometry[] = []
  const up = new T.Vector3(0, 1, 0)
  // Stagger the rows, leaving the cheeks and pectoral sockets clear.
  for (const [i, x] of [
    -0.58, -0.42, -0.25, -0.065, 0.13, 0.32, 0.5, 0.65,
  ].entries()) {
    const p = section(x)
    const slope = (section(x + 0.01).y - section(x - 0.01).y) / 0.02
    const count = i < 2 ? 10 : 16
    for (let j = 0; j < count; j++) {
      const angle = ((j + 0.5 * (i % 2)) * 2 * Math.PI) / count
      const v = Math.cos(angle),
        lateral = Math.sin(angle)
      if (
        x > 0 &&
        v > -0.72 &&
        (x > 0.54 || v < 0.67 || (x > 0.34 && v < 0.97))
      )
        continue
      if (x > -0.26 && v < 0.08 && v > -0.66) continue
      if (x < -0.25 && Math.abs(v) > 0.96) continue
      const normal = new T.Vector3(-slope, v, (lateral * p.y) / p.z).normalize()
      const height =
        0.065 + 0.029 * Math.abs(v) + 0.014 * Math.sin(31 * i + j * 7)
      const center = new T.Vector3(x, p.y * v, p.z * lateral).addScaledVector(
        normal,
        height * 0.29,
      )
      const cone = new T.ConeGeometry(0.44 * height, height, 6)
      cone.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, normal))
      cone.translate(center.x, center.y, center.z)
      const color = new T.Color(0x26495f).lerp(
        new T.Color(0x69a3b6),
        T.MathUtils.smoothstep(-v, 0.32, 1),
      )
      const colors = []
      for (let k = 0; k < cone.attributes.position.count; k++)
        colors.push(color.r, color.g, color.b)
      cone.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      pieces.push(cone)
    }
  }
  const geo = mergeGeometries(pieces)
  addFlexible(
    geo,
    new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.47,
      flatShading: true,
    }),
  )
}

const profile: Profile = {
  id: 'puffer',
  rings: [
    [-0.83, 0.067, 0.05],
    [-0.75, 0.14, 0.095],
    [-0.66, 0.217, 0.156],
    [-0.515, 0.423, 0.32],
    [-0.3, 0.583, 0.466],
    [-0.05, 0.678, 0.57],
    [0.18, 0.693, 0.602],
    [0.4, 0.635, 0.56],
    [0.595, 0.49, 0.442],
    [0.738, 0.31, 0.31],
    [0.847, 0.138, 0.174],
    [0.905, 0.063, 0.092],
    [0.928, 0, 0],
  ],
  eye: {
    x: 0.578,
    radius: 0.161,
    iris: 0x394c53,
    glint: true,
    sclera: true,
    yaw: 0.7,
    pitch: 0.21,
    inset: 0.827,
    offsetY: 0.024,
  },
  sides: 112,
  cheek(x, y, z) {
    // Measure along the rounded cheek so the rim wraps around the snout.
    const d = Math.hypot(x - 0.596, y - 0.155, Math.abs(z) - 0.418)
    const rim = 0.109 * Math.exp(-(((d - 0.174) / 0.05) ** 2))
    const hollow = 0.054 * Math.exp(-((d / 0.125) ** 2))
    return z * (1 + rim - hollow)
  },
  colors: [0x489eae, 0x7ec1cc, 0xe3f1f5, 0x559cab],
  fineScales: true,
  markings({ x, v, restHeight, pigment }) {
    let out = mix(
      pigment,
      vec3(0.83, 0.92, 0.94),
      smoothstep(0.03, 0.61, v.negate()).mul(0.68),
    )
    const face = smoothstep(-0.35, 0.78, x)
    out = out.mul(face.mul(0.36).add(0.68))
    out = mix(
      out,
      vec3(0.3, 0.73, 0.76),
      face.mul(smoothstep(-0.12, 0.58, v)).mul(0.55),
    )
    const cellY = v.mul(5)
    const cellX = x.mul(6).add(cellY.floor().mul(0.5))
    const spot = length(fract(vec2(cellX, cellY)).sub(0.5))
    out = out.mul(
      float(1).sub(
        float(1)
          .sub(smoothstep(0.1, 0.19, spot))
          .mul(smoothstep(-0.08, 0.48, v))
          .mul(float(1).sub(smoothstep(0.04, 0.45, x)))
          .mul(0.24),
      ),
    )
    const dy = restHeight.sub(0.155)
    const socket = vec2(x.sub(0.596).mul(1.31).add(dy.mul(0.18)), dy)
    const orbit = length(socket)
    out = out.mul(
      float(1).sub(exp(pow(abs(orbit.sub(0.14)).div(0.044), 2).negate()).mul(0.57)),
    )
    return { pigment: out }
  },
  addTail(tail) {
    const fin = fan(0.495, 0.357, 0.106, 8)
    fin.position.x = 0.045
    tail.add(fin)
  },
  addBody(body) {
    addSpines(body)
    const tint = new T.Color()
    const edge = new T.Color(0x93cfdf)
    const dorsal = surface(36, 56, (u, a) => {
      const v = Math.cos(a)
      const width = (1 - u) * 0.128 + 0.092
      tint
        .set(0x224c61)
        .lerp(edge, u)
        .multiplyScalar(0.92 + 0.08 * Math.cos(14 * v))
      return [
        -0.165 - 0.154 * u + v * width,
        0.515 + (0.287 - 0.044 * v + 0.024 * (1 - v * v)) * u,
        0.054 * Math.sin(a) * (1 - u),
        tint,
      ]
    })
    const anal = fan(0.222, 0.151, 0.091, 5).geometry
    anal.rotateZ(0.82).translate(-0.274, -0.48, 0)
    for (const geo of [dorsal, anal]) {
      body.addFlexible(geo, membrane)
    }
  },
  addSide(_body, paddle, side) {
    paddle.position.set(0.16, -0.143, side * 0.556)
    paddle.add(fan(0.436, 0.154, 0.056, 6))
  },
  stroke(fin, side, t, bend) {
    fin.rotation.y = side * (0.55 + 0.26 * Math.sin(t) + 0.12 * bend)
    fin.rotation.z = -0.09 + 0.17 * Math.sin(t)
    fin.rotation.x = side * 0.13 * Math.cos(t)
  },
  addMouth({ model }) {
    const tint = new T.Color()
    for (const sign of [1, 0, -1]) {
      const geo = surface(48, 24, (u, a) => {
        const t = 2 * u - 1,
          bulge = Math.sqrt(1 - t * t)
        const radius = sign ? 0.039 : 0.018
        const y = -0.055 - 0.031 * t * t + sign * 0.046 * bulge
        tint.set(sign === 1 ? 0x96d5d9 : sign === 0 ? 0x102530 : 0xcde9e6)
        return [
          0.923 - 0.087 * t * t + (sign ? 0.032 : 0.018) * bulge * Math.sin(a),
          y + radius * bulge * Math.cos(a),
          0.183 * t,
          tint,
        ]
      })
      const lip = new T.Mesh(
        geo,
        new T.MeshStandardMaterial({
          vertexColors: true,
          side: T.DoubleSide,
          roughness: 0.44,
        }),
      )
      if (!sign) lip.name = 'lips'
      model.add(lip)
    }
  },
}
/** Public model definition — importable on its own. */
export const pufferfish = fishDefinition(models.pufferfish, profile)

export default profile
