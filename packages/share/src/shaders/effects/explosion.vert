attribute vec3 iPos;
attribute float iSize;
attribute float iRot;
attribute vec4 iCol;
attribute vec4 iMisc;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vMisc;
void main() {
  vUv = uv;
  vCol = iCol;
  vMisc = iMisc;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iRot);
  float s = sin(iRot);
  mv.xy += mat2(c, s, -s, c) * position.xy * iSize;
  gl_Position = projectionMatrix * mv;
}
