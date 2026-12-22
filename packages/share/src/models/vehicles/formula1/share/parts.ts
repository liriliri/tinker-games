import * as T from 'three'
import { mergeGeometries } from '../../../../lib/models/geometry'

export class PaintedParts {
  private parts: T.BufferGeometry[] = []
  private colors: T.Color[] = []
  add(g: T.BufferGeometry, hex: number) {
    this.colors.push(new T.Color(hex))
    this.parts.push(g)
  }
  finish() {
    const g = mergeGeometries(this.parts)
    const colors = new Float32Array(g.attributes.position.count * 3)
    let offset = 0
    this.parts.forEach((part, i) => {
      const color = this.colors[i]
      for (let j = 0; j < part.attributes.position.count; j++) {
        color.toArray(colors, offset)
        offset += 3
      }
    })
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    return g
  }
}

export function tube(
  points: number[][],
  radius: number,
  segments = 16,
  sides = 8,
) {
  return new T.TubeGeometry(
    new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z))),
    segments,
    radius,
    sides,
  )
}
