import * as T from 'three'
import { profiles, type Species } from './profiles'

const lens = new T.SphereGeometry(1, 40, 24)
const materials = new Map<Species, T.MeshStandardMaterial>()

function cornea(kind: Species) {
  const cached = materials.get(kind)
  if (cached) return cached
  const material = new T.MeshStandardMaterial({
    color: profiles[kind].eye.iris,
    roughness: 0.23,
  })
  material.customProgramCacheKey = () =>
    profiles[kind].eye.sclera
      ? 'sclera-eye'
      : profiles[kind].eye.glint
        ? 'lion-eye'
        : 'fish-eye'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 eyePos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n eyePos=position.xy;',
      )
    shader.fragmentShader =
      'varying vec2 eyePos;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      float r=length(eyePos);${profiles[kind].eye.sclera ? 'r*=1.46;' : ''}
      float edge=max(.015,fwidth(r));
      float fibers=sin(atan(eyePos.y,eyePos.x+.00001)*53.+r*9.);
      vec3 iris=diffuseColor.rgb*(.84-.27*eyePos.y+.13*fibers);
      float ring=smoothstep(.62-edge,.62+edge,r)*(1.-smoothstep(.84,.98,r));
      diffuseColor.rgb=mix(vec3(.003,.005,.007),iris,ring);${
        profiles[kind].eye.sclera
          ? `
      float sclera=smoothstep(1.-edge,1.+edge,r)*(1.-smoothstep(1.32,1.44,r));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.91,.87),sclera);
      `
          : ''
      }
      ${
        profiles[kind].eye.glint
          ? `
      float glint=1.-smoothstep(.045,.096,length(eyePos-vec2(.21,.32)));
      diffuseColor.rgb+=vec3(.8)*glint;
      `
          : ''
      }
      `,
      )
  }
  materials.set(kind, material)
  return material
}

export function addEye(
  model: T.Group,
  kind: Species,
  side: number,
  head: T.Vector3,
  offsetY = 0,
) {
  const config = profiles[kind].eye
  const eye = new T.Group()
  eye.name = side === 1 ? 'leftEye' : 'rightEye'
  eye.position.set(
    head.x,
    offsetY + (config.offsetY ?? 0) + head.y * 0.245,
    side * head.z * (config.inset ?? 0.97),
  )
  eye.rotation.y = side * (config.yaw ?? 0.48)
  if (config.pitch) eye.rotateX(-side * config.pitch)
  const globe = new T.Mesh(lens, cornea(kind))
  globe.name = 'cornea'
  const radius = config.radius
  globe.scale.set(radius, radius, radius * 0.49)
  eye.add(globe)
  model.add(eye)
}
