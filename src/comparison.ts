// The two cases use exactly the same scale. In a compact 12-lead view draw
// both signals on each axis, in a detail view give each signal its own row.
import { layoutBoxes, type GridLayout } from './signal.ts'
import { coronaryRefs, ischemiaLeads } from './ischemia.ts'
import type { Artery } from './perfusion.ts'
import type { ComparisonClock, Condition, GuidedClock, Example } from './conduction.ts'
import { isArrhythmia, isPremature, isSinusRate, type SequenceClock } from './sequence.ts'
import type { BeatState } from './cycle.ts'
import { ventricularTiming, type ValveState } from './hemodynamics.ts'
import {
  QRS_START,
  NORMAL_END,
  BUNDLE_END,
  R_PRIME,
  LBBB_QS,
  LBBB_R,
  IRBBB_R_PRIME,
  ILBBB_R,
  PVC_QRS_MS,
} from './leads.ts'

export type Scene = 'normal' | 'blocked' | 'compare'
export type Layout = GridLayout | 'key'
export type TraceBox = ReturnType<typeof traceBoxes>[number]
type Explanation = [title: string, description: string]

const bundleLeads = [6, 0, 11] // V1, I, V6
const avLeads = [1, 0, 6] // II, I, V1
const ectopicLeads = [1, 6, 11] // II, V1, V6
const rhythmNames = {
  tachy: '窦速',
  brady: '窦缓',
  pac: '房早',
  pvc: '室早',
  af: '房颤',
  afl: '房扑',
  vt: '室速',
}
export function peerName(clock: ComparisonClock) {
  if (clock.free) return '实验'
  if (clock.stenosis) return '狭窄'
  const id = clock.condition
  if (id === 'normal') return '正常'
  return isSinusRate(id) || isPremature(id) || isArrhythmia(id) ? rhythmNames[id] : '阻滞'
}
export const hasBundleBlock = (condition: Condition) => condition === 'rbbb' || condition === 'lbbb'
export const incomplete = (condition: Condition) => condition === 'irbbb' || condition === 'ilbbb'
export function keyLeads(condition: Condition, artery?: Artery): readonly number[] {
  if (artery) return ischemiaLeads[artery]
  if (hasBundleBlock(condition) || incomplete(condition)) return bundleLeads
  if (condition === 'af') return [1, 6, 0] // II, V1, I
  if (condition === 'afl') return [1, 2, 5] // II, III, aVF
  return isPremature(condition) || condition === 'vt' ? ectopicLeads : avLeads
}

export function traceBoxes(
  layout: Layout,
  w: number,
  h: number,
  selected: number,
  scene: Scene,
  condition: Condition,
  free = false,
  artery?: Artery,
) {
  const leads = keyLeads(condition, artery)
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
type Finding = [lead: number, label: string, name: string, time: number]
function sequenceLesson(clock: SequenceClock) {
  const { sequence, rr, condition } = clock
  const events = sequence.group(0)
  const q = events.filter((e) => e.kind === 'qrs')
  if (condition === 'af') {
    const findings: Finding[] = [
      [6, 'V1', '细小 f 波', sequence.jump(0, 49)],
      [1, 'II', '短 RR', q[2].time],
      [1, 'II', '长 RR', q[3].time],
    ]
    return { findings, primary: findings[1] }
  }
  if (condition === 'afl') {
    const f = events.filter((e) => e.kind === 'f')
    const findings: Finding[] = [
      [1, 'II', '锯齿状 F 波', f[0].time],
      [1, 'II', sequence.value + '∶1 下传', q[0].time],
      [5, 'aVF', '下一次下传', q[1].time],
    ]
    return { findings, primary: findings[0] }
  }
  if (condition === 'vt') {
    const findings: Finding[] = [
      [1, 'II', '宽 QRS', q[0].time],
      [1, 'II', '连续宽波', q[2].time],
      [1, 'II', '独立 P 波', events.filter((e) => e.kind === 'p')[1].time],
    ]
    return { findings, primary: findings[1] }
  }
  if (isSinusRate(condition)) {
    const findings: Finding[] = [
      [1, 'II', '窦性 P 波', events[0].time],
      [1, 'II', condition === 'tachy' ? 'RR 缩短' : 'RR 延长', q[1].time],
      [1, 'II', '规则下传', q[2].time],
    ]
    return { findings, primary: findings[1] }
  }
  if (isPremature(condition)) {
    const findings: Finding[] =
      condition === 'pac'
        ? [
            [1, 'II', '提前的 P′', events.find((e) => e.kind === 'p' && e.ectopic)!.time],
            [1, 'II', '窄 QRS', q[2].time],
            [1, 'II', '不完全代偿', q[3].time],
          ]
        : [
            [1, 'II', '宽 QRS', q[2].time],
            [1, 'II', '反向 T 波', sequence.jump(q[2].time, 412)],
            [1, 'II', '完全代偿', q[3].time],
          ]
    return { findings, primary: findings[0] }
  }
  const findings: Finding[] =
    condition === 'complete'
      ? [
          [1, 'II', '窦性 P 波', 49],
          [1, 'II', '交界性逸搏', q[0].time],
          [1, 'II', '下一次逸搏', q[1].time],
        ]
      : [
          [1, 'II', '首个 PR', q[0].start],
          [1, 'II', condition === 'mobitz1' ? 'PR 逐渐延长' : 'PR 不变', q[q.length - 1].start],
          [1, 'II', 'P 波未下传', sequence.span - rr + 49],
        ]
  return { findings, primary: findings[condition === 'complete' ? 1 : 2] }
}

export function lesson(clock: GuidedClock) {
  if (clock.sequence) return sequenceLesson(clock)
  const { condition, fromRef: at, normalEnd, end } = clock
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
    irbbb: [
      [6, 'V1', '末段 R′ 波', at(IRBBB_R_PRIME)],
      [0, 'I、V6', '宽 S 波', at(219)],
      [6, 'V1', 'T 波倒置', at(412)],
    ],
    ilbbb: [
      [6, 'V1', '深 S 波', at(206)],
      [11, 'I、V6', 'R 峰延迟', at(ILBBB_R)],
      [11, 'V6', 'T 波倒置', at(412)],
    ],
    avb: [
      [1, 'II', '同步 P 波', at(49)],
      [1, 'II', 'PR 延长', (normalEnd + end) / 2],
      [1, 'II', 'QRS 后移', at(193)],
    ],
  }
  const findings = rows[condition]
  const primary = findings[condition === 'rbbb' || condition === 'irbbb' ? 0 : 1]
  return { findings, primary }
}

// The shaded interval and jump target always refer to the current beat.
// Experimental QRS boundaries come directly from the activated network.
export function traceHighlight(clock: ComparisonClock) {
  if (clock.stenosis) {
    return {
      start: clock.activation.qrsEnd,
      end: clock.fromRef(coronaryRefs.tStart),
      time: clock.fromRef(coronaryRefs.st),
      legend: 'ST 段观察区',
      button: 'ST',
      title: '定位示例导联的 ST 段',
      lead: ischemiaLeads[clock.stenosis.artery][0],
    }
  }
  if (clock.free || clock.condition === 'normal') {
    const { qrsStart: start, qrsEnd: end } = clock.activation
    return {
      start,
      end,
      legend: peerName(clock) + ' QRS ' + Math.round(end - start) + ' ms',
      button: '起点',
      title: '定位' + peerName(clock) + '侧 QRS 起点',
      time: start,
      lead: undefined,
    }
  }
  if (clock.sequence) {
    const escape = clock.condition === 'complete'
    const [lead, , , time] = lesson(clock).primary
    if (isArrhythmia(clock.condition)) {
      const { condition, sequence } = clock
      const event = sequence.group(0).filter((e) => e.kind === 'qrs')[condition === 'afl' ? 0 : 2]
      const [button, title, legend] = {
        af: ['RR', '定位短 RR 间期末端的 R 峰', '相邻 R 峰间距 · ms'],
        afl: ['下传', '定位首次下传的 QRS', 'F 波与 QRS · ' + sequence.value + '∶1'],
        vt: ['宽波', '定位连续第 3 个宽 QRS', '宽 QRS ' + PVC_QRS_MS + ' ms'],
      }[condition]
      return { start: event.start, end: event.end, time: event.time, lead, button, title, legend }
    }
    if (isSinusRate(clock.condition) || isPremature(clock.condition)) {
      const { condition, sequence } = clock
      const event = sequence.group(0).find((e) => e.time === time)!
      const sinus = isSinusRate(condition)
      const label = condition === 'pac' ? '提前的 P′ 波' : '室早宽 QRS'
      return {
        start: event.start,
        end: event.end,
        time,
        lead,
        button: sinus ? 'RR' : peerName(clock),
        title: sinus ? '定位第二个窦性 QRS' : '定位' + label,
        legend: sinus ? '示例 RR ' + Math.round(60000 / sequence.value) + ' ms' : label,
      }
    }
    const start = time - (escape ? 33 : 49)
    return {
      start,
      end: start + (escape ? 85 : 104),
      time,
      lead,
      button: escape ? '逸搏' : '漏搏',
      title: escape ? '定位首个交界性逸搏' : '定位未下传的 P 波',
      legend: escape ? '心房与心室各自激动' : '未下传的 P 波',
    }
  }
  const { condition, interval, normalEnd: start, end } = clock
  const [lead, , , time] = lesson(clock).primary
  const [button, title] = {
    avb: ['PR', 'II 导联的 PR 间期延长'],
    lbbb: ['宽 R', 'V6 的宽 R 峰'],
    rbbb: ['R′', 'V1 的末段 R′ 峰'],
    irbbb: ['R′', 'V1 的末段 R′ 峰'],
    ilbbb: ['R 峰', 'V6 延迟的 R 峰'],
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

function sequenceMoment(ms: number, clock: SequenceClock): Explanation {
  const {
    atrialMs,
    ventricularMs,
    ventricularRef,
    activation,
    index,
    pr,
    dropped,
    atrialEctopic,
    ventricularEctopic,
    rrMs,
  } = clock.sequence.frame(ms)
  const { condition, rr, sequence } = clock
  if (condition === 'af') {
    if (ventricularRef < NORMAL_END) {
      const mean = 60000 / sequence.value
      return [
        rrMs! < mean ? '较短的 RR 间期' : '较长的 RR 间期',
        '距上个 R 峰约 ' +
          Math.round(rrMs!) +
          ' ms。对比前后几拍，心室激动的间隔不规则，平均室率为 ' +
          sequence.value +
          ' 次/分。',
      ]
    }
    return [
      '心房颤动',
      '心房各处的激动不同步，找不到清晰重复的 P 波。切到 V1，观察两个 QRS 之间细小、不规则的 f 波。',
    ]
  }
  if (condition === 'afl') {
    const ratio = sequence.value
    if (ventricularRef < NORMAL_END || ventricularMs < QRS_START)
      return [
        ratio + '∶1 下传',
        '本例每 ' +
          ratio +
          ' 次心房激动有 1 次传到心室。心房率为 300 次/分，室率为 ' +
          300 / ratio +
          ' 次/分。',
      ]
    return [
      '连续的 F 波',
      '右心房内的激动沿环路反复传播。观察 II、III 和 aVF 导联，每隔 200 ms 就有一个锯齿样的 F 波。',
    ]
  }
  if (condition === 'vt') {
    if (atrialMs < 104 && (ventricularRef >= NORMAL_END || Math.abs(atrialMs - 49) < 1))
      return [
        '房室分离',
        '本例心房仍按 75 次/分独立激动。对比 P 波和宽 QRS 的位置，两者没有固定配对，也可能重叠。',
      ]
    if (ventricularRef < NORMAL_END)
      return [
        index < 2 ? '室性起搏点' : '连续宽 QRS',
        '本例由右室同一异位起点连续发出激动。每个 QRS 宽 ' +
          PVC_QRS_MS +
          ' ms，形态相似，室率为 ' +
          sequence.value +
          ' 次/分。',
      ]
    return [
      '单形性室速',
      '沿 II 导联比较相邻的宽 QRS。它们的间隔约为 ' +
        Math.round(rrMs!) +
        ' ms，主波向上，随后的 T 波向下。',
    ]
  }
  if (isSinusRate(condition)) {
    const fast = condition === 'tachy'
    if (atrialMs < 104)
      return [
        '窦房结起搏',
        '示例侧每分钟发出 ' + sequence.value + ' 次激动。沿 II 导联看，每个 P 波后都有一个窄 QRS。',
      ]
    if (index >= 2 && atrialMs < activation.qrsEnd)
      return ['逐拍下传', '本例每个 P 波都经房室结传向心室。连续比较相邻的 R 峰，间距保持一致。']
    return [
      fast ? 'RR 间期缩短' : 'RR 间期延长',
      '正常侧 RR 为 ' +
        Math.round(rr) +
        ' ms，示例侧为 ' +
        Math.round(activation.rr) +
        ' ms。同一段时间内，示例侧的心搏' +
        (fast ? '更多。' : '更少。'),
    ]
  }
  if (isPremature(condition)) {
    const pac = condition === 'pac'
    const coupling = (rr * sequence.value) / 100
    if (atrialEctopic) {
      if (atrialMs < activation.qrsStart)
        return [
          '房性早搏',
          coupling < clock.baseline.fromRef(512)
            ? '本例 II 导联的 P′ 分量向下。它与上一拍的 T 波重叠，可能只在 T 波上留下切迹。'
            : '心房异位起点提前放电。本例 II 导联的 P′ 向下，距离上个 P 波起点 ' +
              Math.round(coupling) +
              ' ms。',
        ]
      if (ventricularRef < NORMAL_END)
        return ['窄 QRS', '房早的激动仍经房室结和两侧束支下传。本例 QRS 时限保持 85 ms。']
      return ['窦房结重置', '本例从提前出现的 P′ 重新计时，再过一个基础周期出现下一次窦性 P 波。']
    }
    if (ventricularEctopic) {
      if (ventricularRef < NORMAL_END)
        return [
          '室性早搏',
          '激动从右室异位起点发出，没有引发它的 P 波。本例 QRS 增宽至 ' + PVC_QRS_MS + ' ms。',
        ]
      if (ventricularRef >= 272 && ventricularRef < 512)
        return ['反向 T 波', '本例 II 导联的室早主波向上，随后的 T 波向下。窦房结仍按原节律放电。']
      return [
        '等待下一次下传',
        '室早附近的窦性 P 波没有引出另一个 QRS。观察下一个窦性 QRS 何时出现。',
      ]
    }
    if (index === 3)
      return pac
        ? [
            '不完全代偿间歇',
            '房早前后两次窦性搏动相隔 ' +
              Math.round(rr + coupling) +
              ' ms，短于两个基础周期（' +
              Math.round(2 * rr) +
              ' ms）。',
          ]
        : [
            '完全代偿间歇',
            '室早前后两个窦性 QRS 起点相隔 ' + Math.round(2 * rr) + ' ms，恰好是两个基础周期。',
          ]
    return [
      '窦性节律',
      '先看前两拍。相邻窦性搏动间隔 ' + Math.round(rr) + ' ms，再观察第三拍从哪里提前发出。',
    ]
  }
  if (clock.condition === 'complete') {
    if (
      ventricularRef < NORMAL_END ||
      (ventricularMs >= activation.paths.his.start && ventricularMs < activation.qrsStart)
    )
      return ['交界性逸搏', '交界区独立发出激动，经希氏束和两侧束支传向心室。这个 QRS 由逸搏产生。']
    if (atrialMs < 150)
      return [
        '心房独立激动',
        '窦房结规律放电，激动在房室交界处中断。P 波有时会与 QRS 或 T 波重叠。',
      ]
    return [
      '房室分离',
      '比较相邻 P 波和相邻 QRS 的间距。两组节律各自规则，P 波和 QRS 没有固定配对。',
    ]
  }
  const first = clock.condition === 'mobitz1'
  if (dropped)
    return [
      'P 波未下传',
      first
        ? '这一拍的激动止于房室结。只有 P 波，没有随后的 QRS。下一拍恢复下传，PR 重新缩短。'
        : '本例的激动在希氏束内中断。此次 P 波后没有 QRS，跨过漏搏的 R–R 间期加倍。',
    ]
  if (index === 0)
    return ['恢复下传', '本组首个 P 波下传至心室，PR 为 ' + pr + ' ms。沿 II 导联比较后面各拍。']
  return first
    ? [
        'PR 逐渐延长',
        '房室结停留时间增加，本拍 PR 为 ' + pr + ' ms。比较绿色与橙色 QRS 起点的距离。',
      ]
    : ['PR 保持不变', '两个下传的 P 波后，QRS 都在 ' + pr + ' ms 后开始。下一次激动将突然中断。']
}

export function comparisonMoment(ms: number, clock: GuidedClock): Explanation {
  if (clock.sequence) return sequenceMoment(ms, clock)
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
    if (ref < 339) return ['心室收缩', '阻滞侧心室收缩较晚。打开「跨瓣血流」对照两侧射血的时间。']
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
  if (incomplete(condition)) {
    const right = condition === 'irbbb'
    const side = right ? '右' : '左'
    if (ms < clock.activation.paths[right ? 'rightBundle' : 'leftBundle']!.start)
      return [
        side + '束支延迟',
        '两条束支都能下传。本例在' + side + '束支起始处增加等待时间，对侧先激动。',
      ]
    if (ref < NORMAL_END)
      return right
        ? ['右室稍晚激动', '右束支仍有激动下传。观察 V1 末段的 R′ 波，以及 I 和 V6 的宽 S 波。']
        : [
            '左室稍晚激动',
            '左束支仍有激动下传。V1 出现深 S 波，I、V6 的 R 峰推迟，V6 起始无 q 波。',
          ]
    if (ref >= 272 && ref < 512)
      return [
        '心室复极',
        right
          ? '本例 V1 的 T 波向下，与末段 R′ 波方向相反。'
          : '本例 V6 的 T 波与主波方向相反。观察两侧复极过程。',
      ]
    return [
      '两侧均已下传',
      '本例的 QRS 为 ' +
        Math.round(clock.end - clock.start) +
        ' ms。两侧都保留快传导，未启用跨室间隔慢路。',
    ]
  }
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
    `观察两侧房室瓣的开放顺序。${slow}束支阻滞改变${slow}室激动的路径和时间，${slow}室仍会收缩和泵血。`,
  ]
}

export function feature(
  lead: number,
  condition: Condition,
): [label: string, ref: number] | undefined {
  if (condition === 'irbbb') {
    if (lead === 6 || lead === 7) return ['R′', IRBBB_R_PRIME]
    if (lead === 0 || lead === 11) return ['宽 S', 219]
  }
  if (condition === 'ilbbb') {
    if (lead === 6) return ['深 S', 206]
    if ([0, 9, 10, 11].includes(lead)) return ['R 峰', ILBBB_R]
  }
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

interface PhaseDetail {
  phase: number
  concurrent?: number
  leading?: 'lv' | 'rv'
  detail?: Explanation
}

// Flow sets the mechanical phase on each side. Only the two closed-valve
// phases need the rising vs falling part of that ventricle's elastance.
export function sideDetail(s: BeatState, condition: Condition, gates: ValveState): PhaseDetail {
  function mechanical(t: number, inlet: number, outlet: number) {
    if (outlet > 0) return 4
    if (inlet > 0) return 6
    const { onset, peak, end } = ventricularTiming
    // After a long PR or a dropped beat both valves may be closed while
    // elastance is still at rest. There is no isovolumic pressure rise yet.
    if (t < onset || t >= end) return -1
    return t < peak ? 3 : 5
  }
  const rv = s.rv ?? s
  const left = mechanical(s.t, gates.mitral.flow, gates.aortic.flow)
  const right = mechanical(rv.t, gates.tricuspid.flow, gates.pulmonary.flow)
  const active = condition === 'lbbb' ? rv : s
  if ((left === 6 || left < 0) && (right === 6 || right < 0) && active.phase < 3) {
    if (s.rv && active.phase === 2) {
      const [first, last] = condition === 'lbbb' ? ['右', '左'] : ['左', '右']
      return {
        phase: 2,
        detail: ['心室激动', `${first}束支继续下传，激动经室间隔心肌传向${last}室。`],
      }
    }
    if (left === 6 && right === 6 && active.phase < 2) return { phase: active.phase, concurrent: 6 }
    return { phase: active.phase }
  }
  if (left === right) {
    if (left < 0)
      return { phase: -1, detail: ['充盈暂停', '房室瓣已关闭，心室尚未开始下一次收缩。'] }
    return { phase: left }
  }
  // Order the cyclic transitions 6 → 3 → 4 → 5 → 6 by observed valve
  // events, even when electrical activation was synchronous.
  const leftFirst = right < 0 || left === right + 1 || ((left === 3 || left === 4) && right === 6)
  const leading = leftFirst ? 'lv' : 'rv'
  const [phase, concurrent] = leftFirst ? [left, right] : [right, left]
  const [first, last, inlet, otherInlet, outlet, otherOutlet] = leftFirst
    ? ['左', '右', '二尖瓣', '三尖瓣', '主动脉瓣', '肺动脉瓣']
    : ['右', '左', '三尖瓣', '二尖瓣', '肺动脉瓣', '主动脉瓣']
  let detail: Explanation
  if (concurrent < 0) {
    const action = ['等容收缩', '射血', '等容舒张', '充盈'][phase - 3]
    return {
      phase,
      leading,
      detail: [first + '室' + action, `${first}室正在${action}，${last}室充盈暂停。`],
    }
  }
  if (phase === 4 && concurrent === 6)
    detail = [first + '室开始射血', `${outlet}已经开放，${last}室仍有血液经${otherInlet}流入。`]
  else if (phase === 3)
    detail = [first + '室等容收缩', `${inlet}已经关闭，${last}室仍有血液经${otherInlet}流入。`]
  else if (phase === 4)
    detail = [
      first + '室开始射血',
      `${outlet}开始开放。${last}室仍在等容收缩，${otherOutlet}尚未开放。`,
    ]
  else if (phase === 5)
    detail = [first + '室等容舒张', `${outlet}已关闭，${last}室仍通过${otherOutlet}射血。`]
  else
    detail = [
      first + '室开始充盈',
      `${inlet}开始开放，${last}室仍在等容舒张，${otherInlet}尚未开放。`,
    ]
  return { phase, concurrent, leading, detail }
}

export const REPLAY_SPEED = 0.1

// Stops use wall time so a dropped frame cannot skip a landmark.
export function replayAt(elapsed: number, clock: GuidedClock) {
  if (clock.sequence) {
    const { span, group } = clock.sequence
    if (isArrhythmia(clock.condition)) {
      const targets = lesson(clock).findings.map((finding) => finding[3])
      const stops = group(0)
        .filter((e) => e.kind === 'qrs' && e.time < targets[2] && !targets.includes(e.time))
        .map((e) => [e.time, 500])
      for (const time of targets) stops.push([time, 1500])
      return replaySteps(
        elapsed,
        0,
        stops.sort((a, b) => a[0] - b[0]),
        0.25,
      )
    }
    const stops = group(0)
      .map((e) => [e.time < span ? e.time : e.start, e.dropped ? 1700 : 750])
      .sort((a, b) => a[0] - b[0])
    // Stay through the pause, then show conduction resuming in the next group.
    if (clock.condition === 'mobitz1' || clock.condition === 'mobitz2')
      stops.push([span - 150, 800], [clock.sequence.jump(span, 193), 1100])
    if (isPremature(clock.condition)) {
      const { findings } = lesson(clock)
      const last = findings[2][3]
      const highlights = group(0)
        .filter((e) => !e.dropped && e.time < findings[0][3])
        .map((e) => [e.time, 550])
      return replaySteps(
        elapsed,
        0,
        [
          ...highlights,
          [findings[0][3], 1600],
          [findings[1][3], 1250],
          [last - 300, 950],
          [last, 1400],
        ],
        0.25,
      )
    }
    return replaySteps(elapsed, 0, stops, 0.25)
  }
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
      : incomplete(condition)
        ? [
            [ms(condition === 'irbbb' ? 201 : 206), 1100],
            [lesson(clock).primary[3], 1500],
            [normalEnd, 1000],
            [end, 1100],
          ].sort((a, b) => a[0] - b[0])
        : [
            [ms(condition === 'lbbb' ? LBBB_QS : 193), 1300],
            [normalEnd, 1600],
            [ms(condition === 'lbbb' ? LBBB_R : R_PRIME), 1800],
            [end, 1100],
          ]
  return replaySteps(elapsed, clock.start, [...stops, [ms(412), 0]], REPLAY_SPEED)
}
function replaySteps(elapsed: number, at: number, stops: number[][], speed: number) {
  for (const [next, pause] of stops) {
    const travel = (next - at) / speed
    if (elapsed < travel) return { time: at + elapsed * speed, done: false }
    elapsed -= travel
    if (elapsed < pause) return { time: next, done: false }
    elapsed -= pause
    at = next
  }
  return { time: at, done: true }
}
