import { clamp } from 'tinker-share/lib/math'
interface BarrierBody {
  position: { x: number; z: number }
  yaw: number
  yawRate: number
  u: number
  v: number
  displace(dx: number, dz: number): void
}

export const HULL = [
  { z: -2.05, r: 0.82 },
  { z: -0.15, r: 1 },
  { z: 1.8, r: 1 },
]

interface Edge {
  x: number
  z: number
  tx: number
  tz: number
  length: number
  halfWidth: number
}

interface Hit {
  time: number
  nx: number
  nz: number
  depth: number
}

const CELL = 16
const cellKey = (x: number, z: number): number =>
  (x + 32768) * 65536 + (z + 32768)

export class BarrierContacts {
  private readonly cells = new Map<number, Edge[]>()

  /** Coincident endpoints with a positive half-width form a round obstacle. */
  add(ax: number, az: number, bx: number, bz: number, halfWidth = 0): void {
    const length = Math.hypot(bx - ax, bz - az)
    if (length < 1e-4 && halfWidth <= 0) return
    const edge = {
      x: ax,
      z: az,
      tx: length ? (bx - ax) / length : 0,
      tz: length ? (bz - az) / length : 0,
      length,
      halfWidth,
    }
    for (
      let x = Math.floor((Math.min(ax, bx) - halfWidth) / CELL);
      x <= Math.floor((Math.max(ax, bx) + halfWidth) / CELL);
      x++
    ) {
      for (
        let z = Math.floor((Math.min(az, bz) - halfWidth) / CELL);
        z <= Math.floor((Math.max(az, bz) + halfWidth) / CELL);
        z++
      ) {
        const key = cellKey(x, z)
        let cell = this.cells.get(key)
        if (!cell) this.cells.set(key, (cell = []))
        cell.push(edge)
      }
    }
  }

  /** Visit each obstacle once, even when it spans several collision cells. */
  *segments(): IterableIterator<Readonly<Edge>> {
    const visited = new Set<Edge>()
    for (const cell of this.cells.values()) {
      for (const edge of cell) {
        if (visited.has(edge)) continue
        visited.add(edge)
        yield edge
      }
    }
  }

  resolve(
    car: BarrierBody,
    previousX: number,
    previousZ: number,
    previousYaw = car.yaw,
  ): number | null {
    const sa = Math.sin(car.yaw)
    const ca = Math.cos(car.yaw)
    const previousSin = Math.sin(previousYaw)
    const previousCos = Math.cos(previousYaw)
    let hit: Hit | undefined
    for (const wheelbase of HULL) {
      const { z, r } = wheelbase
      const ax = previousX + previousSin * z
      const az = previousZ + previousCos * z
      const bx = car.position.x + sa * z
      const bz = car.position.z + ca * z
      for (
        let x = Math.floor((Math.min(ax, bx) - r) / CELL);
        x <= Math.floor((Math.max(ax, bx) + r) / CELL);
        x++
      ) {
        for (
          let j = Math.floor((Math.min(az, bz) - r) / CELL);
          j <= Math.floor((Math.max(az, bz) + r) / CELL);
          j++
        ) {
          const cell = this.cells.get(cellKey(x, j))
          if (!cell) continue
          for (const edge of cell) {
            const candidate = barrierHit(edge, ax, az, bx, bz, r)
            if (
              candidate &&
              (!hit ||
                candidate.time < hit.time ||
                (candidate.time === hit.time && candidate.depth > hit.depth))
            )
              hit = candidate
          }
        }
      }
    }
    if (!hit) return null

    const { nx, nz, depth } = hit
    car.displace(nx * (depth + 0.01), nz * (depth + 0.01))
    const vx = -sa * car.u + ca * car.v
    const vz = -ca * car.u - sa * car.v
    const normalSpeed = vx * nx + vz * nz
    if (normalSpeed < 0) {
      const drag = clamp(0.18 + -normalSpeed * 0.025, 0.18, 0.65)
      const tx = vx - normalSpeed * nx
      const tz = vz - normalSpeed * nz
      const nextX = tx * (1 - drag) - nx * normalSpeed * 0.08
      const nextZ = tz * (1 - drag) - nz * normalSpeed * 0.08
      car.u = -sa * nextX - ca * nextZ
      car.v = ca * nextX - sa * nextZ
      car.yawRate = clamp(car.yawRate * (1 - drag), -2.5, 2.5)
    }
    return Math.max(0, -normalSpeed)
  }

  /** Whether a disc `(x, z, radius)` overlaps any registered barrier segment. */
  intersects(x: number, z: number, radius: number): boolean {
    const minX = Math.floor((x - radius) / CELL)
    const maxX = Math.floor((x + radius) / CELL)
    const minZ = Math.floor((z - radius) / CELL)
    const maxZ = Math.floor((z + radius) / CELL)
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const cell = this.cells.get(cellKey(cx, cz))
        if (!cell) continue
        for (const edge of cell) {
          const dx = x - edge.x
          const dz = z - edge.z
          const along = clamp(dx * edge.tx + dz * edge.tz, 0, edge.length)
          const px = dx - edge.tx * along
          const pz = dz - edge.tz * along
          const limit = radius + edge.halfWidth
          if (px * px + pz * pz <= limit * limit) return true
        }
      }
    }
    return false
  }
}

function barrierHit(
  edge: Edge,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): Hit | undefined {
  const x = ax - edge.x
  const z = az - edge.z
  if (!edge.length) {
    return circleHit(
      x,
      z,
      bx - edge.x,
      bz - edge.z,
      radius + edge.halfWidth,
      1,
      0,
    )
  }
  const signedStart = x * -edge.tz + z * edge.tx
  const side = Math.sign(signedStart) || 1
  const nx = -edge.tz * side
  const nz = edge.tx * side
  const start = Math.abs(signedStart)
  const end = (bx - edge.x) * nx + (bz - edge.z) * nz
  const width = radius + edge.halfWidth
  const alongStart = x * edge.tx + z * edge.tz
  const alongEnd = (bx - edge.x) * edge.tx + (bz - edge.z) * edge.tz
  const alongMin = Math.min(alongStart, alongEnd)
  const alongMax = Math.max(alongStart, alongEnd)
  let hit: Hit | undefined
  if (end < width) {
    const time = start > width ? (start - width) / (start - end) : 0
    const along = alongStart + (alongEnd - alongStart) * time
    if (along >= 0 && along <= edge.length)
      hit = { time, nx, nz, depth: width - end }
  }

  // Even if the final position clears the rail face, the swept hull can
  // clip an exposed end, such as the tip of the pit divider.
  if (alongMin < width && alongMax > -width) {
    const first = circleHit(x, z, bx - edge.x, bz - edge.z, width, nx, nz)
    if (first && (!hit || first.time < hit.time)) hit = first
  }
  if (alongMin < edge.length + width && alongMax > edge.length - width) {
    const ex = edge.x + edge.tx * edge.length
    const ez = edge.z + edge.tz * edge.length
    const last = circleHit(ax - ex, az - ez, bx - ex, bz - ez, width, nx, nz)
    if (last && (!hit || last.time < hit.time)) hit = last
  }
  return hit
}

/** Contact between two moving circles, expressed in their relative frame. */
export function circleHit(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
  fallbackX: number,
  fallbackZ: number,
): Hit | undefined {
  const dx = bx - ax
  const dz = bz - az
  const length2 = dx * dx + dz * dz
  const start2 = ax * ax + az * az
  if (start2 >= radius * radius && length2 > 1e-8) {
    const dot = ax * dx + az * dz
    const closest = clamp(-dot / length2, 0, 1)
    const nearX = ax + dx * closest
    const nearZ = az + dz * closest
    if (closest > 0 && nearX * nearX + nearZ * nearZ < radius * radius) {
      const discriminant = dot * dot - length2 * (start2 - radius * radius)
      const time = (-dot - Math.sqrt(Math.max(0, discriminant))) / length2
      const nx = (ax + dx * time) / radius
      const nz = (az + dz * time) / radius
      return { time, nx, nz, depth: radius - (bx * nx + bz * nz) }
    }
  }

  const end2 = bx * bx + bz * bz
  if (end2 >= radius * radius) return
  const distance = Math.sqrt(end2)
  return {
    time: 1,
    nx: distance > 1e-4 ? bx / distance : fallbackX,
    nz: distance > 1e-4 ? bz / distance : fallbackZ,
    depth: radius - distance,
  }
}
