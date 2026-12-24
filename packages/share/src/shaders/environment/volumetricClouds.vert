varying vec3 vDir;
void main() {
  vec2 screen = uv * 2.0 - 1.0;
  vec3 forward = normalize(vec3(-0.38, 0.23, -0.92));
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  vDir = forward + 0.86 * screen.x * right + 0.42 * screen.y * up;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
