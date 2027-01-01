import { t } from 'tinker-share/lib/i18n'
import { AA_MODES, QUALITY } from '../game/rendering/quality'
import type { FrontEndConfig } from '../game/types'
import { MenuPanel, renderOption, type MenuActions } from './menuPanel'

export class SettingsMenu extends MenuPanel {
  constructor(
    container: HTMLElement,
    config: FrontEndConfig,
    actions: MenuActions,
  ) {
    const c = config
    super(
      container,
      `
      <div class="panel sheet" style="width:min(760px,90vw)">
        <div class="rule"></div>
        <div class="head"><h2>${t('settings')}</h2><div class="sub">FORMULA GP</div></div>
        <div class="body">
          <div class="row"><div class="lab">${t('quality')}</div><div class="opts" data-group="quality">
            ${renderOption('auto', t('qualityAuto'), c.quality === 'auto')}
            ${Object.entries(QUALITY)
              .map(([q, tier]) =>
                renderOption(q, t(tier.labelKey), c.quality === q),
              )
              .join('')}
          </div></div>
          <div class="row"><div class="lab">${t('antiAliasing')}</div><div class="opts" data-group="antiAliasing">
            ${AA_MODES.map((mode) => renderOption(mode, mode === 'auto' ? t('aaAuto') : mode === 'off' ? t('off') : mode.toUpperCase(), c.antiAliasing === mode)).join('')}
          </div></div>
          <div class="row"><div class="lab">${t('hud')}</div><div class="opts" data-group="hud">
            ${renderOption('1', t('hudBroadcast'), c.hud)}${renderOption('0', t('off'), !c.hud)}
          </div></div>
          <div class="row"><div class="lab">${t('volume')}</div>
            <div class="slider"><input type="range" min="0" max="100" value="${Math.round(c.volume * 100)}" data-slider="volume">
              <div class="val num">${Math.round(c.volume * 100)}</div></div></div>
        </div>
        <div class="foot"><div class="btn" data-act="back">${t('back')}</div></div>
      </div>`,
      actions,
    )
  }
}
