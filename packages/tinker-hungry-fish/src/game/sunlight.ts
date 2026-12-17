import * as T from 'three'

export function sunlight(scene: T.Scene) {
  const time = { value: 0 }
  const aspect = { value: 1 }
  const layer = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time, aspect },
      vertexShader: `
 varying vec2 screen;
 void main(){
   screen=uv;
   gl_Position=vec4(position.xy,0.99,1.);
 }`,
      fragmentShader: `
 varying vec2 screen;
 uniform float time,aspect;

 float wave(vec2 p){
   return sin(p.x+sin(p.y+time))*.48
     +sin(p.y*1.73-time*1.2+sin(p.x*.69))*.32
     +sin(p.x*2.71+p.y*.5+time*.76)*.2;
 }
 void main(){
   float depth=1.-screen.y;
   float x=(screen.x-.5)*aspect;
   float u=(screen.x-.23)/(1.+depth*.65)-depth*.27;
   float bands=wave(vec2(u*33.+time*.26,u*13.));
   float rays=smoothstep(-.35,.95,bands)*(.65+.35*sin(103.*u+time))
      *exp(-depth*3.8)*(.25+.75*exp(-u*u*21.));
   float glow=rays*.54;
   if(depth<.22){
     vec2 p=vec2(x*31.+time*.41,depth*177.-time*.72);
     float ripple=wave(p+wave(p*.45));
     float shimmer=smoothstep(.36,.93,ripple);
     float glints=smoothstep(.68,.96,ripple)*smoothstep(-.3,.7,wave(p*1.6));
     glow+=(shimmer*.55+glints*.85)*(1.-smoothstep(.025,.21,depth));
   }
   if(depth>.80){
     vec2 sand=vec2(x*23.,depth*88.);
     float caustic=abs(wave(sand+wave(sand*.72)));
     glow+=.18*(1.-smoothstep(.0,.13,caustic))*smoothstep(.8,.97,depth)*exp(-x*x*8.);
   }
   gl_FragColor=vec4(mix(vec3(.51,.93,1.),vec3(1.),smoothstep(.1,.56,glow)),min(glow,.95));
 }`,
    }),
  )
  layer.frustumCulled = false
  layer.renderOrder = -1
  scene.add(layer)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  return (dt: number) => {
    aspect.value = innerWidth / innerHeight
    if (!reduced.matches) time.value += dt
    return time.value
  }
}
