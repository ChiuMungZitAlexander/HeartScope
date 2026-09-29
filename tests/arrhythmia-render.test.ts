import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { AF_COUNT, AF_SITE, electricalLayers, FLUTTER_SITE, PVC_SITE } from '../src/electric.ts'
import { fibrillationAngles, FLUTTER_PEAK, FLUTTER_PERIOD, PVC_QRS_MS } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, type SequenceClock } from '../src/sequence.ts'
import { landmarks } from '../src/view.ts'
import { near } from './near.ts'
import { assertShaderMesh, point } from './three.ts'

function scene() {
  const root = new T.Group()
  const waves = new Float32Array(4 * AF_COUNT)
  const draw = electricalLayers(T, root, point, waves)
  function show(clock: SequenceClock, ms: number) {
    const frame = clock.sequence.frame(ms)
    draw(clock.condition, true, ms, point, frame)
    const visible = root.children.filter((child) => child.visible)
    assert.equal(visible.length, 1)
    const layer = visible[0]
    function mesh(name: string) {
      const object = layer.getObjectByName(name)
      assertShaderMesh(object)
      return object
    }
    const fibers = mesh('心房传播、希氏束与浦肯野纤维')
    const av = mesh('房室结').material.uniforms
    const uniforms = fibers.material.uniforms
    near(uniforms.atrialMs.value, frame.atrialMs)
    near(uniforms.ms.value, frame.ventricularMs)
    assert.equal(av.blocked.value, false)
    const tags = landmarks(clock, ms)
    for (const [name] of tags.electrical) assert.doesNotMatch(name, /阻|早|逸搏/)
    const { position, lineData } = fibers.geometry.attributes
    return { layer, mesh, av, uniforms, tags, position, lineData }
  }
  return { show, root, waves }
}

test('AF wavelets and tissue follow the ECG phases through rewind and recording wrap', () => {
  const { show, root, waves } = scene()
  for (const rate of [80, 113, 140]) {
    const clock = sequenceClock(rhythm(60), 'af', rate)
    const { period, span } = clock.sequence
    const t = span + 53.75
    const { layer, lineData, uniforms, tags } = show(clock, t)
    assert.equal(layer.getObjectByName('窦房结'), undefined)
    assert.equal(uniforms.waves.value, waves)
    assert.deepEqual(
      tags.compact.map(([name]) => name),
      ['局部颤动', '房室结'],
    )
    assert.deepEqual(tags.compact[0][2], AF_SITE)
    const angles = fibrillationAngles(t, period)
    let fronts = 0
    for (let i = 0; i < lineData.count; i += 2) {
      const style = lineData.getW(i)
      if (style === 0) continue
      assert.ok(style >= 4)
      if (lineData.getZ(i) !== 0) continue
      const phase = angles[fronts % 3] / (2 * Math.PI) + fronts * 0.37
      near(waves[4 * fronts + 3], phase - Math.floor(phase), 1e-6)
      fronts++
    }
    assert.equal(fronts, AF_COUNT)
    const snapshot = waves.slice()
    show(clock, t + span)
    assert.notDeepEqual(waves, snapshot)
    show(clock, t - period)
    assert.deepEqual(waves, snapshot)
    show(clock, tags.compact[0][4])
    near(waves[3], 0.04, 1e-6)
  }
  assert.equal(root.children.length, 1)
})

test('Typical flutter follows one closed right atrial loop through the F trough', () => {
  const { show, root } = scene()
  for (const ratio of [2, 3, 4]) {
    const clock = sequenceClock(rhythm(97), 'afl', ratio)
    const { layer, lineData, position, uniforms, tags } = show(clock, -12)
    assert.equal(layer.getObjectByName('窦房结'), undefined)
    assert.equal(uniforms.flutter.value, true)
    const f = tags.electrical[0]
    assert.equal(f[0], '右房折返')
    near(f[4], FLUTTER_PEAK - FLUTTER_PERIOD)
    near(show(clock, f[4]).uniforms.atrialMs.value, FLUTTER_PEAK)
    const ring = new Map<number, T.Vector3>()
    for (let i = 0; i < lineData.count; i += 2) {
      if (lineData.getW(i) !== 1) continue
      const t = lineData.getY(i)
      assert.ok(!ring.has(t))
      ring.set(t, new T.Vector3(position.getX(i), position.getY(i), position.getZ(i)))
    }
    assert.ok(ring.size > 80)
    assert.deepEqual(ring.get(0), ring.get(FLUTTER_PERIOD))
    const focus = ring.get(FLUTTER_PEAK)
    assert.ok(focus && focus.distanceTo(point(...FLUTTER_SITE)) < 1e-4)
    const center = point(518, 540, -56)
    const pts = [...ring.values()]
    assert.ok(pts.every((p) => p.distanceTo(center) > 80))
    assert.ok(pts.some((p) => p.z < center.z - 80) && pts.some((p) => p.z > center.z + 80))
    // Down the lateral wall and up the septum in the atlas frame.
    for (const [i, p] of pts.entries()) {
      if (!i) continue
      const side = (p.x + pts[i - 1].x) / 2 - center.x
      if (Math.abs(side) > 10) assert.ok((p.y - pts[i - 1].y) * side > 0)
    }
  }
  assert.equal(root.children.length, 1)
})

test('Only real QRS complexes recruit AV and His in AF and flutter', () => {
  const { show } = scene()
  for (const [condition, value] of [
    ['af', 137],
    ['afl', 2],
    ['afl', 4],
  ] as const) {
    const clock = sequenceClock(rhythm(100), condition, value)
    const { sequence } = clock
    const events = sequence.events(-sequence.span, sequence.span)
    for (const event of events.filter((e) => e.kind === 'qrs')) {
      const q = event.start
      near(show(clock, q - 83).av.power.value, 0)
      const conducted = show(clock, q - 46)
      near(conducted.av.power.value, 1)
      near(conducted.uniforms.ms.value, 114)
      const [, av, right, left] = conducted.tags.electrical
      near(av[4], q - 46)
      near(right[4], q + 10.75)
      near(left[4], q + 4)
      near(show(clock, q).av.power.value, 0)
      const { lineData } = conducted
      const fast: number[] = []
      for (let i = 0; i < lineData.count; i += 2)
        if (lineData.getW(i) === 0) fast.push(lineData.getY(i))
      near(Math.min(...fast), 126)
      near(Math.max(...fast), 245)
      if (condition === 'afl') {
        for (let i = 1; i < value; i++)
          near(show(clock, q - 46 + FLUTTER_PERIOD * i).av.power.value, 0)
      }
    }
  }
})

test('Monomorphic VT reuses the ventricular focus during independent sinus P waves', () => {
  const { show, root } = scene()
  for (const rate of [120, 167, 200]) {
    const clock = sequenceClock(rhythm(60), 'vt', rate)
    const rr = 60000 / rate
    for (const n of [-1, 0, 2, 7]) {
      const t = n * rr
      const { mesh, tags, lineData } = show(clock, t + 90)
      assert.deepEqual(
        tags.compact.map((tag) => tag[1]),
        ['SA', 'AV', 'VT'],
      )
      const marker = tags.electrical[2]
      near(marker[4], t)
      const focus = mesh('室速起点')
      assert.deepEqual(focus.position, point(...PVC_SITE))
      near(focus.material.uniforms.power.value, 0)
      show(clock, marker[4])
      near(focus.material.uniforms.power.value, 1)
      const front: number[] = []
      for (let i = 0; i < lineData.count; i += 2) {
        const style = lineData.getW(i)
        assert.notEqual(style, 0)
        if (style === 2) near(lineData.getY(i), -1)
        if (style === 3) front.push(lineData.getY(i))
      }
      near(Math.max(...front) - Math.min(...front), PVC_QRS_MS)
    }
    for (const p of [-550, 250, 1050]) {
      const { mesh, tags } = show(clock, p + 4)
      near(tags.compact[0][4], p + 4)
      near(mesh('窦房结').material.uniforms.power.value, 1)
      near(tags.compact[2][4], Math.floor((p + 4) / rr) * rr)
    }
  }
  assert.equal(root.children.length, 1)
})
