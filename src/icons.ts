const icons = {
  layers: '<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  expand: '<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/>',
  collapse: '<path d="M8 3v6H2m14-6v6h6M8 21v-6H2m14 6v-6h6"/>',
  info: '<circle cx="12" cy="12" r="9.2"/><path d="M12 11v5m0-9v.5"/>',
  tag: '<path d="M3.5 4h9l9 9-8.5 8.5-9.5-9.4z"/><circle cx="8.2" cy="8.5" r="1.4"/>',
  center:
    '<path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  minus: '<path d="M4 12h16"/>',
  prev: '<path d="M5 5v14m14-13v12L9 12z" fill="currentColor"/>',
  next: '<path d="M19 5v14M5 6v12l10-6z" fill="currentColor"/>',
  pause:
    '<rect x="5" y="3.5" width="5" height="17" rx="1.2"/><rect x="14" y="3.5" width="5" height="17" rx="1.2"/>',
  play: '<path d="M6 4c0-1.2 1-1.8 2.1-1.1l13 8.1q1.5 1 0 2l-13 8.1C7 21.8 6 21.2 6 20z"/>',
  wall: '<path d="M12 20S2.4 14.1 2.4 8.5C2.4 3.2 9 2 12 6.5 15 2 21.6 3.2 21.6 8.5 21.6 14.1 12 20 12 20z"/><path d="M6 8.5c.4-1 1-1.6 2.1-1.6"/>',
  cavity:
    '<path d="M11 10C4 12 2 8 4 5s7-2 7 5Zm2 0c7 2 9-2 7-5s-7-2-7 5ZM11 13c-7-2-9 2-6 5 3 3 6 2 6-5Zm2 0c7-2 9 2 6 5-3 3-6 2-6-5Z"/>',
  vessels:
    '<path d="M6 21v-9a6 6 0 0 1 12 0v8m-8 1v-9a2 2 0 0 1 4 0v3M9 6V3m4 3V2m4 6V4M3 14h3m12 1h3"/>',
  coronary:
    '<path d="M8 3c0 6 5 7 5 13v5M4 6c1 3 4 4 7 4m2 6c-2-2-5-2-8-1m7-2c5-3 5-6 5-10m-1 6 5-2"/>',
  valves: '<circle cx="12" cy="12" r="9"/><path d="M12 3c0 5 1 8 0 9s-4 1-8 4m8-4c3 0 5 2 8 4"/>',
  electric: '<path d="M13 2 4 14h7l-1 8L20 9h-8z"/>',
  blood: '<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13zM8.5 15q0 3 3 3.5"/>',
  motion: '<path d="M2 12h5l3-9 5 18 3-9h4"/>',
}
export type Icon = keyof typeof icons
export const icon = (k: Icon) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[k] + '</svg>'
export function setIcon(el: HTMLElement, key: Icon, name: string) {
  el.title = name
  el.setAttribute('aria-label', name)
  el.innerHTML = icon(key)
}
export function setupIcons() {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((b) => {
    const key = b.dataset.icon
    if (!key || !Object.hasOwn(icons, key)) throw new Error('Unknown icon ' + key)
    const name = key as Icon
    if (b.textContent) b.insertAdjacentHTML('afterbegin', icon(name))
    else setIcon(b, name, b.title)
  })
}
