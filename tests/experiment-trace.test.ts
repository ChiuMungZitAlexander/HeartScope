import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { feature, keyLeads, lesson, traceBoxes, traceHighlight } from '../src/comparison.ts'
import { conduction, freeExperiment, normalClock, presetParameters } from '../src/conduction.ts'
import { rhythm } from '../src/rhythm.ts'
import { sampleAt } from '../src/signal.ts'

test('A normal-only view follows the sinus clock without a lesson or an experimental QRS', () => {
  for (const bpm of [60, 75, 100]) {
    const base = rhythm(bpm)
    const clock = normalClock(base)
    assert.equal(clock.condition, 'normal')
    assert.equal(clock.baseline, base)
    assert.equal(clock.sequence, undefined)
    assert.ok(!clock.free)
    assert.equal(keyLeads(clock.condition)[0], 1)
    const mark = traceHighlight(clock)
    assert.equal(mark.start, base.activation.qrsStart)
    assert.equal(mark.end, base.activation.qrsEnd)
    assert.equal(mark.legend, '正常 QRS 85 ms')
    const boxes = traceBoxes('key', 960, 240, 1, 'normal', clock.condition)
    assert.ok(boxes.every((b) => !b.blocked && !b.shade))
  }
})

test('An unblocked experiment has its own QRS start and no bundle-specific annotations', () => {
  const clock = freeExperiment(rhythm(), {
    nodeDelayMs: { av: 108 },
    paths: { rightBundle: { speed: 0.5 } },
  })
  assert.deepEqual(keyLeads(clock.condition), [1, 0, 6])
  for (let lead = 0; lead < 12; lead++) assert.equal(feature(lead, clock.condition), undefined)
  const highlight = traceHighlight(clock)
  assert.equal(highlight.start, 220)
  assert.equal(highlight.end, 348)
  assert.equal(highlight.legend, '实验 QRS 128 ms')
  assert.equal(highlight.button, '起点')
  assert.equal(highlight.time, 220)
  assert.equal(highlight.lead, undefined)
})

test('Free and guided views of a preset use different bands and jump targets', () => {
  const base = rhythm(91)
  for (const condition of ['avb', 'lbbb', 'rbbb'] as const) {
    const guided = conduction(base, condition)
    const free = freeExperiment(base, presetParameters(condition))
    const teaching = traceHighlight(guided)
    assert.equal(teaching.start, guided.normalEnd)
    assert.equal(teaching.end, guided.end)
    assert.equal(teaching.lead, lesson(guided).primary[0])
    assert.equal(teaching.time, lesson(guided).primary[3])
    const experiment = traceHighlight(free)
    assert.equal(experiment.start, free.activation.qrsStart)
    assert.equal(experiment.end, free.activation.qrsEnd)
    assert.equal(experiment.time, free.activation.qrsStart)
    assert.deepEqual(keyLeads(free.condition), keyLeads(condition))
  }
})

test('Only experimental traces carry the QRS band, including overlaid and single-heart layouts', () => {
  for (const scene of ['normal', 'compare', 'blocked'] as const) {
    for (const layout of ['single', 'key', 'list', 'grid'] as const) {
      const free = traceBoxes(layout, 960, 240, 1, scene, 'normal', true)
      const guided = traceBoxes(layout, 960, 240, 1, scene, 'avb')
      assert.equal(free.length, guided.length)
      for (const [i, box] of free.entries()) {
        assert.equal(box.shade, box.blocked)
        assert.equal(guided[i].shade, scene !== 'normal' && !box.overlay)
        for (const span of [800, 2500, 10000]) {
          const x = box.x + box.w * 0.75
          assert.equal(sampleAt(box, x, 800, span), 800 + 0.75 * span)
          assert.equal(sampleAt(guided[i], x, 800, span), 800 + 0.75 * span)
        }
      }
    }
  }
})
