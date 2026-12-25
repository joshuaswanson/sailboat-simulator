const { sin, exp } = Math, clamp = (v, low, high) => Math.min(Math.max(v, low), high)
const WAVELENGTH = 98, AMIDSHIPS = 245
const HOISTS = { jigger: [0, 0.35], main: [0.15, 0.8], jib: [0.6, 1] }

const logo = document.getElementById('logo'), boat = logo.querySelectorAll('.boat'), waves = logo.querySelectorAll('clipPath path')
const button = document.getElementById('go'), still = matchMedia('(prefers-reduced-motion: reduce)').matches
let loaded = 0, hoisted = 0, last = performance.now(), leaving = Infinity

function draw(now) {
  const dt = Math.min((now - last) / 1000, 0.1), t = now / 1000
  last = now
  hoisted += (loaded - hoisted) * (1 - exp(-5 * dt))
  for (const [sail, [from, to]] of Object.entries(HOISTS)) {
    const up = clamp((hoisted - from) / (to - from) * 1.01, 0, 1)
    logo.style.setProperty(`--${sail}`, up * up * (3 - 2 * up))
  }
  if (!still) {
    const afloat = `translate(0 ${3 * sin(1.25 * t)}) rotate(${1.5 * sin(1.25 * t + 1.1) + 0.6 * sin(0.7 * t)} ${AMIDSHIPS} 0)`
    for (const half of boat) half.setAttribute('transform', afloat)
    for (const wave of waves) wave.setAttribute('transform', `translate(${-(t * 26) % WAVELENGTH} 0)`)
  }
  if (now < leaving) requestAnimationFrame(draw)
}
requestAnimationFrame(draw)

export const hoist = share => { loaded = clamp(share, 0, 1) }

export function onSetSail(begin) {
  hoist(1)
  const go = () => {
    button.removeEventListener('click', go)
    removeEventListener('keydown', press)
    button.blur()
    leaving = performance.now() + 1000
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
