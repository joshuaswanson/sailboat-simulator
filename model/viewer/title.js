const line = document.getElementById('loading'), button = document.getElementById('go')
let loaded = 0, shown = 0, last = performance.now()

function draw(now) {
  shown += (loaded - shown) * (1 - Math.exp(-5 * Math.min((now - last) / 1000, 0.1)))
  last = now
  if (shown > 0.999) shown = 1
  line.style.setProperty('--loaded', shown)
  if (shown < 1) requestAnimationFrame(draw)
}
requestAnimationFrame(draw)

export const fill = share => { loaded = Math.min(share, 1) }

export function onSetSail(begin) {
  fill(1)
  const go = () => {
    button.removeEventListener('click', go)
    removeEventListener('keydown', press)
    button.blur()
    document.body.classList.add('sailing')
    begin()
  }
  const press = e => {
    if (e.code !== 'Enter' && e.code !== 'Space' || e.repeat) return
    e.preventDefault()
    go()
  }
  button.addEventListener('click', go)
  addEventListener('keydown', press)
}
