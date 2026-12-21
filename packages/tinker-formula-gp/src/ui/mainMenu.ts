import { t } from 'tinker-share/lib/i18n'
import { TEAMS } from '../game/car/teams'
import type { RaceSession } from '../game/session'
import type { FrontEndConfig } from '../game/types'
import { MenuPanel, type MenuActions } from './menuPanel'

export class MainMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    session: RaceSession,
    config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const c = session.circuit
    const items = [
      ['quickRace', `${config.laps} ${t('laps')}`, 'quick'],
      ['timeTrial', t('solo'), 'timeTrial'],
      ['settings', '', 'settings'],
    ]
    super(
      container,
      `
      <div class="wordmark"><b>FORMULA</b><i>GP</i></div>
      <div class="tagline">${t('tagline')}</div>
      <div class="speedline"></div>
      <div class="menu">
        ${items
          .map(
            ([title, d, act], i) => `
          <div class="item${i === 0 ? ' sel' : ''}" data-act="${act}">
            <span class="t">${t(title)}</span><span class="d">${d}</span>
          </div>`,
          )
          .join('')}
      </div>
      <div class="hint">${t('menuHint')}</div>
      <div class="brandbar">
        <span class="dot"></span><b>${t('circuitName')}</b>
        <span>${(c.length / 1000).toFixed(3)} KM</span>
        <span>${c.drsZones.length} ${t('drsZones')}</span>
        <span>${session.cars.length} ${t('cars')} · ${TEAMS.length} ${t('teams')}</span>
        <span style="margin-left:auto">${t('techBadge')}</span>
      </div>`,
      actions,
    )
  }
}
