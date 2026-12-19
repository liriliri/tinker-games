import { defineShader } from '../defineShader'
import shaders from './shaders'

/**
 * Vertex + fragment from the reference Seascape shader, rewritten for a
 * world-space water plane (ortho top-down friendly, deep blue base).
 */
const WAVE_GLSL = /* glsl */ `
  const float SEA_HEIGHT = 0.18;
  const float SEA_CHOPPY = 2.8;
  const float SEA_SPEED = 1.15;
  const float SEA_FREQ = 0.42;
  const mat2 octave_m = mat2(1.6, 1.2, -1.2, 1.6);

  float hash(vec2 p) {
    float h = dot(p, vec2(127.1, 311.7));
    return fract(sin(h) * 43758.5453123);
  }

  float noise(in vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return -1.0 +
      2.0 *
        mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
  }

  float sea_octave(vec2 uv, float choppy) {
    uv += noise(uv);
    vec2 wv = 1.0 - abs(sin(uv));
    vec2 swv = abs(cos(uv));
    wv = mix(wv, swv, wv);
    return pow(1.0 - pow(wv.x * wv.y, 0.65), choppy);
  }

  /**
   * Wave height field. The octave count trades chop detail for cost.
   */
  float waveHeight(vec2 p, int octaves) {
    vec2 uv = p;
    uv.x *= 0.75;
    float freq = SEA_FREQ;
    float amp = SEA_HEIGHT;
    float choppy = SEA_CHOPPY;
    float seaTime = uTime * SEA_SPEED;
    float h = 0.0;
    for (int i = 0; i < 4; i++) {
      if (i < octaves) {
        float d = sea_octave((uv + seaTime) * freq, choppy);
        d += sea_octave((uv - seaTime) * freq, choppy);
        h += d * amp;
      }
      uv *= octave_m;
      freq *= 1.9;
      amp *= 0.22;
      choppy = mix(choppy, 1.0, 0.2);
    }
    return h;
  }

  /**
   * Height and surface normal of the wave field in one call. The centre
   * sample doubles as the displacement height, so the vertex shader only
   * evaluates the field three times instead of four.
   */
  vec4 waveSample(vec2 p, int octaves) {
    float e = 0.029;
    float h = waveHeight(p, octaves);
    float hx = waveHeight(p + vec2(e, 0.0), octaves);
    float hz = waveHeight(p + vec2(0.0, e), octaves);
    vec3 n = normalize(vec3(-(hx - h) * 1.15, e, -(hz - h) * 1.15));
    return vec4(h, n);
  }
`
const waterVertexShader = /* glsl */ `
  uniform float uTime;
  uniform int uOctaves;
  uniform float uShore;
  uniform float uQuayHalf;
  uniform float uCornerR;
  varying vec3 vWorld;
  varying float vShoreDist;
  /** Wave normal, sampled per vertex and interpolated across the quad. */
  varying vec3 vWaveNormal;
  /** Slow colour banding of the swell — also sampled per vertex. */
  varying float vBand;

  ${WAVE_GLSL}

  float edgeWarp(vec2 p) {
    return sin(p.x * 0.62 + p.y * 0.41) * 0.38 +
      sin(p.x * 1.28 - p.y * 0.92) * 0.24 +
      sin(p.x * 2.15 + p.y * 1.65) * 0.14 +
      sin(p.x * 3.4 - p.y * 2.8) * 0.08;
  }

  float islandDist(vec2 p) {
    vec2 a = abs(p);
    float r = min(uCornerR, uQuayHalf * 0.45);
    float inner = uQuayHalf - r;
    float d;
    if (a.x > inner && a.y > inner) {
      d = inner + length(a - vec2(inner));
    } else {
      d = max(a.x, a.y);
    }
    // Irregular shoreline — wobble the contour without breaking the quad.
    return d - edgeWarp(p);
  }

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Match TS islandDist() — filleted quad with irregular edge.
    float d = islandDist(world.xz);
    vShoreDist = d - uShore;
    // Calm waves far onto the beach so displacement doesn't cliff at the join.
    float open = smoothstep(-0.8, 3.2, vShoreDist);
    // The wave normal is sampled per vertex and interpolated. Evaluating
    // the three height samples per pixel made the sea the single most
    // expensive thing on screen; the swell it produces is smooth enough to
    // interpolate across a quad without reading differently.
    vec4 wave = waveSample(world.xz, uOctaves);
    world.y += wave.x * open;
    vWaveNormal = wave.yzw;
    vBand =
      sea_octave(world.xz * 1.1 + uTime * 0.4, 2.3) *
      mix(0.55, 1.0, sea_octave(world.zx * 1.5 - uTime * 0.32, 2.0));
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const waterFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uEye;
  uniform float uShore;
  uniform sampler2D uSandMap;
  uniform vec2 uSandRepeat;
  uniform float uSeaSize;
  /** 1 = snowy shore (cool tint); 0 = warm sand beach. */
  uniform float uBeachSnow;

  varying vec3 vWorld;
  varying float vShoreDist;
  /** Wave normal, sampled per vertex and interpolated across the quad. */
  varying vec3 vWaveNormal;
  /** Slow colour banding of the swell — also sampled per vertex. */
  varying float vBand;

  ${WAVE_GLSL}

  // Pre-ACES values: grade + OutputPass lift these into deep blue.
  const vec3 SEA_BASE = vec3(0.001, 0.02, 0.11);
  const vec3 SEA_WATER_COLOR = vec3(0.005, 0.08, 0.28);
  const float WATER_LEVEL = 0.0;

  /**
   * Fine ripple tilt. The swell normal is sampled per vertex, so it cannot
   * carry detail below the grid spacing. A light touch here restores the
   * grain of the surface without taking over the shading.
   */
  vec3 microRipple(vec2 p, float t) {
    vec2 q = p * 9.0 + vec2(t * 1.9, -t * 1.35);
    float e = 0.22;
    float h = noise(q);
    float hx = noise(q + vec2(e, 0.0));
    float hz = noise(q + vec2(0.0, e));
    return vec3(-(hx - h) * 2.6, 1.0, -(hz - h) * 2.6);
  }

  float diffuse(vec3 n, vec3 l, float p) {
    return pow(dot(n, l) * 0.4 + 0.6, p);
  }

  vec3 getSkyColor(vec3 e) {
    e.y = max(e.y, 0.0);
    return vec3(0.01, 0.05, 0.14) * (0.4 + e.y * 0.3);
  }

  void main() {
    // Wide wash onto the beach — no hard waterline cut.
    float shoreFade = smoothstep(-1.4, 1.8, vShoreDist);
    if (shoreFade < 0.008) discard;

    vec3 p = vWorld;
    vec3 eye = normalize(p - uEye);
    vec3 mic = microRipple(p.xz, uTime);
    vec3 n = normalize(vWaveNormal + vec3(mic.x, 0.0, mic.z) * 0.1);
    vec3 light = normalize(uSunDir);

    float fresnel = 1.0 - max(dot(n, -eye), 0.0);
    fresnel = pow(fresnel, 3.0) * 0.08;

    float crest = clamp((p.y - WATER_LEVEL) / max(SEA_HEIGHT, 1e-3), 0.0, 1.0);
    float slope = clamp(1.0 - n.y, 0.0, 1.0);
    float waveShade =
      crest * 0.55 - slope * 1.4 + (diffuse(n, light, 22.0) - 0.55) * 0.55;
    float band = vBand;

    vec3 refracted = SEA_BASE + SEA_WATER_COLOR * (0.75 + waveShade);
    vec3 reflected = getSkyColor(reflect(eye, n)) * 0.35;
    vec3 waterCol = mix(refracted, reflected, fresnel);

    // Shallow shoal — sand (or snow) near shore, deepen to blue outward.
    vec2 sandUv = (p.xz / uSeaSize + 0.5) * uSandRepeat + n.xz * 0.35;
    vec3 sand = texture2D(uSandMap, sandUv).rgb;
    float nearShore = 1.0 - smoothstep(-0.6, 5.5, vShoreDist);
    float deep = smoothstep(0.4, 7.0, vShoreDist);
    waterCol = mix(waterCol, SEA_BASE * 1.6 + SEA_WATER_COLOR * 0.55, deep * 0.7);
    vec3 dryMul = mix(vec3(1.06, 0.96, 0.76), vec3(1.04, 1.06, 1.1), uBeachSnow);
    vec3 wetMul = mix(vec3(1.0, 0.92, 0.7), vec3(0.86, 0.92, 1.02), uBeachSnow);
    vec3 wetBlue = mix(vec3(0.12, 0.32, 0.44), vec3(0.1, 0.22, 0.36), uBeachSnow);
    vec3 sandDry = sand * dryMul;
    vec3 sandWet = mix(sand * wetMul, wetBlue, mix(0.22, 0.12, uBeachSnow));
    sandWet = mix(sandDry, sandWet, smoothstep(-1.0, 0.8, vShoreDist));
    float sandShow = mix(0.14, 0.9, nearShore);
    vec3 color = mix(waterCol, sandWet, sandShow);

    float ripple = mix(0.55, 1.05, band) + crest * 0.15 - slope * 0.25;
    color *= mix(clamp(ripple, 0.45, 1.1), 1.0, sandShow * 0.4);
    color *= 0.68;

    // Sun specular + left/overhead fill so glitter isn't pinned to one corner.
    vec3 halfDir = normalize(light + (-eye));
    float spec = pow(max(dot(n, halfDir), 0.0), 160.0);
    // Mirror sun across X so the left side gets a matching lobe under top-down view.
    vec3 lightL = normalize(vec3(-light.x, light.y, light.z));
    vec3 halfL = normalize(lightL + (-eye));
    float specL = pow(max(dot(n, halfL), 0.0), 120.0);
    vec3 halfUp = normalize(vec3(0.0, 1.0, 0.0) + (-eye));
    float specUp = pow(max(dot(n, halfUp), 0.0), 48.0);
    float sparkle = 0.0;
    sparkle += pow(clamp(noise(p.xz * 14.0 + vec2(uTime * 2.0, -uTime * 1.4)), 0.0, 1.0), 12.0);
    sparkle += pow(clamp(noise(p.xz * 22.0 + vec2(-uTime * 2.6, uTime * 1.8) + 8.0), 0.0, 1.0), 16.0);
    sparkle *= smoothstep(0.5, 0.95, n.y) * (0.4 + slope * 1.5);
    sparkle *= mix(0.5, 1.0, crest);
    vec3 glitter =
      vec3(0.85, 0.95, 1.1) *
      (spec * 0.55 + specL * 0.5 + specUp * 0.35 + sparkle * 0.8);
    color += glitter;

    // Shore foam — mostly fine lace; density = more threads, not thick blobs.
    // The filaments are expensive noise and foam only shows along the
    // waterline, so skip them across the open sea.
    float along = atan(p.z, p.x);
    float foam = 0.0;
    float laceFine = 0.0;
    float foamBand =
      smoothstep(-0.05, 0.12, vShoreDist) *
      (1.0 - smoothstep(0.18, 0.9, vShoreDist));
    if (foamBand > 0.002) {
      float foamPatch =
        sea_octave(vec2(along * 1.4, length(p.xz) * 0.1) + uTime * 0.1, 1.4);
      float density = smoothstep(0.28, 0.72, foamPatch);
      // Keep the band narrow; dense arcs only a little wider.
      float foamOuter = mix(0.55, 0.9, density);
      float foamMask =
        smoothstep(-0.05, 0.12, vShoreDist) *
        (1.0 - smoothstep(0.18, foamOuter, vShoreDist));
      // High-frequency filaments — thin white threads.
      float threadA =
        sea_octave(p.xz * 42.0 + vec2(uTime * 2.2, -uTime * 1.5), 3.2);
      float threadB =
        sea_octave(p.zx * 58.0 + vec2(-uTime * 2.8, uTime * 1.9), 3.4);
      float threadC =
        sea_octave(p.xz * 78.0 + vec2(uTime * 3.4, uTime * 2.1) + along * 2.0, 3.6);
      // Sharp ridges → hairline foam; raise threshold in sparse zones.
      float thrLo = mix(0.62, 0.48, density);
      float thrHi = mix(0.88, 0.72, density);
      float lace =
        smoothstep(thrLo, thrHi, threadA) *
        mix(0.35, 1.0, smoothstep(thrLo, thrHi, threadB));
      laceFine =
        smoothstep(0.7, 0.92, threadC) * mix(0.25, 0.85, density);
      // Soft waterline film under the threads (subtle, not a white slab).
      float film =
        foamMask * 0.18 * mix(0.35, 0.75, density) *
        (0.55 + 0.45 * sea_octave(p.xz * 8.0 + uTime * 0.6, 1.8));
      float foamFlick =
        mix(0.75, 1.15, smoothstep(0.35, 0.85, sea_octave(p.xz * 14.0 - uTime * 3.6, 2.4)));
      foam = clamp(
        foamMask * (film + lace * 0.95 + laceFine * 0.7) * foamFlick,
        0.0,
        1.0
      );
    }
    vec3 foamColor = mix(vec3(0.98, 1.05, 1.12), vec3(1.2, 1.24, 1.28), laceFine);
    color = mix(color, foamColor, foam * 0.88);

    // Near shore stays translucent over sand; farther out more opaque blue.
    float alpha = mix(0.3, 0.82, smoothstep(-1.0, 6.0, vShoreDist));
    alpha = mix(alpha, 0.95, foam * 0.85);
    alpha *= mix(shoreFade, 1.0, foam * 0.85);

    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.96));
  }
`

export const sea = defineShader({
  ...shaders.sea,
  vertexShader: waterVertexShader,
  fragmentShader: waterFragmentShader,
})

export default shaders.sea
