import { BoxGeometry, Mesh, type Group, type Material } from 'three'
import { glyphs } from './materials/markingMaps'

export function lettering(
  root: Group,
  material: Material,
  text: string,
  y: number,
  z: number,
  size: number,
  end: number,
) {
  const letters = Array.from(text, (c) => glyphs[c])
  const width = letters.reduce((sum, rows) => sum + rows[0].length + 1, -1)
  let left = -width / 2
  for (const rows of letters) {
    rows.forEach((row, i) => {
      for (const run of row.matchAll(/1+/g)) {
        const n = run[0].length
        const block = new Mesh(new BoxGeometry(size * n, size, 0.002), material)
        block.position.set(
          end * (left + run.index + n / 2) * size,
          y + (2 - i) * size,
          z,
        )
        root.add(block)
      }
    })
    left += rows[0].length + 1
  }
}
