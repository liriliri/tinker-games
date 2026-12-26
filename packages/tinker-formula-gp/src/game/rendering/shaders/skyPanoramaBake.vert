varying vec3 vDir;

void main() {
  vec2 uv = position.xy * 0.5 + 0.5;
  float az = (uv.x - 0.5) * 6.28318530718;
  float a = HORIZON_WARP;
  float t = clamp(uv.y, 0.0, 1.0);
  float y = a * t / (1.0 - (1.0 - a) * t);
  float r = sqrt(max(0.0, 1.0 - y * y));
  vDir = vec3(sin(az) * r, y, -cos(az) * r);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
