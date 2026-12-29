import type { EnvironmentCircuit } from './common'

// Index the centreline by Z so even dense tree scatters only test nearby edges.
// A normal offset can cross another stretch of track at a hairpin.
export function infieldTest(circuit: EnvironmentCircuit) {
  const { samples } = circuit
  const rows = new Map<number, number[]>()
  const row = (z: number) => Math.floor(z / 32)
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i].position.z
    const b = samples[(i + 1) % samples.length].position.z
    for (let j = row(Math.min(a, b)); j <= row(Math.max(a, b)); j++) {
      const edges = rows.get(j)
      if (edges) edges.push(i)
      else rows.set(j, [i])
    }
  }
  return (x: number, z: number) => {
    let inside = false
    const edges = rows.get(row(z))
    if (!edges) return false
    for (const i of edges) {
      const a = samples[i].position
      const b = samples[(i + 1) % samples.length].position
      if (a.z > z === b.z > z) continue
      if (x < a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)) inside = !inside
    }
    return inside
  }
}
