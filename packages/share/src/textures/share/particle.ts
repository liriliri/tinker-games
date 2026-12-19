import * as THREE from 'three'
export function dataTexture(
  px: Uint8Array,
  w: number,
  h: number,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.DataTexture {
  const t = new THREE.DataTexture(
    px,
    w,
    h,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  t.colorSpace = colorSpace
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export const toByte = (v: number): number =>
  Math.max(0, Math.min(255, Math.round(v * 255)))
