import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, freeExperiment, presets, type Example } from '../src/conduction.ts'
import { hemodynamics } from '../src/hemodynamics.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences, type SequenceKind } from '../src/sequence.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

const sinus = rhythm()
const sides = ['lv', 'rv'] as const
const atria = ['la', 'ra'] as const

test('At 75 bpm, isovolumic pressure changes bracket ejection and passive filling', () => {
  const sample = (ms: number) => hemodynamics(sinus, ms)
  for (const ventricle of sides) {
    const at = (ms: number) => sample(ms)[ventricle]
    const endDiastole = at(200)
    const endSystole = at(490)
    assert.ok(endDiastole.volume > 100 && endDiastole.volume < 160)
    assert.ok(endSystole.volume > 30 && endSystole.volume < 85)
    near(at(215).volume, endDiastole.volume)
    near(at(530).volume, endSystole.volume)
    assert.ok(at(215).pressure > 1.5 * endDiastole.pressure)
    assert.ok(at(530).pressure < endSystole.pressure / 2)
    assert.ok(at(330).volume < endDiastole.volume && at(330).volume > endSystole.volume)
    assert.ok(at(660).volume > endSystole.volume && at(660).volume < endDiastole.volume)
  }
  const samples = Array.from({ length: 800 }, (_, ms) => sample(ms))
  const left = Math.max(...samples.map((s) => s.lv.pressure))
  const right = Math.max(...samples.map((s) => s.rv.pressure))
  assert.ok(left > 90 && left < 140, 'LV peak ' + left)
  assert.ok(right > 15 && right < 30, 'RV peak ' + right)
  assert.ok(sample(190).lv.pressure > 5 && sample(190).lv.pressure < 12)
  assert.ok(sample(190).rv.pressure > 0 && sample(190).rv.pressure < 8)
})

test('Both atria contract before ejection and collect returning blood during systole', () => {
  const before = hemodynamics(sinus, 48)
  const contraction = hemodynamics(sinus, 145)
  const reservoir = hemodynamics(sinus, 560)
  for (const key of atria) {
    assert.ok(contraction[key].pressure > before[key].pressure)
    assert.ok(contraction[key].volume < before[key].volume)
    assert.ok(reservoir[key].volume > before[key].volume)
  }
  assert.ok(reservoir.la.pressure > reservoir.ra.pressure)
})

test('A closed circulation conserves volume and balances both ventricular outputs over a period', () => {
  for (const clock of [sinus, conduction(sinus, 'lbbb'), sequenceClock(sinus, 'pvc')]) {
    const period = clock.sequence?.period ?? clock.rr
    const total = (ms: number) =>
      Object.values(hemodynamics(clock, ms)).reduce((sum, chamber) => sum + chamber.volume, 0)
    const initial = total(0)
    const ejected = { lv: 0, rv: 0 }
    let previous = hemodynamics(clock, 0)
    for (let ms = 1; ms <= period; ms++) {
      near(total(ms), initial, 1e-6)
      const state = hemodynamics(clock, ms)
      for (const v of sides) ejected[v] += Math.max(0, previous[v].volume - state[v].volume)
      previous = state
    }
    assert.ok(ejected.lv > 50)
    near(ejected.lv, ejected.rv, 0.01)
  }
})

test('Branch blocks delay just the affected ventricle, a proximal delay moves both', () => {
  for (const kind of ['rbbb', 'lbbb'] as const) {
    const clock = conduction(sinus, kind)
    const baseline = hemodynamics(clock, 230)
    const during = hemodynamics(clock, 245)
    const early = kind === 'rbbb' ? 'lv' : 'rv'
    const late = kind === 'rbbb' ? 'rv' : 'lv'
    near(during[late].volume, baseline[late].volume)
    assert.ok(during[early].volume < baseline[early].volume)
  }
  const delayed = freeExperiment(sinus, {
    paths: { rightBundle: { delayMs: 80 }, leftBundle: { delayMs: 80 } },
  })
  for (const key of sides) {
    near(hemodynamics(delayed, 280)[key].volume, hemodynamics(delayed, 295)[key].volume)
    assert.ok(hemodynamics(sinus, 280)[key].volume > hemodynamics(sinus, 295)[key].volume)
    assert.ok(hemodynamics(delayed, 350)[key].volume < hemodynamics(delayed, 295)[key].volume)
  }
})

test('A dropped P wave contracts the atria without ejecting blood', () => {
  const clock = sequenceClock(sinus, 'mobitz2')
  const dropped = hemodynamics(clock, 1740)
  assert.ok(dropped.la.pressure > hemodynamics(clock, 1600).la.pressure)
  for (const key of sides) {
    for (let ms = 1750; ms <= 2400; ms += 10)
      assert.ok(hemodynamics(clock, ms)[key].volume >= dropped[key].volume - 1e-6)
  }
})

test('A short AF interval reduces filling and the following longer interval restores it', () => {
  const clock = sequenceClock(sinus, 'af')
  const qrs = clock.sequence.group(0).filter((event) => event.kind === 'qrs')
  for (const key of sides) {
    const short = hemodynamics(clock, qrs[2].start + 30)[key]
    const long = hemodynamics(clock, qrs[3].start + 30)[key]
    assert.ok(short.volume < long.volume)
  }
})

test('Reverse seeks and group changes respect the full repeat period, even with independent clocks', () => {
  for (const clock of [
    sequenceClock(rhythm(79), 'complete', 47),
    sequenceClock(sinus, 'af', 113),
    sequenceClock(sinus, 'vt', 161),
  ]) {
    const { period, span } = clock.sequence
    const t = -118.7
    const state = hemodynamics(clock, t)
    assert.notDeepEqual(state, hemodynamics(clock, t + span))
    const next = hemodynamics(clock, t + period)
    for (const key of [...atria, ...sides]) {
      near(next[key].pressure, state[key].pressure)
      near(next[key].volume, state[key].volume)
    }
    assert.deepEqual(hemodynamics(clock, t), state)
  }
})

test('All teaching clocks remain finite and continuous through the cycle seam at both rate limits', () => {
  function check(clock: Rhythm) {
    const period = clock.sequence?.period ?? clock.rr
    const first = hemodynamics(clock, 0)
    const last = hemodynamics(clock, period - 0.0001)
    for (const key of [...atria, ...sides]) {
      near(first[key].pressure, last[key].pressure, 0.01)
      near(first[key].volume, last[key].volume, 0.01)
    }
    for (let i = 0; i < 100; i++) {
      for (const { pressure, volume } of Object.values(hemodynamics(clock, (i * period) / 100))) {
        assert.ok(pressure > 0 && Number.isFinite(pressure))
        assert.ok(volume > 0 && Number.isFinite(volume))
      }
    }
  }
  for (const bpm of [60, 100]) {
    const base = rhythm(bpm)
    check(base)
    const bound = bpm === 60 ? 'min' : 'max'
    for (const id of Object.keys(presets) as Example[])
      check(conduction(base, id, presets[id][bound]))
    for (const id of Object.keys(sequences) as SequenceKind[])
      check(sequenceClock(base, id, sequences[id][bound]))
  }
})

test('Only the volume overlay requires a full-period solve, its samples retain absolute mL', () => {
  const { state } = sinus
  let calls = 0
  const clock = {
    ...sinus,
    state(ms: number) {
      calls++
      return state(ms)
    },
  }
  const data = signals(clock)
  data.cache(0, 500, false)
  assert.equal(calls, 0)
  const volume = data.cache(0, 500)[12]
  assert.ok(volume[190] > 100 && volume[190] < 160)
  assert.ok(volume[490] < 85)
  near(volume[0], volume[data.count])
  const solved = calls
  assert.ok(solved > 0)
  near(data.read(12, -0.5), (volume[0] + volume[799]) / 2)
  near(hemodynamics(clock, 213).lv.volume, volume[213])
  assert.equal(calls, solved)
})

test('Invalid times fail explicitly and returned values cannot corrupt the next seek', () => {
  for (const ms of [NaN, Infinity, -Infinity])
    assert.throws(() => hemodynamics(sinus, ms), RangeError)
  const reading = hemodynamics(sinus, 140)
  const volume = reading.rv.volume
  reading.rv.volume = 0
  near(hemodynamics(sinus, 140).rv.volume, volume)
})

test('The model refuses a corrupted mechanical input rather than publishing non-finite pressures', () => {
  const broken = { ...sinus, state: (ms: number) => ({ ...sinus.state(ms), at: NaN }) }
  assert.throws(() => hemodynamics(broken, 0), RangeError)
})
