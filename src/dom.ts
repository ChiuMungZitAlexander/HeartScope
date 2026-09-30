/** IDs that need a more specific interface than HTMLElement. */
interface Controls {
  heart: HTMLCanvasElement
  heartB: HTMLCanvasElement
  tags: HTMLCanvasElement
  tagsB: HTMLCanvasElement
  plot: HTMLCanvasElement
  chamber: HTMLSelectElement
  pump: HTMLTableElement
  opacity: HTMLInputElement
  bpm: HTMLInputElement
  labBlock: HTMLSelectElement
  labSource: HTMLSelectElement
  labTarget: HTMLSelectElement
  labSpeed: HTMLInputElement
  labDelay: HTMLInputElement
  labClear: HTMLButtonElement
  example: HTMLSelectElement
  interval: HTMLInputElement
  resetInterval: HTMLButtonElement
  lead: HTMLSelectElement
  windowSize: HTMLSelectElement
  mode: HTMLSelectElement
  guide: HTMLDialogElement
  faster: HTMLButtonElement
  slower: HTMLButtonElement
  plus: HTMLButtonElement
  minus: HTMLButtonElement
  home: HTMLButtonElement
}

export function $<K extends keyof Controls>(id: K): Controls[K]
export function $(id: string): HTMLElement
export function $(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing element #${id}`)
  return element
}

export function setText(id: string, value: string) {
  const element = $(id)
  if (element.textContent !== value) element.textContent = value
}

// Reserve a displayed zero for zero flow or pressure loss.
export function formatTenth(value: number) {
  return value > 0 && value < 0.05 ? '<0.1' : value.toFixed(1)
}

export function context2d(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable')
  return ctx
}
