import * as THREE from 'three'
import { Kit } from '../../../../lib/models/kit'
import { assets } from '../../../../lib/models/assets'
import { drawCanvasTexture } from '../../../../lib/textures/canvas'

export const columns = 5
const pitch = 1.8
const columnX = (i: number) => (i - (columns - 1) / 2) * pitch
const lampY = [0.44, -0.44]

function housingGeometry() {
  const dark = 0x12161c,
    frame = 0x39424b,
    edge = 0x59616a,
    bolt = 0xabb3ba
  const k = new Kit()
  // Backplane, weather seals and mounting channels.
  k.box(9.52, 1.87, 0.24, { colour: dark })
  for (const side of [-1, 1]) {
    k.box(9.86, 0.14, 0.56, { y: side * 0.97, colour: frame })
    k.box(9.92, 0.045, 0.61, { y: side * 1.035, colour: edge })
    k.box(0.16, 1.8, 0.48, { x: side * 4.76, colour: frame })
    k.box(9.5, 0.12, 0.14, { y: side * 0.57, z: -0.18, colour: frame })
  }
  // Extrude the curved lip once and bake all ten shades into the housing.
  const arc = new THREE.Shape()
  arc.absarc(0, 0, 0.397, 0, Math.PI, false)
  arc.absarc(0, 0, 0.37, Math.PI, 0, true)
  arc.closePath()
  const visor = new THREE.ExtrudeGeometry(arc, {
    depth: 0.32,
    bevelEnabled: false,
    curveSegments: 9,
  })
  // Cut back the sides so drivers offset from the centre still see a full disc.
  const lip = visor.attributes.position
  for (let i = 0; i < lip.count; i++) {
    if (lip.getZ(i) > 0) lip.setZ(i, 0.08 + lip.getY(i) * 0.53)
  }
  visor.computeVertexNormals()
  for (let i = 0; i < columns; i++) {
    const x = columnX(i)
    k.box(0.32, 0.25, 0.44, { x, y: 1.17, colour: frame })
    k.box(0.48, 0.11, 1.18, { x, y: 1.32, colour: edge })
    k.cyl(0.055, 0.04, 6, {
      x,
      y: 1.16,
      z: 0.226,
      rx: Math.PI / 2,
      colour: bolt,
    })
    k.box(1.66, 1.77, 0.09, { x, z: 0.16, colour: 0x20262d })
    k.box(1.57, 1.69, 0.04, { x, z: 0.22, colour: dark })
    k.box(1.18, 1.48, 0.3, { x, z: -0.31, colour: frame })
    for (const side of [-1, 1]) {
      const sx = x + side * 0.69
      k.box(0.105, 1.84, 0.16, { x: sx, z: -0.35, colour: edge })
      for (const y of [-0.73, 0.73]) {
        k.cyl(0.039, 0.03, 6, {
          x: sx,
          y,
          z: 0.251,
          rx: Math.PI / 2,
          colour: bolt,
        })
      }
      for (let j = 0; j < 5; j++) {
        k.box(0.16, 0.034, 0.032, {
          x: x + side * 0.584,
          y: (j - 2) * 0.092,
          z: 0.25,
          colour: frame,
        })
      }
    }
    for (const y of lampY) {
      k.cyl(0.406, 0.11, 32, { x, y, z: 0.288, rx: Math.PI / 2, colour: frame })
      k.cyl(0.372, 0.08, 32, {
        x,
        y,
        z: 0.365,
        rx: Math.PI / 2,
        colour: 0x07090b,
      })
      k.add(visor, { x, y, z: 0.337, colour: 0x191e24 })
    }
  }
  visor.dispose()
  return k.build()
}

function lensMaterial() {
  // Mipmaps blend the individual diodes into a solid signal down the grid.
  const map = drawCanvasTexture('gantry-led', 256, 256, (ctx) => {
    const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
    glow.addColorStop(0, '#a48e90')
    glow.addColorStop(0.88, '#716264')
    glow.addColorStop(1, '#382930')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 256, 256)
    for (let row = -10; row <= 10; row++) {
      for (let col = -10; col <= 10; col++) {
        const x = col * 13 + (row % 2) * 6.5,
          y = row * 11.26
        if (x * x + y * y > 116 * 116) continue
        ctx.beginPath()
        ctx.arc(128 + x, 128 + y, 4.8, 0, Math.PI * 2)
        ctx.fillStyle = '#fffafa'
        ctx.fill()
      }
    }
  })
  return new THREE.MeshBasicMaterial({ map, toneMapped: false })
}

export function addStartLights(
  group: THREE.Group,
  span: number,
  legH: number,
  lit: number,
) {
  const bar = new THREE.Mesh(
    assets.geometry('env/lightbar', housingGeometry),
    assets.material(
      'env/lightbarMat',
      () =>
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.48,
          metalness: 0.28,
        }),
    ),
  )
  bar.name = 'StartLightBar'
  const scale = THREE.MathUtils.clamp((span - 4) / 10, 0.1, 1)
  bar.scale.setScalar(scale)
  bar.position.y = legH - 1.35 * scale
  bar.castShadow = bar.receiveShadow = true
  const lights = new THREE.InstancedMesh(
    assets.geometry(
      'env/startlight',
      () => new THREE.CircleGeometry(0.337, 32),
    ),
    assets.material('env/startlight', lensMaterial),
    columns * lampY.length,
  )
  lights.name = 'StartLights'
  const transform = new THREE.Matrix4()
  for (let i = 0; i < lights.count; i++) {
    lights.setMatrixAt(
      i,
      transform.makeTranslation(
        columnX(i % columns),
        lampY[Math.floor(i / columns)],
        0.425,
      ),
    )
  }
  bar.add(lights)
  group.add(bar)
  const on = new THREE.Color(2.75, 0.048, 0.018)
  const off = new THREE.Color(0.066, 0.009, 0.012)
  function setLights(count: number) {
    for (let i = 0; i < lights.count; i++)
      lights.setColorAt(i, i % columns < count ? on : off)
    lights.instanceColor!.needsUpdate = true
  }
  setLights(lit)
  return setLights
}
