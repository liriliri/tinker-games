import Phaser from 'phaser'

export function tweenScale(
  scene: Phaser.Scene,
  container: Phaser.GameObjects.Container,
  scale: number,
  duration = 100,
) {
  scene.tweens.killTweensOf(container)
  scene.tweens.add({
    targets: container,
    scaleX: scale,
    scaleY: scale,
    duration,
    ease: 'Cubic.easeOut',
  })
}

export function fillSmoothRoundedRect(
  gfx: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: number,
  alpha = 1,
) {
  const safeRadius = Math.max(0, Math.min(radius, width / 2, height / 2))
  gfx.fillStyle(color, alpha)
  gfx.fillRoundedRect(x + 0.5, y + 0.5, width - 1, height - 1, safeRadius)
}

export function setCenterHitArea(
  container: Phaser.GameObjects.Container,
  width: number,
  height: number,
) {
  container.setInteractive({
    hitArea: new Phaser.Geom.Rectangle(-width / 2, -height / 2, width, height),
    hitAreaCallback: Phaser.Geom.Rectangle.Contains,
    useHandCursor: true,
  })
}

/** Mixes a colour towards white (amount > 0) or black (amount < 0). */
export function shade(color: number, amount: number): number {
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  const mix = (value: number) =>
    Math.max(
      0,
      Math.min(
        255,
        Math.round(
          amount >= 0 ? value + (255 - value) * amount : value * (1 + amount),
        ),
      ),
    )
  return (mix(r) << 16) | (mix(g) << 8) | mix(b)
}

/** Blends two 0xRRGGBB colours; ratio 0 keeps `a`, 1 gives `b`. */
export function mixColor(a: number, b: number, ratio: number): number {
  const channel = (shift: number) => {
    const from = (a >> shift) & 0xff
    const to = (b >> shift) & 0xff
    return Math.round(from + (to - from) * ratio)
  }
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

export function toCss(color: number): string {
  return '#' + color.toString(16).padStart(6, '0')
}
