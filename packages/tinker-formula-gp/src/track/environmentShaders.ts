/**
 * Shaders and figure helpers for the crowd, flags and grass tufts.
 */
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { CROWD_COLS, CROWD_ROWS } from 'tinker-share/textures/sprites/crowd'

import type { FigurePose, TurfGradeOptions } from './environmentCommon'
import { Kit } from './environmentKit'
// ---- Shaders ----

export const CROWD_VERT = `
attribute vec2 aCell;
attribute vec3 aTint;
attribute float aPhase;
uniform float uTime;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  vUv = aCell + uv * vec2( ${(1 / CROWD_COLS).toFixed(6)}, ${(1 / CROWD_ROWS).toFixed(6)} );
  vTint = aTint;
  float t = uTime * 1.9 + aPhase * 6.2831;
  float jump = pow( max( sin( t ), 0.0 ), 3.0 );
  vec3 p = position;
  p.x += sin( uTime * 1.1 + aPhase * 12.0 ) * 0.04;
  vec4 world = instanceMatrix * vec4( p, 1.0 );
  world.y += jump * 0.15;
  vec4 mvPosition = modelViewMatrix * world;
  vShade = 0.66 + 0.34 * uv.y;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const CROWD_FRAG = `
uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  float a = ( t.a - 0.5 ) / max( fwidth( t.a ), 1e-5 ) + 0.5;
  if ( a < 0.5 ) discard;
  vec3 c = t.rgb * mix( vec3( 1.0 ), vTint, 0.6 );
  gl_FragColor = vec4( c * uLight * vShade, 1.0 );
  #include <fog_fragment>
}
`

/**
 * FLAGS ARE SHADED CLOTH, NOT A FLAT FILL. The old pair sampled the atlas and
 * multiplied by one constant, which put an unshaded, fully saturated rectangle
 * on the barrier in `wide`. The ripple already displaces the surface, so its
 * analytic derivative gives a real normal for nothing: `dz/dw` against the
 * flag's own width. That normal is keyed in VIEW space, deliberately —
 * `track/environment.js` has no handle on the sun, and a fixed world-space key
 * would be wrong at three of the nine shot times of day.
 */
export const FLAG_VERT = `
attribute float aPhase;
attribute float aCell;
uniform float uTime;
uniform float uWidth;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_vertex>
void main() {
  vUv = vec2( ( aCell + uv.x ) * 0.25, uv.y );
  vec3 p = position;
  float w = uv.x;
  float th = uTime * 6.0 + aPhase * 6.2831 + w * 7.0;
  p.z += sin( th ) * 0.30 * w * w;
  p.y += sin( uTime * 4.3 + aPhase * 3.1 + w * 5.0 ) * 0.10 * w;
  float dz = 0.30 * ( cos( th ) * 7.0 * w * w + sin( th ) * 2.0 * w );
  vec3 nLocal = normalize( vec3( -dz, 0.0, uWidth ) );
  vNrm = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * nLocal );
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const FLAG_FRAG = `
uniform sampler2D uMap;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vNrm;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  vec3 L = normalize( vec3( -0.42, 0.52, 0.74 ) );
  float nl = abs( dot( normalize( vNrm ), L ) );
  float shade = 0.56 + 0.44 * nl + 0.14 * pow( nl, 6.0 );
  shade *= 0.84 + 0.16 * smoothstep( 0.0, 0.22, vUv.y );
  gl_FragColor = vec4( t.rgb * uLight * shade, 1.0 );
  #include <fog_fragment>
}
`

/**
 * Instanced grass cards. The card SHRINKS with view distance instead of
 * fading: an alpha ramp on a discard-based material either pops or needs
 * sorting, whereas collapsing the quad toward its own root is free and
 * order-independent. `uFade = (start, end)` in metres.
 */
export const TUFT_VERT = `
attribute vec3 aTint;
attribute float aPhase;
attribute vec2 aWin;
uniform float uTime;
uniform vec2 uFade;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_vertex>
void main() {
  vUv = vec2( mix( aWin.x, aWin.y, uv.x ), uv.y );
  vec4 root = instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
  float dist = -( modelViewMatrix * root ).z;
  float keep = 1.0 - smoothstep( uFade.x, uFade.y, dist );
  vec3 p = position;
  float bend = uv.y * uv.y;
  float w = sin( uTime * 1.7 + aPhase * 6.2831 ) * 0.5 + sin( uTime * 3.3 + aPhase * 11.0 ) * 0.2;
  p.x += w * 0.16 * bend;
  p.z += w * 0.10 * bend;
  p *= keep;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
  vShade = 0.74 + 0.30 * uv.y;
  vTint = aTint;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const TUFT_FRAG = `
uniform sampler2D uMap;
uniform vec3 uLight;
uniform vec3 uTurf;
uniform vec3 uTurfDry;
varying vec2 vUv;
varying vec3 vTint;
varying float vShade;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D( uMap, vUv );
  if ( t.a < 0.42 ) discard;
  float bl = dot( t.rgb, vec3( 0.32, 0.55, 0.13 ) ) / 0.115;
  vec3 turf = mix( uTurf, uTurfDry, clamp( ( bl - 0.90 ) * 1.1, 0.0, 1.0 ) );
  gl_FragColor = vec4( turf * clamp( bl, 0.58, 1.20 ) * vTint * uLight * vShade, 1.0 );
  #include <fog_fragment>
}
`

export function breakTiling<T extends THREE.Material>(
  mat: T,
  macro = 0.173,
  low = 0.041,
  strength = 0.45,
): T {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      {
        vec3 macroC = texture2D( map, vMapUv * ${macro.toFixed(4)} ).rgb;
        float lowV = texture2D( map, vMapUv * ${low.toFixed(4)} ).g;
        diffuseColor.rgb = mix( diffuseColor.rgb, macroC, ${strength.toFixed(3)} );
        diffuseColor.rgb *= 0.80 + 0.44 * lowV;
      }`,
    )
  }
  mat.customProgramCacheKey = () => `env-tilebreak-${macro}-${low}`
  return mat
}

/**
 * Turf grade — the single most important thing in the whole trackside frame.
 *
 * The shared `grass()` generator bakes a saturated primary green. Real circuit
 * grass in sun is a *desaturated yellow-green*, and it is not one colour: it
 * runs from a cold shadowed olive in the sward to bleached straw on the crowns.
 * So this throws the baked albedo's *luminance* through a three-stop turf ramp
 * and keeps only its spatial detail.
 *
 * THE BLUE CHANNEL IS THE WHOLE ARGUMENT. The ramp used to run at B/G ≈ 0.50 in
 * sRGB and survived only because the sky IBL put the blue back; round 5 traded
 * IBL for key and the same albedo came out at B/G 0.36 and 64 % saturation —
 * fluorescent chartreuse. Measured, sunlit verge in `chase`: r4 (84,89,58)
 * s 34.7 -> r5 (93,101,38) s 62.5.
 *
 * A real diffuse turf albedo is about R 0.05 : G 0.10 : B 0.045 in LINEAR light,
 * which is B/G ≈ 0.67 once encoded to sRGB. Every stop of every ramp below
 * therefore sits at B/G 0.66-0.72. Do not "fix" a washed-out look by pulling
 * the blue back out; if the field reads flat, move `mid` DOWN in value.
 *
 * On top of that: mown stripes (reflectance differs by ~12 %), two octaves of
 * colour macro so a 400 m field is not one flat card, and an optional
 * darkening toward the barrier where the machine cannot reach.
 *
 *   stripe.x  metres per stripe (0 disables)
 *   stripe.y  0 = stripes run along UV.y (lateral bands), 1 = along UV.x
 */
export function turfGrade<T extends THREE.Material>(
  mat: T,
  o: TurfGradeOptions = {},
): T {
  const shadow = new THREE.Color(o.shadow ?? 0x37402a)
  const mid = new THREE.Color(o.mid ?? 0x636c49)
  const dry = new THREE.Color(o.dry ?? 0x9c9d78)
  const dirt = new THREE.Color(o.dirt ?? 0x6d5f45)
  const stripeM = o.stripeMetres ?? 0
  const stripeAxis = o.stripeAxis ?? 0
  const stripeAmt = o.stripeAmount ?? 0.11
  const uvPerMetre = o.uvPerMetre ?? 1 / 3
  const stripeWorld = !!o.stripeWorld
  const stripeAngle = o.stripeAngle ?? 0.0
  const macroA = o.macroA ?? 0.0135
  const macroB = o.macroB ?? 0.0018
  const parcelM = o.parcelMetres ?? 0
  const parcelAmt = o.parcelAmount ?? 0.0
  const fine = o.fine ?? 0.1
  const key = `turf-${o.key ?? 'a'}`

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTurfShadow = { value: shadow }
    shader.uniforms.uTurfMid = { value: mid }
    shader.uniforms.uTurfDry = { value: dry }
    shader.uniforms.uTurfDirt = { value: dirt }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTurfW;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n\tvTurfW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uTurfShadow;
uniform vec3 uTurfMid;
uniform vec3 uTurfDry;
uniform vec3 uTurfDirt;
varying vec3 vTurfW;
float turfHash( vec2 i ) {
  return fract( sin( dot( i, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
float turfNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  vec4 h = fract( sin( vec4(
    dot( i, vec2( 127.1, 311.7 ) ),
    dot( i + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ),
    dot( i + vec2( 0.0, 1.0 ), vec2( 127.1, 311.7 ) ),
    dot( i + vec2( 1.0, 1.0 ), vec2( 127.1, 311.7 ) ) ) ) * 43758.5453 );
  return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y );
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  // Spatial detail only — the baked hue is thrown away.
  float turfL = dot( diffuseColor.rgb, vec3( 0.32, 0.55, 0.13 ) );
  turfL = mix( turfL, dot( texture2D( map, vMapUv * 0.1730 ).rgb, vec3( 0.32, 0.55, 0.13 ) ), 0.42 );
  turfL *= 0.80 + 0.40 * dot( texture2D( map, vMapUv * 0.0410 ).rgb, vec3( 0.32, 0.55, 0.13 ) ) * 3.0;
  float t = clamp( 0.5 + ( turfL - 0.092 ) * 4.6, 0.0, 1.0 );
  vec3 turf = t < 0.5
    ? mix( uTurfShadow, uTurfMid, t * 2.0 )
    : mix( uTurfMid, uTurfDry, ( t - 0.5 ) * 2.0 );

  float m1 = turfNoise( vTurfW.xz * ${macroA.toFixed(5)} );
  float m2 = turfNoise( vTurfW.xz * ${macroB.toFixed(5)} + 31.7 );
  float m3 = turfNoise( vTurfW.xz * 0.115 + 7.3 );
  float mm = clamp( m1 * 0.58 + m2 * 0.42, 0.0, 1.0 );
  turf = mix( turf, uTurfDry, smoothstep( 0.54, 0.96, mm ) * 0.72 );
  turf = mix( turf, uTurfShadow, smoothstep( 0.46, 0.06, mm ) * 0.58 );
  turf *= 0.88 + 0.24 * m3;
  // Tuft-scale value break (0.6 m and 2 m), which keeps the ground from going
  float turfFar = 1.0 - smoothstep( 130.0, 260.0, length( vTurfW - cameraPosition ) );
  vec2 fr = vec2( vTurfW.x * 0.802 - vTurfW.z * 0.597, vTurfW.x * 0.597 + vTurfW.z * 0.802 );
  float f1 = turfNoise( fr * 1.70 + 4.1 );
  float f2 = turfNoise( fr.yx * 0.52 + 19.3 );
  turf *= 1.0 + ${fine.toFixed(3)} * ( f1 - 0.5 ) * 2.0 + ${(fine * 0.8).toFixed(3)} * ( f2 - 0.5 ) * 2.0;
${
  parcelM > 0
    ? `
  {
    vec2 pq = vTurfW.xz / ${parcelM.toFixed(2)};
    vec2 pi = floor( pq );
    float ph = turfHash( pi );
    float ph2 = turfHash( pi + 71.3 );
    float ph3 = turfHash( pi * 1.37 + 11.9 );
    vec2 pf = abs( fract( pq ) - 0.5 );
    float edgeSoft = smoothstep( 0.50, 0.36, max( pf.x, pf.y ) );
    float amt = ${parcelAmt.toFixed(3)} * mix( 0.55, 1.0, edgeSoft );
    float plough = smoothstep( 0.70, 0.97, ph2 );
    turf = mix( turf, uTurfDry, amt * smoothstep( 0.38, 1.0, ph ) );
    turf = mix( turf, uTurfDirt, amt * plough * 0.95 );
    turf *= 1.0 + amt * ( ph2 - 0.5 ) * 0.50;
    float pang = ph3 * 3.14159;
    float ppitch = mix( 4.6, 9.0, ph );
    float cord = sin( dot( vTurfW.xz, vec2( cos( pang ), sin( pang ) ) ) * 6.28318 / ppitch );
    turf *= 1.0 + amt * mix( 0.052, 0.105, plough ) * cord * turfFar;
    float hedge = smoothstep( 0.4885, 0.4990, max( pf.x, pf.y ) );
    turf = mix( turf, uTurfShadow * 0.66, hedge * 0.80 );
    float bh = turfNoise( vTurfW.xz * ${(1 / (parcelM * 4.2)).toFixed(7)} + 5.7 );
    turf *= 0.90 + 0.22 * bh;
  }
`
    : ''
}
  diffuseColor.rgb = turf;
${
  stripeM > 0
    ? `
  float sAxis = ${
    stripeWorld
      ? `dot( vTurfW.xz, vec2( ${Math.cos(stripeAngle).toFixed(5)}, ${Math.sin(stripeAngle).toFixed(5)} ) )`
      : `${stripeAxis ? 'vMapUv.x' : 'vMapUv.y'} / ${uvPerMetre.toFixed(6)}`
  };
  float sp = sin( sAxis * ${(Math.PI / stripeM).toFixed(6)} );
  float lit = sign( sp ) * pow( abs( sp ), 0.42 );
  diffuseColor.rgb *= 1.0 + lit * ${stripeAmt.toFixed(3)} * ${stripeWorld ? 'turfFar' : '1.0'};
`
    : ''
}
}`,
      )
  }
  mat.customProgramCacheKey = () => key
  return mat
}

export function spriteMaterial(
  map: THREE.Texture,
  uTime: { value: number },
  light = 1.18,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign({}, THREE.UniformsLib.fog, {
      uMap: { value: map },
      uLight: { value: new THREE.Color(light, light * 0.98, light * 0.94) },
      uTime,
    }),
    vertexShader: CROWD_VERT,
    fragmentShader: CROWD_FRAG,
    side: THREE.DoubleSide,
    fog: true,
  })
}

/**
 * TRACKSIDE PEOPLE — real geometry, not paper.
 *
 * These used to be camera-facing quads carrying one flat saturated fill each,
 * which at the 40 m of the `grid` shot read exactly as cut-outs standing on
 * the tarmac. A pit crew is the closest human reference in the frame and it has
 * to have a head, arms, legs and internal shading.
 *
 * ~430 triangles, one InstancedMesh per pose. `mask = 1` marks the overall —
 * the parts the per-instance team colour tints; skin, gloves and boots stay
 * where they are painted. Sleeves and legs sit 12–22 % darker than the chest.
 *
 * `pose`: 0 standing, 1 crouched over a wheel gun, 2 arms raised.
 */
export const SKIN_TONES = [0xc59a74, 0x9a6a45, 0xe0b491, 0x74492c, 0xb07f55]
export const FIGURE_POSES = 9
export function figureGeometry(pose: number): THREE.BufferGeometry {
  return assets.geometry(`env/figure-${pose}`, () => {
    const k = new Kit(1.1)
    // those parts is a shade multiplier only. `mask 1` is the overall.
    const MKIT = 1,
      MSKIN = 2
    const dark = 0x1a1c20
    const limb = (
      x: number,
      a: number[],
      b: number[],
      r0: number,
      r1: number,
      colour: number,
      mask: number,
    ): void => {
      const dy = b[0] - a[0],
        dz = b[1] - a[1]
      const len = Math.max(0.02, Math.hypot(dy, dz))
      k.cyl(r0, len, 5, {
        x,
        y: (a[0] + b[0]) / 2,
        z: (a[1] + b[1]) / 2,
        rx: Math.atan2(dz, dy),
        r2: r1,
        colour,
        mask,
      })
    }
    const J: FigurePose = [
      {
        ankle: [0.075, 0.02],
        knee: [0.49, 0.03],
        hip: [0.92, 0.0],
        sh: [1.5, -0.02],
        elbow: [1.2, 0.04],
        wrist: [0.93, 0.11],
        foot: 0.035,
      },
      {
        ankle: [0.075, 0.06],
        knee: [0.5, 0.3],
        hip: [0.62, -0.06],
        sh: [1.14, 0.16],
        elbow: [0.94, 0.42],
        wrist: [0.72, 0.58],
        foot: 0.035,
      },
      {
        ankle: [0.075, 0.02],
        knee: [0.49, 0.03],
        hip: [0.92, 0.0],
        sh: [1.5, -0.02],
        elbow: [1.74, 0.1],
        wrist: [1.99, 0.04],
        foot: 0.035,
      },
      {
        ankle: [0.075, -0.3],
        knee: [0.47, -0.14],
        hip: [0.9, 0.02],
        sh: [1.48, -0.06],
        elbow: [1.19, -0.2],
        wrist: [0.96, -0.34],
        foot: 0.035,
        split: [0.3, -0.26],
        armSplit: [-0.34, 0.3],
      },
      {
        ankle: [0.075, 0.02],
        knee: [0.49, 0.05],
        hip: [0.92, 0.02],
        sh: [1.5, -0.04],
        elbow: [1.24, 0.2],
        wrist: [1.19, -0.02],
        foot: 0.035,
        lean: 0.06,
      },
      {
        ankle: [0.075, 0.1],
        knee: [0.3, -0.16],
        hip: [0.6, 0.1],
        sh: [1.16, 0.02],
        elbow: [0.96, 0.24],
        wrist: [0.86, 0.5],
        foot: 0.035,
        split: [0.0, -0.3],
      },
      {
        ankle: [0.075, 0.02],
        knee: [0.49, -0.02],
        hip: [0.92, -0.04],
        sh: [1.5, 0.04],
        elbow: [1.2, -0.14],
        wrist: [0.99, 0.02],
        foot: 0.035,
        lean: 0.05,
        armSplit: [-0.05, -0.05],
      },
      {
        ankle: [0.075, 0.02],
        knee: [0.49, 0.03],
        hip: [0.92, 0.0],
        sh: [1.5, -0.02],
        elbow: [1.19, 0.06],
        wrist: [0.95, 0.1],
        foot: 0.035,
        armY: [0, 0.38],
        armSplit: [0.02, -0.14],
      },
      {
        ankle: [0.075, -0.12],
        knee: [0.47, -0.02],
        hip: [0.88, 0.06],
        sh: [1.42, 0.2],
        elbow: [1.14, 0.36],
        wrist: [0.99, 0.52],
        foot: 0.035,
        split: [0.16, -0.14],
      },
    ][pose]
    const split = J.split ?? [0, 0]
    const armSplit = J.armSplit ?? [0, 0]
    const armY = J.armY ?? [0, 0]
    for (let li = 0; li < 2; li++) {
      const sx = li ? 1 : -1
      const lx = sx * 0.115
      const dz = split[li]
      const ank = [J.ankle[0], J.ankle[1] + dz]
      const kne = [J.knee[0], J.knee[1] + dz * 0.55]
      k.box(0.115, 0.075, 0.28, {
        x: lx,
        y: J.foot,
        z: ank[1] + 0.06,
        colour: dark,
      })
      limb(lx, ank, kne, 0.062, 0.055, 0xffffff, MKIT)
      limb(lx, kne, J.hip, 0.08, 0.07, 0xe2e2e2, MKIT)
    }
    k.box(0.325, 0.2, 0.215, {
      y: J.hip[0] + 0.04,
      z: J.hip[1],
      colour: 0xd2d2d2,
      mask: MKIT,
    })
    limb(
      0,
      [J.hip[0] + 0.06, J.hip[1]],
      [J.sh[0] - 0.02, J.sh[1]],
      0.19,
      0.205,
      0xffffff,
      MKIT,
    )
    const shLean = Math.atan2(J.sh[1] - J.hip[1], J.sh[0] - J.hip[0])
    k.box(0.44, 0.15, 0.24, {
      y: J.sh[0],
      z: J.sh[1],
      rx: shLean,
      colour: 0xf2f2f2,
      mask: MKIT,
    })
    const hy = J.sh[0] + 0.2,
      hz = J.sh[1] + Math.sin(shLean) * 0.2
    limb(
      0,
      [J.sh[0] + 0.03, J.sh[1]],
      [J.sh[0] + 0.11, J.sh[1] + 0.01],
      0.052,
      0.052,
      0xd0d0d0,
      MSKIN,
    )
    k.sph(0.105, 7, {
      y: hy,
      z: hz - 0.01,
      scale: [1, 1.12, 1.05],
      colour: 0xffffff,
      mask: MSKIN,
    })
    k.sph(0.108, 7, {
      y: hy + 0.035,
      z: hz - 0.01,
      scale: [1, 0.62, 1.02],
      colour: 0xffffff,
      mask: MKIT,
    })
    k.box(0.17, 0.024, 0.1, {
      y: hy + 0.025,
      z: hz + 0.11,
      colour: 0xe8e8e8,
      mask: MKIT,
    })
    for (let ai = 0; ai < 2; ai++) {
      const sx = ai ? 1 : -1
      const ax = sx * 0.225
      const dz = armSplit[ai]
      const dy = armY[ai]
      const elb = [J.elbow[0] + dy * 0.55, J.elbow[1] + dz]
      const wri = [J.wrist[0] + dy, J.wrist[1] + dz * 1.25]
      limb(ax, J.sh, elb, 0.054, 0.047, 0xe6e6e6, MKIT)
      limb(ax, elb, wri, 0.047, 0.042, 0xdadada, MKIT)
      const gy = wri[0] + (wri[0] - elb[0]) * 0.2
      const gz = wri[1] + (wri[1] - elb[1]) * 0.2
      k.box(0.078, 0.115, 0.078, { x: ax, y: gy, z: gz, colour: dark })
    }
    return k.build()
  })
}

export function figureMaterial() {
  return assets.material('env/figureMat', () => {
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
        // its kit hue instead of turning into a white silhouette.
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vApexFill * diffuseColor.rgb;',
        )
    }
    m.customProgramCacheKey = () => 'apex-figure-kit-fill'
    return m
  })
}
