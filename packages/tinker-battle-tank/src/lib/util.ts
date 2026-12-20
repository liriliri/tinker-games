export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Collision test ported from the reference: symmetric-ish AABB overlap. */
export function testCollide(subject: Rect, object: Rect, threshold = 0) {
  return (
    between(
      subject.x - object.width,
      object.x,
      subject.x + subject.width,
      threshold,
    ) &&
    between(
      subject.y - object.height,
      object.y,
      subject.y + subject.height,
      threshold,
    )
  )
}

export function between(
  min: number,
  value: number,
  max: number,
  threshold = 0,
) {
  return min - threshold <= value && value <= max + threshold
}

export function mergeRects(a: Rect, b: Rect): Rect {
  const left = Math.min(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const right = Math.max(a.x + a.width, b.x + b.width)
  const bottom = Math.max(a.y + a.height, b.y + b.height)
  return { x: left, y: top, width: right - left, height: bottom - top }
}
