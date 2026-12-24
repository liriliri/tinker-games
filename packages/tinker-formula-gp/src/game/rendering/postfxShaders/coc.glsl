uniform float uFocus; // metres
uniform float uFocal; // metres
uniform float uFStop;
uniform float uMaxCoC; // pixels, full-res
uniform float uThinLens; // 0 = the aperture is closed (far-field pass only)
uniform float uFarCoC; // pixels of defocus the deep distance always gets
uniform float uFarStart; // metres
uniform float uFarEnd; // metres
uniform float uNearGuard; // metres; nothing closer than this ever defocuses

float coc(float z, float pxPerUnit) {
  if (z < uNearGuard) return 0.0;
  // Signed circle of confusion in pixels; negative = in front of focus.
  float s = uFocus;
  float c = uFocal * uFocal * (z - s) / (z * uFStop * max(s - uFocal, 1e-4));
  float px = uThinLens * clamp(c / 0.024 * pxPerUnit * 0.5, -uMaxCoC, uMaxCoC);
  float far = uFarCoC * smoothstep(uFarStart, uFarEnd, z);
  // Only ever deepens the FAR side; a near-field (negative) CoC is untouched.
  return px >= 0.0
    ? min(max(px, far), uMaxCoC)
    : px;
}
