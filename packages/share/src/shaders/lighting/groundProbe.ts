import { clamp } from '../../lib/math'
import { defineShader, glslAndTsl } from '../defineShader'
import shaders from './shaders'
import * as THREE from 'three'

/** Blends between synthetic sky-only horizon reconstruction (0) and real 3D circuit PMREM probes (1). */
export const sceneProbeStrength = { value: 0 }

export function setSceneProbeStrength(strength: number): void {
  sceneProbeStrength.value = clamp(strength, 0, 1)
}

const GROUND_PROBE = /* glsl */ `
uniform vec3 apexEnvGain;
uniform vec4 apexGround;
uniform vec3 apexSkyCurve;
uniform float apexSceneProbe;

vec3 apexSkyContrast( const in vec3 rad, const in vec3 avg ) {
  vec3 e = max( vec3( 0.0 ), ( rad - avg * apexSkyCurve.x ) * apexSkyCurve.y );
  float k = smoothstep( apexSkyCurve.z, apexSkyCurve.z * 2.5, dot( rad, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  return mix( e, rad, k );
}

vec3 apexGroundProbe( const in vec3 rawSky, const in vec3 skyAvg, const in vec3 dir, const in float rough ) {
  vec3 skyRad = apexSkyContrast( rawSky, skyAvg );
  // Rough surfaces soften the horizon.
  float soft = 0.014 + rough * rough * 1.35;

  // Blend in synthetic ground radiance below the horizon when no 3D probe is present.
  float below = smoothstep( -soft, soft, -dir.y );
  vec3 syntheticEnv = mix( skyRad, skyAvg * apexGround.rgb, below );

  // Darken a narrow band just above the horizon for synthetic sky-only maps.
  float band = exp2( -pow2( ( dir.y - 0.015 ) / max( 0.075, soft ) ) );
  syntheticEnv = mix( syntheticEnv, skyAvg * apexGround.a, band * 0.72 );

  // Real 3D trackside probes already contain grandstands, bridges, trees, kerbs & tarmac;
  // only apply gentle chassis self-occlusion directly beneath the car's own floorpan.
  float underCar = smoothstep( -0.28 - rough * 0.35, -0.88, dir.y );
  vec3 realProbeEnv = mix( rawSky * 0.94, skyAvg * apexGround.rgb * 0.68, underCar * 0.68 );

#ifdef GROUND_PROBE_DEBUG
  return vec3( below, band * 0.72, max( 0.0, 1.0 - below - band * 0.72 ) ) * 0.5;
#endif
  return mix( syntheticEnv, realProbeEnv, apexSceneProbe );
}
`

const ENV_PARS =
  GROUND_PROBE +
  THREE.ShaderChunk.envmap_physical_pars_fragment
    .replace(
      'return PI * envMapColor.rgb * envMapIntensity;',
      'return PI * envMapColor.rgb * envMapIntensity * apexEnvGain.x;',
    )
    .replace(
      'return envMapColor.rgb * envMapIntensity;',
      'vec3 apexSkyAvg = textureCubeUV( envMap, vec3( 0.0, 1.0, 0.0 ), 1.0 ).rgb * envMapIntensity;\n' +
        '\t\t\tvec3 apexRad = apexGroundProbe( envMapColor.rgb * envMapIntensity, apexSkyAvg, reflectVec, roughness );\n' +
        '\t\t\tfloat apexDesat = mix( apexEnvGain.z, apexEnvGain.z * 0.28, apexSceneProbe );\n' +
        // Desaturate synthetic reflections more than real baked 3D trackside reflections.
        '\t\t\treturn mix( apexRad, vec3( dot( apexRad, vec3( 0.2126, 0.7152, 0.0722 ) ) ), apexDesat ) * apexEnvGain.y;',
    )

/** Patch the physical environment chunk with a roughness-dependent horizon. */
function apply(
  material: THREE.Material,
  gain: THREE.Vector3,
  ground: THREE.IUniform<THREE.Vector4>,
  skyCurve: THREE.IUniform<THREE.Vector3>,
  debug = false,
) {
  // A clone can already have a probe. Replace it before adding wheel patches.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.apexEnvGain = { value: gain }
    shader.uniforms.apexGround = ground
    shader.uniforms.apexSkyCurve = skyCurve
    shader.uniforms.apexSceneProbe = sceneProbeStrength
    shader.fragmentShader =
      (debug ? '#define GROUND_PROBE_DEBUG\n' : '') +
      shader.fragmentShader.replace(
        '#include <envmap_physical_pars_fragment>',
        ENV_PARS,
      )
  }
  material.customProgramCacheKey = () =>
    debug ? 'apexEnvGain-debug' : 'apexEnvGain'
}

export const groundProbe = defineShader({
  ...shaders.groundProbe,
  previewRenderers: glslAndTsl,
  apply,
})

export default shaders.groundProbe
