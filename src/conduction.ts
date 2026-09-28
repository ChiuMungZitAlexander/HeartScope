import { withRightDelay, type BeatState } from './cycle.ts'
import { BUNDLE_END, NORMAL_END, QRS_START } from './leads.ts'
import { activate, referencePaths, type Activation, type NetworkParameters } from './network.ts'
import { timeMap, type Rhythm } from './rhythm.ts'

export const presets = {
  rbbb: { name: '完全性右束支传导阻滞', interval: 'QRS', min: 120, max: 160, initial: 140 },
  lbbb: { name: '完全性左束支传导阻滞', interval: 'QRS', min: 120, max: 160, initial: 150 },
  avb: { name: '一度房室传导阻滞', interval: 'PR', min: 210, max: 250, initial: 240 },
} as const
export type Example = keyof typeof presets
export type Condition = 'normal' | Example
export interface ExperimentClock extends Rhythm {
  readonly free: true
  readonly condition: 'normal' | 'rbbb' | 'lbbb'
  readonly baseline: Rhythm
}

export type ComparisonClock = Conduction | ExperimentClock

export interface Conduction extends Rhythm {
  readonly free?: false
  readonly condition: Example
  readonly baseline: Rhythm
  readonly interval: 'QRS' | 'PR'
  readonly start: number
  readonly normalEnd: number
  readonly end: number
}

// User-facing intervals are constraints on two specific parts of the network.
// All other routes continue to use their own speed and node timing.
export function presetParameters(
  condition: Example,
  duration: number = presets[condition].initial,
): NetworkParameters {
  const { min, max } = presets[condition]
  if (!Number.isInteger(duration) || duration < min || duration > max)
    throw new RangeError(`${presets[condition].interval} 需为 ${min} 至 ${max} 之间的整数`)
  if (condition === 'avb') {
    const { internodal, his } = referencePaths
    return { nodeDelayMs: { av: duration - internodal.end - (his.end - his.start) } }
  }
  const { start, end } = referencePaths.freeWall
  const travel = duration - (start - QRS_START)
  const block = condition === 'rbbb' ? 'rightBundle' : 'leftBundle'
  if (travel === end - start) return { block }
  return {
    block,
    paths: { freeWall: { speed: (end - start) / travel } },
  }
}

// Match the synthesized template to the computed landmarks. Keep positive
// slopes even when a path is much faster than the calibrated example.
function eventClock(baseline: Rhythm, activation: Activation, mechanical: boolean) {
  const { fromRef: at, rr } = baseline
  const { pStart, pEnd, qrsStart, qrsEnd, paths } = activation
  const shift = qrsStart - baseline.activation.qrsStart
  // The ECG template starts at atrial activation. Wall motion, including
  // filling before the first atrial impulse, still spans the entire beat.
  const origin = mechanical ? 0 : pStart
  const map = timeMap(rr, rr - origin)
  let ref = 0,
    actual = origin
  function align(target: number, ms: number, ease = 0.25) {
    const next = at(target)
    const span = next - ref
    const elapsed = ms - actual
    if (elapsed <= 0) throw new RangeError('Conduction leaves no time for the next cardiac phase')
    if (elapsed === span) map.zone(next, 0)
    else {
      const ramp = Math.min(ease * span, elapsed / 2)
      map.zone(next, elapsed - span, [
        [ref + ramp, 1],
        [next - ramp, 1],
      ])
    }
    actual = ms
    ref = next
  }
  if (mechanical && pStart) align(48, at(48) + pStart)
  align(104, mechanical ? Math.min(at(104) + pStart, pEnd) : pEnd)
  // A short AV dwell may end before atrial activation finishes. In that
  // case the P wave and the His path overlap on different tracks.
  if (paths.his.start > actual && paths.his.start < qrsStart)
    align(referencePaths.his.start, paths.his.start)
  align(QRS_START, qrsStart)
  if (!mechanical) {
    if (paths.freeWall) {
      align(NORMAL_END, paths.freeWall.start)
      align(BUNDLE_END, qrsEnd)
    } else align(NORMAL_END, qrsEnd)
  }
  // Recover late ventricular spread by T. A proximal delay moves T as well
  // and is recovered during the remainder of the same sinus beat.
  const peak = at(412) + shift
  // The drawing cache samples every millisecond. Keep at least two samples
  // between QRS and T peak and avoid collapsing all remaining phases into
  // a small fraction of one sample at the end of a fast beat.
  if (peak - qrsEnd < 2 || rr - peak < 0.1 * (rr - at(412)))
    throw new RangeError('Insufficient time to resolve repolarization and filling')
  align(412, peak, 0.2)
  align(800, rr, 0.2)
  return map
}

export function simulateConduction(
  baseline: Rhythm,
  parameters: NetworkParameters,
): Rhythm & { condition: ExperimentClock['condition'] } {
  const { rr, bpm, fromRef: at } = baseline
  const activation = activate(bpm, parameters)
  const { pStart } = activation
  const condition =
    parameters.block === 'rightBundle'
      ? 'rbbb'
      : parameters.block === 'leftBundle'
        ? 'lbbb'
        : 'normal'
  const electrical = eventClock(baseline, activation, false)
  const motion =
    !pStart && activation.qrsStart === baseline.activation.qrsStart
      ? null
      : eventClock(baseline, activation, true)

  // Only proximal delay shifts both ventricles. The independently illustrated
  // mechanical lag of the blocked ventricle remains separate from QRS width.
  function state(ms: number): BeatState {
    const sinus = baseline.state(ms)
    const local = motion?.toRef(at(sinus.t))
    const ventricles = local === undefined ? sinus : baseline.state(local)
    const atria = pStart ? baseline.state(ms - pStart) : sinus
    ventricles.A = atria.A
    ventricles.at = atria.at
    const late = condition === 'normal' ? null : withRightDelay(ventricles, baseline).rv
    if (motion && local !== undefined) {
      // Both sides experienced the proximal time warp, including the
      // chamber subsequently sampled on its own delayed mechanical clock.
      const dt = motion.slope(local)
      ventricles.iflux /= dt
      ventricles.oflux /= dt
      if (late) {
        late.iflux /= dt
        late.oflux /= dt
      }
    }
    if (!late) return ventricles
    return condition === 'lbbb' ? { ...late, rv: ventricles } : { ...ventricles, rv: late }
  }
  return {
    condition,
    activation,
    bpm,
    rr,
    state,
    mechanicalTime: motion ? (ref) => motion.fromRef(at(ref)) : at,
    fromRef: (ref) => pStart + electrical.fromRef(at(ref)),
    toRef: (ms) => baseline.toRef(electrical.toRef(ms - pStart)),
  }
}

export function freeExperiment(baseline: Rhythm, parameters: NetworkParameters): ExperimentClock {
  return { ...simulateConduction(baseline, parameters), free: true, baseline }
}

export function conduction(baseline: Rhythm, condition: Example, duration?: number): Conduction {
  const result = simulateConduction(baseline, presetParameters(condition, duration))
  const av = condition === 'avb'
  return {
    ...result,
    condition,
    baseline,
    interval: presets[condition].interval,
    start: av ? 0 : result.activation.qrsStart,
    normalEnd: av ? baseline.activation.qrsStart : baseline.activation.qrsEnd,
    end: av ? result.activation.qrsStart : result.activation.qrsEnd,
  }
}
