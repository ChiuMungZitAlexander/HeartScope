import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { conduction } from '../src/conduction.ts'
import { deform } from '../src/cycle.ts'
import { electricalLayers, LEFT_BLOCK_SITE, makeElectric } from '../src/electric.ts'
import { BUNDLE_END, NORMAL_END } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { assertShaderMesh, point } from './three.ts'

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
