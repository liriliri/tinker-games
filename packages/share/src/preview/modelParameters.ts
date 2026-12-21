import 'luna-color-picker/css'
import 'luna-param-panel/css'
import ParamPanel from 'luna-param-panel'
import type { ModelParameters } from '../models/types'
import type { ModelOptions } from './models'

export function modelParameterPanel(
  container: HTMLElement,
  parameters: ModelParameters | undefined,
  apply: (options: ModelOptions) => void,
) {
  const fields = Object.entries(parameters ?? {})
  if (!fields.length) return

  const panel = new ParamPanel(container, {
    title: 'Model parameters',
    theme: 'dark',
  })
  const values: ModelOptions = {}
  for (const [key, field] of fields) {
    values[key] = field.initial
    if ('choices' in field) {
      panel.add(values, key, {
        label: field.label,
        options: Object.keys(field.choices),
      })
    } else {
      const { label, min, max, step } = field
      panel.add(values, key, { label, min, max, step })
    }
  }
  panel.on('changeFinish', () =>
    apply(
      Object.fromEntries(
        fields.map(([key, field]) => [
          key,
          'choices' in field ? field.choices[values[key]] : values[key],
        ]),
      ),
    ),
  )
  return panel
}
