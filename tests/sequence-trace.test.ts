import { test } from 'bun:test'
import { hemodynamics } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import { traceBoxes } from '../src/comparison.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { sampleAt, sequenceActivity, sequenceLabels, signals } from '../src/signal.ts'
import { near } from './near.ts'

test('A cross-beat caliper distinguishes a conducted QRS from a missed one at the same P offset', () => {
  const base = rhythm()
  const normal = signals(base)
  for (const kind of ['mobitz1', 'mobitz2'] as const) {
    const clock = sequenceClock(base, kind)
    const { span, events } = clock.sequence
    const data = signals(clock)
    const waves = events(0, span)
    const conducted = waves.find((e) => e.kind === 'qrs')!
    const dropped = waves.find((e) => e.dropped)!
    const later = dropped.start + conducted.time
    assert.equal(data.rr, span)
    assert.equal(normal.rr, base.rr)
    assert.ok(data.read(1, conducted.time) > 1)
    near(data.read(1, later), 0)
    near(normal.read(1, later), normal.read(1, conducted.time))
    assert.equal(sequenceActivity(clock.sequence, dropped.time).feature, true)
    assert.equal(sequenceActivity(clock.sequence, later).qrs, false)
    for (const mode of ['key', 'grid', 'single', 'list'] as const) {
      const boxes = traceBoxes(mode, 890, 290, 1, 'compare', kind)
      const lead = boxes.find((box) => box.blocked && box.lead === 1)!
      const at = (time: number) => sampleAt(lead, lead.x + (lead.w * time) / span, -span, span)
      const a = at(conducted.time)
      const b = at(later)
      near(b - a, span - clock.rr)
      near(data.read(1, a), data.read(1, conducted.time))
      near(data.read(1, b), 0)
    }
  }
})

test('Complete block keeps the escape rhythm independent of the visible five-P group', () => {
  const clock = sequenceClock(rhythm(75), 'complete', 45)
  const { sequence } = clock
  const data = signals(clock)
  const escape = 320 + 33
  // A P and the second escape QRS are present at the same instant.
  const second = escape + 60000 / 45
  const activity = sequenceActivity(sequence, second)
  assert.ok(activity.p && activity.qrs && activity.feature)
  assert.match(activity.cue, /P.*QRS/)
  const labels = sequenceLabels(sequence.events(0, sequence.span), 0, sequence.span, 300, clock.rr)
  assert.equal(labels.filter((m) => m.qrs).length, 3)
  assert.equal(labels.filter((m) => !m.qrs).length, 5)
  near(data.read(1, second), sequence.voltages(second)[1])
  assert.ok(data.read(1, second) > data.read(1, escape))

  const shifted = sequenceClock(rhythm(97), 'complete', 45)
  const trace = signals(shifted)
  assert.ok(trace.rr > shifted.sequence.span)
  assert.ok(trace.read(1, escape) > 1)
  assert.ok(Math.abs(trace.read(1, escape + shifted.sequence.span)) < 0.5)
  near(trace.read(1, escape - trace.rr), trace.read(1, escape))
})

test('Drawing pages and cursor readings match through negative scroll positions and period wraps', () => {
  for (const bpm of [90, 97]) {
    for (const kind of ['mobitz1', 'mobitz2', 'complete'] as const) {
      const clock = sequenceClock(rhythm(bpm), kind)
      const { sequence } = clock
      const data = signals(clock)
      for (const start of [-734.25, 0, sequence.span + 103, sequence.period - 247.5]) {
        const span = 2500
        const rows = data.cache(start, span)
        for (let i = Math.ceil(start / data.step); i * data.step < start + span; i += 19) {
          const time = i * data.step
          const index = ((i % data.count) + data.count) % data.count
          const values = [...sequence.voltages(time), hemodynamics(clock, time).lv.volume]
          for (const [lead, value] of values.entries()) {
            near(rows[lead][index], value)
            near(data.read(lead, time), value)
          }
        }
      }
    }
  }
})

test('A one-minute repeat fills only visible cache pages and reuses them after a wrap', () => {
  const clock = sequenceClock(rhythm(97), 'complete', 45)
  let samples = 0
  const data = signals({
    ...clock,
    sequence: {
      ...clock.sequence,
      voltages(ms) {
        samples++
        return clock.sequence.voltages(ms)
      },
    },
  })
  assert.equal(data.rr, 60000)
  data.cache(-800, 2500)
  assert.ok(samples >= 2500 && samples < 3600)
  const visible = samples
  data.cache(data.rr - 800, 2500)
  assert.equal(samples, visible)
})

test('Compact group labels preserve missed P waves and avoid overlapping neighbors', () => {
  for (const kind of ['mobitz1', 'mobitz2', 'complete'] as const) {
    const { sequence, rr } = sequenceClock(rhythm(89), kind)
    for (const width of [54, 118, 312, 1080]) {
      for (const span of [rr, sequence.span, 10000]) {
        const events = sequence.events(-225, span - 225)
        const labels = sequenceLabels(events, -225, span, width, rr)
        if (events.some((e) => e.dropped)) assert.ok(labels.some((m) => m.dropped))
        for (const mark of labels) {
          assert.ok(mark.x >= mark.width / 2 && mark.x + mark.width / 2 <= width)
          for (const other of labels) {
            if (other === mark || other.qrs !== mark.qrs) continue
            assert.ok(Math.abs(other.x - mark.x) >= (mark.width + other.width) / 2 + 2)
          }
        }
      }
    }
  }
})
