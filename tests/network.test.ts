import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { presetParameters, simulateConduction } from '../src/conduction.ts'
import { activate, type NetworkParameters } from '../src/network.ts'
import { rhythm } from '../src/rhythm.ts'
import { near } from './near.ts'

test('Node dwell, path delay and relative speed affect only the downstream branch', () => {
  const original = activate(75)
  const changed = activate(75, {
    nodeDelayMs: { bifurcation: 8, posterior: 10 },
    paths: { leftPosterior: { delayMs: 5, speed: 0.5 } },
  })
  assert.deepEqual(changed.nodes.bifurcation, { start: 166, end: 174 })
  assert.deepEqual(changed.paths.leftAnterior, { start: 174, end: 211 })
  assert.deepEqual(changed.paths.leftPosterior, { start: 179, end: 253 })
  assert.deepEqual(changed.paths.posteriorPurkinje, { start: 263, end: 301 })
  assert.equal(changed.qrsEnd, 301)
  for (const id of [
    'internodal',
    'interatrial',
    'his',
    'rightBundle',
    'rightPurkinje',
    'leftBundle',
  ] as const)
    assert.deepEqual(changed.paths[id], original.paths[id])
  assert.deepEqual(activate(75), original)
})

test('The surviving apex supplies the slow path, including both relay delays', () => {
  for (const block of ['rightBundle', 'leftBundle'] as const) {
    const { paths, nodes, qrsStart, qrsEnd } = activate(75, {
      block,
      nodeDelayMs: { his: 7, rightApex: 5, leftApex: 12, septum: 3, wall: 4 },
      paths: { septum: { speed: 2 }, crossing: { speed: 1.5 }, freeWall: { delayMs: 3 } },
    })
    const source = block === 'rightBundle' ? 222 : 215
    assert.equal(paths[block], null)
    assert.equal(qrsStart, 167)
    assert.deepEqual(paths.septum, { start: source, end: source + 6 })
    assert.deepEqual(nodes.septum, { start: source + 6, end: source + 9 })
    assert.deepEqual(paths.crossing, { start: source + 9, end: source + 29 })
    assert.equal(paths.freeWall?.start, source + 36)
    assert.equal(qrsEnd, source + 91)
  }
})

test('A fast atrial route and a short AV dwell can advance the entire QRS', () => {
  const clock = simulateConduction(rhythm(), {
    nodeDelayMs: { av: 0 },
    paths: { internodal: { speed: 2 }, interatrial: { speed: 2 } },
  })
  near(clock.fromRef(104), 57)
  near(clock.fromRef(160), 73)
  near(clock.fromRef(245), 158)
  assert.equal(clock.state(73).phase, 2)
})

test('Combined PR and bundle adjustments preserve both valve flow derivatives and ECG landmarks', () => {
  for (const bpm of [60, 75, 100]) {
    const base = rhythm(bpm)
    for (const condition of ['lbbb', 'rbbb'] as const) {
      const clock = simulateConduction(base, {
        ...presetParameters(condition, 150),
        ...presetParameters('avb', 240),
      })
      near(clock.fromRef(160), 240)
      near(clock.fromRef(300), 390)
      for (let i = 0; i <= 800; i++) near(clock.toRef(clock.fromRef(i)), i)
      for (let ms = 0; ms < clock.rr; ms += 0.5) {
        const s = clock.state(ms),
          before = clock.state(ms - 0.001),
          after = clock.state(ms + 0.001)
        assert.ok(s.rv && before.rv && after.rv)
        near(s.A, base.state(ms).A)
        near(s.iflux - s.oflux, (after.V - before.V) / 0.002, 0.0001)
        near(s.rv.iflux - s.rv.oflux, (after.rv.V - before.rv.V) / 0.002, 0.0001)
      }
    }
  }
})

test('Invalid parameters cannot silently reset a path or run into another beat', () => {
  for (const speed of [0, -1, NaN, Infinity, 0.001]) {
    assert.throws(() => activate(75, { paths: { rightBundle: { speed } } }), RangeError)
  }
  for (const delayMs of [-1, NaN, Infinity, 810]) {
    assert.throws(() => activate(75, { nodeDelayMs: { av: delayMs } }), RangeError)
    assert.throws(() => activate(75, { paths: { his: { delayMs } } }), RangeError)
  }
  for (const bad of [
    { block: 'both' },
    { nodeDelayMs: { missing: 1 } },
    { paths: { nowhere: {} } },
    { paths: { his: -99 } },
    { paths: { his: { speedMs: 1 } } },
    { nodeDelayMs: 42 },
  ])
    assert.throws(() => Reflect.apply(activate, undefined, [75, bad]), RangeError)
  const overlap: NetworkParameters = { paths: { interatrial: { delayMs: 100 } } }
  assert.throws(() => activate(75, overlap), RangeError)
  assert.throws(() => simulateConduction(rhythm(100), { nodeDelayMs: { av: 300 } }), RangeError)
})
