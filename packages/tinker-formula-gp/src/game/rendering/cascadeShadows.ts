/** Cascaded shadow map patch for three lighting chunks; importing this module installs it, so it must load before the first shader compile. */

import * as THREE from 'three'
import {
  CSMShader,
  type CSMShader as CSMShaderChunks,
} from 'three/addons/csm/CSMShader.js'
import getUrlParam from 'licia/getUrlParam'

// @types/three declares CSMShader as an interface only, while the addon exports the runtime chunk object.
declare module 'three/addons/csm/CSMShader.js' {
  export const CSMShader: CSMShaderChunks
}

export const CASCADES = 4

/** View depth in metres the cascade ladder spans; baked into the shader as `CSM_SHADOW_FAR`, so CPU splits MUST normalise by it. */
export const CASCADE_FAR = 260

/** Hard ceiling on the normal offset, metres — an F1 floor sits ~40 mm off the tarmac. */
export const MAX_NORMAL_BIAS = 0.05

// Metres of light-space headroom before each cascade box so casters above it still shadow it.
export const CASTER_HEADROOM = 150

// `UniformsUtils.clone` shares non-Color/Vector values by reference, so every material sees this Float32Array.
export const cascadeBreaks = new Float32Array(CASCADES * 2)

let csmInstalled = false

// `?csmdbg=1..9` selects debug views; mode 2 misleads, and modes 3+ require `?fx=0`.
const CSM_DEBUG = (() => {
  if (typeof location === 'undefined') return 0
  const v = getUrlParam('csmdbg')
  return v ? parseInt(v, 10) : 0
})()

const SHADOW_CALL =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;'

/** Patch three's lighting chunks for CSM. Must run before the first compile. */
function installCascadeShadows() {
  if (csmInstalled) return
  csmInstalled = true

  const defines =
    `#define USE_CSM\n` +
    `#define CSM_CASCADES ${CASCADES}\n` +
    `#define CSM_FADE\n` +
    `#define CSM_SHADOW_FAR ${CASCADE_FAR.toFixed(1)}\n`

  THREE.ShaderChunk.lights_pars_begin = defines + CSMShader.lights_pars_begin

  // Three's CSM normalises view depth with per-material cameraNear/shadowFar uniforms; a compile-time constant avoids pushing them.
  let frag = CSMShader.lights_fragment_begin.replace(
    'float linearDepth = (vViewPosition.z) / (shadowFar - cameraNear);',
    'float linearDepth = ( vViewPosition.z ) / CSM_SHADOW_FAR;',
  )

  // Rain uses several short-range floodlights. Outside their radius the
  // incoming light is already zero, so the material BRDF has no contribution.
  frag = frag.replace(
    /(#if \( NUM_POINT_LIGHTS > 0 \)[\s\S]*?)(RE_Direct\( directLight[^;]*;)/,
    '$1if ( directLight.visible ) $2',
  )

  if (CSM_DEBUG) {
    if (frag.indexOf(SHADOW_CALL) < 0)
      console.warn('lighting: CSM debug patch missed the shadow call')
    const RAW =
      'float csmDbg = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n'
    let dbg: string | null
    if (CSM_DEBUG === 1) {
      dbg =
        'directLight.color = 3.0 * vec3( UNROLLED_LOOP_INDEX == 0 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0, UNROLLED_LOOP_INDEX == 1 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0, UNROLLED_LOOP_INDEX == 2 || UNROLLED_LOOP_INDEX == 3 ? 1.0 : 0.0 );'
    } else if (CSM_DEBUG === 2) {
      dbg = RAW + 'directLight.color = 3.0 * vec3( csmDbg, 0.0, 1.0 - csmDbg );'
    } else if (CSM_DEBUG === 3) {
      dbg = RAW + 'apexCsmDbg = vec3( csmDbg, 0.0, 1.0 - csmDbg );'
    } else if (CSM_DEBUG === 4) {
      dbg =
        RAW +
        'apexCsmDbg = clamp( vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w, 0.0, 1.0 );'
    } else if (CSM_DEBUG === 5) {
      // LessEqualCompare: a probe depth of 0.9999 passes only where the map is still at its cleared far value.
      dbg =
        RAW +
        'vec3 csmC = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w;\n' +
        'apexCsmDbg = vec3( texture( directionalShadowMap[ i ], vec3( csmC.xy, 0.9999 ) ) );'
    } else {
      // 6-9 read out what the PRODUCTION shader did, not a substitute for it.
      dbg = null
    }
    if (dbg !== null) frag = frag.split(SHADOW_CALL).join(dbg)

    if (CSM_DEBUG === 8) {
      const MIX =
        'directLight.color = mix( prevColor, directLight.color, shouldFadeLastCascade ? ratio : 1.0 );'
      if (frag.indexOf(MIX) < 0)
        console.warn('lighting: csmdbg=8 missed the fade mix')
      frag = frag
        .split(MIX)
        .join(
          MIX +
            '\napexCsmDbg = directLight.color / max( prevColor, vec3( 1e-4 ) );',
        )
    }
    if (CSM_DEBUG === 9) {
      const BR = 'float blendRatio = shouldBlend ? ratio : 1.0;'
      if (frag.indexOf(BR) < 0)
        console.warn('lighting: csmdbg=9 missed the blend ratio')
      frag = frag.split(BR).join(BR + '\napexCsmDbg = vec3( blendRatio );')
    }

    if (CSM_DEBUG >= 3) {
      // `apexCsmDbg` must exist for every shader, lit or not; `common` is the only chunk they all include (it breaks the PMREM sky's MeshBasicMaterial).
      THREE.ShaderChunk.common =
        'vec3 apexCsmDbg = vec3( 0.0 );\n' + THREE.ShaderChunk.common
      const src =
        CSM_DEBUG === 6
          ? 'reflectedLight.directDiffuse * 3.0'
          : CSM_DEBUG === 7
            ? 'reflectedLight.indirectDiffuse * 3.0'
            : 'apexCsmDbg'
      THREE.ShaderChunk.dithering_fragment += `\n#ifdef RE_Direct\ngl_FragColor = vec4( ${src}, 1.0 );\n#endif\n`
    }
  }

  // Fade the live map before it is combined with the world-space static cache.
  // View depth keeps both sides of a cascade boundary at the same strength.
  THREE.ShaderChunk.lights_fragment_begin = frag.replaceAll(
    SHADOW_CALL,
    SHADOW_CALL.replace(
      'directionalLightShadow.shadowIntensity,',
      'directionalLightShadow.shadowIntensity * (1.0 - smoothstep(42.0, 150.0, vViewPosition.z)),',
    ),
  )

  for (const name of Object.keys(THREE.ShaderLib)) {
    const lib = THREE.ShaderLib[name]
    if (!lib || !lib.uniforms || !lib.uniforms.ambientLightColor) continue
    lib.uniforms.CSM_cascades = { value: cascadeBreaks }
  }
}

installCascadeShadows()
