import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { conduction } from '../src/conduction.ts'
import { deform } from '../src/cycle.ts'
import { electricalLayers, LEFT_BLOCK_SITE, makeElectric } from '../src/electric.ts'
import { BUNDLE_END, NORMAL_END } from '../src/leads.ts'
import { activate } from '../src/network.ts'
import { rhythm } from '../src/rhythm.ts'
import { near } from './near.ts'
import { assertShaderMesh, point } from './three.ts'

function stripMesh(root: T.Object3D) {
  const fibers = root.getObjectByName('心房传播、希氏束与浦肯野纤维')
  assertShaderMesh(fibers)
  return fibers
}

function arrivals(root: T.Object3D, x: number, y: number, z: number) {
  const { position, lineData } = stripMesh(root).geometry.attributes
  const times: number[] = []
  const p = point(x, y, z)
  for (let i = 0; i < lineData.count; i += 2) {
    if (position.getX(i) === p.x && position.getY(i) === p.y && position.getZ(i) === p.z)
      times.push(lineData.getY(i))
  }
  return times
}

test('LBBB interrupts both left fascicles and sends the slow front toward the LV lateral wall', () => {
  const { electric } = makeElectric(T, new T.Group(), point, 'lbbb')
  const fibers = electric.getObjectByName('心房传播、希氏束与浦肯野纤维')
  assertShaderMesh(fibers)
  const { position, lineData } = fibers.geometry.attributes
  let lastFast = 0,
    lastSlow = 0,
    fronts = 0,
    silent = 0
  for (let i = 0; i < lineData.count; i += 2) {
    const t = lineData.getY(i),
      start = lineData.getZ(i) === 0,
      style = lineData.getW(i)
    const x = position.getX(i) + 700
    if (style === 3) {
      if (start) {
        fronts++
        assert.ok(x < 690 && t >= 215 && t < NORMAL_END)
      } else {
        assert.ok(t > lineData.getY(i - 2))
        assert.ok(position.getX(i) > position.getX(i - 2))
      }
      if (t >= 295) assert.ok(x > 930)
      lastSlow = Math.max(lastSlow, t)
    } else if (style === 2) {
      if (start) silent++
      assert.equal(t, -1)
      assert.ok(x > LEFT_BLOCK_SITE[0])
    } else {
      if (t > 162) assert.ok(x < 725)
      lastFast = Math.max(lastFast, t)
    }
  }
  assert.ok(fronts >= 3)
  assert.equal(silent, 11)
  assert.equal(lastFast, NORMAL_END)
  assert.equal(lastSlow, BUNDLE_END)
})

test('Switching examples reuses geometry and keeps only the selected route visible', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const visible = () => root.children.filter((m) => m.visible)
  draw('normal', true, 0, point)
  const normal = visible()[0]
  for (let i = 0; i < 4; i++) {
    draw('rbbb', true, 265, point)
    assert.ok(visible()[0].getObjectByName('右束支阻滞'))
    draw('lbbb', true, 258, point)
    assert.equal(visible().length, 1)
    assert.ok(visible()[0].getObjectByName('左束支阻滞'))
    draw('avb', true, 116, point)
    assert.deepEqual(visible(), [normal])
    const av = normal.getObjectByName('房室结')
    assertShaderMesh(av)
    assert.equal(av.material.uniforms.power.value, 1)
    assert.ok(!normal.children.some((m) => m.name.includes('阻滞')))
    draw('lbbb', false, 0, point)
    assert.equal(visible().length, 0)
  }
  assert.equal(root.children.length, 3)
})

test('LBBB wave time follows the adjusted electrical clock while the marker follows the wall', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  for (const bpm of [60, 75, 100]) {
    for (const duration of [120, 150, 160]) {
      const clock = conduction(rhythm(bpm), 'lbbb', duration)
      const state = clock.state(clock.end)
      const move = (x: number, y: number, z: number) => point(...deform(x, y, z, 0, state))
      draw('lbbb', true, clock.toRef(clock.end), move)
      const marker = root.getObjectByName('左束支阻滞')
      assert.ok(marker)
      assert.deepEqual(marker.position, move(...LEFT_BLOCK_SITE))
      const fibers = root.getObjectByName('心房传播、希氏束与浦肯野纤维')
      assertShaderMesh(fibers)
      assert.ok(Math.abs(fibers.material.uniforms.ms.value - BUNDLE_END) < 1e-8)
    }
  }
})

test('AV delay retimes the shared geometry once and keeps the node lit up to His activation', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const base = rhythm(100)
  const delayed = conduction(base, 'avb', 250).activation
  draw('normal', true, 175, point)
  const fibers = stripMesh(root)
  const data = fibers.geometry.attributes.lineData
  assert.ok(data instanceof T.BufferAttribute)
  const reference = data.array.slice()
  const av = root.getObjectByName('房室结')
  const sa = root.getObjectByName('窦房结')
  assertShaderMesh(av)
  assertShaderMesh(sa)
  assert.equal(av.material.uniforms.power.value, 0)

  draw('avb', true, 175, point, delayed)
  assert.equal(stripMesh(root), fibers)
  assert.equal(av.material.uniforms.power.value, 1)
  const version = data.version
  assert.ok(delayed.paths.his)
  for (let i = 0; i < data.count; i++) {
    const ref = reference[4 * i + 1]
    if (ref === 126) near(data.getY(i), delayed.paths.his.start, 0.0001)
    if (ref >= 160) near(data.getY(i), ref + 90, 0.0001)
  }
  draw('avb', true, delayed.rr - 5, point, delayed)
  assert.equal(sa.material.uniforms.power.value, 0.5)
  assert.equal(av.material.uniforms.power.value, 0)
  assert.equal(data.version, version)
  draw('normal', true, 175, point, base.activation)
  assert.ok(data.version > version)
  assert.equal(av.material.uniforms.power.value, 0)
  draw('normal', true, 175, point)
  assert.deepEqual(data.array, reference)
})

test('The left trunk forks at one instant and both arbors follow their own branch clocks', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const activation = activate(75, {
    paths: {
      leftBundle: { speed: 6 / 11 },
      leftAnterior: { speed: 37 / 28 },
      leftPosterior: { speed: 37 / 41 },
      leftPurkinje: { speed: 42 / 43 },
      posteriorPurkinje: { speed: 38 / 33 },
    },
  })
  draw('normal', true, 175, point, activation)
  assert.deepEqual(arrivals(root, 667, 591, 27), [171, 171])
  assert.deepEqual(arrivals(root, 762, 907, 0), [199, 199, 199, 199])
  assert.deepEqual(arrivals(root, 790, 820, -106), [212, 212, 212, 212])
  assert.deepEqual(arrivals(root, 929, 671, 28), [242])
  assert.deepEqual(arrivals(root, 749, 632, -163), [245])
})

test('Atrial arrival, AV dwell, His transit and right ventricular propagation vary independently', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const activation = activate(75, {
    nodeDelayMs: { av: 60, rightApex: 4 },
    paths: {
      internodal: { delayMs: 12 },
      interatrial: { speed: 2 },
      his: { speed: 2 },
      rightBundle: { speed: 43 / 35 },
      rightPurkinje: { speed: 2 },
    },
  })
  draw('normal', true, 80, point, activation)
  const av = root.getObjectByName('房室结')
  assertShaderMesh(av)
  assert.equal(av.material.uniforms.power.value, 0)
  draw('normal', true, 145, point, activation)
  assert.equal(av.material.uniforms.power.value, 1)
  draw('normal', true, 167, point, activation)
  assert.equal(av.material.uniforms.power.value, 0)
  assert.deepEqual(arrivals(root, 856, 452, 137), [47])
  assert.deepEqual(arrivals(root, 609, 516, -57), [90, 150])
  assert.deepEqual(arrivals(root, 632, 530, -12), [158.5])
  assert.deepEqual(arrivals(root, 582, 868, 27), [202, 206, 206, 206])
  assert.deepEqual(arrivals(root, 423, 680, 75), [227])
})

test('Each slow front crosses the septal boundary before reaching its adjusted QRS endpoint', () => {
  for (const condition of ['rbbb', 'lbbb'] as const) {
    const root = new T.Group()
    const draw = electricalLayers(T, root, point)
    for (const duration of [120, 160]) {
      const clock = conduction(rhythm(60), condition, duration)
      const { activation } = clock
      const { crossing, freeWall } = activation.paths
      assert.ok(crossing && freeWall)
      draw(condition, true, clock.end, point, activation)
      const fibers = stripMesh(root)
      assert.equal(fibers.material.uniforms.ms.value, clock.end)
      const data = fibers.geometry.attributes.lineData
      let first = Infinity,
        last = 0,
        transitions = 0
      for (let i = 0; i < data.count; i += 2) {
        const t = data.getY(i)
        assert.equal(t, data.getY(i + 1))
        if (data.getW(i) === 2) assert.equal(t, -1)
        if (data.getW(i) !== 3) continue
        if (data.getZ(i) !== 0) assert.ok(t > data.getY(i - 2))
        if (Math.abs(t - crossing.end) < 0.0001) transitions++
        first = Math.min(first, t)
        last = Math.max(last, t)
      }
      assert.equal(transitions, 4)
      near(first, crossing.start, 0.0001)
      near(last, freeWall.end, 0.0001)
      near(last, clock.end, 0.0001)
    }
  }
})

test('A delayed His relay holds even the short segment before a block', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const activation = activate(75, { block: 'rightBundle', nodeDelayMs: { his: 30 } })
  draw('rbbb', true, 190, point, activation)
  assert.deepEqual(arrivals(root, 636, 622, 14), [197])
  assert.deepEqual(arrivals(root, 631, 573, 28), [160, 190, 190])
})

test('Waiting on the surviving bundle leaves the blocked stub on the His clock', () => {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  const activation = activate(75, {
    block: 'rightBundle',
    nodeDelayMs: { his: 30 },
    paths: { leftBundle: { delayMs: 25 } },
  })
  draw('rbbb', true, 215, point, activation)
  assert.equal(activation.qrsStart, 215)
  assert.deepEqual(arrivals(root, 636, 622, 14), [197])
  assert.deepEqual(arrivals(root, 631, 573, 28), [160, 190, 215])
})
