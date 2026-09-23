import assert from 'node:assert/strict'
import {beat,phases} from './cycle.mjs'
import {rhythm} from './rhythm.mjs'

const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`)
for(const input of [null,59,101,66.5,NaN,Infinity])assert.throws(()=>rhythm(input),RangeError)
let prevSys,prevDia,prevPR,prevQT
let minSlope=Infinity,maxSlope=0,worstRoundtrip=0,worstBalance=0
for(let bpm=60;bpm<=100;bpm++){
  const {rr,fromRef,toRef,state}=rhythm(bpm)
  assert.equal(rr,60000/bpm)
  assert.equal(toRef(rr),800)
  assert.equal(fromRef(800),rr)
  assert.equal(toRef(-1),0)
  assert.equal(fromRef(900),rr)
  near(toRef(rr-1e-13),800)
  for(const n of [-8,-3,-1,0,1,3,8])assert.equal(state(rr*n).t,0)
  for(let i=0;i<phases.length;i++){
    const [r,,,jump]=phases[i]
    assert.equal(state(fromRef(r)).phase,i)
    assert.equal(state(fromRef(jump)).phase,i)
    near(state(fromRef(jump)-rr).t,jump)
  }
  const sys=fromRef(490)-fromRef(190),dia=rr-sys
  const pr=fromRef(160),qt=fromRef(490)-pr
  near(fromRef(245)-pr,85)
  if(bpm>60){
    assert.ok(qt<prevQT&&pr<prevPR)
    assert.ok(dia<prevDia&&sys<prevSys&&prevDia-dia>prevSys-sys)
  }
  prevSys=sys
  prevDia=dia
  prevPR=pr
  prevQT=qt
  // Numerical round trip, exact identity at 75 bpm, finite continuous flows.
  let before=0
  for(let i=1;i<=8000;i++){
    const r=i/10,m=fromRef(r)
    const e=Math.abs(toRef(m)-r)
    worstRoundtrip=Math.max(worstRoundtrip,e)
    assert.ok(e<1e-9&&m>before)
    minSlope=Math.min(minSlope,(m-before)*10)
    maxSlope=Math.max(maxSlope,(m-before)*10)
    before=m
    if(bpm===75){
      assert.equal(m,r)
      assert.equal(toRef(m),m)
      if(i%10===0)assert.deepEqual(state(m),beat(m))
    }
  }
  for(const r of [0,48,95,110,135,150,160,190,240,245,285,450,490,510,540,560,584,650,705,785,800]){
    const m=fromRef(r),left=state(m-1e-6),right=state(m+1e-6)
    for(const key of ['V','A','ten','av','sl'])near(left[key],right[key],1e-6)
    for(const key of ['iflux','oflux'])near(left[key],right[key],1e-4)
  }
  // Rates are in normalized stroke excursion per physical millisecond.
  const dt=rr/8192
  let fill=0,eject=0
  for(let i=0;i<8192;i++){
    const m=(i+.5)*dt,s=state(m)
    assert.ok(!(s.av&&s.sl))
    if(!s.av)assert.equal(s.iflux,0)
    if(!s.sl)assert.equal(s.oflux,0)
    if(s.phase===3||s.phase===5){
      assert.ok(!s.av&&!s.sl)
      assert.equal(s.V,s.phase===3?1:0)
    }
    if(i%32===0){
      const vDot=(state(m+.001).V-state(m-.001).V)/.002
      near(vDot,s.iflux-s.oflux,.0001)
    }
    fill+=s.iflux*dt
    eject+=s.oflux*dt
  }
  near(fill,1,.00005)
  near(eject,1,.00005)
  worstBalance=Math.max(worstBalance,Math.abs(fill-eject))
}
console.log('PASS · 41 sinus rates · 60–100 bpm',{minSlope,maxSlope,worstRoundtrip,worstBalance})
