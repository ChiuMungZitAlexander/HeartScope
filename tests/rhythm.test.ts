import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { beat, phases } from '../src/cycle.ts'
import { rhythm } from '../src/rhythm.ts'
import { near } from './near.ts'

test('Unsupported rates fail at the public rhythm boundary', () => {
  for (const input of [null, 59, 101, 66.5, NaN, Infinity]) {
    // Also cover invalid arguments from untyped JS callers.
    assert.throws(() => Reflect.apply(rhythm, undefined, [input]), RangeError)
  }
})

test('Rate mapping preserves phase boundaries, anchor points and QRS width', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const { rr, fromRef, toRef, state } = rhythm(bpm)
    assert.equal(rr, 60000 / bpm)
    assert.equal(toRef(rr), 800)
    assert.equal(fromRef(800), rr)
    assert.equal(toRef(-1), 0)
    assert.equal(fromRef(900), rr)
    near(toRef(rr - 1e-13), 800)
    for (const n of [-8, -3, -1, 0, 1, 3, 8]) assert.equal(state(rr * n).t, 0)
    for (let i = 0; i < phases.length; i++) {
      const [r, , , jump] = phases[i]
      assert.equal(state(fromRef(r)).phase, i)
      assert.equal(state(fromRef(jump)).phase, i)
      near(state(fromRef(jump) - rr).t, jump)
    }
    near(fromRef(245) - fromRef(160), 85)
  }
})

test('Increasing heart rate shortens diastole more than systole', () => {
  function intervals(bpm: number) {
    const { rr, fromRef } = rhythm(bpm)
    const sys = fromRef(490) - fromRef(190),
      dia = rr - sys
    const pr = fromRef(160),
      qt = fromRef(490) - pr
    return { sys, dia, pr, qt }
  }
  let previous = intervals(60)
  for (let bpm = 61; bpm <= 100; bpm++) {
    const current = intervals(bpm)
    const { sys, dia, qt, pr } = current
    assert.ok(qt < previous.qt && pr < previous.pr)
    assert.ok(dia < previous.dia && sys < previous.sys && previous.dia - dia > previous.sys - sys)
    previous = current
  }
})

test('The rhythm clock is monotone, invertible and unchanged at 75 bpm', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const { fromRef, toRef, state } = rhythm(bpm)
    let before = 0
    for (let i = 1; i <= 8000; i++) {
      const r = i / 10,
        m = fromRef(r)
      near(toRef(m), r)
      assert.ok(m > before)
      before = m
      if (bpm === 75) {
        assert.equal(m, r)
        assert.equal(toRef(m), m)
        if (i % 10 === 0) assert.deepEqual(state(m), beat(m))
      }
    }
  }
})

test('Ventricle volume, valve positions and flows are continuous at timing knots', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const { fromRef, state } = rhythm(bpm)
    for (const r of [
      0, 48, 95, 110, 135, 150, 160, 190, 240, 245, 285, 300, 340, 450, 490, 510, 540, 560, 584,
      650, 705, 785, 800,
    ]) {
      const m = fromRef(r),
        left = state(m - 1e-6),
        right = state(m + 1e-6)
      for (const key of ['V', 'A', 'ten', 'av', 'sl'] as const) near(left[key], right[key], 1e-6)
      for (const key of ['iflux', 'oflux'] as const) near(left[key], right[key], 1e-4)
    }
  }
})

test('Inlet and outlet flows integrate to the same normalized stroke volume', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const { rr, state } = rhythm(bpm)
    // Rates are in normalized stroke excursion per physical millisecond.
    const dt = rr / 8192
    let fill = 0,
      eject = 0
    for (let i = 0; i < 8192; i++) {
      const m = (i + 0.5) * dt,
        s = state(m)
      assert.ok(!(s.av && s.sl))
      if (!s.av) assert.equal(s.iflux, 0)
      if (!s.sl) assert.equal(s.oflux, 0)
      if (s.phase === 3 || s.phase === 5) {
        assert.ok(!s.av && !s.sl)
        assert.equal(s.V, s.phase === 3 ? 1 : 0)
      }
      if (i % 32 === 0) {
        const vDot = (state(m + 0.001).V - state(m - 0.001).V) / 0.002
        near(vDot, s.iflux - s.oflux, 0.0001)
      }
      fill += s.iflux * dt
      eject += s.oflux * dt
    }
    near(fill, 1, 0.00005)
    near(eject, 1, 0.00005)
  }
})
