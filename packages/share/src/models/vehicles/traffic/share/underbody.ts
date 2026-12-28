import { BufferGeometry, Float32BufferAttribute, MathUtils } from 'three'

type Point = [number, number, number]

// Follow the sill on either side of the car, keeping the central tray level
// beneath the axles. The middle channel leaves room for the exhaust line.
export function underbody(
  contours: Point[][],
  well: number,
  clearance: number,
) {
  const vertices: number[] = []
  const indices: number[] = []
  const half = contours.at(-1)![0][2]
  const sections = contours.map((ring): Point[] => {
    const [x, y, z] = ring[0]
    const endBlend = Math.min(1, (half - Math.abs(z)) / 0.18)
    const floor = clearance
    const channel = clearance + 0.072 * endBlend
    const recess = Math.max(0, 1 - Math.abs(half - z - 0.315) / 0.24)
    const tunnelWidth = 0.096 + 0.28 * recess
    return [
      [x, y, z],
      [-well, y, z],
      [-well, floor, z],
      [-(tunnelWidth + 0.049), floor, z],
      [-tunnelWidth, channel, z],
      [tunnelWidth, channel, z],
      [tunnelWidth + 0.049, floor, z],
      [well, floor, z],
      [well, y, z],
      [-x, y, z],
    ]
  })

  // Keep the wheel-well returns and the bumper bend. Along the flat tray,
  // omit stations whose entire section lies on the adjacent strips.
  const retained = sections.filter((section, row) => {
    const z = section[0][2]
    if (row === 0 || row === sections.length - 1 || Math.abs(z) >= half - 0.46)
      return true
    const before = sections[row - 1]
    const after = sections[row + 1]
    const t = (z - before[0][2]) / (after[0][2] - before[0][2])
    return section.some(([x, y], column) => {
      const [ax, ay] = before[column]
      const [bx, by] = after[column]
      return (
        Math.abs(x - (ax + (bx - ax) * t)) > 1e-8 ||
        Math.abs(y - (ay + (by - ay) * t)) > 1e-8
      )
    })
  })

  // The flat trays need only their boundary rails. At the ends,
  // sample the outer returns and raised tunnel once across their width.
  const divisions = [2, 1, 1, 1, 2, 1, 1, 1, 2]
  let previous: number[][] = []
  function addVertex(point: Point) {
    const index = vertices.length / 3
    vertices.push(...point)
    return index
  }
  function triangle(a: number, b: number, c: number) {
    if (a !== b && b !== c && c !== a) indices.push(a, b, c)
  }
  for (const rails of retained) {
    const z = rails[0][2]
    const bent = Math.abs(z) >= half - 0.46
    const current: number[][] = []
    for (const [strip, divisionsAtEnd] of divisions.entries()) {
      const [x, y] = rails[strip]
      const end = rails[strip + 1]
      const count = bent ? divisionsAtEnd : 1
      // Keep separate normals on either side of each pressed fold.
      const first = addVertex(rails[strip])
      const row = [first]
      for (let i = 1; i < count; i++) {
        const t = i / count
        row.push(addVertex([
          MathUtils.lerp(x, end[0], t),
          MathUtils.lerp(y, end[1], t),
          z,
        ]))
      }
      // Collapse the return where its height drops to zero outside the wheel well.
      row.push(x === end[0] && y === end[1] ? first : addVertex(end))
      current.push(row)

      const before = previous[strip]
      if (!before) continue
      let i = 0
      let j = 0
      // Stitch the dense end row to the two-vertex middle row along shared edges.
      while (i < before.length - 1 || j < row.length - 1) {
        if ((i + 1) / (before.length - 1) <= (j + 1) / (row.length - 1)) {
          triangle(before[i], before[i + 1], row[j])
          i++
        } else {
          triangle(row[j], before[i], row[j + 1])
          j++
        }
      }
    }
    previous = current
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.addGroup(0, indices.length, 0)
  return geometry
}
