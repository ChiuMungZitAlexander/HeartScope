import { test } from 'bun:test'
import { sideDetail } from '../src/comparison.ts'
import { valveState } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import {
  conduction,
  freeExperiment,
  normalClock,
  presets,
  type Example,
} from '../src/conduction.ts'
import { stenosisClock } from '../src/coronary-lesson.ts'
import { phases } from '../src/cycle.ts'
import { plainExample, plainMoment, plainPhases } from '../src/plain.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences, type SequenceKind } from '../src/sequence.ts'
import { arteries, territories } from '../src/territories.ts'

const base = rhythm()
const normal = normalClock(base)

test('Simple mode has short, distinct stops in the original phase order', () => {
  assert.equal(plainPhases.length, phases.length)
  assert.equal(new Set(plainPhases).size, phases.length)
  for (const name of plainPhases) assert.ok(name.length > 0 && name.length <= 4)
  assert.match(plainMoment(normal, 0, 6).body, /心房/)
  assert.match(plainMoment(normal, 1, 6).body, /流入心室/)
  assert.match(plainMoment(normal, 2).body, /电信号/)
  assert.match(plainMoment(normal, 3).body, /压力/)
  assert.match(plainMoment(normal, 4).body, /右心室.*肺/)
  assert.match(plainMoment(normal, 4).body, /左心室.*全身/)
  assert.match(plainMoment(normal, 5).body, /放松/)
  assert.match(plainMoment(normal, 6).body, /心房.*心室/)
})

test('Transitions and a pause never imply that both ventricles are pumping together', () => {
  const clock = conduction(base, 'lbbb')
  for (const [phase, other] of [
    [3, 6],
    [4, 3],
    [4, 6],
    [5, 4],
    [6, 5],
    [6, -1],
  ]) {
    const { body } = plainMoment(clock, phase, other)
    assert.match(body, /另一侧/)
    assert.ok(body.length <= 42)
  }
  assert.match(plainMoment(clock, -1).body, /等待/)
  assert.match(plainMoment(clock, 2).body, /右心室.*左心室/)
  assert.match(plainMoment(conduction(base, 'rbbb'), 2).body, /左心室.*右心室/)
  for (const id of ['af', 'afl'] as const) {
    const sample = sequenceClock(base, id)
    for (const phase of [0, 1, 6]) assert.doesNotMatch(plainMoment(sample, phase).body, /心房收缩/)
  }
})

test('Each lesson and the lab have plain-language guidance that fits the compact view', () => {
  const clocks = [
    normal,
    freeExperiment(base, { block: 'rightBundle' }),
    ...(Object.keys(presets) as Example[]).map((id) => conduction(base, id)),
    ...(Object.keys(sequences) as SequenceKind[]).map((id) => sequenceClock(base, id)),
    ...arteries.flatMap((id) =>
      [0, 50, 80, 100].map((percent) => stenosisClock(base, id, percent)),
    ),
  ]
  for (const clock of clocks) {
    const { title, body, hint } = plainExample(clock)
    assert.ok(title.length > 0 && title.length <= 10, title)
    assert.ok(body.length > 0 && body.length <= 45, body)
    assert.ok(hint.length > 0 && hint.length <= 32, hint)
    assert.doesNotMatch(title + body + hint, /QRS|PR|RR|bpm|mmHg|mL|mV|去极化|复极|逸搏/)
    for (let phase = -1; phase < phases.length; phase++) {
      const moment = plainMoment(clock, phase)
      assert.ok(moment.title.length > 0 && moment.title.length <= 10, moment.title)
      assert.ok(moment.body.length > 0 && moment.body.length <= 42, moment.body)
    }
  }
  assert.match(plainExample(clocks[1]).title, /实验/)
})

test('Supply text follows the actual deficit and clears the warning after release', () => {
  for (const id of arteries) {
    const unrestricted = plainExample(stenosisClock(base, id, 0))
    const adequate = plainExample(stenosisClock(base, id, 50))
    const deficit = plainExample(stenosisClock(base, id, 80))
    const closed = plainExample(stenosisClock(base, id, 100))
    assert.match(unrestricted.body, /恢复|正常/)
    assert.match(adequate.body, /满足/)
    assert.match(deficit.body, /不足|不够/)
    assert.match(closed.body, /停止|不再|无法/)
    for (const lesson of [unrestricted, adequate, deficit, closed]) {
      assert.ok((lesson.title + lesson.body).includes(territories[id].name))
    }
  }
})

test('The introductory text names the ventricle that moved first, using the current valve state', () => {
  for (const [ms, source, other] of [
    [193, '左心室', '右心室'],
    [223, '右心室', '左心室'],
    [475, '左心室', '右心室'],
    [540, '右心室', '左心室'],
  ] as const) {
    const { phase, concurrent, leading } = sideDetail(
      base.state(ms),
      base.condition,
      valveState(base, ms),
    )
    const copy = plainMoment(base, phase, concurrent, leading)
    assert.ok(copy.title.startsWith(source))
    assert.ok(copy.body.includes(other))
  }
})
