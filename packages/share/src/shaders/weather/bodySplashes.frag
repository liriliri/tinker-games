varying float opacity;
varying float ring;

void main() {
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  uv.y *= 1.0 + ring * 1.7;
  float d = length(uv);
  float alpha =
    (1.0 - smoothstep(0.38, 1.0, d)) * mix(1.0, smoothstep(0.2, 0.6, d), ring);
  gl_FragColor = vec4(1.25, 1.42, 1.58, alpha * opacity);
}
