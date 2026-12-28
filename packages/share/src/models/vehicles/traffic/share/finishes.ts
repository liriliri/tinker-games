import { MeshStandardMaterial, NoColorSpace, Vector2 } from 'three'
import { cached, dataTexture } from '../../../../lib/textures/surface'
import { fabric } from '../../../../textures/materials/fabric'
import { rubber } from '../../../../textures/materials/rubber'

// Red stores the trim bump grain; green stores its roughness.
function grainTile() {
  const size = 128
  const pixels = new Uint8Array(size * size * 4)
  let seed = 27183
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
    pixels[i + 1] = (seed & 31) < 3 ? 139 : 208 + ((seed >>> 12) & 31)
    pixels[i + 2] = 0
    pixels[i + 3] = 255
  }
  return dataTexture(pixels, size, NoColorSpace)
}

export function trafficFinishes() {
  const grain = cached('traffic:grain', grainTile)
  const weave = fabric.create({ size: 256, colour: [1, 1, 1] })
  const tread = rubber.create({ size: 256, scuff: 0.16 })
  return {
    plastic: {
      bumpMap: grain,
      bumpScale: 0.00012,
      roughnessMap: grain,
      roughness: 0.89,
    },
    upholstery: {
      map: weave.map,
      normalMap: weave.normalMap,
      normalScale: new Vector2(0.34, 0.34),
      roughnessMap: weave.roughnessMap,
    },
    tyre: new MeshStandardMaterial({
      color: 0x59595c,
      map: tread.map,
      roughnessMap: tread.roughnessMap,
      normalMap: tread.normalMap,
      normalScale: new Vector2(0.24, 0.24),
    }),
  }
}
