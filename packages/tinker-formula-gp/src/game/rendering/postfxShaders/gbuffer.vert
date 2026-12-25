#ifndef STATIC_WORLD
uniform mat4 uPrevModelMatrix;
#endif
uniform mat4 uCurrViewProj;
uniform mat4 uPrevViewProj;
varying vec3 vViewNormal;
varying vec4 vCurrClip;
varying vec4 vPrevClip;
varying vec2 vMaskUv;

void main() {
  vec4 objectPos = vec4(position, 1.0);
  vec3 objectNormal = normal;
  #ifdef USE_INSTANCING
  objectPos = instanceMatrix * objectPos;
  objectNormal = mat3(instanceMatrix) * objectNormal;
  #endif
  vec4 world = modelMatrix * objectPos;
  #ifdef STATIC_WORLD
  vec4 prevWorld = world;
  #else
  vec4 prevWorld = uPrevModelMatrix * objectPos;
  #endif

  vViewNormal = normalize(normalMatrix * objectNormal);
  // Unjittered clip positions: the TAA jitter must not leak into velocity.
  vCurrClip = uCurrViewProj * world;
  vPrevClip = uPrevViewProj * prevWorld;
  vMaskUv = uv;

  gl_Position = projectionMatrix * viewMatrix * world;
}
