import Phaser from 'phaser'
import { initAudio } from '../lib/audio'
import { initStorage } from '../lib/storage'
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
    this.scene.start(SCENE_MENU)
  }
}
