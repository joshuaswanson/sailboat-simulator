const { sin, exp } = Math, clamp = (v, low, high) => Math.min(Math.max(v, low), high)
const AMIDSHIPS = 244
const HOISTS = { jigger: [0, 0.35], main: [0.15, 0.8], jib: [0.6, 1] }

const emblem = document.getElementById('emblem'), boat = emblem.querySelector('.boat'), ripples = emblem.querySelectorAll('.ripples path')
const button = document.getElementById('go'), still = matchMedia('(prefers-reduced-motion: reduce)').matches
let loaded = 0, hoisted = 0, last = performance.now(), leaving = Infinity

function draw(now) {
  const dt = Math.min((now - last) / 1000, 0.1), t = now / 1000
  last = now
  hoisted += (loaded - hoisted) * (1 - exp(-5 * dt))
  for (const [sail, [from, to]] of Object.entries(HOISTS)) {
    const up = clamp((hoisted - from) / (to - from) * 1.01, 0, 1)
    emblem.style.setProperty(`--${sail}`, up * up * (3 - 2 * up))
  }
  if (!still) {
    boat.setAttribute('transform', `translate(0 ${1.8 * sin(1.1 * t)}) rotate(${0.9 * sin(1.1 * t + 1.1) + 0.4 * sin(0.6 * t)} ${AMIDSHIPS} 0)`)
    ripples.forEach((ripple, i) => {
      if (i) ripple.setAttribute('transform', `translate(${AMIDSHIPS} 0) scale(${1 + 0.07 * sin(1.3 * t - i)} 1) translate(${-AMIDSHIPS + 3 * sin(0.9 * t - 1.4 * i)} 0)`)
    })
  }
  if (now < leaving) requestAnimationFrame(draw)
}
requestAnimationFrame(draw)

export const hoist = share => { loaded = clamp(share, 0, 1) }

export function onSetSail(begin) {
  hoist(1)
  leaving = performance.now() + 2000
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
