import assert from 'node:assert/strict'
import {signals,wrap,layoutBoxes,sampleAt} from './signal.mjs'
import {rhythm} from './rhythm.mjs'
import {voltages} from './leads.mjs'
for(let bpm=60;bpm<=100;bpm++){
 const clock=rhythm(bpm),rr=clock.rr,data=signals(clock)
 assert(Math.abs(data.read(1,clock.fromRef(193))-voltages(193)[1])<1e-10)
 for(const moment of [-rr*3,-rr,-.02,0,rr,rr*7.1,9999.4]){
   const m=wrap(moment,rr)
   assert(m>=0&&m<rr)
   const expected=voltages(clock.toRef(m))
   const v=expected.map((x,j)=>data.read(j,moment))
   assert(v.every((x,j)=>Math.abs(x-expected[j])<.006))
   assert(Math.abs(v[0]+v[2]-v[1])<1e-10)
   assert(Math.abs(v[3]+v[4]+v[5])<1e-10)
   assert(Math.abs(data.read(12,moment)-clock.state(m).V)<.002)
 }
 for(const k of ['grid','list','single']){
   const boxes=layoutBoxes(k,960,440,10)
   assert.equal(new Set(boxes.map(b=>b.lead)).size,k==='single'?1:12)
   for(const b of boxes){
      assert.equal(sampleAt(b,b.x,0,rr),0)
      assert(Math.abs(sampleAt(b,b.x+b.w/2,0,rr)-rr/2)<.51)
      assert(sampleAt(b,b.end+1,0,rr)<rr)
   }
 }
}
console.log('PASS · 41 rates × 3 chart layouts, signal alignment, derived leads and point lookup')
