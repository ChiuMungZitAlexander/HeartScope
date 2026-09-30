import { peerName, type Scene } from './comparison.ts'
import type { ComparisonClock } from './conduction.ts'
import { $, setText, formatTenth } from './dom.ts'
import { hemodynamics, valveState, type Hemodynamics, type ValveState } from './hemodynamics.ts'

// Preserve the sign near a pressure crossover, even below the display precision.
function signed(value: number) {
  if (value === 0) return '0.0'
  if (Math.abs(value) < 0.05) return value > 0 ? '>0' : '<0'
  return (value > 0 ? '+' : '') + value.toFixed(1)
}

function renderTable(table: HTMLTableElement) {
  const pressure = table.rows[1].cells
  const amount = table.rows[2].cells
  const opening = table.rows[3].cells
  function update(cell: HTMLTableCellElement, text: string) {
    if (cell.textContent !== text) cell.textContent = text
  }
  return (data: Hemodynamics | ValveState) => {
    if ('la' in data) {
      for (const [i, chamber] of [data.la, data.lv, data.ra, data.rv].entries()) {
        update(pressure[i + 1], chamber.pressure.toFixed(1))
        update(amount[i + 1], chamber.volume.toFixed(1))
      }
      return
    }
    const { mitral, aortic, tricuspid, pulmonary } = data
    for (const [i, valve] of [mitral, aortic, tricuspid, pulmonary].entries()) {
      const { flow, gradient, opening: fraction } = valve
      update(pressure[i + 1], signed(gradient))
      update(amount[i + 1], formatTenth(flow))
      update(opening[i + 1], fraction > 0 && fraction < 0.005 ? '<1' : (fraction * 100).toFixed(0))
      amount[i + 1].classList.toggle('open', fraction > 0)
    }
  }
}

function updateGate(id: string, opening: number) {
  const open = opening > 0
  $(id).classList.toggle('open', open)
  setText(id, open ? '开放' : '关闭')
}

export function hemodynamicsPanel(invalidate: () => void) {
  const panel = $('hemodynamics')
  const chambers = $('hemoToggle')
  const valves = $('valveToggle')
  const normal = panel.querySelector('table')!
  const peer = normal.cloneNode(true) as HTMLTableElement
  peer.querySelector('strong')!.id = 'hemoPeer'
  peer.setAttribute('aria-labelledby', 'hemoPeer')
  panel.append(peer)
  const drawNormal = renderTable(normal)
  const drawPeer = renderTable(peer)
  const labels = [...panel.querySelectorAll<HTMLElement>('[data-valve]')].map((cell) => ({
    cell,
    chamber: cell.textContent,
    valve: cell.dataset.valve!,
  }))
  let showValves = false
  function toggle(next: boolean) {
    panel.hidden = !panel.hidden && showValves === next
    showValves = next
    panel.classList.toggle('valves', showValves)
    for (const { cell, chamber, valve } of labels) cell.textContent = showValves ? valve : chamber
    chambers.setAttribute('aria-pressed', String(!panel.hidden && !showValves))
    valves.setAttribute('aria-pressed', String(!panel.hidden && showValves))
    invalidate()
  }
  chambers.onclick = () => toggle(false)
  valves.onclick = () => toggle(true)
  return (clock: ComparisonClock, time: number, scene: Scene) => {
    // The layer drawer follows the selected example in a paired view.
    const timing = scene === 'normal' ? clock.baseline : clock
    const current = valveState(timing, time)
    updateGate('av', current.mitral.opening)
    updateGate('sl', current.aortic.opening)
    updateGate('tricuspid', current.tricuspid.opening)
    updateGate('pulmonary', current.pulmonary.opening)
    if (panel.hidden) return
    if (scene === 'compare')
      drawNormal(showValves ? valveState(clock.baseline, time) : hemodynamics(clock.baseline, time))
    const data = showValves ? current : hemodynamics(timing, time)
    if (scene === 'normal') drawNormal(data)
    else {
      setText('hemoPeer', peerName(clock))
      drawPeer(data)
    }
  }
}
