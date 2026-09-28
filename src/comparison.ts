// The two cases use exactly the same scale. In a compact 12-lead view draw
// both signals on each axis, in a detail view give each signal its own row.
import { layoutBoxes, type GridLayout } from './signal.ts'
import type { ComparisonClock, Condition, Conduction, Example } from './conduction.ts'
import type { BeatState } from './cycle.ts'
import { QRS_START, NORMAL_END, BUNDLE_END, R_PRIME, LBBB_QS, LBBB_R } from './leads.ts'

export type Scene = 'normal' | 'blocked' | 'compare'
export type Layout = GridLayout | 'key'
export type TraceBox = ReturnType<typeof traceBoxes>[number]
type Explanation = [title: string, description: string]

const bundleLeads = [6, 0, 11] // V1, I, V6
const avLeads = [1, 0, 6] // II, I, V1
export const hasBundleBlock = (condition: Condition) => condition === 'rbbb' || condition === 'lbbb'
export const keyLeads = (condition: Condition) =>
  hasBundleBlock(condition) ? bundleLeads : avLeads

export function traceBoxes(
  layout: Layout,
  w: number,
  h: number,
  selected: number,
  scene: Scene,
  condition: Condition,
  free = false,
) {
  const leads = keyLeads(condition)
  const both = scene === 'compare'
  const stacked = both && (layout === 'single' || layout === 'key')
  const rows = stacked ? 2 : 1
  const height = h / rows
  const cases = both ? [false, true] : [scene === 'blocked']
  const base =
    layout === 'key'
      ? leads.map((lead, col) => {
          const cw = w / leads.length,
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
      const overlay = both && !stacked && blocked
      return {
        ...box,
        blocked,
        stacked,
        overlay,
        // Lessons shade the shared difference once per row. In a free
        // experiment only the experimental trace owns a QRS interval.
        shade: free ? blocked : scene !== 'normal' && !overlay,
        y: box.y + y,
        mid: box.mid + y,
      }
    }),
  )
}

// All lesson destinations are milliseconds on the shared physical clock.
export function lesson(clock: Conduction) {
  const { condition, fromRef: at, normalEnd, end } = clock
  type Finding = [lead: number, label: string, name: string, time: number]
  const rows: Record<Example, Finding[]> = {
    rbbb: [
      [6, 'V1', '末段 R′ 波', at(R_PRIME)],
      [0, 'I、V6', '宽 S 波', at(254)],
      [6, 'V1', 'T 波倒置', at(412)],
    ],
    lbbb: [
      [6, 'V1', 'QS 波', at(LBBB_QS)],
      [11, 'I、V6', '宽 R 波', at(LBBB_R)],
      [11, 'V6', 'T 波倒置', at(412)],
    ],
    avb: [
      [1, 'II', '同步 P 波', at(49)],
      [1, 'II', 'PR 延长', (normalEnd + end) / 2],
      [1, 'II', 'QRS 后移', at(193)],
    ],
  }
  const findings = rows[condition]
  const primary = findings[condition === 'rbbb' ? 0 : 1]
  return { findings, primary }
}

// The shaded interval and jump target always refer to the current beat.
// Experimental QRS boundaries come directly from the activated network.
export function traceHighlight(clock: ComparisonClock) {
  if (clock.free) {
    const { qrsStart: start, qrsEnd: end } = clock.activation
    return {
      start,
      end,
      legend: '实验 QRS ' + Math.round(end - start) + ' ms',
      button: '起点',
      title: '定位实验侧 QRS 起点',
      time: start,
      lead: undefined,
    }
  }
  const { condition, interval, normalEnd: start, end } = clock
  const [lead, , , time] = lesson(clock).primary
  const [button, title] = {
    avb: ['PR', 'II 导联的 PR 间期延长'],
    lbbb: ['宽 R', 'V6 的宽 R 峰'],
    rbbb: ['R′', 'V1 的末段 R′ 峰'],
  }[condition]
  return {
    start,
    end,
    legend: interval + ' 延长 ' + Math.round(end - start) + ' ms',
    button,
    title,
    lead,
    time,
  }
}

export function comparisonMoment(ms: number, clock: Conduction): Explanation {
  const { condition, normalEnd } = clock
  const ref = clock.toRef(ms)
  if (ref < 104)
    return ['心房激动', '两侧的激动都起自窦房结。两组 P 波形态相同，心房按同样的节律收缩。']
  if (condition === 'avb') {
    if (ms < normalEnd)
      return [
        '房室结延迟',
        '两组 P 波都已结束。本例把额外的延迟放在房室结，观察两侧金色光点亮起的时长。',
      ]
    if (ref < QRS_START)
      return [
        'PR 间期延长',
        '正常侧的 QRS 已经开始，阻滞侧还在等待。阴影标出从 P 波起点算起，两组 PR 间期相差的时间。',
      ]
    if (ref < NORMAL_END)
      return [
        '激动到达心室',
        '阻滞侧的激动也沿左右束支下传。本例每个 P 波后都有一个 QRS，时限仍为 85 ms。',
      ]
    if (ref < 339) return ['心室射血', '阻滞侧两个心室一起收缩，开始射血的时间比正常侧晚。']
    if (ref < 512)
      return [
        '心室复极',
        '本例的心室复极也随 QRS 后移。切到 2.5 秒时间窗，可连续观察每一拍的 PR 间期。',
      ]
    return [
      '等待下一拍',
      '下一拍仍由窦房结发出激动。在固定心率和参数下，每次房室传导的延迟都相同。',
    ]
  }
  if (ref < QRS_START) return ['房室传导', '激动经房室结传向希氏束，此时还没有到达左右束支。']
  const left = condition === 'lbbb'
  const slow = left ? '左' : '右',
    fast = left ? '右' : '左'
  if (ref < 212)
    return [
      '心室开始激动',
      `正常侧沿左右束支快速下传。阻滞侧的${slow}束支在红叉处中断，${fast}束支仍在传导。`,
    ]
  if (ms < normalEnd)
    return [
      '激动跨过室间隔',
      left
        ? '激动从右室经室间隔传向左室。观察 V1 向下的 QS 波，以及 I、V6 宽大的 R 波。'
        : '正常侧双心室接近同步激动。阻滞侧的激动从左侧经室间隔心肌，较慢地传向右心室。',
    ]
  if (ref < BUNDLE_END)
    return [
      slow + '室延迟激动',
      left
        ? '正常侧 QRS 已结束，阻滞侧左室仍在激动。I 和 V6 出现宽而有切迹的 R 波，V1 主波向下。'
        : '正常侧 QRS 已结束，阻滞侧右室仍在激动。V1 出现第二个向上的波峰 R′，I 和 V6 出现宽 S 波。',
    ]
  if (ref < 339)
    return [
      slow + '室完成激动',
      left
        ? '两侧 QRS 均已结束。本例中，阻滞侧 V1 的 ST 段略高于基线，V6 略低。'
        : '两侧 QRS 均已结束，心室仍在射血。阻滞示例中，V1 的 ST 段略低于基线。',
    ]
  if (ref < 512)
    return [
      '心室复极',
      left
        ? '观察 I 和 V6。本例中，宽 R 波向上，T 波向下。这是一种继发性复极改变。'
        : '观察 V1 和 V2。本例中，阻滞侧的 T 波与末段 R′ 方向相反。这是一种继发性复极改变。',
    ]
  if (ref < 560)
    return [
      '心室舒张',
      `心室逐渐放松。本例单独演示了${slow}室的机械延迟，可在图层中查看各瓣膜状态。`,
    ]
  return [
    '心室充盈',
    `左右心室都能充盈。${slow}束支阻滞改变${slow}室激动的路径和时间，${slow}室仍会收缩和泵血。`,
  ]
}

export function feature(
  lead: number,
  condition: Condition,
): [label: string, ref: number] | undefined {
  if (!hasBundleBlock(condition)) return
  if (condition === 'lbbb') {
    if (lead === 6) return ['QS', LBBB_QS]
    if ([0, 4, 10, 11].includes(lead)) return ['宽 R', LBBB_R]
    return
  }
  if (lead === 6 || lead === 7) return ['R′', R_PRIME]
  if (lead === 0 || lead === 11) return ['宽 S', 254]
  return undefined
}

// The transport follows the earlier ventricle. Avoid describing bilateral
// ejection while the two outflow valves disagree.
export function sideDetail(s: BeatState, condition: Condition): Explanation | null {
  if (!s.rv || !hasBundleBlock(condition)) return null
  const left = condition === 'lbbb'
  const [fast, slow] = left ? [s.rv, s] : [s, s.rv]
  const [first, last, inlet, otherInlet, outlet, otherOutlet] = left
    ? ['右', '左', '三尖瓣', '二尖瓣', '肺动脉瓣', '主动脉瓣']
    : ['左', '右', '二尖瓣', '三尖瓣', '主动脉瓣', '肺动脉瓣']
  if (fast.phase === 2) return ['心室激动', `${first}束支继续下传，激动经室间隔心肌传向${last}室。`]
  if (fast.phase === 3 && slow.phase < 3)
    return [
      first + '室等容收缩',
      `${inlet}已经关闭，${otherInlet}仍在关闭过程中。两个心室都还没有射血。`,
    ]
  if (fast.phase === 4 && slow.phase === 3)
    return [
      first + '室开始射血',
      `${outlet}开始开放。${last}室仍在等容收缩，${otherOutlet}尚未开放。`,
    ]
  if (fast.phase === 5 && slow.phase === 4)
    return [first + '室等容舒张', `${first}室已结束射血，${last}室仍在射血。`]
  if (fast.phase === 6 && slow.phase === 5)
    return [
      first + '室开始充盈',
      `${inlet}开始开放，${last}室仍在等容舒张，${otherInlet}尚未开放。`,
    ]
  return null
}

export const REPLAY_SPEED = 0.1

// Stops use wall time so a dropped frame cannot skip a landmark.
export function replayAt(elapsed: number, clock: Conduction) {
  let at = clock.start
  const { condition, fromRef: ms, normalEnd, end } = clock
  const stops =
    condition === 'avb'
      ? [
          [ms(49), 1100],
          [normalEnd, 1200],
          [(normalEnd + end) / 2, 1500],
          [end, 1100],
          [ms(193), 1300],
        ]
      : [
          [ms(condition === 'lbbb' ? LBBB_QS : 193), 1300],
          [normalEnd, 1600],
          [ms(condition === 'lbbb' ? LBBB_R : R_PRIME), 1800],
          [end, 1100],
        ]
  for (const [next, pause] of [...stops, [ms(412), 0]]) {
    const travel = (next - at) / REPLAY_SPEED
    if (elapsed < travel) return { time: at + elapsed * REPLAY_SPEED, done: false }
    elapsed -= travel
    if (elapsed < pause) return { time: next, done: false }
    elapsed -= pause
    at = next
  }
  return { time: at, done: true }
}
