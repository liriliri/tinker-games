uniform float uTime;
attribute vec4 aOrigin;
attribute vec4 aDrift;
attribute vec4 aShape;
attribute vec3 aContact;
varying vec2 vLocalUV;
varying vec2 vNoiseUV;
varying vec3 vCloud;

void main() {
  float elapsed = uTime - aOrigin.w;
  if (elapsed < 0.0 || elapsed >= aDrift.w || aShape.z < 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCloud = vec3(0.0);
    return;
  }
  float a = clamp(elapsed / max(aDrift.w, 0.001), 0.0, 1.0);
  float seed = aShape.w;
  float pool = roadPuddleCoverage(aContact.xy);
  if (aContact.z > 0.5) {
    // Ballistic sheet breaking up into drops, elongated along projected velocity.
    vec3 jet = aOrigin.xyz + elapsed * aDrift.xyz;
    jet.y -= 5.8 * elapsed * elapsed;
    vec4 eye = modelViewMatrix * vec4(jet, 1.0);
    vec2 flow = (mat3(modelViewMatrix) *
      (aDrift.xyz - vec3(0.0, 11.6 * elapsed, 0.0))).xy;
    vec2 dir = flow / max(length(flow), 0.001);
    vec2 across = vec2(dir.y, -dir.x);
    float stretch = 1.4 + min(4.0, length(flow) * 0.16) * (1.0 - a);
    eye.xy +=
      (across * position.x + dir * position.y * stretch) *
      aShape.x *
      (1.0 + pool);
    vLocalUV = position.xy;
    vNoiseUV = vec2(0.0);
    vCloud = vec3(
      aShape.z * (0.12 + pool) * (1.0 - a) * smoothstep(1.5, 4.0, -eye.z),
      seed,
      -1.0
    );
    gl_Position = projectionMatrix * eye;
    return;
  }
  float advect = elapsed / (1.0 + elapsed * 2.4);
  vec3 center = aOrigin.xyz + aDrift.xyz * advect;
  center.y -= elapsed * elapsed * 0.55;
  float spread = (0.87 + 0.52 * pool) * elapsed * (1.25 + 0.9 * advect);
  vec2 radii = aShape.xy + vec2(spread, spread * 0.62);

  vec4 mv = modelViewMatrix * vec4(center, 1.0);
  float z = -mv.z;
  if (z < 0.25) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCloud = vec3(0.0);
    return;
  }

  float nearFade = smoothstep(0.6, 2.2 + radii.x * 0.5, z);
  float farFade = 1.0 - smoothstep(75.0, 185.0, z);
  float alpha =
    aShape.z *
    (0.86 + 1.25 * pool) *
    nearFade *
    farFade *
    pow(max(0.0, 1.0 - a), 1.55) /
    (1.0 + spread * 0.85);
  if (alpha < 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCloud = vec3(0.0);
    return;
  }

  vec2 p = position.xy;
  mv.xy += p * radii;
  gl_Position = projectionMatrix * mv;

  float rot = seed * 28.0 + a * (mod(seed * 100.0, 2.0) > 1.0 ? 1.4 : -1.4);
  float c = cos(rot);
  float s = sin(rot);
  vec2 w = mat2(c, s, -s, c) * p;
  vLocalUV = p;
  vNoiseUV = w * 0.34 + vec2(seed * 17.0, seed * 7.0) + vec2(0.04, 0.08) * a;
  vCloud = vec3(alpha, seed, a);
}
