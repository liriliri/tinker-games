import type { Team } from './types'

/**
 * The showcase palette: what the model viewer renders, and what a consumer
 * gets when it creates a car without passing one of its own.
 *
 * A game brings its own roster - real team names, colours and numbers - and
 * hands each car the palette it wants painted.
 */
export const REFERENCE_TEAM: Team = {
  id: 'apex-reference',
  name: 'Apex Reference',
  short: 'REF',
  primary: '#c8102e',
  basecoat: '#7e1f27',
  secondary: '#0e1014',
  accent: '#ffd400',
  metallic: 0.3,
  style: 'flash',
  drivers: [{ name: 'REFERENCE', code: 'REF', number: 0 }],
}
