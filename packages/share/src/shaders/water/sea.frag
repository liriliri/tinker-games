precision highp float;
uniform float uTime;
uniform vec3 uSunDir;
uniform sampler2D uSandMap;
uniform sampler2D uDetail;
uniform sampler2D uSky;
uniform vec2 uSandRepeat;
uniform float uSeaSize;
uniform float uBeachSnow;
varying vec3 vWorld;
varying float vShoreDist;
varying vec2 vSlope;
varying float vDepth;

void main() {
  vec2 p = vWorld.xz;
  // RG stores a periodic wave spectrum's slopes. B stores focused light.
  mat2 turn = mat2(
     0.8,  0.6,
    -0.6,  0.8
  );
  vec3 a = texture2D(uDetail, p * 0.112 + uTime * vec2(-0.009, 0.021)).rgb;
  vec3 b = texture2D(
    uDetail,
    turn * p * 0.217 + uTime * vec2(0.013, -0.028) + a.rg * 0.018
  ).rgb;
  vec2 slope = vSlope + (a.rg - 0.5) * 0.62 + (b.rg - 0.5) * turn * 0.4;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 view = isOrthographic
    ? vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z)
    : normalize(cameraPosition - vWorld);
  vec3 reflected = reflect(-view, n);
  float facing = clamp(dot(n, view), 0.0, 1.0);
  float depth = max(vDepth - vWorld.y * 0.91, 0.0);
  float offshore = smoothstep(1.4, 7.8, vShoreDist);
  float absorption = smoothstep(0.0, 0.56, depth) * 0.62 + offshore * 0.38;
  vec3 shallow = mix(
    vec3(0.019, 0.235, 0.32),
    vec3(0.04, 0.16, 0.28),
    uBeachSnow
  );
  vec3 water = mix(shallow, vec3(0.004, 0.042, 0.18), absorption);
  water *= 0.78 + 0.32 * dot(n, uSunDir) + vWorld.y * 1.28;
  vec2 sandUv = (p / uSeaSize + 0.5) * uSandRepeat + slope * depth * 0.13;
  vec3 sand = texture2D(uSandMap, sandUv).rgb;
  sand *= mix(vec3(0.82, 0.85, 0.65), vec3(0.82, 0.9, 1.0), uBeachSnow);
  sand *= 0.86 + (a.b + b.b) * 0.34;
  float bottom = (1.0 - smoothstep(0.0, 0.56, depth)) * (1.0 - offshore);
  vec3 color = mix(water, sand, 0.55 * bottom);

  // The sky dome is azimuth-independent apart from the sun.
  vec3 sky = texture2D(uSky, vec2(reflected.y, 0.5)).rgb;
  color = mix(color, sky, 0.045 + 0.8 * pow(1.0 - facing, 5.0));
  float sun = max(dot(reflected, uSunDir), 0.0);
  color +=
    vec3(1.0, 0.94, 0.82) * (0.25 * pow(sun, 12.0) + 0.78 * pow(sun, 110.0));

  vec2 uv = p * 0.24 + slope * 0.044 + vec2(0.018, -0.024) * uTime;
  float bubbles = texture2D(uDetail, uv).a;
  float wash = texture2D(uDetail, turn * p * 0.052 + uTime * 0.008).a;
  float front = vDepth - 0.058 - 0.09 * (wash - 0.5) - 0.037 * (a.r - 0.5);
  float edge = 1.0 - smoothstep(0.0, 0.052, abs(front));
  float foam =
    smoothstep(0.24, 0.86, bubbles + wash * 0.31) *
    (edge * 0.63 + 0.31 * (1.0 - smoothstep(0.0, 0.21, vDepth))) *
    (1.0 - offshore);
  color = mix(color, vec3(0.82, 0.96, 1.0), foam);
  float alpha = mix(0.96, 0.34, bottom);
  gl_FragColor = vec4(
    color,
    mix(alpha, 0.98, foam) * smoothstep(0.0, 0.033, vDepth)
  );
}
