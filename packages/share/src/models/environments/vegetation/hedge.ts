import models from './models'
import { defineProp } from '../../defineModel'
import { hedgerowGeometry } from './share/geometry'
import { foliageMaterial } from './share/materials'

export function hedgeGeometry(compact = false) {
  return hedgerowGeometry(8.4, 2.5, 2.3, compact)
}

export const hedge = defineProp(models.hedge, {
  geometryKey: 'model/hedge',
  materialKey: 'model/foliage',
  build: () => hedgeGeometry(),
  surface: foliageMaterial,
})
