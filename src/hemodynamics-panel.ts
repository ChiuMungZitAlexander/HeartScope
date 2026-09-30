import { peerName, type Scene } from './comparison.ts'
import type { ComparisonClock } from './conduction.ts'
import { $, setText } from './dom.ts'
import { hemodynamics, type Hemodynamics } from './hemodynamics.ts'

function renderTable(table: HTMLTableElement) {
  const pressure = table.rows[1].cells
  const amount = table.rows[2].cells
  function update(cell: HTMLTableCellElement, value: number) {
    const text = value.toFixed(1)
    if (cell.textContent !== text) cell.textContent = text
  }
  return ({ la, lv, ra, rv }: Hemodynamics) => {
    for (const [i, chamber] of [la, lv, ra, rv].entries()) {
      update(pressure[i + 1], chamber.pressure)
      update(amount[i + 1], chamber.volume)
    }
  }
}

export function hemodynamicsPanel(invalidate: () => void) {
  const panel = $('hemodynamics')
  const chambers = $('hemoToggle')
  const normal = panel.querySelector('table')!
  const peer = normal.cloneNode(true) as HTMLTableElement
  peer.querySelector('strong')!.id = 'hemoPeer'
  peer.setAttribute('aria-labelledby', 'hemoPeer')
  panel.append(peer)
  const drawNormal = renderTable(normal)
  const drawPeer = renderTable(peer)
  chambers.onclick = () => {
    panel.hidden = !panel.hidden
    chambers.setAttribute('aria-pressed', String(!panel.hidden))
    invalidate()
  }
  return (clock: ComparisonClock, time: number, scene: Scene) => {
    if (panel.hidden) return
    if (scene !== 'blocked') drawNormal(hemodynamics(clock.baseline, time))
    if (scene !== 'normal') {
      setText('hemoPeer', peerName(clock))
      drawPeer(hemodynamics(clock, time))
    }
  }
}
