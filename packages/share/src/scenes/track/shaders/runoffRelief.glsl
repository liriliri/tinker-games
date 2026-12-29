// The paved aggregate stores chip coverage in AO.
float stoneDepth(vec2 uv, vec2 dx, vec2 dy) {
  return clamp((1.0 - textureGrad(aoMap, uv, dx, dy).r) / 0.34, 0.0, 1.0);
}

// Trace to the first visible chip, interpolating the crossing to avoid stair steps.
vec2 stoneOffset(vec2 uv, vec3 view, float strength, vec2 dx, vec2 dy) {
  if (strength < 0.01) return vec2(0.0);
  vec2 ray = -view.xy / max(view.z, 0.38) * strength * 0.0025;
  float prev = stoneDepth(uv, dx, dy);
  for (int i = 1; i <= 6; ++i) {
    float t = float(i) / 6.0;
    float gap = stoneDepth(uv + ray * t, dx, dy) - t;
    if (gap <= 0.0) {
      return ray * (t + gap / max(prev - gap, 0.0001) / 6.0);
    }
    prev = gap;
  }
  return ray;
}

// Compare the hit with the neighbouring chip toward the sun.
float stoneShadow(vec2 uv, vec3 sun, vec2 dx, vec2 dy) {
  vec2 stepUv = sun.xy * 0.002;
  float rise = stoneDepth(uv, dx, dy) - stoneDepth(uv + stepUv, dx, dy);
  return smoothstep(0.05, 0.55, rise - 0.45 * max(sun.z, 0.0));
}
