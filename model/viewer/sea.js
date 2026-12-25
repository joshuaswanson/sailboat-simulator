import * as THREE from 'three'
import { BENEATH_GLSL, beneath, immersed, lookBeneath } from './beneath.js'
import { createField } from './field.js'
import { BREAKER_GLSL, breaker, breakerAt } from './breaker.js'

export const WIND = new THREE.Vector2(-0.64, 0.77).normalize()
export const TRAIL = 36
export const UPRIGHT = 0.35
const G = 9.81

const WAVES = [
  [41, 1.10, 0.00], [29, 0.78, 0.42], [21, 0.50, -0.38], [14.5, 0.33, 0.18], [10, 0.20, -0.62],
  [6.8, 0.115, 0.55], [4.7, 0.066, -0.25], [3.2, 0.036, 0.80], [2.2, 0.020, -0.75], [1.5, 0.011, 0.30],
].map(([length, amplitude, turn], i) => {
  const c = Math.cos(turn), s = Math.sin(turn), k = 2 * Math.PI / length
  return { x: WIND.x * c - WIND.y * s, z: WIND.x * s + WIND.y * c, length, height: amplitude, k, amplitude, phase: i * 2.4 + k * 9 }
})

export const origin = new THREE.Vector2()
export const weather = { force: 7, gale: 1, fair: 0, hurricane: 0, wind: 15.5, steepness: 0.82, uniforms: { uGale: { value: 1 }, uFair: { value: 0 }, uHurricane: { value: 0 } } }

const table = (rows, x) => {
  const i = Math.max(1, rows.findIndex(row => row[0] >= x)), [a, u] = rows[i - 1], [b, v] = rows[i]
  return u + (v - u) * THREE.MathUtils.clamp((x - a) / (b - a), 0, 1)
}
const HEIGHT = [[1, 0.03], [3, 0.16], [5, 0.50], [7, 1], [9, 1.55], [11, 2.1], [12, 2.6]]
const LENGTH = [[1, 0.26], [3, 0.40], [5, 0.72], [7, 1], [9, 1.28], [11, 1.6], [12, 1.78]]

export function setForce(force) {
  const height = table(HEIGHT, force), stretch = table(LENGTH, force)
  let fold = 0
  for (const w of WAVES) {
    w.k = 2 * Math.PI / (w.length * stretch)
    w.amplitude = w.height * height
    fold += w.k * w.amplitude
  }
  Object.assign(weather, {
    force, steepness: Math.min(0.82, 0.92 / fold), wind: 0.836 * force ** 1.5,
    gale: THREE.MathUtils.clamp((force - 3) / 4, 0, 2), fair: 1 - THREE.MathUtils.smoothstep(force, 2.5, 6.3),
    hurricane: THREE.MathUtils.smoothstep(force, 11, 12),
  })
  weather.uniforms.uGale.value = weather.gale
  weather.uniforms.uFair.value = weather.fair
  weather.uniforms.uHurricane.value = weather.hurricane
}

export function advanceSea(dx, dz, dt) {
  origin.x += dx
  origin.y += dz
  for (const w of WAVES) w.phase = (w.phase + w.k * (w.x * dx + w.z * dz) - Math.sqrt(G * w.k) * dt) % (2 * Math.PI)
}

export function waterHeight(x, z, shortest = 5) {
  let px = x, pz = z, y = 0
  for (let pass = 0; pass < 4; pass++) {
    let dx = 0, dz = 0
    y = 0
    for (const w of WAVES) {
      if (w.length < shortest) break
      const p = w.k * (w.x * px + w.z * pz) + w.phase, s = Math.sin(p) * w.amplitude * weather.steepness
      dx -= w.x * s
      dz -= w.z * s
      y += Math.cos(p) * w.amplitude
    }
    px = x - dx
    pz = z - dz
  }
  return y + breakerAt(x, z)
}

export function seenHeight(x, z, secondsAhead = 0) {
  const { smoothstep } = THREE.MathUtils
  let px = x, pz = z, y = 0
  for (let pass = 0; pass < 4; pass++) {
    const spacing = Math.max(Math.hypot(px, pz) * 0.03, 1e-3)
    let dx = 0, dz = 0
    y = 0
    for (const w of WAVES) {
      const a = w.amplitude * smoothstep(w.length / spacing, 2, 5), p = w.k * (w.x * px + w.z * pz) + w.phase - Math.sqrt(G * w.k) * secondsAhead, s = Math.sin(p) * a * weather.steepness
      dx -= w.x * s
      dz -= w.z * s
      y += Math.cos(p) * a
    }
    px = x - dx
    pz = z - dz
  }
  return y + breakerAt(x, z)
}

export const submerged = { value: 0 }
const MURK = [0.016, 0.056, 0.057], CLARITY = 0.05
const murkiness = () => MURK.map(c => c * (1 + 0.5 * weather.fair))
const GLOOM_GLSL = /* glsl */'float gloom(vec3 d) { return d.y > 0.0 ? 1.0 + 1.6 * d.y : 1.0 + 0.9 * max(d.y * 1.8, -1.0); }'
const MURK_GLSL = /* glsl */`
  ${GLOOM_GLSL}
  vec3 murk(vec3 d) { return vec3(${MURK.join(', ')}) * (1.0 + 0.5 * uFair) * gloom(d); }`

const CLEAR_OF_THE_HULL = '7.0'
const BACKLIT = 0.75
const LOSS_PER_METRE = [0.16, 0.035, 0.045]
Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: '#ifdef USE_FOG\nvarying vec3 vFogView;\n#endif',
  fog_vertex: '#ifdef USE_FOG\nvFogView = mvPosition.xyz;\n#endif',
  fog_pars_fragment: /* glsl */`
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogDensity;
      varying vec3 vFogView;
      ${GLOOM_GLSL}
    #endif`,
  fog_fragment: /* glsl */`
    #ifdef USE_FOG
      if (fogDensity > 0.0) {
        float fogReach = length(vFogView);
        vec4 fogWater = vec4(fogColor * gloom(transpose(mat3(viewMatrix)) * vFogView / fogReach), 1.0);
        #ifdef TONE_MAPPING
          fogWater.rgb = toneMapping(fogWater.rgb);
        #endif
        fogWater = linearToOutputTexel(fogWater);
        vec3 fogSeen = gl_FragColor.rgb * mix(vec3(1.0), ${BACKLIT} * exp(-vec3(${LOSS_PER_METRE.join(', ')}) * fogReach), fogDensity / ${CLARITY});
        gl_FragColor.rgb = mix(fogWater.rgb, fogSeen, exp(-pow(fogReach * fogDensity, 2.0)));
      }
    #endif`,
})

export function createMurk() {
  const fog = new THREE.FogExp2(0, 0)
  return {
    fog,
    update(depth) {
      submerged.value = THREE.MathUtils.smoothstep(depth, -0.2, -0.05)
      fog.density = CLARITY * THREE.MathUtils.smoothstep(depth, 0, 0.18)
      fog.color.setRGB(...murkiness(), THREE.SRGBColorSpace)
    },
  }
}

export const squall = { value: 0 }

export function updateSquall(t, dt) {
  const { smoothstep } = THREE.MathUtils
  const passing = smoothstep(Math.sin(t * 0.055) + 0.5 * Math.sin(t * 0.131 + 2), -0.3, 0.6), steady = 0.4 * smoothstep(weather.force, 9.8, 10.8) + 0.5 * weather.hurricane
  const wanted = smoothstep(weather.force, 7.8, 9.5) * Math.max(passing, steady)
  squall.value += (wanted - squall.value) * (1 - Math.exp(-0.5 * dt))
}

export const flash = { value: new THREE.Vector3(1, 0, 0) }

export const SKY_GLSL = /* glsl */`
  uniform vec3 uLight;
  uniform float uGale, uFair, uPour;
  uniform vec3 uFlash;
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  vec3 skyBase(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 c = mix(vec3(0.30, 0.335, 0.36), vec3(0.055, 0.068, 0.082), pow(smoothstep(0.0, 0.75, h), 0.55));
    c = mix(c, mix(vec3(0.60, 0.70, 0.78), vec3(0.13, 0.29, 0.52), pow(smoothstep(0.0, 0.8, h), 0.6)), uFair);
    c *= 1.0 - 0.38 * smoothstep(1.0, 2.0, uGale);
    c = mix(c, vec3(0.205, 0.228, 0.242), uPour * 0.75 * exp(-h * 2.2));
    float toward = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uLight.x, 0.0, uLight.z))), 0.0);
    c += vec3(0.34, 0.32, 0.27) * pow(toward, 5.0) * exp(-pow((h - 0.13) / 0.13, 2.0)) * (1.0 - 0.8 * uPour);
    float off = 1.0 - dot(normalize(d.xz + 1e-5), uFlash.xy);
    c += vec3(0.50, 0.60, 0.88) * uFlash.z * (exp(-off * 14.0) * exp(-h * 4.5) + 0.10);
    return c;
  }
`

function tile(size, fill) {
  const data = new Uint8Array(size * size * 4)
  fill(data)
  const t = new THREE.DataTexture(data, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

function rippleSlopes() {
  const n = 256
  return tile(n, data => {
    const sx = new Float32Array(n * n), sy = new Float32Array(n * n), heading = Math.atan2(WIND.y, WIND.x)
    for (let i = 0; i < 90; i++) {
      const cycles = 2 + 26 * Math.random() ** 1.6, a = heading + (Math.random() - 0.5) * 2.4
      const kx = Math.round(Math.cos(a) * cycles), ky = Math.round(Math.sin(a) * cycles), k = Math.hypot(kx, ky)
      if (!k) continue
      const amp = k ** -0.55, phase = Math.random() * 7, step = 2 * Math.PI / n
      for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
        const v = Math.cos((kx * x + ky * y) * step + phase) * amp
        sx[o] += v * kx / k
        sy[o] += v * ky / k
      }
    }
    const rms = Math.sqrt(sx.reduce((a, v, i) => a + v * v + sy[i] ** 2, 0) / (n * n))
    for (let o = 0; o < n * n; o++) {
      data[o * 4] = 128 + 45 * sx[o] / rms
      data[o * 4 + 1] = 128 + 45 * sy[o] / rms
      data[o * 4 + 3] = 255
    }
  })
}

function foamLace() {
  const n = 512
  return tile(n, data => {
    const layers = [9, 21, 46].map(cells => ({ cells, points: Float32Array.from({ length: cells * cells * 2 }, Math.random) }))
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let lace = 0
      layers.forEach(({ cells, points }, l) => {
        const u = x / n * cells, v = y / n * cells, iu = Math.floor(u), iv = Math.floor(v)
        let a = 9, b = 9
        for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
          const c = ((iv + j + cells) % cells * cells + (iu + i + cells) % cells) * 2
          const d = Math.hypot(iu + i + points[c] - u, iv + j + points[c + 1] - v)
          if (d < a) { b = a; a = d } else if (d < b) b = d
        }
        lace += [0.5, 0.32, 0.18][l] * Math.max(0, 1 - (b - a) * 2.1)
      })
      const o = (y * n + x) * 4
      data[o] = data[o + 1] = data[o + 2] = 255 * lace
      data[o + 3] = 255
    }
  })
}

function ringGrid(rings, spokes, outer) {
  const position = new Float32Array((rings * spokes + 1) * 3), index = []
  for (let i = 0; i < rings; i++) {
    const r = 0.4 * (outer / 0.4) ** (i / (rings - 1))
    for (let j = 0; j < spokes; j++) {
      const a = 2 * Math.PI * (j + (i % 2) / 2) / spokes, o = (i * spokes + j + 1) * 3
      position[o] = r * Math.cos(a)
      position[o + 2] = r * Math.sin(a)
    }
  }
  const at = (i, j) => i * spokes + j % spokes + 1
  for (let j = 0; j < spokes; j++) index.push(0, at(0, j + 1), at(0, j))
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < spokes; j++) {
    index.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(position, 3))
  g.setIndex(index)
  return g
}

export const washed = { uSwell: { value: null }, uSwellAt: { value: new THREE.Vector4() }, uDrowned: { value: null } }

function decks(deck) {
  return createField(Float32Array.from({ length: deck.top.length * 2 }, (_, i) => (i % 2 && deck.hooded[i >> 1] ? deck.below : deck.top)[i >> 1] / 1000), deck.columns, deck.rows, THREE.RGFormat)
}

export const lace = { value: foamLace() }

export function createSea(hull, deck, light) {
  const half = createField(Float32Array.from(hull.half), hull.columns, hull.rows, THREE.RedFormat)
  const sheer = createField(Float32Array.from(hull.sheer), hull.columns, 1, THREE.RedFormat)
  const uniforms = {
    ...washed, ...beneath, uImmersed: immersed, uSolid: { value: decks(deck) }, uSolidSpan: { value: new THREE.Vector4(deck.start - deck.cell / 2, -deck.cell * deck.rows / 2, 1 / (deck.cell * deck.columns), 1 / (deck.cell * deck.rows)) },
    uFlash: flash, uPour: squall, uTime: { value: 0 }, uGale: { value: 1 }, uFair: { value: 0 }, uSteepness: { value: 0.82 }, uHurricane: weather.uniforms.uHurricane, uLight: { value: light }, uRipples: { value: rippleSlopes() }, uLace: lace, uHalf: { value: half },
    uHull: { value: new THREE.Vector3(hull.length, hull.bottom, hull.top) }, uToBoat: { value: new THREE.Matrix4() }, uSlam: { value: 0 },
    uWave: { value: WAVES.map(w => new THREE.Vector4(w.x, w.z, w.k, w.amplitude)) },
    uBreaker: { value: new THREE.Vector4() }, uBreakerSize: { value: new THREE.Vector2(0, 6) },
    uPhase: { value: WAVES.map(() => 0) }, uDrift: { value: origin }, uSheer: { value: sheer },
    uWakeBounds: { value: new THREE.Vector4() }, uTrail: { value: Array.from({ length: TRAIL }, () => new THREE.Vector4()) },
  }
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, transparent: true,
    vertexShader: /* glsl */`
      #define N ${WAVES.length}
      uniform vec4 uWave[N];
      uniform float uPhase[N];
      uniform float uSteepness;
      ${BREAKER_GLSL}
      uniform sampler2D uSwell;
      uniform vec4 uSwellAt;
      float swell(vec2 at) { vec2 uv = (at - uSwellAt.xy) * uSwellAt.z; vec2 off = abs(uv - 0.5); return max(off.x, off.y) > 0.49 ? 0.0 : texture2D(uSwell, uv).r * (1.0 - smoothstep(0.40, 0.49, max(off.x, off.y))); }
      varying vec3 vPos;
      varying vec3 vSlope;
      varying vec2 vRest;
      varying float vFold;
      varying float vTrail;
      void main() {
        vec3 p = position;
        float reach = length(p.xz), spacing = reach * 0.03;
        vec3 slope = vec3(0.0);
        float fold = 0.0, trail = 0.0;
        vRest = p.xz;
        for (int i = 0; i < N; i++) {
          vec4 w = uWave[i];
          float a = w.w * smoothstep(2.0, 5.0, 6.2832 / w.z / max(spacing, 1e-3));
          float f = w.z * dot(w.xy, vRest) + uPhase[i], s = sin(f), c = cos(f);
          p.xz -= w.xy * s * a * uSteepness;
          p.y += c * a;
          slope.xz += w.xy * w.z * a * s;
          slope.y += uSteepness * w.z * a * c;
          fold += w.z * a * c;
          trail += w.z * a * cos(f + 0.75);
        }
        if (reach < 20.0) {
          float lift = swell(p.xz), d = uSwellAt.w;
          slope.x -= (swell(p.xz + vec2(d, 0.0)) - swell(p.xz - vec2(d, 0.0))) / (2.0 * d);
          slope.z -= (swell(p.xz + vec2(0.0, d)) - swell(p.xz - vec2(0.0, d))) / (2.0 * d);
          p.y += lift;
          fold += 1.5 * max(lift - 0.06, 0.0);
        }
        if (uBreakerSize.x > 0.01) {
          vec2 lean;
          float ahead, across, lift = breaker(p.xz, lean, ahead, across), tall = smoothstep(0.5, 2.5, uBreakerSize.x), front = uBreakerSize.y;
          p.y += lift;
          slope.xz += lean;
          fold += 1.5 * tall * across * smoothstep(-0.35, 0.05, ahead / front) * (1.0 - smoothstep(0.7, 1.7, ahead / front));
          trail += 1.1 * tall * across * smoothstep(-5.0, -0.3, ahead / front) * (1.0 - smoothstep(0.0, 0.5, ahead / front));
        }
        vPos = p;
        vSlope = slope;
        vFold = fold;
        vTrail = trail;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      uniform mat4 projectionMatrix;
      ${BENEATH_GLSL}
      uniform bool uImmersed;
      uniform float uHurricane;
      ${MURK_GLSL}
      uniform sampler2D uRipples, uLace, uHalf;
      uniform sampler2D uSheer, uSolid, uDrowned;
      uniform vec3 uHull;
      uniform vec4 uSolidSpan;
      uniform mat4 uToBoat;
      float rail(float x) { return texture2D(uSheer, vec2(x / uHull.x, 0.5)).r - 0.05; }
      uniform vec4 uTrail[${TRAIL}];
      uniform vec4 uWakeBounds;
      uniform vec2 uDrift;
      uniform float uTime, uSlam;
      varying vec3 vPos;
      varying vec3 vSlope;
      varying vec2 vRest;
      varying float vFold;
      varying float vTrail;

      float halfBreadth(vec3 b) {
        vec2 uv = vec2(b.x / uHull.x, (b.y - uHull.y) / (uHull.z - uHull.y));
        if (uv.x < 0.0 || uv.x > 1.0) return -1.0;
        return texture2D(uHalf, clamp(uv, 0.01, 0.99)).r;
      }
      void main() {
        vec3 b = (uToBoat * vec4(vPos, 1.0)).xyz;
        bool upright = uToBoat[1].y > ${UPRIGHT};
        float over = b.y - rail(b.x), hb = halfBreadth(upright && over > 0.0 ? vec3(b.x, rail(b.x), b.z) : b), gap = abs(b.z) - hb;
        vec2 deckAt = (b.xz - uSolidSpan.xy) * uSolidSpan.zw;
        float held = 1.0, solid = uToBoat[1].y > 0.8 ? texture2D(uSolid, deckAt).r : texture2D(uSolid, deckAt).g, clear = 1.0 - smoothstep(-0.08, 0.14, over);
        if (!upright) clear = 1.0;
        bool fromTheDeep = uImmersed && length(cameraPosition.xz) > ${CLEAR_OF_THE_HULL};
        if (hb > 0.02 && gap < -0.02 && !fromTheDeep) {
          float drowned = upright ? texture2D(uDrowned, deckAt).a : 1.0;
          if (b.y < solid - 0.02 || over < 0.0 && drowned < 0.5) discard;
          held = smoothstep(0.2, 0.7, drowned);
          if (held < 0.01) discard;
        }

        vec2 world = vRest + uDrift, wind = vec2(${WIND.x.toFixed(4)}, ${WIND.y.toFixed(4)});
        vec3 toEye = cameraPosition - vPos;
        float far = length(toEye);
        toEye /= far;

        vec2 ripple = (texture2D(uRipples, world / 9.0 - wind * uTime * 0.14).xy - 0.502) * 0.8
                    + (texture2D(uRipples, world.yx / 3.1 - wind.yx * uTime * 0.30).yx - 0.502) * 0.7
                    + (texture2D(uRipples, world / 31.0 - wind * uTime * 0.06).xy - 0.502) * 0.6;
        float gust = vnoise(world * 0.045 - wind * uTime * 0.5);
        ripple *= mix(0.55, 1.25, gust) * mix(0.42, 1.0, min(uGale, 1.0));
        vec3 n = normalize(vec3(vSlope.x + ripple.x, 1.0 - vSlope.y * 0.6, vSlope.z + ripple.y));
        if (!gl_FrontFacing && !uImmersed) n = -n;
        if (!gl_FrontFacing && uImmersed) {
          float rise = max(dot(-toEye, n), 0.0), escape = 1.0 - 1.777 * (1.0 - rise * rise);
          vec3 leaving = -toEye * 1.333 + n * (sqrt(max(escape, 0.0)) - 1.333 * rise);
          vec3 above = skyBase(normalize(vec3(leaving.x, abs(leaving.y) + 0.05, leaving.z))) * vec3(0.62, 0.92, 0.88);
          vec3 c = mix(murk(reflect(-toEye, -n)) * 1.15, above, smoothstep(0.0, 0.3, escape));
          float bubbles = texture2D(uLace, world / 2.7).r * 0.6 + texture2D(uLace, world.yx / 1.1 + 0.3).r * 0.4;
          c = mix(c, murk(vec3(0.0, 1.0, 0.0)) * 1.5, smoothstep(0.45, 0.95, vFold) * smoothstep(0.35, 0.7, bubbles) * 0.75);
          c = mix(murk(-toEye), c, exp(-pow(far * ${CLARITY}, 2.0)));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        vec2 screen = gl_FragCoord.xy / vec2(textureSize(uBeneath, 0));
        float ahead = 1.0 / gl_FragCoord.w, slant = far / ahead, path = max(soundingAt(screen) - ahead, 0.0) * slant, lap = exp(-path * 7.0);
        if (dot(n, toEye) < 0.04) n = normalize(n + toEye * (0.04 - dot(n, toEye)));

        float facing = max(dot(n, toEye), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0) * mix(1.0, 0.55, smoothstep(20.0, 300.0, far));
        vec3 r = reflect(-toEye, n);
        r.y = abs(r.y) + 0.06;
        vec3 mirror = skyBase(normalize(r)) * 0.95;

        float crest = smoothstep(0.2, 2.6, vPos.y / max(uGale, 1.0));
        vec3 deep = mix(vec3(0.010, 0.030, 0.038), vec3(0.022, 0.072, 0.074), crest);
        deep = mix(deep, vec3(0.008, 0.050, 0.078), uFair * 0.8);
        float through = pow(max(dot(-toEye, normalize(vec3(uLight.x, 0.12, uLight.z))), 0.0), 2.0);
        deep += vec3(0.02, 0.115, 0.095) * crest * crest * (0.35 + 1.4 * through) * (1.0 - facing * 0.5);
        vec3 c = mix(deep, mirror, fresnel);
        float glint = pow(max(dot(normalize(uLight + toEye), n), 0.0), 220.0);
        c += vec3(0.9, 0.86, 0.75) * glint * mix(0.55, 2.4, uFair);

        float lace = texture2D(uLace, (world + ripple * 1.4) / 4.3).r * 0.45 + texture2D(uLace, (world.yx + ripple) / 1.9 + 0.3).r * 0.33 + texture2D(uLace, world / 0.83 + 0.7).r * 0.22;
        float patchy = vnoise(world * 0.075 + 7.0) * 0.6 + vnoise(world * 0.21) * 0.4;
        float breaking = smoothstep(0.60, 0.98, vFold + (patchy - 0.5) * 0.85);
        float spent = smoothstep(0.32, 0.95, vTrail + (patchy - 0.5) * 0.9);
        vec2 along = vec2(dot(world, wind), dot(world, vec2(-wind.y, wind.x)));
        float drawn = along.y + (vnoise(along * vec2(0.021, 0.045)) - 0.5) * 7.0 + (vnoise(along * vec2(0.09, 0.17) + 9.0) - 0.5) * 1.6;
        float torn = texture2D(uLace, vec2(along.x / 9.5, drawn / 2.3)).r * 0.55 + texture2D(uLace, vec2(along.x / 4.1 + 0.4, drawn / 1.15 + 0.2)).r * 0.45;
        float row = 1.0 - abs(2.0 * vnoise(vec2(along.x * 0.055, drawn * 0.33)) - 1.0), broken = vnoise(vec2(along.x * 0.13 + 20.0, drawn * 0.5));
        float gathered = pow(row, 3.0) * smoothstep(0.30, 0.62, broken) * smoothstep(0.15, 0.6, patchy), near = 1.0 - smoothstep(35.0, 140.0, far);
        float streak = mix(gathered * 0.30, smoothstep(0.62 - 0.34 * gathered, 0.92 - 0.30 * gathered, torn + 0.22 * gathered) * smoothstep(0.02, 0.35, gathered), near);
        float mottled = texture2D(uLace, vec2(along.x / 31.0, drawn / 8.7) + 0.6).r * 0.5 + vnoise(vec2(along.x * 0.35, drawn * 1.1)) * 0.3 + torn * 0.2;
        float veil = uHurricane * (0.12 + 0.38 * smoothstep(0.32, 0.68, mottled) * (0.45 + 0.55 * patchy));
        float foam = breaking * smoothstep(0.40, 0.74, lace + breaking * 0.24);
        foam = max(foam, spent * smoothstep(0.34, 0.66, lace) * 0.62);
        foam = max(foam, streak * smoothstep(0.7, 2.0, uGale) * 0.85 + veil * (1.0 - streak));

        float side = abs(b.z);
        bool aboard = hb > 0.02 && gap < -0.02;
        if (!aboard && b.x > -0.5 && b.x < uHull.x + 1.5) {
          float reachOut = max(hb < 0.0 ? length(vec2((b.x - clamp(b.x, 0.0, uHull.x)) * 2.6, side)) : gap, 0.0);
          float bow = smoothstep(3.0, 12.0, b.x);
          float width = mix(0.30, 0.55, bow) + uSlam * bow * (0.5 + 1.1 * vnoise(vec2(b.x * 2.3 + b.z, b.z * 2.3 + uTime * 2.0))) + 0.45 * vnoise(vec2(b.x * 1.6 + uTime * 5.0, uTime * 1.7));
          float collar = (1.0 - smoothstep(width * 0.2, width, reachOut)) * smoothstep(0.12, 0.55, vnoise(b.xz * 3.7 + vec2(uTime * 4.0, 0.0)) * 0.6 + lace * 0.7);
          collar *= clear * smoothstep(0.0, 0.12, halfBreadth(vec3(clamp(b.x - 0.7, 0.1, uHull.x - 0.7), b.yz)));
          foam = max(foam, collar * smoothstep(0.22, 0.62, lace * 1.1 + collar * 0.26) * 0.9);
          c *= mix(1.0, mix(0.55, 1.0, smoothstep(0.0, 1.8, reachOut)), smoothstep(-0.5, 1.5, b.x) * clear);
        }
        if (!aboard && all(greaterThan(vPos.xz, uWakeBounds.xy)) && all(lessThan(vPos.xz, uWakeBounds.zw))) {
          float nearest = 1e3, aft = 0.0, power = 0.0;
          for (int i = 0; i < ${TRAIL - 1}; i++) {
            vec2 from = uTrail[i].xy, along = uTrail[i + 1].xy - from;
            float h = clamp(dot(vPos.xz - from, along) / max(dot(along, along), 1e-4), 0.0, 1.0);
            float d = length(vPos.xz - from - along * h);
            if (d < nearest) { nearest = d; aft = mix(uTrail[i].z, uTrail[i + 1].z, h); power = mix(uTrail[i].w, uTrail[i + 1].w, h); }
          }
          float body = 1.85 * smoothstep(-1.0, 5.0, aft) * (1.0 - 0.3 * smoothstep(6.0, 11.0, aft)) + max(aft - 9.0, 0.0) * 0.06;
          float edge = 1.0 - smoothstep(0.25, 1.1, abs(nearest - body - aft * 0.055));
          float core = (1.0 - smoothstep(body * 0.55, body, nearest)) * smoothstep(8.5, 11.5, aft);
          float wake = max(edge * 0.75, core) * exp(-aft / 26.0) * power * smoothstep(0.0, 1.5, aft);
          foam = max(foam, smoothstep(0.36, 0.85, lace * 0.85 + wake * 0.42) * smoothstep(0.02, 0.3, wake));
        }
        if (uPour > 0.01 && far < 26.0) {
          float pits = 0.0;
          for (int i = 0; i < 2; i++) {
            vec2 p = world * (7.0 + 4.0 * float(i)) + 17.0 * float(i), id = floor(p);
            float h = hash21(id), age = fract(uTime * 1.9 + h * 9.0);
            vec2 centre = 0.3 + 0.4 * vec2(hash21(id + 3.7), hash21(id + 8.1));
            pits += (1.0 - smoothstep(0.0, 0.10, abs(length(fract(p) - centre) - age * 0.26))) * (1.0 - age) * (1.0 - age) * step(0.35, h);
          }
          foam = max(foam, pits * 0.30 * uPour * (1.0 - smoothstep(6.0, 26.0, far)));
        }
        foam = max(foam, lap * smoothstep(0.30, 0.62, lace * 0.75 + 0.32 * lap) * min(uGale, 1.0) * 0.85);
        vec3 white = vec3(0.60, 0.64, 0.655) * (0.72 + 0.28 * n.y) + vec3(0.12, 0.11, 0.09) * max(dot(n, uLight), 0.0);
        c = mix(c, white * (0.82 + 0.25 * lace), clamp(foam, 0.0, 0.95));

        float haze = 1.0 - exp(-pow(far / (mix(560.0 - 130.0 * uGale, 1500.0, uFair) * (1.0 - 0.74 * uPour)), 1.35));
        c = mix(c, skyBase(vec3(-toEye.x, 0.0, -toEye.z)), haze);
        gl_FragColor = vec4(c, held);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        if (path < 4.0) {
          vec3 still = texture2D(uBeneath, screen).rgb;
          vec4 landed = projectionMatrix * viewMatrix * vec4(vPos + refract(-toEye, n, 0.75) * min(path, 0.8), 1.0);
          vec2 bent = clamp(landed.xy / landed.w * 0.5 + 0.5, 0.002, 0.998);
          float beyond = (soundingAt(bent) - ahead) * slant;
          vec3 seen = beyond > 0.0 ? texture2D(uBeneath, bent).rgb : still;
          float run = beyond > 0.0 ? mix(path, min(beyond, 4.0), smoothstep(0.0, 0.3, path)) : path;
          vec3 through = seenThrough(run, min(uGale * 0.5, 1.0)) * (1.0 - fresnel) * (1.0 - clamp(foam, 0.0, 0.95));
          gl_FragColor.rgb = mix(still, mix(gl_FragColor.rgb, seen, through), smoothstep(0.0, 0.03, path));
        }
      }`,
  })
  const mesh = new THREE.Mesh(ringGrid(330, 420, 2600), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  mesh.onBeforeRender = lookBeneath
  return {
    mesh,
    update(t, boat, slam, trail) {
      uniforms.uGale.value = weather.gale
      uniforms.uFair.value = weather.fair
      uniforms.uSteepness.value = weather.steepness
      uniforms.uTime.value = t
      trail.forEach((p, i) => uniforms.uTrail.value[i].copy(p))
      const xs = trail.map(p => p.x), zs = trail.map(p => p.y), margin = 9
      uniforms.uWakeBounds.value.set(Math.min(...xs) - margin, Math.min(...zs) - margin, Math.max(...xs) + margin, Math.max(...zs) + margin)
      WAVES.forEach((w, i) => {
        uniforms.uPhase.value[i] = w.phase
        uniforms.uWave.value[i].set(w.x, w.z, w.k, w.amplitude)
      })
      uniforms.uBreaker.value.set(breaker.x, breaker.z, breaker.dx, breaker.dz)
      uniforms.uBreakerSize.value.set(breaker.height, breaker.front)
      uniforms.uToBoat.value.copy(boat.matrixWorld).invert()
      uniforms.uSlam.value = slam
    },
  }
}

export function createSky(light) {
  const uniforms = { uFlash: flash, uPour: squall, uLight: { value: light }, uTime: { value: 0 }, uGale: { value: 1 }, uFair: { value: 0 }, uSubmerged: submerged }
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      ${MURK_GLSL}
      uniform float uTime, uSubmerged;
      varying vec3 vDir;
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyBase(d);
        float h = max(d.y, 0.0);
        vec2 p = d.xz / (h + 0.16) * 1.15 - vec2(${WIND.x.toFixed(3)}, ${WIND.y.toFixed(3)}) * uTime * 0.045;
        float warp = fbm(p * 0.7 + 4.0);
        float cloud = fbm(p + warp * 0.8), under = fbm(p + warp * 0.8 + uLight.xz * 0.22);
        float body = smoothstep(mix(0.28, 0.46, uFair), mix(0.72, 0.80, uFair), cloud), lit = clamp((under - cloud) * 3.2 + 0.5, 0.0, 1.0);
        vec3 shade = mix(vec3(0.48), vec3(1.55), lit) * mix(1.22, 0.78, body);
        vec3 stormy = c * shade, broken = mix(c, vec3(0.74, 0.77, 0.80) * mix(0.75, 1.12, lit), body * 0.9);
        c = mix(c, mix(stormy, broken, uFair), smoothstep(0.015, 0.2, h));
        c = mix(c, skyBase(d), uPour * 0.7);
        c = mix(c, murk(d), uSubmerged * (1.0 - smoothstep(-0.02, 0.03, d.y)));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 32), material)
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  return { mesh, update: t => {
    uniforms.uTime.value = t
    uniforms.uGale.value = weather.gale
    uniforms.uFair.value = weather.fair
  } }
}
