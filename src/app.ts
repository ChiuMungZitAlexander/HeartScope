import { anatomy } from './anatomy.ts'
import { conduction, presets, type Example } from './conduction.ts'
import { lessonPanel } from './lesson.ts'
import { lesson, replayAt, REPLAY_SPEED } from './comparison.ts'
import { rhythm } from './rhythm.ts'
import { wrap } from './signal.ts'
import { timeline } from './timeline.ts'
import { navigation, annotate } from './view.ts'
import { $, setText } from './dom.ts'
import { setupIcons, setIcon } from './icons.ts'
import { setupLayers } from './layers.ts'
import type { Scene } from './comparison.ts'
import modelData from '../heart.json'

setupIcons()
const guide = $('guide'),
  panel = $('panel')
function drawer(open: boolean) {
  panel.classList.toggle('show', open)
  $('shade').hidden = !open
  $('panelOpen').setAttribute('aria-expanded', String(open))
  if (open) $('panelClose').focus()
}
$('panelOpen').onclick = $('miniPhase').onclick = () => drawer(true)
$('panelClose').onclick = $('shade').onclick = () => drawer(false)
const collapsed = matchMedia('(max-width:930px),(max-height:650px)')
collapsed.onchange = () => drawer(false)
$('help').onclick = () => guide.showModal()
$('close').onclick = () => guide.close()
guide.addEventListener('click', (e) => {
  if (e.target === guide) {
    const r = guide.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      guide.close()
  }
})
if (!document.fullscreenEnabled) $('full').hidden = true
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    $('full').hidden = true
  }
}
document.onfullscreenchange = () =>
  document.fullscreenElement
    ? setIcon($('full'), 'collapse', '退出全屏')
    : setIcon($('full'), 'expand', '全屏')
const intervals: Record<Example, number> = {
  rbbb: presets.rbbb.initial,
  lbbb: presets.lbbb.initial,
  avb: presets.avb.initial,
}
let clock = conduction(rhythm(), 'rbbb')
let refresh = true,
  t = lesson(clock).primary[3],
  playing = false,
  speed = REPLAY_SPEED,
  then: number | null = null,
  request = 0
let scene: Scene = 'compare',
  tour: number | null = null
const opts = setupLayers(invalidate)
function setBPM(value: number) {
  if (tour !== null) play(false)
  const bpm = Math.min(100, Math.max(60, Math.round(value)))
  const next = conduction(rhythm(bpm), clock.condition, intervals[clock.condition])
  const ref = (scene === 'normal' ? clock.baseline : clock).toRef(wrap(t, clock.rr))
  t = (scene === 'normal' ? next.baseline : next).fromRef(ref)
  clock = next
  panelLesson.configure(clock)
  then = null
  $('rateValue').textContent = String(bpm)
  $('bpm').value = String(bpm)
  $('bpm').style.setProperty('--fill', ((bpm - 60) / 40) * 100 + '%')
  $('bpm').setAttribute('aria-valuetext', bpm + ' 次/分')
  $('slower').disabled = bpm === 60
  $('faster').disabled = bpm === 100
  invalidate()
}
$('bpm').oninput = () => setBPM(Number($('bpm').value))
$('slower').onclick = () => setBPM(clock.bpm - 1)
$('faster').onclick = () => setBPM(clock.bpm + 1)
const canvas = $('heart'),
  peer = $('heartB')
const view = navigation(canvas, invalidate, peer)
interface Pane {
  canvas: HTMLCanvasElement
  blocked: boolean
  labels: ReturnType<typeof annotate>
  model?: ReturnType<typeof anatomy>
  lost?: boolean
}
const panes: Pane[] = [
  {
    canvas,
    blocked: false,
    labels: annotate($('tags'), (ref) => seekInBeat(clock.baseline.fromRef(ref)), canvas),
  },
  { canvas: peer, blocked: true, labels: annotate($('tagsB'), jump, peer) },
]
const trace = timeline({
  seek,
  seekInBeat,
  jump,
  change: invalidate,
  isPlaying: () => playing,
  pause: () => play(false),
  closePanel: () => drawer(false),
  focusIcon: (on) =>
    setIcon($('focus'), on ? 'collapse' : 'expand', on ? '返回心脏与心电图' : '展开心电图'),
})
const panelLesson = lessonPanel((ms, lead) => {
  if (lead !== undefined) trace.showKey(lead)
  seekInBeat(ms)
})
function invalidate(repaint = true) {
  if (repaint) refresh = true
  if (!request && !document.hidden) request = requestAnimationFrame(frame)
}
function frame(now: number) {
  request = 0
  const previousTime = t
  if (playing && then != null) {
    const delta = Math.max(0, now - then)
    if (tour === null) t += delta * speed
    else {
      tour += Math.min(delta, 180)
      const step = replayAt(tour, clock)
      t = step.time
      if (step.done) play(false)
    }
  }
  then = now
  if (tour !== null && !refresh && t === previousTime) {
    invalidate(false)
    return
  }
  refresh = false
  const ms = wrap(t, clock.rr)
  const s = clock.baseline.state(ms)
  const delayed = scene === 'normal' ? null : clock.state(ms)
  if (!$('app').classList.contains('focused')) {
    for (const pane of panes) {
      if (!pane.model || pane.lost || !pane.canvas.clientWidth) continue
      const state = pane.blocked ? delayed : s
      if (!state) continue
      const condition = pane.blocked ? clock.condition : 'normal'
      const project = pane.model.draw(
        state,
        opts,
        view,
        condition,
        pane.blocked ? clock.toRef(ms) : s.t,
      )
      pane.labels(project, opts, view, scene === 'compare', condition)
    }
  }
  if (delayed) {
    const right = delayed.rv ?? delayed
    updateValve('tricuspid', right.av)
    updateValve('pulmonary', right.sl)
    if (scene === 'compare') panelLesson.draw(clock, ms)
  }
  trace.draw(delayed ?? s, t, clock, playing)
  if (playing) invalidate(false)
}
function play(p: boolean) {
  if (tour !== null) {
    tour = null
    replayLabel(false)
  }
  if (p) trace.closeMeasure()
  playing = p
  then = null
  setIcon($('play'), p ? 'pause' : 'play', p ? '暂停' : '播放')
  invalidate()
}
function seek(ms: number, fromChart = false) {
  if (!fromChart) trace.resetCursor()
  t = ms
  play(false)
}
function seekInBeat(ms: number) {
  seek(t - wrap(t, clock.rr) + ms)
}
function jump(ref: number, mechanical = false) {
  const timing =
    scene === 'normal' || (mechanical && clock.condition !== 'avb') ? clock.baseline : clock
  seekInBeat(timing.fromRef(ref))
}
function step(by: number) {
  seek(t + by)
}
$('play').onclick = () => play(!playing)
$('prev').onclick = () => step(-10)
$('next').onclick = () => step(10)
const rates = [...document.querySelectorAll<HTMLButtonElement>('#speeds button')]
function setRate(rate: number) {
  if (tour !== null) play(false)
  speed = rate
  rates.forEach((el) => el.setAttribute('aria-pressed', String(Number(el.value) === speed)))
  then = null
}
rates.forEach((b) => (b.onclick = () => setRate(Number(b.value))))
setRate(REPLAY_SPEED)
let tabNavigation = false
document.addEventListener('pointerdown', () => (tabNavigation = false))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') tabNavigation = true
  if (guide.open || !(e.target instanceof HTMLElement)) return
  if (e.key === 'Escape') {
    if (panel.classList.contains('show')) drawer(false)
    else trace.escape()
    return
  }
  if (
    e.target.tagName === 'INPUT' ||
    e.target.tagName === 'SELECT' ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey
  )
    return
  if (
    e.code === 'Space' &&
    !(e.target.tagName === 'BUTTON' && tabNavigation && e.target.id !== 'play')
  ) {
    e.preventDefault()
    if (!e.repeat) play(!playing)
  }
  if (e.target === $('plot') && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault()
    trace.selectNext(e.key === 'ArrowDown' ? 1 : -1)
  }
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    e.preventDefault()
    if (e.key === 'Home' || e.key === 'End')
      seek(t - wrap(t, clock.rr) + (e.key === 'Home' ? 0 : clock.rr - 0.001))
    else step(e.key === 'ArrowLeft' ? -10 : 10)
  }
})
document.onvisibilitychange = () => {
  then = null
  if (document.hidden) {
    cancelAnimationFrame(request)
    request = 0
  } else invalidate()
}
function updateValve(id: 'tricuspid' | 'pulmonary', amount: number) {
  $(id).classList.toggle('open', amount > 0)
  setText(id, amount > 0 ? '开放' : '关闭')
}
function syncStatus() {
  const failed = panes.find((p) => p.canvas.clientWidth && (!p.model || p.lost))
  $('loading').hidden = !failed
  if (failed)
    $('loading').textContent = failed.lost
      ? '正在等待浏览器恢复三维渲染。'
      : '无法启动三维渲染。请在支持 WebGL 2 的浏览器中打开。'
}
function resize() {
  for (const { model, canvas, lost } of panes) {
    if (model && !lost && canvas.clientWidth && canvas.clientHeight)
      model.resize(canvas.clientWidth, canvas.clientHeight)
  }
  syncStatus()
  invalidate()
}
function setScene(next: Scene) {
  if (tour !== null) play(false)
  scene = next
  $('app').dataset.scene = scene
  document
    .querySelectorAll<HTMLButtonElement>('button[data-scene]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scene === scene)))
  setText('avName', scene === 'normal' ? '房室瓣' : '二尖瓣')
  setText('slName', scene === 'normal' ? '半月瓣' : '主动脉瓣')
  $('interval').disabled = scene === 'normal'
  panelLesson.configure(clock)
  trace.setScene(scene, clock)
  drawer(false)
  resize()
}
$('example').onchange = () => {
  const next = $('example').value
  if (next !== 'avb' && next !== 'lbbb' && next !== 'rbbb') return
  clock = conduction(clock.baseline, next, intervals[next])
  setScene(scene === 'normal' ? 'compare' : scene)
  const [lead, , , time] = lesson(clock).primary
  trace.selectFeatureLead(lead)
  seekInBeat(time)
}
function adjustInterval(value: number) {
  if (tour !== null) play(false)
  const { condition, baseline } = clock
  intervals[condition] = value
  clock = conduction(baseline, condition, value)
  panelLesson.configure(clock)
  invalidate()
}
$('interval').oninput = () => adjustInterval($('interval').valueAsNumber)
$('resetInterval').onclick = () => adjustInterval(presets[clock.condition].initial)
function replayLabel(active: boolean) {
  $('replay').setAttribute('aria-pressed', String(active))
  $('replayText').textContent = active ? '停止回放' : '分步回放'
}
$('replay').onclick = () => {
  if (tour !== null) {
    play(false)
    return
  }
  trace.showKey(lesson(clock).primary[0])
  setRate(REPLAY_SPEED)
  seek(clock.start)
  play(true)
  tour = 0
  replayLabel(true)
}
for (const control of document.querySelectorAll('#ribbon button,#ribbon select')) {
  control.addEventListener(
    control.tagName === 'SELECT' ? 'change' : 'click',
    () => {
      if (tour !== null) play(false)
    },
    true,
  )
}
const observer = new ResizeObserver(resize)
for (const pane of panes) {
  const { canvas } = pane
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    pane.lost = true
    play(false)
    syncStatus()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    pane.lost = false
    resize()
  })
  try {
    pane.model = anatomy(canvas, modelData)
  } catch (error) {
    console.error(error)
  }
  observer.observe(canvas)
}
observer.observe($('trace'))
document.querySelectorAll<HTMLButtonElement>('button[data-scene]').forEach((b) => {
  const next = b.dataset.scene
  if (next === 'normal' || next === 'blocked' || next === 'compare')
    b.onclick = () => setScene(next)
})
$('example').value = clock.condition
setBPM(75)
setScene('compare')
trace.showKey(6)
play(false)
