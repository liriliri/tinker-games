attribute vec2 aInfo; // x = normalised age (0..1), y = intensity (0..1)
varying vec2 vUv;
varying float vAge;
varying float vIntensity;
varying float vViewZ;

void main() {
  vUv = uv;
  vAge = aInfo.x;
  vIntensity = aInfo.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
