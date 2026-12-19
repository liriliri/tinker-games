import models from './models'
import { formula1Definition } from './share/definition'

/**
 * The formula car: an open-wheel racer with a painted livery, a driver and
 * four wheels. Importable on its own.
 */
export const formula1 = formula1Definition(models.formula1)

export default models.formula1
