import { $ } from './dom.ts'
import { icon } from './icons.ts'
import type { LayerKey, LayerOptions } from './anatomy.ts'
import type { Artery } from './perfusion.ts'

const defaults: LayerOptions = {
  labels: true,
  artery: null,
  opacity: 0.56,
  wall: true,
  cavity: true,
  vessels: true,
  coronary: true,
  valves: true,
  electric: true,
  motion: true,
  blood: true,
}

// Keep advanced layer edits intact while showing a consistent introduction.
export function plainLayers(opts: LayerOptions, artery: Artery | null): LayerOptions {
  return { ...defaults, plain: true, labels: opts.labels, coronary: !!artery, artery }
}

export function setupLayers(invalidate: () => void) {
  const opts = { ...defaults }
  const entries: [LayerKey, string, string, string][] = [
    ['wall', '心肌壁', '#f799a6', 'structure'],
    ['cavity', '四个心腔', '#90cfff', 'other'],
    ['vessels', '大血管', '#74b3e4', 'other'],
    ['coronary', '冠状动脉', '#ff756b', 'other'],
    ['valves', '心脏瓣膜', '#d8d5fa', 'other'],
    ['electric', '电传导', '#ffd06d', 'dynamics'],
    ['motion', '心肌收缩', '#f4a6b8', 'dynamics'],
    ['blood', '稀疏血流', '#6ee3fc', 'dynamics'],
  ]
  const toggles = new Map<LayerKey, HTMLButtonElement>()
  for (const [k, label, color, parent] of entries) {
    const el = document.createElement('button')
    el.className = 'layer'
    el.style.setProperty('--tone', color)
    el.innerHTML = icon(k) + '<span>' + label + '</span><i class="switch" aria-hidden="true"></i>'
    el.id = 'toggle-' + k
    el.setAttribute('role', 'switch')
    el.setAttribute('aria-checked', 'true')
    el.onclick = () => {
      opts[k] = !opts[k]
      syncLayers()
    }
    $(parent).appendChild(el)
    toggles.set(k, el)
  }
  function syncLayers() {
    toggles.forEach((button, k) => button.setAttribute('aria-checked', String(opts[k])))
    $('opacity').value = String(Math.round(opts.opacity * 100))
    $('opacity').disabled = !opts.wall
    $('opacityVal').textContent = $('opacity').value + '%'
    $('opacity').style.setProperty('--val', $('opacityVal').textContent)
    $('opacityBox').classList.toggle('off', !opts.wall)
    $('labels').setAttribute('aria-pressed', String(opts.labels))
    $('empty').hidden = entries.some(([k]) => k !== 'motion' && opts[k])
    invalidate()
  }
  $('restore').onclick = $('showAll').onclick = () => {
    for (const k of toggles.keys()) opts[k] = true
    opts.labels = defaults.labels
    opts.opacity = defaults.opacity
    syncLayers()
  }
  $('opacity').oninput = () => {
    opts.opacity = Number($('opacity').value) / 100
    syncLayers()
  }
  $('labels').onclick = () => {
    opts.labels = !opts.labels
    syncLayers()
  }
  syncLayers()
  return opts
}
