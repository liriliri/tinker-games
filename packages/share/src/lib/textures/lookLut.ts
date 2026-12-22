import * as THREE from 'three'
export interface LookLutOptions {
  contrast: number
  pivot: number
  shadowTint: number[]
  highlightTint: number[]
  saturation: number
  lift: number
  toe: number
  shoulder: number
  highlightDesat: number
  highlightDesatPower: number
}

export function makeLookLUT(
  size: number,
  o: LookLutOptions,
): THREE.Data3DTexture {
  const {
    contrast,
    pivot,
    shadowTint,
    highlightTint,
    saturation,
    lift,
    toe,
    shoulder,
    highlightDesat,
    highlightDesatPower,
  } = o
  const data = new Uint8Array(size * size * size * 4)
  let i = 0
  // Filmic S: a soft toe and shoulder on top of the linear contrast stretch.
  const curve = (v: number): number => {
    let x = THREE.MathUtils.clamp(pivot + (v - pivot) * contrast, 0, 1)
    x = x - toe * x * (1 - x) * (1 - x) * 3.0 + shoulder * x * x * (1 - x) * 3.0
    return THREE.MathUtils.clamp(x, 0, 1)
  }
  for (let bz = 0; bz < size; bz++) {
    for (let gy = 0; gy < size; gy++) {
      for (let rx = 0; rx < size; rx++) {
        let r = curve(rx / (size - 1))
        let g = curve(gy / (size - 1))
        let bl = curve(bz / (size - 1))
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl
        const sw = Math.pow(1 - lum, 2.2)
        const hw = Math.pow(lum, 2.0)
        r += shadowTint[0] * sw + highlightTint[0] * hw + lift * sw
        g += shadowTint[1] * sw + highlightTint[1] * hw + lift * sw
        bl += shadowTint[2] * sw + highlightTint[2] * hw + lift * sw
        const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * bl
        // Saturation rolls off in the far highlights so the sun stays white.
        const sat =
          saturation *
          (1 -
            highlightDesat *
              Math.pow(THREE.MathUtils.clamp(l2, 0, 1), highlightDesatPower))
        r = l2 + (r - l2) * sat
        g = l2 + (g - l2) * sat
        bl = l2 + (bl - l2) * sat
        data[i++] = THREE.MathUtils.clamp(r, 0, 1) * 255
        data[i++] = THREE.MathUtils.clamp(g, 0, 1) * 255
        data[i++] = THREE.MathUtils.clamp(bl, 0, 1) * 255
        data[i++] = 255
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size)
  tex.format = THREE.RGBAFormat
  tex.type = THREE.UnsignedByteType
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}
