import * as THREE from 'three'
import { ShadowNode, type NodeFrame } from 'three/webgpu'

// A fixed light-space map for the circuit, baked once on load / sun change.
// Zero per-frame shadow-map re-renders; proxies share geometry, materials and
// instance transforms with the corresponding scenery meshes.
export class StaticTrackShadows extends ShadowNode {
  private readonly casters = new THREE.Scene()
  private readonly bounds = new THREE.Box3()
  private readonly center = new THREE.Vector3()
  private readonly lightBounds = new THREE.Box3()
  private readonly extent = new THREE.Vector3()
  private readonly bakeLight: THREE.DirectionalLight
  private readonly direction = new THREE.Vector3()
  private readonly dryCasters: THREE.Mesh[] = []

  constructor(
    private readonly key: THREE.DirectionalLight,
    roots: readonly THREE.Object3D[],
    private readonly dryScenery: THREE.Object3D,
  ) {
    const light = new THREE.DirectionalLight()
    light.name = 'Static track'
    light.shadow.autoUpdate = false
    light.shadow.mapSize.setScalar(4096)
    light.shadow.bias = -0.0001
    light.shadow.normalBias = 0.08
    super(light, light.shadow)
    this.bakeLight = light
    this.casters.add(light, light.target)

    for (const root of roots) {
      root.updateWorldMatrix(true, true)
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !object.castShadow) return
        object.castShadow = false
        if (object instanceof THREE.InstancedMesh && !object.count) return
        const proxy =
          object instanceof THREE.InstancedMesh
            ? new THREE.InstancedMesh(
                object.geometry,
                object.material,
                object.count,
              )
            : new THREE.Mesh(object.geometry, object.material)
        if (
          proxy instanceof THREE.InstancedMesh &&
          object instanceof THREE.InstancedMesh
        )
          proxy.instanceMatrix = object.instanceMatrix
        proxy.matrix.copy(object.matrixWorld)
        proxy.matrixAutoUpdate = false
        proxy.castShadow = true
        for (const material of [object.material].flat())
          material.shadowSide ??= THREE.DoubleSide
        this.casters.add(proxy)
        this.bounds.expandByObject(proxy)
        for (
          let parent: THREE.Object3D | null = object;
          parent;
          parent = parent.parent
        ) {
          if (parent !== dryScenery) continue
          this.dryCasters.push(proxy)
          break
        }
      })
    }
    this.bounds.getCenter(this.center)
    this.invalidate()
  }

  invalidate(): void {
    this.bakeLight.shadow.needsUpdate = true
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    const light = this.bakeLight
    const { shadow } = light
    shadow.intensity = this.key.shadow.intensity
    if (!shadow.needsUpdate || this.bounds.isEmpty()) return undefined

    this.direction
      .subVectors(this.key.position, this.key.target.position)
      .normalize()
    light.target.position.copy(this.center)
    light.position
      .copy(this.center)
      .addScaledVector(
        this.direction,
        this.bounds.getSize(this.extent).length() + 10,
      )
    light.updateMatrixWorld(true)
    light.target.updateMatrixWorld(true)
    shadow.updateMatrices(light)
    const bounds = this.lightBounds
      .copy(this.bounds)
      .applyMatrix4(shadow.camera.matrixWorldInverse)
    const camera = shadow.camera
    camera.left = bounds.min.x - 2
    camera.right = bounds.max.x + 2
    camera.bottom = bounds.min.y - 2
    camera.top = bounds.max.y + 2
    camera.near = Math.max(0.1, -bounds.max.z - 2)
    camera.far = -bounds.min.z + 2
    camera.updateProjectionMatrix()
    for (const proxy of this.dryCasters) proxy.visible = this.dryScenery.visible

    const scene = frame.scene
    try {
      frame.scene = this.casters
      return super.updateBefore(frame)
    } finally {
      frame.scene = scene
    }
  }
}
