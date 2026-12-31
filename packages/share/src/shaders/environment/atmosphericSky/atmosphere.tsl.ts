import type { Node } from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  abs,
  dot,
  exp,
  float,
  length,
  max,
  min,
  pow,
  select,
  sqrt,
  vec3,
} from 'three/tsl'

export const PI = Math.PI
export const R_GROUND = 6360000.0
export const R_TOP = 6420000.0

const BETA_R = vec3(5.802e-6, 13.558e-6, 33.1e-6)
const BETA_M_S = vec3(3.996e-6 * 0.93, 3.996e-6 * 1.0, 3.996e-6 * 1.09)
const BETA_M_E = vec3(4.44e-6 * 0.93, 4.44e-6 * 1.0, 4.44e-6 * 1.09)
const BETA_O = vec3(0.65e-6, 1.881e-6, 0.085e-6)
const H_RAYLEIGH = 8000.0
const H_MIE = 1200.0
export const LUMA = vec3(0.2126, 0.7152, 0.0722)

export const luma = (c: Node<'vec3'>) => dot(c, LUMA)

export const speciesDensity = Fn(
  ([h, turbidity]: [Node<'float'>, Node<'float'>]) =>
    vec3(
      exp(h.negate().div(H_RAYLEIGH)),
      exp(h.negate().div(H_MIE)).mul(turbidity).mul(1.0 / 2.4),
      max(0.0, float(1.0).sub(abs(h.sub(25000.0)).div(15000.0))),
    ),
)

export const extinction = Fn(([od]: [Node<'vec3'>]) =>
  exp(
    BETA_R.mul(od.x)
      .add(BETA_M_E.mul(od.y))
      .add(BETA_O.mul(od.z))
      .negate(),
  ),
)

export const raySphereFar = Fn(
  ([o, d, r]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
    const b = dot(o, d)
    const c = dot(o, o).sub(r.mul(r))
    const disc = b.mul(b).sub(c)
    return select(
      disc.lessThan(0.0),
      float(-1.0),
      b.negate().add(sqrt(max(disc, 0.0))),
    )
  },
)

export const raySphereNear = Fn(
  ([o, d, r]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
    const b = dot(o, d)
    const c = dot(o, o).sub(r.mul(r))
    const disc = b.mul(b).sub(c)
    return select(
      disc.lessThan(0.0),
      float(-1.0),
      b.negate().sub(sqrt(max(disc, 0.0))),
    )
  },
)

export const rayleighPhase = Fn(([mu]: [Node<'float'>]) =>
  float(3.0 / (16.0 * PI)).mul(float(1.0).add(mu.mul(mu))),
)

export const hgPhase = Fn(([mu, g]: [Node<'float'>, Node<'float'>]) => {
  const g2 = g.mul(g)
  return float(1.0 / (4.0 * PI))
    .mul(float(1.0).sub(g2))
    .div(pow(max(float(1.0).add(g2).sub(g.mul(2.0).mul(mu)), 1e-4), 1.5))
})

export function makeSunTransmittance(lightSteps: number) {
  return Fn(
    ([p, dir, turbidity]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
      const result = vec3(1.0).toVar()
      const hitGround = raySphereNear(p, dir, float(R_GROUND))
      If(hitGround.greaterThan(0.0), () => {
        result.assign(vec3(0.0))
      }).Else(() => {
        const t = raySphereFar(p, dir, float(R_TOP))
        If(t.greaterThan(0.0), () => {
          const ds = t.div(float(lightSteps))
          const od = vec3(0.0).toVar()
          Loop(lightSteps, ({ i }: { i: Node<'int'> }) => {
            const q = p.add(dir.mul(float(i).add(0.5).mul(ds)))
            od.addAssign(
              speciesDensity(length(q).sub(R_GROUND), turbidity).mul(ds),
            )
          })
          result.assign(extinction(od))
        })
      })
      return result
    },
  )
}

export function makeAtmosphereRadiance(
  atmoSteps: number,
  lightSteps: number,
) {
  const sunTransmittance = makeSunTransmittance(lightSteps)
  const radiance = Fn(
    ([
      ro,
      rd,
      sun,
      tMaxLimit,
      turbidity,
      mieG,
      multiScatter,
      hazeMulti,
      sunIrradiance,
      groundColour,
    ]: [
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'vec3'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'float'>,
      Node<'vec3'>,
    ]) => {
      const tMax = raySphereFar(ro, rd, float(R_TOP)).toVar()
      const tGround = raySphereNear(ro, rd, float(R_GROUND))
      const hitGround = tGround.greaterThan(0.0)
      tMax.assign(select(hitGround, min(tMax, tGround), tMax))
      tMax.assign(min(tMax, tMaxLimit))

      const mu = dot(rd, sun)
      const pr = rayleighPhase(mu)
      const pm = hgPhase(mu, mieG)

      const sumR = vec3(0.0).toVar()
      const sumM = vec3(0.0).toVar()
      const od = vec3(0.0).toVar()
      const tr = vec3(1.0).toVar()

      const prev = float(0.0).toVar()
      Loop(atmoSteps, ({ i }: { i: Node<'int'> }) => {
        const f1 = float(i).add(1.0).div(float(atmoSteps))
        const t1 = tMax.mul(f1).mul(f1)
        const seg = t1.sub(prev).toVar()
        const p = ro.add(rd.mul(prev.add(seg.mul(0.5)))).toVar()
        const d = speciesDensity(length(p).sub(R_GROUND), turbidity).mul(seg)
        od.addAssign(d)
        tr.assign(extinction(od))
        const ts = sunTransmittance(p, sun, turbidity)
        sumR.addAssign(tr.mul(ts).mul(d.x))
        sumM.addAssign(tr.mul(ts).mul(d.y))
        prev.assign(t1)
      })

      const single = sumR
        .mul(BETA_R)
        .mul(pr)
        .add(sumM.mul(BETA_M_S).mul(pm))
      const multi = sumR
        .mul(BETA_R)
        .add(sumM.mul(BETA_M_S).mul(0.5))
        .mul(multiScatter.div(4.0 * PI))
        .add(sumM.mul(3.996e-6 / (4.0 * PI)).mul(hazeMulti))

      const L = single.add(multi).mul(sunIrradiance).toVar()

      If(hitGround, () => {
        const g = ro.add(rd.mul(tMax))
        const n = g.normalize()
        const gs = sunTransmittance(g, sun, turbidity)
        L.addAssign(
          tr
            .mul(groundColour)
            .mul(sunIrradiance)
            .mul(gs.mul(max(0.0, dot(n, sun))).add(vec3(0.05)))
            .div(PI),
        )
      })
      return L
    },
  )
  return { radiance, sunTransmittance }
}
