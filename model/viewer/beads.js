const PINNED = 0.0112
const BIGGEST = 0.034
const SMALLEST = 0.0015
const RUNNING = 2100
const FASTEST = 1.5
const CELL = 0.02
const TOUCHING = 0.86
const NAMES = ['x', 'y', 'r', 'u', 'v', 'age', 'hold', 'wayX', 'wayY', 'smear', 'seed', 'laid']

const patch = (x, y) => 0.5 + 0.25 * Math.sin(x * 37 + 3 * Math.sin(y * 23)) + 0.25 * Math.sin(y * 41 + 2 * Math.sin(x * 29))

export class Beads {
  constructor(capacity) {
    this.capacity = capacity
    this.count = 0
    for (const name of NAMES) this[name] = new Float32Array(capacity)
    this.following = new Int32Array(capacity)
    this.heads = new Int32Array(0)
  }

  add(x, y, r, { wayX = 0, wayY = -1, smear = 0, hold = 1.5 + 5 * Math.random() } = {}) {
    if (this.count === this.capacity) return
    const i = this.count++
    this.x[i] = x
    this.y[i] = y
    this.r[i] = r
    this.u[i] = this.v[i] = this.age[i] = 0
    this.hold[i] = hold
    this.wayX[i] = wayX
    this.wayY[i] = wayY
    this.smear[i] = smear
    this.seed[i] = Math.random() * 40
    this.laid[i] = 0
  }

  clear() { this.count = 0 }

  slide(dt, downX, downY, aspect) {
    const { x, y, r, u, v, age, hold, smear, seed, laid } = this, settling = Math.exp(-4 * dt)
    for (let i = 0, n = this.count; i < n; i++) {
      age[i] += dt
      smear[i] *= settling
      const loose = Math.min(Math.max((age[i] - hold[i]) / 3, 0), 1), grip = PINNED * (0.7 + 0.6 * patch(x[i], y[i])) * (1 - 0.75 * loose)
      const drive = r[i] * r[i] - grip * grip, pace = drive > 0 ? Math.min(RUNNING * drive + 0.03 * loose, FASTEST) : 0
      const quick = 1 - Math.exp(-(pace > Math.hypot(u[i], v[i]) ? 5 : 12) * dt), meander = 0.35 * Math.sin(y[i] * 31 + seed[i]) * Math.sin(y[i] * 13 + seed[i] * 3)
      u[i] += ((downX - downY * meander) * pace - u[i]) * quick
      v[i] += ((downY + downX * meander) * pace - v[i]) * quick
      const speed = Math.hypot(u[i], v[i]), moved = speed * dt
      x[i] += u[i] * dt
      y[i] += v[i] * dt
      if (speed > 0.04) {
        laid[i] += moved
        r[i] *= 1 - 0.10 * moved
        if (laid[i] > r[i] * 4.5) {
          laid[i] = -r[i] * 5 * Math.random()
          const left = r[i] * (0.12 + 0.17 * Math.random()), aside = (Math.random() - 0.5) * r[i] * 0.5
          r[i] = Math.cbrt(Math.max(r[i] ** 3 - left ** 3, 0))
          if (left > SMALLEST) this.add(x[i] - (u[i] * 1.5 * r[i] + v[i] * aside) / speed, y[i] - (v[i] * 1.5 * r[i] - u[i] * aside) / speed, left)
        }
      }
      if (r[i] < 0.0042) r[i] -= 0.0011 * loose * dt
      if (x[i] < -0.1 || x[i] > aspect + 0.1 || y[i] < -0.12 || y[i] > 1.12) r[i] = 0
    }
  }

  merge(aspect) {
    const { x, y, r, following, count } = this, columns = Math.ceil((aspect + 0.24) / CELL) + 1, rows = Math.ceil(1.28 / CELL) + 1
    if (this.heads.length !== columns * rows) this.heads = new Int32Array(columns * rows)
    const heads = this.heads.fill(-1)
    for (let i = 0; i < count; i++) {
      if (r[i] < SMALLEST) continue
      const home = Math.floor((y[i] + 0.14) / CELL) * columns + Math.floor((x[i] + 0.12) / CELL)
      following[i] = heads[home]
      heads[home] = i
    }
    for (let i = 0; i < count; i++) {
      if (r[i] < SMALLEST) continue
      const reach = r[i] * 2 * TOUCHING
      const left = Math.max(Math.floor((x[i] + 0.12 - reach) / CELL), 0), right = Math.min(Math.floor((x[i] + 0.12 + reach) / CELL), columns - 1)
      const low = Math.max(Math.floor((y[i] + 0.14 - reach) / CELL), 0), high = Math.min(Math.floor((y[i] + 0.14 + reach) / CELL), rows - 1)
      for (let b = low; b <= high; b++) for (let a = left; a <= right; a++) for (let j = heads[b * columns + a]; j >= 0; j = following[j]) {
        if (j === i || r[j] < SMALLEST || r[j] > r[i]) continue
        const near = (r[i] + r[j]) * TOUCHING, dx = x[j] - x[i], dy = y[j] - y[i]
        if (dx * dx + dy * dy < near * near) this.swallow(i, j)
      }
    }
  }

  swallow(big, small) {
    const { x, y, r, u, v, laid } = this, whole = r[big] ** 3 + r[small] ** 3, share = r[small] ** 3 / whole
    for (const part of [x, y, u, v]) part[big] += (part[small] - part[big]) * share
    laid[big] = Math.min(laid[big], 0)
    r[big] = Math.min(Math.cbrt(whole), BIGGEST)
    r[small] = 0
  }

  tidy() {
    for (let i = 0; i < this.count; i++) {
      if (this.r[i] >= SMALLEST) continue
      const last = --this.count
      for (const name of NAMES) this[name][i] = this[name][last]
      i--
    }
  }

  step(dt, downX, downY, aspect) {
    this.slide(dt, downX, downY, aspect)
    this.merge(aspect)
    this.tidy()
  }
}
