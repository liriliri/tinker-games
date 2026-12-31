import * as THREE from 'three'

export function createSeaMaps(ready: Promise<THREE.Texture>) {
  // A single row covers the entire rotationally symmetric sky dome.
  const horizon = new THREE.Color(0xc8d6e6)
  const zenith = new THREE.Color(0x4e74a8)
  const pixels = new Uint8Array(128 * 4)
  for (let i = 0; i < 128; i++) {
    const color = horizon.clone().lerp(zenith, (i / 127) ** 0.65)
    pixels.set([color.r * 255, color.g * 255, color.b * 255, 255], i * 4)
  }
  const sky = new THREE.DataTexture(pixels, 128, 1)
  sky.minFilter = sky.magFilter = THREE.LinearFilter
  sky.needsUpdate = true
  // Neutral slopes until the worker finishes, even on an immediate start.
  const neutral = new THREE.DataTexture(
    new Uint8Array([128, 128, 64, 128]),
    1,
    1,
  )
  neutral.minFilter = THREE.LinearMipmapLinearFilter
  neutral.magFilter = THREE.LinearFilter
  neutral.wrapS = neutral.wrapT = THREE.RepeatWrapping
  neutral.generateMipmaps = true
  neutral.needsUpdate = true
  const detail = { value: neutral as THREE.Texture }
  let disposed = false
  ready.then((texture) => {
    if (disposed) texture.dispose()
    else {
      neutral.dispose()
      detail.value = texture
    }
  })
  return {
    uniforms: { uSky: { value: sky }, uDetail: detail },
    dispose() {
      disposed = true
      sky.dispose()
      detail.value.dispose()
    },
  }
}
