float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float vnoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i);
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm3_2(vec3 p) {
  float s = vnoise3(p) * 0.5;
  p = p * 2.17 + vec3(11.3, 7.7, 5.1);
  s += vnoise3(p) * 0.25;
  return s / 0.75;
}

float fbm3_3(vec3 p) {
  float s = vnoise3(p) * 0.5;
  p = p * 2.17 + vec3(11.3, 7.7, 5.1);
  s += vnoise3(p) * 0.25;
  p = p * 2.17 + vec3(11.3, 7.7, 5.1);
  s += vnoise3(p) * 0.125;
  return s / 0.875;
}

// Interleaved gradient noise (Jimenez) offsets the ray march with little visible mottling.
float ign(vec2 pix, float frame) {
  pix += 5.588238 * frame;
  return fract(52.9829189 * fract(dot(pix, vec2(0.06711056, 0.00583715))));
}
