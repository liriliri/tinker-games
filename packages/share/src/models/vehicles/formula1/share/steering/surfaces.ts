import { Vector2 } from 'three'
import { fabric } from '../../../../../textures/materials/fabric'

export const controlWeaveOptions = {
  size: 512,
  tows: 14,
  key: 'camera/cockpit-weave',
}
export const controlKnitOptions = { size: 512, key: 'camera/cockpit-knit' }

export function controlFabricSurface(strength: number) {
  const maps = fabric.create(controlKnitOptions)
  return {
    normalMap: maps.normalMap,
    normalScale: new Vector2(strength, strength),
    roughnessMap: maps.ormMap,
  }
}
