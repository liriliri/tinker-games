import { Color, Vector3 } from 'three'
import { Kit } from '../../../lib/models/kit'

// Horizontal elliptical sections, from bottom to top. Front faces +Z.
export type Section = [
  y: number,
  z: number,
  widthRadius: number,
  depthRadius: number,
  x?: number,
  pitch?: number,
]

export class FigureKit extends Kit {
  private readonly paint = new Color()
  private readonly normal = new Vector3()
  private readonly edge = new Vector3()
  constructor(private readonly density: number) {
    super(1.1)
  }

  // Emit flat faces directly. Each vertex carries the face normal and instance mask.
  triangles(points: Vector3[], colour: number, mask = 0) {
    const color = this.paint.setHex(colour)
    if (mask) this.masked = true
    for (let i = 0; i < points.length; i += 3) {
      const a = points[i],
        b = points[i + 1],
        c = points[i + 2]
      const n = this.normal
        .subVectors(c, b)
        .cross(this.edge.subVectors(a, b))
        .normalize()
      for (let j = i; j < i + 3; j++) {
        const v = points[j]
        this.idx.push(this.pos.length / 3)
        this.pos.push(v.x, v.y, v.z)
        this.nrm.push(n.x, n.y, n.z)
        this.col.push(color.r, color.g, color.b)
        this.uv.push(0, 0)
        this.msk.push(mask)
      }
    }
  }

  loft(rows: Section[], colour: number, mask = 0, n = 8) {
    n = this.density > 1 ? n * this.density : Math.max(4, n + 1)
    const vertices: Vector3[] = []
    const rings = rows.map(([y, z, w, d, x = 0, pitch = 0]) =>
      Array.from({ length: n }, (_, i) => {
        const angle = ((i + 0.5) * 2 * Math.PI) / n
        const depth = d * Math.cos(angle)
        return new Vector3(
          x + w * Math.sin(angle),
          y - depth * Math.sin(pitch),
          z + depth * Math.cos(pitch),
        )
      }),
    )
    const first = rings[0],
      last = rings[rings.length - 1]
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      for (let r = 1; r < rings.length; r++) {
        const a = rings[r - 1],
          b = rings[r]
        vertices.push(a[i], a[j], b[i], b[i], a[j], b[j])
      }
      if (i > 0 && i < n - 1)
        vertices.push(first[0], first[j], first[i], last[0], last[i], last[j])
    }
    this.triangles(vertices, colour, mask)
  }
}
