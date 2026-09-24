// The two cases use exactly the same scale. In a compact 12-lead view draw
// both signals on each axis, in a detail view give each signal its own row.
import { layoutBoxes, type GridLayout } from './signal.ts'
import type { Rhythm } from './rhythm.ts'
import type { BeatState } from './cycle.ts'
import { QRS_START, NORMAL_END, RBBB_END, R_PRIME } from './leads.ts'

export type Scene = 'normal' | 'rbbb' | 'compare'
export type Layout = GridLayout | 'key'
export type TraceBox = ReturnType<typeof traceBoxes>[number]
type Explanation = [title: string, description: string]

export const keyLeads = [6, 0, 11] // V1, I, V6
export const focusLead = (index: number) => (keyLeads.includes(index) ? index : keyLeads[0])

export function traceBoxes(layout: Layout, w: number, h: number, selected: number, scene: Scene) {
  const both = scene === 'compare'
  const stacked = both && (layout === 'single' || layout === 'key')
  const rows = stacked ? 2 : 1
  const height = h / rows
  const cases = both ? [false, true] : [scene === 'rbbb']
  const base =
    layout === 'key'
      ? keyLeads.map((lead, col) => {
          const cw = w / keyLeads.length,
            x0 = col * cw
          const x = x0 + (cw < 170 ? 25 : cw < 275 ? 39 : 55)
          const end = x0 + cw - (cw < 170 ? 4 : 10)
          return {
            lead,
            col,
            row: 0,
            x0,
            x,
            y: 0,
            end,
            w: end - x,
            h: height,
            mid: height * 0.535,
            cw,
          }
        })
      : layoutBoxes(layout, w, height, selected)
  return cases.flatMap((blocked, i) =>
    base.map((box) => {
      const y = stacked ? i * height : 0
      return {
        ...box,
        blocked,
        stacked,
        overlay: both && !stacked && blocked,
        y: box.y + y,
        mid: box.mid + y,
      }
    }),
  )
}

// The timeline is anchored to QRS onset, independent of playback speed.
export function comparisonMoment(ref: number): Explanation {
  if (ref < 104)
    return ['心房激动', '两侧的激动都起自窦房结。两组 P 波形态相同，心房按同样的节律收缩。']
  if (ref < QRS_START) return ['房室传导', '激动经房室结传向希氏束。此时还没有到达左右束支。']
  if (ref < 212)
    return [
      '心室开始激动',
      '正常侧沿左右束支快速下传。阻滞侧右束支的前向传导在红叉处中断，左束支仍在传导。',
    ]
  if (ref < NORMAL_END)
    return [
      '激动跨过室间隔',
      '正常侧双心室接近同步激动。阻滞侧的激动从左侧经室间隔心肌，较慢地传向右心室。',
    ]
  if (ref < RBBB_END)
    return [
      '右室延迟激动',
      '正常侧 QRS 已结束，阻滞侧右室仍在激动。V1 出现第二个向上的波峰 R′，I 和 V6 出现宽 S 波。',
    ]
  if (ref < 339)
    return ['右室完成激动', '两侧 QRS 均已结束，心室仍在射血。阻滞示例中，V1 的 ST 段略低于基线。']
  if (ref < 512)
    return [
      '心室复极',
      '观察 V1 和 V2。本例中，阻滞侧的 T 波与末段 R′ 方向相反。这是一种继发性复极改变。',
    ]
  if (ref < 560)
    return ['心室舒张', '心室逐渐放松。这里单独演示了右室的机械延迟，可在图层中查看各瓣膜状态。']
  return ['心室充盈', '左右心室都能充盈。右束支阻滞改变右室激动的路径和时间，右室仍会收缩和泵血。']
}

export function qrsTiming(clock: Rhythm, ms: number) {
  const onset = clock.fromRef(QRS_START)
  return {
    elapsed: Math.round(ms - onset),
    normal: Math.round(clock.fromRef(NORMAL_END) - onset),
    blocked: Math.round(clock.fromRef(RBBB_END) - onset),
  }
}

export function feature(lead: number): [label: string, ref: number] | undefined {
  if (lead === 6 || lead === 7) return ['R′', R_PRIME]
  if (lead === 0 || lead === 11) return ['宽 S', 254]
  return undefined
}

// The bottom transport follows the reference (left ventricular) phases.
// Never describe bilateral ejection if the two outflow valves disagree.
export function sideDetail(s: BeatState): Explanation | null {
  if (!s.rv) return null
  if (s.phase === 2) return ['心室激动', '左束支继续下传，激动经室间隔心肌传向右室。']
  if (s.phase === 3 && s.rv.phase === 2)
    return ['左室等容收缩', '二尖瓣已经关闭，三尖瓣仍在关闭过程中。两个心室都还没有射血。']
  if (s.phase === 4 && s.rv.phase === 3)
    return ['左室开始射血', '主动脉瓣已开始开放。右室仍在等容收缩，肺动脉瓣尚未开放。']
  if (s.phase === 5 && s.rv.phase === 4)
    return ['左室等容舒张', '左室已结束射血，右室仍在经肺动脉瓣射血。']
  if (s.phase === 6 && s.rv.phase === 5)
    return ['左室开始充盈', '二尖瓣开始开放，右室仍在等容舒张，三尖瓣尚未开放。']
  return null
}

// A guided replay has the same clock as free exploration. Pauses are in wall
// time so a dropped frame cannot skip either QRS boundary or the R′ peak.
export function replayAt(elapsed: number, clock: Rhythm) {
  let at = clock.fromRef(QRS_START)
  for (const [ref, pause] of [
    [193, 1300],
    [NORMAL_END, 1600],
    [R_PRIME, 1800],
    [RBBB_END, 1100],
    [412, 0],
  ]) {
    const next = clock.fromRef(ref)
    const travel = (next - at) * 10
    if (elapsed < travel) return { time: at + elapsed / 10, done: false }
    elapsed -= travel
    if (elapsed < pause) return { time: next, done: false }
    elapsed -= pause
    at = next
  }
  return { time: at, done: true }
}
