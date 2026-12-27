uniform sampler2D tScene;
uniform sampler2D tReflection;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform vec2 uClip;
varying vec2 vUv;

float viewDepth(vec2 uv) {
  float raw = texture2D(tDepth, uv).r;
  return uClip.x * uClip.y / mix(uClip.y, uClip.x, raw);
}

float surfaceWeight(vec2 uv, float depth) {
  float road = step(0.759, texture2D(tNormal, uv).a);
  return road *
  (1.0 -
    smoothstep(0.05, max(0.18, depth * 0.045), abs(viewDepth(uv) - depth)));
}

void main() {
  vec4 scene = texture2D(tScene, vUv);
  gl_FragColor = scene;
  float wetSurface = texture2D(tNormal, vUv).a;
  float puddle = clamp((wetSurface - 0.75) * 4.0, 0.0, 1.0);
  if (puddle < 0.035) return;
  float depth = viewDepth(vUv);
  if (depth > 105.0) return;

  vec2 size = vec2(textureSize(tReflection, 0));
  vec2 p = vUv * size - 0.5;
  vec2 base = floor(p);
  vec2 f = fract(p);
  vec4 accumulation = vec4(0.0);
  float weights = 0.0;
  for (int y = 0; y <= 1; y++) {
    for (int x = 0; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      vec2 uv = (clamp(base + offset, vec2(0.0), size - 1.0) + 0.5) / size;
      vec2 bilinear = mix(1.0 - f, f, offset);
      float weight = bilinear.x * bilinear.y * surfaceWeight(uv, depth);
      accumulation += texture2D(tReflection, uv) * weight;
      weights += weight;
    }
  }
  if (accumulation.a <= 0.001) return;

  // A small cross filter softens the hit boundary and the reflected silhouette.
  // Filtering premultiplied colour keeps missed rays from creating dark rims.
  float blurWeight = 0.23 * smoothstep(0.001, 0.027, accumulation.a);
  for (int i = 0; i < 4; i++) {
    float direction = i % 2 == 0 ? -1.0 : 1.0;
    vec2 axis = i < 2 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec2 uv = clamp(
      vUv + axis * direction * 1.65 / size,
      0.5 / size,
      1.0 - 0.5 / size
    );
    float weight = blurWeight * surfaceWeight(uv, depth);
    accumulation += texture2D(tReflection, uv) * weight;
    weights += weight;
  }
  // Retain the wet material's environment reflection wherever tracing misses.
  vec4 reflection = accumulation / max(weights, 0.1);
  reflection *= smoothstep(0.035, 0.75, puddle);
  gl_FragColor.rgb = scene.rgb * (1.0 - reflection.a) + reflection.rgb;
}
