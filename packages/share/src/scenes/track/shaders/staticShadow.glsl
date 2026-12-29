// Blend the 5-tap kernel into [1,3,5,6,5,3,1] without a visible distance step.
// Each linear comparison covers a pair, including the subtexel shift.
void shadowAxis(
  float center,
  float f,
  float wide,
  float size,
  out vec4 uv,
  out vec4 weights
) {
  vec4 even = vec4(0.0, 3.0, 3.0, 0.0) + wide * vec4(1.0, 2.0, 2.0, 1.0);
  vec4 odd = vec4(1.0, 4.0, 1.0, 0.0) + wide * vec4(2.0, 2.0, 2.0, 0.0);
  vec4 second = mix(odd, even, f);
  vec4 sum = mix(even, vec4(0.0, odd.xyz), f) + second;
  uv =
    (center + vec4(-3.0, -1.0, 1.0, 3.0) + second / max(sum, vec4(1e-6))) /
    size;
  weights = sum / (12.0 + 12.0 * wide);
}

float shadowRow(vec4 x, float y, float z, vec4 weights) {
  return dot(
    weights,
    vec4(
      texture(uStaticShadowDepth, vec3(x.x, y, z)),
      texture(uStaticShadowDepth, vec3(x.y, y, z)),
      texture(uStaticShadowDepth, vec3(x.z, y, z)),
      texture(uStaticShadowDepth, vec3(x.w, y, z))
    )
  );
}

float nearShadow(vec2 center, vec2 f, vec2 size, float z, float wide) {
  vec4 x, y, wx, wy;
  shadowAxis(center.x, f.x, wide, size.x, x, wx);
  shadowAxis(center.y, f.y, wide, size.y, y, wy);
  return dot(
    wy,
    vec4(
      shadowRow(x, y.x, z, wx),
      shadowRow(x, y.y, z, wx),
      shadowRow(x, y.z, z, wx),
      shadowRow(x, y.w, z, wx)
    )
  );
}
