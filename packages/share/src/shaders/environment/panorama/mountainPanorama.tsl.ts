import type * as THREE from 'three'
import {
  Discard,
  Fn,
  If,
  atan,
  cos,
  dFdx,
  dFdy,
  float,
  fract,
  max,
  mix,
  normalize,
  positionLocal,
  sin,
  smoothstep,
  sqrt,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

const MIN_Y = -0.02
const MAX_Y = 0.11
const TAU = 6.28318530718

/** The bake quad's direction: azimuth across, elevation up a narrow band. */
export function bakeDirection() {
  const uv = positionLocal.xy.mul(0.5).add(0.5)
  const az = uv.x.sub(0.5).mul(TAU)
  const y = mix(MIN_Y, MAX_Y, uv.y)
  const r = sqrt(max(0.0, float(1.0).sub(y.mul(y))))
  // Keep interpolated azimuth independent of elevation.
  return vec3(sin(az), y.div(r), cos(az).negate())
}

/** One panorama lookup per pixel, with wrap-safe gradients across the 360° seam. */
export function displayColor(pano: THREE.Texture) {
  // `If` needs an open stack, so the lookup is a function node of its own.
  return Fn(() => {
    const dir = normalize(varying(positionLocal, 'vDir')).toVar()
    const az = atan(dir.x, dir.z.negate())
    const u = fract(az.div(TAU).add(0.5))
    // A WebGPURenderer target keeps the top of the image in row 0 on both
    // backends, so the lookup flips v against the bake's elevation ramp.
    const v = float(1.0).sub(dir.y.sub(MIN_Y).div(MAX_Y - MIN_Y))
    // Compute derivatives in uniform control flow before any discard, and wrap
    // horizontal gradients so the 360° seam stays invisible.
    const uv = vec2(u, v).toVar()
    const dx = dFdx(uv).toVar()
    const dy = dFdy(uv).toVar()
    const gradX = vec2(fract(dx.x.add(0.5)).sub(0.5), dx.y)
    const gradY = vec2(fract(dy.x.add(0.5)).sub(0.5), dy.y)
    If(dir.y.greaterThan(MAX_Y).or(dir.y.lessThan(MIN_Y)), () => {
      Discard()
    })
    const tex = texture(pano, uv).grad(gradX, gradY).toVar()
    If(tex.a.lessThan(0.01), () => {
      Discard()
    })
    const edge = smoothstep(0.08, 0.88, tex.a)
    return vec4(tex.rgb.div(max(tex.a, 0.05)), edge)
  })()
}
