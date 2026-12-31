uniform vec3 uColour;
uniform float uIntensity;
uniform float uFogDensity;
varying vec2 vUv;
varying float vZ;
void main() {
  // v = 0 at the diffuser, 1 at the trail end; the peak must sit in the beam, since
  // v ~ 0.05 (0.26 m behind the diffuser) stays occluded under the floor.
  float v = vUv.y;
  float halfW = mix(0.3, 1.0, pow(v, 0.55));
  float across = clamp(1.0 - abs(vUv.x * 2.0 - 1.0) / halfW, 0.0, 1.0);
  float along = pow(1.0 - v, 1.5) * smoothstep(0.0, 0.17, v);
  float a = across * across * along;
  a *= exp(-vZ * vZ * uFogDensity * uFogDensity);
  if (a < 0.002) discard;
  // uIntensity peaks near 1.05; 0.42 over 0.03-0.06 linear tarmac gives ~0.21 red,
  // staying under the 1.25 bloom threshold.
  gl_FragColor = vec4(uColour * (a * uIntensity * 0.42), 1.0);
}
