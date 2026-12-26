varying vec2 offset;
varying vec2 travel;
varying float intensity;

void main() {
  float len2 = dot(travel, travel);
  float t = clamp(dot(offset, travel) / max(len2, 0.0001), 0.0, 1.0);
  vec2 delta = offset - t * travel;
  float halo = exp(-5.5 * dot(offset, offset));
  float streak =
    exp(-29.0 * dot(delta, delta)) * (1.0 - t) * smoothstep(0.0, 0.4, len2);
  float power = (0.85 * halo + 1.1 * streak) * intensity;
  gl_FragColor = vec4(vec3(1.0, 0.012, 0.005) * power, 1.0);
}
