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
float contactAO(vec2 uv, float zC) {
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
  // Bias follows the projected pixel footprint, capped inside the contact
  // radius. A depth-relative bias used to reject every tap beyond 20 m.
  float bias = min(0.1 * R, max(0.006, 0.55 * R / radPx));
  float occ = 0.0;
  const float GA = 2.39996323;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0;
    // A fixed spiral keeps the same neighbours on a stationary surface.
    float a = (float(i) + 0.5) * GA;
    // Concentrate taps near the contact line, retaining the outer taps for
    // broad seams. Smoothly taper the footprint as it approaches two pixels.
    vec2 o = vec2(cos(a), sin(a)) * (radPx * mix(t, sqrt(t), 0.3)) * uTexel;
    // Depth is nearest-filtered. Reconstruct the same pixel centre so flat
    // ground at grazing angles cannot occlude itself through rounding error.
    vec2 tap = (floor((uv + o) / uTexel) + 0.5) * uTexel;
    tap = clamp(tap, 0.5 * uTexel, 1.0 - 0.5 * uTexel);
    float zS = linearDepth(tap);
    vec3 v = viewPos(tap, zS) - pC;
    float vv = dot(v, v);
    // World-distance falloff: a far occluder at a near screen offset contributes nothing.
    float fall = clamp(1.0 - vv / (R * R), 0.0, 1.0);
    occ += fall * max(0.0, dot(v, nV) - bias) / (vv + 0.02);
  }
  float fade =
    smoothstep(2.0, 4.0, radPx) *
    (1.0 - smoothstep(0.75 * uContactFar, uContactFar, zC));
  return 1.0 - fade * min(0.55, uContactStrength * occ * 0.125);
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
  if (zAO < uContactFar) aoT = min(aoT, contactAO(vUv, zAO));
  #endif

  // Suppress AO on deep shadows to preserve form.
  float aoMul = mix(
    1.0,
    aoT,
    uAO * mix(uShadowGuard, 1.0, smoothstep(0.012, 0.11, luma(c)))
  );
  // The colour history is clipped against a neighbourhood shaded with the
  // current AO. Stabilise AO separately in the history's unused alpha channel.
  #if defined(USE_CONTACT) || defined(USE_AO)
  if (uBlend > 0.0 && zAO < uContactFar) {
    vec2 velocity = texture(tVelocity, vUv).xy;
    vec2 previous = vUv - velocity;
    float speed = length(velocity / uTexel);
    if (
      speed < 6.0 &&
      all(greaterThan(previous, vec2(0.0))) &&
      all(lessThan(previous, vec2(1.0)))
    ) {
      float oldAO = texture(tHistory, previous).a;
      float trust =
        (1.0 - smoothstep(0.5, 6.0, speed)) *
        (1.0 - smoothstep(0.12, 0.32, abs(oldAO - aoMul)));
      aoMul = mix(aoMul, oldAO, 0.85 * trust);
    }
  }
  #endif
  c *= aoMul;

  gl_FragColor = vec4(resolveTAA(vUv, c, rawC, aoMul), aoMul);
}
