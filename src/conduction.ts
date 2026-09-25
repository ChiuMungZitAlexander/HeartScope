import { withRightDelay } from './cycle.ts'
import { BUNDLE_END, NORMAL_END, QRS_START } from './leads.ts'
import { timeMap, type Rhythm } from './rhythm.ts'

export const presets = {
  rbbb: { name: '完全性右束支传导阻滞', interval: 'QRS', min: 120, max: 160, initial: 140 },
  lbbb: { name: '完全性左束支传导阻滞', interval: 'QRS', min: 120, max: 160, initial: 150 },
  avb: { name: '一度房室传导阻滞', interval: 'PR', min: 210, max: 250, initial: 240 },
} as const
export type Example = keyof typeof presets
export type Condition = 'normal' | Example
export interface Conduction extends Rhythm {
  readonly condition: Example
  readonly baseline: Rhythm
  readonly interval: 'QRS' | 'PR'
  readonly start: number
  readonly normalEnd: number
  readonly end: number
}

// Both hearts sample the same physical millisecond. Only the comparison heart
// remaps events. The ECG and electrical 3D overlays share this invertible map,
// while each valve and flow sample uses its ventricle's mechanical state.
export function conduction(
  baseline: Rhythm,
  condition: Example,
  duration: number = presets[condition].initial,
): Conduction {
  const { min, max, interval } = presets[condition]
  if (!Number.isInteger(duration) || duration < min || duration > max)
    throw new RangeError(`${interval} 需为 ${min} 至 ${max} 之间的整数`)
  const { rr, bpm, fromRef: at } = baseline
  const av = condition === 'avb'
  const start = av ? 0 : at(QRS_START)
  const normalEnd = at(av ? QRS_START : NORMAL_END)
  const end = start + duration
  const map = timeMap(rr, rr)
  // AV delay is inserted after P and before His activation. For a bundle
  // block keep the fast pathways intact and vary the late myocardial spread.
  // Recover the added time progressively so the next sinus beat stays fixed.
  const a = av ? at(104) : normalEnd
  const b = av ? at(126) : at(BUNDLE_END)
  const delta = end - (av ? normalEnd : b)
  const release = av ? at(412) : b
  const finish = av ? rr : at(412)
  map.zone(a, 0)
  map.zone(b, delta, [
    [a + (b - a) / 4, 1],
    [b - (b - a) / 4, 1],
  ])
  if (release > b) map.zone(release, 0)
  map.zone(finish, -delta, [
    [release + (finish - release) / 5, 1],
    [finish - (finish - release) / 5, 1],
  ])
  if (finish < rr) map.zone(rr, 0)

  function state(ms: number) {
    const sinus = baseline.state(ms)
    if (!av) {
      // An independent illustrative 30 ms lag on the affected side.
      const delayed = withRightDelay(sinus, baseline)
      return condition === 'rbbb' ? delayed : { ...delayed.rv, rv: sinus }
    }
    const local = map.toRef(at(sinus.t))
    const ventricles = baseline.state(local)
    const dt = map.slope(local)
    ventricles.iflux /= dt
    ventricles.oflux /= dt
    ventricles.A = sinus.A
    ventricles.at = sinus.at
    return ventricles
  }
  return {
    condition,
    baseline,
    bpm,
    rr,
    interval,
    start,
    normalEnd,
    end,
    state,
    fromRef: (ref) => map.fromRef(at(ref)),
    toRef: (ms) => baseline.toRef(map.toRef(ms)),
  }
}
