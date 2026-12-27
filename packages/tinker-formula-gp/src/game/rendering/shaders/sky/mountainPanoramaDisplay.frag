varying vec3 vDir;
uniform sampler2D uPano;

void main() {
  vec3 dir = normalize(vDir);
  float az = atan(dir.x, -dir.z);
  float u = fract(az / 6.28318530718 + 0.5);
  float v = (dir.y - MIN_Y) / RANGE_Y;
  // Compute derivatives in uniform control flow before any discard (GLSL requirement),
  // and wrap horizontal gradients so the 360° seam stays invisible.
  vec2 uv = vec2(u, v);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  dx.x = fract(dx.x + 0.5) - 0.5;
  dy.x = fract(dy.x + 0.5) - 0.5;
  if (dir.y > MAX_Y || dir.y < MIN_Y) discard;
  vec4 tex = textureGrad(uPano, uv, dx, dy);
  if (tex.a < 0.01) discard;
  float edge = smoothstep(0.08, 0.88, tex.a);
  gl_FragColor = vec4(tex.rgb / max(tex.a, 0.05), edge);
}
