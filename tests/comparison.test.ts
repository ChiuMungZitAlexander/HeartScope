import { test } from 'bun:test'
import assert from 'node:assert/strict'
import {
  traceBoxes,
  feature,
  comparisonMoment,
  keyLeads,
  lesson,
  sideDetail,
  replayAt,
} from '../src/comparison.ts'
import { conduction, freeExperiment, presets } from '../src/conduction.ts'
import { sampleAt } from '../src/signal.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { valveState } from '../src/hemodynamics.ts'
import { near } from './near.ts'

test('Waveform landmarks distinguish terminal R′, wide R, negative QS and delayed onset', () => {
  assert.deepEqual(feature(6, 'rbbb'), ['R′', 265])
  assert.deepEqual(feature(11, 'rbbb'), ['宽 S', 254])
  assert.deepEqual(feature(6, 'lbbb'), ['QS', 215])
  assert.deepEqual(feature(11, 'lbbb'), ['宽 R', 258])
  assert.equal(feature(6, 'avb'), undefined)
  assert.deepEqual(keyLeads('avb'), [1, 0, 6])
  assert.deepEqual(keyLeads('lbbb'), [6, 0, 11])
  for (const bpm of [60, 75, 99, 100]) {
    const base = rhythm(bpm)
    const c = conduction(base, 'rbbb')
    for (const [ref, elapsed] of [
      [160, 0],
      [245, 85],
      [265, 105],
      [300, 140],
    ]) {
      near(c.fromRef(ref) - c.start, elapsed)
      assert.ok(comparisonMoment(c.fromRef(ref), c).every(Boolean))
    }
    const avb = conduction(base, 'avb')
    assert.equal(comparisonMoment(avb.normalEnd, avb)[0], 'PR 间期延长')
    assert.equal(comparisonMoment(avb.end, avb)[0], '激动到达心室')
  }
})

for (const condition of ['rbbb', 'lbbb', 'avb'] as const) {
  test(`${condition} fits all scenes and layouts and preserves sample times`, () => {
    for (const scene of ['normal', 'blocked', 'compare'] as const) {
      for (const [layout, count] of [
        ['key', 3],
        ['single', 1],
        ['grid', 12],
        ['list', 12],
      ] as const) {
        for (const w of [315, 780, 1420]) {
          const boxes = traceBoxes(layout, w, 245, 6, scene, condition)
          assert.equal(boxes.length, count * (scene === 'compare' ? 2 : 1))
          if (layout === 'key')
            assert.deepEqual(
              boxes.slice(0, count).map((b) => b.lead),
              keyLeads(condition),
            )
          for (const b of boxes) {
            assert.ok(b.w > 0 && b.end <= w && b.x >= 0 && b.y >= 0 && b.y + b.h < 245.001)
            assert.equal(sampleAt(b, b.x + b.w * 0.33125, 0, 800), 265)
            if (scene !== 'compare') assert.equal(b.blocked, scene === 'blocked')
            else {
              const peer = boxes.find((o) => o.lead === b.lead && o.blocked !== b.blocked)
              assert.ok(peer)
              assert.equal(peer.x, b.x)
              assert.equal(peer.w, b.w)
              assert.equal(peer.h, b.h)
              assert.equal(peer.y === b.y, !b.stacked)
            }
          }
        }
      }
    }
  })

  test(`${condition} guided replay holds both endpoints and the teaching example, then stops at T`, () => {
    for (const bpm of [60, 75, 100]) {
      const { min, initial, max } = presets[condition]
      for (const interval of [min, initial, max]) {
        const c = conduction(rhythm(bpm), condition, interval)
        let previous = -1
        const held = new Set<number>()
        assert.equal(replayAt(0, c).time, c.start)
        for (let ms = 0; ms <= 13000; ms += 25) {
          const frame = replayAt(ms, c)
          assert.ok(frame.time >= previous)
          if (frame.time === previous) held.add(frame.time)
          previous = frame.time
        }
        const times = [...held]
        assert.equal(times.length, condition === 'avb' ? 6 : 5)
        for (const boundary of [c.normalEnd, c.end, lesson(c).primary[3], c.fromRef(412)])
          assert.ok(times.some((t) => Math.abs(t - boundary) < 1e-8))
        assert.equal(replayAt(13000, c).done, true)
        if (condition === 'rbbb' && interval === 140)
          assert.deepEqual(
            times.map((t) => Math.round(c.toRef(t))),
            [193, 245, 265, 300, 412],
          )
        for (const [lead, , , time] of lesson(c).findings) {
          assert(keyLeads(condition).includes(lead))
          assert(comparisonMoment(time, c).every(Boolean))
        }
      }
    }
  })
}
function at(clock: Rhythm, ms: number) {
  return sideDetail(clock.state(ms), clock.condition, valveState(clock, ms))
}

test('Even with synchronous activation, valve pressure crossings set mechanical phases', () => {
  const c = rhythm()
  assert.equal(at(c, 213).phase, 3)
  assert.equal(at(c, 223).detail?.[0], '右室开始射血')
  assert.equal(at(c, 223).concurrent, 3)
  assert.equal(at(c, 235).phase, 4)
  assert.equal(at(c, 475).detail?.[0], '左室等容舒张')
  assert.equal(at(c, 485).phase, 5)
  assert.equal(at(c, 540).detail?.[0], '右室开始充盈')
  assert.equal(at(c, 550).phase, 6)
})

test('Phase descriptions follow the valves for each bundle block at all rates', () => {
  for (const bpm of [60, 75, 100]) {
    const clock = rhythm(bpm)
    for (const condition of ['rbbb', 'lbbb'] as const) {
      const c = conduction(clock, condition)
      const first = condition === 'lbbb' ? '右' : '左'
      const titles = new Set<string>()
      for (let ms = 0; ms < c.rr; ms++) {
        const { phase, detail, concurrent } = at(c, ms)
        const { mitral, tricuspid, aortic, pulmonary } = valveState(c, ms)
        if (detail) titles.add(detail[0])
        const outlets = Number(aortic.flow > 0) + Number(pulmonary.flow > 0)
        assert.equal(phase === 4 || concurrent === 4, outlets > 0)
        if (outlets === 1) assert.ok(detail)
        if (concurrent === undefined && (phase === 3 || phase === 5)) {
          assert.equal(mitral.flow + tricuspid.flow + aortic.flow + pulmonary.flow, 0)
        }
      }
      for (const title of ['室开始射血', '室等容舒张', '室开始充盈'])
        assert.ok(titles.has(first + title), bpm + ' ' + condition + ' ' + title)
    }
  }
})

test('Atrial relaxation can stop inflow before a delayed ventricle starts contracting', () => {
  const delayed = conduction(rhythm(60), 'avb', 240)
  assert.equal(at(delayed, 250).phase, 2)
  assert.doesNotMatch(at(delayed, 225).detail?.[0] ?? '', /等容舒张|等容收缩/)
  const split = freeExperiment(rhythm(60), { block: 'rightBundle', nodeDelayMs: { av: 0 } })
  assert.equal(at(split, 178.5).phase, 4)
  assert.equal(at(split, 178.5).concurrent, 6)
  assert.match(at(split, 178.5).detail![1], /三尖瓣/)
})
