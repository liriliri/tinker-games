import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import { chainCompile } from '../../lib/shaders/chainCompile'
import * as THREE from 'three'
export interface TurfGradeOptions {
  shadow?: THREE.ColorRepresentation
  mid?: THREE.ColorRepresentation
  dry?: THREE.ColorRepresentation
  dirt?: THREE.ColorRepresentation
  stripeMetres?: number
  stripeAxis?: number
  stripeAmount?: number
  uvPerMetre?: number
  stripeWorld?: boolean
  stripeAngle?: number
  macroA?: number
  macroB?: number
  parcelMetres?: number
  parcelAmount?: number
  fine?: number
  albedoRetention?: number
  groundPatchAmount?: number
  stochasticTiling?: boolean
  key?: string
}
// Triangle-grid offset blending, adapted for a single tile without a histogram LUT.
const STOCHASTIC_TURF = `
vec2 turfTileOffset(vec2 cell) {
  return fract(sin(vec2(dot(cell, vec2(127.1, 311.7)),
                       dot(cell, vec2(269.5, 183.3)))) * 43758.5453);
}
vec4 sampleTurfTile(sampler2D tile, vec2 uv) {
  vec2 grid = mat2(1.0, 0.0, -0.577350, 1.154701) * uv * 1.45;
  vec2 cell = floor(grid);
  vec2 f = fract(grid);
  float third = 1.0 - f.x - f.y;
  bool upper = third < 0.0;
  vec2 corner = cell + (upper ? vec2(1.0) : vec2(0.0));
  vec3 weights = upper ? vec3(-third, 1.0 - f.y, 1.0 - f.x)
                       : vec3(third, f.x, f.y);
  weights *= weights;
  weights /= dot(weights, vec3(1.0));
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  return weights.x * textureGrad(tile, uv + turfTileOffset(corner), dx, dy)
       + weights.y * textureGrad(tile, uv + turfTileOffset(cell + vec2(1.0, 0.0)), dx, dy)
       + weights.z * textureGrad(tile, uv + turfTileOffset(cell + vec2(0.0, 1.0)), dx, dy);
}
`

/**
 * Turf grade — the single most important thing in the whole trackside frame.
 *
 * The baked albedo's luminance drives a three-stop turf ramp, with optional
 * blending of the original albedo.
 *
 * THE BLUE CHANNEL IS THE WHOLE ARGUMENT. Every stop of every ramp sits at
 * B/G 0.66-0.72, because a real diffuse turf albedo (R 0.05 : G 0.10 : B 0.045
 * linear) is B/G ≈ 0.67 once encoded to sRGB. Do not "fix" a washed-out look by
 * pulling the blue back out; if the field reads flat, move `mid` DOWN in value.
 *
 *   stripe.x  metres per stripe (0 disables)
 *   stripe.y  0 = stripes run along UV.y (lateral bands), 1 = along UV.x
 */
function apply<T extends THREE.Material>(mat: T, o: TurfGradeOptions = {}): T {
  mat.userData.turfGradeOptions = { ...o }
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
  const albedoRetention = THREE.MathUtils.clamp(o.albedoRetention ?? 0, 0, 1)
  const stochastic = o.stochasticTiling ?? false
  const groundPatches = THREE.MathUtils.clamp(o.groundPatchAmount ?? 0, 0, 1)
  const key = `turf-${o.key ?? 'a'}-${albedoRetention}-${stochastic}-${groundPatches}`

  chainCompile(mat, key, (shader) => {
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
${stochastic ? STOCHASTIC_TURF : ''}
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
        `${stochastic ? 'vec4 turfTileColor = sampleTurfTile(map, vMapUv); diffuseColor *= turfTileColor;' : '#include <map_fragment>'}
{
  float turfL = dot( diffuseColor.rgb, vec3( 0.32, 0.55, 0.13 ) );
  ${
    stochastic
      ? ''
      : `
  turfL = mix( turfL, dot( texture2D( map, vMapUv * 0.1730 ).rgb, vec3( 0.32, 0.55, 0.13 ) ), 0.42 );
  turfL *= 0.80 + 0.40 * dot( texture2D( map, vMapUv * 0.0410 ).rgb, vec3( 0.32, 0.55, 0.13 ) ) * 3.0;`
  }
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
  // Tuft-scale value break (0.6 m and 2 m) keeps the ground from going flat.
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
  diffuseColor.rgb = mix( turf, diffuseColor.rgb, ${albedoRetention.toFixed(3)} );
${
  groundPatches > 0
    ? `
  // Reuse the world-space noise so dry turf and exposed soil line up
  // across meshes and break up without another texture sample.
  float patchFade = 1.0 - smoothstep( 85.0, 220.0, length( vTurfW - cameraPosition ) );
  float patchField = m3 * 0.54 + f2 * 0.29 + f1 * 0.17;
  float thinning = smoothstep( 0.49, 0.77, patchField );
  vec3 worldUpInView = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
  float slope = 1.0 - abs( dot( normalize( vNormal ), worldUpInView ) );
  float exposed = smoothstep( 0.025, 0.21, slope + (patchField - 0.5) * 0.10 );
  float patchGrain = 0.87 + 0.26 * f1;
  vec3 patchColor = mix( uTurfDry, uTurfDirt, exposed ) * patchGrain;
  diffuseColor.rgb = mix( diffuseColor.rgb, patchColor,
    ${groundPatches.toFixed(3)} * patchFade * thinning );
`
    : ''
}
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
    if (stochastic) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        THREE.ShaderChunk.normal_fragment_maps.replace(
          'vec3 mapN = texture2D( normalMap, vNormalMapUv )',
          'vec3 mapN = sampleTurfTile( normalMap, vNormalMapUv )',
        ) + '\n// TURF_NORMAL_MAPPED',
      )
    }
  })
  return mat
}

export const turfGrade = defineShader({
  ...shaders.turfGrade,
  previewRenderers: glslAndTsl,
  apply,
})
export default shaders.turfGrade
