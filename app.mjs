document.querySelector("canvas").style="width:100vw;height:100vh"
import {anatomy} from '@heart/anatomy'
import {beat} from '@heart/cycle'
import * as T from 'three'
const model=anatomy(document.querySelector('canvas'),DATA)
const opt={wall:true,cavity:true,coronary:true, motion:true,blood:true,electric:true,vessels:true,valves:true,opacity:.56}
model.resize(innerWidth,innerHeight)
window.draw=(t,ry=0,rx=0,p={})=>{model.draw(beat(t),{...opt,...p},{zoom:1,dx:0,dy:0,q:new T.Quaternion().setFromEuler(new T.Euler(rx,ry,0))})}
draw(325)
