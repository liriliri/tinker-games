import * as THREE from 'three'

// -- Aerial perspective — global fog chunk replacement --

/** Live uniforms shared by EVERY lit material. Injected into `THREE.ShaderLib[*].uniforms` as Float32Arrays, which `UniformsUtils.clone` assigns by reference (it deep-copies only Colors/Vectors), so one write per frame updates the scene. */
interface AerialUniforms {
  sunDir: Float32Array
  zenith: Float32Array
  horizon: Float32Array
  sunHaze: Float32Array
  params: Float32Array
}

export const aerialUniforms: AerialUniforms = {
  sunDir: new Float32Array([0, 1, 0]),
  zenith: new Float32Array([0.12, 0.2, 0.38]),
  horizon: new Float32Array([0.5, 0.6, 0.75]),
  sunHaze: new Float32Array([1.0, 0.8, 0.6]),
  params: new Float32Array([1.0, 900, 0.0]), // strength, height scale, mieBoost
}

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  uniform vec3  apexAerialSunDir;
  uniform vec3  apexAerialZenith;
  uniform vec3  apexAerialHorizon;
  uniform vec3  apexAerialSunHaze;
  uniform vec3  apexAerialParams;
#endif
`

// Reconstructed from `mvPosition` rather than `transformed` so it works for
// every shader that includes this chunk; viewMatrix's rotation is orthonormal,
// so world = Rᵀ·view + cameraPosition exactly.
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorldPos = transpose( mat3( viewMatrix ) ) * mvPosition.xyz + cameraPosition;
#endif
`

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorldPos;
#endif
`

/** Directional aerial perspective. Instead of one flat fog colour we integrate an exponential-with-altitude air density along the view ray and tint the in-scattered light by where the ray looks: cool overhead, pale at the horizon. */
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
#ifdef FOG_EXP2
  {
    vec3 apexRay = vFogWorldPos - cameraPosition;
    float apexDist = max( length( apexRay ), 1e-4 );
    vec3 apexDir = apexRay / apexDist;

    // Integrate an exponential density profile in metres of sea-level air.
    float apexH = apexAerialParams.y;
    float apexY0 = max( cameraPosition.y, -50.0 );
    float apexDy = apexDir.y;
    float apexAir;
    if ( abs( apexDy ) < 1e-4 ) {
      apexAir = apexDist * exp( -apexY0 / apexH );
    } else {
      apexAir = ( apexH / apexDy ) * ( exp( -apexY0 / apexH ) - exp( -( apexY0 + apexDy * apexDist ) / apexH ) );
    }
    apexAir = max( apexAir, 0.0 );

    float apexAmount = 1.0 - exp( -apexAir * fogDensity * apexAerialParams.x );

    float apexMu = dot( apexDir, apexAerialSunDir );
    float apexG = 0.72;
    float apexPhase = ( 1.0 - apexG * apexG ) / pow( max( 1.0 + apexG * apexG - 2.0 * apexG * apexMu, 1e-4 ), 1.5 );
    float apexUp = clamp( apexDir.y * 1.8 + 0.12, 0.0, 1.0 );

    vec3 apexScatter = mix( apexAerialHorizon, apexAerialZenith, apexUp );
    apexScatter += apexAerialSunHaze * apexPhase * apexAerialParams.z;

    // The sky probes supply absolute scatter radiance; fog color would tint it twice.
    gl_FragColor.rgb = mix( gl_FragColor.rgb, apexScatter, apexAmount );
  }
#else
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) );
#endif
#endif
`

let aerialInstalled = false

/** Patch three's fog chunks once, before any program is compiled. */
export function installAerialPerspective(): void {
  if (aerialInstalled) return
  aerialInstalled = true

  THREE.ShaderChunk.fog_pars_fragment = FOG_PARS_FRAGMENT
  THREE.ShaderChunk.fog_pars_vertex = FOG_PARS_VERTEX
  THREE.ShaderChunk.fog_vertex = FOG_VERTEX
  THREE.ShaderChunk.fog_fragment = FOG_FRAGMENT

  const extra = {
    apexAerialSunDir: { value: aerialUniforms.sunDir },
    apexAerialZenith: { value: aerialUniforms.zenith },
    apexAerialHorizon: { value: aerialUniforms.horizon },
    apexAerialSunHaze: { value: aerialUniforms.sunHaze },
    apexAerialParams: { value: aerialUniforms.params },
  }
  for (const name of Object.keys(THREE.ShaderLib)) {
    const lib = THREE.ShaderLib[name]
    if (!lib || !lib.uniforms || !lib.uniforms.fogColor) continue
    Object.assign(lib.uniforms, extra)
  }
}
