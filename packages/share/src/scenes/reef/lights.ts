import * as T from 'three'

export function reefLights(scene: T.Object3D) {
  scene.add(new T.HemisphereLight(0xfffaff, 0xb1d8ff, 1.94))
  const key = new T.DirectionalLight(0xfff0d9, 2.15)
  key.position.set(-3, 7, 5)
  const rim = new T.DirectionalLight(0x93fcff, 4)
  rim.position.set(2, 4, -5)
  scene.add(key, rim)
  return { key, rim }
}
