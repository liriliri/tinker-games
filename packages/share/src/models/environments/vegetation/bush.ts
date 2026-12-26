import models from './models'
import { defineProp } from '../../defineModel'
import { bushClumpGeometry } from './share/geometry'
import { foliageMaterial } from './share/materials'

export function bushGeometry(compact = false) {
  return bushClumpGeometry(5.4, 1.7, 1.8, compact)
}

export const bush = defineProp(models.bush, {
  geometryKey: 'model/bush',
  materialKey: 'model/foliage',
  build: () => bushGeometry(),
  surface: foliageMaterial,
})
