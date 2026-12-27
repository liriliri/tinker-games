uniform float time, speed, height;
varying float opacity;
varying float ring;

void main() {
  float site = float(gl_VertexID / PARTICLES);
  int part = gl_VertexID % PARTICLES;
  float seed = fract(sin(site * 43.71 + 1.0) * 3421.47);
  float period = mix(0.53, 1.7, seed);
  float clock = time + period * fract(site * 0.618);
  float t = mod(clock, period) - 0.045;
  float angle = seed * 6.28 + float(part) * 2.09 + floor(clock / period);
  vec3 p = position;
  float radius = 0.0022;
  ring = 0.0;
  opacity = 0.0;
  if (part == 0 && t < 0.0) {
    p += vec3(0.0, -7.5, speed * 0.48) * t;
    opacity = 0.32 * smoothstep(-0.045, -0.01, t);
  } else if (part == 1 && t >= 0.0 && t < 0.045) {
    float age = t / 0.045;
    radius = 0.003 + 0.007 * age;
    p.y += 0.001;
    ring = 1.0;
    opacity = 0.55 * (1.0 - age);
  } else if (part >= 2 && t >= 0.0 && t < 0.12) {
    float lift = 0.58 + 0.43 * fract(angle * 4.8);
    p.y += t * (lift - 4.905 * t);
    p.xz += t * vec2(0.19 * cos(angle), 0.2 * sin(angle) + speed * t * 0.12);
    opacity = 0.82 * (1.0 - smoothstep(0.034, 0.12, t)) * step(position.y, p.y);
    radius *= 0.82;
  }
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(
    radius * height * projectionMatrix[1][1] / max(clip.w, 0.1),
    3.5,
    21.0
  );
  gl_Position = opacity > 0.0 ? clip : vec4(2.0, 2.0, 2.0, 1.0);
}
