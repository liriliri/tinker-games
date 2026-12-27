uniform sampler2D tCurrent;
uniform sampler2D tHistory;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tVelocity;
uniform sampler2D tHitMotion;
uniform vec2 uJitterDelta;
uniform vec2 uClip;
uniform bool uHistoryValid;
varying vec2 vUv;

float viewDepth(vec2 uv) {
  return uClip.x * uClip.y / mix(uClip.y, uClip.x, texture2D(tDepth, uv).r);
}

void main() {
  vec4 current = texture2D(tCurrent, vUv);
  gl_FragColor = current;
  if (!uHistoryValid || texture2D(tNormal, vUv).a < 0.759) return;
  float depth = viewDepth(vUv);
  if (depth > 105.0) return;

  vec2 velocity = texture2D(tVelocity, vUv).xy;
  vec2 prevUv = vUv - velocity + uJitterDelta;
  if (
    any(lessThanEqual(prevUv, vec2(0.0))) ||
    any(greaterThanEqual(prevUv, vec2(1.0)))
  )
    return;

  vec4 history = texture2D(tHistory, prevUv);
  if (history.a < 0.002) return;

  vec2 texel = 1.0 / vec2(textureSize(tCurrent, 0));
  vec3 low = vec3(1e4);
  vec3 high = vec3(0.0);
  float maxAlpha = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * texel;
      vec4 sampleColor = texture2D(tCurrent, uv);
      if (
        sampleColor.a < 0.002 ||
        abs(viewDepth(uv) - depth) > max(0.25, depth * 0.06)
      )
        continue;
      vec3 color = sampleColor.rgb / sampleColor.a;
      low = min(low, color);
      high = max(high, color);
      maxAlpha = max(maxAlpha, sampleColor.a);
    }
  }
  if (maxAlpha < 0.002) return;

  // Limit previous colour to hits still present near this pixel. A brief
  // miss can keep a fraction of history, but an entire missing feature cannot.
  vec3 previous = history.rgb / history.a;
  vec3 clipped = clamp(previous, low, high);
  float colorConfidence = 1.0 / (1.0 + 3.5 * length(previous - clipped));
  float alpha = min(history.a, maxAlpha);
  float coverageChange = abs(alpha - current.a);
  float receiverSpeed = length(velocity / texel);
  vec2 reflectedMotion = texture2D(tHitMotion, vUv).xy;
  float relativeSpeed =
    current.a >= 0.002
      ? length((reflectedMotion - velocity) / texel)
      : receiverSpeed;
  float blend = mix(0.68, 0.16, smoothstep(0.6, 5.0, relativeSpeed));
  blend *= mix(1.0, 0.5, smoothstep(1.0, 8.0, receiverSpeed));
  blend *= colorConfidence * (1.0 - smoothstep(0.06, 0.28, coverageChange));
  if (current.a < 0.002) blend = min(blend, 0.24);
  gl_FragColor = mix(current, vec4(clipped * alpha, alpha), blend);
}
