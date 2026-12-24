attribute float aSize;
attribute float aLife; // 0 = born, 1 = dead
attribute vec3 aColour;
attribute float aSeed;
attribute vec3 aVel;
attribute float aAlpha;

uniform float uPixelScale; // drawingBufferHeight / (2 tan(fov/2))
uniform float uStretch; // seconds of velocity the streak spans (0 = round)
uniform vec2 uHalfRes;
uniform vec3 uCamVel; // world m/s of the camera itself
uniform float uCamRel; // 1 = streak along APPARENT motion, 0 = world motion
uniform float uMaxStreak; // pixel cap on the streak (also caps sprite fill)
uniform float uMaxPx; // 0 = unbounded; else fade out as the sprite fills the frame, so nothing sits on the lens

varying float vLife;
varying vec3 vColour;
varying float vSeed;
varying float vViewZ;
varying float vRadius;
varying float vSizePx;
varying float vLenPx;
varying vec2 vDir;
varying float vAlpha;
varying float vBig;

void main() {
  vLife = aLife;
  vColour = aColour;
  vSeed = aSeed;
  vAlpha = aAlpha;
  vRadius = aSize;

  if (aLife >= 1.0) {
    // parked: never rasterise
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  float lenPx = 0.0;
  vec2 dir = vec2(0.0, 1.0);

  #ifdef STRETCH
  // Streak along apparent motion, not world motion: a shutter smear is the path
  // traced across the sensor, so velocity is relative to the camera.
  vec3 sVel = aVel - uCamVel * uCamRel;
  vec4 mvH = modelViewMatrix * vec4(position, 1.0);
  vec4 mvT = modelViewMatrix * vec4(position - sVel * uStretch, 1.0);
  vec4 cH = projectionMatrix * mvH;
  vec4 cT = projectionMatrix * mvT;
  vec2 d = (cH.xy / max(cH.w, 1e-4) - cT.xy / max(cT.w, 1e-4)) * uHalfRes;
  lenPx = min(length(d), uMaxStreak);
  if (lenPx > 0.75) dir = d / lenPx;
  else lenPx = 0.0;
  #endif

  // Sprite stays centred on the particle's true position with the capsule
  // one-sided inside it (see FRAG); centring mid-streak pushes a ground-skimming
  // spark below the tarmac.
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;

  float px = aSize * uPixelScale / max(-mv.z, 0.35);
  // Screen-size ceiling: a world-space sprite the camera drives into grows without
  // bound. Fade it out as it approaches the cap, computed before the streak.
  vBig = 1.0;
  if (uMaxPx > 0.0) {
    vBig = clamp((uMaxPx * 1.75 - px) / (uMaxPx * 0.75), 0.0, 1.0);
    px = min(px, uMaxPx * 1.75);
  }
  #ifdef STRETCH
  px += lenPx * 2.0;
  #endif
  vSizePx = clamp(px, 1.0, 1024.0);
  vLenPx = lenPx;
  vDir = dir;
  gl_PointSize = vSizePx;
}
