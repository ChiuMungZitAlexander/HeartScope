import { expect, test } from 'bun:test'
import { formatTenth } from '../src/dom.ts'
import { stenosisClock, formatDeficit } from '../src/coronary-lesson.ts'
import { normalClock } from '../src/conduction.ts'
import { traceBoxes, traceHighlight, peerName } from '../src/comparison.ts'
import { curveModel } from '../src/curves.ts'
import { perfusion } from '../src/perfusion.ts'
import { rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { arteries } from '../src/territories.ts'

const keys = { lad: [9, 8, 10], lcx: [10, 11, 0], rca: [1, 2, 5] }
for (const id of arteries) {
  test(
    id + ' lesson links the selected territory to both ECG rows and rate-adjusted ST time',
    () => {
      for (const rate of [60, 75, 100]) {
        const base = rhythm(rate)
        const clock = stenosisClock(base, id)
        expect(clock.baseline).toBe(base)
        expect(base.stenosis).toBeUndefined()
        expect(peerName(clock)).toBe('狭窄')
        expect(clock.stenosis.percent).toBe(80)
        const highlight = traceHighlight(clock)
        const lead = keys[id][0]
        expect(highlight.lead).toBe(lead)
        expect(highlight.start).toBe(base.activation.qrsEnd)
        expect(highlight.time).toBe(base.fromRef(310))
        expect(highlight.time).toBeLessThan(highlight.end)
        expect(highlight.start).toBeLessThan(highlight.time)
        const boxes = traceBoxes(
          'key',
          1100,
          320,
          lead,
          'compare',
          clock.condition,
          false,
          clock.stenosis.artery,
        )
        expect(boxes.map((b) => b.lead)).toEqual([...keys[id], ...keys[id]])
        const normal = signals(base),
          peer = signals(clock)
        for (const t of [highlight.time, base.fromRef(412)]) {
          expect(peer.read(lead, t)).toBeLessThan(normal.read(lead, t))
        }
      }
    },
  )
  test(id + ' zero to full occlusion keeps the normal flow scale even on the isolated side', () => {
    const base = rhythm()
    const range = curveModel(normalClock(base), 'normal', id).quantity
    for (const percent of [0, 80, 100]) {
      const clock = stenosisClock(base, id, percent)
      const model = curveModel(clock, 'blocked', id)
      expect(model.quantity).toEqual(range)
      expect(model.series.length).toBe(1)
      expect(model.series[0].clock).toBe(clock)
      const sample = perfusion(clock, 595)[id]
      expect(sample.mean).toBeCloseTo(clock.stenosis.mean, 8)
      if (!percent) expect(sample.flow).toBe(perfusion(base, 595)[id].flow)
      if (percent === 100) expect(sample.flow).toBe(0)
    }
  })
}

test('Rounded readings still distinguish a residual trickle from complete occlusion', () => {
  const base = rhythm()
  for (const id of arteries) {
    const partial = stenosisClock(base, id, 99).stenosis
    const total = stenosisClock(base, id, 100).stenosis
    expect(formatTenth(partial.mean)).toBe('<0.1')
    expect(formatDeficit(partial.deficit)).toBe('>99.9%')
    expect(formatTenth(total.mean)).toBe('0.0')
    expect(formatDeficit(total.deficit)).toBe('100%')
    expect(formatDeficit(0)).toBe('0%')
  }
})
