import * as THREE from 'three'
import {
  atmosphericSkyFragment,
  detailedSkyDefines,
  type Sky,
} from 'tinker-share/shaders/environment/atmosphericSky'

const PANO_WIDTH = 4096
const PANO_HEIGHT = 1024
// Rational horizon warp (matching f1-rain-race's sky.js): concentrates pixels
// near the horizon with finite slope everywhere (no singularity at y = 0).
const HORIZON_WARP = 0.42

// The detailed shader uses stable midpoint samples, so bake straight to the mipmapped texture.
export class SkyPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>
  private readonly target: THREE.WebGLRenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

  constructor(sky: Sky) {
    this.target = new THREE.WebGLRenderTarget(PANO_WIDTH, PANO_HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    })

    // Subdivided plane so interpolated `vDir` closely follows spherical coords.
    const bakeGeo = new THREE.PlaneGeometry(2, 2, 128, 48)
    const bakeMat = new THREE.ShaderMaterial({
      name: 'SkyPanoramaBake',
      uniforms: sky.uniforms,
      defines: { ...detailedSkyDefines },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec2 uv = position.xy * 0.5 + 0.5;
          float az = (uv.x - 0.5) * 6.28318530718;
          float a = ${HORIZON_WARP.toFixed(2)};
          float t = clamp(uv.y, 0.0, 1.0);
          float y = (a * t) / (1.0 - (1.0 - a) * t);
          float r = sqrt(max(0.0, 1.0 - y * y));
          vDir = vec3(sin(az) * r, y, -cos(az) * r);
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: atmosphericSkyFragment,
    })
    this.bakeMesh = new THREE.Mesh(bakeGeo, bakeMat)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayGeo = new THREE.BoxGeometry(2, 2, 2)
    const displayMat = new THREE.ShaderMaterial({
      name: 'SkyPanoramaDisplay',
      uniforms: {
        uPano: { value: this.target.texture },
      },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: true,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform sampler2D uPano;
        void main() {
          vec3 dir = normalize(vDir);
          float az = atan(dir.x, -dir.z);
          float u = fract(az / 6.28318530718 + 0.5);
          float y = clamp(dir.y, 0.0, 1.0);
          float a = ${HORIZON_WARP.toFixed(2)};
          float v = y / (a + (1.0 - a) * y);
          // Wrap-safe explicit gradients prevent both horizontal scanline aliasing and the 360° seam.
          vec2 uv = vec2(u, v);
          vec2 dx = dFdx(uv);
          vec2 dy = dFdy(uv);
          dx.x = fract(dx.x + 0.5) - 0.5;
          dy.x = fract(dy.x + 0.5) - 0.5;
          vec3 col = textureGrad(uPano, uv, dx, dy).rgb;

          // Blend away compressed grazing cloud strips right along the horizon edge.
          float edgeBand = 1.0 - smoothstep(0.0, 0.09, y);
          if (edgeBand > 0.002) {
            vec3 hBlur = (
              textureGrad(uPano, vec2(u - 0.012, v), dx, dy).rgb +
              textureGrad(uPano, vec2(u + 0.012, v), dx, dy).rgb +
              textureGrad(uPano, vec2(u, max(v, 0.01)), dx, dy).rgb
            ) / 3.0;
            col = mix(col, hBlur, edgeBand * 0.85);
          }

          if (dir.y < 0.0) {
            float below = smoothstep(0.0, -0.18, dir.y);
            col = mix(col, col * 0.42, below);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    this.mesh = new THREE.Mesh(displayGeo, displayMat)
    this.mesh.name = 'SkyPanorama'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1000
    this.mesh.userData.excludeFromGBuffer = true
  }

  bake(renderer: THREE.WebGLRenderer): void {
    const prevTarget = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      renderer.render(this.bakeScene, this.bakeCamera)
    } finally {
      renderer.setRenderTarget(prevTarget)
    }
  }

  dispose(): void {
    this.target.dispose()
    this.bakeMesh.geometry.dispose()
    this.bakeMesh.material.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
