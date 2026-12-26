import * as THREE from 'three'
import {
  atmosphericSkyFragment,
  type Sky,
} from 'tinker-share/shaders/environment/atmosphericSky'

const PANO_WIDTH = 2560
const PANO_HEIGHT = 854
// Rational horizon warp (matching f1-rain-race's sky.js): concentrates pixels
// near the horizon with finite slope everywhere (no singularity at y = 0).
const HORIZON_WARP = 0.42

/**
 * Bakes the procedural 128-step `atmosphericSky` once on load / weather change
 * into a 3:1 upper-hemisphere panorama texture (matching f1-rain-race's
 * 2172x724 sky strip layout), then renders the sky dome with a single texture
 * lookup per pixel.
 */
export class SkyPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>
  private readonly rawTarget: THREE.WebGLRenderTarget
  private readonly target: THREE.WebGLRenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly smoothScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly smoothMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

  constructor(private readonly sky: Sky) {
    this.rawTarget = new THREE.WebGLRenderTarget(PANO_WIDTH, PANO_HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    })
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
      defines: {
        ATMO_STEPS: 20,
        ATMO_LIGHT_STEPS: 6,
        CLOUD_STEPS: 192,
        CLOUD_LIGHT_STEPS: 8,
        CLOUD_DS_FRAC: '0.028',
        CLOUD_LOD_RATE: '0.000095',
        CLOUD_RANGE: '116000.0',
        CLOUD_SKIP_MAX: '2.2',
      },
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

    // One-time 3x3 tent smooth removes IGN grain after dithered cloud raymarching
    // so clouds have neither horizontal shell lines nor frozen stipple noise.
    const smoothGeo = new THREE.PlaneGeometry(2, 2)
    const smoothMat = new THREE.ShaderMaterial({
      name: 'SkyPanoramaSmooth',
      uniforms: {
        uRaw: { value: this.rawTarget.texture },
        uTexel: { value: new THREE.Vector2(1 / PANO_WIDTH, 1 / PANO_HEIGHT) },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uRaw;
        uniform vec2 uTexel;
        void main() {
          vec2 dx = vec2(uTexel.x, 0.0);
          vec2 dy = vec2(0.0, uTexel.y);
          vec3 col =
            texture2D(uRaw, vUv).rgb * 4.0 +
            (texture2D(uRaw, vUv - dx).rgb +
             texture2D(uRaw, vUv + dx).rgb +
             texture2D(uRaw, vUv - dy).rgb +
             texture2D(uRaw, vUv + dy).rgb) * 2.0 +
            (texture2D(uRaw, vUv - dx - dy).rgb +
             texture2D(uRaw, vUv + dx - dy).rgb +
             texture2D(uRaw, vUv - dx + dy).rgb +
             texture2D(uRaw, vUv + dx + dy).rgb);
          gl_FragColor = vec4(col / 16.0, 1.0);
        }
      `,
    })
    this.smoothMesh = new THREE.Mesh(smoothGeo, smoothMat)
    this.smoothMesh.frustumCulled = false
    this.smoothScene.add(this.smoothMesh)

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
    const prevDither = this.sky.uniforms.uDisableDither.value
    // Keep IGN dithering active during the bake to break up horizontal cloud shell banding,
    // then filter the grain away in the one-time smooth pass into `this.target`.
    this.sky.uniforms.uDisableDither.value = 0
    try {
      renderer.setRenderTarget(this.rawTarget)
      renderer.render(this.bakeScene, this.bakeCamera)
      renderer.setRenderTarget(this.target)
      renderer.render(this.smoothScene, this.bakeCamera)
    } finally {
      this.sky.uniforms.uDisableDither.value = prevDither
      renderer.setRenderTarget(prevTarget)
    }
  }

  dispose(): void {
    this.rawTarget.dispose()
    this.target.dispose()
    this.bakeMesh.geometry.dispose()
    this.bakeMesh.material.dispose()
    this.smoothMesh.geometry.dispose()
    this.smoothMesh.material.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
