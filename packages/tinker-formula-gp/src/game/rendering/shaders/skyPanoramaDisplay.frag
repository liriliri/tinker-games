varying vec3 vDir;
uniform sampler2D uPano;

void main() {
  vec3 dir = normalize(vDir);
  float az = atan(dir.x, -dir.z);
  float u = fract(az / 6.28318530718 + 0.5);
  float y = clamp(dir.y, 0.0, 1.0);
  float a = HORIZON_WARP;
  float v = y / (a + (1.0 - a) * y);
  // Wrap-safe explicit gradients prevent both horizontal scanline aliasing and the 360° seam.
  vec2 uv = vec2(u, v);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  dx.x = fract(dx.x + 0.5) - 0.5;
  dy.x = fract(dy.x + 0.5) - 0.5;
  vec3 col = textureGrad(uPano, uv, dx, dy).rgb;

  // Blend away compressed grazing cloud strips right along the horizon edge.
  float edgeBand = 1.0 - smoothstep(0.0, 0.09, y);
  if (edgeBand > 0.002) {
    vec3 hBlur =
      (textureGrad(uPano, vec2(u - 0.012, v), dx, dy).rgb +
        textureGrad(uPano, vec2(u + 0.012, v), dx, dy).rgb +
        textureGrad(uPano, vec2(u, max(v, 0.01)), dx, dy).rgb) /
      3.0;
    col = mix(col, hBlur, edgeBand * 0.85);
  }

  if (dir.y < 0.0) {
    float below = smoothstep(0.0, -0.18, dir.y);
    col = mix(col, col * 0.42, below);
  }
  gl_FragColor = vec4(col, 1.0);
}
