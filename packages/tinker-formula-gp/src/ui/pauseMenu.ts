import { t } from 'tinker-share/lib/i18n'
import type { RaceSession } from '../game/session'
import { MenuPanel, renderMenuItem, type MenuActions } from './menuPanel'

export class PauseMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    session: RaceSession,
    actions: MenuActions,
  ) {
    const items = [
      ['resume', 'resume'],
      ['settings', 'settings'],
      ['restartSession', 'restart'],
      ['quitToTitle', 'title'],
    ]
    super(
      container,
      `
      <div class="panel sheet pause">
        <div class="rule"></div>
        <div class="head"><h2>${t('paused')}</h2><div class="sub">${t(session.def.labelKey)}</div></div>
        <div class="body">
          <div class="menu">
            ${items.map(([title, act], i) => renderMenuItem(t(title), act, undefined, i === 0)).join('')}
          </div>
        </div>
      </div>`,
      actions,
    )
  }
}
