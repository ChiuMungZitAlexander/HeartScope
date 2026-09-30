import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { makeFlow } from '../src/flow.ts'
import { valveState, type ValveState } from '../src/hemodynamics.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { assertShaderMesh, point } from './three.ts'
import { near } from './near.ts'

const valves = {
  mitral: '二尖瓣',
  tricuspid: '三尖瓣',
  aortic: '主动脉瓣',
  pulmonary: '肺动脉瓣',
} as const
const closed = { gradient: -1, flow: 0, opening: 0, transport: 0 }
const idle = { mitral: closed, tricuspid: closed, aortic: closed, pulmonary: closed }
const rest = { k: 0, ten: 0, early: 0, A: 0 }

function setup() {
  const layer = makeFlow(T, new T.Group(), point)
  const marks = layer.blood.children[0]
  assertShaderMesh(marks)
  const g = marks.geometry
  // The four corners of a dot share one center before billboard projection.
  function heads() {
    const centers = new Map<string, { p: T.Vector3; alpha: number }>()
    const { position, glyph } = g.attributes
    for (const vertex of g.index!.array.subarray(0, g.drawRange.count)) {
      if (glyph.getZ(vertex) >= 0) continue
      const p = new T.Vector3().fromBufferAttribute(position, vertex)
      centers.set(p.toArray().join(','), { p, alpha: glyph.getW(vertex) })
    }
    return [...centers.values()]
  }
  function draw(state: ValveState) {
    layer.update(rest, point, state)
    return heads()
  }
  return { layer, draw, marks }
}

test('All four apertures and particle sides follow the selected valve even with a frozen heart', () => {
  const { layer, draw, marks } = setup()
  for (const id of Object.keys(valves) as (keyof ValveState)[]) {
    const dots = draw({ ...idle, [id]: { gradient: 1, flow: 150, opening: 0.7, transport: 8 } })
    const right = id === 'tricuspid' || id === 'pulmonary'
    assert.ok(dots.length > 0)
    assert.ok(dots.every((dot) => Math.sign(dot.alpha) === (right ? 1 : -1)))
    for (const valve of layer.valves.children) {
      assertShaderMesh(valve)
      near(valve.material.uniforms.aperture.value, valve.name === valves[id] ? 0.7 : 0)
    }
    assert.deepEqual(draw(idle), [])
    assert.equal(marks.visible, false)
    assert.equal(marks.geometry.drawRange.count, 0)
  }
})

test('Each 5 mL increment takes one head through each valve, counting both pulmonary branches together', () => {
  const { layer, draw } = setup()
  for (const id of Object.keys(valves) as (keyof ValveState)[]) {
    const valve = layer.valves.getObjectByName(valves[id])!
    const sample = (transport: number) => {
      const dots = draw({ ...idle, [id]: { gradient: 3, flow: 300, opening: 1, transport } })
      const axis = new T.Vector3(0, 0, 1).applyQuaternion(valve.quaternion)
      return dots.map(({ p }) => p.sub(valve.position).dot(axis))
    }
    for (let amount = 2.5; amount < 105; amount += 5) {
      const crossings = sample(amount).filter((z) => Math.abs(z) < 0.001)
      assert.equal(crossings.length, 1, id + ' at ' + amount + ' mL')
      assert.ok(sample(amount - 0.2).some((z) => z < 0 && z > -6))
      assert.ok(sample(amount + 0.2).some((z) => z > 0 && z < 6))
    }
  }
})

test('Instantaneous flow controls intensity while cumulative volume fixes the position on seek', () => {
  const { layer, draw } = setup()
  // At 12.15 mL a head is just entering the faded upstream part of the path.
  const sample = (flow: number, transport = 12.15) =>
    draw({ ...idle, aortic: { gradient: 2, opening: 0.8, flow, transport } })
  const low = sample(60)
  const high = sample(420)
  const peak = (dots: typeof low) => Math.max(...dots.map(({ alpha }) => Math.abs(alpha)))
  assert.ok(peak(high) > peak(low))
  assert.deepEqual(
    low.map(({ p }) => p),
    high.map(({ p }) => p),
  )
  assert.notDeepEqual(sample(420, 18), high)
  assert.deepEqual(sample(420), high)
  layer.blood.visible = false
  assert.deepEqual(sample(420), [])
  layer.valves.visible = false
  layer.blood.visible = true
  assert.deepEqual(sample(420), high)
})

test('Markers move through cycle zero and retrace both regular and irregular clocks on reverse seeks', () => {
  const { draw } = setup()
  const normal = rhythm()
  for (const clock of [
    normal,
    sequenceClock(normal, 'af', 113),
    sequenceClock(normal, 'complete', 47),
  ]) {
    const period = clock.sequence?.period ?? clock.rr
    const sample = (ms: number) => draw(valveState(clock, ms))
    const before = sample(-0.01)
    const after = sample(0.01)
    assert.ok(before.length > 0)
    assert.equal(before.length, after.length)
    const displacement = before[0].p.distanceTo(after[0].p)
    assert.ok(displacement > 0 && displacement < 1)
    sample(315)
    assert.deepEqual(sample(-0.01), before)
    assert.deepEqual(sample(period - 0.01), before)
  }
})
