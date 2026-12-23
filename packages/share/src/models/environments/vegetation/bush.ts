import models from './models'
import { defineProp } from '../../defineModel'
import { crossedCardGeometry } from './share/geometry'
import { treeMassMaterial } from './share/materials'

export function bushGeometry() {
  return crossedCardGeometry(5.4, 1.7, 1.5, 1.5)
}

export const bush = defineProp(models.bush, {
  geometryKey: 'model/bush',
  materialKey: 'model/treeMass',
  build: () => bushGeometry(),
  surface: treeMassMaterial,
})
