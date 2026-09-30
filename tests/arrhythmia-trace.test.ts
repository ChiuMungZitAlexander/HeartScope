import { test } from 'bun:test'
import { hemodynamics, valveState } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import { sideDetail, traceHighlight } from '../src/comparison.ts'
import { phases } from '../src/cycle.ts'
import { FLUTTER_PEAK, FLUTTER_PERIOD } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import {
  rrIntervals,
  sequenceActivity,
  sequenceFocus,
  sequenceLabels,
  signals,
} from '../src/signal.ts'
import { beatWindow, concurrentPhase } from '../src/timeline.ts'
import { near } from './near.ts'

const kinds = ['af', 'afl', 'vt'] as const

test('Single-cycle windows use the ventricular rate, including the flutter ratio and mean AF rate', () => {
  for (const kind of kinds) {
    const base = rhythm(93)
    const settings = kind === 'af' ? [80, 113, 140] : kind === 'afl' ? [2, 3, 4] : [120, 169, 200]
    for (const value of settings) {
      const clock = sequenceClock(base, kind, value)
      const window = beatWindow(clock)
      near(window.span, kind === 'afl' ? FLUTTER_PERIOD * value : 60000 / value)
      near(window.span, clock.sequence.span / (kind === 'afl' ? 5 : 6))
      assert.equal(window.label, kind === 'af' ? '平均周期' : '单拍')
      assert.deepEqual(beatWindow(clock.baseline), { span: base.rr, label: '单拍' })
      const target = traceHighlight(clock)
      assert.ok(sequenceActivity(clock.sequence, target.time).feature)
    }
  }
})

test('AF has no P markers, and each RR annotation spans two consecutive actual R peaks', () => {
  const clock = sequenceClock(rhythm(), 'af', 113)
  const { sequence } = clock
  const { span } = sequence
  for (const start of [-span, 0, span, 2 * span]) {
    const events = sequence.events(start, start + span)
    const qrs = events.filter((e) => e.kind === 'qrs')
    const labels = sequenceLabels(events, start, span, 980, beatWindow(clock).span, 'af')
    assert.ok(labels.every((label) => label.qrs && !label.focus))
    const intervals = rrIntervals(events, start, span, 980)
    assert.equal(intervals.length, qrs.length - 1)
    if (start === 0) assert.ok(intervals[1].ms < intervals[0].ms)
    for (const [i, interval] of intervals.entries()) {
      near(interval.ms, qrs[i + 1].time - qrs[i].time)
      near(interval.left, ((qrs[i].time - start) * 980) / span)
      near(interval.right, ((qrs[i + 1].time - start) * 980) / span)
      const activity = sequenceActivity(sequence, qrs[i + 1].time)
      near(activity.frame.rrMs!, interval.ms)
      assert.match(activity.cue, /RR/)
      assert.equal(activity.feature, i === 1)
    }
    // Omit tight gaps rather than measuring across a missing caption.
    for (const compact of rrIntervals(events, start, span, 270))
      assert.ok(intervals.some((i) => i.ms === compact.ms))
    for (let time = start; time < start + span; time += 13) {
      const activity = sequenceActivity(sequence, time)
      assert.ok(!activity.p && !activity.f)
      assert.doesNotMatch(activity.cue, /P 波|房室传导/)
    }
    const at = sequence.jump(start, 49)
    assert.ok(sequenceActivity(sequence, at).baseline)
  }
})

test('Flutter has one F per atrial cycle and the conduction feature marks the first QRS', () => {
  for (const ratio of [2, 3, 4]) {
    const clock = sequenceClock(rhythm(), 'afl', ratio)
    const { sequence } = clock
    const { span } = sequence
    const events = sequence.events(0, span)
    const labels = sequenceLabels(events, 0, span, 1000, beatWindow(clock).span, 'afl')
    assert.equal(labels.filter((l) => l.text === 'F').length, ratio * 5)
    assert.equal(labels.filter((l) => l.qrs).length, 5)
    assert.ok(labels.every((l) => !l.focus && l.text !== 'P'))
    for (const event of events) {
      const activity = sequenceActivity(sequence, event.time)
      assert.equal(activity.p, false)
      if (event.kind === 'f') {
        near(activity.frame.atrialMs, FLUTTER_PEAK)
        assert.ok(activity.f)
        assert.match(activity.cue, /F 波/)
        near(sequence.jump(event.time, 49), event.time)
      }
      if (event.kind === 'qrs') assert.equal(activity.feature, activity.frame.index === 0)
    }
  }
})

test('VT highlights all wide complexes and preserves independent P waves even on a QRS', () => {
  const clock = sequenceClock(rhythm(97), 'vt', 169)
  const { sequence } = clock
  const { span } = sequence
  const events = sequence.events(0, span)
  const bands = events.filter((e) => sequenceFocus('vt', e))
  assert.equal(bands.length, 6)
  const labels = sequenceLabels(events, 0, span, 1080, beatWindow(clock).span, 'vt')
  assert.equal(labels.filter((l) => l.text === '宽 QRS').length, bands.length)
  assert.ok(labels.some((l) => l.text === 'P'))
  for (const [index, wave] of bands.entries()) {
    assert.ok(wave.kind === 'qrs' && wave.end - wave.start >= 120)
    const activity = sequenceActivity(sequence, wave.time)
    assert.equal(activity.feature, index === 2)
    assert.match(activity.cue, /宽 QRS/)
  }
  let overlap = false
  for (let time = -span; time < 4 * span; time += 7) {
    const { cue, p, qrs } = sequenceActivity(sequence, time)
    assert.doesNotMatch(cue, /室早|早搏|未下传/)
    if (p && qrs) {
      overlap = true
      assert.match(cue, /P.*QRS/)
    }
  }
  assert.ok(overlap)
})

test('A phase jump stays highlighted when independent atrial activity coincides with VT filling', () => {
  let overlap = false
  for (const kind of kinds) {
    const clock = sequenceClock(rhythm(85), kind)
    const { sequence } = clock
    for (const wave of sequence.events(0, sequence.period)) {
      for (const [i, phase] of phases.entries()) {
        if (kind !== 'vt' && i < 2) continue
        const time = sequence.jump(wave.time, phase[3], true)
        const { phase: primary, concurrent } = sideDetail(
          clock.state(time),
          kind,
          valveState(clock, time),
        )
        const other = concurrentPhase(clock, primary, sequence.frame(time))
        if (kind !== 'vt') assert.equal(other, -1)
        assert.ok(primary === i || other === i || concurrent === i)
        if (i === 6 && primary < 2) overlap = true
      }
    }
  }
  assert.ok(overlap)
})

test('Compact scrolling labels fit each row, and samples agree across negative and wrapped time', () => {
  for (const kind of kinds) {
    const clock = sequenceClock(rhythm(83), kind)
    const { sequence } = clock
    const data = signals(clock)
    const { span } = sequence
    const start = -span * 0.74
    const events = sequence.events(start, start + span)
    for (const width of [54, 118, 320, 1060]) {
      const labels = sequenceLabels(events, start, span, width, beatWindow(clock).span, kind)
      for (const a of labels) {
        assert.ok(a.x >= a.width / 2 && a.x + a.width / 2 <= width)
        for (const b of labels)
          if (a !== b && a.qrs === b.qrs)
            assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 2)
      }
    }
    const rows = data.cache(start, span)
    for (let i = Math.ceil(start / data.step); i * data.step < start + span; i += 37) {
      const time = i * data.step
      const index = ((i % data.count) + data.count) % data.count
      const values = [...sequence.voltages(time), hemodynamics(clock, time).lv.volume]
      for (const [lead, value] of values.entries()) {
        near(rows[lead][index], value)
        near(data.read(lead, time + sequence.period), value)
      }
    }
  }
})
