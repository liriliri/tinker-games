import { CylinderGeometry, Mesh, MeshStandardMaterial } from 'three'
import { cached } from '../../../../lib/textures/surface'
import { dataTexture } from '../../../../lib/textures/dataTexture'

// The cap's circular UVs carry the tyre wall, rim, spokes and hub together.
function wheelMap() {
  const size = 128
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) * 2) / size - 1
    const y = ((Math.floor(i / size) + 0.5) * 2) / size - 1
    const r = Math.hypot(x, y)
    const angle = Math.atan2(y, x)
    const spoke = Math.abs(Math.sin(2.5 * angle)) * r < 0.108
    let shade = 29
    if (r > 1.23)
      shade = 255 // neutral corner for untextured parts in static batches
    else if (r > 0.9) shade = 23
    else if (r > 0.82) shade = 37
    else if (r < 0.1) shade = 73
    else if (r < 0.19 || (r < 0.61 && spoke)) shade = 173
    else if (r < 0.51) shade = 60
    else if (r < 0.61) shade = 32
    else if (r < 0.69) shade = 192
    pixels.set([shade, shade, Math.min(255, shade + 4), 255], i * 4)
  }
  return dataTexture(pixels, size, size)
}

export function lowWheel(radius: number, side: number) {
  const geo = new CylinderGeometry(radius, radius, 0.23, 12)
  const { uv, normal } = geo.attributes
  // After rotation about Z the outward cap has local normal -side Y.
  for (let i = 0; i < uv.count; i++) {
    if (normal.getY(i) !== -side) uv.setXY(i, 0.98, 0.5)
  }
  const material = new MeshStandardMaterial({
    map: cached('traffic:low-wheel', wheelMap),
    roughness: 0.72,
  })
  const mesh = new Mesh(geo, material)
  mesh.rotation.z = Math.PI / 2
  return mesh
}
