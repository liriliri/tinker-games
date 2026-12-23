const float PI = 3.141592653589793;
const float R_GROUND = 6360000.0;
const float R_TOP = 6420000.0;
const vec3 BETA_R = vec3(5.802e-6, 13.558e-6, 33.1e-6);
// Aerosol extinction is stronger in blue, warming the horizon along long sightlines.
const vec3 BETA_M_S = 3.996e-6 * vec3(0.93, 1.0, 1.09);
const vec3 BETA_M_E = 4.44e-6 * vec3(0.93, 1.0, 1.09);
const vec3 BETA_O = vec3(0.650e-6, 1.881e-6, 0.085e-6);
const float H_RAYLEIGH = 8000.0;
const float H_MIE = 1200.0;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float luma(vec3 c) {
  return dot(c, LUMA);
}

// Ozone peaks at 25 km, shaping the blue of twilight.
vec3 speciesDensity(float h) {
  return vec3(
    exp(-h / H_RAYLEIGH),
    exp(-h / H_MIE) * uTurbidity * (1.0 / 2.4),
    max(0.0, 1.0 - abs(h - 25000.0) / 15000.0)
  );
}

vec3 extinction(vec3 od) {
  return exp(-(BETA_R * od.x + BETA_M_E * od.y + BETA_O * od.z));
}

float raySphereFar(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float c = dot(o, o) - r * r;
  float disc = b * b - c;
  if (disc < 0.0) return -1.0;
  return -b + sqrt(disc);
}

float raySphereNear(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  float c = dot(o, o) - r * r;
  float disc = b * b - c;
  if (disc < 0.0) return -1.0;
  float t = -b - sqrt(disc);
  return t;
}

float rayleighPhase(float mu) {
  return 3.0 / (16.0 * PI) * (1.0 + mu * mu);
}

float hgPhase(float mu, float g) {
  float g2 = g * g;
  return 1.0 /
  (4.0 * PI) *
  (1.0 - g2) /
  pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5);
}

vec3 sunTransmittance(vec3 p, vec3 dir) {
  if (raySphereNear(p, dir, R_GROUND) > 0.0) return vec3(0.0);
  float t = raySphereFar(p, dir, R_TOP);
  if (t <= 0.0) return vec3(1.0);
  float ds = t / float(ATMO_LIGHT_STEPS);
  vec3 od = vec3(0.0);
  for (int i = 0; i < ATMO_LIGHT_STEPS; i++) {
    vec3 q = p + dir * ((float(i) + 0.5) * ds);
    od += speciesDensity(length(q) - R_GROUND) * ds;
  }
  return extinction(od);
}

vec3 atmosphereRadiance(
  vec3 ro,
  vec3 rd,
  vec3 sun,
  float tMaxLimit,
  out vec3 outTransmittance
) {
  float tMax = raySphereFar(ro, rd, R_TOP);
  float tGround = raySphereNear(ro, rd, R_GROUND);
  bool hitGround = tGround > 0.0;
  if (hitGround) tMax = min(tMax, tGround);
  tMax = min(tMax, tMaxLimit);

  float mu = dot(rd, sun);
  float pr = rayleighPhase(mu);
  float pm = hgPhase(mu, uMieG);

  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  vec3 od = vec3(0.0);
  vec3 tr = vec3(1.0);

  // Quadratic spacing concentrates samples in the dense lower atmosphere.
  float prev = 0.0;
  for (int i = 0; i < ATMO_STEPS; i++) {
    float f1 = float(i + 1) / float(ATMO_STEPS);
    float t1 = tMax * f1 * f1;
    float seg = t1 - prev;
    vec3 p = ro + rd * (prev + seg * 0.5);
    prev = t1;

    vec3 d = speciesDensity(length(p) - R_GROUND) * seg;
    od += d;
    tr = extinction(od);
    vec3 ts = sunTransmittance(p, sun);
    sumR += d.x * tr * ts;
    sumM += d.y * tr * ts;
  }

  outTransmittance = tr;

  vec3 single = sumR * BETA_R * pr + sumM * BETA_M_S * pm;
  // Approximate repeated scattering to keep shadows from becoming too dark and saturated.
  vec3 multi =
    (sumR * BETA_R + sumM * BETA_M_S * 0.5) * (uMultiScatter / (4.0 * PI));

  // Achromatic aerosol scattering adds a pale horizon without bleaching the zenith.
  multi += sumM * (BETA_M_S.g * uHazeMulti / (4.0 * PI));

  vec3 L = (single + multi) * uSunIrradiance;

  if (hitGround) {
    // Ground bounce lights the lower hemisphere of the environment map.
    vec3 g = ro + rd * tMax;
    vec3 n = normalize(g);
    vec3 gs = sunTransmittance(g, sun);
    L +=
      tr *
      uGroundColour *
      uSunIrradiance *
      (max(0.0, dot(n, sun)) * gs + vec3(0.05)) /
      PI;
  }
  return L;
}
