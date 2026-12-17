import * as T from 'three'

// Muted silhouettes keep distant schools distinct from edible fish.
export function shoal(scene: T.Object3D, dir: number) {
  const geometry = new T.BufferGeometry()
  const vertices: number[] = [],
    faces: number[] = []
  const rings = [
    [-1.43, 0.35, 0.01],
    [-1.15, 0.21, 0.04],
    [-0.86, 0.07, 0.05],
    [-0.45, 0.22, 0.12],
    [0.16, 0.31, 0.19],
    [0.68, 0.21, 0.14],
    [1, 0, 0],
  ]
  rings.forEach(([x, h, d], i) => {
    for (let j = 0; j < 8; j++) {
      const angle = (j * Math.PI) / 4
      vertices.push(
        x + (i === 0 ? 0.16 * Math.abs(Math.sin(angle)) : 0),
        h * Math.cos(angle),
        d * Math.sin(angle),
      )
      if (i) {
        const a = (i - 1) * 8 + j,
          b = (i - 1) * 8 + ((j + 1) % 8)
        faces.push(a, b, a + 8, b, b + 8, a + 8)
      }
    }
  })
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(faces)
  const material = new T.MeshBasicMaterial({
    color: dir === 1 ? 0x03437a : 0x005088,
    transparent: true,
    opacity: dir === 1 ? 0.39 : 0.25,
    depthWrite: false,
  })
  const school = new T.InstancedMesh(geometry, material, dir === 1 ? 27 : 42)
  school.instanceMatrix.setUsage(T.DynamicDrawUsage)
  school.frustumCulled = false
  const dummy = new T.Object3D()
  const fish = Array.from({ length: school.count }, () => {
    const spread = Math.random() ** 0.74
    return {
      offset: spread * 3.7,
      y: (Math.random() - 0.5) * (spread + 0.26) * 1.5,
      z: Math.random(),
      size: 0.052 + 0.09 * Math.random(),
    }
  })
  scene.add(school)
  return (time: number, width: number, x: number, y: number) => {
    const distance = width * 2 + 9
    const phase = dir === 1 ? 0.32 : 0.27
    const lead =
      ((time * (dir === 1 ? 0.65 : 0.42) + phase * distance) % distance) -
      width -
      1
    school.position.set(
      dir * lead - x * 0.28,
      (dir === 1 ? 1.65 : -0.39) + 0.57 * Math.sin(time * 0.31) - y * 0.33,
      -8,
    )
    fish.forEach((f, i) => {
      const t = time * 1.6 + i
      dummy.position.set(
        -dir * f.offset + 0.14 * Math.sin(t),
        f.y + 0.13 * Math.sin(t + f.offset),
        f.z,
      )
      dummy.rotation.set(
        0,
        (dir === 1 ? 0 : Math.PI) + 0.46 * Math.sin(time * 7 + i),
        0.14 * Math.cos(t),
      )
      dummy.scale.setScalar(f.size * (dir === 1 ? 1 : 0.7))
      dummy.updateMatrix()
      school.setMatrixAt(i, dummy.matrix)
    })
    school.instanceMatrix.needsUpdate = true
  }
}
