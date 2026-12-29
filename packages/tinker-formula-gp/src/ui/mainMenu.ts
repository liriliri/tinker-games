import { t } from 'tinker-share/lib/i18n'
import type { Circuit } from 'tinker-share/scenes/track/circuit'
import type { FrontEndConfig } from '../game/types'
import { MenuPanel, renderMenuItem, type MenuActions } from './menuPanel'

export const wordmark = '<div class="wordmark"><b>FORMULA</b><i>GP</i></div>'

export class MainMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    _circuit: Circuit,
    config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const items = [
      ['quickRace', `${config.laps} ${t('laps')}`, 'quick'],
      ['timeTrial', t('solo'), 'timeTrial'],
      ['settings', '', 'settings'],
    ]
    super(
      container,
      `
      ${wordmark}
      <div class="tagline">${t('tagline')}</div>
      <div class="speedline"></div>
      <div class="menu">
        ${items
          .map(
            ([title, d, act], i) => `
          ${renderMenuItem(t(title), act, d, i === 0)}`,
          )
          .join('')}
      </div>`,
      actions,
    )
  }
}
