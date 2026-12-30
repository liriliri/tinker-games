import { t } from 'tinker-share/lib/i18n'
import type { Circuit } from 'tinker-share/scenes/track/circuit'
import type { FrontEndConfig } from '../game/types'
import { MenuPanel, renderMenuItem, type MenuActions } from './menuPanel'

export const WORDMARK = '<div class="wordmark"><b>FORMULA</b><i>GP</i></div>'

export class MainMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    _circuit: Circuit,
    _config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const items = [
      ['quickRace', 'quick'],
      ['timeTrial', 'timeTrial'],
      ['settings', 'settings'],
    ]
    super(
      container,
      `
      ${WORDMARK}
      <div class="tagline">${t('tagline')}</div>
      <div class="speedline"></div>
      <div class="menu">
        ${items
          .map(
            ([title, act], i) => `
          ${renderMenuItem(t(title), act, '', i === 0)}`,
          )
          .join('')}
      </div>`,
      actions,
    )
  }
}
