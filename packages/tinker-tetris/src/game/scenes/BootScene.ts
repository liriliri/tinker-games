import Phaser from 'phaser'
import { initAudio } from '../../lib/audio'
import { initStorage } from '../../lib/storage'
import { TITLE_FILE, TITLE_TEXTURE } from '../../ui/title'
import { SCENE_MENU } from './MenuScene'

export const SCENE_BOOT = 'Boot'

export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENE_BOOT)
  }

  preload() {
    this.load.image(TITLE_TEXTURE, `images/${TITLE_FILE}`)
  }

  create() {
    initStorage(this.game)
    initAudio()
    this.scene.start(SCENE_MENU)
  }
}
