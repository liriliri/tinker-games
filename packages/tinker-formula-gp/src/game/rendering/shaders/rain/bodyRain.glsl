varying vec3 vShell;
// Accumulated flow, normalized speed (-1 when dry), exterior view.
uniform vec3 uBodyRain;

vec3 rainSeed(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1137, 0.1379));
  p += dot(p, p.yzx + 31.32);
  return fract((p.xxy + p.yzz) * p.zyx);
}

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

#ifdef WET_GLOVES
float gloveMoisture() {
  vec3 p = vShell * 130.0;
  return 0.56 + 0.24 * sin(p.z + sin(p.y)) + 0.18 * cos(p.x * 1.4 + p.y);
}
#endif

vec3 wetShell(vec3 light, vec3 view, vec3 surfaceNormal) {
  if (uBodyRain.y < 0.0) return light;
  float grazing = 1.0 - clamp(dot(normalize(view), surfaceNormal), 0.0, 1.0);
  #ifdef WET_GLOVES
  // The glove coordinates turn with the wheel and keep beads on the fabric.
  vec2 cloth = vec2(vShell.x + 0.42 * vShell.z, vShell.z - 0.73 * vShell.y);
  vec2 drops = shellDrop(cloth * 96.0, 0.0);
  float sheen = grazing * grazing * gloveMoisture();
  return light * (1.0 - drops.x * 0.36) +
  vec3(0.65, 0.8, 1.0) * (0.053 * sheen + 0.24 * drops.y);
  #else
  float distanceToEye = length(view);
  // Use height along the post and hoop, then follow the sloping tub aft.
  bool halo = vShell.y > 0.54 && abs(vShell.x) < 0.37 && vShell.z > -0.99;
  vec2 panel = halo
    ? vec2(vShell.x, -vShell.y + 0.3 * vShell.z)
    : vec2(vShell.x + 0.35 * vShell.y, vShell.z - 0.65 * vShell.y);
  // Map the curved rim along its length so the runoff stays visible edge-on.
  bool rail =
    abs(vShell.x) > 0.1 &&
    abs(vShell.x) < 0.31 &&
    vShell.y > 0.46 &&
    vShell.y < 0.68 &&
    vShell.z > -0.74 &&
    vShell.z < 0.1;
  if (rail)
    panel = vec2(
      vShell.x + sign(vShell.x) * vShell.y * 0.52,
      vShell.z - vShell.y * 0.7
    );
  bool exterior = uBodyRain.z > 0.5;
  float flowStrength = 1.0;
  float flowDirection = 1.0;
  if (exterior) {
    // Project onto the dominant face so the rear wing and sidepods have
    // the same bead scale as the engine cover, even on vertical panels.
    vec3 axis = abs(cross(dFdx(vShell), dFdy(vShell)));
    // Measure the rise along local +Z after the flap hinge has rotated.
    // Camera translation cancels when differentiating relative height.
    float height = dot(-view, viewMatrix[1].xyz);
    vec3 slope = cross(
      dFdx(vec3(vShell.xz, height)),
      dFdy(vec3(vShell.xz, height))
    );
    if (axis.y >= max(axis.x, axis.z)) {
      float rise = -slope.y * sign(slope.z) / max(abs(slope.z), 1e-12);
      panel = vShell.xz;
      if (rise > 0.04) flowDirection = -1.0;
      // Fade through the reversal so opening DRS cannot flip a visible trail.
      flowStrength = smoothstep(0.0, 0.04, abs(rise - 0.04));
      flowStrength *= max(uBodyRain.y, smoothstep(0.01, 0.2, abs(rise)));
    } else if (axis.x > axis.z) panel = vec2(vShell.z, -vShell.y);
    else panel = vec2(vShell.x, -vShell.y);
  }
  float footprint = length(fwidth(panel));
  float visible = exterior
    ? (1.0 - smoothstep(0.011, 0.031, footprint)) *
    (1.0 - smoothstep(9.0, 22.0, distanceToEye))
    : (1.0 - smoothstep(0.001, 0.005, footprint)) *
    (1.0 - smoothstep(1.8, 4.0, distanceToEye));
  if (visible < 0.001) return light;
  // Keep thin rivulets resolved at chase distance without moving their paths.
  float chase = exterior ? smoothstep(1.45, 3.6, distanceToEye) : 0.0;
  vec2 beads = shellDrop(panel * (exterior ? 34.0 : 78.0), 0.0);
  vec2 run = panel;
  run.x += 0.0012 * sin(panel.y * 111.0 + panel.x * 65.0);
  vec2 streams = exterior ? vec2(0.0) : shellDrop(run * vec2(43.0, 21.0), 1.0);
  if (exterior || rail || halo) {
    vec2 flow = panel * (exterior ? vec2(12.0, 6.0) : vec2(36.0, 8.0));
    flow.y *= flowDirection;
    flow.x += 0.05 * sin(flow.y * 5.0 + panel.x * 71.0);
    vec3 seed = rainSeed(floor(flow) + 5.2);
    float age = fract(uBodyRain.x * mix(0.28, 0.68, seed.z) + seed.x);
    float head = 0.13 + 0.76 * smoothstep(0.12, 0.85, age);
    vec2 delta = fract(flow) - vec2(0.21 + 0.58 * seed.y, head);
    float width = exterior
      ? mix(0.014, 0.033, seed.x) * (1.0 + 0.95 * chase)
      : mix(0.036, 0.078, seed.x);
    float lengthScale = exterior ? mix(0.28, 0.65, seed.y) + 0.46 * chase : 1.0;
    float trail =
      smoothstep(0.09, 0.34, fract(flow.y)) *
      smoothstep(-0.38 * lengthScale, -0.04 * lengthScale, delta.y) *
      (1.0 - smoothstep(-0.02, 0.0, delta.y));
    float life =
      smoothstep(0.0, 0.13, age) * (1.0 - smoothstep(0.74, 1.0, age));
    life *= smoothstep(exterior ? 0.48 - 0.24 * chase : 0.2, 0.68, seed.z);
    float body =
      1.0 -
      smoothstep(0.45, 1.0, length(delta * vec2(1.0, 2.7)) / (width * 1.65));
    float film = (1.0 - smoothstep(0.15, 1.0, abs(delta.x) / width)) * trail;
    float reflection =
      1.0 - smoothstep(0.0, width, abs(delta.x + width * 0.45));
    vec2 rivulet = vec2(max(body, film), reflection * (body + film * 0.43));
    streams = max(streams, rivulet * life * flowStrength);
  }
  vec2 water = max(beads, streams);
  // Let the underlying paint and ambient light set the highlight level.
  float illumination = clamp(dot(light, vec3(0.21, 0.72, 0.07)), 0.0, 0.35);
  vec3 glint = vec3(0.78, 0.88, 1.0) * (0.072 + illumination * 0.4) * water.y;
  if (exterior) {
    glint +=
      vec3(0.22, 0.26, 0.3) *
      (streams.y + beads.y + 0.15 * beads.x + 0.06 * streams.x);
    glint += vec3(0.26, 0.32, 0.39) * chase * (streams.y + 0.32 * streams.x);
    glint += vec3(0.018, 0.024, 0.035) * grazing * grazing;
  } else if (rail || halo) {
    glint += vec3(0.13, 0.17, 0.21) * (streams.y + 0.45 * beads.y);
  }
  return mix(light, light * (1.0 - 0.24 * water.x) + glint, visible);
  #endif
}
