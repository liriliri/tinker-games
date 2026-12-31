varying vec2 offset;
varying vec2 travel;
varying vec2 lampAxis;
varying float intensity;
varying float haze;

void main() {
  float len2 = dot(travel, travel);
  float t = clamp(dot(offset, travel) / max(len2, 0.0001), 0.0, 1.0);
  vec2 delta = offset - t * travel;
  float along = clamp(
    dot(offset, lampAxis) / max(dot(lampAxis, lampAxis), 0.0001),
    -1.0,
    1.0
  );
  vec2 radial = offset - along * lampAxis;
  float r2 = dot(radial, radial);
  // A tight bloom follows the LED strip. A weaker skirt spreads into mist.
  float core = exp(-mix(42.0, 12.0, haze) * r2);
  float mist = exp(-5.5 * r2) * (1.0 - smoothstep(0.64, 1.0, r2));
  float halo = (0.58 * core + 0.27 * mist) / (1.0 + length(lampAxis));
  float streak =
    exp(-29.0 * dot(delta, delta)) * (1.0 - t) * smoothstep(0.0, 0.4, len2);
  float power = (halo + 0.85 * streak * haze) * intensity * haze;
  gl_FragColor = vec4(vec3(1.0, 0.012, 0.005) * power, 1.0);
}
