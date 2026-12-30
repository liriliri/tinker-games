import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import { nextFrame } from '../../lib/util'
import {
  BORDER as GI_BORDER,
  PageTable,
  GRID as GI_GRID,
  isGroundCorridorMesh,
  packCorridorAtlas,
} from './shadowAtlas'
import type { WeatherId } from './weather'

const GI_SIZE = 2048
const HEMI_DIRECTIONS = 48
const HEMI_BATCH = 4
const RSM_SIZE = 1024

// The shared garage and grandstand materials simulate bounced light with
// emission. Only attenuate that fill, never actual screens or signal lamps.
const BUILDING_SURFACES = new Map([
  ['Garages', 'exterior'],
  ['StandModules', 'exterior'],
  ['GarageInteriors', 'interior'],
  ['GarageFitout', 'fitout'],
  ['GarageSigns', 'panel'],
  ['StandFoundations', 'structure'],
  ['PitLaneFoundations', 'structure'],
  ['MarshalBooths', 'structure'],
  ['Furniture', 'structure'],
  ['Towers', 'structure'],
  ['TowersFoundations', 'structure'],
  ['TracksideFurnitureFoundations', 'structure'],
  ['MarshalPostsFoundations', 'structure'],
  ['BigScreen', 'structure'],
])

/** 48 stratified Fibonacci hemisphere directions from 9° horizon to zenith. */
function buildHemisphereDirections(count: number): THREE.Vector3[] {
  const dirs: THREE.Vector3[] = []
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count
    const sinEl = 0.155 + 0.84 * Math.sqrt(u)
    const cosEl = Math.sqrt(Math.max(0, 1 - sinEl * sinEl))
    const az = i * goldenAngle
    dirs.push(
      new THREE.Vector3(
        cosEl * Math.cos(az),
        sinEl,
        cosEl * Math.sin(az),
      ).normalize(),
    )
  }
  return dirs
}

const HEMISPHERE_DIRS = buildHemisphereDirections(HEMI_DIRECTIONS)

export interface WorldGIBakeOptions {
  sunDirection: THREE.Vector3
  sunColor: THREE.Color
  night?: number
  onProgress?: (completed: number, total: number) => void
}

/** Pre-baked 2-layer corridor light field (first-bounce GI, 48-dir sky AO + bent normal) in one `sampler2DArray` unit. */
export class SceneryOcclusion {
  private readonly groundInfos: {
    geometry: THREE.BufferGeometry
    matrixWorld: THREE.Matrix4
    instanceMatrix: THREE.InstancedBufferAttribute | null
    count: number
  }[] = []
  private readonly rsmSources: {
    mesh: THREE.Mesh
    dryOnly: boolean
  }[] = []
  private readonly bounds = new THREE.Box3()
  private bakedDry: boolean | undefined
  private readonly bakedSun = new THREE.Vector3()
  private readonly materials = new Map<THREE.Material, string>()

  private readonly pages: PageTable
  private readonly largeRow = { value: 0 }
  private readonly layout = new THREE.Vector4(1, 1, GI_SIZE, GI_SIZE)
  private readonly worldBounds = new THREE.Vector4(
    -500,
    -500,
    1 / 1000,
    1 / 1000,
  )
  private readonly heightBounds = new THREE.Vector2(-50, 150)

  private readonly enabled = { value: false }
  private readonly bounceStrength = { value: 0.56 }
  private readonly aoStrength = { value: 1.0 }
  private readonly target: THREE.WebGLArrayRenderTarget

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    roots: readonly THREE.Object3D[],
    private readonly environment: Environment,
    private readonly drySpectators: THREE.Object3D,
    private readonly casterScene: THREE.Scene,
    casterBounds: THREE.Box3,
  ) {
    this.pages = new PageTable(renderer.capabilities.maxTextures)
    this.bounds.copy(casterBounds)
    this.target = new THREE.WebGLArrayRenderTarget(GI_SIZE, GI_SIZE, 2, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
    })

    for (const root of roots) {
      root.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh)) return
        const fill = object.name.startsWith('City')
          ? 'structure'
          : (BUILDING_SURFACES.get(object.name.split('-')[0]) ?? '')
        const surfaces = [object.material].flat()
        const ground = isGroundCorridorMesh(object)
        if (object.receiveShadow) {
          for (const material of surfaces) {
            const panel =
              material.userData.trackBoard ||
              object.name === 'Barrier' ||
              object.name === 'ConcreteBarrier'
            const role = panel ? 'panel' : fill || (ground ? 'ground' : '')
            const prev = this.materials.get(material)
            if (!prev || prev === 'ground') this.materials.set(material, role)
          }
        }

        if (object instanceof THREE.InstancedMesh && object.count === 0) return

        let dryOnly = false
        for (let parent = object.parent; parent; parent = parent.parent) {
          if (parent === this.drySpectators) {
            dryOnly = true
            break
          }
        }

        if (ground) {
          this.groundInfos.push({
            geometry: object.geometry,
            matrixWorld: object.matrixWorld.clone(),
            instanceMatrix:
              object instanceof THREE.InstancedMesh
                ? object.instanceMatrix
                : null,
            count: object instanceof THREE.InstancedMesh ? object.count : 1,
          })
          this.bounds.expandByObject(object)
        }

        if (object.castShadow || ground) {
          this.rsmSources.push({ mesh: object, dryOnly })
        }
      })
    }
  }

  setWeatherProfile(weather: WeatherId, night = 0): void {
    const day = Math.max(0, 1 - night * 1.25)
    if (weather === 'rain') {
      this.aoStrength.value = 1.08
      this.bounceStrength.value = 0.08 * day
    } else if (weather === 'overcast') {
      this.aoStrength.value = 1.04
      this.bounceStrength.value = 0.2 * day
    } else {
      this.aoStrength.value = 0.96
      this.bounceStrength.value = 0.54 * day
    }
  }

  private computeCorridorPages() {
    const envB = this.environment.bounds
    const minX = Math.min(this.bounds.min.x, envB.minX) - 8
    const maxX = Math.max(this.bounds.max.x, envB.maxX) + 8
    const minZ = Math.min(this.bounds.min.z, envB.minZ) - 8
    const maxZ = Math.max(this.bounds.max.z, envB.maxZ) + 8
    const minY = this.bounds.min.y - 6
    const maxY = this.bounds.max.y + 12
    const width = Math.max(10, maxX - minX)
    const depth = Math.max(10, maxZ - minZ)

    this.worldBounds.set(minX, minZ, 1 / width, 1 / depth)
    this.heightBounds.set(minY, Math.max(10, maxY - minY))

    const { circuit } = this.environment
    const flatY =
      circuit.samples.reduce((acc, s) => acc + s.position.y, 0) /
      Math.max(1, circuit.samples.length)

    const points: THREE.Vector2[] = []
    const pitPoints: THREE.Vector2[] = []
    for (const [i, sample] of circuit.samples.entries()) {
      const pit = Math.min(sample.s, circuit.length - sample.s) < 175
      const list = pit ? pitPoints : points
      for (const side of [-1, 1]) {
        const wall = this.environment._outerBarrierWidth(i, side)
        const extent = Math.max(pit ? 58 : 24, wall + 28)
        const steps = Math.ceil(extent / 7)
        for (let j = 0; j <= steps; j++) {
          const offset = (side * extent * j) / steps
          const px = sample.position.x + sample.right.x * offset
          const pz = sample.position.z + sample.right.z * offset
          list.push(new THREE.Vector2((px - minX) / width, (pz - minZ) / depth))
        }
      }
    }

    const packed = packCorridorAtlas({
      width,
      height: depth,
      atlasSize: GI_SIZE,
      border: GI_BORDER,
      minDivisions: 4,
      points,
      pitPoints,
      pages: this.pages.cells,
      layout: this.layout,
    })
    this.pages.update()
    this.largeRow.value = packed.firstPit

    const { nx, ny, overviewSize } = packed
    const ovPad = GI_BORDER / Math.max(1, overviewSize - 2 * GI_BORDER)
    const tiles: {
      col: number
      row: number
      side: number
      minX: number
      minZ: number
      spanX: number
      spanZ: number
    }[] = [
      {
        col: 0,
        row: 0,
        side: overviewSize,
        minX: minX - ovPad * width,
        minZ: minZ - ovPad * depth,
        spanX: width * (1 + 2 * ovPad),
        spanZ: depth * (1 + 2 * ovPad),
      },
    ]

    const cellW = width / nx
    const cellD = depth / ny
    for (const t of packed.tiles) {
      const pad = GI_BORDER / Math.max(1, t.side - 2 * GI_BORDER)
      tiles.push({
        col: t.col,
        row: t.row,
        side: t.side,
        minX: minX + (t.cx - pad) * cellW,
        minZ: minZ + (t.cy - pad) * cellD,
        spanX: cellW * (1 + 2 * pad),
        spanZ: cellD * (1 + 2 * pad),
      })
    }

    console.info(
      `[formula] baked GI layout: ${packed.regularCount} corridor + ${packed.pitCount} paddock tiles (${packed.best.toFixed(2)} m/texel, ${HEMI_DIRECTIONS} sky dirs + RSM bounce)`,
    )
    return { tiles, minY, maxY, flatY }
  }

  async bake(options: WorldGIBakeOptions): Promise<void> {
    const dry = this.drySpectators.visible
    const sunDir = options.sunDirection.clone().normalize()
    if (
      this.bounds.isEmpty() ||
      (this.enabled.value &&
        dry === this.bakedDry &&
        this.bakedSun.dot(sunDir) > 0.9995)
    ) {
      return
    }

    const totalSteps = HEMI_DIRECTIONS / HEMI_BATCH + 2
    const report = (stepDone: number) => {
      options.onProgress?.(stepDone, totalSteps)
    }

    this.enabled.value = false

    const { renderer } = this
    const previousTarget = renderer.getRenderTarget()
    const prevAutoClear = renderer.autoClear
    const prevClearColor = renderer.getClearColor(new THREE.Color())
    const prevClearAlpha = renderer.getClearAlpha()
    const prevToneMapping = renderer.toneMapping

    const { tiles, minY, maxY, flatY } = this.computeCorridorPages()
    const tileUnit = this.layout.z

    // Single-pass WebGL2 MRT ground G-buffer (0 = worldPos, 1 = worldNormal).
    const gbufferRT = new THREE.WebGLRenderTarget(GI_SIZE, GI_SIZE, {
      count: 2,
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    })
    const posTex = gbufferRT.textures[0]
    const normTex = gbufferRT.textures[1]

    const hemiSize = Math.min(4096, renderer.capabilities.maxTextureSize)
    const hemiDepth = new THREE.DepthTexture(
      hemiSize,
      hemiSize,
      THREE.UnsignedIntType,
    )
    hemiDepth.compareFunction = THREE.LessEqualCompare
    hemiDepth.minFilter = hemiDepth.magFilter = THREE.LinearFilter
    const hemiRT = new THREE.WebGLRenderTarget(hemiSize, hemiSize, {
      format: THREE.RedFormat,
      depthTexture: hemiDepth,
    })

    const accumOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    }
    let accumRead = new THREE.WebGLRenderTarget(GI_SIZE, GI_SIZE, accumOpts)
    let accumWrite = new THREE.WebGLRenderTarget(GI_SIZE, GI_SIZE, accumOpts)

    const rsmDepth = new THREE.DepthTexture(
      RSM_SIZE,
      RSM_SIZE,
      THREE.UnsignedIntType,
    )
    rsmDepth.minFilter = rsmDepth.magFilter = THREE.NearestFilter
    const rsmRT = new THREE.WebGLRenderTarget(RSM_SIZE, RSM_SIZE, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthTexture: rsmDepth,
    })

    const tileWindow = { value: new THREE.Vector4() }
    const heightWindow = {
      value: new THREE.Vector2(maxY + 20, 1 / Math.max(10, maxY - minY + 40)),
    }

    const fillQuadMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uTileWindow: tileWindow,
        uFlatY: { value: flatY },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9999, 1.0);
        }`,
      fragmentShader: `
        uniform vec4 uTileWindow;
        uniform float uFlatY;
        varying vec2 vUv;
        layout(location = 0) out vec4 gPos;
        layout(location = 1) out vec4 gNorm;
        void main() {
          vec2 xz = uTileWindow.xy + vUv * uTileWindow.zw;
          gPos = vec4(xz.x, uFlatY, xz.y, 1.0);
          gNorm = vec4(0.0, 1.0, 0.0, 1.0);
        }`,
    })

    const receiverMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        uTileWindow: tileWindow,
        uHeightWindow: heightWindow,
      },
      side: THREE.DoubleSide,
      toneMapped: false,
      vertexShader: `
        uniform vec4 uTileWindow;
        uniform vec2 uHeightWindow;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vec4 localPos = vec4(position, 1.0);
          vec3 localNrm = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            localNrm = mat3(instanceMatrix) * localNrm;
          #endif
          vec4 wp = modelMatrix * localPos;
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * localNrm);
          vec2 uv = (wp.xz - uTileWindow.xy) / uTileWindow.zw;
          float zNdc = ((uHeightWindow.x - wp.y) * uHeightWindow.y) * 2.0 - 1.0;
          gl_Position = vec4(uv * 2.0 - 1.0, clamp(zNdc, -0.999, 0.999), 1.0);
        }`,
      fragmentShader: `
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        layout(location = 0) out vec4 gPos;
        layout(location = 1) out vec4 gNorm;
        void main() {
          vec3 n = normalize(vWorldNormal);
          if (n.y < 0.0) n = -n;
          gPos = vec4(vWorldPos, 1.0);
          gNorm = vec4(n, 1.0);
        }`,
    })

    const receiverScene = new THREE.Scene()
    for (const info of this.groundInfos) {
      const m = info.instanceMatrix
        ? new THREE.InstancedMesh(info.geometry, receiverMat, info.count)
        : new THREE.Mesh(info.geometry, receiverMat)
      if (m instanceof THREE.InstancedMesh && info.instanceMatrix) {
        m.instanceMatrix = info.instanceMatrix
      }
      m.matrix.copy(info.matrixWorld)
      m.matrixAutoUpdate = false
      m.frustumCulled = false
      receiverScene.add(m)
    }
    const dummyOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    const quad = new FullScreenQuad(fillQuadMat)
    const rsmMaterials: THREE.Material[] = []

    const accumTransforms = [
      new THREE.Matrix4(),
      new THREE.Matrix4(),
      new THREE.Matrix4(),
      new THREE.Matrix4(),
    ]
    const accumDirs = [
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]
    const accumBiases = new Float32Array(4)

    const accumMat = new THREE.ShaderMaterial({
      uniforms: {
        uPrev: { value: null as THREE.Texture | null },
        uPosTex: { value: posTex },
        uNormTex: { value: normTex },
        uDepthAtlas: { value: hemiDepth },
        uProj: { value: accumTransforms },
        uDirs: { value: accumDirs },
        uBias: { value: accumBiases },
        uFirstBatch: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader:
        'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D uPrev;
        uniform sampler2D uPosTex;
        uniform sampler2D uNormTex;
        uniform highp sampler2DShadow uDepthAtlas;
        uniform mat4 uProj[4];
        uniform vec3 uDirs[4];
        uniform float uBias[4];
        uniform float uFirstBatch;

        float sampleQuadrant(vec2 uv, vec2 texel, float z) {
          float c = texture(uDepthAtlas, vec3(uv, z));
          c += texture(uDepthAtlas, vec3(uv + vec2(0.85, 0.35) * texel, z));
          c += texture(uDepthAtlas, vec3(uv + vec2(-0.35, 0.85) * texel, z));
          c += texture(uDepthAtlas, vec3(uv + vec2(-0.85, -0.35) * texel, z));
          c += texture(uDepthAtlas, vec3(uv + vec2(0.35, -0.85) * texel, z));
          return c * 0.2;
        }

        void main() {
          ivec2 px = ivec2(gl_FragCoord.xy);
          vec4 acc = uFirstBatch > 0.5 ? vec4(0.0) : texelFetch(uPrev, px, 0);
          vec3 worldPos = texelFetch(uPosTex, px, 0).xyz;
          vec3 worldNormal = normalize(texelFetch(uNormTex, px, 0).xyz);

          vec2 texel = 1.0 / vec2(textureSize(uDepthAtlas, 0));
          vec2 margin = 4.0 * texel;

          for (int i = 0; i < 4; i++) {
            vec3 d = uDirs[i];
            vec3 samplePos = worldPos + worldNormal * 0.14 + d * 0.20;
            vec3 p = (uProj[i] * vec4(samplePos, 1.0)).xyz * 0.5 + 0.5;
            float lit = 1.0;
            if (all(greaterThan(p, vec3(0.0))) && all(lessThan(p, vec3(1.0)))) {
              vec2 tile = vec2(float(i % 2), float(i / 2));
              vec2 uv = (clamp(p.xy, margin, 1.0 - margin) + tile) * 0.5;
              lit = sampleQuadrant(uv, texel, p.z - uBias[i]);
            }
            float w = 0.32 + 0.68 * max(0.0, dot(worldNormal, d));
            acc.r += lit * w;
            if (d.y > 0.62) acc.g += lit * d.y;
            acc.ba += lit * d.xz;
          }
          gl_FragColor = acc;
        }`,
    })

    const resolveMat = new THREE.ShaderMaterial({
      uniforms: {
        uAccum: { value: null as THREE.Texture | null },
        uPosTex: { value: posTex },
        uNormTex: { value: normTex },
        uRsmColor: { value: rsmRT.texture },
        uRsmDepth: { value: rsmDepth },
        uRsmProj: { value: new THREE.Matrix4() },
        uInvRsmProj: { value: new THREE.Matrix4() },
        uRsmUvRadius: { value: new THREE.Vector2(0.02, 0.02) },
        uRsmValid: { value: 0 },
        uWeightNorm: { value: new THREE.Vector2(1, 1) },
        uHeightBounds: { value: this.heightBounds },
        uLayerIndex: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader:
        'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D uAccum;
        uniform sampler2D uPosTex;
        uniform sampler2D uNormTex;
        uniform sampler2D uRsmColor;
        uniform highp sampler2D uRsmDepth;
        uniform mat4 uRsmProj;
        uniform mat4 uInvRsmProj;
        uniform vec2 uRsmUvRadius;
        uniform float uRsmValid;
        uniform vec2 uWeightNorm;
        uniform vec2 uHeightBounds;
        uniform float uLayerIndex;

        void main() {
          ivec2 px = ivec2(gl_FragCoord.xy);
          vec4 acc = texelFetch(uAccum, px, 0);
          vec3 worldPos = texelFetch(uPosTex, px, 0).xyz;
          vec3 worldNormal = normalize(texelFetch(uNormTex, px, 0).xyz);

          float skyAO = clamp(acc.r * uWeightNorm.x, 0.0, 1.0);
          float upperAO = clamp(acc.g * uWeightNorm.y, 0.0, 1.0);
          vec2 bentXZ = clamp(acc.ba * (1.85 / ${HEMI_DIRECTIONS.toFixed(1)}), vec2(-1.0), vec2(1.0));

          if (uLayerIndex > 0.5) {
            float hNorm = clamp((worldPos.y - uHeightBounds.x) / uHeightBounds.y, 0.0, 1.0);
            gl_FragColor = vec4(bentXZ * 0.5 + 0.5, upperAO, hNorm);
            return;
          }

          // Gather 32-tap Vogel spiral first-bounce diffuse radiosity from sunlit surfaces.
          vec3 bounce = vec3(0.0);
          if (uRsmValid > 0.5) {
            vec3 rsmCenter = (uRsmProj * vec4(worldPos, 1.0)).xyz * 0.5 + 0.5;
            if (rsmCenter.x > -0.05 && rsmCenter.x < 1.05 && rsmCenter.y > -0.05 && rsmCenter.y < 1.05) {
              const float GA = 2.39996323;
              float phase = fract(sin(dot(worldPos.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831853;
              for (int i = 0; i < 32; i++) {
                float fi = (float(i) + 0.5) / 32.0;
                float r = mix(0.06, 1.0, sqrt(fi));
                float a = float(i) * GA + phase;
                vec2 tapUv = rsmCenter.xy + vec2(cos(a), sin(a)) * r * uRsmUvRadius;
                if (tapUv.x <= 0.002 || tapUv.x >= 0.998 || tapUv.y <= 0.002 || tapUv.y >= 0.998) continue;
                float zTap = textureLod(uRsmDepth, tapUv, 0.0).r;
                if (zTap >= 0.9998) continue;
                vec4 spH = uInvRsmProj * vec4(tapUv * 2.0 - 1.0, zTap * 2.0 - 1.0, 1.0);
                vec3 sp = spH.xyz / max(spH.w, 1e-5);
                vec3 diff = sp - worldPos;
                float d2 = dot(diff, diff);
                if (d2 > 0.16 && d2 < 784.0) {
                  vec3 dir = diff * inversesqrt(d2);
                  float recv = clamp(0.32 + 0.68 * dot(worldNormal, dir), 0.0, 1.0);
                  float relief = 0.45 + 0.85 * smoothstep(-0.3, 2.8, diff.y);
                  float atten = relief / (1.0 + d2 * 0.038);
                  vec3 flux = textureLod(uRsmColor, tapUv, 1.25).rgb;
                  bounce += flux * recv * atten;
                }
              }
              bounce *= 0.115;
            }
          }

          // Restrain warm saturation spikes so bounced sunlight never casts a yellow wash.
          float bLum = dot(bounce, vec3(0.2126, 0.7152, 0.0722));
          bounce = mix(bounce, vec3(bLum), 0.28);
          vec3 giLinear = clamp(bounce / 1.5, vec3(0.0), vec3(1.0));
          gl_FragColor = vec4(sqrt(giLinear), skyAO);
        }`,
    })

    try {
      renderer.toneMapping = THREE.NoToneMapping
      renderer.autoClear = false

      // 1. Render paged ground receiver G-buffer (worldPos & worldNormal) in a single MRT pass.
      renderer.setRenderTarget(gbufferRT)
      renderer.setClearColor(0x000000, 1)
      renderer.clear(true, true, false)
      for (const t of tiles) {
        tileWindow.value.set(t.minX, t.minZ, t.spanX, t.spanZ)
        gbufferRT.viewport.set(
          t.col * tileUnit,
          t.row * tileUnit,
          t.side,
          t.side,
        )
        gbufferRT.scissor.copy(gbufferRT.viewport)
        gbufferRT.scissorTest = true
        renderer.setRenderTarget(gbufferRT)
        renderer.clear(false, true, false)
        quad.material = fillQuadMat
        quad.render(renderer)
        renderer.render(receiverScene, dummyOrtho)
      }
      gbufferRT.scissorTest = false
      gbufferRT.viewport.set(0, 0, GI_SIZE, GI_SIZE)

      const yieldFrame = async () => {
        renderer.autoClear = prevAutoClear
        renderer.setRenderTarget(null)
        await nextFrame()
        renderer.autoClear = false
      }

      report(1)
      await yieldFrame()

      // 2. Render Sun Reflective Shadow Map (RSM) for colored first-bounce indirect light.
      let rsmValid = 0
      if (sunDir.y > 0.06 && (options.night ?? 0) < 0.65) {
        const rsmScene = new THREE.Scene()
        const sunLight = new THREE.DirectionalLight(options.sunColor, Math.PI)
        sunLight.position.copy(sunDir).multiplyScalar(100)
        rsmScene.add(sunLight, sunLight.target)

        const matCache = new Map<THREE.Material, THREE.MeshLambertMaterial>()
        const rsmMatFor = (src: THREE.Material) => {
          const hit = matCache.get(src)
          if (hit) return hit
          const std = src as THREE.MeshStandardMaterial
          const lambert = new THREE.MeshLambertMaterial({
            color: std.color ? std.color.clone() : new THREE.Color(0x888888),
            map: std.map ?? null,
            alphaMap: std.alphaMap ?? null,
            alphaTest: std.alphaTest ?? 0,
            vertexColors: Boolean(std.vertexColors),
            side: THREE.DoubleSide,
            toneMapped: false,
          })
          // Asphalt's raw tile texture is high-frequency chipping around ~0.075 albedo.
          if (src.customProgramCacheKey?.().includes('asphalt')) {
            lambert.map = null
            lambert.color.setRGB(0.085, 0.086, 0.09, THREE.LinearSRGBColorSpace)
          }
          matCache.set(src, lambert)
          rsmMaterials.push(lambert)
          return lambert
        }

        const rsmBounds = new THREE.Box3()
        for (const { mesh, dryOnly } of this.rsmSources) {
          if (dryOnly && !dry) continue
          const srcMat = Array.isArray(mesh.material)
            ? mesh.material.map(rsmMatFor)
            : rsmMatFor(mesh.material)
          const proxy =
            mesh instanceof THREE.InstancedMesh
              ? new THREE.InstancedMesh(mesh.geometry, srcMat, mesh.count)
              : new THREE.Mesh(mesh.geometry, srcMat)
          if (
            proxy instanceof THREE.InstancedMesh &&
            mesh instanceof THREE.InstancedMesh
          ) {
            proxy.instanceMatrix = mesh.instanceMatrix
            if (mesh.instanceColor) proxy.instanceColor = mesh.instanceColor
          }
          proxy.matrix.copy(mesh.matrixWorld)
          proxy.matrixAutoUpdate = false
          rsmScene.add(proxy)
          rsmBounds.expandByObject(proxy)
        }

        if (!rsmBounds.isEmpty()) {
          const rsmCam = new THREE.OrthographicCamera()
          const center = rsmBounds.getCenter(new THREE.Vector3())
          const radius = rsmBounds.getSize(new THREE.Vector3()).length() * 0.55
          rsmCam.position.copy(center).addScaledVector(sunDir, radius + 40)
          rsmCam.lookAt(center)
          rsmCam.updateMatrixWorld(true)

          const viewBox = new THREE.Box3()
          const corner = new THREE.Vector3()
          for (const x of [rsmBounds.min.x, rsmBounds.max.x]) {
            for (const y of [rsmBounds.min.y, rsmBounds.max.y]) {
              for (const z of [rsmBounds.min.z, rsmBounds.max.z]) {
                viewBox.expandByPoint(
                  corner.set(x, y, z).applyMatrix4(rsmCam.matrixWorldInverse),
                )
              }
            }
          }
          rsmCam.left = viewBox.min.x - 4
          rsmCam.right = viewBox.max.x + 4
          rsmCam.bottom = viewBox.min.y - 4
          rsmCam.top = viewBox.max.y + 4
          rsmCam.near = Math.max(0.5, -viewBox.max.z - 10)
          rsmCam.far = -viewBox.min.z + 20
          rsmCam.updateProjectionMatrix()

          renderer.setRenderTarget(rsmRT)
          renderer.setClearColor(0x000000, 1)
          renderer.clear(true, true, false)
          renderer.render(rsmScene, rsmCam)

          const rsmProj = resolveMat.uniforms.uRsmProj.value as THREE.Matrix4
          rsmProj.multiplyMatrices(
            rsmCam.projectionMatrix,
            rsmCam.matrixWorldInverse,
          )
          ;(resolveMat.uniforms.uInvRsmProj.value as THREE.Matrix4)
            .copy(rsmProj)
            .invert()
          ;(resolveMat.uniforms.uRsmUvRadius.value as THREE.Vector2).set(
            26 / Math.max(10, rsmCam.right - rsmCam.left),
            26 / Math.max(10, rsmCam.top - rsmCam.bottom),
          )
          rsmValid = 1
        }
      }
      resolveMat.uniforms.uRsmValid.value = rsmValid
      report(2)
      await yieldFrame()

      // 3. Accumulate 48 Fibonacci hemisphere directions in batches of 4.
      const hemiTile = hemiSize / 2
      const hemiCam = new THREE.OrthographicCamera()
      const center = this.bounds.getCenter(new THREE.Vector3())
      const radius = this.bounds.getSize(new THREE.Vector3()).length()
      const viewBounds = new THREE.Box3()
      const meshBounds = new THREE.Box3()
      const worldBounds = this.casterScene.children.map((obj) =>
        new THREE.Box3().setFromObject(obj),
      )

      let skyWeightMax = 0
      let upperWeightMax = 0
      for (const d of HEMISPHERE_DIRS) {
        skyWeightMax += 0.32 + 0.68 * d.y
        if (d.y > 0.62) upperWeightMax += d.y
      }

      const batches = HEMI_DIRECTIONS / HEMI_BATCH
      for (let b = 0; b < batches; b++) {
        renderer.setRenderTarget(hemiRT)
        renderer.clear(false, true, false)

        for (let slot = 0; slot < HEMI_BATCH; slot++) {
          const dir = HEMISPHERE_DIRS[b * HEMI_BATCH + slot]
          accumDirs[slot].copy(dir)
          hemiCam.position.copy(center).addScaledVector(dir, radius + 24)
          hemiCam.lookAt(center)
          hemiCam.updateMatrixWorld(true)
          viewBounds.makeEmpty()
          for (const box of worldBounds) {
            if (!box.isEmpty()) {
              viewBounds.union(
                meshBounds.copy(box).applyMatrix4(hemiCam.matrixWorldInverse),
              )
            }
          }
          hemiCam.left = viewBounds.min.x - 1.5
          hemiCam.right = viewBounds.max.x + 1.5
          hemiCam.bottom = viewBounds.min.y - 1.5
          hemiCam.top = viewBounds.max.y + 1.5
          hemiCam.near = Math.max(0.1, -viewBounds.max.z - 2)
          hemiCam.far = -viewBounds.min.z + 2
          hemiCam.updateProjectionMatrix()
          accumTransforms[slot].multiplyMatrices(
            hemiCam.projectionMatrix,
            hemiCam.matrixWorldInverse,
          )
          accumBiases[slot] = 0.14 / Math.max(1, hemiCam.far - hemiCam.near)

          hemiRT.viewport.set(
            (slot % 2) * hemiTile,
            Math.floor(slot / 2) * hemiTile,
            hemiTile,
            hemiTile,
          )
          renderer.setRenderTarget(hemiRT)
          renderer.render(this.casterScene, hemiCam)
        }
        hemiRT.viewport.set(0, 0, hemiSize, hemiSize)

        accumMat.uniforms.uPrev.value = accumRead.texture
        accumMat.uniforms.uFirstBatch.value = b === 0 ? 1 : 0
        renderer.setRenderTarget(accumWrite)
        quad.material = accumMat
        quad.render(renderer)
        ;[accumRead, accumWrite] = [accumWrite, accumRead]

        report(2 + b + 1)
        if (b % 2 === 1) await yieldFrame()
      }

      // 4. Resolve Layer 0 (Bounce RGB + 48-dir Sky AO) and Layer 1 (Bent Normal + Upper AO + Height).
      ;(resolveMat.uniforms.uWeightNorm.value as THREE.Vector2).set(
        1 / Math.max(1e-4, skyWeightMax),
        1 / Math.max(1e-4, upperWeightMax),
      )
      resolveMat.uniforms.uAccum.value = accumRead.texture
      quad.material = resolveMat

      resolveMat.uniforms.uLayerIndex.value = 0
      renderer.setRenderTarget(this.target, 0)
      quad.render(renderer)

      resolveMat.uniforms.uLayerIndex.value = 1
      renderer.setRenderTarget(this.target, 1)
      quad.render(renderer)

      this.bakedDry = dry
      this.bakedSun.copy(sunDir)
      this.enabled.value = true
      report(totalSteps)
    } finally {
      quad.dispose()
      fillQuadMat.dispose()
      receiverMat.dispose()
      accumMat.dispose()
      resolveMat.dispose()
      for (const m of rsmMaterials) m.dispose()
      gbufferRT.dispose()
      hemiRT.dispose()
      hemiDepth.dispose()
      accumRead.dispose()
      accumWrite.dispose()
      rsmRT.dispose()
      rsmDepth.dispose()
      renderer.setClearColor(prevClearColor, prevClearAlpha)
      renderer.setRenderTarget(previousTarget)
      renderer.autoClear = prevAutoClear
      renderer.toneMapping = prevToneMapping
    }
  }

  variant(material: THREE.Material) {
    return this.materials.get(material)
  }

  apply(
    shader: Parameters<THREE.Material['onBeforeCompile']>[0],
    material: THREE.Material,
    drawMaterial: THREE.Material,
  ) {
    const fill = this.variant(material)
    const building = !!fill && fill !== 'panel' && fill !== 'ground'
    const fadeStart = '380.0'
    const fadeEnd = '560.0'

    shader.uniforms.uBakedGI = { value: this.target.texture }
    shader.uniforms.uBakedGIPages = this.pages.uniform(
      this.renderer,
      drawMaterial,
      'uBakedGIPages',
    )
    shader.uniforms.uBakedGILayout = { value: this.layout }
    shader.uniforms.uBakedGIBounds = { value: this.worldBounds }
    shader.uniforms.uBakedGIHeights = { value: this.heightBounds }
    shader.uniforms.uBakedGILargeRow = this.largeRow
    shader.uniforms.uBakedGIEnabled = this.enabled
    shader.uniforms.uBakedGIBounce = this.bounceStrength
    shader.uniforms.uBakedGIAO = this.aoStrength

    shader.vertexShader = 'varying vec3 vSceneryWorld;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      #ifdef USE_SHADOWMAP
        vSceneryWorld = worldPosition.xyz;
      #endif`,
    )

    shader.fragmentShader =
      `
      varying vec3 vSceneryWorld;
      uniform highp sampler2DArray uBakedGI;
      ${this.pages.shader('uBakedGIPages')}
      uniform vec4 uBakedGILayout;
      uniform vec4 uBakedGIBounds;
      uniform vec2 uBakedGIHeights;
      uniform float uBakedGILargeRow;
      uniform bool uBakedGIEnabled;
      uniform float uBakedGIBounce;
      uniform float uBakedGIAO;

      vec2 sampleBakedGIUv(vec2 worldXZ) {
        vec2 normXZ = (worldXZ - uBakedGIBounds.xy) * uBakedGIBounds.zw;
        vec2 grid = normXZ * uBakedGILayout.xy;
        int gx = clamp(int(floor(grid.x)), 0, ${GI_GRID - 1});
        int gy = clamp(int(floor(grid.y)), 0, ${GI_GRID - 1});
        uint page = readBakedGIPages(ivec2(gx, gy));
        bool detail = page != 0u && all(greaterThanEqual(normXZ, vec2(0.0))) && all(lessThan(normXZ, vec2(1.0)));
        bool largePage = float(page >> 4u) >= uBakedGILargeRow;
        float border = ${GI_BORDER.toFixed(1)};
        float side = uBakedGILayout.z * (largePage ? 2.0 : 1.0);
        float inner = side - 2.0 * border;
        vec2 origin = vec2(page & 15u, page >> 4u) * uBakedGILayout.z;
        float ovInner = uBakedGILayout.w - 2.0 * border;
        vec2 pixel = detail
          ? origin + border + fract(grid) * inner
          : border + clamp(normXZ, vec2(0.0), vec2(1.0)) * ovInner;
        return pixel / ${GI_SIZE.toFixed(1)};
      }
    ` + shader.fragmentShader

    const beforeOutput =
      material instanceof THREE.MeshLambertMaterial
        ? 'vec3 outgoingLight'
        : 'vec3 totalDiffuse'

    shader.fragmentShader = shader.fragmentShader.replace(
      beforeOutput,
      `#ifdef USE_SHADOWMAP
      ${fill === 'exterior' ? 'totalEmissiveRadiance *= mix(0.12, 0.72, staticVisibility);' : ''}
      if (uBakedGIEnabled && receiveShadow && vViewPosition.z < ${fadeEnd}) {
          vec2 giUv = sampleBakedGIUv(vSceneryWorld.xz);
          vec4 gi0 = texture(uBakedGI, vec3(giUv, 0.0));
          vec4 gi1 = texture(uBakedGI, vec3(giUv, 1.0));

          float groundY = uBakedGIHeights.x + gi1.a * uBakedGIHeights.y;
          float hAbove = max(0.0, vSceneryWorld.y - groundY);
          float roofLift = smoothstep(1.4, 9.0, hAbove);
          float baseAO = mix(gi0.a, mix(gi1.b, 1.0, 0.38), roofLift);

          vec3 skyNormal = inverseTransformDirection(geometryNormal, viewMatrix);
          vec2 bentXZ = gi1.rg * 2.0 - 1.0;
          vec3 bentN = normalize(vec3(bentXZ.x, max(0.26, baseAO * 1.12), bentXZ.y));
          float dirAlign = clamp(0.46 + 0.68 * dot(skyNormal, bentN), 0.30, 1.14);
          float skyVisibility = clamp(baseAO * mix(1.0, dirAlign, ${fill === 'ground' ? '0.32' : '0.78'}), 0.0, 1.0);

          float distFade = smoothstep(${fadeStart}, ${fadeEnd}, vViewPosition.z);
          skyVisibility = mix(1.0, skyVisibility, uBakedGIAO * (1.0 - distFade));

          float aoFloor = ${building ? '0.26' : '0.34'};
          float canopyOcc = ${building ? 'mix(0.46, 1.0, staticVisibility)' : '1.0'};
          reflectedLight.indirectDiffuse *= mix(aoFloor, 1.0, skyVisibility) * canopyOcc;
          ${
            material instanceof THREE.MeshLambertMaterial
              ? ''
              : 'reflectedLight.indirectSpecular *= mix(0.42, 1.0, skyVisibility) * mix(0.55, 1.0, canopyOcc);'
          }

          vec3 bounceIrr = (gi0.rgb * gi0.rgb) * 1.5;
          float directLuma = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722));
          float shadowFillMask = mix(1.0, 0.22, smoothstep(0.08, 0.85, directLuma));
          float bounceHeightMask = 1.0 - smoothstep(0.5, 8.5, hAbove) * 0.72;
          float bounceNormalMask = clamp(0.55 + 0.45 * (1.0 - abs(skyNormal.y)) - 0.25 * dot(skyNormal.xz, bentXZ), 0.2, 1.15);
          reflectedLight.indirectDiffuse +=
            bounceIrr *
            diffuseColor.rgb *
            (uBakedGIBounce * shadowFillMask * bounceHeightMask * bounceNormalMask * (1.0 - distFade));

          ${fill === 'exterior' ? 'totalEmissiveRadiance *= mix(0.42, 1.0, skyVisibility);' : ''}
          ${fill === 'interior' ? 'totalEmissiveRadiance *= mix(0.32, 1.0, skyVisibility) * mix(0.45, 1.0, staticVisibility);' : ''}
          ${fill === 'fitout' ? 'totalEmissiveRadiance *= mix(0.42, 1.0, max(skyVisibility, clamp(vApexLamp, 0.0, 1.0)));' : ''}
      }
      #endif
      ${beforeOutput}`,
    )
  }

  dispose() {
    this.pages.dispose()
    this.target.dispose()
  }
}
