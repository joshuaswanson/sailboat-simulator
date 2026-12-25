const PACE = 10.5
const SIGHTED = 130
const HALF_WIDTH = 17
const EVERY = [[8.5, Infinity], [9, 420], [10, 220], [11, 120], [12, 75]]
const LOWEST = [[9, 2.0], [10, 2.4], [11, 3.0], [12, 3.6]], TALLEST = [[9, 4.0], [10, 5.4], [11, 6.8], [12, 8.2]]

const smooth = (x, a, b) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t) }
function between(rows, x) {
  if (x <= rows[0][0]) return rows[0][1]
  const i = rows.findIndex(row => row[0] >= x), [a, u] = rows[i - 1], [b, v] = rows[i]
  return u === Infinity ? v * (b - a) / (x - a) : u + (v - u) * (x - a) / (b - a)
}

export const breaker = { x: 0, z: 0, dx: 1, dz: 0, height: 0, full: 0, front: 6, travelled: Infinity }

export function raise(height, turn, aside, wind, velocity) {
  const c = Math.cos(turn), s = Math.sin(turn), dx = wind.x * c - wind.y * s, dz = wind.x * s + wind.y * c, arrival = SIGHTED / PACE
  Object.assign(breaker, {
    dx, dz, full: height, front: 3.5 + 0.55 * height, travelled: 0, height: 0,
    x: velocity.x * arrival - dx * SIGHTED - dz * aside, z: velocity.y * arrival - dz * SIGHTED + dx * aside,
  })
}

export function advanceBreaker(dx, dz, dt, force, wind, velocity, unready) {
  const b = breaker
  b.travelled += PACE * dt
  b.x += b.dx * PACE * dt - dx
  b.z += b.dz * PACE * dt - dz
  b.height = b.full * smooth(b.travelled, 0, 70) * (1 - smooth(b.travelled, SIGHTED + 40, SIGHTED + 110))
  if (b.travelled < SIGHTED + 110 || unready || force <= 8.5 || Math.random() > dt / between(EVERY, force)) return
  const low = between(LOWEST, force), tall = between(TALLEST, force)
  raise(low + (tall - low) * Math.random() ** 2, (Math.random() < 0.5 ? -1 : 1) * (0.1 + 0.9 * Math.random()), 20 * (Math.random() - 0.5), wind, velocity)
}

export function breakerAt(x, z) {
  const b = breaker
  if (b.height < 0.01) return 0
  const ahead = (x - b.x) * b.dx + (z - b.z) * b.dz, aside = ((z - b.z) * b.dx - (x - b.x) * b.dz) / HALF_WIDTH
  return b.height * Math.exp(-((ahead / (ahead > 0 ? b.front : b.front * 2.4)) ** 2) - aside ** 4)
}

export function breakerForce() {
  const b = breaker
  if (b.height < 0.01) return 0
  const ahead = -b.x * b.dx - b.z * b.dz, aside = (b.x * b.dz - b.z * b.dx) / HALF_WIDTH
  return b.height * Math.exp(-(((ahead / b.front - 0.4) / 0.6) ** 2) - aside ** 4)
}

export const BREAKER_GLSL = /* glsl */`
  uniform vec4 uBreaker;
  uniform vec2 uBreakerSize;
  float breaker(vec2 at, out vec2 slope, out float ahead, out float across) {
    vec2 d = at - uBreaker.xy;
    float aside = dot(d, vec2(-uBreaker.w, uBreaker.z)) / ${HALF_WIDTH.toFixed(1)};
    ahead = dot(d, uBreaker.zw);
    float reach = ahead > 0.0 ? uBreakerSize.y : uBreakerSize.y * 2.4;
    across = exp(-pow(aside, 4.0));
    float lift = uBreakerSize.x * across * exp(-ahead * ahead / (reach * reach));
    slope = lift * (uBreaker.zw * 2.0 * ahead / (reach * reach) + vec2(-uBreaker.w, uBreaker.z) * 4.0 * aside * aside * aside / ${HALF_WIDTH.toFixed(1)});
    return lift;
  }`
