import * as THREE from 'three'
import { emptySample } from '../circuit/sample'
import type { Circuit } from '../circuit'

// A local tangent plane is sufficient around the camera. The composite fades
// back to the material's environment as the road departs from this plane.
export class RoadMirror {
  readonly target = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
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
  private sample = emptySample()
  private start = emptySample()
  private end = emptySample()
  scale = 0.5
  private hidden: THREE.Object3D[] = []

  constructor(private circuit: Circuit) {}

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    eye: THREE.PerspectiveCamera,
    lens: THREE.Matrix4,
    width: number,
    height: number,
  ) {
    const { circuit, camera, plane, sample, along, across, clip, corner } = this
    const { s } = circuit.nearest(eye.position)
    circuit.sampleAt(s, sample)
    const ahead = eye.getWorldDirection(along).dot(sample.tangent)
    const center = s + 5 * ahead
    // Average the interpolated grade and bank across the near field. A single
    // triangle normal would flip at the crown or step at each mesh row.
    circuit.sampleAt(center, sample)
    const start = circuit.sampleAt(center - 5, this.start)
    const end = circuit.sampleAt(center + 5, this.end)
    along
      .addVectors(start.tangent, end.tangent)
      .addScaledVector(sample.tangent, 2)
    across.copy(sample.right)
    across.y = (start.banking + 2 * sample.banking + end.banking) * 0.125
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
    camera.projectionMatrix.copy(lens)
    const m = camera.projectionMatrix.elements
    // Overscan leaves room for ripples and keeps the mirror unjittered.
    m[0] *= 0.93
    m[5] *= 0.93
    this.projection
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(eye.matrixWorld)
    across.copy(plane.normal).transformDirection(eye.matrixWorldInverse)
    this.viewPlane.set(across.x, across.y, across.z, distance)

    // Replace the near clip plane with the road so the virtual camera cannot
    // see the underside of the landscape.
    plane.applyMatrix4(camera.matrixWorldInverse)
    clip.set(
      plane.normal.x,
      plane.normal.y,
      plane.normal.z,
      plane.constant - 0.012,
    )
    corner.set(
      (Math.sign(clip.x) + m[8]) / m[0],
      (Math.sign(clip.y) + m[9]) / m[5],
      -1,
      (1 + m[10]) / m[14],
    )
    const denominator = clip.dot(corner)
    if (denominator < 0.001) return false
    clip.multiplyScalar(2 / denominator)
    m[2] = clip.x
    m[6] = clip.y
    m[10] = clip.z + 1
    m[14] = clip.w
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()

    this.target.setSize(
      Math.max(2, Math.floor(width * this.scale)),
      Math.max(2, Math.floor(height * this.scale)),
    )
    const previous = renderer.getRenderTarget()
    const shadows = renderer.shadowMap.autoUpdate
    try {
      scene.traverseVisible((obj) => {
        if (
          obj.name === 'WeatherRainEffect' ||
          obj.name === 'TrackLines' ||
          obj.name === 'StartFinish' ||
          (obj instanceof THREE.Mesh && obj.material.userData?.rainUniforms)
        ) {
          this.hidden.push(obj)
          obj.visible = false
        }
      })
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(this.target)
      renderer.clear()
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(previous)
      renderer.shadowMap.autoUpdate = shadows
      for (const obj of this.hidden) obj.visible = true
      this.hidden.length = 0
    }
    return true
  }
}
