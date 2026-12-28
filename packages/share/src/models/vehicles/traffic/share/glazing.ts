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
    const rows = cabin.slice(3, 12)
    // A quadratic bow needs fewer strips on short side panes. Keep the
    // chord error below half a millimetre and preserve all aperture rows.
    let across = end - start
    if (side) {
      const maxSpan = Math.max(
        ...rows.map((row) => Math.abs(row[end][2] - row[start][2])),
      )
      const bow = 0.009 * maxSpan ** 2
      across = Math.max(1, Math.ceil(Math.sqrt(bow / 0.0005)))
    }
    const stride = across + 1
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
    // Keep every frame sample and take every other column inside the
    // windshields. Side panes already use a span-dependent resolution.
    const grid = rows.map((_, row) => {
      const step = side || row === 0 || row === rows.length - 1 ? 1 : 2
      const samples = []
      for (let col = 0; col <= across; col += step)
        samples.push({ col, index: row * stride + col })
      return samples
    })
    const samples = grid.flat()
    const layer = samples.length
    const vertexIds = new Map<number, number>()
    for (const [offset, { col, index }] of samples.entries()) {
      vertexIds.set(index, first + offset)
      positions.push(...surface[index].toArray())
      uv.push(col / across, Math.floor(index / stride) / (rows.length - 1))
    }

    const thickness = side ? 0.004 : 0.005
    for (const { col, index } of samples) {
      const above = surface[Math.min(index + stride, surface.length - stride + col)]
      const below = surface[Math.max(index - stride, col)]
      const tangent = surface[col === across ? index : index + 1]
        .clone()
        .sub(surface[col === 0 ? index : index - 1])
      const normal = above.clone().sub(below).cross(tangent).normalize()
      if (normal.dot(direction) < 0) normal.negate()
      positions.push(...surface[index].clone().addScaledVector(normal, -thickness).toArray())
      uv.push(col / across, Math.floor(index / stride) / (rows.length - 1))
    }
    const paneIndices = !side && start === 27 ? heatedGlass : glass
    function edge(a: number, b: number) {
      seal.push(a, b, a + layer, b, b + layer, a + layer)
    }
    for (let row = 0; row < grid.length - 1; row++) {
      const lower = grid[row]
      const upper = grid[row + 1]
      let i = 0
      let j = 0
      while (i < lower.length - 1 || j < upper.length - 1) {
        const a = vertexIds.get(lower[i].index)!
        const b = vertexIds.get(upper[j].index)!
        const lowerMid = (lower[i].col + (lower[i + 1]?.col ?? Infinity)) / 2
        const upperMid = (upper[j].col + (upper[j + 1]?.col ?? Infinity)) / 2
        const fromLower = lowerMid <= upperMid
        const c = vertexIds.get(fromLower ? lower[++i].index : upper[++j].index)!
        paneIndices.push(a, b, c, a + layer, c + layer, b + layer)
        if (fromLower && row === 0) edge(a, c)
        if (!fromLower && row === grid.length - 2) edge(c, b)
      }
      edge(vertexIds.get(upper[0].index)!, vertexIds.get(lower[0].index)!)
      edge(vertexIds.get(lower.at(-1)!.index)!, vertexIds.get(upper.at(-1)!.index)!)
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
