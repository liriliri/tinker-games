import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import * as T from 'three'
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
  markings: `
 vec3 ink=vec3(.014,.011,.025);
 vec3 lemon=vec3(1.,.72,.032);
 float y=restHeight;
 float face=x-.38*abs(y+.31);
 float line=y+.92*x-.22*x*x+.09*sin(2.7*x)+.06;
 float bands=abs(fract(line/.322+.5)-.5);
 float width=.15*(1.-smoothstep(.12,.56,x))*(1.-smoothstep(.58,.89,abs(v)));
 pigment=mix(pigment,vec3(1.,.455,.005),smoothstep(0.,.035,width)*(1.-smoothstep(width,width+.024,bands))*smoothstep(-.78,-.54,x));
 pigment=mix(pigment,vec3(1.,.88,.4),smoothstep(.32,.58,face));
 float cheek=x+.055*sin(5.*y+1.)-.19*y*y;
 float mask=min(abs(cheek-.486)-.012,abs(cheek-.56)-.021);
 mask=min(mask,abs(cheek-.69)-.044);
 mask=min(mask,abs(cheek-.82)-.052);
 pigment=mix(pigment,ink,(1.-smoothstep(-.004,.005,mask))*smoothstep(.32,.44,face));
 float rim=abs(v);
 float border=v>0. ? .965 : .89+.1*smoothstep(-.52,.04,x);
 float trim=(1.-smoothstep(.4,.74,x))*smoothstep(.125,.21,abs(y));
 pigment=mix(pigment,ink,trim*smoothstep(border-.008,border,rim));
 pigment=mix(pigment,lemon,trim*smoothstep(.978,.99,rim));
 pigment=mix(pigment,vec3(.98,.93,.87),smoothstep(.89,.937,x));
 `,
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
