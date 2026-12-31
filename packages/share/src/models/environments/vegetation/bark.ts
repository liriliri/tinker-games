import * as THREE from 'three'

const profiles = {
  oak: { shadow: 0x30251f, plate: 0x645340, relief: 0.005 },
  pine: { shadow: 0x342922, plate: 0x765a43, relief: 0.006 },
  aspen: { shadow: 0x473d32, plate: 0xa49a80, relief: 0.0018 },
}

export type BarkKind = keyof typeof profiles

export function createBarkMaterial(kind: BarkKind) {
  const { shadow, plate } = profiles[kind]
  const color = new THREE.Color(shadow)
    .lerp(new THREE.Color(plate), 0.52)
    .getHex()
  return new THREE.MeshLambertMaterial({ color })
}
