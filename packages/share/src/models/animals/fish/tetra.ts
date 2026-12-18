import * as T from 'three'
import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import { surface } from './share/geometry'
import { addLips } from './share/mouth'

const membrane = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.33,
  metalness: 0.08,
})

// Sweep the rays from a short base to a curved outer edge.
type Point = [number, number]
function fin(
  start: Point,
  end: Point,
  tip: Point,
  control: Point,
  corner: Point,
  rays: number,
) {
  const blue = new T.Color(0x589bbc),
    frost = new T.Color(0xd4f7ff),
    tint = new T.Color()
  return surface(32, 80, (u, a) => {
    const t = 0.5 + 0.5 * Math.cos(a)
    const coord = (i: 0 | 1) => {
      const root = T.MathUtils.lerp(start[i], end[i], t)
      const edge =
        (1 - t) ** 2 * tip[i] + 2 * t * (1 - t) * control[i] + t * t * corner[i]
      return T.MathUtils.lerp(root, edge, u)
    }
    const rib = (0.5 + 0.5 * Math.cos(2 * Math.PI * t * rays)) ** 9
    tint
      .copy(blue)
      .lerp(frost, 0.77 * u + 0.21 * t)
      .multiplyScalar(1 - 0.24 * rib - 0.25 * u ** 16)
    return [
      coord(0),
      coord(1),
      0.027 * Math.sin(a) * (1 - u) * (0.85 + 0.15 * rib),
      tint,
    ]
  })
}

const profile: Profile = {
  id: 'tetra',
  rings: [
    [-0.79, 0, 0],
    [-0.755, 0.104, 0.062],
    [-0.65, 0.107, 0.075],
    [-0.44, 0.151, 0.109],
    [-0.19, 0.245, 0.161],
    [0.065, 0.325, 0.213],
    [0.26, 0.339, 0.235],
    [0.48, 0.303, 0.213],
    [0.676, 0.232, 0.17],
    [0.83, 0.145, 0.113],
    [0.943, 0.067, 0.061],
    [0.975, 0, 0],
  ],
  midline: (x) => 0.043 - 0.139 * T.MathUtils.smoothstep(x, -0.65, 0.96),
  eye: {
    x: 0.68,
    radius: 0.112,
    iris: 0xb6f5ff,
    glint: true,
    yaw: 0.44,
    offsetY: -0.019,
  },
  colors: [0x649fc6, 0xb3c8df, 0xe7e7f1, 0x83b8d9],
  scaleDensity: 'vec2(2.85,.89)',
  markings: `
 float sheen=smoothstep(.19,.43,v)*(1.-smoothstep(.7,.92,v));
 pigment=mix(pigment,vec3(.83,.94,1.),sheen*(1.-smoothstep(.13,.59,x))*.83);
 pigment=mix(pigment,vec3(.25,.46,.68),smoothstep(.68,.93,v)*.66);
 float lineY=.055-.044*smoothstep(-.72,.22,x)-.064*smoothstep(.16,.52,x);
 float d=abs(restHeight-lineY);
 float width=.011+.011*smoothstep(-.75,.18,x);
 float cheek=x-.373-.34*abs(restHeight+.056)-.46*pow(abs(restHeight+.056),2.);
 float gill=(1.-smoothstep(.009,.017,abs(cheek)))*(1.-smoothstep(.32,.45,v));
 float stripe=smoothstep(-.815,-.68,x)*(1.-smoothstep(-.02,.048,cheek));
 float aa=max(.002,fwidth(d));
 float core=(1.-smoothstep(width-aa,width+aa,d))*stripe;
 float glow=exp(-d*d/.0021)*stripe;
 pigment=mix(pigment,vec3(.006,.48,.61),gill);
 pigment=mix(pigment,vec3(.028,.94,.99),max(core,.69*glow));
 vec2 socket=(flankCoords-vec2(.68,.16))*vec2(7.,1.8);
 pigment*=1.-.67*exp(-dot(socket,socket));
 `,
  coverage: 'coverage*=.58;',
  emission: '0.62*core+.28*glow+.17*gill',
  addTail(tail) {
    const blue = new T.Color(0x5796b9),
      frost = new T.Color(0xd4f5ff),
      tint = new T.Color()
    const geo = surface(42, 112, (u, a) => {
      const v = Math.cos(a)
      const rib = (0.5 + 0.5 * Math.cos(8 * Math.PI * v)) ** 7
      const span = 0.247 + 0.177 * Math.abs(v)
      tint
        .copy(blue)
        .lerp(frost, u ** 0.76)
        .multiplyScalar(1 - 0.22 * rib - 0.21 * u ** 18)
      return [
        0.026 - u * span,
        0.041 + v * (0.078 + 0.222 * u),
        0.043 * (1 - u) * Math.sin(a) * (1 + 0.09 * rib),
        tint,
      ]
    })
    tail.add(new T.Mesh(geo, membrane))
  },
  addBody({ addFlexible }) {
    const dorsal = fin(
      [0.155, 0.257],
      [-0.157, 0.206],
      [-0.284, 0.566],
      [-0.222, 0.431],
      [-0.271, 0.306],
      5,
    )
    const anal = fin(
      [-0.11, -0.25],
      [-0.51, -0.076],
      [-0.445, -0.451],
      [-0.47, -0.29],
      [-0.609, -0.151],
      7,
    )
    for (const geo of [dorsal, anal]) {
      addFlexible(geo, membrane)
    }
  },
  addSide({ model }, paddle, side) {
    paddle.position.set(0.357, -0.214, side * 0.192)
    const fan = fin(
      [0, 0.021],
      [0, -0.021],
      [-0.371, 0.068],
      [-0.334, -0.021],
      [-0.264, -0.063],
      4,
    )
    paddle.add(new T.Mesh(fan, membrane))
    const pelvic = new T.Mesh(
      fin(
        [0.255, -0.32],
        [0.142, -0.315],
        [-0.018, -0.566],
        [-0.026, -0.449],
        [0.056, -0.399],
        4,
      ),
      membrane,
    )
    pelvic.position.z = side * 0.022
    pelvic.rotation.x = -side * 0.091
    model.add(pelvic)
  },
  stroke(fin, side, t, bend) {
    fin.rotation.y = side * (0.44 + 0.21 * Math.sin(t) + 0.13 * side * bend)
    fin.rotation.z = 0.08 * Math.sin(t)
    fin.rotation.x = side * 0.12 * Math.cos(t)
  },
  addMouth(body) {
    addLips(body, {
      width: 0.092,
      center: 0.014,
      opening: 0.031,
      drop: -0.041,
      interior: 0x132840,
      color: 0xacc8e1,
    })
  },
}
/** Public model definition — importable on its own. */
export const tetra = fishDefinition(models.tetra, profile)

export default profile
