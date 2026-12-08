import Phaser from 'phaser'
import { getAudio, initAudio } from '../lib/audio'
import { initStorage, getStorage } from '../lib/storage'
import { SCENE_MENU } from './MenuScene'

export const SCENE_BOOT = 'Boot'

export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENE_BOOT)
  }

  create() {
    initStorage(this.game)
    const audio = initAudio()
    audio.init()
    audio.setEnabled(getStorage(this).getSoundEnabled())
    this.scene.start(SCENE_MENU)
  }
}
