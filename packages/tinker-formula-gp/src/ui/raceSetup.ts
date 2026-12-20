import { t } from 'tinker-share/lib/i18n'
import { fullGrid } from '../game/car/teams'
import { WEATHER_STATES } from '../game/rendering/environment/weather'
import { DIFFICULTIES, WEEKEND_FORMATS } from '../game/rules'
import type { RaceSession } from '../game/session'
import type { FrontEndConfig, WeatherSwatchInput } from '../game/types'
import { MenuPanel, renderOption, type MenuActions } from './menuPanel'

/** Colour a weather swatch from what the state actually does, not its name, so a new entry in `WEATHER_STATES` gets a sensible chip for free. */
function weatherSwatch(w: WeatherSwatchInput): string {
  if ((w.rain ?? 0) > 0.5) return '#2f6fc8'
  if ((w.rain ?? 0) > 0.04) return '#3399ff'
  if ((w.wetness ?? 0) > 0.08) return '#22e07c'
  if ((w.cloudCoverage ?? 0) > 0.5) return '#9fb6cf'
  return '#ffd21e'
}

export class RaceSetup extends MenuPanel {
  constructor(
    container: HTMLElement,
    session: RaceSession,
    config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const c = config
    const grid = fullGrid()
    super(
      container,
      `
      <div class="panel sheet">
        <div class="rule"></div>
        <div class="head"><h2>${t('raceSetup')}</h2>
          <div class="sub">${t(WEEKEND_FORMATS[c.format]?.labelKey ?? 'quickRace')}</div></div>
        <div class="body">
          <div class="row top"><div class="lab">${t('driverAndCar')}</div>
            <div class="cars" data-group="driver">
              ${grid
                .map(
                  (g) => `
                <div class="card${g.index === c.driver ? ' on' : ''}" style="--c:${g.team.primary}" data-set="${g.index}">
                  <div class="nm">${g.driver.code}</div>
                  <div class="tm">${g.team.short} · ${g.team.name.toUpperCase()}</div>
                  <div class="no num">${g.driver.number}</div>
                </div>`,
                )
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${t('livery')}</div>
            <div class="opts" data-group="livery">
              ${['liveryWorks', 'liveryHeritage', 'liverySpecial'].map((l, i) => renderOption(i, t(l), i === c.livery)).join('')}
            </div></div>

          <div class="row"><div class="lab">${t('circuit')}</div>
            <div class="opts">
              <div class="opt on" style="cursor:default">${t('circuitName')}</div>
              <div class="opt" style="opacity:.35;cursor:default">${(session.circuit.length / 1000).toFixed(3)} KM · ${session.circuit.corners?.length ?? 16} ${t('corners')} · ${session.circuit.drsZones.length} DRS</div>
            </div></div>

          <div class="row"><div class="lab">${t('weather')}</div>
            <div class="opts" data-group="weather">
              ${Object.entries(WEATHER_STATES)
                .map(([k, w]) =>
                  renderOption(
                    k,
                    `<span class="sw" style="color:${weatherSwatch(w)};background:currentColor"></span>${t(w.labelKey)}`,
                    k === c.weather,
                  ),
                )
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${t('difficulty')}</div>
            <div class="opts" data-group="difficulty">
              ${Object.entries(DIFFICULTIES)
                .map(([k, d]) =>
                  renderOption(k, t(d.labelKey), k === c.difficulty),
                )
                .join('')}
            </div></div>

          <div class="row"><div class="lab">${t('raceDistance')}</div>
            <div class="opts" data-group="laps">
              ${[5, 10, 15, 24, 36, 50].map((n) => renderOption(n, `${n} ${t('laps')}`, n === c.laps)).join('')}
            </div></div>

          <div class="row"><div class="lab">${t('startingGrid')}</div>
            <div class="opts" data-group="gridSlot">
              ${(
                [
                  [0, 'asQualified'],
                  [1, 'pole'],
                  [5, 'gridP5'],
                  [10, 'gridP10'],
                  [16, 'gridP16'],
                  [20, 'gridLast'],
                ] as Array<[number, string]>
              )
                .map(([v, l]) => renderOption(v, t(l), v === c.gridSlot))
                .join('')}
            </div></div>
        </div>
        <div class="foot">
          <div class="btn" data-act="title">${t('back')}</div>
          <div class="spacer"></div>
          <div class="lab start-hint">${t('enterToStart')}</div>
          <div class="btn go" data-act="start">${t('enterSession')}</div>
        </div>
      </div>`,
      actions,
    )
  }
}
