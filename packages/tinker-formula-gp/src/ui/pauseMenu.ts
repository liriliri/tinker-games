import { t } from 'tinker-share/lib/i18n'
import { TYRES } from '../game/rules'
import type { RaceSession } from '../game/session'
import { MenuPanel, type MenuActions } from './menuPanel'

export class PauseMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    session: RaceSession,
    actions: MenuActions,
  ) {
    const s = session
    const snap = s.snapshot()
    const st = s.state[s.playerIndex]
    const me = snap.standings.find((x) => x.index === s.playerIndex)
    const items = [
      ['resume', 'resume'],
      ['settings', 'settings'],
      ['restartSession', 'restart'],
      ['quitToTitle', 'title'],
    ]
    const tyre = TYRES[st.compound] ?? TYRES.medium
    const laps = Math.max(1, s.totalLaps)
    // Laps of fuel in hand. This uses the burn rate race control actually
    // calibrated (`_fuelPerLap`, which carries a 0.8-lap reserve) rather than
    // the flat `103 / laps` the HUD assumes, so the number is the truth.
    const perLap = s._fuelPerLap || 103 / laps
    const margin = st.fuel / perLap - (laps - snap.lapsDone)
    const row = (caption: string, value: string, colour?: string) => `
      <div class="row" style="grid-template-columns:1fr auto">
        <div class="lab">${t(caption)}</div>
        <div class="num" style="font-size:21px${colour ? `;color:${colour}` : ''}">${value}</div>
      </div>`
    const outstanding = Math.max(0, st.penalty - st.penaltyServed)
    super(
      container,
      `
      <div class="panel pause">
        <div class="rule"></div>
        <div class="head"><h2>${t('paused')}</h2><div class="sub">${t(snap.sessionLabel)}</div></div>
        <div class="body" style="gap:9px;padding:18px 20px 6px">
          ${row('position', `P${me?.position ?? 1}`)}
          ${row('lap', `${snap.lap} / ${snap.totalLaps}`)}
          ${row(
            'interval',
            me && me.position > 1 && isFinite(me.interval as number)
              ? `+${(me.interval as number).toFixed(3)}`
              : '—',
          )}
          ${row('bestLap', snap.bestLapText)}
          ${row(
            'tyres',
            `<span style="color:${tyre.colour}">${t(tyre.labelKey)}</span>` +
              `<span style="color:rgba(223,233,243,.5);font-size:14px"> ${st.tyreAge}L` +
              ` · ${Math.round(st.tyreLife * 100)}%</span>`,
          )}
          ${row(
            'fuel',
            `${st.fuel.toFixed(1)}<span style="font-size:12px;color:rgba(223,233,243,.5)">kg</span>` +
              `<span style="font-size:14px;color:${margin >= 0 ? '#22e07c' : '#ff2d37'}">` +
              ` ${margin >= 0 ? '+' : ''}${margin.toFixed(2)}L</span>`,
          )}
          ${outstanding > 0 ? row('penalty', `+${outstanding.toFixed(0)}s`, '#ff9a17') : ''}
          ${st.warnings > 0 ? row('trackLimits', `${st.warnings} / 3`, '#ff9a17') : ''}
          <div class="menu" style="width:auto;margin-top:10px">
            ${items.map(([title, act], i) => `<div class="item${i === 0 ? ' sel' : ''}" data-act="${act}"><span class="t">${t(title)}</span></div>`).join('')}
          </div>
        </div>
      </div>`,
      actions,
    )
  }
}
