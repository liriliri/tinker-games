import { defineShader } from '../defineShader'
import shaders from './shaders'
import type * as THREE from 'three'
import { chainCompile } from '../../lib/shaders/chainCompile'

/** Twin tread ruts pressed into the snow sheet while driving. */
export const MAX_SNOW_RUTS = 48

export interface SnowRutUniforms {
  uTime: { value: number }
  /** xy = world XZ, z = birth, w = strength. */
  uSnowRuts: { value: THREE.Vector4[] }
  /** xy = forward; w = print scale vs full-size kit. */
  uSnowRutDir: { value: THREE.Vector4[] }
  uSnowRutLife: { value: number }
}

interface SnowUniforms {
  uSnowMask: THREE.IUniform<THREE.Texture>
  uMaskScale: THREE.IUniform<number>
  uSnowUvScale: THREE.IUniform<number>
  uSnowDisplace: THREE.IUniform<number>
}

function apply(
  material: THREE.MeshStandardMaterial,
  uniforms: SnowUniforms,
  rutUniforms?: SnowRutUniforms,
) {
  const useRuts = !!rutUniforms

  const snowRutUniformsGlsl = useRuts
    ? /* glsl */ `
      uniform float uTime;
      uniform vec4 uSnowRuts[${MAX_SNOW_RUTS}];
      uniform vec4 uSnowRutDir[${MAX_SNOW_RUTS}];
      uniform float uSnowRutLife;
      `
    : ''

  /** Vertex tread-print sampler (fragment reuses interpolated vSnowRut). */
  const snowRutAtGlsl = useRuts
    ? /* glsl */ `
      ${snowRutUniformsGlsl}
      float snowRutAt(vec2 xz) {
        float sum = 0.0;
        for (int i = 0; i < ${MAX_SNOW_RUTS}; i++) {
          float str = uSnowRuts[i].w;
          if (str < 0.01) continue;
          float age = uTime - uSnowRuts[i].z;
          if (age < 0.0 || age > uSnowRutLife) continue;
          float fade = 1.0 - age / uSnowRutLife;
          fade = fade * fade * (3.0 - 2.0 * fade);
          vec2 d = xz - uSnowRuts[i].xy;
          vec2 fwd = uSnowRutDir[i].xy;
          vec2 side = vec2(fwd.y, -fwd.x);
          float along = abs(dot(d, fwd));
          float across = abs(dot(d, side));
          float ps = max(uSnowRutDir[i].w, 0.35);
          float print =
            (1.0 - smoothstep(0.04 * ps, 0.085 * ps, across)) *
            (1.0 - smoothstep(0.07 * ps, 0.16 * ps, along));
          sum += print * str * fade;
        }
        return clamp(sum, 0.0, 1.0);
      }
      `
    : ''

  chainCompile(
    material,
    useRuts ? 'snow-sheet-powder-ruts-v4' : 'snow-sheet-powder-bank-v4',
    (shader) => {
      Object.assign(shader.uniforms, uniforms)
      if (rutUniforms) Object.assign(shader.uniforms, rutUniforms)

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        /* glsl */ `
      #include <common>
      #ifdef USE_MAP
        uniform sampler2D map;
      #endif
      uniform sampler2D uSnowMask;
      uniform float uMaskScale;
      uniform float uSnowUvScale;
      uniform float uSnowDisplace;
      varying vec3 vSnowWorld;
      varying float vSnowRut;
      ${snowRutAtGlsl}
      `,
      )
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
      #include <begin_vertex>
      {
        vec3 snowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        float snowCov = texture2D(uSnowMask, snowWorld.xz * uMaskScale + 0.5).r;
        float rut = 0.0;
        ${useRuts ? 'rut = snowRutAt(snowWorld.xz) * snowCov;' : ''}
        #ifdef USE_MAP
          float h = texture2D(map, snowWorld.xz * uSnowUvScale).g;
          // Edge thins onto the deck — no cliff at the bank.
          transformed.y += (h - 0.45) * uSnowDisplace * snowCov * snowCov;
        #endif
        // Pack snow under the treads.
        transformed.y -= rut * 0.055;
        vSnowRut = rut;
      }
      vSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `,
      )

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        /* glsl */ `
      #include <common>
      uniform sampler2D uSnowMask;
      uniform float uMaskScale;
      uniform float uSnowUvScale;
      varying vec3 vSnowWorld;
      varying float vSnowRut;
      ${snowRutUniformsGlsl}
      `,
      )

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `
      float snowCov = texture2D(uSnowMask, vSnowWorld.xz * uMaskScale + 0.5).r;
      if (snowCov < 0.03) discard;
      vec2 snowMapUv = vSnowWorld.xz * uSnowUvScale;
      vec4 sampledDiffuseColor = texture2D(map, snowMapUv);
      diffuseColor *= sampledDiffuseColor;
      // Soft flecks stay visible; the bank itself is fully opaque, so a
      // cell-aligned edge never shows up as a translucent rectangle.
      diffuseColor.a *= smoothstep(0.18, 0.45, snowCov);
      // Interpolated from vertex — avoid a second full rut scan here.
      float rut = vSnowRut;
      // Packed / sunken snow — cooler and darker in the tread trough.
      diffuseColor.rgb = mix(
        diffuseColor.rgb,
        diffuseColor.rgb * vec3(0.62, 0.7, 0.82),
        rut * 0.85
      );
      `,
      )

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
      #ifdef USE_NORMALMAP_OBJECTSPACE
        normal = texture2D(normalMap, snowMapUv).xyz * 2.0 - 1.0;
        #ifdef FLIP_SIDED
          normal = -normal;
        #endif
        #ifdef DOUBLE_SIDED
          normal = normal * faceDirection;
        #endif
        normal = normalize(normalMatrix * normal);
      #elif defined( USE_NORMALMAP_TANGENTSPACE )
        vec3 mapN = texture2D(normalMap, snowMapUv).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale * snowCov;
        normal = normalize(tbn * mapN);
      #elif defined( USE_BUMPMAP )
        normal = perturbNormalArb( -vViewPosition, normal, dHdxy_fwd(), faceDirection );
      #endif
      ${
        useRuts
          ? /* glsl */ `
      // Carve a shallow V into the shading normal so ruts read as sunk.
      if (rut > 0.02) {
        vec2 rutN = vec2(0.0);
        for (int i = 0; i < ${MAX_SNOW_RUTS}; i++) {
          float str = uSnowRuts[i].w;
          if (str < 0.01) continue;
          float age = uTime - uSnowRuts[i].z;
          if (age < 0.0 || age > uSnowRutLife) continue;
          float fade = 1.0 - age / uSnowRutLife;
          fade *= fade;
          vec2 d = vSnowWorld.xz - uSnowRuts[i].xy;
          vec2 fwd = uSnowRutDir[i].xy;
          vec2 side = vec2(fwd.y, -fwd.x);
          float along = abs(dot(d, fwd));
          float across = dot(d, side);
          float ps = max(uSnowRutDir[i].w, 0.35);
          float alongW = 1.0 - smoothstep(0.07 * ps, 0.16 * ps, along);
          float wall = exp(-across * across / max(2.0 * (0.05 * ps) * (0.05 * ps), 1e-5));
          rutN += side * across * wall * alongW * str * fade;
        }
        normal = normalize(normal + mat3(viewMatrix) * vec3(-rutN.x, 0.0, -rutN.y) * 2.4);
      }
      `
          : ''
      }
      `,
      )
    },
  )
}

export const snow = defineShader({ ...shaders.snow, apply })

export default shaders.snow
