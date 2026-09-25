import { anatomy } from './anatomy.ts'
import { withRightDelay } from './cycle.ts'
import { comparisonMoment, qrsTiming, replayAt } from './comparison.ts'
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
let refresh = true,
  t = 265,
  playing = false,
  speed = 0.1,
  then: number | null = null,
  request = 0,
  clock = rhythm(75)
let scene: Scene = 'compare',
  tour: number | null = null
const opts = setupLayers(invalidate)
function setBPM(value: number) {
  if (tour !== null) play(false)
  const bpm = Math.min(100, Math.max(60, Math.round(value)))
  const next = rhythm(bpm)
  const at = clock.toRef(wrap(t, clock.rr))
  t = next.fromRef(at)
  clock = next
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
  { canvas, blocked: false, labels: annotate($('tags'), jump, canvas) },
  { canvas: peer, blocked: true, labels: annotate($('tagsB'), jump, peer) },
]
const trace = timeline({
  seek,
  jump,
  change: invalidate,
  isPlaying: () => playing,
  pause: () => play(false),
  closePanel: () => drawer(false),
  focusIcon: (on) =>
    setIcon($('focus'), on ? 'collapse' : 'expand', on ? '返回心脏与心电图' : '展开心电图'),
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
  const s = clock.state(wrap(t, clock.rr))
  const delayed = scene === 'normal' ? null : withRightDelay(s, clock)
  if (!$('app').classList.contains('focused')) {
    for (const pane of panes) {
      if (!pane.model || pane.lost || !pane.canvas.clientWidth) continue
      const state = pane.blocked ? delayed : s
      if (!state) continue
      const condition = pane.blocked ? 'rbbb' : 'normal'
      const project = pane.model.draw(state, opts, view, condition, s.t)
      pane.labels(project, opts, view, scene === 'compare', condition)
    }
  }
  if (delayed) {
    updateValve('tricuspid', delayed.rv.av)
    updateValve('pulmonary', delayed.rv.sl)
    if (scene === 'compare') {
      const [heading, detail] = comparisonMoment(s.t)
      const { elapsed, normal, blocked } = qrsTiming(clock, wrap(t, clock.rr))
      setText('difference', '相差 ' + (blocked - normal) + ' ms')
      const bar = $('barCursor')
      bar.hidden = elapsed < 0 || elapsed > blocked
      if (!bar.hidden) bar.style.left = (100 * elapsed) / blocked + '%'
      for (const button of findings) {
        const selected = Math.abs(s.t - Number(button.dataset.ref)) < 0.5
        button.classList.toggle(
          'selected',
          selected && (!button.dataset.channel || $('lead').value === button.dataset.channel),
        )
      }
      setText('pointTitle', heading)
      setText('pointBody', detail)
      setText('sinceQRS', (elapsed >= 0 ? '+' : '−') + Math.abs(elapsed) + ' ms')
    }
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
function jump(ref: number) {
  const origin = t - wrap(t, clock.rr)
  seek(origin + clock.fromRef(ref))
}
function step(by: number) {
  seek(t + by)
}
$('play').onclick = () => play(!playing)
$('prev').onclick = () => step(-10)
$('next').onclick = () => step(10)
const rates = [...document.querySelectorAll<HTMLButtonElement>('#speeds button')]
function setRate(b: HTMLButtonElement) {
  if (tour !== null) play(false)
  speed = parseFloat(b.textContent)
  rates.forEach((el) => el.setAttribute('aria-pressed', String(el === b)))
  then = null
}
rates.forEach((b) => (b.onclick = () => setRate(b)))
setRate(rates[0])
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
  trace.setScene(scene)
  drawer(false)
  resize()
}
const findings = Array.from(document.querySelectorAll<HTMLButtonElement>('#lesson [data-ref]'))
for (const button of findings)
  button.onclick = () => {
    if (button.dataset.channel) {
      trace.showKey(Number(button.dataset.channel))
    }
    jump(Number(button.dataset.ref))
  }
function replayLabel(active: boolean) {
  $('replay').setAttribute('aria-pressed', String(active))
  $('replayText').textContent = active ? '停止回放' : '分步回放'
}
$('replay').onclick = () => {
  if (tour !== null) {
    play(false)
    return
  }
  trace.showKey(6)
  setRate(rates[0])
  jump(160)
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
  if (next === 'normal' || next === 'rbbb' || next === 'compare') b.onclick = () => setScene(next)
})
setBPM(75)
setScene('compare')
trace.showKey(6)
play(false)
