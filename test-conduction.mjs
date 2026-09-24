import assert from 'node:assert/strict'
import * as T from 'three'
import {BLOCK_SITE, makeElectric} from './electric.mjs'
import {beat, deform} from './cycle.mjs'
import {NORMAL_END,RBBB_END,R_PRIME} from './leads.mjs'

const point=(x,y,z)=>new T.Vector3(x,y,z)
const normal=makeElectric(T,new T.Group(),point)
const blocked=makeElectric(T,new T.Group(),point,true)
const fibers=layer=>layer.electric.children.find(m=>m.geometry.attributes.lineData)
const marker=blocked.electric.getObjectByName('右束支阻滞')
assert(!normal.electric.getObjectByName('右束支阻滞'))
assert.deepEqual(marker.position.toArray(),BLOCK_SITE)

// Recover the 3D strips from their paired vertices and local arc lengths.
function paths(layer) {
  const {position,lineData:data}=fibers(layer).geometry.attributes
  const strips=[]
  for(let i=0;i<data.count;i+=2){
    if(data.getZ(i)===0)strips.push([])
    strips.at(-1).push({
      x:position.getX(i), y:position.getY(i), z:position.getZ(i),
      t:data.getY(i), style:data.getW(i)
    })
  }
  return strips
}
const a=paths(normal), b=paths(blocked)
const fast=p=>p[0].style<2, silent=p=>p[0].style===2, wave=p=>p[0].style===3
assert(a.every(fast))
assert.equal(Math.max(...a.map(p=>p.at(-1).t)),NORMAL_END)
// Atrial, His and left bundle paths keep the same locations and times.
const unchanged=p=>fast(p)&&(p[0].t<160||p.at(-1).x>=725)
assert.deepEqual(b.filter(unchanged),a.filter(unchanged))
// No distal right bundle fibers carry a delayed copy of the fast signal.
assert.equal(b.filter(silent).length,8)
assert.ok(b.filter(silent).flat().every(p=>p.t===-1))
assert.ok(b.filter(fast).flat().every(p=>p.t<170||p.x>=670))
assert.ok(b.filter(fast).flat().every(p=>p.t<=NORMAL_END))
const waves=b.filter(wave)
assert.ok(waves.length>=3)
assert.equal(Math.max(...waves.map(p=>p.at(-1).t)),RBBB_END)
for(const path of waves){
  assert.ok(path[0].t<NORMAL_END&&path[0].x>670&&path.at(-1).x<480)
  assert.ok(path.every((p,i)=>!i||p.t>path[i-1].t))
  const front=ms=>path.find(p=>p.t>=ms)
  assert.ok(front(NORMAL_END).x>front(R_PRIME).x&&front(R_PRIME).x>500)
}
// Rewinding to the same time must reproduce both the marker and the strips.
function at(t) {
  const state=beat(t), move=(x,y,z)=>point(...deform(x,y,z,0,state))
  blocked.update(state,move)
  assert.deepEqual(marker.position,move(...BLOCK_SITE))
  assert.equal(fibers(blocked).material.uniforms.ms.value,t)
  const {position,direction3}=fibers(blocked).geometry.attributes
  assert.ok(position.array.every(Number.isFinite)&&direction3.array.every(Number.isFinite))
  return position.array.slice()
}
const before=at(R_PRIME)
for(const t of [0,166,210,NORMAL_END,RBBB_END,425,790,40])at(t)
assert.deepEqual(at(R_PRIME),before)
console.log('PASS · right bundle interruption, septal propagation, marker and reversible motion')
