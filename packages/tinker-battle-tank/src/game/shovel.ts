import some from 'licia/some'
import {
  SHOVEL_DURATION,
  SHOVEL_FLASH_COUNT,
  SHOVEL_FLASH_INTERVAL,
} from './constants'
import { testCollide, type Rect } from '../lib/util'
import { tankRect } from './levels/battlefield'
import type { ShovelState } from './types'
import type { Battle } from './game'

/** The shovel power-up: temporary steel walls around the eagle base. */
export class Shovel {
  private readonly battle: Battle
  private state: ShovelState | null = null

  constructor(battle: Battle) {
    this.battle = battle
  }

  reset() {
    this.state = null
  }

  activateShovel() {
    if (!this.battle.field.eagle) return

    this.applyShovelSteels()
    this.state = {
      timer: SHOVEL_DURATION,
      flashing: false,
      flashTimer: 0,
      flashCount: 0,
      asSteel: true,
    }
  }

  updateShovel(dt: number) {
    const shovel = this.state
    if (!shovel) return

    shovel.timer -= dt

    const flashWindow = SHOVEL_FLASH_COUNT * 2 * SHOVEL_FLASH_INTERVAL
    if (!shovel.flashing && shovel.timer <= flashWindow) {
      shovel.flashing = true
      shovel.flashTimer = 0
    }

    if (shovel.flashing) {
      shovel.flashTimer -= dt
      if (shovel.flashTimer <= 0) {
        shovel.flashTimer = SHOVEL_FLASH_INTERVAL
        shovel.flashCount += 1
        if (shovel.asSteel) {
          this.applyShovelBricks()
          shovel.asSteel = false
        } else {
          this.applyShovelSteels()
          shovel.asSteel = true
        }
      }
    }

    if (shovel.timer > 0) return

    // Reference always ends as brick walls, not the pre-shovel layout.
    this.applyShovelBricks()
    this.state = null
  }

  /** Fortify the eagle surround with steel (reference `convertToSteels`). */
  private applyShovelSteels() {
    this.convertEagleSurround({
      clear: 'brick',
      place: 'steel',
    })
  }

  /** Restore brick walls around the eagle (reference `convertToBricks`). */
  private applyShovelBricks() {
    this.convertEagleSurround({
      clear: 'steel',
      place: 'brick',
    })
  }

  private convertEagleSurround(opts: {
    clear: 'brick' | 'steel'
    place: 'brick' | 'steel'
  }) {
    const box = this.battle.field.eagleSurroundingBox()
    const eagle = this.battle.field.eagleRect()
    if (!box || !eagle) return

    if (opts.clear === 'brick') {
      this.battle.field.forEachBrick(box, (index) => {
        if (!this.battle.field.bricks[index]) return
        this.battle.field.bricks[index] = 0
        this.battle.scene.hideBrick(index)
      })
    } else {
      this.battle.field.forEachSteel(box, (index) => {
        if (!this.battle.field.steels[index]) return
        this.battle.field.steels[index] = 0
        this.battle.scene.hideSteel(index)
      })
    }

    if (opts.place === 'steel') {
      this.battle.field.forEachSteel(box, (index) => {
        const rect = this.battle.field.steelRect(index)
        if (testCollide(eagle, rect, -0.1)) return
        if (this.anyTankBlocksRect(rect)) return
        this.battle.field.steels[index] = 1
        this.battle.scene.showSteel(index, this.battle.field)
      })
    } else {
      this.battle.field.forEachBrick(box, (index) => {
        const rect = this.battle.field.brickRect(index)
        if (testCollide(eagle, rect, -0.1)) return
        if (this.anyTankBlocksRect(rect)) return
        this.battle.field.bricks[index] = 1
        this.battle.scene.showBrick(index)
      })
    }
  }

  private anyTankBlocksRect(rect: Rect) {
    return some(
      this.battle.tanks,
      (tank) => tank.alive && testCollide(tankRect(tank.x, tank.y), rect, -0.1),
    )
  }
}
