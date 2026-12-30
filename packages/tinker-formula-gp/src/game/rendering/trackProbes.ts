import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { Circuit } from 'tinker-share/scenes/track/circuit'
import { setSceneProbeStrength } from 'tinker-share/shaders/lighting/groundProbe'
import { nextFrame } from '../../lib/util'
import type { QualityTier } from './quality'
import type { WeatherId } from './weather'

/** Matches `PMREMGenerator`'s CubeUV size so swapping never triggers shader recompiles. */
export const TRACK_PROBE_CUBE_SIZE = 128

const PROBE_COUNT_BY_QUALITY: Record<QualityTier, number> = {
  low: 18,
  medium: 28,
  high: 36,
  ultra: 36,
}

export interface TrackProbesBakeHooks {
  /** Temporarily stage world chunk visibility & LOD around a 3D probe position. */
  prepareViewAt?: (position: THREE.Vector3) => void
  /** Restore camera-centric world visibility before yielding to a live frame. */
  restoreView?: () => void
  /** Objects to hide while baking static environment probes (cars, driving guide, particles). */
  excludeObjects?: readonly (THREE.Object3D | undefined | null)[]
  /** Dynamic shadow lights to temporarily disable shadow casting during 360° probe capture. */
  cascadeLights?: readonly THREE.DirectionalLight[]
  onProgress?: (completed: number, total: number) => void
}

/** Pre-bakes 3D CubeUV PMREM probes along the circuit and blends adjacent probes only when `trackS` advances. */
export class TrackProbes {
  private probes: { s: number; target: THREE.WebGLRenderTarget }[] = []
  private blendedTarget: THREE.WebGLRenderTarget | null = null
  private readonly blendMat: THREE.ShaderMaterial
  private readonly blendQuad: FullScreenQuad
  private lastS = -1e9
  private lastPairKey = -1

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly pmrem: THREE.PMREMGenerator,
    private readonly circuit: Circuit,
  ) {
    this.blendMat = new THREE.ShaderMaterial({
      name: 'TrackProbeBlend',
      uniforms: {
        uProbeA: { value: null as THREE.Texture | null },
        uProbeB: { value: null as THREE.Texture | null },
        uMix: { value: 0 },
        uGain: { value: 0.78 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader:
        'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D uProbeA;
        uniform sampler2D uProbeB;
        uniform float uMix;
        uniform float uGain;
        varying vec2 vUv;
        void main() {
          vec4 a = texture(uProbeA, vUv);
          vec4 b = texture(uProbeB, vUv);
          vec3 col = mix(a.rgb, b.rgb, uMix) * uGain;
          // Soft HDR shoulder prevents close white walls & floodlight halos from inflating diffuse IBL.
          float peak = max(col.r, max(col.g, col.b));
          if (peak > 1.65) {
            col *= (1.65 + (peak - 1.65) / (1.0 + (peak - 1.65) * 0.38)) / peak;
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    this.blendQuad = new FullScreenQuad(this.blendMat)
  }

  get active(): boolean {
    return this.probes.length > 0 && this.blendedTarget !== null
  }

  get texture(): THREE.Texture | null {
    return this.blendedTarget?.texture ?? null
  }

  setWeather(weather: WeatherId): void {
    // Undo duplicate `environmentIntensity` scaling on 3D geometry captured into the probes,
    // and keep storm-darkened wet surroundings from receiving inflated bounce IBL.
    const gain = weather === 'rain' ? 0.48 : weather === 'overcast' ? 0.66 : 0.8
    if (Math.abs(this.blendMat.uniforms.uGain.value - gain) > 1e-4) {
      this.blendMat.uniforms.uGain.value = gain
      this.lastPairKey = -1
    }
  }

  async bake(
    scene: THREE.Scene,
    quality: QualityTier,
    weather: WeatherId,
    fallbackEnv: THREE.Texture | null,
    hooks: TrackProbesBakeHooks = {},
  ): Promise<void> {
    this.setWeather(weather)
    const count = PROBE_COUNT_BY_QUALITY[quality] ?? 28
    const length = this.circuit.length
    if (!(length > 1) || count < 2) return

    const nextProbes: { s: number; target: THREE.WebGLRenderTarget }[] = []
    const hidden: { obj: THREE.Object3D; vis: boolean }[] = []
    const savedCast: { light: THREE.DirectionalLight; cast: boolean }[] = []
    let prevEnv: THREE.Texture | null = null
    let prevShadowAuto = this.renderer.shadowMap.autoUpdate
    let capturing = false

    const beginCapture = () => {
      if (capturing) return
      capturing = true
      hidden.length = 0
      for (const obj of hooks.excludeObjects ?? []) {
        if (obj && obj.visible) {
          hidden.push({ obj, vis: obj.visible })
          obj.visible = false
        }
      }
      savedCast.length = 0
      for (const light of hooks.cascadeLights ?? []) {
        savedCast.push({ light, cast: light.castShadow })
        light.castShadow = false
      }
      prevEnv = scene.environment
      if (fallbackEnv) scene.environment = fallbackEnv
      setSceneProbeStrength(0)
      prevShadowAuto = this.renderer.shadowMap.autoUpdate
      this.renderer.shadowMap.autoUpdate = false
    }

    const endCapture = () => {
      if (!capturing) return
      capturing = false
      this.renderer.shadowMap.autoUpdate = prevShadowAuto
      for (const { light, cast } of savedCast) light.castShadow = cast
      for (const { obj, vis } of hidden) obj.visible = vis
      scene.environment = prevEnv
      setSceneProbeStrength(this.active ? 1 : 0)
      hooks.restoreView?.()
    }

    const probePos = new THREE.Vector3()

    try {
      beginCapture()
      for (let i = 0; i < count; i++) {
        const s = (i / count) * length
        const sample = this.circuit.sampleAt(s)
        const lineOffset = this.circuit.racingLineOffset(s) * 0.45
        probePos.copy(sample.position).addScaledVector(sample.right, lineOffset)
        probePos.y += 1.25

        hooks.prepareViewAt?.(probePos)

        const rt = this.pmrem.fromScene(scene, 0, 0.55, 2400, {
          size: TRACK_PROBE_CUBE_SIZE,
          position: probePos,
        })
        nextProbes.push({ s, target: rt })
        hooks.onProgress?.(i + 1, count)

        if ((i + 1) % 3 === 0 && i + 1 < count) {
          this.renderer.setRenderTarget(null)
          endCapture()
          await nextFrame()
          beginCapture()
        }
      }
      endCapture()

      this.clearProbes()
      this.probes = nextProbes
      if (this.probes.length > 0) {
        const ref = this.probes[0].target
        if (
          !this.blendedTarget ||
          this.blendedTarget.width !== ref.width ||
          this.blendedTarget.height !== ref.height
        ) {
          this.blendedTarget?.dispose()
          this.blendedTarget = new THREE.WebGLRenderTarget(
            ref.width,
            ref.height,
            {
              magFilter: THREE.LinearFilter,
              minFilter: THREE.LinearFilter,
              generateMipmaps: false,
              type: THREE.HalfFloatType,
              format: THREE.RGBAFormat,
              colorSpace: THREE.LinearSRGBColorSpace,
              depthBuffer: false,
            },
          )
          this.blendedTarget.texture.mapping = THREE.CubeUVReflectionMapping
          this.blendedTarget.texture.name = 'TrackProbesPMREM'
        }
        this.lastS = -1e9
        this.lastPairKey = -1
        setSceneProbeStrength(1)
        this.update(0, true)
        scene.environment = this.blendedTarget.texture
        console.info(
          `[formula] baked ${this.probes.length} 3D trackside reflection probes (${ref.width}×${ref.height} CubeUV)`,
        )
      }
    } finally {
      endCapture()
    }
  }

  /** Blend the two nearest probes along `trackS`; no-op when movement < 1.25 m. */
  update(trackS: number, force = false): THREE.Texture | null {
    const n = this.probes.length
    if (!n || !this.blendedTarget) return null
    const len = this.circuit.length
    const wrappedS = ((trackS % len) + len) % len

    if (!force) {
      let ds = Math.abs(wrappedS - this.lastS)
      ds = Math.min(ds, len - ds)
      if (ds < 1.25) return this.blendedTarget.texture
    }
    this.lastS = wrappedS

    const scaled = (wrappedS / len) * n
    const idxA = Math.floor(scaled) % n
    const idxB = (idxA + 1) % n
    const rawT = scaled - Math.floor(scaled)
    // Smoothstep prevents derivative kinks as the car crosses probe stations.
    const smoothT = rawT * rawT * (3 - 2 * rawT)
    const quantKey = idxA * 1024 + Math.round(smoothT * 256)
    if (!force && quantKey === this.lastPairKey) {
      return this.blendedTarget.texture
    }
    this.lastPairKey = quantKey

    const prevTarget = this.renderer.getRenderTarget()
    const prevAutoClear = this.renderer.autoClear
    try {
      this.blendMat.uniforms.uProbeA.value = this.probes[idxA].target.texture
      this.blendMat.uniforms.uProbeB.value = this.probes[idxB].target.texture
      this.blendMat.uniforms.uMix.value = smoothT
      this.renderer.autoClear = false
      this.renderer.setRenderTarget(this.blendedTarget)
      this.blendQuad.render(this.renderer)
    } finally {
      this.renderer.setRenderTarget(prevTarget)
      this.renderer.autoClear = prevAutoClear
    }
    return this.blendedTarget.texture
  }

  private clearProbes(): void {
    for (const p of this.probes) p.target.dispose()
    this.probes.length = 0
  }

  dispose(): void {
    setSceneProbeStrength(0)
    this.clearProbes()
    this.blendedTarget?.dispose()
    this.blendedTarget = null
    this.blendMat.dispose()
    this.blendQuad.dispose()
  }
}
