import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, freeExperiment } from '../src/conduction.ts'
import { hemodynamics, valveState, type ValveState } from '../src/hemodynamics.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { phases } from '../src/cycle.ts'
import { sideDetail } from '../src/comparison.ts'
import { near } from './near.ts'

const normal = rhythm()
const names = ['mitral', 'aortic', 'tricuspid', 'pulmonary'] as const
const cases = [
  normal,
  conduction(normal, 'rbbb'),
  conduction(normal, 'lbbb'),
  freeExperiment(rhythm(100), { nodeDelayMs: { av: 120 } }),
  sequenceClock(normal, 'mobitz2'),
  sequenceClock(normal, 'pvc'),
  sequenceClock(normal, 'af', 113),
  sequenceClock(normal, 'complete', 47),
  sequenceClock(normal, 'vt', 161),
]

test('Each signed gradient drives only its own forward valve, including between samples', () => {
  for (const clock of cases) {
    const period = clock.sequence?.period ?? clock.rr
    const opened = new Set<keyof ValveState>()
    const closed = new Set<keyof ValveState>()
    for (let time = -50.375; time < period; time += 4.5) {
      const { la, lv, ra, rv, sa, pa } = hemodynamics(clock, time)
      const expected = {
        mitral: la.pressure - lv.pressure,
        aortic: lv.pressure - sa.pressure,
        tricuspid: ra.pressure - rv.pressure,
        pulmonary: rv.pressure - pa.pressure,
      }
      const gates = valveState(clock, time)
      for (const id of names) {
        const { gradient, opening, flow, transport } = gates[id]
        near(gradient, expected[id])
        assert.ok(transport >= 0 && Number.isFinite(transport))
        if (gradient > 0) {
          opened.add(id)
          assert.ok(opening > 0 && opening <= 1 && flow > 0 && Number.isFinite(flow))
        } else {
          closed.add(id)
          assert.equal(opening, 0)
          assert.equal(flow, 0)
          assert.equal(transport, 0)
        }
      }
      assert.ok(!(gates.mitral.flow && gates.aortic.flow))
      assert.ok(!(gates.tricuspid.flow && gates.pulmonary.flow))
    }
    assert.equal(opened.size, 4)
    assert.equal(closed.size, 4)
  }
})

test('Removing every scripted aperture and flux leaves the pressure solution unchanged', () => {
  const disabled: Rhythm = {
    ...normal,
    state(ms) {
      return { ...normal.state(ms), av: 0, sl: 0, iflux: 0, oflux: 0, fi: 0, fo: 0 }
    },
  }
  for (const t of [100, 213, 315, 517, 632]) {
    assert.deepEqual(hemodynamics(disabled, t), hemodynamics(normal, t))
    assert.deepEqual(valveState(disabled, t), valveState(normal, t))
  }
})

test('Instantaneous mL/s explain the volume change at every integration step', () => {
  for (const clock of [normal, conduction(normal, 'lbbb'), sequenceClock(normal, 'af', 117)]) {
    const period = clock.sequence?.period ?? clock.rr
    const count = Math.ceil(period),
      dt = period / count
    for (let i = 0; i < count; i++) {
      const t = i * dt
      const now = hemodynamics(clock, t),
        next = hemodynamics(clock, t + dt)
      const { mitral, aortic, tricuspid, pulmonary } = valveState(clock, t)
      near(next.lv.volume - now.lv.volume, ((mitral.flow - aortic.flow) * dt) / 1000, 1e-6)
      near(next.rv.volume - now.rv.volume, ((tricuspid.flow - pulmonary.flow) * dt) / 1000, 1e-6)
    }
  }
})

test('Volume transport crosses period zero continuously, restarts on opening and reverses on seek', () => {
  const before = valveState(normal, -1)
  for (const key of ['mitral', 'tricuspid'] as const) {
    assert.ok(before[key].transport > 10)
    near(
      valveState(normal, 0)[key].transport,
      before[key].transport + before[key].flow / 1000,
      1e-6,
    )
  }
  for (const clock of [normal, sequenceClock(normal, 'pvc'), sequenceClock(normal, 'af', 113)]) {
    const period = clock.sequence?.period ?? clock.rr
    const count = Math.ceil(period),
      dt = period / count
    let previous = valveState(clock, -dt)
    for (let i = 0; i < count; i++) {
      const state = valveState(clock, i * dt)
      for (const name of names) {
        const a = previous[name],
          b = state[name]
        if (b.flow > 0) near(b.transport, a.transport + (a.flow * dt) / 1000, 1e-6)
      }
      previous = state
    }
    const t = 117.25
    const start = valveState(clock, t)
    valveState(clock, -183.9)
    assert.deepEqual(valveState(clock, t), start)
    const next = valveState(clock, t + period)
    for (const key of names) near(start[key].transport, next[key].transport)
  }
})

test('Forward opening is graded and each side can start ejection independently', () => {
  const states = Array.from({ length: 800 }, (_, t) => valveState(normal, t))
  for (const key of names) {
    assert.ok(states.some((s) => s[key].opening > 0.05 && s[key].opening < 0.95))
    assert.ok(states.some((s) => s[key].opening > 0.95))
  }
  assert.ok(states.some((s) => s.pulmonary.flow > 0 && s.aortic.flow === 0))
  const delayed = conduction(normal, 'rbbb')
  assert.ok(
    states.some((_, t) => {
      const state = valveState(delayed, t)
      return state.aortic.flow > 0 && state.pulmonary.flow === 0
    }),
  )
})

test('Mechanical stops stay inside the target phase after pauses and during rapid beats', () => {
  for (const clock of [
    sequenceClock(rhythm(60), 'mobitz1'),
    sequenceClock(rhythm(60), 'mobitz2'),
    sequenceClock(rhythm(100), 'mobitz2', 220),
    sequenceClock(normal, 'complete', 40),
    sequenceClock(normal, 'vt', 200),
  ]) {
    const seq = clock.sequence
    for (const wave of seq.events(0, seq.period)) {
      if (wave.kind !== 'qrs') continue
      for (let i = 3; i <= 6; i++) {
        const t = seq.jump(wave.time, phases[i][3], true)
        const gates = valveState(clock, t)
        const { phase, concurrent } = sideDetail(clock.state(t), clock.condition, gates)
        assert.ok(phase === i || concurrent === i, clock.condition + ' ' + t + ' ' + phases[i][1])
        if (i === 4) assert.ok(gates.aortic.flow && gates.pulmonary.flow)
        if (i === 6) assert.ok(gates.mitral.flow && gates.tricuspid.flow)
      }
    }
  }
})
