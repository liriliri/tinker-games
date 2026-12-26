uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform float uSharpen;
uniform float uVignette;
uniform float uGrain;
uniform float uGrainScale;
uniform float uTime;
uniform float uAspect;
uniform float uLensRain;
uniform bool uWetVisor;
uniform float uLensAirflow;
varying vec2 vUv;
/*__LUMA_GLSL__*/

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

// Screen-anchored beads with individually staggered impacts and runoff.
// xy stores the refractive slope and z is the coverage of the water.
vec3 lensBeads(vec2 p, float grid, float seed, float runoff) {
  vec2 cell = p * grid;
  cell.x += 0.34 * sin(cell.y * 0.64 + seed);
  cell.y += 0.29 * sin(cell.x * 0.73);
  vec2 key = floor(cell) + seed;
  float cycle = uTime * mix(0.15, 0.57, hash(key + 4.3)) + hash(key + 13.1);
  float age = fract(cycle);
  key += floor(cycle) * vec2(7.3, 19.7);
  float chance = hash(key);
  float size = hash(key + 7.2);
  float radius = mix(0.035, 0.156, size * size) * mix(0.68, 1.0, uLensRain);
  float travel = smoothstep(0.12 + 0.45 * hash(key + 2.1), 1.0, age);
  float slide = runoff * travel;
  vec2 center = vec2(hash(key + 1.7), hash(key + 3.4));
  center = mix(vec2(0.18, 0.17 + runoff * 0.32), vec2(0.82, 0.81), center);
  center.y -= 0.31 * slide;
  center.x +=
    slide * clamp((p.x - 0.5 * uAspect) * uLensAirflow, -1.0, 1.0) * 0.11;
  vec2 axes = vec2(radius, radius * (1.0 + 0.64 * slide));
  center = clamp(center, axes, 1.0 - axes);
  vec2 local = (fract(cell) - center) / axes;
  local.x += slide * 0.16 * sin(local.y * 2.1);
  float rim = dot(local, local);
  // A narrow film follows the drop along its path as it slides down.
  float tail = max(0.0, local.y - 0.45);
  float trail =
    runoff *
    travel *
    (1.0 - smoothstep(0.0, 0.42, abs(local.x))) *
    (1.0 - smoothstep(0.0, 0.27 * travel + 0.001, tail * axes.y)) *
    smoothstep(0.0, 0.6, local.y);
  float mask =
    max(1.0 - smoothstep(0.62, 1.0, rim), 0.56 * trail) *
    smoothstep(0.0, 0.09, age) *
    (1.0 - smoothstep(0.7, 1.0, age));
  mask *= smoothstep(0.15 + 0.21 * runoff, 0.72, chance);
  return vec3(clamp(local, -1.0, 1.0) * mask, mask);
}

void main() {
  vec3 e = texture(tDiffuse, vUv).rgb;
  vec3 col = e;

  if (uSharpen > 0.001) {
    // AMD CAS: contrast-adaptive, so flat sky stays clean and edges crisp.
    vec3 n = texture(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb;
    vec3 s = texture(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
    vec3 w = texture(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;
    vec3 ea = texture(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
    vec3 mn = min(min(min(n, s), min(w, ea)), e);
    vec3 mx = max(max(max(n, s), max(w, ea)), e);
    vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
    vec3 wgt = -amp * (uSharpen * 0.2);
    col = clamp((e + (n + s + w + ea) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
  }

  if (uLensRain > 0.0) {
    vec2 p = vUv * vec2(uAspect, 1.0);
    vec3 fine = lensBeads(p, 34.0, 6.1, 0.0);
    vec3 runoff = lensBeads(p + vec2(0.031, 0.049), 12.5, 34.7, 1.0);
    if (uWetVisor) {
      // Condensation stays on the shield as the scene moves behind it.
      vec2 edgeDistance = (vUv - vec2(0.5, 0.53)) * vec2(1.8, 2.1);
      float border = smoothstep(0.18, 1.12, length(edgeDistance));
      float breath = sin(uTime * 1.65) * 0.09;
      float mottle = sin(p.x * 12.0 + sin(p.y * 23.0) + breath);
      mottle += cos(p.y * 17.0 + sin(p.x * 18.0) - breath);
      float fog = (0.024 + 0.15 * border) * (0.84 + 0.18 * mottle + breath);
      vec2 blur = vec2(0.004 / uAspect, 0.004);
      vec3 soft =
        texture(tDiffuse, vUv + blur).rgb +
        texture(tDiffuse, vUv - blur).rgb +
        texture(tDiffuse, vUv + vec2(blur.x, -blur.y)).rgb +
        texture(tDiffuse, vUv + vec2(-blur.x, blur.y)).rgb;
      col = mix(col, soft * 0.25, fog * 2.4);
      col = mix(col, vec3(0.59, 0.65, 0.73), fog);
      vec3 beads = lensBeads(p + vec2(0.143, 0.317), 19.4, 71.1, 0.42);
      if (beads.z > fine.z) fine = beads;
      vec3 rivulets = lensBeads(p + vec2(0.41, 0.17), 8.3, 28.8, 1.0);
      if (rivulets.z > runoff.z) runoff = rivulets;
    }
    float water = max(fine.z * 0.9, runoff.z);
    if (water > 0.001) {
      vec2 bend = (fine.xy * 0.006 + runoff.xy * 0.016) / vec2(uAspect, 1.0);
      vec3 refracted = texture(tDiffuse, clamp(vUv - bend, 0.0, 1.0)).rgb;
      // The sky catches the lower edge of each bead.
      float rim = clamp(length(fine.xy + runoff.xy), 0.0, 1.0);
      vec2 slope = fine.xy + runoff.xy;
      float glint = max(0.0, 1.0 - length(slope - vec2(-0.23, 0.42)) * 2.8);
      refracted *= 0.79 + rim * 0.2;
      float edge = smoothstep(0.32, 0.78, rim) * max(0.0, -slope.y);
      refracted += vec3(0.11, 0.14, 0.18) * edge;
      refracted += vec3(0.22, 0.26, 0.31) * glint * glint;
      col = mix(col, refracted, water * uLensRain);
    }
  }

  // Vignette: cos^4 falloff, aspect-correct so it is not an oval on 16:9.
  vec2 vc = (vUv - 0.5) * vec2(uAspect / 1.7778, 1.0);
  float r2 = dot(vc, vc);
  col *= clamp(
    1.0 - uVignette * r2 * 2.2 - uVignette * r2 * r2 * 1.6,
    0.0,
    1.0
  );

  // Grain is scaled by exposure and weighted into the shadows where film grain lives.
  float l = luma(col);
  float g = hash(vUv * 1131.0 + fract(uTime * 3.7) * 271.0) - 0.5;
  float g2 = hash(vUv.yx * 733.0 + fract(uTime * 2.1) * 97.0) - 0.5;
  col +=
    (g * 0.75 + g2 * 0.25) * uGrain * uGrainScale * (0.3 + 0.7 * (1.0 - l));

  // Ordered dither kills 8-bit banding in the sky gradient.
  float d = hash(floor(vUv / uTexel) * 0.017) - 0.5;
  col += d / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
