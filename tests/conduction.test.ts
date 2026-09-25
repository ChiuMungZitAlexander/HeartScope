import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { BLOCK_SITE, makeElectric } from '../src/electric.ts'
import { beat, deform } from '../src/cycle.ts'
import { NORMAL_END, RBBB_END, R_PRIME } from '../src/leads.ts'
import { assertShaderMesh } from './three.ts'

// Keep coordinates in the original model frame to inspect the path landmarks.
const point = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const layer = (blocked: boolean) =>
  makeElectric(T, new T.Group(), point, blocked ? 'rbbb' : 'normal')

function fibers(scene: ReturnType<typeof layer>) {
  const mesh = scene.electric.children.find(
    (m) => m instanceof T.Mesh && m.geometry.attributes.lineData,
  )
  assertShaderMesh(mesh)
  return mesh
}

interface Sample {
  x: number
  y: number
  z: number
  t: number
  style: number
}
type Strip = Sample[]

// Recover 3D strips from their paired vertices and local arc lengths.
function paths(blocked: boolean) {
  const { position, lineData: data } = fibers(layer(blocked)).geometry.attributes
  const strips: Strip[] = []
  for (let i = 0; i < data.count; i += 2) {
    if (data.getZ(i) === 0) strips.push([])
    const strip = strips.at(-1)
    assert.ok(strip)
    strip.push({
      x: position.getX(i),
      y: position.getY(i),
      z: position.getZ(i),
      t: data.getY(i),
      style: data.getW(i),
    })
  }
  return strips
}
const fast = (p: Strip) => p[0].style < 2
const silent = (p: Strip) => p[0].style === 2
const wave = (p: Strip) => p[0].style === 3
const end = (p: Strip) => p[p.length - 1]

test('Only the RBBB layer shows a marker at the right bundle interruption', () => {
  assert(!layer(false).electric.getObjectByName('右束支阻滞'))
  const marker = layer(true).electric.getObjectByName('右束支阻滞')
  assert.ok(marker)
  assert.deepEqual(marker.position.toArray(), BLOCK_SITE)
})

test('Right bundle interruption preserves atrial, His and left bundle paths', () => {
  const a = paths(false),
    b = paths(true)
  assert(a.every(fast))
  assert.equal(Math.max(...a.map((p) => end(p).t)), NORMAL_END)
  const unchanged = (p: Strip) => fast(p) && (p[0].t < 160 || end(p).x >= 725)
  assert.deepEqual(b.filter(unchanged), a.filter(unchanged))
  // No distal right bundle fibers carry a delayed copy of the fast signal.
  assert.equal(b.filter(silent).length, 8)
  assert.ok(
    b
      .filter(silent)
      .flat()
      .every((p) => p.t === -1),
  )
  assert.ok(
    b
      .filter(fast)
      .flat()
      .every((p) => p.t < 170 || p.x >= 670),
  )
  assert.ok(
    b
      .filter(fast)
      .flat()
      .every((p) => p.t <= NORMAL_END),
  )
})

test('The delayed wave crosses the septum and finishes at the RBBB QRS endpoint', () => {
  const waves = paths(true).filter(wave)
  assert.ok(waves.length >= 3)
  assert.equal(Math.max(...waves.map((p) => end(p).t)), RBBB_END)
  for (const path of waves) {
    assert.ok(path[0].t < NORMAL_END && path[0].x > 670 && end(path).x < 480)
    assert.ok(path.every((p, i) => !i || p.t > path[i - 1].t))
    const front = (ms: number) => {
      const sample = path.find((p) => p.t >= ms)
      assert.ok(sample)
      return sample.x
    }
    assert.ok(front(NORMAL_END) > front(R_PRIME) && front(R_PRIME) > 500)
  }
})

test('Rewinding to R′ reproduces both the marker and fiber geometry', () => {
  const blocked = layer(true)
  const marker = blocked.electric.getObjectByName('右束支阻滞')
  const mesh = fibers(blocked)
  assert.ok(marker)
  const at = (t: number) => {
    const state = beat(t)
    const move = (x: number, y: number, z: number) => point(...deform(x, y, z, 0, state))
    blocked.update(state, move)
    assert.deepEqual(marker.position, move(...BLOCK_SITE))
    assert.equal(mesh.material.uniforms.ms.value, t)
    const { position, direction3 } = mesh.geometry.attributes
    assert.ok(position.array.every(Number.isFinite) && direction3.array.every(Number.isFinite))
    return position.array.slice()
  }
  const before = at(R_PRIME)
  for (const t of [0, 166, 210, NORMAL_END, RBBB_END, 425, 790, 40]) at(t)
  assert.deepEqual(at(R_PRIME), before)
})
