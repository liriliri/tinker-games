import { BufferGeometry, Float32BufferAttribute, Vector2, Vector3 } from 'three'

// Cross grooves sweep outwards from the centre rib. Keep the sidewall
// circular and the raised blocks inside the nominal rolling radius.
export function tyreGeometry(radius: number, rim: number, grooves: number) {
  const flank = [
    new Vector2(rim - 0.005, -0.096),
    new Vector2(rim + 0.003, -0.109),
    new Vector2(rim + 0.021, -0.116),
    new Vector2(radius - 0.042, -0.119),
    new Vector2(radius - 0.021, -0.115),
    new Vector2(radius - 0.009, -0.106),
    new Vector2(radius - 0.002, -0.09),
    new Vector2(radius, -0.078),
  ]
  const profile = [...flank]
  for (const channel of [-0.059, -0.02, 0.02, 0.059]) {
    profile.push(
      new Vector2(radius, channel - 0.005),
      new Vector2(radius - 0.009, channel - 0.003),
      new Vector2(radius - 0.009, channel + 0.003),
      new Vector2(radius, channel + 0.005),
    )
  }
  profile.push(
    ...flank.reverse().map((p) => new Vector2(p.x, -p.y)),
    profile[0],
  )
  // One three-vertex groove per block. All profile rings share the
  // same column count, including the smooth flanks and channel floors.
  const steps = [0, 0.12, 0.48]
  const count = grooves * steps.length
  const stride = count + 1
  const points: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  for (const [row, { x, y }] of profile.entries()) {
    const distance = Math.abs(y)
    const tread = distance > 0.016 && distance < 0.11
    const sweep = tread ? (distance - 0.016) * 0.38 : 0
    const cut = tread && x >= radius - 0.003
    for (let col = 0; col <= count; col++) {
      const step = col % steps.length
      const phase = cut
        ? (Math.floor(col / steps.length) + steps[step]) / grooves
        : col / count
      const angle = phase * 2 * Math.PI + sweep / radius
      const r = cut && step === 1 ? x - 0.005 : x
      points.push(r * Math.sin(angle), y, r * Math.cos(angle))
      uv.push((8 * col) / count, (2 * row) / (profile.length - 1))
      if (row > 0 && col < count) {
        const a = (row - 1) * stride + col
        const b = a + stride
        indices.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  // The UV wrap duplicates one column. Share its lighting across the seam.
  const normals = geometry.getAttribute('normal')
  const normal = new Vector3()
  const opposite = new Vector3()
  for (let row = 0; row < profile.length; row++) {
    const first = row * stride
    const last = first + count
    normal.fromBufferAttribute(normals, first)
    normal.add(opposite.fromBufferAttribute(normals, last)).normalize()
    normals.setXYZ(first, normal.x, normal.y, normal.z)
    normals.setXYZ(last, normal.x, normal.y, normal.z)
  }
  return geometry
}
