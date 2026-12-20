import Component from "licia/Component";

export type MobileControlsActions = {
  onMove: (rowDelta: number, columnDelta: number) => void;
  onPlace: () => void;
};

/** The event licia's delegated handlers receive. */
type UiEvent = {
  /** The element that matched the delegated selector. */
  curTarget: HTMLElement;
  /** The original DOM event. */
  origEvent: Event;
};

/** The on-screen pad for touch devices. */
export class MobileControls extends Component {
  constructor(container: HTMLElement, actions: MobileControlsActions) {
    super(container);
    this.setHtml(`
      <button data-direction="up" type="button">↑</button>
      <button data-direction="left" type="button">←</button>
      <button data-action="place" type="button">●</button>
      <button data-direction="right" type="button">→</button>
      <button data-direction="down" type="button">↓</button>
    `);
    this.setup({
      events: {
        "click [data-direction]": (event: UiEvent) => {
          const direction = event.curTarget.dataset.direction;
          if (direction === "up") actions.onMove(-1, 0);
          if (direction === "down") actions.onMove(1, 0);
          if (direction === "left") actions.onMove(0, -1);
          if (direction === "right") actions.onMove(0, 1);
        },
        "click [data-action='place']": actions.onPlace,
      },
    });
  }
}
