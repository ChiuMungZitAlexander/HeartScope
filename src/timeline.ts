import type { ComparisonClock } from './conduction.ts'
import { phases } from './cycle.ts'
import { plainMoment, plainPhases } from './plain.ts'
import { chartFor, initialChart, lessonId, type ChartView, type Edition } from './edition.ts'
import { curvePanel } from './curve-panel.ts'
import { coronaryRefs } from './ischemia.ts'
import { arteries, territories } from './territories.ts'
import type { Artery } from './perfusion.ts'
import { valveState } from './hemodynamics.ts'
import { LEADS, QRS_START, NORMAL_END, BUNDLE_END, PVC_QRS_MS, FLUTTER_PERIOD } from './leads.ts'
import {
  traceBoxes,
  feature,
  keyLeads,
  sideDetail,
  traceHighlight,
  hasBundleBlock,
  peerName,
} from './comparison.ts'
import {
  signals,
  wrap,
  sampleAt,
  sequenceActivity,
  sequenceLabels,
  sequenceFocus,
  rrIntervals,
} from './signal.ts'
import { isArrhythmia, isPremature, isSinusRate, type SequenceFrame } from './sequence.ts'

import { $, setText as text, context2d } from './dom.ts'
import type { BeatState } from './cycle.ts'
import type { Layout, Scene, TraceBox } from './comparison.ts'
import type { Signals } from './signal.ts'
import type { Rhythm } from './rhythm.ts'

// The normal pane can have a different clock. A fixed window in AF is
// the mean cycle length, not an assertion that successive beats are equal.
export function beatWindow(clock: Rhythm) {
  const { condition, sequence, rr } = clock
  if (sequence && (isSinusRate(condition) || isArrhythmia(condition))) {
    const span = condition === 'afl' ? FLUTTER_PERIOD * sequence.value : 60000 / sequence.value
    return { span, label: condition === 'af' ? '平均周期' : '单拍' }
  }
  return { span: rr, label: isPremature(condition) ? '参考周期' : '单拍' }
}

// A premature atrial beat resets the atrial clock. A longer PR delays
// the ventricle without prolonging atrial contraction. In VT the atrial
// phase can also take precedence during independent ventricular filling.
export function concurrentPhase(clock: ComparisonClock, phase: number, frame?: SequenceFrame) {
  const { condition } = clock
  if (!frame || condition === 'af' || condition === 'afl') return -1
  if (phase < 2) return -1
  const source =
    isSinusRate(condition) || condition === 'vt' ? frame.activation : clock.baseline.activation
  if (frame.atrialMs >= source.qrsStart) return -1
  return frame.atrialMs < phases[1][0] ? 0 : 1
}

interface TimelineControls {
  changeArtery(artery: Artery): void
  seek(time: number, fromChart?: boolean): void
  seekInBeat(ms: number): void
  jump(ref: number, mechanical?: boolean): void
  change(): void
  isPlaying(): boolean
  pause(): void
  closePanel(): void
  focusIcon(active: boolean): void
}

interface Caliper {
  lead: number
  a: number
  b: number | null
}
interface Drag {
  id: number
  x: number
  y: number
  b: Pick<TraceBox, 'x' | 'w' | 'lead'>
  start: number
  moved: boolean
}
interface Tap {
  x: number
  y: number
  time: number
  lead: number
}
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
const format = (v: number, digits = 2) =>
  (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)
function line(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, v: number) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(u, v)
  ctx.stroke()
}
function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string) {
  ctx.fillStyle = ink
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}
const font = '"Avenir Next","PingFang SC","Microsoft YaHei",sans-serif'

export function timeline(api: TimelineControls) {
  const { seek, change, jump } = api
  const plot = $('plot'),
    g = context2d(plot),
    base = document.createElement('canvas'),
    bg = context2d(base)
  const curves = curvePanel()
  const chamber = $('chamber')
  const toggle = $('curveToggle')
  const ecgLabel = plot.getAttribute('aria-label')!
  const perfusionToggle = $('perfusionToggle')
  const arteryButtons = Array.from($('arteries').querySelectorAll('button'))
  let plotting: 'chamber' | 'perfusion' | null = null
  let edition: Edition | undefined
  const views: Partial<Record<Edition, ChartView>> = {}
  let artery: Artery = 'lad'
  const selectedArtery = () => (plotting === 'perfusion' ? artery : null)
  const layoutButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-layout]'))
  const waveButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-wave]'))
  const atrialKey = waveButtons.find((b) => b.dataset.wave === '49')!
  const stops = phases.map(([, title, , ref]) => {
    const b = document.createElement('button')
    b.textContent = title
    b.onclick = () => jump(ref, true)
    $('stops').appendChild(b)
    return b
  })
  const tooltip = $('tooltip'),
    badge = $('measurement')
  let clock: ComparisonClock, normal: Signals, blocked: Signals
  let highlight: ReturnType<typeof traceHighlight>
  const leads = () => keyLeads(clock.condition, clock.stenosis?.artery)
  let scene: Scene = 'normal',
    mode = 'fixed',
    layout: Layout = 'grid',
    previous: Layout = 'grid',
    selected = 1,
    vol = false,
    focused = false
  let boxes: TraceBox[] = [],
    w = 0,
    h = 0,
    dpr = 1,
    span = 800,
    start = 0,
    hold: number | null = null,
    lastPhase = '',
    dirty = true
  let measure = false,
    caliper: Caliper | null = null,
    drag: Drag | null = null,
    tap: Tap | null = null
  const groupOption = $('windowSize').querySelector<HTMLOptionElement>('option[value="group"]')!
  const beatOption = $('windowSize').querySelector<HTMLOptionElement>('option[value="beat"]')!
  let remembered: ChartView['windows'] = { key: 'beat', grid: 'beat', list: 'beat', single: 'beat' }
  let displaySpan = 800
  let beatSpan = 800
  for (const [i, name] of LEADS.entries()) $('lead').add(new Option(name, String(i)))
  const comparing = () => scene === 'compare'
  const series = (box: TraceBox) => (box.blocked ? blocked : normal)
  const ink = (box: TraceBox) => (box.blocked ? '#ffb370' : '#6de9d6')
  function reading(lead: number, time: number, digits = 2) {
    const n = format(normal.read(lead, time), digits),
      r = format(blocked.read(lead, time), digits)
    return (
      (comparing() ? '正常 ' + n + '　' + peerName(clock) + ' ' + r : scene === 'blocked' ? r : n) +
      ' mV'
    )
  }
  function setScene(next: Scene, model: ComparisonClock) {
    scene = next
    resetClock(model)
    measuring(false)
  }
  function setEdition(next: Edition) {
    if (next === edition) return
    if (edition)
      views[edition] = {
        lesson: lessonId(clock),
        layout,
        previous,
        plotting,
        volume: vol,
        mode,
        windows: remembered,
      }
    edition = next
    const view = chartFor(next, clock, views[next])
    layout = view.layout
    previous = view.previous
    plotting = view.plotting
    vol = view.volume
    mode = view.mode
    remembered = view.windows
    $('volume').setAttribute('aria-pressed', String(vol))
    $('mode').value = mode
    $('windowSize').value = remembered[layout]
    const basic = next === 'basic'
    text('leadTitle', basic ? '心电图' : '12 导联')
    text('gridTitle', basic ? '12 导联' : '3×4')
    stops.forEach((b, i) => (b.textContent = basic ? plainPhases[i] : phases[i][1]))
    if (layout === 'key' && !leads().includes(selected)) choose(leads()[0])
    drag = tap = null
    hold = null
    lastPhase = ''
    measuring(false)
    stopTitles(0)
    showLayout()
    redraw()
  }
  function clearMeasure() {
    caliper = null
    badge.hidden = !measure
    if (measure) $('measurementText').textContent = '在同一导联点两次，或拖动测量'
  }
  function measuring(on: boolean) {
    measure = on
    tooltip.hidden = true
    $('measure').setAttribute('aria-pressed', String(on))
    if (on) api.pause()
    clearMeasure()
    change()
  }
  function choose(i: number) {
    selected = i
    if (layout === 'key' && !leads().includes(selected)) setLayout('single')
    $('lead').value = String(selected)
    dirty = true
    if (caliper && caliper.lead !== selected) clearMeasure()
    change()
  }
  $('lead').onchange = () => choose(Number($('lead').value))
  function redraw() {
    tooltip.hidden = true
    dirty = true
    change()
  }
  function windowChanged() {
    hold = null
    clearMeasure()
    remembered[layout] = $('windowSize').value
    redraw()
  }
  // Keep the active ECG layout, lead, time window and cursor behind the
  // curves. A lesson jump can change the reference lead without exiting.
  function showLayout() {
    $('app').dataset.layout = plotting ? 'curves' : layout
    $('app').toggleAttribute('data-perfusion', plotting === 'perfusion')
    toggle.setAttribute('aria-pressed', String(plotting === 'chamber'))
    perfusionToggle.setAttribute('aria-pressed', String(plotting === 'perfusion'))
    perfusionToggle.setAttribute(
      'aria-label',
      plotting === 'perfusion' ? '冠脉灌注，返回心电图' : '冠脉灌注',
    )
    for (const b of layoutButtons)
      b.setAttribute('aria-pressed', String(!plotting && b.dataset.layout === layout))
    plot.setAttribute(
      'aria-label',
      plotting === 'perfusion'
        ? '拖动冠脉灌注曲线定位，上下键切换冠脉'
        : plotting
          ? '拖动压力与容积曲线定位，上下键切换心腔'
          : ecgLabel,
    )
    $('tip').textContent = layout === 'single' ? '双击返回多导联' : '拖动定位　双击放大'
    api.closePanel()
  }
  function toggleCurves(next: typeof plotting) {
    if (edition === 'basic' && next) return
    plotting = plotting === next ? null : next
    drag = tap = null
    measuring(false)
    showLayout()
    redraw()
  }
  toggle.onclick = () => toggleCurves('chamber')
  perfusionToggle.onclick = () => toggleCurves('perfusion')
  function syncArtery(next: Artery) {
    artery = next
    for (const button of arteryButtons)
      button.setAttribute('aria-pressed', String(button.dataset.artery === next))
  }
  function selectArtery(next: Artery) {
    if (clock.stenosis && clock.stenosis.artery !== next) return api.changeArtery(next)
    syncArtery(next)
    redraw()
  }
  for (const button of arteryButtons) {
    const id = button.dataset.artery as Artery
    const { name, abbr, region, color } = territories[id]
    button.style.setProperty('--artery', color)
    button.title = name + ' ' + abbr + ' 供血区示意 · ' + region
    button.onclick = () => selectArtery(id)
  }
  chamber.onchange = redraw
  function setLayout(next: Layout) {
    if (next === layout && boxes.length) return
    if (next === 'single') previous = layout
    layout = next
    if (next === 'key') choose(leads().includes(selected) ? selected : leads()[0])
    showLayout()
    $('windowSize').value = remembered[layout]
    windowChanged()
  }
  function showKey(i: number) {
    setLayout(edition === 'basic' || clock.sequence ? 'single' : 'key')
    choose(i)
    $('mode').value = mode = 'fixed'
    $('windowSize').value = clock.sequence ? 'group' : 'beat'
    windowChanged()
  }
  function focus(on: boolean) {
    focused = on
    $('app').classList.toggle('focused', on)
    $('focus').setAttribute('aria-pressed', String(on))
    api.focusIcon(on)
    api.closePanel()
    redraw()
  }
  layoutButtons.forEach((b) => {
    const l = b.dataset.layout
    if (l === 'key' || l === 'single' || l === 'grid' || l === 'list')
      b.onclick = () => {
        if (plotting) toggleCurves(null)
        setLayout(l)
      }
  })
  waveButtons.forEach(
    (b) =>
      (b.onclick = () => {
        if (clock.stenosis && plotting && (b.id === 'featureKey' || b.dataset.wave === '412'))
          toggleCurves(null)
        if (b.id !== 'featureKey') return jump(Number(b.dataset.wave))
        if (highlight.lead !== undefined) choose(highlight.lead)
        api.seekInBeat(highlight.time)
      }),
  )
  $('focus').onclick = () => focus(!focused)
  $('mode').onchange = () => {
    mode = $('mode').value
    windowChanged()
  }
  $('windowSize').onchange = windowChanged
  $('volume').onclick = () => {
    vol = !vol
    $('volume').setAttribute('aria-pressed', String(vol))
    redraw()
  }
  $('measure').onclick = () => measuring(!measure)
  $('clear').onclick = () => {
    if (caliper) {
      clearMeasure()
      change()
    } else measuring(false)
  }
  choose(selected)
  setLayout('grid')
  function resetClock(newClock: ComparisonClock) {
    const followPrimary = clock && selected === leads()[0]
    if (clock?.baseline !== newClock.baseline) normal = signals(newClock.baseline)
    if (clock !== newClock) blocked = signals(newClock)
    if (clock?.sequence?.kind !== newClock.sequence?.kind) {
      remembered = initialChart(edition ?? 'basic', newClock).windows
      $('windowSize').value = remembered[layout]
    }
    clock = newClock
    if (clock.stenosis) syncArtery(clock.stenosis.artery)
    groupOption.hidden = groupOption.disabled = !clock.sequence
    displaySpan = clock.sequence?.span ?? clock.rr
    const timing = scene === 'normal' ? clock.baseline : clock
    const beat = beatWindow(timing)
    beatSpan = beat.span
    beatOption.textContent = beat.label
    const af = timing.condition === 'af'
    const flutter = timing.condition === 'afl'
    atrialKey.textContent = af ? '基线' : flutter ? 'F 波' : 'P 波'
    atrialKey.title = af ? '定位基线上的细小 f 波' : flutter ? '定位房扑 F 波' : 'P 波，心房去极化'
    stops[0].hidden = stops[1].hidden = af || flutter
    const keys = leads()
    if (layout === 'key' && (followPrimary || !keys.includes(selected))) choose(keys[0])
    $('keyLayout').title = keys.map((i) => LEADS[i]).join('、')
    highlight = traceHighlight(clock)
    text('bandKey', highlight.legend)
    text('featureKey', highlight.button)
    $('featureKey').title = highlight.title
    lastPhase = ''
    drag = tap = null
    if (!clock.sequence) stopTitles(0)
    $('rr').textContent = String(Math.round(displaySpan))
    plot.setAttribute('aria-valuemax', String(Math.round(displaySpan)))
    hold = null
    clearMeasure()
    redraw()
  }
  function stopTitles(time: number) {
    const timing = scene === 'normal' ? clock.baseline : clock
    for (let i = 0; i < stops.length; i++) {
      if (stops[i].hidden) continue
      const [, title, , ref] = phases[i]
      const at = timing.sequence
        ? timing.sequence.jump(time, ref, true)
        : time - wrap(time, timing.rr) + timing.mechanicalTime(ref)
      const label =
        edition === 'basic'
          ? '查看' + plainPhases[i]
          : title + ' · ' + Math.round(wrap(at, displaySpan)) + ' ms'
      if (stops[i].title !== label) stops[i].title = label
    }
  }
  function detail(s: BeatState, time: number) {
    const timing = scene === 'normal' ? clock.baseline : clock
    const { p, f, baseline, qrs, t, feature, cue, frame } = activity(time)
    const gates = valveState(timing, time)
    const { phase, concurrent, leading, detail } = sideDetail(s, timing.condition, gates)
    if (edition === 'basic') {
      $('rightIn').classList.toggle('flowing', gates.tricuspid.flow > 0)
      $('rightOut').classList.toggle('flowing', gates.pulmonary.flow > 0)
      $('leftIn').classList.toggle('flowing', gates.mitral.flow > 0)
      $('leftOut').classList.toggle('flowing', gates.aortic.flow > 0)
    }
    const vt = timing.condition === 'vt'
    const other = concurrentPhase(clock, phase, frame)
    const ectopic = frame?.atrialEctopic ? 1 : frame?.ventricularEctopic ? 2 : 0
    const phaseKey = [phase, concurrent, detail?.[0], other, ectopic].join('/')
    if (lastPhase !== phaseKey) {
      lastPhase = phaseKey
      if (edition === 'basic') {
        const moment = plainMoment(timing, phase, concurrent, leading)
        text('nowTitle', moment.title)
        text('nowText', moment.body)
      }
      const [name, description] = detail ?? [phases[phase][1], phases[phase][2]]
      let explain = description
      if (phase === 0 && frame?.atrialEctopic)
        explain = '本例由心房低位的异位灶提前发出激动，形成 P′ 波。'
      if (vt && (phase === 0 || phase === 1))
        explain = '本例窦房结独立驱动心房，心室按更快的节律激动。'
      if (phase === 2 && frame?.ventricularEctopic)
        explain = vt
          ? '本例由右心室连续发出激动，形成形态相似的宽 QRS 波群。'
          : '本例由右心室提前发出激动，形成宽大的 QRS 波群。'
      if (phase < 2 && concurrent === 6) explain += '此时心室正在充盈。'
      else if (other >= 0) {
        const atrial = other === 0 && frame?.atrialEctopic ? '心房异位激动' : phases[other][1]
        explain += '此时也有' + atrial + '。'
      }
      text('phase', name)
      text('explain', explain)
      $('miniPhaseText').textContent = name
      stops.forEach((b, i) => {
        const active = i === phase || i === concurrent || i === other
        b.classList.toggle('current', active)
        b.setAttribute('aria-current', active ? 'step' : 'false')
      })
    }
    if (clock.sequence) stopTitles(time)
    const waves: Record<string, boolean> = {
      '49': p || f || baseline,
      '193': qrs,
      '412': t,
      feature,
    }
    for (const b of waveButtons) b.classList.toggle('active', waves[b.dataset.wave ?? ''])
    text('electrical', cue)
    const ms = Math.round(wrap(time, displaySpan))
    text('ms', String(ms))
    text('elapsed', ms + ' ms')
    plot.setAttribute('aria-valuenow', String(ms))
    if (plotting) return
    if (edition === 'basic') {
      plot.setAttribute(
        'aria-valuetext',
        LEADS[selected] + ' 导联，' + ms + ' 毫秒，' + $('nowTitle').textContent,
      )
      return
    }
    text('voltage', reading(selected, time))
    plot.setAttribute(
      'aria-valuetext',
      LEADS[selected] +
        ' 导联，' +
        ms +
        ' 毫秒，' +
        reading(selected, time) +
        '，' +
        $('phase').textContent +
        '，' +
        cue,
    )
  }
  function activity(time: number) {
    const timing = scene === 'normal' ? clock.baseline : clock
    if (timing.sequence) return sequenceActivity(timing.sequence, time)
    const local = wrap(time, clock.rr)
    const ref = timing.toRef(local)
    const beforeP = local < timing.activation.pStart
    const bundle = hasBundleBlock(timing.condition)
    const stop = bundle ? BUNDLE_END : NORMAL_END
    const startT = clock.stenosis ? coronaryRefs.tStart : bundle ? 339 : 272
    const cue = beforeP
      ? '窦房结放电后　等待心房激动'
      : ref < 104
        ? 'P 波　心房去极化'
        : ref < QRS_START
          ? 'PR 段　房室传导'
          : ref < stop
            ? !clock.free && ref >= NORMAL_END
              ? 'QRS 末段　' + (timing.condition === 'lbbb' ? '左' : '右') + '室延迟激动'
              : 'QRS　心室去极化'
            : ref < startT
              ? 'ST 段'
              : ref < 512
                ? 'T 波　心室复极'
                : 'TP 段　舒张间期'
    return {
      frame: undefined,
      p: !beforeP && ref < 104,
      f: false,
      baseline: false,
      qrs: ref >= QRS_START && ref < stop,
      t: ref >= startT && ref < 512,
      feature:
        scene !== 'normal' &&
        (clock.free
          ? Math.abs(local - highlight.start) < 0.5
          : local >= highlight.start && local < highlight.end),
      cue,
    }
  }
  const voltageY = (box: TraceBox, v: number) => box.mid - v * box.h * 0.335
  const xAt = (box: TraceBox, t: number) => box.x + ((t - start) * box.w) / span
  function size() {
    w = plot.clientWidth
    h = plot.clientHeight
    dpr = Math.min(2.5, Math.max(window.devicePixelRatio || 1, 1.75))
    plot.width = base.width = Math.round(w * dpr)
    plot.height = base.height = Math.round(h * dpr)
    for (const ctx of [g, bg]) ctx.setTransform(plot.width / w, 0, 0, plot.height / h, 0, 0)
    dirty = true
    tooltip.hidden = true
  }
  function grid(box: TraceBox, step: number, vertical: number) {
    const { x, y, w: bw, h: bh, mid, lead, cw, x0, end } = box,
      active = lead === selected
    if (active) {
      bg.fillStyle = box.blocked ? '#47352756' : '#12354183'
      bg.fillRect(x0, y, cw, bh)
      bg.fillStyle = ink(box)
      bg.fillRect(x0, y + bh * 0.19, 2.4, bh * 0.62)
    }
    bg.lineWidth = 0.7
    bg.strokeStyle = '#233950'
    line(bg, x0, y + 0.5, x0 + cw, y + 0.5)
    if (x0) line(bg, x0 + 0.5, y, x0 + 0.5, y + bh)
    const freq = step / 5
    if ((bw * freq) / span >= 5) {
      bg.strokeStyle = '#1a3346'
      for (let i = 1; i * freq < span; i++)
        if (i % 5) line(bg, x + (i * freq * bw) / span, y + 1, x + (i * freq * bw) / span, y + bh)
    }
    bg.strokeStyle = '#284055'
    for (let i = 0; i * step < span; i++)
      line(bg, x + (i * step * bw) / span, y + 1, x + (i * step * bw) / span, y + bh)
    if (bh > 132) {
      bg.strokeStyle = '#172f42'
      for (let i = -14; i <= 15; i++)
        if (i % 5) {
          const vy = voltageY(box, i / 10)
          line(bg, x, vy, end, vy)
        }
    }
    for (let j = -1; j <= 1; j += vertical) {
      const v = voltageY(box, j)
      bg.strokeStyle = Math.abs(j) < 0.01 ? '#345269' : '#1b3348'
      line(bg, x, v, end, v)
    }
    const small = cw < 160 || bh < 36
    const fs = small ? 10 : cw < 250 ? 12 : 14
    bg.fillStyle = box.stacked || scene === 'blocked' ? ink(box) : active ? '#84ffe5' : '#c5d8ec'
    bg.textAlign = 'center'
    bg.font = '600 ' + fs + 'px ' + font
    if (box.stacked && bh > 44 && cw > 170) {
      bg.font = '600 ' + (cw < 275 ? 12 : 15) + 'px ' + font
      bg.fillText(LEADS[lead], x0 + (x - x0) * 0.5, mid - 3)
      bg.font = '500 ' + (cw < 275 ? 10 : 11) + 'px ' + font
      bg.fillText(box.blocked ? peerName(clock) : '正常', x0 + (x - x0) * 0.5, mid + 12)
      if (edition !== 'basic' && layout === 'single' && cw > 450 && bh > 110) {
        bg.fillStyle = '#9fb6ce'
        bg.font = '11px ' + font
        bg.textAlign = 'right'
        for (const v of [-1, 1])
          bg.fillText((v > 0 ? '+' : '') + v + ' mV', x - 7, voltageY(box, v) + 3)
      }
    } else if (edition !== 'basic' && layout === 'single' && cw > 450) {
      bg.textAlign = 'left'
      bg.fillText(LEADS[lead], x0 + 10, y + 18)
      bg.fillStyle = '#90aac3'
      bg.font = '11px ' + font
      bg.textAlign = 'right'
      for (let v = -1; v <= 1; v++)
        bg.fillText((v > 0 ? '+' : '') + v + ' mV', x - 7, voltageY(box, v) + 3)
    } else bg.fillText(LEADS[lead], x0 + (x - x0) * 0.5, mid + fs * 0.26)
  }
  // Shared display scale for both hearts. The cache and cursor retain mL.
  function volumeY(box: TraceBox, ml: number) {
    return box.y + box.h * (0.82 - 0.61 * ((ml - 30) / 140))
  }
  function wave(box: TraceBox, channel: number) {
    const volume = channel === 12,
      active = box.lead === selected,
      data = series(box)
    const { x, w: bw, h: bh, end } = box
    bg.lineWidth = volume ? 1.35 : layout === 'single' ? 2.1 : bh < 42 ? 1.28 : active ? 1.95 : 1.6
    bg.strokeStyle = volume ? '#89b4ff' : box.blocked ? '#ffb370' : active ? '#83ffe1' : '#66d8cb'
    bg.lineJoin = bg.lineCap = 'round'
    if (volume) bg.setLineDash([5, 3])
    if (box.overlay) bg.setLineDash([5, 2.4])
    bg.beginPath()
    const ordinate = (value: number) => (volume ? volumeY(box, value) : voltageY(box, value))
    const { step } = data
    // Plot every sample including local extrema, even when several fall in one pixel.
    bg.moveTo(x, ordinate(data.read(channel, start)))
    const a = data.cache(start, span, volume)[channel],
      frac = wrap(start, data.rr) / step
    let n = Math.floor(frac) + 1
    const stop = span / step + frac,
      factor = (bw * step) / span
    for (; n < stop; n++) bg.lineTo(x + (n - frac) * factor, ordinate(a[n % data.count]))
    bg.lineTo(end, ordinate(data.read(channel, start + span)))
    bg.stroke()
    if (volume || box.overlay) bg.setLineDash([])
  }
  function drawBand(box: TraceBox, a: number, b: number) {
    const x = clamp(xAt(box, a), box.x, box.end)
    const end = clamp(xAt(box, b), box.x, box.end)
    if (end <= x) return
    bg.fillStyle = '#f6ad5525'
    bg.fillRect(x, box.y + 1, end - x, box.h - 1)
    if (end - x < 14) return
    bg.strokeStyle = '#ffb37055'
    bg.lineWidth = 0.85
    for (const px of [x, end]) line(bg, px, box.y + 1, px, box.y + box.h)
  }
  function markSequence(box: TraceBox, labels: ReturnType<typeof sequenceLabels>) {
    if (box.h < 34 || (!['single', 'key'].includes(layout) && box.lead !== selected)) return
    bg.font = '600 11px ' + font
    bg.textAlign = 'center'
    for (const label of labels) {
      const x = box.x + label.x
      const y = box.y + (label.qrs ? box.h - 4 : 12)
      bg.fillStyle = label.focus ? '#ffd29a' : label.qrs ? '#ffc893' : '#d3dfef'
      bg.fillText(label.text, x, y, label.width)
    }
  }
  function markIntervals(box: TraceBox, intervals: ReturnType<typeof rrIntervals>) {
    const af = clock.condition === 'af'
    const y = af ? box.y + 8 : box.y + box.h - 8
    bg.strokeStyle = '#ffb37088'
    bg.lineWidth = 1
    bg.fillStyle = '#ffc893'
    for (const { left, right, ms } of intervals) {
      const gap = right - left
      if (!af && gap < 120) break
      const middle = box.x + (left + right) / 2
      const inset = af ? 5 : 17
      if (gap >= 2 * (inset + 42)) {
        line(bg, box.x + left + inset, y, middle - 37, y)
        line(bg, middle + 37, y, box.x + right - inset, y)
      }
      const text = (gap < 76 ? '' : 'RR ') + Math.round(ms) + ' ms'
      bg.fillText(text, middle, y + 4, Math.min(gap - 8, 68))
      if (!af) break
    }
  }
  function featureLabel(box: TraceBox) {
    if (clock.free || !box.blocked || box.h < 48 || !['key', 'single'].includes(layout)) return
    const f = feature(box.lead, clock.condition)
    if (!f || (clock.rr * box.w) / span < 150) return
    const [label, t] = f
    const { rr } = clock
    for (let origin = start - wrap(start, rr); origin < start + span; origin += rr) {
      const m = origin + clock.fromRef(t)
      const x = xAt(box, m)
      // Point back toward the baseline before a deep QS. The rest of
      // this complex and its time cursor occupy the space to the right.
      const dir = label === 'QS' ? -1 : 1
      if (x < box.x + (dir < 0 ? 40 : 2) || x > box.end - (dir < 0 ? 2 : 52)) continue
      const ty = voltageY(box, blocked.read(box.lead, m))
      const y = clamp(ty + (ty < box.mid ? -2 : 10), box.y + 12, box.y + box.h - 5)
      bg.fillStyle = '#ffc893'
      bg.font = '600 12px ' + font
      bg.textAlign = dir < 0 ? 'right' : 'left'
      bg.fillText(label, x + 19 * dir, y)
      bg.strokeStyle = '#ffb370bd'
      bg.lineWidth = 1
      line(bg, x + 5 * dir, ty, x + 16 * dir, y - 3)
    }
  }
  function landmarks(box: TraceBox) {
    const data = series(box)
    if (layout !== 'single' || box.h < 86) return
    const one = (clock.rr * box.w) / span
    if (one < 99) return
    bg.font = '550 11px ' + font
    bg.textAlign = 'center'
    for (let cycle = Math.floor(start / clock.rr); cycle * clock.rr < start + span; cycle++) {
      const t0 = cycle * clock.rr
      const at = box.blocked ? clock.fromRef : clock.baseline.fromRef
      for (const [label, t] of [
        ['P', 49],
        ['QRS', 193],
        ['T', 412],
      ] as const) {
        const x = xAt(box, t0 + at(t))
        if (x < box.x + 10 || x > box.end - 14) continue
        bg.fillStyle = '#bed0e5'
        const above = voltageY(box, Math.max(0, data.read(selected, t0 + at(t))))
        const top = label === 'QRS' ? box.y + 14 : Math.max(box.y + 17, above - 13)
        const y = label === 'QRS' && above < box.y + 25 ? box.y + box.h - 8 : top
        bg.fillText(label, x, y)
      }
    }
  }
  function paint() {
    boxes = traceBoxes(
      layout,
      w,
      h,
      selected,
      scene,
      clock.condition,
      clock.free,
      clock.stenosis?.artery,
    )
    bg.clearRect(0, 0, w, h)
    const major =
      [200, 500, 1000, 2000, 5000, 10000].find((step) => (boxes[0].w * step) / span >= 36) || 10000
    const vertical = boxes[0].h < 42 ? 1 : 0.5
    const overlay = comparing() && !boxes[0].stacked
    if (edition === 'basic')
      text(
        'plainReadout',
        overlay ? '青色实线为正常心脏，橙色虚线为示例心脏' : '拖动心电图，观察同一时刻的心脏',
      )
    const volumeLabel = overlay ? '正常侧左室容积' : '左室容积'
    const volume = $('volume')
    volume.title = '在选中导联上叠加相对' + volumeLabel
    volume.setAttribute('aria-label', volumeLabel)
    text('volumeLabel', volumeLabel)
    text(
      'layoutText',
      comparing()
        ? boxes[0].stacked
          ? '双行同步'
          : '实线正常 · 虚线' + peerName(clock)
        : layout === 'key'
          ? '重点导联'
          : layout === 'grid'
            ? '模拟 · 四列同步'
            : layout === 'list'
              ? '模拟 · 12 行同步'
              : LEADS[selected] + ' 模拟导联',
    )
    text(
      'scaleText',
      '大格 ' + (major >= 1000 ? major / 1000 + ' s' : major + ' ms') + ' × ' + vertical + ' mV',
    )
    // Include peaks just outside the viewport when part of their P or
    // wide QRS band remains visible. All columns share one physical window.
    const events =
      edition === 'basic'
        ? undefined
        : clock.sequence?.events(start - PVC_QRS_MS, start + span + PVC_QRS_MS)
    const labels =
      events && sequenceLabels(events, start, span, boxes[0].w, beatSpan, clock.sequence?.kind)
    const bands = events?.filter((e) => sequenceFocus(clock.sequence?.kind, e))
    const intervals =
      events &&
      layout === 'single' &&
      boxes[0].h >= 62 &&
      (clock.condition === 'af' || isSinusRate(clock.condition))
        ? rrIntervals(events, start, span, boxes[0].w)
        : undefined
    // The experimental band may belong to the overlaid row. Paint all
    // backgrounds before either trace so the normal line keeps its contrast.
    for (const b of boxes) {
      if (!b.overlay) grid(b, major, vertical)
      if (edition === 'basic') continue
      if (bands) {
        if (b.blocked) for (const e of bands) drawBand(b, e.start, e.end)
      } else if (b.shade) {
        const { rr } = clock
        for (let origin = start - wrap(start, rr); origin < start + span; origin += rr)
          drawBand(b, origin + highlight.start, origin + highlight.end)
      }
    }
    for (const b of boxes) {
      if (!b.overlay && vol && b.lead === selected) wave(b, 12)
      wave(b, b.lead)
      if (edition === 'basic') continue
      if (b.blocked && labels) {
        markSequence(b, labels)
        if (intervals) markIntervals(b, intervals)
      } else {
        landmarks(b)
        featureLabel(b)
      }
    }
    dirty = false
  }
  function overlay(box: TraceBox, time: number) {
    const data = series(box)
    const x = xAt(box, time),
      y = voltageY(box, data.read(box.lead, time))
    const active = box.lead === selected
    if (!box.overlay && mode === 'sweep' && !measure) {
      g.fillStyle = '#071729c0'
      g.fillRect(x, box.y + 1, box.end - x, box.h - 1)
      g.fillStyle = '#7fffe214'
      g.fillRect(Math.max(box.x, x - 13), box.y + 1, Math.min(13, x - box.x), box.h - 1)
    }
    g.lineWidth = active ? 1.35 : 1
    g.strokeStyle = box.blocked ? '#ffb370cc' : active ? '#b0ffed' : '#86ded0aa'
    if (!box.overlay) line(g, x, box.y + 1, x, box.y + box.h)
    const r = active ? 3.7 : 2.35
    if (active) dot(g, x, y, 8, ink(box) + '37')
    dot(g, x, y, r + 1, '#0e2332')
    dot(g, x, y, r, active ? '#f0ffff' : ink(box))
    if (vol && active && !box.overlay) dot(g, x, volumeY(box, data.read(12, time)), 3, '#8fbaff')
    if (caliper && caliper.lead === box.lead) {
      const { a, b } = caliper
      const u = xAt(box, a),
        v = xAt(box, b ?? a)
      g.fillStyle = '#ffc04722'
      if (!box.overlay) g.fillRect(Math.min(u, v), box.y, Math.abs(v - u), box.h)
      g.strokeStyle = '#ffd599'
      g.lineWidth = 1.3
      for (const m of [a, b]) {
        if (m == null) continue
        const x = xAt(box, m),
          y = voltageY(box, data.read(selected, m))
        line(g, x, box.y + 1, x, box.y + box.h - 1)
        dot(g, x, y, 4, '#ffcf80')
      }
    }
  }
  function draw(s: BeatState, time: number, modelClock: ComparisonClock, playing: boolean) {
    if (modelClock !== clock) resetClock(modelClock)
    detail(s, time)
    if (!plot.clientWidth || !plot.clientHeight) return
    if (w !== plot.clientWidth || h !== plot.clientHeight) size()
    const window = remembered[layout]
    span = window === 'group' ? displaySpan : window === 'beat' ? beatSpan : Number(window)
    let origin = time - wrap(time, span)
    if (mode === 'scroll') {
      if (playing || hold === null || time < hold || time >= hold + span) hold = time - span * 0.86
      origin = hold
    }
    if (Math.abs(start - origin) > 1e-7) {
      dirty = true
      start = origin
    }
    if (dirty) {
      if (plotting) {
        curves.paint(
          bg,
          w,
          h,
          start,
          span,
          clock,
          scene,
          selected,
          normal,
          blocked,
          selectedArtery(),
        )
        dirty = false
      } else paint()
    }
    g.clearRect(0, 0, w, h)
    g.drawImage(base, 0, 0, w, h)
    if (plotting) {
      const reading = curves.overlay(g, time, start, span, mode === 'sweep')
      plot.setAttribute('aria-valuetext', $('elapsed').textContent + '，' + reading)
    } else for (const box of boxes) overlay(box, time)
  }
  function position(e: PointerEvent) {
    const r = plot.getBoundingClientRect()
    const x = e.clientX - r.left,
      y = e.clientY - r.top
    const b = plotting
      ? { ...curves.bounds(), lead: selected }
      : boxes.find((b) => x >= b.x0 && x < b.x0 + b.cw && y >= b.y && y < b.y + b.h)
    return { x, y, b }
  }
  function mark(ms: number) {
    if (!caliper) return
    caliper.b = ms
    const { a, b } = caliper
    const diff = (data: Signals) =>
      format(Math.abs(data.read(selected, b) - data.read(selected, a)), 3)
    const values = comparing()
      ? '正常 ' + diff(normal) + '  ' + peerName(clock) + ' ' + diff(blocked)
      : diff(scene === 'blocked' ? blocked : normal)
    $('measurementText').textContent =
      LEADS[selected] + '   Δt ' + Math.round(Math.abs(b - a)) + ' ms    ΔV ' + values + ' mV'
    change()
  }
  plot.onpointerdown = (e) => {
    if (e.button !== 0 || drag || !e.isPrimary) return
    const { b, x, y } = position(e)
    if (!b) return
    tooltip.hidden = true
    if (!plotting) choose(b.lead)
    if (x < b.x || x > b.end) return
    e.preventDefault()
    // Pointer capture suppresses native focus. Let the next arrow key
    // act on this plot without scrolling the mobile deck.
    plot.focus({ preventScroll: true })
    const m = sampleAt(b, x, start, span)
    const isDouble =
      tap &&
      tap.lead === b.lead &&
      performance.now() - tap.time < 350 &&
      Math.hypot(x - tap.x, y - tap.y) < 20
    if (isDouble && !measure && !plotting) {
      tap = null
      setLayout(
        layout === 'single'
          ? previous === 'key' && !leads().includes(selected)
            ? 'grid'
            : previous
          : 'single',
      )
      return
    }
    tap = null
    plot.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x, y, b, start, moved: false }
    if (measure) {
      if (!caliper || caliper.b !== null) {
        caliper = { lead: selected, a: m, b: null }
        $('measurementText').textContent = LEADS[selected] + '   已选起点，再点终点'
      } else mark(m)
    }
    seek(m, true)
  }
  plot.onpointermove = (e) => {
    const { b, x, y } = position(e)
    if (drag) {
      if (e.pointerId !== drag.id) return
      if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 2) return
      drag.moved = true
      const m = sampleAt(drag.b, x, drag.start, span)
      if (measure && caliper) mark(m)
      seek(m, true)
      return
    }
    if (
      !b ||
      x < b.x ||
      x > b.end ||
      e.pointerType === 'touch' ||
      measure ||
      (mode === 'scroll' && api.isPlaying())
    ) {
      tooltip.hidden = true
      return
    }
    const t = sampleAt(b, x, start, span)
    tooltip.textContent =
      edition === 'basic'
        ? LEADS[b.lead] + ' 导联　' + Math.round(wrap(t, displaySpan)) + ' ms'
        : plotting
          ? Math.round(wrap(t, displaySpan)) + ' ms\n' + curves.tooltip(t)
          : LEADS[b.lead] +
            '   ' +
            Math.round(wrap(t, displaySpan)) +
            ' ms   ' +
            reading(b.lead, t, 3)
    tooltip.hidden = false
    tooltip.style.left = clamp(x + 13, 0, w - tooltip.offsetWidth) + 'px'
    const top = y - tooltip.offsetHeight - 9
    tooltip.style.top = (top >= 0 ? top : y + 13) + 'px'
  }
  plot.onpointerleave = () => {
    tooltip.hidden = true
  }
  function release(e: PointerEvent) {
    if (drag && e.pointerId === drag.id) {
      if (!plotting && !measure && !drag.moved && e.type === 'pointerup')
        tap = { x: drag.x, y: drag.y, lead: drag.b.lead, time: performance.now() }
      drag = null
    }
  }
  for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    plot.addEventListener(evt, release)
  return {
    draw,
    setEdition,
    selectedArtery,
    selectArtery,
    showPerfusion: () => {
      if (plotting !== 'perfusion') toggleCurves('perfusion')
    },
    showECG: () => {
      if (plotting) toggleCurves(null)
    },
    setScene,
    showKey,
    selectFeatureLead: choose,
    closeMeasure: () => {
      if (measure) measuring(false)
    },
    resetCursor() {
      if (measure) measuring(false)
      if (mode === 'scroll') hold = null
    },
    escape() {
      if (measure) measuring(false)
      else if (focused) focus(false)
      else return false
      return true
    },
    selectNext(delta: number) {
      if (!plotting) return choose((selected + delta + 12) % 12)
      if (plotting === 'perfusion')
        return selectArtery(
          arteries[(arteries.indexOf(artery) + delta + arteries.length) % arteries.length],
        )
      const n = chamber.options.length
      chamber.selectedIndex = (chamber.selectedIndex + delta + n) % n
      redraw()
    },
  }
}
