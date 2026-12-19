import { defineShader } from '../defineShader'
import shaders from './shaders'

export const sky = defineShader({
  ...shaders.sky,
  vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDir = normalize(world.xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
  fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        // Sky above horizon, soft ground wash below (for reflection glances).
        vec3 sky = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.65));
        vec3 col = mix(uGround, sky, smoothstep(-0.15, 0.08, h));

        float sun = pow(max(dot(d, uSunDir), 0.0), 48.0);
        float glow = pow(max(dot(d, uSunDir), 0.0), 4.0);
        col += uSunColor * (sun * 1.4 + glow * 0.22);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
})

export default shaders.sky
