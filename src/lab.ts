import {
  freeExperiment,
  presetParameters,
  presets,
  type GuidedClock,
  type NormalClock,
  type Example,
  type ExperimentClock,
} from './conduction.ts'
import { $, setText } from './dom.ts'
import { nodeNames, pathNames } from './lesson.ts'
import { AtrialOverlapError, type NetworkParameters, type NodeId, type PathId } from './network.ts'
import type { Rhythm } from './rhythm.ts'

type Target = { kind: 'node'; id: NodeId } | { kind: 'path'; id: PathId }
const av: Target = { kind: 'node', id: 'av' }
const key = (target: Target) => target.kind + ':' + target.id
const windowOf = (clock: ExperimentClock, target: Target) =>
  target.kind === 'node' ? clock.activation.nodes[target.id] : clock.activation.paths[target.id]

function targetLabel(target: Target, parameters: NetworkParameters) {
  if (target.kind === 'node') {
    const dwell = parameters.nodeDelayMs?.[target.id]
    const name = nodeNames[target.id]
    if (dwell !== undefined) return name + ' · 已调 ' + dwell + ' ms'
    return target.id === 'av' ? name + ' · 随心率' : name
  }
  const name = pathNames[target.id]
  const { speed = 1, delayMs = 0 } = parameters.paths?.[target.id] ?? {}
  const changes = []
  if (speed !== 1) changes.push(speed.toFixed(2) + '×')
  if (delayMs) changes.push('+' + delayMs + ' ms')
  return changes.length ? name + ' · 已调 ' + changes.join(' ') : name
}

function configureRange(input: HTMLInputElement, value: number, label: string) {
  input.value = String(value)
  const fraction =
    (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min))
  input.style.setProperty('--fill', 100 * fraction + '%')
  input.setAttribute('aria-valuetext', label)
}

function metrics(clock: ExperimentClock, seek: (ms: number) => void) {
  const base = clock.baseline.activation,
    trial = clock.activation
  const width = (span: typeof trial) => span.qrsEnd - span.qrsStart
  const pr = (span: typeof trial) => span.qrsStart - span.pStart
  const delta = (value: number) =>
    Math.round(value) > 0 ? '+' + Math.round(value) : String(Math.round(value))
  setText('labPR', String(Math.round(pr(trial))))
  setText('labQRS', String(Math.round(width(trial))))
  setText('prDelta', delta(pr(trial) - pr(base)))
  setText('qrsDelta', delta(width(trial) - width(base)))
  setText('exampleTitle', '实验侧')
  setText('normalMetric', 'QRS')
  setText('exampleMetric', 'QRS')
  setText('normalMs', String(Math.round(width(base))))
  setText('exampleMs', String(Math.round(width(trial))))
  $('heartB').setAttribute('aria-label', '实验侧心脏模型。点击房室结或束支标注可选择实验参数。')
  $('locatePR').onclick = () => seek(trial.qrsStart)
  $('locateQRS').onclick = () => seek(trial.qrsEnd)
  const horizon = Math.ceil(Math.max(base.qrsEnd, trial.qrsEnd) / 50) * 50
  for (const [id, act] of [
    ['baseTimes', base],
    ['trialTimes', trial],
  ] as const) {
    const button = $(id)
    button.style.setProperty('--start', (100 * act.qrsStart) / horizon + '%')
    button.style.setProperty('--width', (100 * width(act)) / horizon + '%')
    const label = Math.round(act.qrsStart) + '–' + Math.round(act.qrsEnd)
    button.lastElementChild!.textContent = label
    button.title = '定位 QRS 区间中点 · ' + label + ' ms'
    button.onclick = () => seek((act.qrsStart + act.qrsEnd) / 2)
  }
}

// Commit only complete, renderable beats. Unreachable branches retain their
// overrides so a temporary interruption is reversible.
export function experimentPanel(
  intervals: Record<Example, number>,
  update: (next: ExperimentClock) => void,
  seek: (ms: number) => void,
) {
  const select = $('labTarget'),
    delay = $('labDelay'),
    speed = $('labSpeed')
  const targets = new Map<string, Target>()
  for (const kind of ['node', 'path'] as const) {
    const group = document.createElement('optgroup')
    group.label = kind === 'node' ? '节点停留' : '路径传播'
    const names = kind === 'node' ? nodeNames : pathNames
    for (const [id, label] of Object.entries(names)) {
      const item = { kind, id } as Target
      targets.set(key(item), item)
      group.append(new Option(label, key(item)))
    }
    select.add(group)
  }
  let parameters: NetworkParameters = {}
  let current: ExperimentClock
  let target: Target = av

  function message(text = '') {
    $('labError').hidden = !text
    setText('labError', text)
  }
  function renderTarget() {
    const span = windowOf(current, target)
    if (!span) return
    const node = target.kind === 'node'
    const editablePath = target.kind === 'path' ? parameters.paths?.[target.id] : undefined
    const dwell = target.kind === 'node' ? parameters.nodeDelayMs?.[target.id] : undefined
    const auto = node && target.id === 'av' && dwell === undefined
    const ms = node ? (dwell ?? span.end - span.start) : (editablePath?.delayMs ?? 0)
    const ratio = editablePath?.speed ?? 1
    const delayText = Math.round(ms) + ' ms'
    const speedText = ratio.toFixed(2) + '×'
    const label = node ? '节点停留' : '起始延迟'
    select.value = key(target)
    $('labClear').disabled = node ? dwell === undefined : !editablePath
    $('labSpeedRow').hidden = node
    setText('delayLabel', label)
    delay.max = node && target.id === 'av' ? '160' : '80'
    configureRange(delay, ms, delayText)
    configureRange(speed, ratio, speedText)
    setText('delayReadout', delayText)
    setText('speedReadout', speedText)
    setText('labSpan', Math.round(span.start) + '–' + Math.round(span.end) + ' ms')
    $('labLocate').onclick = () => seek((span.start + span.end) / 2)
    setText(
      'labNote',
      auto
        ? '房室结停留随心率变化。拖动后固定时长，单项复位可恢复自动。'
        : node
          ? '停留时间会推迟从该节点发出的所有下游激动。'
          : '速度只影响本段传播，起始延迟单独计算。最晚激动决定 QRS 终点。',
    )
  }
  function render() {
    $('labBlock').value =
      parameters.block ??
      (parameters.incomplete === 'leftBundle'
        ? 'ilbbb'
        : parameters.incomplete === 'rightBundle'
          ? 'irbbb'
          : 'none')
    for (const option of select.options) {
      const item = targets.get(option.value)!
      option.disabled = !windowOf(current, item)
      const text = targetLabel(item, parameters)
      if (option.text !== text) option.text = text
    }
    if (!windowOf(current, target)) target = av
    metrics(current, seek)
    renderTarget()
  }

  function apply(base: Rhythm, next: NetworkParameters, focus = target) {
    let candidate: ExperimentClock
    try {
      candidate = freeExperiment(base, next)
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      message(
        error instanceof AtrialOverlapError
          ? 'P 波与 QRS 重叠。已保留原值，请缩短心房传播或延长房室结停留。'
          : '本拍剩余时间不足。已保留原值，请减小延迟、加快传播或降低心率。',
      )
      render()
      return null
    }
    message()
    current = candidate
    target = focus
    parameters = next
    render()
    return current
  }
  function edit(next: NetworkParameters, focus?: Target) {
    const clock = apply(current.baseline, next, focus)
    if (clock) update(clock)
  }
  function choose(next: Target) {
    if (!windowOf(current, next)) return
    target = next
    message()
    renderTarget()
  }
  select.onchange = () => choose(targets.get(select.value)!)
  $('labBlock').onchange = () => {
    const block = $('labBlock').value
    const next = { ...parameters }
    delete next.block
    // Switching away from a delay removes that preset's waiting time.
    // Preserve the speed and all other free edits.
    const paths = { ...parameters.paths }
    if (next.incomplete) {
      const speed = paths[next.incomplete]?.speed
      if (speed && speed !== 1) paths[next.incomplete] = { speed }
      else delete paths[next.incomplete]
      delete next.incomplete
      next.paths = paths
    }
    if (block === 'irbbb' || block === 'ilbbb') {
      const id = block === 'irbbb' ? 'rightBundle' : 'leftBundle'
      const preset = presetParameters(block, intervals[block])
      paths[id] = { ...paths[id], ...preset.paths?.[id] }
      return edit({ ...next, incomplete: id, paths }, { kind: 'path', id })
    }
    if (block === 'leftBundle' || block === 'rightBundle') next.block = block
    edit(next)
  }
  function presetTarget(source: Example): Target {
    if (source === 'avb') return av
    const id = source === 'irbbb' ? 'rightBundle' : source === 'ilbbb' ? 'leftBundle' : 'freeWall'
    return { kind: 'path', id }
  }
  $('labSource').onchange = () => {
    const source = $('labSource').value as Example
    $('labSource').value = ''
    if (Object.hasOwn(presets, source))
      edit(presetParameters(source, intervals[source]), presetTarget(source))
  }
  $('labReset').onclick = () => edit({}, av)
  function adjust(field: 'speed' | 'delayMs' | 'reset') {
    if (target.kind === 'node') {
      const nodeDelayMs = { ...parameters.nodeDelayMs }
      if (field === 'reset' || (target.id !== 'av' && !delay.valueAsNumber))
        delete nodeDelayMs[target.id]
      else nodeDelayMs[target.id] = delay.valueAsNumber
      edit({ ...parameters, nodeDelayMs })
    } else {
      const paths = { ...parameters.paths }
      const settings = { ...paths[target.id] }
      if (field === 'speed') settings.speed = speed.valueAsNumber
      if (field === 'delayMs') settings.delayMs = delay.valueAsNumber
      if (field === 'reset' || ((settings.speed ?? 1) === 1 && !settings.delayMs))
        delete paths[target.id]
      else paths[target.id] = settings
      const next = { ...parameters, paths }
      if (next.incomplete === target.id && !paths[target.id]?.delayMs) delete next.incomplete
      edit(next)
    }
  }
  $('labClear').onclick = () => adjust('reset')
  delay.oninput = () => adjust('delayMs')
  speed.oninput = () => adjust('speed')

  function enter(lesson: GuidedClock | NormalClock) {
    if (!current) {
      if (lesson.condition === 'normal') return apply(lesson.baseline, {}, av)!
      if (lesson.sequence) {
        const first = apply(lesson.baseline, {}, av)!
        message('自由实验按单拍调参，已从正常传导开始。返回教学可继续多拍示例。')
        return first
      }
      const id = lesson.condition
      return apply(
        lesson.baseline,
        presetParameters(id, intervals[id]),
        id === 'irbbb' || id === 'ilbbb' ? presetTarget(id) : av,
      )!
    }
    // The shared heart rate may have changed during a teaching lesson.
    return apply(lesson.baseline, parameters) ?? current
  }
  return { enter, changeRate: (base: Rhythm) => apply(base, parameters), choose }
}
