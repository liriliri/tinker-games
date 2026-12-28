import { BufferGeometry, Float32BufferAttribute } from 'three'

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

  let previous: number[] = []
  for (const section of retained) {
    // The vertical return collapses to a single vertex outside each wheel well.
    const current: number[] = []
    for (const [i, point] of section.entries()) {
      const last = section[i - 1]
      if (last && point[0] === last[0] && point[1] === last[1]) {
        current.push(current[i - 1])
      } else {
        current.push(vertices.length / 3)
        vertices.push(...point)
      }
    }
    for (let i = 0; i < previous.length - 1; i++) {
      const a = previous[i],
        b = previous[i + 1]
      const c = current[i],
        d = current[i + 1]
      if (a !== b) indices.push(a, b, c)
      if (c !== d) indices.push(c, b, d)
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
