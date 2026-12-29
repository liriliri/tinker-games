import type { MeshStandardMaterial } from 'three'
import { skin } from './geometry'
import type { Point } from './types'

// Keep the pillar boundaries on both flanks, but span each screen in four strips.
export function lowCanopy(
  cabin: Point[][],
  materials: MeshStandardMaterial[],
  finish: (row: number, column: number) => number | undefined,
  sunroof: boolean,
) {
  const levels = [0, 2, 3, 11, 12, 14, 16]
  const screen = [0, 2, 8, 14, 16]
  const half = [...screen, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26]
  const columns = [...half, ...half.map((i) => i + 27)]
  const rings = levels.map((level) => columns.map((i) => cabin[level][i]))
  return skin(
    rings,
    materials,
    (r, i) => (levels[r] >= 12 ? 0 : finish(levels[r], columns[i])),
    true,
    (points, indices, start) => {
      const top = rings.at(-1)!
      // Reuse the perimeter vertices for a closed roof with smooth shoulders.
      let prev = screen.map((_, i) => start + i)
      for (let row = 1; row <= 11; row++) {
        const left = top.length - row
        const right = screen.length - 1 + row
        const next = screen.map((col, i) => {
          if (row === 11) return start + half.length + screen.length - 1 - i
          if (col === 0) return start + left
          if (col === 16) return start + right
          const [x, y, z] = top[right]
          const u = col / 8 - 1
          return points.push([x * u, y + 0.025 * (1 - u * u), z]) - 1
        })
        for (let i = 0; i < 4; i++) {
          const glass = sunroof && row >= 3 && row <= 7 && (i === 1 || i === 2)
          indices[glass ? 2 : 0].push(
            prev[i],
            next[i],
            prev[i + 1],
            prev[i + 1],
            next[i],
            next[i + 1],
          )
        }
        prev = next
      }
    },
  )
}
