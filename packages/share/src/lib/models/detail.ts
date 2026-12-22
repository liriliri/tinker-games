export type DetailLevel = 'high' | 'medium' | 'low'

export const DEFAULT_DETAIL: DetailLevel = 'high'
export const DETAIL_PARAMETERS = {
  detail: {
    label: 'Detail',
    initial: 'High',
    choices: { High: DEFAULT_DETAIL, Medium: 'medium', Low: 'low' },
  },
}
