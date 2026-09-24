import assert from 'node:assert/strict'
import {QRS_START, NORMAL_END, RBBB_END, R_PRIME, voltages} from './leads.mjs'
import {rhythm} from './rhythm.mjs'
import {signals} from './signal.mjs'

const near = (a,b,eps=1e-10) => assert.ok(Math.abs(a-b) < eps, `${a} differs from ${b}`)
const blocked = t => voltages(t,true)
assert.throws(() => blocked(Infinity), TypeError)
for (let i=0; i<8000; i++) {
  const t = i/10, v = blocked(t), next = blocked(t+800), prev = blocked(t-800)
  assert.equal(v.length,12)
  const [I,II,III,aVR,aVL,aVF] = v
  near(III,II-I)
  near(aVR,-(I+II)/2)
  near(aVL,I-II/2)
  near(aVF,II-I/2)
  if (t<=200 || t>=512) assert.deepEqual(v,voltages(t))
  for (let j=0; j<v.length; j++) {
    assert.ok(v[j]>=-1.25 && v[j]<=1.5)
    near(v[j],next[j])
    near(v[j],prev[j])
  }
}
for (const t of [0,104,QRS_START,200,NORMAL_END,R_PRIME,RBBB_END,412,512,800]) {
  const a=blocked(t-1e-6), b=blocked(t+1e-6)
  a.forEach((value,j)=>near(value,b[j],5e-7))
}

// Look at the generated morphology independently of the event labels.
const qrs = Array.from({length:141},(_,i)=>blocked(QRS_START+i))
for (const j of [6,7]) {
  const v=qrs.map(row=>row[j])
  const r=Math.max(...v.slice(0,36))
  assert.ok(r>0 && r<.5 && Math.min(...v.slice(36,65))<-.5)
  assert.ok(Math.max(...v)>r)
  assert.equal(QRS_START+v.indexOf(Math.max(...v)),R_PRIME)
  assert.ok(R_PRIME-QRS_START>50 && blocked(NORMAL_END)[j]>.5)
  assert.ok(blocked(RBBB_END)[j]<0 && blocked(412)[j]<-.1)
}
for (const j of [0,11]) {
  const v=qrs.map(row=>row[j])
  const r=v.indexOf(Math.max(...v))
  assert.ok(r>0 && r<45)
  const s=v.findIndex((value,i)=>i>r && value<-.025)
  assert.ok(s>r && s+41<v.length)
  assert.ok(v.slice(s,s+42).every(value=>value<-.025))
  assert.ok(blocked(R_PRIME)[j]<-.2)
}

for (let bpm=60; bpm<=100; bpm++) {
  const clock=rhythm(bpm), start=clock.fromRef(QRS_START)
  near(clock.fromRef(NORMAL_END)-start,85)
  near(clock.fromRef(RBBB_END)-start,140)
  for (const ref of [QRS_START,193,NORMAL_END,R_PRIME,RBBB_END]) {
    near(clock.fromRef(ref)-start,ref-QRS_START)
  }
  const standard=signals(clock), altered=signals(clock,true)
  assert.equal(standard.rr,altered.rr)
  assert.deepEqual(standard.channels[12],altered.channels[12])
  for (let i=0; i<=altered.count; i+=11) {
    const t=i*clock.rr/altered.count
    blocked(clock.toRef(t)).forEach((v,j)=>near(altered.channels[j][i],v))
  }
  for (const ref of [49,193,NORMAL_END,R_PRIME,RBBB_END,412]) {
    for (const n of [-1,0,2]) {
      const t=clock.fromRef(ref)+n*clock.rr
      blocked(ref).forEach((v,j)=>near(altered.read(j,t),v))
      voltages(ref).forEach((v,j)=>near(standard.read(j,t),v))
    }
  }
}
console.log('PASS · RBBB · 12 leads · rSR′, broad S, ST-T · 85/140 ms · synchronized at 41 rates')
