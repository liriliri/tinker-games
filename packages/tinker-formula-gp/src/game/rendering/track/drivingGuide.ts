import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import { smoothLoop } from 'tinker-share/lib/smoothLoop'
import { sampleProfile } from '../../car/opponents'
import type { Circuit } from '../../circuit'

const PREVIEW_MAX = 104
const SURFACE_SAMPLE_SPACING = 0.65
const MAX_SEGMENTS = Math.ceil(PREVIEW_MAX / SURFACE_SAMPLE_SPACING) + 3
const CLEAR_DISTANCE = 8
const FADE_IN_DISTANCE = 6
const HALF_WIDTH = 0.32
// One metre for half the car, plus the edge line and room for small errors.
const TRACK_EDGE_MARGIN = 1.6
const ARROW_SPACING = 2.5
const SURFACE_LIFT = 0.065
const SIDES = [-1, 1] as const
const REACTION_TIME = 0.55

export class DrivingGuide extends THREE.Mesh<
  THREE.BufferGeometry,
  THREE.MeshBasicMaterial
> {
  private readonly positions = new THREE.BufferAttribute(
    new Float32Array((MAX_SEGMENTS + 1) * 2 * 3),
    3,
  ).setUsage(THREE.DynamicDrawUsage)
  private readonly uvs = new THREE.BufferAttribute(
    new Float32Array((MAX_SEGMENTS + 1) * 2 * 2),
    2,
  ).setUsage(THREE.DynamicDrawUsage)
  private readonly colors = new THREE.BufferAttribute(
    new Float32Array((MAX_SEGMENTS + 1) * 2 * 4),
    4,
  ).setUsage(THREE.DynamicDrawUsage)
  private readonly clearColor = new THREE.Color(0x4caeea)
  private readonly liftColor = new THREE.Color(0xffcf54)
  private readonly brakeColor = new THREE.Color(0xf05d50)
  private readonly color = new THREE.Color()
  private readonly arrowSpacing: number
  private readonly rowSpacing: number
  private readonly roadPositions: Float32Array
  private readonly drySpeeds: Float32Array
  private readonly wetSpeeds: Float32Array

  constructor(
    circuit: Circuit,
    racingLine: ArrayLike<number>,
    speedProfile: ArrayLike<number>,
  ) {
    super(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    )
    this.arrowSpacing =
      circuit.length / Math.ceil(circuit.length / ARROW_SPACING)
    const rowCount = Math.ceil(circuit.length / SURFACE_SAMPLE_SPACING)
    this.rowSpacing = circuit.length / rowCount
    this.roadPositions = new Float32Array(rowCount * 6)
    this.drySpeeds = new Float32Array(rowCount)
    this.wetSpeeds = new Float32Array(rowCount)
    const line = smoothLoop(
      Float32Array.from(racingLine, (offset) => offset * 0.72),
      Math.max(1, Math.round(7 / circuit.step)),
      2,
    )
    const point = new THREE.Vector3()
    for (let row = 0; row < rowCount; row++) {
      const s = row * this.rowSpacing
      const width = circuit.sampleAt(s).width
      const limit = Math.max(0, width - TRACK_EDGE_MARGIN)
      const lateral = clamp(sampleProfile(line, s, circuit.step), -limit, limit)
      for (const side of SIDES) {
        circuit.pointAt(s, lateral + side * HALF_WIDTH, SURFACE_LIFT, point)
        point.toArray(this.roadPositions, row * 6 + ((side + 1) / 2) * 3)
      }
      const speed = sampleProfile(speedProfile, s, circuit.step)
      this.drySpeeds[row] = speed * 0.97
      this.wetSpeeds[row] = speed * 0.86
    }
    applyBrakingEnvelope(this.drySpeeds, this.rowSpacing, 9)
    applyBrakingEnvelope(this.wetSpeeds, this.rowSpacing, 6)
    this.name = 'DrivingGuide'
    this.visible = false
    this.frustumCulled = false
    this.geometry.setAttribute('position', this.positions)
    this.geometry.setAttribute('color', this.colors)
    this.geometry.setAttribute('uv', this.uvs)
    this.material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vGuideUv;',
        )
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvGuideUv = uv;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vGuideUv;',
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float chevron = vGuideUv.y + abs(vGuideUv.x - 0.5) * 0.65;
          float aa = clamp(fwidth(chevron), 0.001, 0.22);
          float band = abs(fract(chevron) - 0.5);
          diffuseColor.a *= 1.0 - smoothstep(0.11 - aa, 0.11 + aa, band);`,
        )
    }
    this.material.customProgramCacheKey = () => 'driving-guide-chevrons'
    const indices: number[] = []
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const v = i * 2
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
    this.geometry.setIndex(indices)
  }

  update(trackS: number, speed: number, wet: boolean): void {
    const length = clamp(42 + speed * 0.68, 42, PREVIEW_MAX)
    const start = trackS + CLEAR_DISTANCE
    const first = Math.floor(start / this.rowSpacing)
    const last = Math.min(
      Math.ceil((start + length) / this.rowSpacing),
      first + MAX_SEGMENTS,
    )
    const speeds = wet ? this.wetSpeeds : this.drySpeeds
    const rowCount = speeds.length
    const reactionRows = (speed * REACTION_TIME) / this.rowSpacing
    let vertex = 0
    for (let row = first; row <= last; row++) {
      const roadRow = ((row % rowCount) + rowCount) % rowCount
      const s = row * this.rowSpacing
      const distance = s - start
      // Leave time to react before the car reaches the braking envelope.
      const reactionRow = (roadRow + reactionRows) % rowCount
      const targetSpeed = sampleProfile(speeds, reactionRow, 1)
      const overspeed = speed - targetSpeed
      this.color
        .copy(this.clearColor)
        .lerp(this.liftColor, THREE.MathUtils.smoothstep(overspeed, -5, 0))
        .lerp(this.brakeColor, THREE.MathUtils.smoothstep(overspeed, 0, 3))

      const opacity =
        0.82 *
        THREE.MathUtils.smootherstep(distance, 0, FADE_IN_DISTANCE) *
        (1 - THREE.MathUtils.smoothstep(distance, length * 0.62, length))
      for (let side = 0; side < 2; side++) {
        const offset = roadRow * 6 + side * 3
        this.positions.setXYZ(
          vertex,
          this.roadPositions[offset],
          this.roadPositions[offset + 1],
          this.roadPositions[offset + 2],
        )
        this.uvs.setXY(vertex, side, s / this.arrowSpacing)
        this.colors.setXYZW(
          vertex++,
          this.color.r,
          this.color.g,
          this.color.b,
          opacity,
        )
      }
    }
    this.positions.needsUpdate = true
    this.colors.needsUpdate = true
    this.uvs.needsUpdate = true
    this.geometry.setDrawRange(0, (last - first) * 6)
  }

  dispose(): void {
    this.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}

function applyBrakingEnvelope(
  speeds: Float32Array,
  spacing: number,
  deceleration: number,
): void {
  const speedSquaredPerRow = 2 * deceleration * spacing
  // The second pass carries braking zones across the start/finish seam.
  for (let pass = 0; pass < 2; pass++) {
    for (let row = speeds.length - 1; row >= 0; row--) {
      const nextSpeed = speeds[(row + 1) % speeds.length]
      speeds[row] = Math.min(
        speeds[row],
        Math.sqrt(nextSpeed ** 2 + speedSquaredPerRow),
      )
    }
  }
}
