import * as T from 'three'
import { makeRng } from '../../lib/textures/noise'
import { particle } from './particle'
import {
  createSoftNoiseTexture,
  sample,
  shaderMaterial,
  uniform,
  white,
  type ShaderPreviewContext,
} from '../../preview/shaderHelpers'

export default async function preview({ renderer }: ShaderPreviewContext) {
  const count = 48
  const rng = makeRng(1337)
  const positions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const lives = new Float32Array(count)
  const colours = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const vels = new Float32Array(count * 3)
  const alphas = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const r = 0.25 + rng() * 0.9
    positions.set([Math.cos(a) * r, (rng() - 0.2) * 1.4, Math.sin(a) * r], i * 3)
    sizes[i] = 0.45 + rng() * 0.65
    lives[i] = rng()
    const warm = rng() > 0.55
    colours.set(warm ? [1.0, 0.55, 0.2] : [0.82, 0.85, 0.9], i * 3)
    seeds[i] = rng()
    vels.set([Math.cos(a) * 0.4, 0.8 + rng() * 0.6, Math.sin(a) * 0.4], i * 3)
    alphas[i] = 0.85
  }
  const sprite = createSoftNoiseTexture(64, 7)
  const depth = white()
  const scene = white()
  const uniforms = {
    uMap: uniform(sprite),
    uAtlas: uniform(new T.Vector2(1, 1)),
    uFadeIn: uniform(0.15),
    uFadeOut: uniform(0.6),
    uOpacity: uniform(0.85),
    uSpin: uniform(1.0),
    uSunDir: uniform(new T.Vector3(0.4, 0.8, 0.4).normalize()),
    uSunColour: uniform(new T.Color(1.0, 0.95, 0.88)),
    uAmbColour: uniform(new T.Color(0.5, 0.56, 0.66)),
    uGroundColour: uniform(new T.Color(0.24, 0.24, 0.26)),
    uDepth: uniform(depth),
    uRes: uniform(new T.Vector2(1280, 720)),
    uNear: uniform(0.1),
    uFar: uniform(100),
    uSoft: uniform(0.2),
    uSoftOn: uniform(0),
    uFogColour: uniform(new T.Color(0.55, 0.6, 0.68)),
    uFogDensity: uniform(0),
    uScene: uniform(scene),
    uRefract: uniform(0),
    uTime: uniform(0),
    uPixelScale: uniform(600),
    uStretch: uniform(0),
    uHalfRes: uniform(new T.Vector2(640, 360)),
    uCamVel: uniform(new T.Vector3()),
    uCamRel: uniform(0),
    uMaxStreak: uniform(0),
    uMaxPx: uniform(220),
  }
  const node = renderer !== 'glsl'
  let lifeAttr: T.BufferAttribute | T.InstancedBufferAttribute
  let obj: T.Object3D
  if (node) {
    const base = new T.PlaneGeometry(1, 1)
    const geo = new T.InstancedBufferGeometry()
    geo.index = base.index
    geo.setAttribute('position', base.attributes.position)
    geo.setAttribute('uv', base.attributes.uv)
    base.dispose()
    geo.setAttribute('aPos', new T.InstancedBufferAttribute(positions, 3))
    geo.setAttribute('aSize', new T.InstancedBufferAttribute(sizes, 1))
    lifeAttr = new T.InstancedBufferAttribute(lives, 1)
    geo.setAttribute('aLife', lifeAttr)
    geo.setAttribute('aColour', new T.InstancedBufferAttribute(colours, 3))
    geo.setAttribute('aSeed', new T.InstancedBufferAttribute(seeds, 1))
    geo.setAttribute('aVel', new T.InstancedBufferAttribute(vels, 3))
    geo.setAttribute('aAlpha', new T.InstancedBufferAttribute(alphas, 1))
    geo.instanceCount = count
    const { createParticleMaterial } = await import('./particle.tsl')
    const mat = createParticleMaterial(uniforms)
    const mesh = new T.Mesh(geo, mat)
    mesh.frustumCulled = false
    obj = mesh
  } else {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(positions, 3))
    geo.setAttribute('aSize', new T.BufferAttribute(sizes, 1))
    lifeAttr = new T.BufferAttribute(lives, 1)
    geo.setAttribute('aLife', lifeAttr)
    geo.setAttribute('aColour', new T.BufferAttribute(colours, 3))
    geo.setAttribute('aSeed', new T.BufferAttribute(seeds, 1))
    geo.setAttribute('aVel', new T.BufferAttribute(vels, 3))
    geo.setAttribute('aAlpha', new T.BufferAttribute(alphas, 1))
    const sMat = shaderMaterial(particle)
    sMat.uniforms = uniforms
    obj = new T.Points(geo, sMat)
  }
  const root = new T.Group()
  root.add(obj)
  return {
    ...sample(
      root,
      () => {
        sprite.dispose()
        depth.dispose()
        scene.dispose()
      },
      (t) => {
        uniforms.uTime.value = t
        for (let i = 0; i < count; i++) {
          lives[i] = (seeds[i] + t * 0.28) % 1
        }
        lifeAttr.needsUpdate = true
        obj.rotation.y = t * 0.25
      },
    ),
    needs: node ? ('node' as const) : ('webgl' as const),
  }
}
