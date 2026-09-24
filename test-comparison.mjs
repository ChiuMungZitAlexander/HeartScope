import assert from 'node:assert/strict'
import {traceBoxes,qrsTiming,feature,comparisonMoment,keyLeads,sideDetail,replayAt} from './comparison.mjs'
import {sampleAt} from './signal.mjs'
import {withRightDelay} from './cycle.mjs'
import {rhythm} from './rhythm.mjs'

for(const bpm of [60,75,99,100]){
  const clock=rhythm(bpm)
  for(const [ref,elapsed] of [[160,0],[245,85],[265,105],[300,140]]){
    assert.deepEqual(qrsTiming(clock,clock.fromRef(ref)),{normal:85,blocked:140,elapsed})
    assert.ok(comparisonMoment(ref).every(Boolean))
  }
}
assert.deepEqual(feature(6),['R′',265])
assert.deepEqual(feature(11),['宽 S',254])
for(const scene of ['normal','rbbb','compare']){
  for(const [layout,count] of [['key',3],['single',1],['grid',12],['list',12]]){
    for(const w of [315,780,1420]){
      const boxes=traceBoxes(layout,w,245,6,scene)
      assert.equal(boxes.length,count*(scene==='compare'?2:1))
      if(layout==='key')assert.deepEqual(boxes.slice(0,count).map(b=>b.lead),keyLeads)
      for(const b of boxes){
        assert.ok(b.w>0&&b.end<=w&&b.x>=0&&b.y>=0&&b.y+b.h<245.001)
        assert.equal(sampleAt(b,b.x+b.w*.33125,0,800),265)
        if(scene!=='compare')assert.equal(b.blocked,scene==='rbbb')
        else{
          const peer=boxes.find(o=>o.lead===b.lead&&o.blocked!==b.blocked)
          assert.equal(peer.x,b.x)
          assert.equal(peer.w,b.w)
          assert.equal(peer.h,b.h)
          assert.equal(peer.y===b.y,!b.stacked)
        }
      }
    }
  }
}

for(const bpm of [60,75,100]){
  const clock=rhythm(bpm)
  const at=t=>withRightDelay(clock.state(clock.fromRef(t)),clock)
  const late=at(265)
  assert.ok(late.sl>0 && late.rv.sl===0)
  assert.equal(sideDetail(late)[0],'左室开始射血')
  assert.equal(sideDetail(at(300)),null)
  assert.equal(sideDetail(at(500))[0],'左室等容舒张')
  assert.equal(sideDetail(at(570))[0],'左室开始充盈')
}
for(const bpm of [60,75,100]){
  const clock=rhythm(bpm)
  let previous=0
  const held=new Set()
  for(let ms=0;ms<=10000;ms+=25){
    const frame=replayAt(ms,clock)
    assert.ok(frame.time>=previous)
    if(frame.time===previous)held.add(Math.round(clock.toRef(frame.time)))
    previous=frame.time
  }
  assert.deepEqual([...held],[193,245,265,300,412])
  assert.equal(replayAt(10000,clock).done,true)
}
console.log('PASS · 3 cases × 4 layouts · paired ECG coordinates, QRS alignment, valves and replay')
