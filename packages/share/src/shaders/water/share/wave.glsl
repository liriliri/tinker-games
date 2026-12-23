const float SEA_HEIGHT = 0.18;
const float SEA_CHOPPY = 2.8;
const float SEA_SPEED = 1.15;
const float SEA_FREQ = 0.42;
const mat2 octave_m = mat2(
   1.6,  1.2,
  -1.2,  1.6
);

/*__WATER_NOISE_GLSL__*/

/**
 * * Wave height field. The octave count trades chop detail for cost.
 */
float waveHeight(vec2 p, int octaves) {
  vec2 uv = p;
  uv.x *= 0.75;
  float freq = SEA_FREQ;
  float amp = SEA_HEIGHT;
  float choppy = SEA_CHOPPY;
  float seaTime = uTime * SEA_SPEED;
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i < octaves) {
      float d = sea_octave((uv + seaTime) * freq, choppy);
      d += sea_octave((uv - seaTime) * freq, choppy);
      h += d * amp;
    }
    uv *= octave_m;
    freq *= 1.9;
    amp *= 0.22;
    choppy = mix(choppy, 1.0, 0.2);
  }
  return h;
}

/**
 * * Height and surface normal of the wave field in one call. The centre
 *    * sample doubles as the displacement height, so the vertex shader only
 *    * evaluates the field three times instead of four.
 */
vec4 waveSample(vec2 p, int octaves) {
  float e = 0.029;
  float h = waveHeight(p, octaves);
  float hx = waveHeight(p + vec2(e, 0.0), octaves);
  float hz = waveHeight(p + vec2(0.0, e), octaves);
  vec3 n = normalize(vec3(-(hx - h) * 1.15, e, -(hz - h) * 1.15));
  return vec4(h, n);
}
