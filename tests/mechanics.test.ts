import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { beat, deform, withRightDelay } from '../src/cycle.ts'
import { rhythm } from '../src/rhythm.ts'
import { conduction } from '../src/conduction.ts'
import { valveState } from '../src/hemodynamics.ts'
import { makeFlow } from '../src/flow.ts'
import { near } from './near.ts'
import { assertShaderMesh, point } from './three.ts'

test('Delayed wall motion preserves the atrial and left ventricular reference geometry', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const clock = rhythm(bpm)
    const rv = (ms: number) => withRightDelay(clock.state(ms), clock).rv
    const dt = clock.rr / 4096
    let fill = 0,
      eject = 0
    for (let i = 0; i < 4096; i++) {
      const ms = i * dt,
        normal = clock.state(ms)
      const s = withRightDelay(normal, clock)
      const r = s.rv
      assert.equal(r.A, normal.A)
      assert.equal(r.at, normal.at)
      assert.equal(s.V, normal.V)
      assert.ok(!(r.av && r.sl))
      if (!r.av) assert.equal(r.iflux, 0)
      if (!r.sl) assert.equal(r.oflux, 0)
      if (r.phase === 3 || r.phase === 5) {
        assert.equal(r.V, r.phase === 3 ? 1 : 0)
        assert.equal(r.av + r.sl, 0)
      }
      fill += r.iflux * dt
      eject += r.oflux * dt
      if (i % 32 === 0) {
        const derivative = (rv(ms + 0.001).V - rv(ms - 0.001).V) / 0.002
        near(derivative, r.iflux - r.oflux, 0.0001)
      }
    }
    near(fill, 1, 0.00005)
    near(eject, 1, 0.00005)
  }
})

test('The right ventricle lags by 30 real milliseconds at every rate and rejoins smoothly', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const clock = rhythm(bpm)
    const rv = (ms: number) => withRightDelay(clock.state(ms), clock).rv
    for (const ref of [190, 240, 490, 560]) near(rv(clock.fromRef(ref) + 30).t, ref)
    for (const key of ['V', 'av', 'sl', 'ten', 'iflux', 'oflux'] as const)
      near(rv(-1e-6)[key], rv(1e-6)[key], 1e-6)
  }
})

test('Valve opening, particle direction and deformation follow the relevant chamber', () => {
  const clock = conduction(rhythm(), 'rbbb')
  const flow = makeFlow(THREE, new THREE.Group(), point)
  const marks = flow.blood.children[0]
  assertShaderMesh(marks)
  const g = marks.geometry
  assert.ok(g.index)
  // RBBB separates left and right pressure crossings at both ejection and filling.
  // Shader opacity is positive on the right and negative on the left.
  const phases = [
    [200, [1]],
    [226, []],
    [240, [-1]],
    [265, [-1, 1]],
    [300, [-1, 1]],
    [490, [1]],
    [523, []],
    [555, [-1]],
    [620, [-1, 1]],
  ] as const
  for (const [t, expected] of phases) {
    const normal = beat(t),
      s = withRightDelay(normal)
    assert.deepEqual(s, withRightDelay(normal, rhythm(75)))
    const move = (x: number, y: number, z: number, type = 0) => point(...deform(x, y, z, type, s))
    const state = valveState(clock, t)
    flow.update(s, move, state)
    const aperture: Record<string, number> = {
      三尖瓣: state.tricuspid.opening,
      肺动脉瓣: state.pulmonary.opening,
      二尖瓣: state.mitral.opening,
      主动脉瓣: state.aortic.opening,
    }
    for (const valve of flow.valves.children) {
      assertShaderMesh(valve)
      assert.equal(valve.material.uniforms.aperture.value, aperture[valve.name])
    }
    const sides = new Set<number>()
    for (const index of g.index.array.subarray(0, g.drawRange.count))
      sides.add(Math.sign(g.attributes.glyph.getW(index)))
    assert.deepEqual(sides, new Set<number>(expected))
    for (const [x, y, type, side] of [
      [500, 715, 1, s.rv],
      [810, 730, 2, normal],
      [475, 750, 0, s.rv],
      [859, 746, 0, normal],
    ] as const) {
      const v = deform(x, y, 33, type, s)
      deform(x, y, 33, type, side).forEach((n, i) => near(v[i], n))
    }
  }
})
