import { defineShader } from '../defineShader'
import shaders from './shaders'
import * as THREE from 'three'

const GROUND_PROBE = /* glsl */ `
uniform vec3 apexEnvGain;
uniform vec4 apexGround;
uniform vec3 apexSkyCurve;

vec3 apexSkyContrast( const in vec3 rad, const in vec3 avg ) {
  vec3 e = max( vec3( 0.0 ), ( rad - avg * apexSkyCurve.x ) * apexSkyCurve.y );
  float k = smoothstep( apexSkyCurve.z, apexSkyCurve.z * 2.5, dot( rad, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  return mix( e, rad, k );
}

vec3 apexGroundProbe( const in vec3 rawSky, const in vec3 skyAvg, const in vec3 dir, const in float rough ) {
  vec3 skyRad = apexSkyContrast( rawSky, skyAvg );
  // Rough surfaces soften the horizon.
  float soft = 0.014 + rough * rough * 1.35;

  // Blend in ground radiance below the horizon.
  float below = smoothstep( -soft, soft, -dir.y );
  vec3 env = mix( skyRad, skyAvg * apexGround.rgb, below );

  // Darken a narrow band just above the horizon.
  float band = exp2( -pow2( ( dir.y - 0.015 ) / max( 0.075, soft ) ) );
#ifdef GROUND_PROBE_DEBUG
  // Debug RGB encodes ground, horizon and sky.
  return vec3( below, band * 0.72, max( 0.0, 1.0 - below - band * 0.72 ) ) * 0.5;
#endif
  return mix( env, skyAvg * apexGround.a, band * 0.72 );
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
        // Desaturate specular reflections independently of diffuse light.
        '\t\t\treturn mix( apexRad, vec3( dot( apexRad, vec3( 0.2126, 0.7152, 0.0722 ) ) ), apexEnvGain.z ) * apexEnvGain.y;',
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

export const groundProbe = defineShader({ ...shaders.groundProbe, apply })

export default shaders.groundProbe
