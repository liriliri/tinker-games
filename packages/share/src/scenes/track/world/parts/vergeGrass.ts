import * as THREE from 'three'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { smoothstep } from 'tinker-share/lib/math'
import { makeRng } from 'tinker-share/lib/textures/noise'

const CHUNK_SIZE = 20
const DRAW_DISTANCE = 30

// Shared by the colour and G-buffer passes so their silhouettes match.
export const SHORT_GRASS_LOD_GLSL = `
float shortGrassScale(vec3 root, vec3 eye) {
  float drawTo = mix(16.0, ${DRAW_DISTANCE.toFixed(1)},
    fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453));
  return 1.0 - smoothstep(drawTo - 6.0, drawTo, distance(root, eye));
}
`

function makeClump() {
  const rng = makeRng(2981)
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  for (let blade = 0; blade < 5; blade++) {
    const angle = rng.range(0, Math.PI * 2)
    const x = Math.cos(angle)
    const z = Math.sin(angle)
    const rootX = x * rng.range(0.006, 0.035)
    const rootZ = z * rng.range(0.006, 0.035)
    const width = rng.range(0.003, 0.006)
    const height = rng.range(0.035, 0.085)
    const lean = rng.range(0.015, 0.045)
    const base = positions.length / 3
    for (let row = 0; row < 3; row++) {
      const t = row / 2
      const bend = lean * t * t
      const taper = width * (1 - t)
      const shade = 0.5 + 0.45 * t
      for (const side of row === 2 ? [0] : [-1, 1]) {
        positions.push(
          rootX + x * bend - z * taper * side,
          height * t,
          rootZ + z * bend + x * taper * side,
        )
        normals.push(0, 1, 0)
        colors.push(shade, shade, shade)
      }
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
    indices.push(base + 2, base + 3, base + 4)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  )
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

interface GrassRoot {
  x: number
  y: number
  z: number
  shade: number
}

export class VergeGrass {
  readonly group = new THREE.Group()
  private readonly geometry = makeClump()
  private readonly material = new THREE.MeshStandardMaterial({
    color: 0x4e5839,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 1,
    envMapIntensity: 0.5,
  })
  private readonly chunks: THREE.InstancedMesh[] = []

  constructor(
    surface: THREE.BufferGeometry,
    triangles: readonly number[],
    seed: number,
  ) {
    this.group.name = 'VergeShortGrass'
    const rng = makeRng(seed)
    const position = surface.getAttribute('position')
    const color = surface.getAttribute('color')
    const distance = surface.getAttribute('aVergeDistance')
    const cells = new Map<string, GrassRoot[]>()
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    const ab = new THREE.Vector3()
    const ac = new THREE.Vector3()
    for (let i = 0; i < triangles.length; i += 3) {
      const ia = triangles[i]
      const ib = triangles[i + 1]
      const ic = triangles[i + 2]
      a.fromBufferAttribute(position, ia)
      b.fromBufferAttribute(position, ib)
      c.fromBufferAttribute(position, ic)
      ab.subVectors(b, a)
      ac.subVectors(c, a)
      const area = Math.abs(ab.x * ac.z - ab.z * ac.x) / 2
      const count = Math.floor(area * 4 + rng())
      for (let j = 0; j < count; j++) {
        const r = Math.sqrt(rng())
        const u = 1 - r
        const v = r * rng()
        const w = r - v
        const edge =
          u * distance.getX(ia) + v * distance.getX(ib) + w * distance.getX(ic)
        if (
          rng() >
          smoothstep(0.18, 0.6, edge) * (1 - smoothstep(2.5, 4, edge))
        )
          continue
        const x = u * a.x + v * b.x + w * c.x
        const y = u * a.y + v * b.y + w * c.y - 0.008
        const z = u * a.z + v * b.z + w * c.z
        const shade =
          u * color.getY(ia) + v * color.getY(ib) + w * color.getY(ic)
        const key = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`
        let roots = cells.get(key)
        if (!roots) cells.set(key, (roots = []))
        roots.push({ x, y, z, shade })
      }
    }

    const pose = new THREE.Object3D()
    const tint = new THREE.Color()
    for (const roots of cells.values()) {
      const mesh = new THREE.InstancedMesh(
        this.geometry,
        this.material,
        roots.length,
      )
      roots.forEach(({ x, y, z, shade }, i) => {
        pose.position.set(x, y, z)
        pose.rotation.y = rng.range(0, Math.PI * 2)
        pose.scale.setScalar(rng.range(0.75, 1.25))
        pose.updateMatrix()
        mesh.setMatrixAt(i, pose.matrix)
        mesh.setColorAt(i, tint.setScalar(shade * rng.range(0.78, 1.13)))
      })
      mesh.computeBoundingBox()
      mesh.computeBoundingSphere()
      mesh.receiveShadow = true
      mesh.userData.shortGrass = true
      mesh.updateMatrixWorld()
      mesh.matrixAutoUpdate = false
      mesh.matrixWorldAutoUpdate = false
      mesh.visible = false
      this.chunks.push(mesh)
      this.group.add(mesh)
    }

    chainCompile(this.material, 'verge-short-grass', (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\n' + SHORT_GRASS_LOD_GLSL,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
        transformed *= shortGrassScale(root, cameraPosition);`,
        )
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal *= faceDirection;',
      )
    })
  }

  update(cameraPosition: THREE.Vector3) {
    for (const mesh of this.chunks) {
      mesh.visible =
        mesh.boundingBox!.distanceToPoint(cameraPosition) < DRAW_DISTANCE
    }
  }

  dispose() {
    this.group.removeFromParent()
    for (const mesh of this.chunks) mesh.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
