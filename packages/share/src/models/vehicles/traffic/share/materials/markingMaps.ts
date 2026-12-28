import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from 'three'
import { cached, dataTexture } from '../../../../../lib/textures/surface'

// Compact strokes for the generic body-style badges and fictional registrations.
export const glyphs: Record<string, string[]> = {
  A: ['010', '101', '111', '101', '101'],
  N: ['1001', '1101', '1111', '1011', '1001'],
  V: ['10001', '10001', '10001', '01010', '00100'],
  S: ['111', '100', '111', '001', '111'],
  U: ['101', '101', '101', '101', '111'],
  W: ['10001', '10001', '10101', '10101', '01010'],
  G: ['1111', '1000', '1011', '1001', '1111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
}

export function registrationMap(text: string, width: number, height: number) {
  return cached(`traffic:plate:${text}:${width}:${height}`, () => {
    const size = 256
    const pixels = new Uint8Array(size * size * 4).fill(255)
    const letters = Array.from(text, (c) => glyphs[c])
    const columns = letters.reduce((sum, rows) => sum + rows[0].length + 1, -1)
    const cell = 0.012
    let left = -columns / 2
    for (const rows of letters) {
      rows.forEach((row, i) => {
        for (const run of row.matchAll(/1+/g)) {
          const start = Math.round(size * (0.5 + (left + run.index) * cell / width))
          const end = Math.round(size * (0.5 + (left + run.index + run[0].length) * cell / width))
          const bottom = Math.round(size * (0.5 + (1.5 - i) * cell / height))
          const top = Math.round(size * (0.5 + (2.5 - i) * cell / height))
          for (let y = bottom; y < top; y++) {
            for (let x = start; x < end; x++) {
              pixels.set([36, 41, 48], 4 * (y * size + x))
            }
          }
        }
      })
      left += rows[0].length + 1
    }
    return dataTexture(pixels, size, SRGBColorSpace)
  })
}

export function gaugeMap(side: number) {
  return cached(`traffic:gauge:${side}`, () => {
    const size = 256
    const needleAngle = side < 0 ? -1.86 : -2.25
    const needleSin = Math.sin(needleAngle)
    const needleCos = Math.cos(needleAngle)
    const pixels = new Uint8Array(size * size * 4)
    const tickStep = 1.5 * Math.PI / 20
    for (let row = 0; row < size; row++) {
      const y = ((row + 0.5) / size - 0.5) * 0.072
      for (let column = 0; column < size; column++) {
        const x = ((column + 0.5) / size - 0.5) * 0.072
        const r = Math.hypot(x, y)
        const angle = Math.atan2(x, y)
        const tick = Math.round(angle / tickStep + 10)
        const tickAngle = (tick - 10) * tickStep
        const along = x * needleSin + y * needleCos
        const lateral = x * needleCos - y * needleSin
        let color = [13, 17, 23]
        if (r < 0.034) color = [24, 31, 40]
        if (
          tick >= 0 && tick <= 20 &&
          Math.abs(angle - tickAngle) * r < 0.00085 &&
          Math.abs(r - 0.029) < (tick % 4 === 0 ? 0.0035 : 0.0015)
        ) color = tick >= 18 ? [222, 60, 62] : [218, 232, 242]
        if (along > -0.003 && along < 0.027 && Math.abs(lateral) < 0.001)
          color = [244, 68, 69]
        if (r < 0.003) color = [145, 154, 164]
        const offset = 4 * (row * size + column)
        pixels[offset] = color[0]
        pixels[offset + 1] = color[1]
        pixels[offset + 2] = color[2]
        pixels[offset + 3] = 255
      }
    }
    return dataTexture(pixels, size, SRGBColorSpace)
  })
}

export type BodyMark = {
  points: ReadonlyArray<readonly [z: number, y: number]>
  radius: number
}

export function bodyMarkMap(
  kind: string,
  length: number,
  bottom: number,
  height: number,
  marks: BodyMark[],
  width = 2048,
  rows = 512,
) {
  return cached(`traffic:body-marks:${kind}`, () => {
    const dx = length / width
    const dy = height / rows
    const feather = Math.hypot(dx, dy) / 2
    const pixels = new Uint8Array(width * rows * 4).fill(255)
    for (const { points, radius } of marks) {
      for (let i = 1; i < points.length; i++) {
        const [az, ay] = points[i - 1]
        const [bz, by] = points[i]
        const dz = bz - az
        const sy = by - ay
        const size = dz * dz + sy * sy
        if (size === 0) continue
        const reach = radius + feather
        const x0 = Math.max(0, Math.floor((Math.min(az, bz) + length / 2 - reach) / dx))
        const x1 = Math.min(width - 1, Math.ceil((Math.max(az, bz) + length / 2 + reach) / dx))
        const y0 = Math.max(0, Math.floor((Math.min(ay, by) - bottom - reach) / dy))
        const y1 = Math.min(rows - 1, Math.ceil((Math.max(ay, by) - bottom + reach) / dy))
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const z = (x + 0.5) * dx - length / 2 - az
            const v = (y + 0.5) * dy + bottom - ay
            const t = Math.min(1, Math.max(0, (z * dz + v * sy) / size))
            const distance = Math.hypot(z - t * dz, v - t * sy)
            const coverage = Math.min(1, Math.max(0, (reach - distance) / (2 * feather)))
            const offset = 4 * (y * width + x)
            const tone = Math.min(pixels[offset], Math.round(255 - 155 * coverage))
            pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = tone
          }
        }
      }
    }
    const texture = new DataTexture(pixels, width, rows)
    texture.colorSpace = SRGBColorSpace
    texture.channel = 1
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.needsUpdate = true
    return texture
  })
}

export function bumperMarks(clearance: number, height: number): BodyMark[] {
  return [{
    radius: 0.004,
    points: [
      [-0.76, clearance + height + 0.094],
      [-0.51, clearance + height + 0.048],
      [0, clearance + height + 0.04],
      [0.51, clearance + height + 0.048],
      [0.76, clearance + height + 0.094],
    ],
  }]
}

export function bumperMarkMap(width: number, clearance: number, height: number) {
  return bodyMarkMap(`bumper:${width}:${clearance}:${height}`, width, clearance, 0.4, bumperMarks(clearance, height), 1024, 256)
}

export function rearDefoggerMap() {
  return bodyMarkMap('rear-defogger', 1, 0, 1, [2, 3, 4, 5, 6].map((row) => ({
    points: [[-7 / 16, row / 8], [7 / 16, row / 8]],
    radius: 0.003,
  })), 256, 256)
}
