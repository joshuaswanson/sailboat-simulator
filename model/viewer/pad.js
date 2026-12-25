const STILL = { x: 0.08, y: 0.25 }

const beyond = (value, still) => Math.sign(value) * Math.max(0, Math.abs(value) - still) / (1 - still)

export function createPad(element) {
  const knob = element.querySelector('i'), push = { x: 0, y: 0 }
  let finger = null

  function lean(x, y) {
    const reach = (element.clientWidth - knob.offsetWidth) / 2, length = Math.max(1, Math.hypot(x, y) / reach)
    knob.style.transform = `translate(${x / length}px, ${y / length}px)`
    push.x = beyond(x / length / reach, STILL.x)
    push.y = beyond(-y / length / reach, STILL.y)
  }
  function follow(e) {
    if (e.pointerId !== finger) return
    const box = element.getBoundingClientRect()
    lean(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2)
  }
  function release() {
    finger = null
    element.classList.remove('held')
    lean(0, 0)
  }

  element.addEventListener('pointerdown', e => {
    if (finger !== null) return
    finger = e.pointerId
    element.setPointerCapture(finger)
    element.classList.add('held')
    follow(e)
  })
  element.addEventListener('pointermove', follow)
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(end, e => { if (e.pointerId === finger) release() })
  addEventListener('blur', release)
  return { push, release }
}
