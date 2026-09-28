import { test } from 'bun:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { conduction } from '../src/conduction.ts'
import { electricalLayers, HIS_SITE } from '../src/electric.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { landmarks } from '../src/view.ts'
import { near } from './near.ts'
import { assertShaderMesh, point } from './three.ts'

function scene() {
  const root = new T.Group()
  const draw = electricalLayers(T, root, point)
  function show(clock: Rhythm, ms: number) {
    draw(clock.condition, true, ms, point, clock.sequence?.frame(ms) ?? clock.activation)
    const visible = root.children.filter((group) => group.visible)
    assert.equal(visible.length, 1)
    const active = visible[0]
    function mesh(name: string) {
      const object = active.getObjectByName(name)
      assertShaderMesh(object)
      return object
    }
    const strips = mesh('心房传播、希氏束与浦肯野纤维')
    const { position, lineData } = strips.geometry.attributes
    const arrivals: number[][] = [[], [], [], []]
    const junction: number[] = []
    const p = point(...HIS_SITE)
    for (let i = 0; i < lineData.count; i += 2) {
      const time = lineData.getY(i)
      arrivals[lineData.getW(i)].push(time)
      if (position.getX(i) === p.x && position.getY(i) === p.y && position.getZ(i) === p.z)
        junction.push(time)
    }
    const [fast, atrial, silent, slow] = arrivals
    near(Math.max(...atrial), 94)
    assert.ok(silent.every((time) => time === -1))
    return {
      active,
      fast,
      silent,
      slow,
      junction,
      mesh,
      av: mesh('房室结').material.uniforms,
      uniforms: strips.material.uniforms,
      tags: landmarks(clock, ms),
    }
  }
  return { root, show }
}

test('Incomplete blocks delay just one branch on intact geometry and label its true arrival', () => {
  const { root, show } = scene()
  const base = rhythm()
  for (const condition of ['irbbb', 'ilbbb'] as const) {
    const right = condition === 'irbbb'
    for (const delay of [25, 30, 34]) {
      const clock = conduction(base, condition, 85 + delay)
      const { active, fast, silent, slow, tags } = show(clock, 175)
      assert.equal(silent.length + slow.length, 0)
      assert.ok(!active.children.some((item) => item.name.includes('阻滞')))
      near(Math.max(...fast), 245 + delay)
      const [rbb, lbb] = tags.compact
      assert.equal(rbb[0], right ? '右束支延迟' : '右束支')
      assert.equal(lbb[0], right ? '左束支' : '左束支延迟')
      near(rbb[4], 170.75 + (right ? delay : 0))
      near(lbb[4], 164 + (right ? 0 : delay))
    }
  }
  near(Math.max(...show(base, 175).fast), 245)
  assert.equal(root.children.length, 1)
})

test('Dropped beats retain the atria and stop at AV or proximal His without a ventricular path', () => {
  const { root, show } = scene()
  for (const kind of ['mobitz1', 'mobitz2'] as const) {
    const clock = sequenceClock(rhythm(), kind)
    const typeI = kind === 'mobitz1'
    const p = clock.sequence.span - clock.rr
    const { active, fast, slow, silent, junction, av, tags } = show(clock, p + 114)
    assert.equal(av.blocked.value, typeI)
    near(av.power.value, 1)
    assert.equal(slow.length, 0)
    assert.ok(silent.length)
    assert.equal(tags.chambers.length, 2)
    assert.deepEqual(tags.electrical, tags.compact)
    const stop = tags.electrical.at(-1)
    assert.ok(stop)
    assert.equal(stop[0], typeI ? '房室阻断' : '希氏束阻断')
    near(stop[4], p + (typeI ? 114 : 143))
    const marker = active.getObjectByName('希氏束阻滞')
    if (typeI) {
      assert.equal(fast.length, 0)
      assert.equal(marker, undefined)
    } else {
      near(Math.min(...fast), 126)
      near(Math.max(...fast), 143)
      assert.deepEqual(junction, [143, -1])
      assert.deepEqual(marker?.position, point(...HIS_SITE))
    }
    // Resume and scrub backwards. The same mesh must take on each beat's PR.
    for (const i of [0, 1, ...(typeI ? [2] : []), 1, 0]) {
      const origin = clock.sequence.span + i * clock.rr
      const pr = clock.sequence.prs[i]
      assert.ok(pr)
      const resumed = show(clock, origin + 100)
      assert.equal(resumed.av.blocked.value, false)
      assert.equal(resumed.silent.length, 0)
      near(Math.min(...resumed.fast), pr - 34)
      near(Math.max(...resumed.fast), pr + 85)
      near(resumed.tags.electrical[2][4], origin + pr + 10.75)
    }
    assert.equal(show(clock, p + 143).active, active)
  }
  assert.equal(root.children.length, 3)
})

test('Complete block isolates His pacing and keeps the escape complex active across a new P', () => {
  const { root, show } = scene()
  const clock = sequenceClock(rhythm(), 'complete', 50)
  const first = show(clock, 286)
  assert.deepEqual(first.junction, [-1, 126])
  assert.equal(first.av.blocked.value, true)
  near(first.av.power.value, 0)
  const focus = first.mesh('交界性逸搏')
  assert.deepEqual(focus.position, point(...HIS_SITE))
  near(focus.material.uniforms.power.value, 1)
  const atrial = show(clock, 914)
  near(atrial.av.power.value, 1)
  near(focus.material.uniforms.power.value, 0)
  // QRS 1520–1605 ms straddles the 1600 ms P onset.
  for (const ms of [1599, 1600, 1601]) {
    const { fast, uniforms, tags } = show(clock, ms)
    near(uniforms.ms.value, 160 + ms - 1520)
    near(uniforms.atrialMs.value, ms % 800)
    near(Math.max(...fast), 245)
    near(tags.electrical[0][4], ms < 1600 ? 804 : 1604)
    near(tags.electrical[2][4], 1486)
    near(tags.chambers[2][4], 1520 + 43 + 10.5)
  }
  for (const bpm of [60, 75, 100]) {
    const atRate = sequenceClock(rhythm(bpm), 'complete', 45)
    const { tags } = show(atRate, 320 + 60000 / 45)
    near(tags.electrical[2][4], 286 + 60000 / 45)
  }
  assert.equal(root.children.length, 1)
})
