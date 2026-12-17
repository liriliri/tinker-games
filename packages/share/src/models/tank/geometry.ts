import * as T from 'three'

type Point = [x: number, z: number]
type Ring = [height: number, outline: Point[]]

/** A horizontal armor section, ordered around the hull with the nose at +Z. */
export function plate(
  y: number,
  halfWidth: number,
  rear: number,
  front: number,
  cut: number,
  nose = cut,
): Ring {
  const w = halfWidth
  return [
    y,
    [
      [-w + cut, rear],
      [w - cut, rear],
      [w, rear + cut],
      [w, front - nose],
      [w - nose, front],
      [-w + nose, front],
      [-w, front - nose],
      [-w, rear + cut],
    ],
  ]
}

export function oval(y: number, w: number, l: number, z: number): Ring {
  const points: Point[] = []
  for (let i = 0; i < 14; i++) {
    const theta = ((i + 0.5) * Math.PI) / 7
    points.push([w * Math.cos(theta), z + l * Math.sin(theta)])
  }
  return [y, points]
}

/** Join corresponding corners so the slope breaks stay sharp after merging. */
export function loft(parent: T.Group, material: T.Material, ...rings: Ring[]) {
  const n = rings[0][1].length
  const positions: number[] = []
  const indices: number[] = []
  for (const [y, outline] of rings) {
    for (const [x, z] of outline) positions.push(x, y, z)
  }
  const top = (rings.length - 1) * n
  for (let i = 1; i < n - 1; i++)
    indices.push(0, i, i + 1, top, top + i + 1, top + i)
  for (let k = 0; k < top; k += n) {
    for (let i = 0; i < n; i++) {
      const a = k + i,
        b = k + ((i + 1) % n)
      indices.push(a, a + n, b, b, a + n, b + n)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  // The merge pass expands indices before computing flat normals.
  const mesh = new T.Mesh(geo, material)
  parent.add(mesh)
  return mesh
}

export function block(
  parent: T.Group,
  mat: T.Material,
  w: number,
  h: number,
  l: number,
  x: number,
  y: number,
  z: number,
) {
  const mesh = new T.Mesh(new T.BoxGeometry(w, h, l), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

export function drum(
  parent: T.Group,
  mat: T.Material,
  axis: 'x' | 'y' | 'z',
  r: number,
  length: number,
  x: number,
  y: number,
  z: number,
  segments = 12,
  tip = r,
) {
  const mesh = new T.Mesh(new T.CylinderGeometry(tip, r, length, segments), mat)
  mesh.position.set(x, y, z)
  if (axis === 'x') mesh.rotation.z = -Math.PI / 2
  if (axis === 'z') mesh.rotation.x = Math.PI / 2
  parent.add(mesh)
  return mesh
}
