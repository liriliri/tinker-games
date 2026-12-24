layout(location = 0) out vec4 gNormal;
layout(location = 1) out vec4 gVelocity;

varying vec3 vViewNormal;
varying vec4 vCurrClip;
varying vec4 vPrevClip;
varying vec2 vMaskUv;

#ifdef USE_MASK
uniform sampler2D tMask;
uniform float uAlphaTest;
#endif

void main() {
  #ifdef USE_MASK
  if (texture(tMask, vMaskUv).a < uAlphaTest) discard;
  #endif
  vec3 n = normalize(vViewNormal);
  if (!gl_FrontFacing) n = -n;
  gNormal = vec4(n * 0.5 + 0.5, 1.0);

  vec2 curr = vCurrClip.xy / max(vCurrClip.w, 1e-6);
  vec2 prev = vPrevClip.xy / max(vPrevClip.w, 1e-6);
  gVelocity = vec4((curr - prev) * 0.5, 0.0, 1.0);
}
