import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  AV_NODE,
  PAC_SITE,
  PVC_SITE,
  electricalLayers,
  pacDelay,
  pvcDelay,
} from '../src/electric.ts'
import { PVC_QRS_MS } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, type SequenceClock } from '../src/sequence.ts'
import { landmarks } from '../src/view.ts'
import { near } from './near.ts'
import { assertShaderMesh, point } from './three.ts'

// Inspect the actual buffer positions, times and shader inputs used by Three.
function scene() {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  function show(clock: SequenceClock, time: number) {
    const frame = clock.sequence.frame(time)
    draw(clock.condition, true, time, point, frame)
    const visible = root.children.filter((layer) => layer.visible)
    assert.equal(visible.length, 1)
    const layer = visible[0]
    function mesh(name: string) {
      const object = layer.getObjectByName(name)
      assertShaderMesh(object)
      return object
    }
    const fibers = mesh('心房传播、希氏束与浦肯野纤维')
    const { position, lineData } = fibers.geometry.attributes
    const arrivals: number[][] = [[], [], [], []]
    for (let i = 0; i < lineData.count; i += 2) {
      const t = lineData.getY(i)
      const style = lineData.getW(i)
      arrivals[style].push(t)
      if ((style === 1 && frame.atrialEctopic) || style === 3) {
        const p = [position.getX(i) + 700, 550 - position.getY(i), position.getZ(i)] as const
        const focus = style === 1 ? PAC_SITE : PVC_SITE
        if (lineData.getZ(i) === 0) assert.deepEqual(p, focus)
        else assert.ok(t > lineData.getY(i - 2))
        near(t, style === 1 ? pacDelay(p) : frame.activation.qrsStart + pvcDelay(p), 0.0001)
      }
    }
    const [fast, atrial, silent, slow] = arrivals
    return {
      layer,
      mesh,
      fast,
      atrial,
      silent,
      slow,
      uniforms: fibers.material.uniforms,
      tags: landmarks(clock, time),
    }
  }
  return { root, show }
}

test('Fast and slow sinus examples use their own activation and local clock on the same mesh', () => {
  const { root, show } = scene()
  for (const [kind, rate, baseline] of [
    ['tachy', 149, 60],
    ['brady', 41, 100],
  ] as const) {
    const clock = sequenceClock(rhythm(baseline), kind, rate)
    const rr = 60000 / rate
    const pr = rhythm(rate > 100 ? 100 : 60).activation.qrsStart
    for (const beat of [-1, 1, 6]) {
      const start = beat * rr
      const x = show(clock, start + 4)
      near(x.mesh('窦房结').material.uniforms.power.value, 1)
      near(x.uniforms.atrialMs.value, 4)
      near(x.uniforms.ms.value, 4)
      near(Math.min(...x.fast), pr - 34, 0.0001)
      near(Math.max(...x.fast), pr + 85, 0.0001)
      near(x.tags.electrical[0][4], start + 4)
      near(x.tags.electrical[2][4], start + pr + 10.75)
      assert.equal(x.silent.length + x.slow.length, 0)
    }
  }
  assert.equal(root.children.length, 1)
})

test('The PAC starts in low RA, reaches AV, conducts down both bundles, then yields to sinus', () => {
  const { root, show } = scene()
  for (const bpm of [60, 75, 97]) {
    const clock = sequenceClock(rhythm(bpm), 'pac')
    const p = 1.7 * clock.rr
    const pr = clock.baseline.activation.qrsStart
    const sinus = show(clock, p - 1)
    const premature = show(clock, p)
    const focus = premature.mesh('房早起点')
    assert.deepEqual(focus.position, point(...PAC_SITE))
    near(focus.material.uniforms.power.value, 1)
    assert.equal(premature.layer.getObjectByName('窦房结'), undefined)
    near(Math.min(...premature.atrial), 0)
    near(Math.max(...premature.atrial), 94)
    near(pacDelay(AV_NODE), 78)
    near(Math.min(...premature.fast), pr - 34, 0.0001)
    near(Math.max(...premature.fast), pr + 85, 0.0001)
    assert.equal(premature.silent.length + premature.slow.length, 0)
    const tags = premature.tags
    assert.equal(tags.compact[0][0], '房早起点')
    near(tags.compact[0][4], p)
    near(tags.electrical[3][4], p + pr + 4)
    const av = show(clock, tags.electrical[1][4]).mesh('房室结')
    near(av.material.uniforms.power.value, 1)
    near(focus.material.uniforms.power.value, 0)
    const next = show(clock, p + clock.rr)
    assert.equal(next.layer, sinus.layer)
    near(next.mesh('窦房结').material.uniforms.power.value, 1)
    assert.equal(show(clock, p + 49).layer, premature.layer)
  }
  assert.equal(root.children.length, 2)
})

test('The PVC independently crosses a sinus P without any antegrade His or bundle activation', () => {
  const { root, show } = scene()
  for (const bpm of [60, 75, 97, 100]) {
    const clock = sequenceClock(rhythm(bpm), 'pvc', 72)
    const { rr } = clock
    const pr = clock.baseline.activation.qrsStart
    const onset = 1.72 * rr + pr
    const sinus = show(clock, onset - 1)
    const pvc = show(clock, onset)
    const focus = pvc.mesh('室早起点')
    assert.deepEqual(focus.position, point(...PVC_SITE))
    near(focus.material.uniforms.power.value, 1)
    const overlap = show(clock, 2 * rr + 4)
    assert.equal(overlap.layer, pvc.layer)
    near(overlap.uniforms.atrialMs.value, 4)
    near(overlap.uniforms.ms.value, pr + (2 * rr + 4 - onset))
    near(overlap.mesh('窦房结').material.uniforms.power.value, 1)
    assert.equal(overlap.fast.length, 0)
    assert.ok(overlap.silent.length > 0 && overlap.silent.every((t) => t === -1))
    near(Math.min(...overlap.slow), pr, 0.0001)
    near(Math.max(...overlap.slow), pr + PVC_QRS_MS, 0.0001)
    const { electrical, compact, chambers } = overlap.tags
    assert.deepEqual(electrical, compact)
    assert.deepEqual(
      compact.map((tag) => tag[1]),
      ['SA', 'AV', 'PVC'],
    )
    near(compact[0][4], 2 * rr + 4)
    near(compact[2][4], onset)
    assert.ok(onset < chambers[2][4] && chambers[2][4] < chambers[3][4])
    assert.ok(chambers[3][4] < onset + PVC_QRS_MS)
    assert.equal(show(clock, 2 * rr + pr).fast.length, 0)
    const resumed = show(clock, 3 * rr)
    assert.equal(resumed.layer, sinus.layer)
    assert.ok(resumed.fast.length && !resumed.slow.length)
    near(show(clock, compact[2][4]).mesh('室早起点').material.uniforms.power.value, 1)
  }
  assert.equal(root.children.length, 2)
})
