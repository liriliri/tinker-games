import Phaser from 'phaser'
import each from 'licia/each'
import { SPRITE_IMAGES } from '../game/sprites'
import { createTextures } from '../game/textures'
import { SCENE_TITLE } from './TitleScene'

export const SCENE_BOOT = 'Boot'

export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENE_BOOT)
  }

  preload(): void {
    each(SPRITE_IMAGES, (file, key) => {
      this.load.image(key, `images/${file}`)
    })
  }

  create(): void {
    createTextures(this)
    this.scene.start(SCENE_TITLE)
  }
}
