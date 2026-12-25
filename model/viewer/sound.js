import { breaker } from './breaker.js'
import * as THREE from 'three'
import { WIND, squall, weather } from './sea.js'
import { rainfall } from './weather.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const LOOPS = ['wind', 'rigging', 'sea', 'rain', 'downpour', 'flogging', 'underwater']
const SHOTS = ['thunder-1', 'thunder-2', 'thunder-3', 'thunder-4', 'splash-1', 'splash-2']
const LOOP_SECONDS = { wind: 30, rigging: 36, sea: 30, rain: 20, downpour: 20, flogging: 24, underwater: 24 }
const SPEED_OF_SOUND = 343

function openAudio(files) {
  const context = new AudioContext({ latencyHint: 'playback' })
  const master = context.createGain(), limiter = context.createDynamicsCompressor(), air = context.createBiquadFilter()
  limiter.threshold.value = -12
  limiter.ratio.value = 8
  air.type = 'lowpass'
  air.frequency.value = 20000
  const halve = context.createGain(), ceiling = context.createWaveShaper()
  halve.gain.value = 0.5
  ceiling.curve = Float32Array.from({ length: 4097 }, (_, i) => 0.95 * Math.tanh((i / 2048 - 1) * 2 / 0.95))
  air.connect(master).connect(limiter).connect(halve).connect(ceiling).connect(context.destination)
  master.gain.value = 0
  const loops = {}, shots = {}
  const decode = async name => context.decodeAudioData(await files[name])
  for (const name of LOOPS) decode(name).then(buffer => {
    const source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner()
    Object.assign(source, { buffer, loop: true, loopStart: 0.15, loopEnd: 0.15 + LOOP_SECONDS[name] })
    gain.gain.value = 0
    source.connect(gain).connect(pan).connect(name === 'underwater' ? master : air)
    source.start(0, 0.15 + Math.random() * LOOP_SECONDS[name] * 0.9)
    loops[name] = { source, gain, pan }
  })
  for (const name of SHOTS) decode(name).then(buffer => { shots[name] = buffer })
  return { context, master, air, loops, shots }
}

export function createSound(button) {
  const files = Object.fromEntries([...LOOPS, ...SHOTS].map(name => [name, fetch(`sounds/${name}.mp3`).then(r => r.arrayBuffer())]))
  let audio = null, muted = false, lastSlam = 0, lastBreak = -10, heardAtPress = null, held = false

  const audible = () => Boolean(audio) && !muted && (held || audio.context.state === 'running')
  const resume = () => { if (!held && !document.hidden) audio?.context.resume() }
  const show = () => {
    const on = audible()
    button.setAttribute('aria-pressed', String(!on))
    button.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on')
  }
  const setMuted = value => {
    muted = value
    audio?.master.gain.setTargetAtTime(muted ? 0 : 0.68, audio.context.currentTime, 0.08)
    show()
  }
  const wake = e => {
    if (e.code === 'Escape') return
    if (!audio) {
      audio = openAudio(files)
      audio.context.addEventListener('statechange', show)
      setMuted(muted)
    }
    resume()
  }
  show()
  for (const press of ['pointerdown', 'keydown']) button.addEventListener(press, () => { heardAtPress = audible() })
  button.addEventListener('click', e => {
    const heard = heardAtPress ?? audible()
    heardAtPress = null
    wake(e)
    setMuted(heard)
    button.blur()
  })
  for (const gesture of ['pointerup', 'keydown']) addEventListener(gesture, wake)
  document.addEventListener('visibilitychange', () => document.hidden ? audio?.context.suspend() : resume())

  const set = (name, level, rate = 1, pan = 0, ease = 0.25) => {
    const loop = audio.loops[name], now = audio.context.currentTime
    if (!loop) return
    loop.gain.gain.setTargetAtTime(level, now, ease)
    loop.source.playbackRate.setTargetAtTime(rate, now, ease)
    loop.pan.pan.setTargetAtTime(pan, now, ease)
  }
  const play = (name, { level, rate = 1, delay = 0, pan = 0, cutoff = 20000 }) => {
    if (audio?.context.state !== 'running' || !audio.shots[name]) return
    const { context, air, shots } = audio
    const source = context.createBufferSource(), gain = context.createGain(), side = context.createStereoPanner(), filter = context.createBiquadFilter()
    source.buffer = shots[name]
    source.playbackRate.value = rate
    gain.gain.value = level
    side.pan.value = pan
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    source.connect(filter).connect(gain).connect(side).connect(air)
    source.start(context.currentTime + delay)
  }
  const thump = strength => {
    if (audio.context.state !== 'running') return
    const { context, air } = audio
    const now = context.currentTime, tone = context.createOscillator(), gain = context.createGain()
    tone.frequency.setValueAtTime(82, now)
    tone.frequency.exponentialRampToValueAtTime(34, now + 0.35)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.75 * strength, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55)
    tone.connect(gain).connect(air)
    tone.start(now)
    tone.stop(now + 0.6)
  }

  const right = new THREE.Vector3()
  const sideOf = (camera, x, z) => right.setFromMatrixColumn(camera.matrixWorld, 0).normalize().dot(new THREE.Vector3(x, 0, z))

  return {
    hold(on) {
      held = on
      if (on) audio?.context.suspend()
      else resume()
      show()
    },
    thunder({ distance, bearing, forked, power, camera }) {
      const near = clamp(1 - (distance - 1000) / 1100, 0, 1), choices = forked ? ['thunder-1', 'thunder-2'] : ['thunder-3', 'thunder-4']
      play(choices[Math.floor(Math.random() * 2)], {
        level: power * lerp(0.45, 1, near), rate: 0.88 + 0.2 * Math.random(), delay: distance / SPEED_OF_SOUND,
        pan: 0.7 * sideOf(camera, Math.cos(bearing), Math.sin(bearing)), cutoff: lerp(700, 5000, near),
      })
    },
    splash(level, pan = 0) {
      play(Math.random() < 0.5 ? 'splash-1' : 'splash-2', { level, rate: 0.55 + 0.2 * Math.random(), pan })
    },
    update(t, { ship, slam, pool, camera, aboard, depth }) {
      if (!audio) return
      const blow = clamp(weather.wind / 30, 0, 1.16), gust = 0.82 + 0.18 * Math.sin(t * 0.43) + 0.10 * Math.sin(t * 0.91 + 1.3)
      const near = aboard ? 1 : clamp(13 / camera.position.length(), 0.22, 1), sunk = depth > 0 ? 1 : 0
      const windward = -0.45 * sideOf(camera, WIND.x, WIND.y), capsized = smoothstep(-Math.cos(ship.roll.value), -0.2, 0.4)
      audio.air.frequency.setTargetAtTime(sunk ? 260 : 20000, audio.context.currentTime, 0.07)
      set('wind', (0.03 + 1.15 * blow ** 1.25) * gust, 0.82 + 0.34 * blow * gust, windward)
      set('rigging', 0.75 * smoothstep(weather.force, 4.5, 10) * gust ** 3 * near * (1 - capsized), 0.72 + 0.42 * blow * gust, windward * 0.5, 0.5)
      set('sea', 0.10 + 0.55 * smoothstep(weather.force, 1, 9) + 0.8 * near * clamp(breaker.height / 4, 0, 1) * Math.exp(-Math.hypot(breaker.x, breaker.z) / 30) + 0.16 * near * ship.speed / 3 + 0.35 * near * clamp(slam + pool.stir * Math.min(pool.volume, 1), 0, 1), 0.9 + 0.12 * blow)
      set('rain', rainfall() * (aboard ? 0.55 : 0.3) * (1 - squall.value * 0.5))
      set('downpour', squall.value * (aboard ? 0.95 : 0.65), 0.95)
      set('flogging', ship.flog * (0.4 + 3 * blow) * near * (1 - capsized), 0.8 + 0.5 * blow, 0, 0.12)
      set('underwater', sunk * 1.6, 0.9, 0, 0.08)
      if (slam > 0.35 && slam > lastSlam + 0.08 && t - lastBreak > 0.9) {
        lastBreak = t
        thump(slam * near)
        this.splash(0.75 * slam * near)
      }
      lastSlam = slam
    },
  }
}
