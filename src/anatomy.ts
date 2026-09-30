import * as T from 'three'
import { makeFlow } from './flow.ts'
import { valveState } from './hemodynamics.ts'
import type { Artery } from './perfusion.ts'
import { coronaryBands, stenosisCore, stenosisSegments, stenosisSites } from './stenosis-render.ts'
import { territoryWeights } from './territories.ts'
import {
  AF_COUNT,
  AF_SCALE,
  electricalLayers,
  PAC_SITE,
  PVC_SITE,
  PAC_AV_RADIUS,
  PAC_LA_RADIUS,
  PVC_RADIUS,
} from './electric.ts'
import { FLUTTER_PERIOD, PVC_QRS_MS } from './leads.ts'
import { wrap, type Rhythm } from './rhythm.ts'
import type { Activation, Transit } from './network.ts'
import { deform, type BeatState, type MotionState } from './cycle.ts'
import type { HeartModel, PackedMesh } from './model.ts'
import type { ViewState } from './view.ts'

const surfaces = ['wall', 'cavity', 'vessels', 'coronary'] as const
type Surface = (typeof surfaces)[number]
export type LayerKey = Surface | 'electric' | 'blood' | 'motion' | 'valves'
export interface LayerOptions extends Record<LayerKey, boolean> {
  plain?: boolean
  labels: boolean
  opacity: number
  artery: Artery | null
}

export type Coordinates = readonly [x: number, y: number, z: number, field?: number]
export type Point = (x: number, y: number, z: number, field?: number) => T.Vector3
export type Project = (coords: Coordinates) => [x: number, y: number, depth: number]

// Pass only the constructors and constants used by the two overlay layers
// so the browser bundle can drop unused Three.js exports.
const drawing = {
  BufferAttribute: T.BufferAttribute,
  BufferGeometry: T.BufferGeometry,
  CatmullRomCurve3: T.CatmullRomCurve3,
  DoubleSide: T.DoubleSide,
  DynamicDrawUsage: T.DynamicDrawUsage,
  Float32BufferAttribute: T.Float32BufferAttribute,
  Group: T.Group,
  Matrix4: T.Matrix4,
  Mesh: T.Mesh,
  PlaneGeometry: T.PlaneGeometry,
  ShaderMaterial: T.ShaderMaterial,
  Vector3: T.Vector3,
} as const
export type Drawing = typeof drawing

const lesionShader = `
uniform vec3 lesionCenter,lesionAxis;
uniform float lesionPart,narrowing;
bool nearLesion(float id,vec3 delta){
  return narrowing>0. && abs(id-lesionPart)<.5 && dot(delta,delta)<48.*48.;
}`
const vertexShader = `
${lesionShader}
attribute float part,band;
attribute vec3 supply;
varying vec3 weights;
uniform float k, A, ten, early;
uniform vec3 rvKTE;
varying vec3 norm, origin;
varying float trim;
varying float kind, depth;
vec3 motion(vec3 p){
  // Scale only the radial component before cardiac motion. The tangent
  // derivatives used for lighting then include the tapered shoulders.
  vec3 delta=p-lesionCenter;
  if(nearLesion(part,delta)){
    float along=dot(delta,lesionAxis);
    float profile=1.-smoothstep(${stenosisCore}.,29.,abs(along));
    p-=(delta-along*lesionAxis)*narrowing*profile;
  }
  float x=p.x, y=p.y, z=p.z;
  bool inner=(part==3.||part==4.);
  float v=smoothstep(426.,585.,y), h=clamp((y-535.)/462.,0.,1.);
  float axis=663.+88.*h;
  // Same oblique transition as cycle.deform. Each cavity moves as one unit.
  float rightMix=inner?(part==4.?1.:0.):1.-smoothstep(axis-52.,axis+52.,x);
  float vk=mix(k,rvKTE.x,rightMix), vt=mix(ten,rvKTE.y,rightMix), ve=mix(early,rvKTE.z,rightMix);
  float twist=(vk*.065+(inner?0.:vt*.021))*(h*1.7-.67)*v;
  float r=1.-(.135*vk+(inner?0.:.011*vt))*v;
  float c=cos(twist),d=sin(twist);
  float X=axis+r*((x-axis)*c+(z-40.)*d);
  float Z=40.+r*((z-40.)*c-(x-axis)*d);
  float Y=y+smoothstep(276.,453.,y)*vk*(49.-60.*h)+(inner?1.:smoothstep(276.,453.,y))*ve*4.;
  if(inner){
    float ctr=part==4.?545.+109.*h:810.-18.*h;
    X-=vk*v*(x-ctr)*(part==4.?.176:.205);
    Z-=vk*v*(z-42.)*.172;
    Y-=vk*v*h*16.;
  }else{
    float base=515.+300.*smoothstep(615.,718.,x);
    float a=(1.-smoothstep(467.,544.,y))*smoothstep(179.,370.,y)*A;
    X-=(x-base)*a*.138;Y-=(y-518.)*a*.135;Z-=(z+3.)*a*.155;
  }
  if(part==7.||part==8.){
    float w=smoothstep(379.,550.,y);
    float m=vt*(.97-.81*smoothstep(273.,499.,y))*(1.-smoothstep(270.,380.,y));
    X=x+(X-x)*w+(x-701.)*.009*m;
    Y=y+(Y-y)*w+2.*m;
    Z=z+(Z-z)*w;
  }
  return vec3(X-700.,550.-Y,Z);
}
void main(){
  trim=band;
  weights=supply;
  kind=part;
  origin=vec3(position.x+700.,550.-position.y,position.z);
  vec3 p=motion(origin);
  vec3 n=normal;
  // Differentiate the deforming surface along an orthogonal tangent pair.
  vec3 u=normalize(cross(n,abs(n.y)<.92?vec3(0.,1.,0.):vec3(1.,0.,0.)));
  vec3 v=cross(n,u);
  vec3 signY=vec3(1.,-1.,1.);
  vec3 N=cross(motion(origin+signY*u)-p,motion(origin+signY*v)-p);
  norm=normalMatrix*(length(N)>.001?normalize(N):n);
  vec4 mv=modelViewMatrix*vec4(p,1.);
  depth=mv.z+2200.;
  gl_Position=projectionMatrix*mv;
}`
const fragmentShader = `
${lesionShader}
uniform vec3 selectedBed;
uniform vec4 perfusionPhase,perfusionStrength;
uniform float deficit;
varying vec3 weights;
const vec3 lad=vec3(1.,.33,.22), lcx=vec3(.66,.41,1.), rca=vec3(.14,.62,1.);
uniform float ms, atrialMs, pEnd, recoveryRef, excitement, ten, A, delayedSide;
uniform bool dropped, pac, ventricularFocus, af, flutter;
uniform vec3 pacOrigin, pvcOrigin;
uniform vec4 waves[${AF_COUNT}];
uniform vec4 atrialTimes, rightTimes, leftTimes, posteriorTimes, slowTimes;
// Each region has a fitted progression along two consecutive paths.
// The gap between the middle timestamps is a relay or a route delay.
float arrival(vec4 times, float t, vec3 knots){
  if(t<knots.y) return mix(times.x,times.y,(t-knots.x)/(knots.y-knots.x));
  return mix(times.z,times.w,(t-knots.y)/(knots.z-knots.y));
}
varying vec3 norm,origin;
varying float trim;
varying float kind,depth;
float sat(float x){return clamp(x,0.,1.);}
float wave(float age,float width){float x=age/width;return exp(-x*x);}
void main(){
  vec3 n=normalize(norm);
  if(!gl_FrontFacing)n=-n;
  float rim=pow(1.-sat(n.z),2.4);
  float key=sat((dot(n,vec3(-.48,.66,.58))+.32)/1.32);
  float glow=pow(sat(dot(n,vec3(.86,.47,.2))),3.);
  float spec=pow(sat(dot(n,normalize(vec3(-.34,.4,.84)))),22.);
  float side=pow(sat(dot(n,normalize(vec3(.55,.12,.83)))),14.);
  vec3 cold=vec3(.58,.79,1.);
  vec3 warm=vec3(1.,.87,.81);
  vec3 c;
  bool mapping=dot(selectedBed,selectedBed)>.5;
  if(kind<2.5){
    c=vec3(.759,.353,.44)*(.5+.54*key)+cold*(.69*rim+.42*glow+.13*side)+warm*.17*spec;
    c+=vec3(.065,.029,.022)*(kind<.5?ten:max(0.,A));
    if(mapping && kind<.5){
      float weight=dot(weights,selectedBed);
      float lit=smoothstep(.34,.66,weight);
      vec3 bed=weights.x*lad+weights.y*lcx+weights.z*rca;
      float perfusion=dot(selectedBed,perfusionStrength.xyz);
      vec3 tint=mix(bed*.48,bed*(.78+.22*perfusion),lit);
      c=tint*(.52+.50*key)+cold*(.48*rim+.24*glow)+warm*.24*spec;
      if(deficit>0.){
        // The hatch stays attached to the ventricular wall as it moves.
        float hatch=smoothstep(.50,.94,sin(dot(origin,vec3(.20,.22,.13))));
        vec3 shadow=vec3(.11,.07,.15)+vec3(.60,.34,.09)*hatch;
        c=mix(c,shadow*(.70+.40*key),lit*sqrt(deficit)*.92);
      }
      c+=.16*wave(weight-.5,.048)*vec3(1.,.93,.87);
    }
  }else if(kind<6.5){
    bool right=kind>3.5&&kind<5.5;
    vec3 base=right?vec3(.024,.19,.31):vec3(.37,.072,.15);
    vec3 light=right?vec3(.15,.67,.88):vec3(1.,.4,.49);
    c=base*(.64+.46*key)+light*(.17*key+.29*rim+.26*glow+.10*side+.115*spec)+cold*(.135*rim);
  }else if(kind<8.5){
    bool right=kind<7.5;
    vec3 base=right?vec3(.22,.53,.74):vec3(.73,.27,.39);
    c=base*(.405+.455*key)+cold*(.64*rim+.34*glow+.065*side)+warm*.25*spec;
    if(!gl_FrontFacing)c=c*.38+vec3(.018,.035,.061);
    c+=vec3(.33,.41,.46)*smoothstep(.876,.99,trim);
  }else{
    c=vec3(.98,.22,.19)*(.54+.47*key)+vec3(1.,.72,.59)*(.33*spec+.095*glow+.07*rim);
    // Distances from the ostium are baked into the rest mesh. Phase and
    // strength are in LAD, LCx, RCA, left main order.
    bool right=kind>10.5&&kind<12.5, main=kind>14.5;
    bool thin=mod(floor(kind+.5),2.)==0.;
    bool activeBed=right?selectedBed.z>.5:main?selectedBed.z<.5:
                   (kind<10.5?selectedBed.x>.5:selectedBed.y>.5);
    if(thin)c*=.83;
    int branch=right?2:main?3:kind<10.5?0:1;
    float phase=perfusionPhase[branch];
    float strength=perfusionStrength[branch];
    float crest=fract(trim*(320./32.)-phase+.5)-.5;
    float light=wave(crest,.105)*strength;
    if(mapping){
      vec3 hue=right?rca:main?mix(lad,lcx,selectedBed.y):(kind<10.5?lad:lcx);
      c=hue*(activeBed?.90:.58)+vec3(activeBed?.23:.04)+warm*.25*spec;
      light*=activeBed?1.25:.44;
    }else light*=.76;
    c=mix(c,vec3(1.,.98,.86),sat(light));
    vec3 delta=origin-lesionCenter;
    if(nearLesion(kind,delta)){
      float along=abs(dot(delta,lesionAxis));
      c=mix(c,vec3(1.,.72,.12),wave(along-29.,6.));
    }
  }
  if(kind<6.5&&excitement>.5){
    bool atr=(kind>.5&&kind<2.5)||kind>4.5;
    float y=clamp((origin.y-580.)/300.,0.,1.);
    float sep=1.-smoothstep(36.,120.,abs(origin.x-(650.+38.*y)));
    float ventricularLag=min(245.,mix(245.-35.*y,174.+32.*y,sep)+.025*abs(origin.z));
    // In the oblique atlas frame the RV lies at lower x. The slow front
    // travels from the septum out to the free wall, across and behind the apex.
    float right=kind>3.5?1.:(kind>2.5?0.:1.-smoothstep(641.+66.*y,709.+66.*y,origin.x));
    // Positive selects the RV, negative the LV. Both slow fronts
    // start on the conducting side.
    float late=atr?0.:(delayedSide<0.?1.-right:delayedSide*right);
    float travel=delayedSide<0.?(origin.x-653.-22.*y)/305.:(688.+32.*y-origin.x)/282.;
    float transit=clamp(travel,0.,1.);
    float slowRef=min(300.,215.+83.*transit+.028*abs(origin.z));
    float slow=arrival(slowTimes,slowRef,vec3(215.,245.,300.));
    float rv=arrival(rightTimes,ventricularLag,vec3(160.,203.,245.));
    vec3 leftKnots=vec3(166.,203.,245.);
    float lv=mix(arrival(leftTimes,ventricularLag,leftKnots),
                 arrival(posteriorTimes,ventricularLag,leftKnots),
                 1.-smoothstep(-100.,-20.,origin.z));
    float fast=delayedSide>0.?lv:(delayedSide<0.?rv:mix(lv,rv,right));
    float radial=min(102.,distance(origin,vec3(474.,289.,128.))*.183);
    float ra=mix(atrialTimes.x,atrialTimes.y,radial/78.);
    float la=mix(atrialTimes.z,atrialTimes.w,radial/94.);
    float lag=atr?min(pEnd,mix(ra,la,smoothstep(590.,710.,origin.x))):mix(fast,slow,late);
    if(atr && pac){
      // Calibrate the low atrial wave at the AV node and the LA endpoint.
      float d=distance(origin,pacOrigin);
      float avRadius=${PAC_AV_RADIUS};
      float laRadius=${PAC_LA_RADIUS};
      lag=d<=avRadius?mix(atrialTimes.x,atrialTimes.y,d/avRadius):
        min(pEnd,mix(atrialTimes.y,atrialTimes.w,(d-avRadius)/(laRadius-avRadius)));
    }
    if(!atr && ventricularFocus){
      // PVC and monomorphic VT count from the ventricular focus.
      lag=${PVC_QRS_MS.toFixed(1)}*min(1.,distance(origin,pvcOrigin)/${PVC_RADIUS});
    }
    // Independent clocks allow an escape QRS to continue across the next P.
    // A nonconducted P suppresses only the sinus ventricular wave.
    float age=(atr?atrialMs:ms)-lag;
    if(atr && flutter){
      // Mirror the loop's phase, including the wrap through its superior seam.
      // The left atrium follows the septal limb instead of a second loop.
      float phase=.25+atan((origin.y-540.)/96.,(518.-origin.x)/104.)/6.28318530718;
      float period=${FLUTTER_PERIOD.toFixed(1)};
      bool left=kind<1.5 || kind>5.5;
      float arrivalMs=left ? .75*period+.2*distance(origin,vec3(622.,540.,-56.)) : phase*period;
      age=mod(atrialMs-arrivalMs,period);
    }
    float activeWave=(dropped && !atr)?0.:wave(age,atr?18.:14.)*smoothstep(0.,2.,age);
    if(atr && af){
      activeWave=0.;
      for(int i=0; i<${AF_COUNT}; i++){
        float d=distance(origin,waves[i].xyz);
        float local=waves[i].w-d/${AF_SCALE.toFixed(1)};
        float pulse=wave(local,.12)*smoothstep(0.,.025,local);
        activeWave=max(activeWave,pulse*(1.-smoothstep(125.,167.,d)));
      }
    }
    float recover=atr?0.:wave(recoveryRef-381.-(origin.y-555.)*.145-20.*late,31.);
    float f=kind<2.5?1.:.46;
    c=mix(c,vec3(1.,.75,.27),mix(.65,.95,late)*f*activeWave);
    c=mix(c,vec3(.77,.66,1.),.36*recover*f);
  }
  gl_FragColor=vec4(c,clamp(.5+depth/1600.,.015,.99));
}`

// Each texture contains the nearest surface, with view-space depth in alpha.
// This keeps the far side of a cavity from painting through the near side when rotating.
const compositeShader = `
varying vec2 tc;
uniform sampler2D wall,cavity,vessels,coronary;
uniform vec4 onLayer;
uniform float opacity;
uniform vec3 selectedBed;
void main(){
  vec4 w=texture2D(wall,tc)*onLayer.x;
  vec4 h=texture2D(cavity,tc)*onLayer.y;
  vec4 v=texture2D(vessels,tc)*onLayer.z;
  vec4 a=texture2D(coronary,tc)*onLayer.w;
  if(max(max(w.a,v.a),max(h.a,a.a))<.001)discard;
  vec3 c=vec3(.051,.122,.19);
  float hasWall=step(.001,w.a);
  if(v.a>0.)c=v.rgb;
  if(w.a>0.)c=mix(c,w.rgb,smoothstep(0.,.5,opacity)*.87+.13*opacity);
  if(h.a>0.){
    float thick=clamp((w.a-h.a)*12.,0.,1.);
    float glint=smoothstep(.44,.91,w.g);
    float amount=hasWall*clamp((.19+.27*thick+.55*glint)*opacity*1.35+.81*smoothstep(.64,1.,opacity),0.,1.);
    if(dot(selectedBed,selectedBed)>.5)
      amount=max(amount,hasWall*smoothstep(0.,.83,opacity));
    c=mix(h.rgb,w.rgb,amount);
  }
  if(v.a>0.){
    float ahead=smoothstep(-.038,.025,v.a-max(w.a,h.a));
    float taper=step(.01,max(w.a,h.a));
    c=mix(c,v.rgb,mix(.04,.46+.26*smoothstep(.46,.91,v.g),ahead)*taper+(1.-taper));
  }
  if(a.a>0.){
    float cover=max(w.a,max(h.a,v.a));
    // In the perfusion view keep the coronary grooves visible through
    // overlying tissue, while still attenuating the far side of the heart.
    bool mapping=dot(selectedBed,selectedBed)>.5;
    float visibility=smoothstep(mapping?-.27:-.055,.002,a.a-cover);
    c=mix(c,a.rgb,mix(.035,mapping?.98:.87,visibility));
  }
  gl_FragColor=vec4(c,1.);
}`
const point: Point = (x, y, z) => new T.Vector3(x - 700, 550 - y, z)
function from64<A extends Int16Array | Uint16Array | Uint8Array>(
  Type: new (buffer: ArrayBuffer) => A,
  data: string,
): A {
  const raw = atob(data),
    bytes = new Uint8Array(raw.length)
  for (let j = 0; j < bytes.length; j++) bytes[j] = raw.charCodeAt(j)
  return new Type(bytes.buffer)
}
function geometry(entry: PackedMesh, wall: boolean) {
  const pos = from64(Int16Array, entry.pos),
    arr = new Float32Array(pos.length)
  for (let j = 0; j < pos.length; j += 3)
    point(pos[j] / 24, pos[j + 1] / 24, pos[j + 2] / 24).toArray(arr, j)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(arr, 3))
  const part = from64(Uint8Array, entry.k)
  geo.setAttribute('part', new T.BufferAttribute(part, 1))
  if (wall) {
    const supply = new Float32Array(pos.length)
    for (let j = 0; j < pos.length; j += 3)
      if (part[j / 3] === 0)
        supply.set(territoryWeights(pos[j] / 24, pos[j + 1] / 24, pos[j + 2] / 24), j)
    geo.setAttribute('supply', new T.BufferAttribute(supply, 3))
  }
  geo.setAttribute('band', new T.BufferAttribute(from64(Uint8Array, entry.rims), 1, true))
  geo.setIndex(new T.BufferAttribute(from64(Uint16Array, entry.idx), 1))
  geo.computeVertexNormals()
  return geo
}
export function anatomy(canvas: HTMLCanvasElement, data: HeartModel) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.autoClear = false
  renderer.setClearColor(0, 0)
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 10, 4800)
  camera.position.z = 2200
  camera.updateMatrixWorld()
  const rig = new T.Group(),
    overlay = new T.Scene()
  overlay.add(rig)
  const waves = new Float32Array(4 * AF_COUNT)
  const drawElectrical = electricalLayers(drawing, rig, point, waves),
    flow = makeFlow(drawing, rig, point)
  const u = {
    selectedBed: { value: new T.Vector3() },
    perfusionPhase: { value: new T.Vector4() },
    perfusionStrength: { value: new T.Vector4() },
    lesionCenter: { value: new T.Vector3() },
    lesionAxis: { value: new T.Vector3() },
    lesionPart: { value: 0 },
    narrowing: { value: 0 },
    deficit: { value: 0 },
    delayedSide: { value: 0 },
    rvKTE: { value: new T.Vector3() },
    ms: { value: 0 },
    atrialMs: { value: 0 },
    dropped: { value: false },
    pac: { value: false },
    ventricularFocus: { value: false },
    af: { value: false },
    flutter: { value: false },
    waves: { value: waves },
    pacOrigin: { value: new T.Vector3(...PAC_SITE) },
    pvcOrigin: { value: new T.Vector3(...PVC_SITE) },
    pEnd: { value: 0 },
    recoveryRef: { value: 0 },
    atrialTimes: { value: new T.Vector4() },
    rightTimes: { value: new T.Vector4() },
    leftTimes: { value: new T.Vector4() },
    posteriorTimes: { value: new T.Vector4() },
    slowTimes: { value: new T.Vector4() },
    A: { value: 0 },
    k: { value: 0 },
    ten: { value: 0 },
    early: { value: 0 },
    excitement: { value: 1 },
  }
  const mat = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: u,
    side: T.DoubleSide,
  })
  const cu = {
    onLayer: { value: new T.Vector4() },
    opacity: { value: 0.56 },
    selectedBed: u.selectedBed,
  }
  const textures: Partial<Record<Surface, T.IUniform<T.Texture>>> = {}
  const layers = surfaces.map((name, i) => {
    const rt = new T.WebGLRenderTarget(1, 1, { generateMipmaps: false })
    const mesh = new T.Mesh(geometry(data[name], name === 'wall'), mat)
    mesh.frustumCulled = false
    const scene = new T.Scene()
    scene.add(mesh)
    textures[name] = { value: rt.texture }
    return { name, i, scene, rt, mesh }
  })
  const flat = new T.Scene()
  const quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      vertexShader: 'varying vec2 tc;void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: compositeShader,
      uniforms: { ...cu, ...textures },
      depthTest: false,
      depthWrite: false,
    }),
  )
  quad.frustumCulled = false
  flat.add(quad)
  let width: number, height: number, unit: number
  const rest: MotionState = { k: 0, ten: 0, early: 0, A: 0 }
  function resize(w: number, h: number) {
    width = Math.max(w, 1)
    height = Math.max(h, 1)
    unit = Math.min(width / 1140, height / 1078)
    const dpr = Math.min(Math.max(1.75, devicePixelRatio), 2, Math.sqrt(2950000 / (width * height)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    for (const layer of layers) layer.rt.setSize(canvas.width, canvas.height)
    camera.left = -width / unit / 2
    camera.right = -camera.left
    camera.top = height / unit / 2
    camera.bottom = -camera.top
  }
  let lastActivation: Activation | undefined
  function setActivation(activation: Activation) {
    const paths = activation.paths
    u.pEnd.value = activation.pEnd
    function pair(out: T.Vector4, first: Transit | null, second: Transit | null) {
      if (first && second) out.set(first.start, first.end, second.start, second.end)
      else out.set(0, 0, 0, 0)
    }
    pair(u.atrialTimes.value, paths.internodal, paths.interatrial)
    pair(u.slowTimes.value, paths.crossing, paths.freeWall)
    // On the blocked side the septum is still reached by the opposite
    // fast route. The shader blends into the slow wave across the wall.
    pair(u.rightTimes.value, paths.rightBundle, paths.rightPurkinje)
    pair(u.leftTimes.value, paths.leftAnterior, paths.leftPurkinje)
    pair(u.posteriorTimes.value, paths.leftPosterior, paths.posteriorPurkinje)
    lastActivation = activation
  }
  function draw(
    state: BeatState,
    opts: LayerOptions,
    view: ViewState,
    clock: Rhythm,
    time: number,
  ): Project {
    const { condition } = clock
    const ms = clock.sequence ? time : wrap(time, clock.rr)
    u.selectedBed.value.set(
      Number(opts.artery === 'lad'),
      Number(opts.artery === 'lcx'),
      Number(opts.artery === 'rca'),
    )
    const lesion = clock.stenosis
    u.narrowing.value = (lesion?.percent ?? 0) / 100
    u.deficit.value = lesion && lesion.artery === opts.artery ? lesion.deficit : 0
    if (lesion && lesion.percent > 0) {
      const segment = stenosisSegments[lesion.artery]
      u.lesionPart.value = segment.part
      u.lesionCenter.value.fromArray(stenosisSites[lesion.artery])
      u.lesionAxis.value.fromArray(segment.axis).normalize()
    }
    if (opts.coronary && opts.blood) {
      const bands = coronaryBands(clock, time)
      u.perfusionPhase.value.fromArray(bands.phase)
      u.perfusionStrength.value.fromArray(bands.strength)
    } else u.perfusionStrength.value.set(0, 0, 0, 0)
    const frame = clock.sequence?.frame(ms)
    const activation = frame?.activation ?? clock.activation
    if (lastActivation !== activation) setActivation(activation)
    const shape = opts.motion ? state : rest
    const move: Point = (x, y, z, type = 0) => point(...deform(x, y, z, type, shape))
    for (const k of ['k', 'A', 'ten', 'early'] as const) u[k].value = shape[k]
    const right = shape.rv ?? shape
    u.rvKTE.value.set(right.k, right.ten, right.early)
    u.ms.value = frame?.ventricularEctopic
      ? frame.ventricularMs - activation.qrsStart
      : (frame?.ventricularMs ?? ms)
    u.atrialMs.value = frame?.atrialMs ?? ms
    u.pac.value = frame?.atrialEctopic ?? false
    u.ventricularFocus.value = frame?.ventricularEctopic ?? false
    u.af.value = condition === 'af'
    u.flutter.value = condition === 'afl'
    u.dropped.value = !!frame?.dropped && !u.ventricularFocus.value
    u.recoveryRef.value = frame?.ventricularRef ?? clock.toRef(ms)
    u.delayedSide.value = condition === 'rbbb' ? 1 : condition === 'lbbb' ? -1 : 0
    u.excitement.value = Number(opts.electric)
    // Set the shared wavelet phases before rendering either the tissue or overlays.
    // In the introductory view emphasize moving impulses over resting fibers.
    drawElectrical(
      condition,
      opts.electric,
      ms,
      move,
      frame ?? activation,
      !!opts.artery || !!opts.plain,
    )
    cu.opacity.value = opts.opacity
    camera.zoom = view.zoom
    camera.updateProjectionMatrix()
    rig.position.set(view.dx / unit / view.zoom, -view.dy / unit / view.zoom, 0)
    rig.quaternion.copy(view.q)
    for (const l of layers) {
      cu.onLayer.value.setComponent(l.i, Number(opts[l.name]))
      if (!opts[l.name]) continue
      l.mesh.quaternion.copy(rig.quaternion)
      l.mesh.position.copy(rig.position)
      renderer.setRenderTarget(l.rt)
      renderer.clear()
      renderer.render(l.scene, camera)
    }
    renderer.setRenderTarget(null)
    renderer.clear()
    renderer.render(flat, camera)
    flow.valves.visible = opts.valves
    flow.blood.visible = opts.blood
    if (opts.blood || opts.valves) flow.update(shape, move, valveState(clock, ms))
    renderer.render(overlay, camera)
    return (coords) => {
      const p = move(...coords)
        .applyMatrix4(rig.matrixWorld)
        .project(camera)
      return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z]
    }
  }
  return { draw, resize }
}
