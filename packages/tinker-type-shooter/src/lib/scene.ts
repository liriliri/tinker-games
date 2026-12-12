import Phaser from 'phaser'

/**
 * Wires a scene to the window and to the scale manager. Both listeners are
 * removed on shutdown so a restarted scene does not handle the same key twice.
 *
 * The key listener is native on purpose: Phaser re-dispatches every key event
 * still queued for the current frame, so a burst of letters typed within one
 * frame would be handled several times each.
 */
export function bindSceneEvents(
  scene: Phaser.Scene,
  onKeyDown: (event: KeyboardEvent) => void,
  onResize: () => void,
): void {
  window.addEventListener('keydown', onKeyDown)
  scene.scale.on('resize', onResize, scene)
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    window.removeEventListener('keydown', onKeyDown)
    scene.scale.off('resize', onResize, scene)
  })
}
