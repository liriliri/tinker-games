uniform sampler2D uMap;
uniform float uTime;
uniform vec3 uColour;
uniform vec3 uFogColour;
uniform float uFogDensity;

varying vec2 vUv;
varying float vAge;
varying float vIntensity;
varying float vViewZ;

void main() {
  if (vIntensity <= 0.004 || vAge >= 1.0) discard;

  // Soft ribbon edge across width (0..1).
  float edge = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
  edge = edge * edge;

  vec2 nUv = vec2(vUv.x * 0.5 + uTime * 0.08, vUv.y * 0.5);
  vec2 nUv2 = vec2(vUv.x * 0.27 - uTime * 0.04 + 0.5, vUv.y * 0.5 + 0.5);
  float n1 = texture2D(uMap, fract(nUv)).g;
  float n2 = texture2D(uMap, fract(nUv2)).b;
  float noise = mix(n1, n2, 0.45);

  float late = smoothstep(0.2, 1.0, vAge);
  float erode = mix(
    1.0,
    smoothstep(late * 0.62, late * 0.62 + 0.36, noise + edge * 0.38),
    late
  );
  float endFade =
    smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
  float lifeFade =
    (1.0 - smoothstep(0.25, 1.0, vAge)) * smoothstep(0.0, 0.09, vAge);
  float alpha = edge * endFade * erode * lifeFade * vIntensity * 0.72;
  if (alpha < 0.004) discard;

  float fogF = 1.0 - exp(-vViewZ * vViewZ * uFogDensity * uFogDensity);
  vec3 col = mix(uColour, uFogColour, fogF * 0.88);
  gl_FragColor = vec4(col, alpha);
}
