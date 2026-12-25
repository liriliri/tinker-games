import models from './models'
import { defineProp } from '../../defineModel'
import { woodlandMassGeometry } from './share/geometry'
import { treeMassMaterial } from './share/materials'

export function woodlandGeometry(w = 32, h = 12, variant = 0) {
  return woodlandMassGeometry(w, h, variant)
}

export const woodland = defineProp(models.woodland, {
  geometryKey: 'model/woodland',
  materialKey: 'model/treeMass',
  build: () => woodlandGeometry(),
  surface: treeMassMaterial,
})
