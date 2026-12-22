import { defineShader } from '../defineShader'
import shaders from './shaders'
import type * as THREE from 'three'
import { chainCompile } from '../../lib/shaders/chainCompile'

export const MAX_TANK_RIPPLES = 20
export const MAX_TRACK_MARKS = 32

/** How long a tread-watermark batch lingers (whole trail fades together). */
export const TRACK_MARK_LIFE = 1.85
export const SNOW_TRACK_MARK_LIFE = 1.15

export interface WetUniforms {
  uTime: { value: number }
  uWetG: { value: number }
  uMask: { value: THREE.Texture }
  uMaskScale: { value: number }
  /** Nearest cell mask — 1 punches a hole in the arena over river tiles. */
  uRiverMask: { value: THREE.Texture }
  uRiverCut: { value: number }
  /** Snow coverage — fades the wet ground under the drift bank. */
  uSnowMask: { value: THREE.Texture | null }
  /** 1 while uSnowMask is bound (0 = stage without snow). */
  uSnowCover: { value: number }
  /** xy = world XZ, z = birth time (sec), w = strength (0 = unused). */
  uRipples: { value: THREE.Vector4[] }
  /** xy = world XZ, z = birth, w = strength. */
  uTrackMarks: { value: THREE.Vector4[] }
  /** xy = forward on XZ; z = 1 snow / 0 wet; w = print scale vs full-size kit. */
  uTrackMarkDir: { value: THREE.Vector4[] }
}

/**
 * Injects saltline-style wetness into a MeshStandardMaterial:
 * translucent damp/soak/puddle albedo, low roughness, soft ripples.
 */
function apply(material: THREE.MeshStandardMaterial, uniforms: WetUniforms) {
  chainCompile(material, 'wet-concrete-saltline-32-short-snow', (shader) => {
    Object.assign(shader.uniforms, uniforms)

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vWetWorld;
      `,
    )
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      vWetWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uTime;
      uniform float uWetG;
      uniform sampler2D uMask;
      uniform float uMaskScale;
      uniform sampler2D uRiverMask;
      uniform float uRiverCut;
      uniform sampler2D uSnowMask;
      uniform float uSnowCover;
      uniform vec4 uRipples[${MAX_TANK_RIPPLES}];
      uniform vec4 uTrackMarks[${MAX_TRACK_MARKS}];
      uniform vec4 uTrackMarkDir[${MAX_TRACK_MARKS}];
      varying vec3 vWetWorld;

      float wsm(float e0, float e1, float x) {
        float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
      }

      float gPuddle;
      float gSoak;
      float gDamp;
      float gFilm;
      float gWetRough;
      vec2 gNxz;
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      #include <map_fragment>
      {
        vec2 gxz = vWetWorld.xz;
        // Punch river cells out of the slab so the recessed channel shows.
        if (uRiverCut > 0.5) {
          vec2 riverUv = gxz * uMaskScale + 0.5;
          if (texture2D(uRiverMask, riverUv).r > 0.5) discard;
        }
        float mask = texture2D(uMask, gxz * uMaskScale + 0.5).r;
        float sn =
          texture2D(uMask, gxz * uMaskScale * 2.7 + vec2(0.13)).r * 0.45 +
          texture2D(uMask, gxz * uMaskScale * 7.1 + vec2(0.41)).r * 0.35 +
          texture2D(uMask, gxz * uMaskScale * 18.0 + vec2(0.07)).r * 0.2;
        // Low mask = carved basin. Most of the slab stays dry concrete.
        // The snow sheet lies on top of this slab. Its bank fades the wet
        // ground instead of slicing it along the cell grid, so a stain that
        // reaches the snow keeps running underneath the drift.
        float snowCov =
          uSnowCover > 0.5
            ? texture2D(uSnowMask, gxz * uMaskScale + 0.5).r
            : 0.0;
        float dryness = smoothstep(0.3, 0.95, snowCov) * 0.9;
        float h = mix(mask + (sn - 0.5) * 0.035, 0.56, dryness);
        float basin = wsm(0.5, 0.3, h);
        gPuddle = wsm(0.42, 0.8, basin) * uWetG;
        gSoak = wsm(0.2, 0.48, basin) * (1.0 - gPuddle) * uWetG;
        gDamp = wsm(0.05, 0.26, basin) * (1.0 - gPuddle - gSoak) * 0.42 * uWetG;
        gFilm = clamp(gSoak * 0.5, 0.0, 1.0);

        // Translucent wet — multiply so cement grain stays visible.
        diffuseColor.rgb *= mix(1.0, 0.82, gDamp);
        diffuseColor.rgb *= mix(1.0, 0.55, gSoak);
        float deep = gPuddle * gPuddle;
        vec3 wetBed =
          diffuseColor.rgb * mix(0.78, 0.36, deep) +
          vec3(0.008, 0.01, 0.012) * deep;
        diffuseColor.rgb = mix(diffuseColor.rgb, wetBed, gPuddle * 0.72);

        // Exit tread prints — dark damp from puddles, white powder from snow.
        float wetMark = 0.0;
        float snowMark = 0.0;
        for (int i = 0; i < ${MAX_TRACK_MARKS}; i++) {
          float str = uTrackMarks[i].w;
          if (str < 0.01) continue;
          float isSnowPrint = uTrackMarkDir[i].z;
          float life = isSnowPrint > 0.5
            ? ${SNOW_TRACK_MARK_LIFE.toFixed(2)}
            : ${TRACK_MARK_LIFE.toFixed(1)};
          float age = uTime - uTrackMarks[i].z;
          if (age < 0.0 || age > life) continue;
          float fade = 1.0 - age / life;
          fade = fade * fade * (3.0 - 2.0 * fade);
          vec2 d = gxz - uTrackMarks[i].xy;
          vec2 fwd = uTrackMarkDir[i].xy;
          vec2 side = vec2(fwd.y, -fwd.x);
          float along = abs(dot(d, fwd));
          float across = abs(dot(d, side));
          // Scale print size with the tank's tread beam (basic is narrower).
          float ps = max(uTrackMarkDir[i].w, 0.35);
          // Snow prints are stubbier along the path.
          float alongLo = mix(0.1, 0.055, isSnowPrint) * ps;
          float alongHi = mix(0.22, 0.12, isSnowPrint) * ps;
          float print =
            (1.0 - wsm(0.045 * ps, 0.09 * ps, across)) *
            (1.0 - wsm(alongLo, alongHi, along)) *
            str *
            fade;
          if (isSnowPrint > 0.5) snowMark += print;
          else wetMark += print;
        }
        wetMark = clamp(wetMark, 0.0, 1.0);
        snowMark = clamp(snowMark, 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - wetMark * 0.42;
        diffuseColor.rgb = mix(
          diffuseColor.rgb,
          vec3(0.94, 0.97, 1.0),
          snowMark * 0.72
        );
        float markWet = wetMark * 0.55;

        gWetRough = mix(0.72, 0.36, gDamp);
        gWetRough = mix(gWetRough, 0.12, gSoak);
        gWetRough = mix(clamp(gWetRough, 0.1, 1.0), 0.04, gPuddle);
        gWetRough = mix(gWetRough, 0.22, markWet);
        gWetRough = mix(gWetRough, 0.88, snowMark * 0.65);

        // Ripples only in standing water — shallow soak/damp stays still.
        gNxz = vec2(0.0);
        // Gate hard: need a real puddle core, not the soak fringe.
        float deepWater = wsm(0.25, 0.7, gPuddle);
        if (deepWater > 0.02) {
          float t = uTime;
          float p1 = gxz.x * 5.2 + gxz.y * 3.1 + t * 1.8;
          float p2 = gxz.x * -3.6 + gxz.y * 5.8 - t * 1.35;
          float p3 = gxz.x * 7.4 + gxz.y * -4.2 + t * 2.2;
          float wave = sin(p1) * 0.5 + sin(p2) * 0.32 + sin(p3) * 0.18;
          gNxz = vec2(
            cos(p1) * 5.2 * 0.5 + cos(p2) * -3.6 * 0.32 + cos(p3) * 7.4 * 0.18,
            cos(p1) * 3.1 * 0.5 + cos(p2) * 5.8 * 0.32 + cos(p3) * -4.2 * 0.18
          ) * (0.04 * deepWater);
          diffuseColor.rgb *= 1.0 + wave * 0.1 * deepWater;

          // Twin tread wakes — compact rings (scale with local puddle depth).
          float wakeA = 0.0;
          vec2 wakeN = vec2(0.0);
          float wakeMask = deepWater * deepWater;
          // Shallower cores → smaller max radius so tiny puddles aren't flooded.
          float sizeK = mix(0.45, 1.0, deepWater);
          for (int i = 0; i < ${MAX_TANK_RIPPLES}; i++) {
            float str = uRipples[i].w;
            if (str < 0.01) continue;
            float age = t - uRipples[i].z;
            if (age < 0.0 || age > 1.35) continue;
            vec2 d = gxz - uRipples[i].xy;
            float dist = length(d);
            float dirN = 1.0 / max(dist, 1e-4);
            float fade = 1.0 - age / 1.35;
            fade *= fade;
            float amp = str * fade * wakeMask;
            float r0 = age * 0.85 * sizeK;
            float b0 = 0.045 + age * 0.025;
            float x0 = (dist - r0) / b0;
            float ring0 = x0 * exp(-x0 * x0) * 2.2;
            float r1 = age * 0.58 * sizeK;
            float b1 = 0.035 + age * 0.018;
            float x1 = (dist - r1) / b1;
            float ring1 = x1 * exp(-x1 * x1) * 1.5;
            float ring = ring0 + ring1 * 0.55;
            wakeA += ring * amp;
            wakeN += d * dirN * ring * amp;
          }
          gNxz += wakeN * 0.12;
          diffuseColor.rgb *= 1.0 + clamp(wakeA, -1.0, 1.0) * 0.32;
        }
      }
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      #include <roughnessmap_fragment>
      float wetMix = clamp(gDamp * 0.7 + gSoak * 0.85 + gPuddle, 0.0, 1.0);
      roughnessFactor = mix(roughnessFactor, gWetRough, wetMix);
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
      #include <normal_fragment_maps>
      if (dot(gNxz, gNxz) > 1e-8) {
        normal = normalize(normal + mat3(viewMatrix) * vec3(-gNxz.x, 0.0, -gNxz.y));
      }
      `,
    )

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      /* glsl */ `
      #include <lights_physical_fragment>
      material.specularColor = mix(
        material.specularColor,
        vec3(0.22),
        max(gPuddle, gSoak * 0.4)
      );
      `,
    )
  })
  material.needsUpdate = true
}

export const wetConcrete = defineShader({ ...shaders.wetConcrete, apply })

export default shaders.wetConcrete
