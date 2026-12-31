varying vec3 vShell;
// Accumulated flow, normalized speed (-1 when dry), exterior view.
uniform vec3 uBodyRain;

vec3 rainSeed(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1137, 0.1379));
  p += dot(p, p.yzx + 31.32);
  return fract((p.xxy + p.yzz) * p.zyx);
}

#ifdef WET_GLOVES
// Drops cling, release and evaporate independently. A fresh impact can
// land elsewhere in the patch once the previous trail has faded.
vec2 shellDrop(vec2 uv, float runoff) {
  vec2 cell = floor(uv);
  vec3 timing = rainSeed(cell + 17.3);
  float cycle = uBodyRain.x * mix(0.17, 0.54, timing.x) + timing.y;
  float age = fract(cycle);
  vec3 seed = rainSeed(cell + floor(cycle) * vec2(8.1, 3.7));
  float life = smoothstep(0.0, 0.13, age) * (1.0 - smoothstep(0.67, 1.0, age));
  life *= smoothstep(0.15 + runoff * 0.39, 0.78, seed.z);
  float slide = smoothstep(0.22 + timing.z * 0.32, 0.96, age);
  float travel = slide * mix(0.035 * (1.0 - uBodyRain.z), 0.49, runoff);
  vec2 center = vec2(
    0.17 + 0.66 * seed.x,
    0.15 + seed.y * (0.64 - runoff * 0.48)
  );
  vec2 delta = fract(uv) - center;
  delta.x += runoff * 0.045 * sin(delta.y * 10.0 + timing.y * 6.28);
  delta.y -= travel;
  float size = mix(0.045, 0.141, timing.z * timing.z);
  float tail = clamp(-delta.y / max(0.001, travel), 0.0, 1.0);
  delta.y += tail * travel;
  vec2 q =
    delta * vec2(1.0, 1.0 + runoff * 0.75) / (size * (1.0 - 0.78 * tail));
  float cover = life * (1.0 - smoothstep(0.32, 1.12, dot(q, q)));
  cover *= 1.0 - 0.92 * tail;
  float shine = max(0.0, 1.0 - length(q - vec2(-0.23, 0.37)) * 1.48);
  return vec2(cover, cover * (shine * shine + 0.09 * abs(q.x)));
}

float gloveMoisture() {
  vec3 p = vShell * 130.0;
  return 0.56 + 0.24 * sin(p.z + sin(p.y)) + 0.18 * cos(p.x * 1.4 + p.y);
}

vec3 wetShell(vec3 light, vec3 view, vec3 surfaceNormal) {
  if (uBodyRain.y < 0.0) return light;
  float grazing = 1.0 - clamp(dot(normalize(view), surfaceNormal), 0.0, 1.0);
  // The glove coordinates turn with the wheel and keep beads on the fabric.
  vec2 cloth = vec2(vShell.x + 0.42 * vShell.z, vShell.z - 0.73 * vShell.y);
  vec2 drops = shellDrop(cloth * 96.0, 0.0);
  float sheen = grazing * grazing * gloveMoisture();
  return light * (1.0 - drops.x * 0.36) +
  vec3(0.65, 0.8, 1.0) * (0.053 * sheen + 0.24 * drops.y);
}
#else
varying vec3 vShellNormal;

// Each patch has a fixed catch point. Water builds up before breaking loose;
// the thinner film behind it fragments as the head moves away.
// Return coverage and height in metres.
vec2 shellWater(vec2 panel, vec2 force, float pixel) {
  vec2 uv = panel * 9.0;
  vec2 cell = floor(uv);
  vec3 seed = rainSeed(cell + 21.6);
  float cycle = uBodyRain.x * mix(0.23, 0.61, seed.y) + seed.x;
  float age = fract(cycle);
  vec3 drop = rainSeed(cell + mod(floor(cycle), 113.0) * vec2(7.3, 3.1));
  float load = smoothstep(0.0, 0.23, age) * (1.0 - smoothstep(0.76, 1.0, age));
  float drive = length(force);
  vec2 dir = force / max(0.001, drive);
  vec2 local = fract(uv) - 0.5 - (drop.xy - 0.5) * 0.21;
  float reach = smoothstep(0.01, 0.85, drive) * (0.42 + 0.25 * drop.z);
  float slide = smoothstep(0.15 + seed.z * 0.27, 0.94, age);
  float head = reach * (slide - 0.5);
  float along = dot(local, dir);
  float across = dot(local, vec2(-dir.y, dir.x));
  across += 0.009 * sin(along * 15.0 + seed.y * 6.28) * reach;
  float radius = mix(0.016, 0.044, drop.z) * (0.55 + 0.45 * load);
  float width = max(radius, pixel * 5.5);
  float taper = smoothstep(0.0, 0.33, head - along);
  float neck =
    width *
    mix(0.63, 0.21, taper) *
    (0.9 + 0.1 * sin(along * 69.0 + drop.x * 8.0));
  float trail =
    (1.0 - smoothstep(0.0, neck, abs(across))) *
    smoothstep(-0.5 * reach, 0.035 - 0.5 * reach, along) *
    (1.0 - smoothstep(-0.01, 0.0, along - head)) *
    (1.0 - taper);
  vec2 q = vec2(across, (along - head) / (1.0 + reach)) / width;
  float bead = 1.0 - smoothstep(0.0, 1.0, dot(q, q));
  float wet =
    max(bead, trail * 0.76) *
    load *
    smoothstep(0.02, 0.18, drive) *
    smoothstep(0.04, 0.46, drop.z) *
    radius /
    width;

  // Small pinned beads have a separate clock and stay in place under airflow.
  vec2 fine = panel * 47.0;
  vec3 spot = rainSeed(floor(fine));
  float t = fract(spot.z + uBodyRain.x * (0.06 + spot.x * 0.08));
  float r = mix(0.034, 0.124, spot.z * spot.z);
  float aa = max(r, pixel * 29.0);
  vec2 d = (fract(fine) - 0.18 - 0.64 * spot.xy) / aa;
  float pin =
    (1.0 - smoothstep(0.0, 1.0, dot(d, d))) *
    r /
    aa *
    smoothstep(0.0, 0.2, t) *
    (1.0 - smoothstep(0.69, 1.0, t));
  return max(vec2(wet, wet * radius * 0.043), vec2(pin, pin * r * 0.01));
}

vec2 bodyWater() {
  vec3 n = normalize(vShellNormal);
  float pixel = max(length(dFdx(vShell)), length(dFdy(vShell)));
  float visible = 1.0 - smoothstep(0.005, 0.019, pixel);
  if (visible <= 0.0) return vec2(0.0);
  vec3 force = vec3(0.0, -0.62, 3.8 * uBodyRain.y * uBodyRain.y);
  force -= n * dot(n, force);
  vec3 w = pow(abs(n), vec3(6.0));
  w /= max(dot(w, vec3(1.0)), 0.001);
  vec2 water = vec2(0.0);
  if (w.x > 0.003) water += w.x * shellWater(vShell.zy, force.zy, pixel);
  if (w.y > 0.003) water += w.y * shellWater(vShell.xz, force.xz, pixel);
  if (w.z > 0.003) water += w.z * shellWater(vShell.xy, force.xy, pixel);
  return water * visible;
}

// Recover the surface gradient from the same water height on each material.
vec3 waterGradient(vec3 p, vec3 n, float height) {
  vec3 dx = dFdx(p),
    dy = dFdy(p);
  vec3 a = cross(dy, n),
    b = cross(n, dx);
  float det = dot(dx, a);
  vec3 grad = (dFdx(height) * a + dFdy(height) * b) * sign(det);
  return grad / max(max(abs(det), 1e-10), length(grad) * 1.8);
}
#endif
