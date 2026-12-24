export interface XZBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** Axis-aligned XZ bounds over a set of points. */
export function boundsOfXZ<T>(
  items: Iterable<T>,
  point: (item: T) => { x: number; z: number },
): XZBounds {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const item of items) {
    const p = point(item)
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z)
    maxZ = Math.max(maxZ, p.z)
  }
  return { minX, maxX, minZ, maxZ }
}
