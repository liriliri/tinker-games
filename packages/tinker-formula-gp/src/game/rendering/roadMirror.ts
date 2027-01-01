import type { FormulaRenderer } from './renderer'
import * as THREE from 'three'
import { crossSlope } from 'tinker-share/scenes/track/circuit/layout'
import { emptySample } from 'tinker-share/scenes/track/circuit/sample'
import type { Circuit } from 'tinker-share/scenes/track/circuit'

export function excludeFromMirror(obj: THREE.Object3D): boolean {
  return (
    obj.name === 'WeatherRainEffect' ||
    // Omit flat markings and off-track detail from the blurred mirror.
    obj.name === 'SpectatorParking' ||
    obj.name === 'InfieldStreets' ||
    obj.name === 'ExteriorStreets' ||
    obj.name === 'PitBoxes' ||
    obj.name === 'TrackLines' ||
    obj.name === 'StartFinish' ||
    (obj instanceof THREE.Mesh && !!obj.material.userData?.rainUniforms)
  )
}

// A local tangent plane is sufficient around the camera. The composite fades
// back to the material's environment as the road departs from this plane.
export class RoadMirror {
  readonly target = new THREE.RenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(2, 2, THREE.UnsignedIntType),
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  })
  readonly projection = new THREE.Matrix4()
  readonly viewPlane = new THREE.Vector4()
  private camera = new THREE.PerspectiveCamera()
  private plane = new THREE.Plane()
  private clip = new THREE.Vector4()
  private corner = new THREE.Vector4()
  private along = new THREE.Vector3()
  private across = new THREE.Vector3()
  private eyeOffset = new THREE.Vector3()
  private sample = emptySample()
  private start = emptySample()
  private end = emptySample()
  scale = 0.5

  constructor(
    private circuit: Circuit,
    private renderReflection: (
      camera: THREE.PerspectiveCamera,
      scale: number,
    ) => void,
  ) {}

  async compile(
    renderer: FormulaRenderer,
    scene: THREE.Scene,
    eye: THREE.PerspectiveCamera,
  ): Promise<void> {
    const previous = renderer.getRenderTarget()
    try {
      this.camera.copy(eye, false)
      renderer.setRenderTarget(this.target)
      await renderer.compileAsync(scene, this.camera, scene)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  render(
    renderer: FormulaRenderer,
    eye: THREE.PerspectiveCamera,
    lens: THREE.Matrix4,
    width: number,
    height: number,
    exclusions: THREE.Object3D[],
  ) {
    const { circuit, camera, plane, sample, along, across, clip, corner } = this
    let { s } = circuit.nearest(eye.position)
    // Refine on the interpolated centreline so crossing a sample boundary
    // does not move the mirror to a different road strip.
    for (let i = 0; i < 2; i++) {
      circuit.sampleAt(s, sample)
      s += this.eyeOffset
        .subVectors(eye.position, sample.position)
        .dot(sample.tangent)
    }
    circuit.sampleAt(s, sample)
    const lateral = this.eyeOffset
      .subVectors(eye.position, sample.position)
      .dot(sample.right)
    const ahead = eye.getWorldDirection(along).dot(sample.tangent)
    const center = s + 5 * ahead
    const hw = circuit.halfWidth
    const lane = THREE.MathUtils.clamp(
      lateral + 5 * along.dot(sample.right),
      -hw,
      hw,
    )
    circuit.sampleAt(center, sample)
    const start = circuit.sampleAt(center - 8, this.start)
    const end = circuit.sampleAt(center + 8, this.end)
    // Fit the chord on the same lateral strip as the camera. Changes in
    // banking alter the longitudinal grade away from the centreline.
    for (const row of [start, sample, end]) {
      row.position.addScaledVector(row.right, lane)
      row.position.y += crossSlope(hw, row.banking, lane)
    }
    along.subVectors(end.position, start.position)
    across.copy(sample.right)
    // Span the ridge smoothly when crossing the crown.
    across.y =
      (crossSlope(hw, sample.banking, lane + 1) -
        crossSlope(hw, sample.banking, lane - 1)) *
      0.5
    plane.normal.crossVectors(across, along).normalize()
    plane.setFromNormalAndCoplanarPoint(plane.normal, sample.position)
    const distance = plane.distanceToPoint(eye.position)
    if (distance < 0.06) return false

    camera.position
      .copy(eye.position)
      .addScaledVector(plane.normal, -2 * distance)
    camera.up.setFromMatrixColumn(eye.matrixWorld, 1).reflect(plane.normal)
    camera.lookAt(
      eye.getWorldDirection(along).reflect(plane.normal).add(camera.position),
    )
    camera.updateMatrixWorld()
    camera.layers.mask = eye.layers.mask
    camera.near = eye.near
    camera.far = eye.far
    camera.coordinateSystem = eye.coordinateSystem
    camera.projectionMatrix.copy(lens)
    const m = camera.projectionMatrix.elements
    // Overscan leaves room for ripples and keeps the mirror unjittered.
    m[0] *= 0.93
    m[5] *= 0.93
    across.copy(plane.normal).transformDirection(eye.matrixWorldInverse)
    this.viewPlane.set(across.x, across.y, across.z, distance)

    // Keep the shoulder drop inside the mirror frustum. Clipping at the
    // asphalt plane cuts through the wall and exposes scenery behind it.
    plane.applyMatrix4(camera.matrixWorldInverse)
    clip.set(
      plane.normal.x,
      plane.normal.y,
      plane.normal.z,
      plane.constant + 0.11,
    )
    corner.set(
      (Math.sign(clip.x) + m[8]) / m[0],
      (Math.sign(clip.y) + m[9]) / m[5],
      -1,
      (1 + m[10]) / m[14],
    )
    const denominator = clip.dot(corner)
    if (denominator < 0.001) return false
    // WebGPU clips at z = 0; WebGL clips at z = -w. Both share the same far plane.
    const webgpuClip = camera.coordinateSystem === THREE.WebGPUCoordinateSystem
    clip.multiplyScalar((webgpuClip ? 1 : 2) / denominator)
    m[2] = clip.x
    m[6] = clip.y
    m[10] = clip.z + (webgpuClip ? 0 : 1)
    m[14] = clip.w
    this.projection
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(eye.matrixWorld)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    this.target.setSize(
      Math.max(2, Math.floor(width * this.scale)),
      Math.max(2, Math.floor(height * this.scale)),
    )
    const previous = renderer.getRenderTarget()
    try {
      for (const obj of exclusions) obj.visible = false
      this.target.texture.name = 'Road reflection'
      renderer.setRenderTarget(this.target)
      renderer.clear()
      this.renderReflection(camera, this.target.height / height)
    } finally {
      renderer.setRenderTarget(previous)
      for (const obj of exclusions) obj.visible = true
    }
    return true
  }
}
