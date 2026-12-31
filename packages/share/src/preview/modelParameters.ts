import 'luna-color-picker/css'
import 'luna-param-panel/css'
import ParamPanel from 'luna-param-panel'
import type { ModelParameters } from '../models/types'
import type { ModelOptions } from './models'

/** The renderer picker a TSL preview shows next to its parameters. */
interface RendererOption {
  value: string
  options: string[]
  apply: (value: string) => void
}

export function modelParameterPanel(
  container: HTMLElement,
  parameters: ModelParameters | undefined,
  apply: (options: ModelOptions) => void,
  title: string,
  renderer?: RendererOption,
  current?: ModelOptions,
) {
  const fields = Object.entries(parameters ?? {})
  if (!fields.length && !renderer) return

  const panel = new ParamPanel(container, {
    title,
    theme: 'dark',
  })
  // The renderer picker leads the panel: it decides how everything below draws.
  const choice = { renderer: renderer?.value ?? '' }
  if (renderer)
    panel.add(choice, 'renderer', {
      label: 'Renderer',
      options: renderer.options,
    })
  const values: ModelOptions = {}
  for (const [key, field] of fields) {
    const value = current?.[key]
    values[key] =
      'choices' in field
        ? (Object.keys(field.choices).find(
            (label) => field.choices[label] === value,
          ) ?? field.initial)
        : (value ?? field.initial)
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
  panel.on('changeFinish', (_object: unknown, property: string) => {
    if (property === 'renderer') {
      renderer?.apply(choice.renderer)
      return
    }
    if (!fields.length) return
    apply(
      Object.fromEntries(
        fields.map(([key, field]) => [
          key,
          'choices' in field ? field.choices[values[key]] : values[key],
        ]),
      ),
    )
  })
  return panel
}
