varying vec3 vDir;

void main() {
  vec2 uv = position.xy * 0.5 + 0.5;
  float az = (uv.x - 0.5) * 6.28318530718;
  float y = mix(MIN_Y, MAX_Y, uv.y);
  float r = sqrt(max(0.0, 1.0 - y * y));
  // Keep interpolated azimuth independent of elevation.
  vDir = vec3(sin(az), y / r, -cos(az));
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
