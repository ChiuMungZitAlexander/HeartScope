import { expect, test } from 'bun:test'
import { normalClock, conduction } from '../src/conduction.ts'
import { sequenceClock } from '../src/sequence.ts'
import { rhythm } from '../src/rhythm.ts'
import { stenosisClock } from '../src/coronary-lesson.ts'
import { initialChart, chartFor } from '../src/edition.ts'

const base = rhythm()
const normal = normalClock(base)
const block = conduction(base, 'rbbb', 140)
const slow = sequenceClock(base, 'brady', 50)
const lad = stenosisClock(base, 'lad')

test('Basic lessons use one ECG lead and a full beat or group, never a quantitative plot', () => {
  for (const clock of [normal, block, slow, lad]) {
    const state = initialChart('basic', clock)
    expect(state.layout).toBe('single')
    expect(state.plotting).toBeNull()
    expect(state.windows.single).toBe(clock.sequence ? 'group' : 'beat')
    expect(state.volume).toBe(false)
  }
})
test('Advanced opens a 12-lead overview and retains the previous teaching views for diseases', () => {
  expect(initialChart('advanced', normal).layout).toBe('grid')
  expect(initialChart('advanced', block).layout).toBe('key')
  expect(initialChart('advanced', slow).windows.single).toBe('group')
  expect(initialChart('advanced', lad).plotting).toBe('perfusion')
})
test('Each edition remembers its ECG choices without carrying stale windows or plots into a different lesson', () => {
  const saved = initialChart('advanced', normal)
  saved.layout = 'list'
  saved.windows.list = '5000'
  saved.volume = true
  saved.mode = 'scroll'
  saved.plotting = 'chamber'
  const restored = chartFor('advanced', normalClock(rhythm(80)), saved)
  expect(restored).toEqual(saved)
  expect(chartFor('advanced', slow, saved)).toEqual(initialChart('advanced', slow))
  expect(chartFor('advanced', lad, saved)).toEqual(initialChart('advanced', lad))
  expect(initialChart('basic', normal).windows.list).not.toBe('5000')
  expect(chartFor('basic', normal, undefined)).toEqual(initialChart('basic', normal))
})
