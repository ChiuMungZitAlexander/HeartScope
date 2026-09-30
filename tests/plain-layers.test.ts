import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { Quaternion } from 'three'
import type { LayerOptions, Project } from '../src/anatomy.ts'
import { plainLayers } from '../src/layers.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { annotate } from '../src/view.ts'

const advanced: LayerOptions = {
  wall: false,
  cavity: false,
  vessels: false,
  coronary: false,
  valves: false,
  electric: false,
  motion: false,
  blood: false,
  labels: true,
  opacity: 0,
  artery: 'rca',
}

test('Plain anatomy ignores advanced layer filters and follows the current lesion only', () => {
  const original = { ...advanced }
  const normal = plainLayers(advanced, null)
  assert.equal(normal.artery, null)
  assert.equal(normal.coronary, false)
  assert.ok(normal.opacity > 0 && normal.opacity < 1)
  assert.ok(normal.wall && normal.cavity && normal.vessels && normal.valves)
  assert.ok(normal.electric && normal.motion && normal.blood && normal.labels)
  const lesion = plainLayers({ ...advanced, labels: false }, 'lcx')
  assert.ok(lesion.coronary)
  assert.equal(lesion.artery, 'lcx')
  assert.equal(lesion.labels, false)
  assert.deepEqual(advanced, original)
})

// Record actual canvas text and hit targets with a head-on projection.
function surface(w: number, h: number) {
  const words = new Map<string, [number, number]>()
  const noop = () => {}
  const context = {
    setTransform: noop,
    clearRect: () => words.clear(),
    beginPath: noop,
    save: noop,
    restore: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    fillText: (name: string, x: number, y: number) => words.set(name, [x, y]),
  }
  const heart = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    clientWidth: w,
    clientHeight: h,
    getContext: () => context,
  }) as unknown as HTMLCanvasElement
  let target: unknown
  const render = annotate(
    heart,
    (ms, site) => (target = [ms, site]),
    heart,
    (artery) => (target = artery),
  )
  function draw(options: LayerOptions, paired: boolean, clock: Rhythm, time = 0) {
    const unit = Math.min(w / 1140, h / 1078)
    const project: Project = ([x, y]) => [w / 2 + (x - 700) * unit, h / 2 + (y - 550) * unit, 0]
    render(project, options, { q: new Quaternion(), dx: 0, dy: 0, zoom: 1 }, paired, clock, time)
    return [...words.keys()].sort()
  }
  function click(name: string) {
    const [clientX, clientY] = words.get(name)!
    target = undefined
    for (const type of ['pointerdown', 'pointerup'])
      heart.dispatchEvent(
        Object.assign(new Event(type), { clientX, clientY, isPrimary: true, button: 0 }),
      )
    return target
  }
  return { draw, click }
}

const chambers = ['右心房', '左心房', '右心室', '左心室'].sort()
test('Plain labels use four Chinese chamber names in single, paired and phone views', () => {
  const opts = plainLayers(advanced, null)
  const clock = rhythm()
  const { draw, click } = surface(650, 420)
  for (const paired of [true, false]) {
    assert.deepEqual(draw(opts, paired, clock), chambers)
    assert.deepEqual(click('右心室'), [
      clock.activation.paths.rightPurkinje!.start +
        (clock.activation.paths.rightPurkinje!.end - clock.activation.paths.rightPurkinje!.start) /
          4,
      undefined,
    ])
    assert.deepEqual(
      draw(plainLayers(advanced, 'rca'), paired, clock),
      ['右冠', '前降支', '回旋支'].sort(),
    )
    assert.equal(click('回旋支'), 'lcx')
  }
  assert.deepEqual(draw({ ...opts, labels: false }, true, clock), [])
  assert.ok(draw({ ...opts, plain: false }, false, clock).includes('SA'))
  assert.ok(draw({ ...opts, plain: false }, true, clock).includes('RBB'))
  assert.deepEqual(surface(160, 130).draw(opts, true, clock), chambers)
})

test('A plain chamber label during a dropped beat links to an actual ventricular event', () => {
  const { draw, click } = surface(560, 400)
  const clock = sequenceClock(rhythm(), 'mobitz2')
  const dropped = clock.sequence.span - clock.rr + 56
  const options = plainLayers(advanced, null)
  assert.deepEqual(draw(options, true, clock, dropped), chambers)
  const action = click('左心室')
  draw(options, true, clock, clock.sequence.span + 56)
  assert.deepEqual(action, click('左心室'))
})
