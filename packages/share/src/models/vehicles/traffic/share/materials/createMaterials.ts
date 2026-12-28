import { MeshPhysicalMaterial, MeshStandardMaterial, NoColorSpace, Vector2, type ColorRepresentation } from 'three'
import { cached, dataTexture } from '../../../../../lib/textures/surface'
import { fabric } from '../../../../../textures/materials/fabric'
import { rubber } from '../../../../../textures/materials/rubber'
import { gaugeMap, registrationMap } from './markingMaps'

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

export function createTrafficMaterials(color: ColorRepresentation) {
  const grain = cached('traffic:grain', grainTile)
  const weave = fabric.create({ size: 256, colour: [1, 1, 1] })
  const tread = rubber.create({ size: 256, scuff: 0.16 })
  const paint = new MeshPhysicalMaterial({
    metalness: 0.45,
    roughness: 0.32,
    clearcoat: 0.72,
    clearcoatRoughness: 0.22,
    color: color,
  })
  const glass = new MeshStandardMaterial({
    color: 0x365569,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    metalness: 0.42,
    roughness: 0.2,
  })
  const trim = new MeshStandardMaterial({
    color: 0x20242a,
    bumpMap: grain,
    bumpScale: 0.00012,
    roughnessMap: grain,
    roughness: 0.89,
  })
  const alloy = new MeshStandardMaterial({
    color: 0xa6afb5,
    metalness: 0.67,
    roughness: 0.3,
  })
  const headlamp = new MeshStandardMaterial({
    color: 0xdcecf1,
    emissive: 0xb6e4ff,
    emissiveIntensity: 0.24,
    roughness: 0.3,
  })
  const taillamp = new MeshStandardMaterial({
    color: 0x981d29,
    emissive: 0xeb2433,
    emissiveIntensity: 0.21,
  })

  const stopLight = taillamp.clone()
  return {
    paint, glass, trim, alloy, headlamp, taillamp, stopLight,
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

export type TrafficMaterials = ReturnType<typeof createTrafficMaterials>

export function createGaugeMaterial(side: number) {
  const map = gaugeMap(side)
  return new MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.15,
    roughness: 0.48,
  })
}

export function createPlateMaterial(registration: string, width: number, height: number) {
  return new MeshStandardMaterial({
    color: 0xe3e6db,
    roughness: 0.36,
    map: registrationMap(registration, width, height),
  })
}
