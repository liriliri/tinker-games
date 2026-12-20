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

export function between(min: number, value: number, max: number, threshold = 0) {
  return min - threshold <= value && value <= max + threshold
}
