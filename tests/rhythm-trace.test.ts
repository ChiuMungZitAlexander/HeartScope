import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { traceHighlight } from '../src/comparison.ts'
import { LEADS, NORMAL_END, PVC_QRS_MS, QRS_START, voltages } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { sequenceActivity, sequenceFocus, sequenceLabels, signals } from '../src/signal.ts'
import { near } from './near.ts'

test('Low atrial P′ changes the inferior leads but leaves conducted QRS and T unchanged', () => {
  const p = voltages(49, 'pac')
  for (const lead of [1, 2, 5]) assert.ok(p[lead] < 0 && voltages(49)[lead] > 0)
  for (let ms = 0; ms < 104; ms++) assert.ok(voltages(ms, 'pac')[1] >= p[1])
  for (let ms = 104; ms < 800; ms++) assert.deepEqual(voltages(ms, 'pac'), voltages(ms))
})

test('The right ventricular template is P-free with opposite QRS and T polarity', () => {
  for (let ms = 0; ms <= QRS_START; ms++) assert.ok(voltages(ms, 'pvc').every((v) => v === 0))
  const qrs = voltages(193, 'pvc')
  const t = voltages(412, 'pvc')
  assert.ok(qrs[1] > 1 && qrs[6] < -1 && qrs[11] > 1)
  for (let ms = QRS_START; ms < NORMAL_END; ms++) assert.ok(voltages(ms, 'pvc')[1] <= qrs[1])
  for (const lead of [1, 2, 5, 6, 11]) assert.ok(qrs[lead] * t[lead] < 0)
})

test('Both ectopic templates preserve limb identities and join the baseline smoothly', () => {
  for (const kind of ['pac', 'pvc'] as const) {
    for (let ms = 0; ms < 800; ms++) {
      const v = voltages(ms, kind)
      assert.equal(v.length, LEADS.length)
      assert.ok(v.every(Number.isFinite))
      near(v[2], v[1] - v[0])
      near(v[3] + v[4] + v[5], 0)
    }
    for (const ms of [0, 104, QRS_START, NORMAL_END, 512]) {
      for (const side of [-1, 1]) for (const mv of voltages(ms + side * 1e-5, kind)) near(mv, 0)
    }
  }
})

test('Only P′ or the wide QRS owns the ectopic band, label and feature button', () => {
  for (const kind of ['pac', 'pvc'] as const) {
    const clock = sequenceClock(rhythm(), kind)
    const { sequence, rr } = clock
    const { span } = sequence
    const target = traceHighlight(clock)
    const events = sequence.events(0, span)
    const focus = events.filter((e) => sequenceFocus(kind, e))
    assert.equal(focus.length, 1)
    const [wave] = focus
    assert.equal(wave.kind, kind === 'pac' ? 'p' : 'qrs')
    near(wave.end - wave.start, kind === 'pac' ? 104 : PVC_QRS_MS)
    near(wave.time, target.time)
    const data = signals(clock)
    for (const origin of [-span, 0, span]) {
      const at = origin + wave.time
      const active = sequenceActivity(sequence, at)
      assert.equal(active.feature, true)
      assert.equal(sequenceActivity(sequence, origin + wave.start).feature, true)
      assert.equal(sequenceActivity(sequence, origin + wave.end).feature, false)
      assert.match(active.cue, kind === 'pac' ? /P′/ : /室早 QRS/)
      const expected = voltages(kind === 'pac' ? 49 : 193, kind)
      for (const [lead, mv] of expected.entries()) near(data.read(lead, at), mv)
    }
    for (const width of [54, 100, 250, 1100]) {
      const labels = sequenceLabels(events, 0, span, width, rr, kind)
      assert.equal(labels.find((l) => l.focus)?.text, kind === 'pac' ? 'P′' : '室早')
      assert.ok(!labels.some((l) => l.dropped))
      for (const a of labels) {
        assert.ok(a.x >= a.width / 2 && a.x + a.width / 2 <= width)
        for (const b of labels)
          if (a !== b && a.qrs === b.qrs)
            assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 2)
      }
    }
  }
})

test('P′ on a T wave and sinus P on a PVC activate both controls and sum the two voltages', () => {
  for (const kind of ['pac', 'pvc'] as const) {
    const pac = kind === 'pac'
    const clock = sequenceClock(rhythm(100), kind, pac ? 60 : 72)
    const { time } = traceHighlight(clock)
    const { cue, frame, p, t, qrs, feature } = sequenceActivity(clock.sequence, time)
    assert.ok(p && feature)
    assert.equal(t, pac)
    assert.equal(qrs, !pac)
    assert.match(cue, pac ? /P′.*T/ : /P.*室早 QRS/)
    assert.doesNotMatch(cue, /未下传|阻滞/)
    const a = voltages(frame.atrialMs, pac ? 'pac' : 'normal')
    const v = voltages(frame.ventricularRef, pac ? 'normal' : 'pvc')
    const data = signals(clock)
    for (const [lead, mv] of v.entries()) near(data.read(lead, time), a[lead] + mv)
  }
})

test('Sinus rate examples mark only the second QRS in each group and use their own RR', () => {
  for (const kind of ['tachy', 'brady'] as const) {
    const clock = sequenceClock(rhythm(73), kind, kind === 'tachy' ? 147 : 53)
    const { sequence, rr } = clock
    const target = traceHighlight(clock)
    const data = signals(clock)
    near(data.rr, 60000 / sequence.value)
    assert.notEqual(data.rr, rr)
    for (const origin of [-sequence.span, 0, sequence.span]) {
      const events = sequence.events(origin, origin + sequence.span)
      assert.ok(!events.some((e) => sequenceFocus(kind, e)))
      const beats = events.filter((e) => e.kind === 'qrs')
      near(beats[1].time - beats[0].time, data.rr)
      near(beats[1].time, origin + target.time)
      for (const [index, beat] of beats.entries()) {
        assert.equal(sequenceActivity(sequence, beat.time).feature, index === 1)
        near(data.read(1, beat.time), voltages(193)[1])
      }
    }
  }
})
