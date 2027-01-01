import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import * as T from 'three'
import {
  abs,
  float,
  fract,
  min,
  mix,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl'
import { surface, blade } from './share/geometry'
import { satin } from './share/scales'
import { addLips } from './share/mouth'

const profile: Profile = {
  id: 'butterfly',
  rings: [
    [-0.84, 0.01, 0.008],
    [-0.76, 0.124, 0.046],
    [-0.69, 0.18, 0.069],
    [-0.58, 0.386, 0.112],
    [-0.47, 0.581, 0.15],
    [-0.32, 0.724, 0.178],
    [-0.09, 0.78, 0.2],
    [0.16, 0.749, 0.21],
    [0.38, 0.65, 0.191],
    [0.57, 0.502, 0.155],
    [0.703, 0.325, 0.125],
    [0.825, 0.161, 0.085],
    [0.95, 0.07, 0.052],
    [1, 0, 0],
  ],
  eye: { x: 0.702, radius: 0.07808, iris: 0xffdd83 },
  colors: [0xfaf5ed, 0xeee9f2, 0xfff4d8, 0xffd331],
  sides: 128,
  flank(x, _y, z, v) {
    // Sweep the outer margins back into the dorsal and anal fins.
    const sweep =
      T.MathUtils.smoothstep(-x, 0.04, 0.66) *
      T.MathUtils.smoothstep(x, -0.76, -0.5)
    return [
      x - sweep * v * v * (v > 0 ? 0.42 : 0.56),
      z * (1 - 0.6 * v * v * sweep),
      v,
    ]
  },
  markings({ x, v, restHeight, pigment }) {
    const ink = vec3(0.014, 0.011, 0.025)
    const lemon = vec3(1, 0.72, 0.032)
    const y = restHeight
    const face = x.sub(abs(y.add(0.31)).mul(0.38))
    const line = y
      .add(x.mul(0.92))
      .sub(x.mul(x).mul(0.22))
      .add(sin(x.mul(2.7)).mul(0.09))
      .add(0.06)
    const bands = abs(fract(line.div(0.322).add(0.5)).sub(0.5))
    const width = float(0.15)
      .mul(float(1).sub(smoothstep(0.12, 0.56, x)))
      .mul(float(1).sub(smoothstep(0.58, 0.89, abs(v))))
    let out = mix(
      pigment,
      vec3(1, 0.455, 0.005),
      smoothstep(0, 0.035, width)
        .mul(float(1).sub(smoothstep(width, width.add(0.024), bands)))
        .mul(smoothstep(-0.78, -0.54, x)),
    )
    out = mix(out, vec3(1, 0.88, 0.4), smoothstep(0.32, 0.58, face))
    const cheek = x.add(sin(y.mul(5).add(1)).mul(0.055)).sub(y.mul(y).mul(0.19))
    const mask = min(
      min(abs(cheek.sub(0.486)).sub(0.012), abs(cheek.sub(0.56)).sub(0.021)),
      min(abs(cheek.sub(0.69)).sub(0.044), abs(cheek.sub(0.82)).sub(0.052)),
    )
    out = mix(
      out,
      ink,
      float(1)
        .sub(smoothstep(-0.004, 0.005, mask))
        .mul(smoothstep(0.32, 0.44, face)),
    )
    const rim = abs(v)
    const border = v
      .greaterThan(0)
      .select(float(0.965), smoothstep(-0.52, 0.04, x).mul(0.1).add(0.89))
    const trim = float(1)
      .sub(smoothstep(0.4, 0.74, x))
      .mul(smoothstep(0.125, 0.21, abs(y)))
    out = mix(out, ink, trim.mul(smoothstep(border.sub(0.008), border, rim)))
    out = mix(out, lemon, trim.mul(smoothstep(0.978, 0.99, rim)))
    out = mix(out, vec3(0.98, 0.93, 0.87), smoothstep(0.89, 0.937, x))
    return { pigment: out }
  },
  midline: (x) => -0.43 * T.MathUtils.smoothstep(x, 0.1, 0.96),
  addTail(tail) {
    const caudalTint = new T.Color()
    const caudal = surface(46, 80, (u, a) => {
      const v = Math.cos(a)
      caudalTint.set(u > 0.965 ? 0xffda31 : u > 0.9 ? 0x1c1526 : 0xfff6cb)
      return [
        0.06 - u * (0.46 - 0.14 * v * v),
        v * (0.105 + 0.25 * u),
        Math.sin(a) * (0.063 - 0.056 * u),
        caudalTint,
      ]
    })
    tail.add(new T.Mesh(caudal, satin))
  },
  addBody({ model, finColor }) {
    blade(model, finColor.getHex(), 0.25, -0.74, 0, -0.43, -0.115, 0.043)
  },
  addSide({ finColor, section }, paddle, side) {
    paddle.position.set(0.39, -0.32, side * section(0.39).z * 0.92)
    const fan = surface(32, 40, (u, a) => [
      -u * (0.37 + 0.06 * Math.cos(a)),
      (0.023 + 0.093 * u) * Math.cos(a),
      0.024 * Math.sin(a) * (1 - 0.85 * u),
      finColor,
    ])
    paddle.add(new T.Mesh(fan, satin))
  },
  addMouth(body) {
    addLips(body, { width: 0.061, center: 0.012 })
  },
}
/** Public model definition — importable on its own. */
export const butterflyfish = fishDefinition(models.butterflyfish, profile)

export default profile
