import * as THREE from 'three'
import { UPRIGHT, origin, waterHeight } from './sea.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const G = 9.81
const STEP = 1 / 150
const FILM = 0.0015
const FASTEST = 4
const STEEPEST = 0.9
const SLUMP = 0.12
const RIM = 1.05
const TOSSED = 0.35
const FRONT = 0.6
const SHEET = 0.05
export const DROP = 0.25
const COCKPIT_DRAIN = 0.14
const FREEING_PORTS = 0.35
const LAID_OVER = [0.72, 0.9]
const CLINGING = 0.05
const OVERWHELMED = [1.5, 2.1]
const AMIDSHIPS = [2.5, 5, 8]
const AWASH = 1, SHORE = 2

export class SeaAlongside {
  constructor(from, to, half, columns = 14, rows = 6) {
    Object.assign(this, { from, to, half, columns, rows, levels: new Float32Array(columns * rows), raised: new Float32Array(columns * rows) })
    this.point = new THREE.Vector3()
  }

  update(boat, upright, wash) {
    this.crest = -Infinity
    for (let j = 0, i = 0; j < this.rows; j++) for (let k = 0; k < this.columns; k++, i++) {
      const x = lerp(this.from, this.to, k / (this.columns - 1)), z = lerp(-this.half, this.half, j / (this.rows - 1)), p = this.point
      let y = this.levels[i]
      for (let pass = 0; pass < 2; pass++) {
        boat.localToWorld(p.set(x, y, z))
        y = clamp(y + (waterHeight(p.x, p.z, 1) - p.y) / Math.max(upright, UPRIGHT), -6, 9)
      }
      this.levels[i] = y
      this.raised[i] = y + (wash ? wash.heightAt(p.x, p.z) : 0)
      this.crest = Math.max(this.crest, p.y)
    }
  }

  at(x, z, grid = this.raised) {
    const u = clamp((x - this.from) / (this.to - this.from), 0, 0.9999) * (this.columns - 1), v = clamp(z / this.half * 0.5 + 0.5, 0, 0.9999) * (this.rows - 1)
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * this.columns + i
    return (grid[o] * (1 - a) + grid[o + 1] * a) * (1 - b) + (grid[o + this.columns] * (1 - a) + grid[o + this.columns + 1] * a) * b
  }
}

export class DeckFlow {
  constructor(deck, rail) {
    const { cell, start, columns, rows, inside, hooded, top, below } = deck, n = columns * rows
    this.rail = rail
    Object.assign(this, { cell, start, columns, rows, inside, hooded, n, volume: 0, stir: 0, shipped: 0, tumbled: false, owed: 0 })
    this.under = new Int32Array(n).fill(-1)
    const sheltered = []
    hooded.forEach((h, i) => { if (h) { this.under[i] = n + sheltered.length; sheltered.push(i) } })
    this.count = n + sheltered.length
    this.place = Int32Array.from({ length: this.count }, (_, i) => i < n ? i : sheltered[i - n])
    this.bed = Float32Array.from(this.place, (g, i) => inside[g] ? (i < n ? top : below)[g] / 1000 : -9)
    this.x = Float32Array.from(this.place, g => start + cell * (g % columns))
    this.z = Float32Array.from(this.place, g => cell * (Math.floor(g / columns) - (rows - 1) / 2))
    this.open = Uint8Array.from(this.place, g => inside[g] ? 0 : 1)
    for (const name of ['level', 'depth', 'froth', 'out', 'frothOut', 'u', 'v', 'head']) this[name] = new Float32Array(this.count)
    this.connect()
    this.well = []
    this.gutters = []
    for (let i = 0; i < this.count; i++) {
      if (this.open[i]) continue
      if (this.bed[i] < 0.98 && this.x[i] > 1.4 && this.x[i] < 5 && Math.abs(this.z[i]) < 1.0) this.well.push(i)
      else if (i < n && [1, -1, columns, -columns].some(d => inside[i + d] && this.bed[i + d] > this.bed[i] + 0.05 && [1, -1, columns, -columns].some(e => !inside[i + d + e]))) this.gutters.push(i)
    }
    this.floor = Math.min(...this.well.map(i => this.bed[i]))
    this.tilt = new Float32Array(n)
    this.reach = new Float32Array(n)
    this.sunken = new Uint8Array(n)
    this.reached = new Uint8Array(n)
    this.queue = new Int32Array(n)
    this.tipped = 0
    for (const i of this.well) if (i < n) this.sunken[i] = 1
  }

  connect() {
    const { columns, rows, n, under, inside, hooded } = this, faces = [], index = new Map()
    const join = (a, b, axis) => { index.set(a * 4 + axis, faces.length); faces.push([a, b, axis]) }
    for (let g = 0; g < n; g++) for (const [axis, step] of [[0, 1], [1, columns]]) {
      if (axis ? g + step >= n : g % columns === columns - 1) continue
      const h = g + step
      if (inside[g] || inside[h]) join(g, h, axis)
      if (hooded[g] && hooded[h]) join(under[g], under[h], axis)
      if (axis === 0 && !hooded[g] && hooded[h] && inside[g]) { index.set(g * 4 + 2, faces.length); faces.push([g, under[h], 0]) }
    }
    const ending = new Map(faces.map(([, b, axis], i) => [b * 4 + axis, i]))
    this.faces = faces.length
    this.a = Int32Array.from(faces, f => f[0])
    this.b = Int32Array.from(faces, f => f[1])
    this.axis = Uint8Array.from(faces, f => f[2])
    this.sill = Float32Array.from(faces, f => Math.max(this.bed[f[0]], this.bed[f[1]]))
    this.before = Int32Array.from(faces, f => ending.get(f[0] * 4 + f[2]) ?? -1)
    this.after = Int32Array.from(faces, f => index.get(f[1] * 4 + f[2]) ?? -1)
    this.speed = new Float32Array(faces.length)
    this.moved = new Float32Array(faces.length)
    this.landing = new Int32Array(faces.length).fill(-1)
    this.lands = new Int32Array(faces.length).fill(-1)
    this.falls = []
    faces.forEach(([p, q, axis], face) => {
      if (p >= n || q >= n || Math.abs(this.bed[p] - this.bed[q]) < DROP) return
      const down = this.bed[p] > this.bed[q], high = down ? p : q, low = down ? q : p
      this.falls.push({ face, high, low, axis, out: down ? 1 : -1, free: hooded[high] && axis === 0 && !down, lip: 0, time: 0, exit: 0, flow: 0, froth: 0 })
    })
  }

  aim(up, sea, dt) {
    const { cell, columns, rows, inside, hooded, under, bed, depth, open, speed, moved, level } = this, ease = 1 - Math.exp(-10 * dt)
    for (const fall of this.falls) {
      const { face, high, low, axis, out, free } = fall, pouring = moved[face] * out > 0
      fall.exit += (Math.max(speed[face] * out, 0) - fall.exit) * ease
      fall.flow += ((pouring ? Math.abs(moved[face]) * cell / STEP : 0) - fall.flow) * ease
      fall.froth = this.froth[high]
      fall.lip = bed[high] + depth[high]
      const surface = open[low] ? level[low] : bed[low] + depth[low], drop = fall.lip - surface
      this.landing[face] = -1
      fall.time = drop > DROP * 0.5 ? Math.sqrt(2 * drop / (G * up.y)) : 0
      if (!fall.time) continue
      const pull = 0.5 * G * fall.time ** 2, away = fall.exit * fall.time - (axis ? up.z : up.x) * pull * out
      const across = (free ? away : Math.max(away, 0)) * out, along = -(axis ? up.x : up.z) * pull
      const dx = (axis ? along : across) / cell, dz = (axis ? across : along) / cell, steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)))
      let target = low
      for (let i = 1; i <= steps && !open[target]; i++) {
        const x = low % columns + Math.round(dx * i / steps), z = Math.floor(low / columns) + Math.round(dz * i / steps)
        if (x < 0 || z < 0 || x >= columns || z >= rows) break
        const g = z * columns + x, next = free && hooded[g] ? under[g] : g
        if (inside[g] && bed[next] > fall.lip - drop * (i / steps) ** 2) break
        target = next
      }
      this.landing[face] = target
    }
  }

  step(dt, up, sea, stream) {
    const { a, b, axis, sill, before, after, speed, moved, level, depth, froth, out, open, cell, bed } = this
    for (let i = 0; i < this.count; i++) {
      level[i] = open[i] ? sea.at(this.x[i], this.z[i]) : bed[i] + depth[i]
      out[i] = 0
    }
    for (let f = 0; f < this.faces; f++) {
      const p = a[f], q = b[f], s = sill[f], high = level[p] > s ? level[p] : s, other = level[q] > s ? level[q] : s
      moved[f] = 0
      if (high - s < 1e-4 && other - s < 1e-4) { speed[f] = 0; continue }
      let u = speed[f]
      const from = u > 0 ? p : q, neighbour = u > 0 ? before[f] : after[f], carry = Math.abs(u) * dt / cell
      const upstream = open[from] ? stream[axis[f]] : neighbour >= 0 ? speed[neighbour] : 0
      u = (u + carry * upstream) / (1 + carry)
      const slope = up.y * (other - high) / cell + (axis[f] ? up.z : up.x), excess = Math.abs(slope) - STEEPEST
      u -= G * dt * slope
      const h = (u > 0 ? high : other) - s
      if (h < 1e-4) { speed[f] = 0; continue }
      u /= 1 + dt * (0.008 * Math.abs(u) / h + 2e-5 / (h * h))
      u = u > FASTEST ? FASTEST : u < -FASTEST ? -FASTEST : u
      speed[f] = u
      moved[f] = u * h * dt / cell
      if (excess > 0 && (slope < 0) === (u > 0)) moved[f] -= Math.sign(slope) * SLUMP * Math.min(excess * cell, h)
      out[u > 0 ? p : q] += Math.abs(moved[f])
    }
    let spilled = 0, taken = 0
    for (let f = 0; f < this.faces; f++) {
      let m = moved[f]
      if (!m) continue
      const from = m > 0 ? a[f] : b[f], beside = m > 0 ? b[f] : a[f], airborne = this.landing[f] >= 0 && bed[from] > bed[beside]
      const to = airborne ? this.landing[f] : beside
      this.lands[f] = to
      if (!open[from] && out[from] > depth[from]) m *= depth[from] / out[from]
      moved[f] = m
      const amount = Math.abs(m), drop = sill[f] - level[to]
      const white = open[from] ? 0.75 : Math.min(1, froth[from] + (drop > 0.12 ? 0.8 : 0))
      if (open[to]) spilled += amount
      else this.frothOut[to] += amount * white
      if (open[from]) taken += amount
      else this.frothOut[from] -= amount * froth[from]
    }
    for (let i = 0; i < this.count; i++) if (!open[i]) froth[i] *= depth[i]
    for (let f = 0; f < this.faces; f++) {
      const m = moved[f]
      if (!m) continue
      const from = m > 0 ? a[f] : b[f], to = this.lands[f], amount = Math.abs(m)
      if (!open[from]) depth[from] -= amount
      if (!open[to]) depth[to] += amount
    }
    for (let i = 0; i < this.count; i++) {
      if (open[i]) continue
      const d = depth[i] = Math.max(depth[i] - 4e-4 * dt, 0)
      froth[i] = d > 1e-4 ? clamp((froth[i] + this.frothOut[i]) / d, 0, 1) * (1 - 0.35 * dt) : 0
      this.frothOut[i] = 0
    }
    this.taken = taken * cell * cell / dt
    this.spilled = spilled * cell * cell / dt
  }

  drain(dt) {
    const { depth, well, bed, cell } = this
    let volume = 0, surface = 0, wet = 0
    for (const i of well) {
      volume += depth[i]
      if (depth[i] > 0.004) { surface += bed[i] + depth[i]; wet++ }
    }
    this.volume = volume * cell * cell
    if (volume > 0) {
      const head = Math.max(wet ? surface / wet - this.floor : 0, 0.02), kept = Math.max(1 - COCKPIT_DRAIN * Math.sqrt(head) * dt / this.volume, 0)
      for (const i of well) depth[i] *= kept
    }
    for (const i of this.gutters) depth[i] *= 1 - FREEING_PORTS * dt
  }

  toss(dt, up, highest) {
    const { bed, depth, x, z, open } = this, thrown = 1 - Math.exp(-6 * dt)
    for (let i = 0; i < this.count; i++) {
      if (open[i] || depth[i] < 0.03) continue
      const above = (bed[i] + depth[i]) * up.y + x[i] * up.x + z[i] * up.z - highest - TOSSED
      if (above > 0) depth[i] -= Math.min(above, depth[i]) * thrown
    }
  }

  motion() {
    const { u, v, speed, moved, a, b, axis } = this
    u.fill(0)
    v.fill(0)
    for (let f = 0; f < this.faces; f++) {
      if (!moved[f]) continue
      const to = axis[f] ? v : u, half = speed[f] * 0.5
      to[a[f]] += half
      to[b[f]] += half
    }
    let energy = 0, mass = 1e-3
    for (const i of this.well) {
      energy += this.depth[i] * (u[i] ** 2 + v[i] ** 2)
      mass += this.depth[i]
    }
    return Math.sqrt(energy / mass)
  }

  letSeaIn(dt, up, sea) {
    this.tipped = Math.max(1 - smoothstep(up.y, ...LAID_OVER), smoothstep(Math.min(...AMIDSHIPS.map(x => sea.at(x, 0))), ...OVERWHELMED))
    this.reached.fill(0)
    if (!this.tipped) return
    const { n, columns, inside, open, under, bed, depth, froth, reached, queue, rail, x, z } = this
    let waiting = 0
    const enter = (g, sill) => {
      if (!inside[g] || reached[g] === AWASH) return
      const level = sea.at(x[g], z[g]), floor = bed[under[g] < 0 ? g : under[g]] + 0.01
      if (level < floor) reached[g] = SHORE
      if (level < Math.max(sill, floor)) return
      reached[g] = AWASH
      queue[waiting++] = g
    }
    for (let g = columns; g < n - columns; g++) if (inside[g] && (open[g - 1] || open[g + 1] || open[g - columns] || open[g + columns])) enter(g, rail[g % columns])
    for (let k = 0; k < waiting; k++) for (const step of [1, -1, columns, -columns]) enter(queue[k] + step, -Infinity)
    const filling = (1 - Math.exp(-10 * dt)) * this.tipped, shedding = 1 - Math.exp(-5 * dt * this.tipped)
    for (let i = 0; i < this.count; i++) {
      if (open[i]) continue
      if (i < n && reached[i] === AWASH) {
        depth[i] += (Math.max(sea.at(x[i], z[i]) - bed[i], 0) - depth[i]) * filling
        froth[i] += (0.5 - froth[i]) * filling
      } else if (depth[i] > CLINGING) depth[i] -= (depth[i] - CLINGING) * shedding
    }
  }

  refill(sea) {
    this.speed.fill(0)
    for (let i = 0; i < this.count; i++) if (!this.open[i]) {
      this.depth[i] = i < this.n || this.bed[i] < 0.98 ? clamp(sea.at(this.x[i], this.z[i]) - this.bed[i], 0, CLINGING) : 0
      this.froth[i] = 0.8
    }
    for (const i of this.well) this.depth[i] = Math.max(this.depth[i], RIM - this.bed[i])
  }

  update(dt, up, sea, stream, base) {
    if (up.y < UPRIGHT) {
      this.tumbled = true
      this.depth.fill(0)
      this.volume = this.stir = this.shipped = 0
      return
    }
    if (this.tumbled) {
      this.tumbled = false
      this.refill(sea)
    }
    this.aim(up, sea, dt)
    this.owed = Math.min(this.owed + dt, 0.05)
    for (; this.owed >= STEP; this.owed -= STEP) this.step(STEP, up, sea, stream)
    this.toss(dt, up, sea.crest - base)
    this.letSeaIn(dt, up, sea)
    this.drain(dt)
    const energy = clamp(this.motion() * 1.1, 0, 1)
    this.stir += (energy - this.stir) * (1 - Math.exp(-4 * dt))
    this.shipped = this.taken ?? 0
  }

  sweep(settle) {
    const { columns, rows } = this
    for (let j = 1; j < rows - 1; j++) for (let i = 1; i < columns - 1; i++) {
      const g = j * columns + i
      settle(g, g - 1, g - columns, g - columns - 1, g - columns + 1)
    }
    for (let j = rows - 2; j > 0; j--) for (let i = columns - 2; i > 0; i--) {
      const g = j * columns + i
      settle(g, g + 1, g + columns, g + columns + 1, g + columns - 1)
    }
  }

  ease(up, sea) {
    const { n, bed, depth, open, head, tilt, reach, sunken, x, z, cell } = this, near = FRONT * cell, far = near * Math.SQRT2
    for (let i = 0; i < this.count; i++) head[i] = bed[i] + depth[i]
    for (let g = 0; g < n; g++) {
      tilt[g] = (x[g] * up.x + z[g] * up.z) / up.y
      reach[g] = open[g] ? sea.at(x[g], z[g]) + tilt[g] : -Infinity
    }
    this.sweep((g, a, b, c, d) => {
      if (open[g] || sunken[g]) return
      const pouring = Math.max(reach[a] - near, reach[b] - near, reach[c] - far, reach[d] - far)
      if (pouring > reach[g] && pouring > bed[g] + tilt[g]) reach[g] = pouring
    })
    for (let g = 0; g < n; g++) reach[g] = open[g] ? Infinity : Math.max(head[g] + tilt[g], reach[g])
    this.sweep((g, a, b, c, d) => {
      if (!open[g]) reach[g] = Math.min(reach[g], Math.max(Math.min(reach[a] + near, reach[b] + near, reach[c] + far, reach[d] + far), bed[g] + tilt[g] + Math.min(depth[g], SHEET)))
    })
    for (let g = 0; g < n; g++) if (!open[g]) head[g] = reach[g] - tilt[g]
  }

  levelAt(x, z) {
    const i = Math.round((x - this.start) / this.cell) + this.columns * Math.round(z / this.cell + (this.rows - 1) / 2)
    return this.head[i] - this.bed[i] > 0.02 && !this.open[i] && !this.hooded[i] ? this.head[i] : -Infinity
  }
}

export const SPREAD = 0.25
export const ACROSS = 104
const CELERITY = 2.7
const PUSH = 0.22

export class HullWash {
  constructor(hull) {
    Object.assign(this, { size: ACROSS, spacing: SPREAD, corner: new THREE.Vector2(), column: null, row: null, owed: 0 })
    for (const name of ['height', 'rise', 'sunk', 'spare']) this[name] = new Float32Array(ACROSS * ACROSS)
    this.length = hull.length
    this.keelColumns = 100
    this.keelRows = 24
    this.beam = Math.max(...hull.half)
    this.keel = new Float32Array(this.keelColumns * this.keelRows).fill(9)
    for (let i = 0; i < this.keelColumns; i++) for (let j = 0; j < this.keelRows; j++) {
      const column = Math.round(i / (this.keelColumns - 1) * (hull.columns - 1)), z = j / (this.keelRows - 1) * this.beam
      for (let r = 0; r < hull.rows; r++) if (hull.half[r * hull.columns + column] > z + 0.01) {
        this.keel[j * this.keelColumns + i] = hull.bottom + (hull.top - hull.bottom) * r / (hull.rows - 1)
        break
      }
    }
    this.taper = Float32Array.from({ length: ACROSS * ACROSS }, (_, i) => {
      const edge = Math.min(i % ACROSS, ACROSS - 1 - i % ACROSS, Math.floor(i / ACROSS), ACROSS - 1 - Math.floor(i / ACROSS))
      return clamp(edge / 14, 0, 1)
    })
  }

  follow() {
    const column = Math.floor(origin.x / SPREAD) - ACROSS / 2, row = Math.floor(origin.y / SPREAD) - ACROSS / 2
    const dx = column - (this.column ?? column), dz = row - (this.row ?? row)
    this.column = column
    this.row = row
    this.corner.set(column * SPREAD - origin.x, row * SPREAD - origin.y)
    if (dx || dz) for (const name of ['height', 'rise', 'sunk']) {
      const from = this[name], to = this.spare.fill(0)
      for (let j = Math.max(0, -dz); j < Math.min(ACROSS, ACROSS - dz); j++) for (let i = Math.max(0, -dx); i < Math.min(ACROSS, ACROSS - dx); i++) to[j * ACROSS + i] = from[(j + dz) * ACROSS + i + dx]
      this[name] = to
      this.spare = from
    }
  }

  press(ship, sea, midships, afloat) {
    const c = Math.cos(ship.heading), s = Math.sin(ship.heading), reach = Math.ceil(7 / SPREAD), middle = ACROSS / 2
    for (let j = middle - reach; j <= middle + reach; j++) for (let i = middle - reach; i <= middle + reach; i++) {
      const o = j * ACROSS + i, wx = this.corner.x + i * SPREAD, wz = this.corner.y + j * SPREAD
      const x = wx * c - wz * s + midships, z = wx * s + wz * c, across = Math.abs(z) / this.beam * (this.keelRows - 1), along = x / this.length * (this.keelColumns - 1)
      let sunk = 0
      if (afloat && along >= 0 && along < this.keelColumns - 1 && across < this.keelRows - 1) {
        const k = Math.floor(along), r = Math.floor(across), a = along - k, b = across - r, at = r * this.keelColumns + k, keel = this.keel
        const bottom = (keel[at] * (1 - a) + keel[at + 1] * a) * (1 - b) + (keel[at + this.keelColumns] * (1 - a) + keel[at + this.keelColumns + 1] * a) * b
        sunk = clamp(sea.at(x, z, sea.levels) - bottom, 0, 1.1)
      }
      this.height[o] += clamp((sunk - this.sunk[o]) * PUSH, -0.09, 0.09)
      this.sunk[o] = sunk
    }
  }

  update(dt, ship, sea, midships, afloat) {
    this.follow()
    this.press(ship, sea, midships, afloat)
    this.owed = Math.min(this.owed + dt, 0.05)
    const { taper } = this, step = 1 / 60, pull = (CELERITY / SPREAD) ** 2 * step
    for (; this.owed >= step; this.owed -= step) {
      const { height, rise } = this, calm = Math.exp(-0.45 * step), settle = Math.exp(-0.35 * step)
      for (let j = 1; j < ACROSS - 1; j++) for (let o = j * ACROSS + 1; o < j * ACROSS + ACROSS - 1; o++) {
        const around = (height[o - 1] + height[o + 1] + height[o - ACROSS] + height[o + ACROSS]) * 0.2 + (height[o - ACROSS - 1] + height[o - ACROSS + 1] + height[o + ACROSS - 1] + height[o + ACROSS + 1]) * 0.05
        rise[o] = (rise[o] + (around - height[o]) * pull) * calm
      }
      for (let o = 0; o < height.length; o++) height[o] = clamp((height[o] + rise[o] * step) * settle, -0.55, 0.75) * (0.9 + 0.1 * taper[o])
    }
  }

  heightAt(x, z) {
    const u = (x - this.corner.x) / SPREAD, v = (z - this.corner.y) / SPREAD, i = Math.floor(u), j = Math.floor(v)
    if (i < 0 || j < 0 || i >= ACROSS - 1 || j >= ACROSS - 1) return 0
    const a = u - i, b = v - j, o = j * ACROSS + i, h = this.height
    return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + ACROSS] * (1 - a) + h[o + ACROSS + 1] * a) * b
  }
}
