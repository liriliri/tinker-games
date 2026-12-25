import models from './models'
import { defineProp } from '../../defineModel'
import { bushClumpGeometry } from './share/geometry'
import { treeMassMaterial } from './share/materials'

export function bushGeometry() {
  return bushClumpGeometry(5.4, 1.7, 1.8)
}

export const bush = defineProp(models.bush, {
  geometryKey: 'model/bush',
  materialKey: 'model/treeMass',
  build: () => bushGeometry(),
  surface: treeMassMaterial,
})
