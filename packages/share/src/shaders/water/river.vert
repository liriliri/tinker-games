uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vCrest;

const int ITER = 3;
const float SEA_HEIGHT = 0.017;
const float SEA_CHOPPY = 2.2;
const float SEA_SPEED = 0.88;
const float SEA_FREQ = 5.2;
const mat2 octave_m = mat2(
   1.6,  1.2,
  -1.2,  1.6
);

/*__WATER_NOISE_GLSL__*/

float seaHeight(vec2 p) {
  vec2 uv = p;
  uv.x *= 0.75;
  float freq = SEA_FREQ;
  float amp = SEA_HEIGHT;
  float choppy = SEA_CHOPPY;
  float seaTime = uTime * SEA_SPEED;
  float h = 0.0;
  for (int i = 0; i < ITER; i++) {
    float d = sea_octave((uv + seaTime) * freq, choppy);
    d += sea_octave((uv - seaTime) * freq, choppy);
    h += d * amp;
    uv *= octave_m;
    freq *= 1.9;
    amp *= 0.22;
    choppy = mix(choppy, 1.0, 0.2);
  }
  return h;
}

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  float h = seaHeight(world.xz);
  float eps = 0.05;
  float hx = seaHeight(world.xz + vec2(eps, 0.0));
  float hz = seaHeight(world.xz + vec2(0.0, eps));
  vNormal = normalize(vec3(h - hx, eps, h - hz));
  vCrest = clamp(h / max(SEA_HEIGHT, 1e-3), 0.0, 1.0);
  world.y += h;
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
