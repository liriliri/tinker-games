#ifdef MOVING_LINKS
attribute mat4 previousLinkMatrix;
#endif
#ifndef STATIC_WORLD
uniform mat4 uPrevModelMatrix;
#endif
uniform mat4 uCurrViewProj;
uniform mat4 uPrevViewProj;
varying vec3 vViewNormal;
varying vec4 vCurrClip;
varying vec4 vPrevClip;
varying vec2 vMaskUv;

#ifdef REFLECTIVE_ROAD
varying vec3 vRoadWorld;
#endif

#ifdef WET_RUNOFF
attribute vec2 aSurfaceEdges;
attribute vec4 aBlend;
varying vec3 vRunoff;
#endif

void main() {
  #ifdef WET_RUNOFF
  vRunoff = vec3(aSurfaceEdges, aBlend.x);
  #endif
  vec4 objectPos = vec4(position, 1.0);
  vec3 objectNormal = normal;
  #ifdef USE_INSTANCING
  #ifdef SHORT_GRASS
  vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
  objectPos.xyz *= shortGrassScale(root, cameraPosition);
  #endif
  objectPos = instanceMatrix * objectPos;
  #ifdef MOVING_LINKS
  // Normals need the inverse scale of each foil, including its changing length.
  mat3 basis = mat3(instanceMatrix);
  objectNormal /= vec3(
    dot(basis[0], basis[0]),
    dot(basis[1], basis[1]),
    dot(basis[2], basis[2])
  );
  #endif
  objectNormal = mat3(instanceMatrix) * objectNormal;
  #endif
  vec4 world = modelMatrix * objectPos;
  #ifdef STATIC_WORLD
  vec4 prevWorld = world;
  #elif defined(MOVING_LINKS)
  vec4 prevWorld = uPrevModelMatrix * previousLinkMatrix * vec4(position, 1.0);
  #else
  vec4 prevWorld = uPrevModelMatrix * objectPos;
  #endif

  vViewNormal = normalize(normalMatrix * objectNormal);
  // Unjittered clip positions: the TAA jitter must not leak into velocity.
  vCurrClip = uCurrViewProj * world;
  vPrevClip = uPrevViewProj * prevWorld;
  vMaskUv = uv;
  #ifdef REFLECTIVE_ROAD
  vRoadWorld = world.xyz;
  #endif

  gl_Position = projectionMatrix * viewMatrix * world;
}
