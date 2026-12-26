uniform float uTime;
attribute vec4 aOrigin;
attribute vec4 aDrift;
attribute vec4 aShape;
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
  float advect = elapsed / (1.0 + elapsed * 2.4);
  vec3 center = aOrigin.xyz + aDrift.xyz * advect;
  center.y -= elapsed * elapsed * 0.55;
  float spread = elapsed * (1.25 + 0.9 * advect);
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
