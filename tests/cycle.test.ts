import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import model from '../heart.json'
import type { HeartModel } from '../src/model.ts'
import { voltages } from '../src/leads.ts'
import { beat, deform } from '../src/cycle.ts'
import { makeElectric } from '../src/electric.ts'
import { makeFlow } from '../src/flow.ts'
import { valveState } from '../src/hemodynamics.ts'
import { rhythm } from '../src/rhythm.ts'
import { assertShaderMesh, point } from './three.ts'
import { near } from './near.ts'

const data: HeartModel = model
const decode = (str: string) => Uint8Array.from(Buffer.from(str, 'base64')).buffer

test('All model layers have indexed triangles and matching per-vertex data', () => {
  for (const mesh of Object.values(data)) {
    const p = new Int16Array(decode(mesh.pos)),
      idx = new Uint16Array(decode(mesh.idx))
    assert.ok(idx.length > 0 && idx.length % 3 === 0)
    assert(idx.every((i) => i < p.length / 3))
    assert.equal(decode(mesh.k).byteLength, p.length / 3)
    assert.equal(decode(mesh.rims).byteLength, p.length / 3)
  }
})

test('The reference wall motion conserves relative cavity volume over 80,000 samples', () => {
  let fill = 0,
    eject = 0,
    iso = 0
  for (let i = 0; i < 80000; i++) {
    const ms = i / 100,
      s = beat(ms),
      r = beat(ms + 800)
    near(s.k, r.k, 1e-10)
    assert(voltages(ms).every(Number.isFinite))
    assert(s.V >= 0 && s.V <= 1 && s.av >= 0 && s.av <= 1 && s.sl >= 0 && s.sl <= 1)
    assert(!(s.av && s.sl))
    if (s.iflux > 0) assert(s.av > 0 && s.sl === 0 && s.oflux === 0)
    if (s.oflux > 0) assert(s.sl > 0 && s.av === 0 && s.iflux === 0)
    fill += 0.01 * s.iflux
    eject += 0.01 * s.oflux
    if (s.phase === 3 || s.phase === 5) {
      assert(s.sl === 0 && s.av === 0 && s.oflux === 0 && s.iflux === 0)
      assert.equal(s.V, s.phase === 3 ? 1 : 0)
      iso++
    }
  }
  near(fill, 1, 1e-5)
  near(eject, 1, 1e-5)
  assert.equal(iso, 12000)
})

test('All four valves, particle draw ranges and conduction geometry stay in sync across 3,200 frames', () => {
  const clock = rhythm()
  const root = new T.Group()
  const f = makeFlow(T, root, point),
    e = makeElectric(T, root, point)
  assert.equal(f.valves.children.length, 4)
  const particles = f.blood.children[0]
  assertShaderMesh(particles)
  let active = 0
  for (let i = 0; i < 3200; i++) {
    const s = beat(i / 4)
    const move = (x: number, y: number, z: number, k = 0) => point(...deform(x, y, z, k, s))
    e.update(s, move)
    const state = valveState(clock, i / 4)
    f.update(s, move, state)
    const aperture: Record<string, number> = {
      三尖瓣: state.tricuspid.opening,
      二尖瓣: state.mitral.opening,
      肺动脉瓣: state.pulmonary.opening,
      主动脉瓣: state.aortic.opening,
    }
    for (const valve of f.valves.children) {
      assertShaderMesh(valve)
      assert.equal(valve.material.uniforms.aperture.value, aperture[valve.name])
      assert(valve.position.toArray().every(Number.isFinite))
    }
    if (particles.visible) {
      assert(Object.values(state).some((v) => v.flow > 0 && v.opening > 0))
      assert(particles.geometry.drawRange.count > 0)
      active++
    }
    if (Object.values(state).every((v) => v.flow === 0))
      assert(!particles.visible && particles.geometry.drawRange.count === 0)
    if (i % 4 === 0)
      root.traverse((m) => {
        if ('geometry' in m && m.geometry instanceof T.BufferGeometry) {
          assert(m.geometry.attributes.position.array.every(Number.isFinite))
        }
      })
  }
  assert.ok(active > 0)
}, 20000)

test('Left and right cavity geometry preserves volume during both isovolumic intervals', () => {
  const verts = new Int16Array(decode(data.cavity.pos)),
    faces = new Uint16Array(decode(data.cavity.idx))
  const type = new Uint8Array(decode(data.cavity.k))
  function volume(t: number, part: number) {
    const s = beat(t)
    const v = Array.from(type, (_, i) =>
      point(
        ...deform(
          verts[3 * i] / 24,
          verts[3 * i + 1] / 24,
          verts[3 * i + 2] / 24,
          part === 3 ? 2 : 1,
          s,
        ),
      ),
    )
    const n = new T.Vector3()
    let total = 0
    for (let i = 0; i < faces.length; i += 3)
      if (type[faces[i]] === part)
        total += v[faces[i]].dot(n.crossVectors(v[faces[i + 1]], v[faces[i + 2]])) / 6
    return total
  }
  for (const part of [3, 4]) {
    const v = volume(190, part),
      u = volume(490, part)
    assert(v > u && u > 0)
    for (let t = 190; t < 240; t++) near(volume(t, part) / v, 1)
    for (let t = 490; t < 560; t++) near(volume(t, part) / u, 1)
  }
}, 20000)
