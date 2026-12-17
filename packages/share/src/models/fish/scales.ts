import * as T from 'three'
import type { Species } from './profiles'

const textureManager = new T.LoadingManager()
export const fishTexturesReady = new Promise<void>((resolve) => {
  textureManager.onLoad = resolve
})
const LOADER = new T.TextureLoader(textureManager)
const SCALE_MAP = LOADER.load(new URL('./scale.webp', import.meta.url).href)
const RAY_MAP = LOADER.load(new URL('./rays.webp', import.meta.url).href)
SCALE_MAP.anisotropy = RAY_MAP.anisotropy = 4
export const satin = new T.MeshStandardMaterial({
  vertexColors: true,
  map: RAY_MAP,
  emissiveMap: RAY_MAP,
  emissive: 0xffc8ac,
  emissiveIntensity: 0.065,
  bumpMap: RAY_MAP,
  bumpScale: 0.006,
  roughness: 0.39,
  color: new T.Color(1.37, 1.31, 1.29),
  side: T.DoubleSide,
})

// Evaluate markings in rest space so they follow the skin without sliding during a stroke.
const markings: Record<Species, string> = {
  tetra: `
 vec2 cell=vec2(9.*x+sin(v*5.)*.6,5.*v);
 cell.x+=.5*floor(cell.y);
 vec2 seeds=floor(cell);
 float seed=fract(sin(dot(seeds,vec2(12.98,78.23)))*4375.5);
 float spot=length(fract(cell)-.5+.25*(seed-.5));
 float gold=(1.-smoothstep(.05+.10*seed,.10+.13*seed,spot))*smoothstep(.15,.56,v)*(1.-smoothstep(.26,.48,x));
 pigment=mix(pigment,vec3(1.,.88,.38),gold);
 float face=smoothstep(.32,.58,x-.16*v*v);
 pigment=mix(pigment,mix(vec3(1.,.69,.37),vec3(1.,.25,.085),smoothstep(-.4,.93,v)),.73*face);
 vec2 socket=(flankCoords-vec2(.625,.32))*vec2(5.8,2.2);
 pigment*=1.-.24*exp(-dot(socket,socket));
 vec2 cheek=(flankCoords-vec2(.56,-.11))*vec2(7.,4.7);
 pigment=mix(pigment,vec3(1.,.12,.06),.62*exp(-dot(cheek,cheek)));
 `,
  butterfly: `pigment=mix(pigment,vec3(.012,.025,.17),smoothstep(.4,.51,cos(15.*x-2.2*v+1.3*v*v))*(1.-smoothstep(.46,.52,x)));`,
  lion: `pigment=mix(pigment,vec3(1.,.83,.61),smoothstep(.04,.24,cos(27.*x-2.*v+sin(v*3.)))*(1.-smoothstep(.61,.68,x)));`,
  puffer: `pigment=mix(pigment,vec3(.01,.21,.18),smoothstep(.56,.70,sin(x*23.+v*3.)*cos(v*12.))*smoothstep(-.45,-.34,v)*(1.-smoothstep(.38,.45,x)));`,
  sword: `pigment=mix(pigment,vec3(.18,.9,1.),1.-smoothstep(.04,.14,abs(v-.09)));`,
  shark: `pigment*=1.+.1*sin(44.*x)*smoothstep(.48,.88,v);`,
}
export function skinFor(kind: Species) {
  const skin = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
  })
  skin.customProgramCacheKey = () => kind
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.scalePattern = { value: SCALE_MAP }
    shader.vertexShader =
      'varying vec2 flankCoords;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
 #include <begin_vertex>
 flankCoords=uv;
 `,
      )
    shader.fragmentShader =
      'uniform sampler2D scalePattern; varying vec2 flankCoords;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
 #include <color_fragment>
 float x=flankCoords.x,v=flankCoords.y;
 vec3 pigment=diffuseColor.rgb;
 ${markings[kind]}
 vec2 tile=vec2((x+.88)*.65, .5+.47*v);
 float grain=texture2D(scalePattern,tile).r;
 float coverage=(1.-smoothstep(.12,.48,x))*smoothstep(-.81,-.06,v)*(1.-smoothstep(.76,1.,v));
 pigment *= 1.+coverage*(grain-.69)*1.25;
 pigment += coverage*smoothstep(.78,.98,grain)*vec3(.19,.18,.13);
 diffuseColor.rgb=pigment;
 `,
      )
  }
  return skin
}
