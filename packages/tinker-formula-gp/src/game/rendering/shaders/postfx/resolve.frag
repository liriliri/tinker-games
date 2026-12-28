uniform sampler2D tCurrent;
uniform sampler2D tAO;
uniform sampler2D tNormal;
uniform vec2 uTexel;
uniform float uAO; // AO intensity
uniform vec2 uProjXY; // tan(fov/2) * aspect, tan(fov/2)
uniform float uContactRadius; // metres
uniform float uContactStrength;
uniform float uContactMaxPx;
uniform float uContactFar; // metres; past this the gap is sub-pixel
uniform float uShadowGuard; // how much AO is held back in the deep shadows
uniform float uDither; // per-frame rotation for the contact spiral
varying vec2 vUv;
/*__DEPTH_GLSL__*/
/*__LUMA_GLSL__*/

#ifdef USE_AO
// Reject half-resolution samples across depth discontinuities before interpolation.
float sampleAO(vec2 uv, float depth) {
  vec2 size = vec2(textureSize(tAO, 0));
  vec2 pos = uv * size - 0.5;
  vec2 base = floor(pos);
  vec2 f = fract(pos);
  float total = 0.0;
  float weightSum = 0.0;
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 tap = (clamp(base + offset, vec2(0.0), size - 1.0) + 0.5) / size;
      vec2 bilinear = mix(1.0 - f, f, offset);
      float delta = abs(linearDepth(tap) - depth);
      float weight =
        bilinear.x *
        bilinear.y *
        (1.0 - smoothstep(0.015, max(0.06, 0.025 * depth), delta));
      total += texture(tAO, tap).r * weight;
      weightSum += weight;
    }
  }
  return mix(
    1.0,
    total / max(weightSum, 1e-4),
    smoothstep(0.0, 0.08, weightSum)
  );
}
#endif

vec3 viewPos(vec2 uv, float z) {
  return vec3((uv * 2.0 - 1.0) * uProjXY * z, -z);
}

// 8-tap Alchemy AO (McGuire 2011) at ~0.3 m for the floor gap that broad GTAO misses.
float contactAO(vec2 uv, float zC, float dither) {
  float R = uContactRadius;
  float radPx = R / (max(zC, 0.2) * max(uProjXY.y, 1e-4)) * 0.5 / uTexel.y;
  // Cap the screen radius and shrink the world radius with it, or a cockpit
  // camera close to the gloves crushes the whole near field with contact AO.
  if (radPx > uContactMaxPx) {
    R *= uContactMaxPx / radPx;
    radPx = uContactMaxPx;
  }
  if (radPx < 2.0) return 1.0;
  vec3 nV = texture(tNormal, uv).xyz * 2.0 - 1.0;
  if (dot(nV, nV) < 0.1) return 1.0; // sky / cleared g-buffer
  nV = normalize(nV);
  vec3 pC = viewPos(uv, zC);
  float occ = 0.0;
  const float GA = 2.39996323;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0;
    float a = (float(i) + dither) * GA;
    vec2 o = vec2(cos(a), sin(a)) * (radPx * sqrt(t)) * uTexel;
    float zS = linearDepth(uv + o);
    vec3 v = viewPos(uv + o, zS) - pC;
    float vv = dot(v, v);
    // World-distance falloff: a far occluder at a near screen offset contributes nothing.
    float fall = clamp(1.0 - vv / (R * R), 0.0, 1.0);
    occ += fall * max(0.0, dot(v, nV) - 0.02 * zC) / (vv + 0.02);
  }
  return clamp(1.0 - uContactStrength * occ * 0.125, 0.0, 1.0);
}

/*__TAA_GLSL__*/

void main() {
  vec3 c = texture(tCurrent, vUv).rgb;

  // Fold AO into the neighbourhood too so variance clipping accumulates AO.
  float aoT = 1.0;
  float rawC = rawDepth(vUv);
  float zAO = rawToLinearDepth(rawC);
  #ifdef USE_AO
  if (rawC < 0.999999) aoT = sampleAO(vUv, zAO);
  #endif
  #ifdef USE_CONTACT
  if (zAO < uContactFar) aoT = min(aoT, contactAO(vUv, zAO, uDither));
  #endif

  // Suppress AO on deep shadows to preserve form.
  float aoMul = mix(
    1.0,
    aoT,
    uAO * mix(uShadowGuard, 1.0, smoothstep(0.012, 0.11, luma(c)))
  );
  c *= aoMul;

  gl_FragColor = vec4(resolveTAA(vUv, c, rawC, aoMul), 1.0);
}
