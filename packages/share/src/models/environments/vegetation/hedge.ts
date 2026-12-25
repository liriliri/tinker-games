import models from './models'
import { defineProp } from '../../defineModel'
import { hedgerowGeometry } from './share/geometry'
import { treeMassMaterial } from './share/materials'

export function hedgeGeometry() {
  return hedgerowGeometry(8.4, 2.5, 2.3)
}

export const hedge = defineProp(models.hedge, {
  geometryKey: 'model/hedge',
  materialKey: 'model/treeMass',
  build: () => hedgeGeometry(),
  surface: treeMassMaterial,
})
