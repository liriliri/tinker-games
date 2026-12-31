import Component from 'licia/Component'

export function pressed(button: HTMLButtonElement, value: boolean) {
  button.setAttribute('aria-pressed', String(value))
}

export class PreviewUI extends Component {
  /** Holds the canvas of whichever renderer is drawing. */
  readonly views: HTMLElement
  readonly library: HTMLElement
  readonly inspector: HTMLElement
  readonly parameterHost: HTMLElement
  readonly sceneStatus: HTMLOutputElement
  readonly modelStats: HTMLOutputElement
  private readonly narrow = matchMedia('(max-width:720px)')

  constructor(container: HTMLElement, clean: boolean) {
    super(container)
    container.classList.toggle('clean', clean)
    this.setHtml(`
    <nav aria-label="Asset library"></nav>
    <main>
      <div id="views"></div>
      <output id="scene-status" role="status" hidden></output>
      <output id="model-stats" aria-label="Model geometry" hidden></output>
      <div id="model-parameters" role="region" aria-label="Model parameters" hidden></div>
      <div role="toolbar" aria-label="Viewer controls">
        <button id="library" title="Asset library">
          <svg viewBox="0 0 24 24"><path d="M3 4h18v16H3zM9 4v16" /></svg>
        </button>
        <button id="person" title="First person (click view to lock mouse)">
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="4" r="1.5" />
            <path d="M4 8l8 1 8-1M12 9v5l-4 7M12 14l4 7" /></svg
          ><svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="3" />
            <circle cx="6" cy="5" r="2" />
          </svg>
        </button>
        <button id="inspect" title="Display modes" aria-pressed="false">
          <svg viewBox="0 0 24 24">
            <path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
          </svg>
        </button>
        <button
          id="original"
          title="Show original colors"
          aria-pressed="false"
          hidden
        >
          <svg viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 3v18M12 3a9 9 0 0 1 0 18Z" fill="currentColor" />
          </svg>
        </button>
        <button id="rotate" title="Auto rotate">
          <svg viewBox="0 0 24 24">
            <path
              d="M3 11a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 13a9 9 0 0 1-15 5l-3-3m0 6v-6h6"
            />
          </svg>
        </button>
        <button id="play" title="Pause animation" aria-pressed="true">
          <svg viewBox="0 0 24 24"><path d="M6 4h3v16H6zM15 4h3v16h-3z" /></svg
          ><svg viewBox="0 0 24 24"><path d="M6 3l14 9-14 9z" /></svg>
        </button>
        <button id="reset" title="Reset camera">
          <svg viewBox="0 0 24 24"><path d="M3 4v6h6M3 10a9 9 0 1 1 1 7" /></svg>
        </button>
        <button id="fullscreen" title="Fullscreen">
          <svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" /></svg>
        </button>
      </div>
    </main>
    <aside hidden></aside>
    `)
    this.views = this.find('#views').get(0) as HTMLElement
    this.library = this.find('nav').get(0) as HTMLElement
    this.inspector = this.find('aside').get(0) as HTMLElement
    this.parameterHost = this.find('#model-parameters').get(0) as HTMLElement
    this.sceneStatus = this.find('#scene-status').get(0) as HTMLOutputElement
    this.modelStats = this.find('#model-stats').get(0) as HTMLOutputElement
    this.listen('click', '#library', () => {
      this.closeInspector()
      this.library.hidden = !this.library.hidden
      if (!this.library.hidden)
        this.library
          .querySelector('[aria-current="true"]')
          ?.scrollIntoView({ block: 'nearest' })
    })
    this.listen('click', '#inspect', () => {
      this.hideLibraryOnNarrowScreen()
      this.inspector.hidden = !this.inspector.hidden
      pressed(this.button('inspect'), !this.inspector.hidden)
    })
    this.listen('click', '#views', () => {
      this.hideLibraryOnNarrowScreen()
      if (this.narrow.matches) this.closeInspector()
    })
    this.narrow.addEventListener('change', this.layout)
    this.layout()
  }

  button(id: string) {
    return this.find('#' + id).get(0) as HTMLButtonElement
  }

  hideLibraryOnNarrowScreen() {
    if (this.narrow.matches) this.library.hidden = true
  }

  destroy() {
    this.narrow.removeEventListener('change', this.layout)
    super.destroy()
  }

  private closeInspector() {
    this.inspector.hidden = true
    pressed(this.button('inspect'), false)
  }

  private layout = () => {
    this.library.hidden = this.narrow.matches
    if (this.narrow.matches) this.closeInspector()
  }
}
