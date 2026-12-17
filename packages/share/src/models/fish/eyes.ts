import * as T from 'three'
import type { Species } from './profiles'

const LASH = new T.MeshStandardMaterial({ color: 0x301520, roughness: 0.6 })
const BROW = new T.MeshStandardMaterial({ color: 0x692721, roughness: 0.65 })

function stroke(
  parent: T.Group,
  points: T.Vector3[],
  radius: number,
  material: T.Material,
) {
  const curve = new T.CatmullRomCurve3(points)
  const geo = new T.TubeGeometry(curve, 24, radius, 8)
  const p = geo.attributes.position
  const v = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 9) / 24
    const center = curve.getPointAt(t)
    const width = 0.05 + 0.95 * Math.sin(Math.PI * t) ** 0.54
    v.fromBufferAttribute(p, i).sub(center).multiplyScalar(width).add(center)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  parent.add(new T.Mesh(geo, material))
}

export function cornea(kind: Species) {
  const material = new T.MeshStandardMaterial({
    roughness: 0.28,
    side: T.DoubleSide,
  })
  const warm = kind === 'shark' || kind === 'sword' || kind === 'lion'
  const gaze = new T.Vector2(0.19, 0)
  material.userData.gaze = gaze
  material.onBeforeCompile = (shader) => {
    shader.uniforms.gaze = { value: gaze }
    shader.uniforms.iris = { value: new T.Color(warm ? 0xd87916 : 0x00bdbc) }
    shader.vertexShader =
      'varying vec2 eyePos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n eyePos=position.xy;',
      )
    shader.fragmentShader =
      'varying vec2 eyePos; uniform vec2 gaze; uniform vec3 iris;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
 #include <color_fragment>
 vec2 q=(eyePos-gaze)*vec2(1.62,1.35);
 float r=length(q);
 float edge=max(.012,fwidth(r));
 vec3 white=mix(vec3(1.,.98,.92),vec3(.58,.35,.24),smoothstep(.52,1.15,length(eyePos))*.65);
 float strands=sin(atan(q.y,q.x)*47.+r*12.);
 vec3 jewel=iris*(.69-.52*q.y+.085*strands);
 jewel=mix(jewel,vec3(.008,.026,.042),smoothstep(.76,1.,r));
 jewel=mix(vec3(.002,.006,.014),jewel,smoothstep(.57-edge,.57+edge,r));
 vec3 pigment=mix(jewel,white,smoothstep(1.-edge,1.+edge,r));
 pigment*=1.-.43*smoothstep(.29,.79,eyePos.y);
 float glint=1.-smoothstep(.094,.142,length(eyePos-gaze-vec2(-.19,.28)));
 glint+=1.-smoothstep(.028,.069,length(eyePos-gaze-vec2(.23,-.25)));
 diffuseColor.rgb=mix(pigment,vec3(1.4),glint);
 `,
      )
  }
  return material
}

export function addEye(
  model: T.Group,
  kind: Species,
  side: number,
  head: T.Vector3,
  r: number,
) {
  const eye = new T.Group()
  const lids = new T.Group()
  lids.name = side === 1 ? 'leftEye' : 'rightEye'
  eye.add(lids)
  eye.position.set(head.x, head.y * 0.245, side * head.z * 0.89)
  eye.rotation.y = side * 0.57
  eye.scale.setScalar(r)
  model.add(eye)
  const fierce = kind === 'shark' || kind === 'sword' || kind === 'lion'
  function rim(t: number) {
    const x = Math.cos(t),
      y = Math.sin(t)
    return new T.Vector3(
      x * 1.04,
      y * (y > 0 ? 0.88 : 0.7) - x * (fierce ? 0.31 : 0.105),
      side * (0.19 - 0.115 * x * x),
    )
  }
  const p = [],
    indices = []
  for (let i = 0; i <= 16; i++) {
    const u = i / 16
    for (let j = 0; j < 64; j++) {
      const v = rim((j * Math.PI) / 32)
      p.push(v.x * u, v.y * u, side * 0.465 * (1 - u * u) + v.z * u * u)
      if (i) {
        const a = (i - 1) * 64 + j,
          b = (i - 1) * 64 + ((j + 1) % 64)
        indices.push(a, a + 64, b, b, a + 64, b + 64)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const lens = new T.Mesh(geo, LASH)
  lens.name = 'cornea'
  lids.add(lens)
  const upper = [],
    lower = [],
    arch = []
  for (let i = 0; i <= 24; i++) {
    const t = i / 24
    const v = rim(t * Math.PI)
    v.z += side * 0.035
    upper.push(v)
    lower.push(rim(-t * Math.PI))
    const x = 1 - 2 * t
    arch.push(
      new T.Vector3(
        x * 0.89,
        1.05 + 0.265 * Math.sin(t * Math.PI) - x * (fierce ? 0.31 : 0.025),
        side * (-0.235 - 0.19 * x * x - 0.13 * x),
      ),
    )
  }
  stroke(lids, upper, 0.085, LASH)
  stroke(lids, lower, 0.025, BROW)
  stroke(eye, arch, 0.115, BROW)
  if (kind === 'tetra' || kind === 'butterfly') {
    for (let i = 0; i < 3; i++) {
      const v = rim(2.46 + i * 0.19)
      stroke(
        lids,
        [
          v,
          v.clone().add(new T.Vector3(-0.17, 0.06, side * 0.035)),
          v.clone().add(new T.Vector3(-0.31, 0.24, side * 0.08)),
        ],
        0.045,
        LASH,
      )
    }
  }
}
