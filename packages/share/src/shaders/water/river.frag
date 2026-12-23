precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uEye;
uniform sampler2D uRiverMask;
uniform float uMaskScale;
uniform float uRiverCut;

varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;

const vec3 SEA_BASE = vec3(0.02, 0.04, 0.08);
const vec3 SEA_WATER_COLOR = vec3(0.04, 0.09, 0.18);

/*__WATER_NOISE_GLSL__*/

void main() {
  if (uRiverCut < 0.5) discard;

  vec2 riverUv = vWorld.xz * uMaskScale + 0.5;
  float cell = texture2D(uRiverMask, riverUv).r;
  if (cell < 0.5) discard;

  // Hairline foam only where the mask meets dry deck.
  float texel = uMaskScale * 0.05;
  float n = texture2D(uRiverMask, riverUv + vec2(0.0, texel)).r;
  float s = texture2D(uRiverMask, riverUv - vec2(0.0, texel)).r;
  float e = texture2D(uRiverMask, riverUv + vec2(texel, 0.0)).r;
  float w = texture2D(uRiverMask, riverUv - vec2(texel, 0.0)).r;
  float rim = step(0.5, cell) * (1.0 - step(0.5, min(min(n, s), min(e, w))));

  vec3 p = vWorld;
  vec3 eye = normalize(p - uEye);
  vec3 nor = normalize(vNormal);
  vec3 light = normalize(uSunDir);

  float crest = vCrest;
  float slope = clamp(1.0 - nor.y, 0.0, 1.0);
  float shade =
    crest * 0.4 -
    slope * 1.0 +
    (pow(dot(nor, light) * 0.4 + 0.6, 18.0) - 0.55) * 0.4;
  // Fine ripple bands under the glitter.
  float band =
    sea_octave(p.xz * 3.4 + uTime * 0.35, 2.2) *
    mix(0.65, 1.0, sea_octave(p.zx * 4.2 - uTime * 0.28, 2.0));

  float fresnel = pow(1.0 - max(dot(nor, -eye), 0.0), 3.0) * 0.08;
  vec3 sky =
    vec3(0.04, 0.07, 0.12) * (0.4 + max(reflect(eye, nor).y, 0.0) * 0.35);
  vec3 color = SEA_BASE + SEA_WATER_COLOR * (0.75 + shade);
  color = mix(color, SEA_BASE * 1.5 + SEA_WATER_COLOR * 0.52, 0.7);
  color = mix(color, sky, fresnel);
  color *= mix(0.71, 1.03, band) * 0.65;

  // Medium glitter — cool-white flecks on grey-blue water.
  vec3 halfDir = normalize(light + -eye);
  float spec = pow(max(dot(nor, halfDir), 0.0), 220.0);
  vec3 lightL = normalize(vec3(-light.x, light.y, light.z));
  float specL = pow(max(dot(nor, normalize(lightL + -eye)), 0.0), 170.0);
  float sparkle = 0.0;
  sparkle += pow(
    clamp(noise(p.xz * 34.0 + vec2(uTime * 1.85, -uTime * 1.35)), 0.0, 1.0),
    15.0
  );
  sparkle += pow(
    clamp(
      noise(p.xz * 52.0 + vec2(-uTime * 2.3, uTime * 1.65) + 8.0),
      0.0,
      1.0
    ),
    20.0
  );
  sparkle *= smoothstep(0.5, 0.95, nor.y) * (0.32 + slope * 1.25);
  sparkle *= mix(0.44, 1.0, crest);
  color +=
    vec3(0.92, 0.94, 0.96) * (spec * 0.42 + specL * 0.32 + sparkle * 0.78);

  float thread = sea_octave(p.xz * 72.0 + vec2(uTime * 2.4, -uTime * 1.7), 3.4);
  float foam = rim * smoothstep(0.78, 0.95, thread) * 0.4;
  color = mix(color, vec3(0.98, 1.05, 1.12), foam * 0.55);

  float alpha = mix(0.88, 0.92, foam);
  gl_FragColor = vec4(color, alpha);
}
