import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { chamberTrace, hemodynamics, leftVolumeTrace } from '../src/hemodynamics.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { near } from './near.ts'

test('All four pressure and volume traces match the solver on the full physical clock', () => {
  const base = rhythm(83)
  for (const clock of [base, sequenceClock(base, 'af', 113), sequenceClock(base, 'complete', 47)]) {
    const period = clock.sequence?.period ?? clock.rr
    for (const chamber of ['lv', 'rv', 'la', 'ra'] as const) {
      const trace = chamberTrace(clock, chamber)
      near(trace.period, period)
      const count = Math.ceil(period)
      near(count * trace.step, period)
      for (const channel of ['pressure', 'volume'] as const) {
        const row = trace[channel]
        assert.equal(row.length, count + 1)
        assert.equal(row[0], row[count])
        for (let i = 0; i < count; i += 137)
          near(row[i], hemodynamics(clock, i * trace.step)[chamber][channel], 1e-7)
      }
      if (chamber === 'lv') assert.deepEqual(trace.volume, leftVolumeTrace(clock))
    }
  }
})

test('Trace buffers are separate from the circulation cache', () => {
  const clock = rhythm()
  const initial = hemodynamics(clock, 0).rv
  const trace = chamberTrace(clock, 'rv')
  trace.pressure[0] = trace.volume[0] = 0
  assert.deepEqual(hemodynamics(clock, 0).rv, initial)
  const next = chamberTrace(clock, 'rv')
  near(next.pressure[0], initial.pressure)
  near(next.volume[0], initial.volume)
})
