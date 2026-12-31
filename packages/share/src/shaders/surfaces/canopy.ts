import { defineShader } from '../defineShader'
import shaders from './shaders'
import type * as THREE from 'three'
import { chainCompile } from '../../lib/shaders/chainCompile'

interface CanopyUniforms {
  uTime: THREE.IUniform<number>
  uLightDirection: THREE.IUniform<THREE.Vector3>
  uLitColor: THREE.IUniform<THREE.Color>
  uShadowColor: THREE.IUniform<THREE.Color>
  uHighlightColor: THREE.IUniform<THREE.Color>
  uLeafSparse: THREE.IUniform<number>
}

function apply(
  material: THREE.MeshLambertMaterial,
  uniforms: CanopyUniforms,
  centerY: number,
) {
  chainCompile(material, 'fluffy-canopy-6-sparse', (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.uniforms.uGradientStart = { value: -1 }
    shader.uniforms.uGradientEnd = { value: 2.7 }
    shader.uniforms.uHighlightStart = { value: 0.5 }
    shader.uniforms.uHighlightEnd = { value: 1.8 }
    shader.uniforms.uLeafShadowDarkness = { value: 0.2 }
    shader.uniforms.uCanopyCenterY = { value: centerY }
    // Middle ground — readable sway without looking frantic.
    shader.uniforms.uWindStrength = { value: 0.048 }
    shader.uniforms.uWindFrequency = { value: 7.5 }
    shader.uniforms.uWindSpeed = { value: 0.75 }

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uTime;
      uniform float uCanopyCenterY;
      uniform float uWindStrength;
      uniform float uWindFrequency;
      uniform float uWindSpeed;
      varying vec3 vWorldPosition;
      varying vec3 vTreeCenter;
      `,
    )
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      {
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.1;
        #else
          float phase = 0.0;
        #endif
        float t = uTime * uWindSpeed + phase;
        float gust =
          sin(position.x * uWindFrequency + t) * 0.55 +
          sin(position.z * uWindFrequency * 0.7 + t * 1.3) * 0.45;
        // Higher leaves sway more; keep the underside planted.
        float amp = uWindStrength * (0.2 + max(position.y, 0.0) * 1.8);
        transformed.x += gust * amp;
        transformed.z += cos(position.y * uWindFrequency + t * 0.9) * amp * 0.85;
        transformed.y += sin(t * 1.8 + phase) * amp * 0.12;

        vec3 localCenter = vec3(0.0, uCanopyCenterY, 0.0);
        #ifdef USE_INSTANCING
          vWorldPosition = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vTreeCenter = (modelMatrix * instanceMatrix * vec4(localCenter, 1.0)).xyz;
        #else
          vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTreeCenter = (modelMatrix * vec4(localCenter, 1.0)).xyz;
        #endif
      }
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vWorldPosition;
      varying vec3 vTreeCenter;
      uniform vec3 uLightDirection;
      uniform float uGradientStart;
      uniform float uGradientEnd;
      uniform vec3 uLitColor;
      uniform vec3 uShadowColor;
      uniform vec3 uHighlightColor;
      uniform float uHighlightStart;
      uniform float uHighlightEnd;
      uniform float uLeafShadowDarkness;
      uniform float uLeafSparse;
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphamap_fragment>',
      /* glsl */ `
      #include <alphamap_fragment>
      if (uLeafSparse > 0.01) {
        // Thin the canopy — hash in world XZ so cards drop out irregularly.
        vec2 hp = vWorldPosition.xz * 11.3;
        float h = fract(sin(dot(hp, vec2(127.1, 311.7))) * 43758.5453);
        if (h < uLeafSparse) discard;
      }
      `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `
      #include <color_fragment>
      {
        float shadow = 1.0;
        #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
          shadow = getShadow(
            directionalShadowMap[0],
            directionalLightShadows[0].shadowMapSize,
            directionalLightShadows[0].shadowIntensity,
            directionalLightShadows[0].shadowBias,
            directionalLightShadows[0].shadowRadius,
            vDirectionalShadowCoord[0]
          );
        #endif
        vec3 fromCenter = normalize(vWorldPosition - vTreeCenter);
        float lightAlignment = dot(fromCenter, uLightDirection);
        float baseFactor = smoothstep(uGradientStart, uGradientEnd, lightAlignment);
        vec3 baseColor = mix(uShadowColor, uLitColor, baseFactor);
        float highlightFactor = smoothstep(uHighlightStart, uHighlightEnd, lightAlignment);
        vec3 gradientColor = mix(baseColor, uHighlightColor, highlightFactor);
        diffuseColor.rgb = mix(
          gradientColor * uLeafShadowDarkness,
          gradientColor,
          shadow
        );
      }
      `,
    )
    // Face cards toward view-up so thin planes stay full instead of going dark.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      /* glsl */ `
      #include <normal_fragment_begin>
      {
        vec3 worldUp = vec3(0.0, 1.0, 0.0);
        normal = normalize(mat3(viewMatrix) * worldUp);
      }
      `,
    )
  })
}

export const canopy = defineShader({ ...shaders.canopy, apply })

export default shaders.canopy
