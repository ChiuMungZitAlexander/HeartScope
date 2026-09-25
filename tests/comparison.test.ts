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
import { conduction, presets } from '../src/conduction.ts'
import { sampleAt } from '../src/signal.ts'
import { rhythm } from '../src/rhythm.ts'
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
test('Phase descriptions track the ventricle ejecting first in each bundle block', () => {
  for (const bpm of [60, 75, 100]) {
    const clock = rhythm(bpm)
    for (const condition of ['rbbb', 'lbbb'] as const) {
      const c = conduction(clock, condition)
      const detail = (t: number) => sideDetail(c.state(clock.fromRef(t)), condition)?.[0]
      const first = condition === 'lbbb' ? '右' : '左'
      assert.equal(detail(265), first + '室开始射血')
      assert.equal(detail(300), undefined)
      assert.equal(detail(500), first + '室等容舒张')
      assert.equal(detail(570), first + '室开始充盈')
    }
  }
})
