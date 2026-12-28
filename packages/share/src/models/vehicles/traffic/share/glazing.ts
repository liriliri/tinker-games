import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'

type Point = [number, number, number]

// Both glass faces use the aperture's boundary samples. The edge return
// and ceramic border share one opaque material across all panes.
export function glazing(cabin: Point[][], van: boolean) {
  const positions: number[] = []
  const glass: number[] = []
  const heatedGlass: number[] = []
  const uv: number[] = []
  const seal: number[] = []

  function pane(start: number, end: number, side: number) {
    const across = side ? 6 : end - start
    const stride = across + 1
    const rows = cabin.slice(3, 12)
    const layer = stride * rows.length
    const first = positions.length / 3
    const direction = side
      ? new Vector3(side, 0, 0)
      : new Vector3(0, 0, start === 0 ? -1 : 1)
    const surface: Vector3[] = []
    for (const [level, row] of rows.entries()) {
      const bow = Math.sin((Math.PI * level) / (rows.length - 1))
      for (let col = 0; col <= across; col++) {
        const u = col / across
        const point = new Vector3(...row[start])
        if (side) {
          point.lerp(new Vector3(...row[end]), u)
          const span = row[end][2] - row[start][2]
          point.x += side * bow * 0.009 * span ** 2 * 4 * u * (1 - u)
        } else point.set(...row[start + col])
        surface.push(point)
      }
    }
    const thickness = side ? 0.004 : 0.005
    for (const point of surface) positions.push(...point.toArray())
    for (let i = 0; i < surface.length; i++) {
      const col = i % stride
      const above = surface[Math.min(i + stride, layer - stride + col)]
      const below = surface[Math.max(i - stride, col)]
      const tangent = surface[col === across ? i : i + 1]
        .clone()
        .sub(surface[col === 0 ? i : i - 1])
      const normal = above.clone().sub(below).cross(tangent).normalize()
      if (normal.dot(direction) < 0) normal.negate()
      positions.push(
        ...surface[i].clone().addScaledVector(normal, -thickness).toArray(),
      )
    }
    const paneIndices = !side && start === 27 ? heatedGlass : glass
    for (let layerIndex = 0; layerIndex < 2; layerIndex++) {
      for (let row = 0; row < rows.length; row++) {
        for (let col = 0; col <= across; col++)
          uv.push(col / across, row / (rows.length - 1))
      }
    }
    function edge(a: number, b: number) {
      seal.push(a, b, a + layer, b, b + layer, a + layer)
    }
    for (let row = 0; row < rows.length - 1; row++) {
      for (let col = 0; col < across; col++) {
        const a = first + row * stride + col
        const b = a + stride
        paneIndices.push(a, b, a + 1, a + 1, b, b + 1)
        const c = a + layer
        const d = b + layer
        paneIndices.push(c, c + 1, d, c + 1, d + 1, d)
        if (row === 0) edge(a, a + 1)
        if (row === rows.length - 2) edge(b + 1, b)
        if (col === 0) edge(b, a)
        if (col === across - 1) edge(a + 1, b + 1)
      }
    }
  }
  pane(0, 16, 0)
  if (!van) pane(27, 43, 0)
  for (const column of van ? [19] : [19, 21, 23]) {
    pane(column, column + 1, 1)
    pane(69 - column, 70 - column, -1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv1', new Float32BufferAttribute(uv, 2))
  geometry.setIndex([...glass, ...seal, ...heatedGlass])
  geometry.addGroup(0, glass.length, 0)
  geometry.addGroup(glass.length, seal.length, 1)
  if (heatedGlass.length) geometry.addGroup(glass.length + seal.length, heatedGlass.length, 2)
  geometry.computeVertexNormals()
  return geometry
}
