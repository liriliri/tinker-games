import { t } from 'tinker-share/lib/i18n'
import { SESSION_DEFS } from '../game/rules'
import { formatLapTime } from './hud'
import type { RaceSession } from '../game/session'
import { MenuPanel, type MenuActions } from './menuPanel'

export class RaceResults extends MenuPanel {
  constructor(
    container: HTMLElement,
    session: RaceSession,
    actions: MenuActions,
  ) {
    const s = session
    const rows = s.classification ?? s.classify()
    const race = s.sessionType === 'race'
    const nextType = s.nextSessionType
    const fl = s.fastestLap
    super(
      container,
      `
      <div class="panel sheet" style="width:min(1020px,92vw)">
        <div class="rule"></div>
        <div class="head"><h2>${t(s.def.labelKey)} — ${t('classification')}</h2>
          <div class="sub">${t('circuitName')}${race ? ` · ${s.totalLaps} ${t('laps')}` : ''}</div></div>
        <div class="scroll" style="padding-top:16px">
          <table>
            <thead><tr><th></th><th class="r">${t('pos')}</th><th>${t('driver')}</th><th>${t('team')}</th>
              <th class="r">${t(race ? 'timeGap' : 'bestLap')}</th>
              <th class="r">${t(race ? 'bestLap' : 'gap')}</th>
              <th class="r">${t(race ? 'stops' : 'laps')}</th><th class="r">${t('pts')}</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (r) => `
                <tr class="${r.index === s.playerIndex ? 'me' : ''}${r.out ? ' gone' : ''}${r.position! <= 3 ? ' podium' : ''}">
                  <td class="c"><span style="background:${r.colour};color:${r.colour}"></span></td>
                  <td class="p">${r.position}</td>
                  <td style="font-weight:700;letter-spacing:1.2px">${r.code}<span style="color:rgba(223,233,243,.42);font-weight:600;letter-spacing:.6px"> ${r.name}</span>${r.penalty ? `<span style="color:#ff9a17;font-size:10px;letter-spacing:1.4px"> +${r.penalty}s</span>` : ''}</td>
                  <td style="color:rgba(223,233,243,.55);font-size:11px;letter-spacing:1.1px">${r.team.toUpperCase()}</td>
                  <td class="t">${r.timeText}</td>
                  <td class="t ${fl && fl.index === r.index ? 'purple' : ''}">${race ? r.bestText : r.position! === 1 ? '—' : isFinite(r.gap!) ? `+${r.gap!.toFixed(3)}` : '—'}${fl && fl.index === r.index ? '<span class="fl"></span>' : ''}</td>
                  <td class="t">${race ? r.stops : r.laps}</td>
                  <td class="pts">${r.points || ''}</td>
                </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="foot">
          <div class="btn" data-act="title">${t('mainMenu')}</div>
          <div class="spacer"></div>
          ${fl ? `<div class="lab" style="margin-right:16px">${t('fastestLap')} <span class="num purple" style="font-size:15px">${formatLapTime(fl.time)}</span> ${fl.code}</div>` : ''}
          ${
            nextType
              ? `<div class="btn go" data-act="next">${t('continueTo')} ${SESSION_DEFS[nextType].short}</div>`
              : `<div class="btn go" data-act="setup">${t('newSession')}</div>`
          }
        </div>
      </div>`,
      actions,
    )
  }
}
