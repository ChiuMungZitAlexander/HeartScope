import { peerName, type Scene } from './comparison.ts'
import type { ComparisonClock } from './conduction.ts'
import { axes, chambers, curveModel, curveReading, ventricle } from './curves.ts'
import { $, setText, formatTenth } from './dom.ts'
import { hemodynamics, type Chamber } from './hemodynamics.ts'
import { perfusion, type Artery } from './perfusion.ts'
import { territories } from './territories.ts'
import { LEADS } from './leads.ts'
import { wrap, type Signals } from './signal.ts'

type Track = { y: number; h: number }
type Range = { min: number; max: number }
type Context = CanvasRenderingContext2D
const font = '"Avenir Next","PingFang SC","Microsoft YaHei",sans-serif'
const voltage = { min: -2.5, max: 2.5 }
const ink = (peer: boolean) => (peer ? '#ffb370' : '#6de9d6')

function ordinate(track: Track, scale: Range, value: number) {
  const pad = scale === voltage ? 2 : Math.min(9, track.h * 0.16)
  return track.y + pad + ((track.h - 2 * pad) * (scale.max - value)) / (scale.max - scale.min)
}

function line(ctx: Context, x: number, y: number, u: number, v: number) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(u, v)
  ctx.stroke()
}

// Draw both signals on the same physical time axis. Each source wraps on
// its own repeat period, including partial samples at either window edge.
function trace(
  plot: {
    ctx: Context
    view: ReturnType<typeof axes>
    start: number
    span: number
    color: string
    dashed: boolean
  },
  row: Track,
  range: Range,
  data: Float64Array,
  timing: { step: number; period: number },
) {
  const { ctx, view, start, span, color, dashed } = plot
  const { step, period } = timing
  const fill = row !== view.ecg
  const { x, w } = view
  const phase = wrap(start, period) / step
  const count = data.length - 1
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, row.y, w, row.h)
  ctx.clip()
  ctx.beginPath()
  const first = Math.floor(phase)
  const stop = Math.ceil(phase + span / step)
  for (let i = first; i <= stop; i++) {
    const px = x + ((i - phase) * step * w) / span
    const py = ordinate(row, range, data[i % count])
    if (i === first) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.strokeStyle = color
  ctx.lineWidth = fill ? 1.8 : 1.35
  if (dashed) ctx.setLineDash([5, 3])
  ctx.stroke()
  if (fill && !dashed) {
    const fade = ctx.createLinearGradient(0, row.y, 0, row.y + row.h)
    fade.addColorStop(0, color + '26')
    fade.addColorStop(1, color + '02')
    ctx.lineTo(x + w, row.y + row.h)
    ctx.lineTo(x, row.y + row.h)
    ctx.fillStyle = fade
    ctx.fill()
  }
  ctx.restore()
}

function grid(
  ctx: Context,
  view: ReturnType<typeof axes>,
  model: ReturnType<typeof curveModel>,
  lead: number,
  span: number,
  height: number,
) {
  const { x, w, end, pressure, quantity, ecg } = view
  const bottom = quantity.y + quantity.h
  const divisions = Math.max(2, Math.floor(w / 88))
  const major =
    [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((v) => span / v <= divisions) ??
    10000
  ctx.fillStyle = '#081729'
  ctx.fillRect(x, 0, w, bottom)
  ctx.textBaseline = 'middle'
  ctx.font = '11px ' + font
  ctx.fillStyle = '#94aec5'
  ctx.textAlign = 'right'
  if (height - bottom >= 16) ctx.fillText('ms', x - 8, height - 7)
  for (let i = 0; (i * major) / 4 <= span; i++) {
    const t = (i * major) / 4
    const px = x + (w * t) / span
    ctx.strokeStyle = i % 4 ? '#10293d' : '#233e55'
    ctx.lineWidth = 0.8
    line(ctx, px, 0, px, bottom)
    if (height - bottom >= 16 && i % 4 === 0) {
      ctx.textAlign = i === 0 ? 'left' : px > end - 16 ? 'right' : 'center'
      ctx.fillText(String(t), px, height - 7)
    }
  }
  function labels(row: Track, scale: Range, name: string, unit: string) {
    const middle = row.y + row.h / 2
    ctx.textAlign = 'left'
    ctx.font = '600 12px ' + font
    ctx.fillStyle = '#c9dcec'
    ctx.fillText(name, 1, middle - 7)
    ctx.font = '11px ' + font
    ctx.fillStyle = '#91abc4'
    ctx.fillText(unit, 1, middle + 7)
    ctx.textAlign = 'right'
    const steps = row.h >= 125 ? 4 : 2
    for (let i = 0; i <= steps; i++) {
      const v = scale.min + ((scale.max - scale.min) * i) / steps
      const y = ordinate(row, scale, v)
      ctx.strokeStyle = '#234057'
      line(ctx, x, y, end, y)
      if ((row === ecg && i === steps / 2) || (row !== ecg && (row.h >= 53 || !i || i === steps)))
        ctx.fillText(String(+v.toFixed(1)), x - 8, y)
    }
  }
  if (ecg) labels(ecg, voltage, LEADS[lead], 'mV')
  labels(pressure, model.pressure, model.coronary ? '主动脉' : '压力', 'mmHg')
  if (model.coronary) labels(quantity, model.quantity, '流量', 'mL/min')
  else labels(quantity, model.quantity, '容积', 'mL')
}

export function curvePanel() {
  const table = $('pump')
  const selector = $('chamber')
  let chamber: Chamber
  let artery: Artery | null = null
  let showingLoss = false
  let model: ReturnType<typeof curveModel>
  let view: ReturnType<typeof axes>
  let lead: number
  let series: Signals[]
  const fields = ['pressure', 'volume', 'edv', 'esv', 'strokeVolume', 'cardiacOutput'] as const

  function paint(
    ctx: Context,
    w: number,
    h: number,
    start: number,
    span: number,
    clock: ComparisonClock,
    scene: Scene,
    selected: number,
    normal: Signals,
    blocked: Signals,
    branch: Artery | null,
  ) {
    lead = selected
    chamber = selector.value as Chamber
    artery = branch
    view = axes(w, h)
    model = curveModel(clock, scene, artery ?? chamber)
    series = model.series.map((s) => (s.peer ? blocked : normal))
    if (table.tBodies[0].hidden !== !!artery) {
      table.tBodies[0].hidden = !!artery
      table.tBodies[1].hidden = !artery
      table.setAttribute('aria-label', artery ? '冠脉灌注模拟' : '心腔读数与心室泵血量模拟')
    }
    setText('pumpPeer', peerName(clock))
    if (artery) {
      const { abbr, region } = territories[artery]
      showingLoss = !!clock.stenosis && scene !== 'normal'
      setText('gradientLabel', showingLoss ? '远端压差' : '灌注压差')
      $('gradientRow').title = showingLoss
        ? '主动脉压减去狭窄压降和有效背压'
        : '主动脉压减去所选分支的有效背压'
      setText('lossLabel', showingLoss ? '狭窄压降' : '三支合计')
      setText('lossUnit', showingLoss ? 'mmHg' : 'mL/min')
      $('lossRow').title = showingLoss ? '血流通过狭窄段时的压力损失' : '三支冠脉当前的流量之和'
      setText('layoutText', abbr + ' · ' + region)
      setText('tip', '拖动定位　↑ ↓ 切换冠脉')
    } else {
      const name = chambers[chamber]
      const side = chambers[ventricle(chamber)]
      for (const node of table.querySelectorAll('[data-chamber]'))
        if (node.textContent !== name) node.textContent = name
      for (const node of table.querySelectorAll('[data-ventricle]'))
        if (node.textContent !== side) node.textContent = side
      setText('layoutText', name + ' · ' + (view.ecg ? LEADS[lead] + ' 导联' : '压容曲线'))
      setText('tip', '拖动定位　↑ ↓ 切换心腔')
    }
    setText('scaleText', '窗口 ' + Math.round(span) + ' ms')
    ctx.clearRect(0, 0, w, h)
    grid(ctx, view, model, lead, span, h)
    for (const [i, s] of model.series.entries()) {
      const plot = {
        ctx,
        view,
        start,
        span,
        color: ink(s.peer),
        dashed: s.peer && scene === 'compare',
      }
      if (view.ecg) {
        const signals = series[i]
        const values = signals.cache(start, span, false)[lead]
        trace(plot, view.ecg, voltage, values, { step: signals.step, period: signals.rr })
      }
      trace(plot, view.pressure, model.pressure, s.trace.pressure, s.trace)
      trace(plot, view.quantity, model.quantity, s.trace.quantity, s.trace)
    }
  }

  function overlay(ctx: Context, time: number, start: number, span: number, sweep: boolean) {
    const x = view.x + ((time - start) * view.w) / span
    const bottom = view.quantity.y + view.quantity.h
    if (sweep) {
      ctx.fillStyle = '#071729bf'
      ctx.fillRect(x, 0, view.end - x, bottom)
    }
    ctx.lineWidth = 1
    ctx.strokeStyle = '#e8f7ffab'
    line(ctx, x, 0, x, bottom)
    const readings = []
    for (const [i, s] of model.series.entries()) {
      const column = s.peer ? 2 : 1
      const side = s.peer ? $('pumpPeer').textContent : '正常'
      const body = table.tBodies[artery ? 1 : 0]
      function write(v: number, index: number) {
        const cell = body.rows[index].cells[column]
        const value = artery ? formatTenth(v) : v.toFixed(index === 5 ? 2 : 1)
        if (cell.textContent !== value) cell.textContent = value
        return value
      }
      function marker(y: number) {
        ctx.beginPath()
        ctx.arc(x, y, i ? 3 : 4, 0, Math.PI * 2)
        ctx.fillStyle = ink(s.peer)
        ctx.fill()
        ctx.strokeStyle = '#081729'
        ctx.stroke()
      }
      if (view.ecg) marker(ordinate(view.ecg, voltage, series[i].read(lead, time)))
      if (artery) {
        const p = perfusion(s.clock, time)
        const { backPressure, gradient, pressureDrop, flow, mean } = p[artery]
        const extra = showingLoss ? pressureDrop : p.lad.flow + p.lcx.flow + p.rca.flow
        const values = [p.aorta, backPressure, gradient, extra, flow, mean].map(write)
        readings.push(
          `${side}，${territories[artery].name}，主动脉压 ${values[0]} mmHg，灌注压差 ${values[2]} mmHg，流量 ${values[4]} mL/min，平均 ${values[5]} mL/min`,
        )
        marker(ordinate(view.pressure, model.pressure, p.aorta))
        marker(ordinate(view.quantity, model.quantity, flow))
      } else {
        const current = curveReading(s.clock, chamber, time)
        const values = fields.map((key, index) => write(current[key], index))
        readings.push(
          `${side}，${chambers[chamber]}压力 ${values[0]} mmHg，容积 ${values[1]} mL，${chambers[ventricle(chamber)]}每搏量 ${values[4]} mL，平均心输出量 ${values[5]} L/min`,
        )
        marker(ordinate(view.pressure, model.pressure, current.pressure))
        marker(ordinate(view.quantity, model.quantity, current.volume))
      }
    }
    return readings.join('。')
  }
  function tooltip(time: number) {
    return model.series
      .map((s) => {
        const side = s.peer ? $('pumpPeer').textContent : '正常'
        if (artery) {
          const p = perfusion(s.clock, time)
          return `${side}　${p.aorta.toFixed(1)} mmHg　${formatTenth(p[artery].flow)} mL/min`
        }
        const value = hemodynamics(s.clock, time)[chamber]
        return side + '　' + value.pressure.toFixed(1) + ' mmHg　' + value.volume.toFixed(1) + ' mL'
      })
      .join('\n')
  }
  return { paint, overlay, tooltip, bounds: () => view }
}
