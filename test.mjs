import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import {voltages} from './leads.mjs'
import {beat,deform} from './cycle.mjs'
import {makeElectric} from './electric.mjs'
import {makeFlow} from './flow.mjs'

const root=new T.Group(), point=(x,y,z)=>new T.Vector3(x-700,550-y,z)
const f=makeFlow(T,root,point),e=makeElectric(T,root,point)
const data=JSON.parse(fs.readFileSync(new URL('heart.json',import.meta.url)))
const decode=(str,Type)=>new Type(Uint8Array.from(Buffer.from(str,'base64')).buffer)
for (const mesh of Object.values(data)){
  const p=decode(mesh.pos,Int16Array),idx=decode(mesh.idx,Uint16Array)
  assert(idx.every(i=>i<p.length/3))
  assert.equal(decode(mesh.k,Uint8Array).length,p.length/3)
  assert.equal(decode(mesh.rims,Uint8Array).length,p.length/3)
}
assert.equal(f.valves.children.length,4)
let fill=0,eject=0,iso=0,active=0
for(let i=0;i<80000;i++){
  const ms=i/100,s=beat(ms),r=beat(ms+800)
  assert(Math.abs(s.k-r.k)<1e-10)
  assert(voltages(ms).every(Number.isFinite))
  assert(s.V>=0&&s.V<=1&&s.av>=0&&s.av<=1&&s.sl>=0&&s.sl<=1)
  assert(!(s.av&&s.sl))
  if(s.iflux>0)assert(s.av>0&&s.sl===0&&s.oflux===0)
  if(s.oflux>0)assert(s.sl>0&&s.av===0&&s.iflux===0)
  fill+=.01*s.iflux;eject+=.01*s.oflux
  if(s.phase===3||s.phase===5){
    assert(s.sl===0&&s.av===0&&s.oflux===0&&s.iflux===0)
    assert.equal(s.V,s.phase===3?1:0)
    iso++
  }
  if(i%25!==0)continue
  const move=(x,y,z,k=0)=>point(...deform(x,y,z,k,s))
  e.update(s,move);f.update(s,move)
  for(const valve of f.valves.children){
    const inlet=['三尖瓣','二尖瓣'].includes(valve.name)
    assert.equal(valve.material.uniforms.aperture.value,inlet?s.av:s.sl)
    assert(valve.position.toArray().every(Number.isFinite))
  }
  const particles=f.blood.children[0]
  if(particles.visible){
    assert((s.oflux>0&&s.sl>0)||(s.iflux>0&&s.av>0))
    assert(particles.geometry.drawRange.count>0)
    active++
  }
  if(!s.av&&!s.sl)assert(!particles.visible&&particles.geometry.drawRange.count===0)
  if(i%100===0)root.traverse(m=>{
    if(m.geometry)assert(m.geometry.attributes.position.array.every(Number.isFinite))
  })
}
assert(Math.abs(fill-1)<1e-5&&Math.abs(eject-1)<1e-5)
assert(iso===12000&&active>0)
// Check left/right cavity mesh volume against the time-dependent geometry.
const verts=decode(data.cavity.pos,Int16Array),faces=decode(data.cavity.idx,Uint16Array)
const type=decode(data.cavity.k,Uint8Array)
function volume(t,part){
  const s=beat(t)
  const v=Array.from(type,(_,i)=>point(...deform(verts[3*i]/24,verts[3*i+1]/24,verts[3*i+2]/24,part===3?2:1,s)))
  const n=new T.Vector3()
  let total=0
  for(let i=0;i<faces.length;i+=3)if(type[faces[i]]===part)
    total+=v[faces[i]].dot(n.crossVectors(v[faces[i+1]],v[faces[i+2]]))/6
  return total
}
for(const part of [3,4]){
  const v=volume(190,part),u=volume(490,part)
  assert(v>u&&u>0)
  for(let t=190;t<240;t++)assert(Math.abs(volume(t,part)/v-1)<1e-9)
  for(let t=490;t<560;t++)assert(Math.abs(volume(t,part)/u-1)<1e-9)
}
console.log('PASS · 80,000 time samples · 3,200 3D states · both isovolumic intervals · all four valves', {fill,eject,iso,active})
