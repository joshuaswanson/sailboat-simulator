import * as THREE from 'three'
import { beneath, lookBeneath } from './beneath.js'
import { createField, updateField } from './field.js'
import { ACROSS, DROP, DeckFlow, HullWash, SPREAD, SeaAlongside } from './flow.js'
import { SKY_GLSL, UPRIGHT, flash, lace, seenHeight, squall, weather, washed } from './sea.js'

const { clamp } = THREE.MathUtils
const FALL = 0.12
const WET = 0.002
const REACH = 0.12

const floats = (columns, rows) => createField(new Float32Array(columns * rows * 4), columns, rows, THREE.RGBAFormat)

class Layer {
  constructor(flow, cellOf, solid, drowned = null, rail = null) {
    const { columns, rows, inside, bed } = flow
    Object.assign(this, { flow, cellOf, solid, drowned, rail, exposed: new Uint8Array(flow.n).fill(1), surface: floats(columns, rows), motion: floats(columns, rows) })
    for (const c of flow.well) if (c < flow.n) this.exposed[c] = 0
    this.drawn = Uint8Array.from(cellOf, (c, g) => c >= 0 || inside[g] && this.around(g).some(h => cellOf[h] >= 0) ? 1 : 0)
    this.shown = []
    this.drawn.forEach((d, g) => { if (d) this.shown.push(g) })
    const ring = near => near.map((_, g) => g).filter(g => !near[g] && this.around(g).some(h => near[h]))
    const known = Array.from(this.drawn)
    this.margins = [0, 1].map(() => {
      const cells = ring(known).map(g => [g, this.around(g).filter(h => known[h])])
      for (const [g] of cells) known[g] = 1
      return cells
    })
    this.neighbours = this.shown.map(g => this.around(g).filter(h => cellOf[h] >= 0 && inside[h]))
    this.lean = new Float32Array(columns * rows * 2)
    for (const g of this.shown) {
      const c = cellOf[g]
      if (c < 0 || !inside[g]) continue
      let x = 0, z = 0
      for (const [step, dx, dz] of [[1, 1, 0], [-1, -1, 0], [columns, 0, 1], [-columns, 0, -1]]) {
        const d = cellOf[g + step] ?? -1
        if (d >= 0 && bed[c] - (inside[g + step] ? bed[d] : bed[c]) > FALL) { x += dx; z += dz }
      }
      const size = Math.hypot(x, z) || 1
      this.lean[g * 2] = x / size * flow.cell * 0.55
      this.lean[g * 2 + 1] = z / size * flow.cell * 0.55
    }
  }

  around(g) {
    const { columns, rows } = this.flow, x = g % columns, y = Math.floor(g / columns), near = []
    for (let j = Math.max(y - 1, 0); j <= Math.min(y + 1, rows - 1); j++) for (let i = Math.max(x - 1, 0); i <= Math.min(x + 1, columns - 1); i++) if (i !== x || j !== y) near.push(j * columns + i)
    return near
  }

  update(sea, dt) {
    const { flow, cellOf, solid, neighbours, drowned } = this, { smoothstep } = THREE.MathUtils, ease = 1 - Math.exp(-9 * dt), swiftly = 1 - Math.exp(-25 * dt), { bed, head, froth, u, v, open, level } = flow
    const surface = this.surface.values, motion = this.motion.values
    const seaCovers = (g, open) => smoothstep(open - this.rail[g % flow.columns], 0.03, 0.13) * (flow.inside[g] ? smoothstep(open - bed[g], 0.03, 0.13) : 1)
    const drown = (g, height, deep) => {
      const open = sea.at(flow.x[g], flow.z[g]), settled = this.exposed[g] * smoothstep(open - this.rail[g % flow.columns], 0, 0.1) * smoothstep(deep, 0.45, 0.9) * (1 - smoothstep(Math.abs(open - height), 0.12, 0.38))
      const swept = (flow.reached[g] > 0 || !flow.inside[g]) * smoothstep(flow.tipped, 0, 0.35)
      drowned[g] = Math.max(Math.min(drowned[g] + (Math.max(settled, swept) - drowned[g]) * (swept ? swiftly : ease), swept ? 1 : seaCovers(g, open)), 0)
      motion[g * 4 + 3] = drowned[g]
      surface[g * 4] = height + (open + 0.012 - height) * smoothstep(drowned[g], 0.1, 0.5)
    }
    this.shown.forEach((g, k) => {
      const c = cellOf[g], o = g * 4
      if (c >= 0 && !open[c] && head[c] - bed[c] > WET) {
        surface[o] = head[c]
        surface[o + 1] = head[c] - bed[c]
        surface[o + 2] = froth[c]
        surface[o + 3] = 1
        motion[o] = u[c]
        motion[o + 1] = v[c]
        motion[o + 2] = 0
        if (drowned) drown(g, head[c], head[c] - bed[c])
        return
      }
      const own = c >= 0 && !open[c] ? bed[c] : solid[g], wet = neighbours[k].map(h => cellOf[h]).filter(d => head[d] - bed[d] > WET), peers = wet.filter(d => bed[d] > own - DROP)
      let height = 0, deep = 0, white = 0, along = 0, across = 0, n = 0
      for (const d of peers.length ? peers : wet) {
        height += head[d]
        deep += head[d] - bed[d]
        white += froth[d]
        along += u[d]
        across += v[d]
        n++
      }
      if (n) { height /= n; deep /= n; white /= n; along /= n; across /= n } else height = own
      const overside = c >= 0 && open[c], flooding = overside && level[c] > height - 0.03 && n
      const wall = !overside && n && own > height + 0.01
      surface[o] = flooding ? level[c] : overside || wall ? height : Math.min(height, own)
      surface[o + 1] = flooding ? Math.max(deep, 0.3) : wall ? deep : 0
      surface[o + 2] = white
      surface[o + 3] = 0
      motion[o] = along
      motion[o + 1] = across
      motion[o + 2] = wall && own - height > DROP ? 1 : 0
      if (!drowned) return
      if (flooding) {
        drowned[g] = flow.tipped > 0.35 ? 1 : Math.min(drowned[g] + (1 - drowned[g]) * ease, seaCovers(g, level[c]))
        motion[o + 3] = drowned[g]
      } else drown(g, surface[o], wall ? deep : 0)
    })
    for (const margin of this.margins) for (const [g, near] of margin) {
      let height = 0
      let under = 0
      for (const h of near) {
        height += surface[h * 4]
        under += motion[h * 4 + 3]
      }
      surface[g * 4] = height / near.length
      motion[g * 4 + 3] = under / near.length
    }
    updateField(this.surface)
    updateField(this.motion)
  }

  geometry() {
    const { flow, cellOf, drawn } = this, { columns, rows, start, cell, bed, inside } = flow, index = [], corners = [], position = [], lean = []
    const place = g => [start + cell * (g % columns), 0, cell * (Math.floor(g / columns) - (rows - 1) / 2)]
    for (let g = 0; g < columns * rows; g++) {
      position.push(...place(g))
      lean.push(this.lean[g * 2], this.lean[g * 2 + 1])
      corners.push(-1, -1, -1, -1)
    }
    const height = g => cellOf[g] >= 0 && inside[g] ? bed[cellOf[g]] : null
    for (let g = 0; g < columns * (rows - 1); g++) {
      const quad = [g, g + 1, g + columns, g + columns + 1]
      if (g % columns === columns - 1 || !quad.every(i => drawn[i])) continue
      const beds = quad.map(height).filter(h => h !== null), brink = Math.max(...beds) - Math.min(...beds) > DROP, from = position.length / 3
      if (brink) for (const c of quad) {
        position.push(...place(c))
        lean.push(this.lean[c * 2], this.lean[c * 2 + 1])
        corners.push(...quad)
      }
      const [a, b, c, d] = brink ? [from, from + 1, from + 2, from + 3] : quad
      index.push(a, c, b, b, c, d)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('lean', new THREE.Float32BufferAttribute(lean, 2))
    geometry.setAttribute('corners', new THREE.Float32BufferAttribute(corners, 4))
    geometry.setIndex(index)
    return geometry
  }
}

function waterMaterial(layer, light, time) {
  const { start, cell, columns, rows, inside } = layer.flow, aboard = floats(columns, rows)
  inside.forEach((held, g) => { aboard.values[g * 4] = held })
  updateField(aboard)
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uFlash: flash, uPour: squall, uLight: { value: light }, uGale: weather.uniforms.uGale, uFair: weather.uniforms.uFair, uLace: lace,
      uSurface: { value: layer.surface }, uMotion: { value: layer.motion }, uTime: time, uUp: onDeck.uUp, uEyeDepth: onDeck.uEyeDepth, uBeneath: beneath.uBeneath, uAboard: { value: aboard },
      uGrid: { value: new THREE.Vector4(start, -cell * (rows - 1) / 2, 1 / cell, cell) }, uSize: { value: new THREE.Vector2(columns, rows) },
    },
    vertexShader: /* glsl */`
      attribute vec2 lean;
      attribute vec4 corners;
      varying vec2 vPool;
      uniform sampler2D uSurface, uMotion;
      uniform vec4 uGrid;
      uniform vec2 uSize;
      uniform vec3 uUp;
      varying float vStray;
      float tilt(vec2 at) { return dot(at, uUp.xz) / uUp.y; }
      vec4 levelledCell(float g) {
        vec2 cell = vec2(mod(g, uSize.x), floor(g / uSize.x));
        vec4 s = texelFetch(uSurface, ivec2(cell), 0);
        s.r += tilt(uGrid.xy + cell * uGrid.w);
        return s;
      }
      varying vec2 vCell;
      varying vec3 vBoat, vWorld;
      void main() {
        vCell = (position.xz - uGrid.xy) * uGrid.z;
        vec4 s = texelFetch(uSurface, ivec2(vCell + 0.5), 0);
        vec3 p = vec3(position.x + lean.x * s.a, s.r, position.z + lean.y * s.a);
        vPool = vec2(0.0);
        vStray = corners.x < 0.0 ? texelFetch(uMotion, ivec2(vCell + 0.5), 0).b : 0.0;
        if (corners.x >= 0.0) {
          vec4 low = levelledCell(corners.x);
          float high = low.r;
          for (int i = 1; i < 4; i++) {
            vec4 other = levelledCell(corners[i]);
            high = max(high, other.r);
            if (other.r < low.r) low = other;
          }
          if (high - low.r > ${DROP.toFixed(2)}) {
            p = vec3(position.x, min(s.r, low.r - tilt(position.xz) + 0.06), position.z);
            vPool = vec2(1.0, low.g);
          }
        }
        vBoat = p;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      uniform sampler2D uSurface, uMotion, uLace, uBeneath, uAboard;
      uniform mat4 modelMatrix, projectionMatrix;
      uniform vec4 uGrid;
      uniform vec2 uSize;
      uniform float uTime, uEyeDepth;
      varying vec2 vCell, vPool;
      varying float vStray;
      varying vec3 vBoat, vWorld;
      uniform vec3 uUp;
      vec4 surface(vec2 cell) { return texture2D(uSurface, (cell + 0.5) / uSize); }
      float web(vec2 p) { return texture2D(uLace, p / 1.3).r * 0.55 + texture2D(uLace, p.yx / 0.47 + 0.3).r * 0.45; }
      vec2 swirl(vec2 p) { return vec2(vnoise(p * 7.0), vnoise(p * 7.0 + 31.0)) * 0.6 + vec2(vnoise(p * 17.0), vnoise(p * 17.0 + 17.0)) * 0.4 - 0.5; }
      float dimples(vec2 p) { return vnoise(p * 5.0 + uTime * 0.7) * 0.55 + vnoise(p.yx * 9.0 - uTime * 0.9) * 0.3 + vnoise(p * 19.0 + uTime * 1.3) * 0.15; }
      float focused(vec2 p) {
        float a = abs(vnoise(p * 9.0 + uTime * 0.8) - 0.5), b = abs(vnoise(p.yx * 11.0 - uTime * 0.7) - 0.5);
        return pow(1.0 - min(a, b) * 2.0, 10.0);
      }
      void main() {
        vec4 s = surface(vCell);
        if (vStray > 0.001) discard;
        bool brink = vPool.x > 0.5;
        float depth = brink ? vPool.y : s.g;
        if (depth < 0.0008) discard;
        vec2 flow = vec2(0.0);
        for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) flow += texture2D(uMotion, (vCell + 0.5 + 2.0 * vec2(i, j)) / uSize).xy;
        flow *= 0.45 / 9.0;
        vec2 grade = vec2(surface(vCell + vec2(1.0, 0.0)).r - surface(vCell - vec2(1.0, 0.0)).r, surface(vCell + vec2(0.0, 1.0)).r - surface(vCell - vec2(0.0, 1.0)).r) * 0.5 * uGrid.z;
        if (brink) grade = -uUp.xz / uUp.y;
        vec3 lie = normalize(mat3(modelMatrix) * vec3(-grade.x, 1.0, -grade.y));
        float falling = (1.0 - smoothstep(0.42, 0.72, lie.y)) * (1.0 - smoothstep(0.08, 0.22, depth)), pace = length(flow);

        float beat = uTime * 2.2, a = fract(beat), b = fract(beat + 0.5), blend = abs(a * 2.0 - 1.0);
        vec2 first = vBoat.xz - flow * a / 2.2 + floor(beat) * 0.37, second = vBoat.xz - flow * b / 2.2 + floor(beat + 0.5) * 0.37 + 0.19;
        float froth = mix(web(first), web(second), blend);
        vec2 chop = mix(swirl(first), swirl(second), blend) * (0.10 + 0.32 * min(pace, 1.6));
        vec2 sheet = vec2((vBoat.x + vBoat.z * 0.8 - (vBoat.y - 1.3) * (uUp.x + uUp.z * 0.8) / uUp.y) * 2.2, vBoat.y * 0.8 + uTime * 1.7);
        sheet.x += (vnoise(vec2(sheet.x * 1.1, sheet.y * 1.6)) - 0.5) * 0.8 + (vnoise(vec2(sheet.x * 3.7 + 9.0, sheet.y * 4.0)) - 0.5) * 0.22;
        float torn = smoothstep(0.30, 0.72, vnoise(vec2(sheet.x * 1.3 + 5.0, sheet.y * 1.1)) * 0.65 + vnoise(sheet * vec2(3.1, 2.6)) * 0.35);
        float streaks = texture2D(uLace, sheet).r * 0.6 + texture2D(uLace, sheet * vec2(2.3, 1.3) + 0.4).r * 0.4;
        froth = mix(froth, streaks, falling);

        vec3 n = normalize(mat3(modelMatrix) * vec3(-grade.x + chop.x, 1.0, -grade.y + chop.y)), eye = normalize(cameraPosition - vWorld);
        if (dot(n, eye) < 0.05) n = normalize(n + eye * (0.05 - dot(n, eye)));
        float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
        vec3 r = reflect(-eye, n);
        r.y = abs(r.y) + 0.05;

        float white = clamp(s.b * 0.75 + falling * mix(0.12, 0.46, torn) + 0.12 * smoothstep(0.8, 1.8, pace), 0.0, 1.0);
        float rim = (1.0 - smoothstep(0.003, 0.03, depth)) * white;
        float foam = smoothstep(0.86 - 0.55 * white, 1.12 - 0.55 * white, froth + 0.15 * rim) * smoothstep(0.02, 0.25, white);
        foam = max(foam, smoothstep(0.12, 0.55, depth) * min(uGale * 0.5, 1.0) * (0.12 + 0.55 * smoothstep(0.36, 0.66, web(first * 0.45) * 0.5 + web(second * 0.3 + 0.2) * 0.5)));
        float level = dimples(vBoat.xz);
        vec2 dimple = (vec2(dimples(vBoat.xz + vec2(0.02, 0.0)), dimples(vBoat.xz + vec2(0.0, 0.02))) - level) / 0.02 * 0.07 * smoothstep(0.0, 0.08, depth);
        vec3 still = normalize(mat3(modelMatrix) * vec3(-grade.x + dimple.x + chop.x * 0.6, 1.0, -grade.y + dimple.y + chop.y * 0.6));
        vec3 bent = refract(-eye, still, 0.75), down = normalize(mat3(modelMatrix) * vec3(0.0, -1.0, 0.0));
        float path = min(depth / max(dot(bent, down), 0.35), 1.6);
        vec4 bottom = projectionMatrix * viewMatrix * vec4(vWorld + bent * path, 1.0);
        vec2 landed = (vBoat.xz + (bent * mat3(modelMatrix)).xz * path - uGrid.xy) * uGrid.z;
        float aboard = mix(1.0, smoothstep(0.35, 0.75, texture2D(uAboard, (landed + 0.5) / uSize).r), smoothstep(0.05, 0.2, depth));
        vec3 under = texture2D(uBeneath, clamp(bottom.xy / bottom.w * 0.5 + 0.5, 0.002, 0.998)).rgb;
        under *= 1.0 + (focused(vBoat.xz) - 0.22) * 0.13 * smoothstep(0.01, 0.12, depth) * (1.0 - smoothstep(0.35, 0.9, depth));

        float drowned = texture2D(uMotion, (vCell + 0.5) / uSize).a;
        float murk = 4.0 * pow(depth, 3.0), milk = 0.5 * (1.0 - exp(-depth * 5.0 * white * white)) * (1.0 - 0.8 * smoothstep(0.2, 0.55, depth));
        vec3 clear = exp(-vec3(0.80, 0.42, 0.52) * (path + depth) - murk) * mix(1.0, 0.86, smoothstep(0.0, 0.05, depth)) * (1.0 - milk) * (1.0 - smoothstep(0.15, 0.5, drowned) * smoothstep(0.0, 0.12, depth));
        clear *= aboard * (1.0 - fresnel) * (1.0 - foam * 0.92);
        vec3 water = mix(mix(vec3(0.105, 0.130, 0.118), vec3(0.020, 0.052, 0.050), smoothstep(0.2, 0.85, depth)), vec3(0.27, 0.295, 0.285), milk);
        vec3 c = mix(water, skyBase(normalize(r)), fresnel);
        c = mix(c, vec3(0.60, 0.64, 0.655) * (0.78 + 0.22 * n.y), foam * 0.92);
        c += vec3(0.9, 0.86, 0.75) * pow(max(dot(normalize(uLight + eye), n), 0.0), 180.0) * 0.6 * (1.0 - foam);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - clear) + under * clear;
        gl_FragColor.a = smoothstep(0.42, 0.62, uUp.y) * smoothstep(0.0008, 0.007, depth) * (1.0 - smoothstep(0.5, 0.95, drowned)) * (1.0 - smoothstep(0.03, 0.2, uEyeDepth));
      }`,
  })
}

export const onDeck = { uEyeDepth: { value: -1 }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uDeck: { value: floats(1, 1) }, uDeckGrid: { value: new THREE.Vector4(0, 0, 1, 1) } }

const SEGMENTS = 10

function createFalls(flow, light, time) {
  const { falls, cell, columns, x, z } = flow, at = new Map(falls.map((f, i) => [`${f.high},${f.axis},${f.out}`, i]))
  const beside = falls.map(f => [-1, 1].map(way => at.get(`${f.high + way * (f.axis ? 1 : columns)},${f.axis},${f.out}`) ?? -1))
  const strip = [], index = [], edge = [], facing = [], ends = [new Float32Array(falls.length * 4), new Float32Array(falls.length * 4)]
  for (let i = 0; i <= SEGMENTS; i++) strip.push(0, i / SEGMENTS, 0, 1, i / SEGMENTS, 0)
  for (let i = 0; i < SEGMENTS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3)
  for (const f of falls) {
    edge.push(x[f.high] + (f.axis ? 0 : f.out * cell * 0.55), z[f.high] + (f.axis ? f.out * cell * 0.55 : 0))
    facing.push(f.axis ? 0 : f.out, f.axis ? f.out : 0, f.free ? 1 : 0)
  }
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3))
  geometry.setAttribute('edge', new THREE.InstancedBufferAttribute(new Float32Array(edge), 2))
  geometry.setAttribute('facing', new THREE.InstancedBufferAttribute(new Float32Array(facing), 3))
  const attributes = ends.map((array, i) => {
    const attribute = new THREE.InstancedBufferAttribute(array, 4).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute(i ? 'finish' : 'start', attribute)
    return attribute
  })
  geometry.setIndex(index)
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uFlash: flash, uPour: squall, uLight: { value: light }, uGale: weather.uniforms.uGale, uFair: weather.uniforms.uFair, uLace: lace, uUp: onDeck.uUp, uTime: time },
    vertexShader: /* glsl */`
      attribute vec2 edge;
      attribute vec3 facing;
      attribute vec4 start, finish;
      uniform vec3 uUp;
      varying vec4 vFall;
      varying vec3 vWorld;
      void main() {
        vec4 lip = mix(start, finish, position.x);
        float t = position.y * lip.z, along = (position.x - 0.5) * ${cell.toFixed(3)};
        vec2 out2 = facing.xy, side = abs(facing.yx), pull = -uUp.xz * 0.5 * 9.81 * t * t;
        float away = lip.w * t + dot(pull, out2);
        if (facing.z < 0.5) away = max(away, 0.004);
        vec2 at = edge + side * (along + dot(pull, side)) + out2 * away;
        vec4 world = modelMatrix * vec4(at.x, lip.x - 0.5 * 9.81 * uUp.y * t * t, at.y, 1.0);
        vWorld = world.xyz;
        vFall = vec4(dot(edge, side) + along + dot(edge, abs(out2)) * 0.37, t, lip.y / (lip.w + 9.81 * t + 0.25), position.y);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      uniform sampler2D uLace;
      uniform float uTime;
      uniform vec3 uUp;
      varying vec4 vFall;
      varying vec3 vWorld;
      void main() {
        float thick = vFall.z;
        if (thick < 0.0002) discard;
        float age = vFall.y - uTime;
        float sway = vFall.x + 0.22 * (vnoise(vec2(vFall.x * 1.7, age * 2.1)) - 0.5) + 0.08 * (vnoise(vec2(vFall.x * 6.0, age * 5.0)) - 0.5);
        float strands = texture2D(uLace, vec2(sway * 1.3, age * 0.95)).r * 0.55 + texture2D(uLace, vec2(sway * 2.9 + 0.4, age * 2.0)).r * 0.45, scattered = smoothstep(0.08, 0.42, vFall.y);
        float body = smoothstep(0.0, 0.022, thick), torn = smoothstep(0.0, 0.45, vFall.y);
        float solid = smoothstep(0.62 - 0.62 * body, 0.80 - 0.45 * body, strands + 0.35 * (1.0 - torn));
        vec3 eye = normalize(cameraPosition - vWorld), n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        if (dot(n, eye) < 0.0) n = -n;
        n = normalize(n + vec3(strands - 0.5, 0.0, 0.5 - strands) * 0.7);
        float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
        vec3 r = reflect(-eye, n);
        r.y = abs(r.y) + 0.05;
        float foam = smoothstep(0.42, 0.85, strands + 0.30 * torn);
        vec3 c = mix(vec3(0.11, 0.165, 0.165), skyBase(normalize(r)), fresnel);
        c = mix(c, vec3(0.56, 0.60, 0.615), foam * 0.85);
        float gathered = mix(1.0, smoothstep(0.38, 0.68, vnoise(vec2(vFall.x * 1.6, age * 0.9)) * 0.7 + vnoise(vec2(vFall.x * 4.3, age * 2.2)) * 0.3), smoothstep(0.02, 0.22, vFall.y));
        gl_FragColor = vec4(c, gathered * smoothstep(0.55, 0.8, uUp.y) * (1.0 - 0.9 * scattered) * smoothstep(0.75 * scattered - 0.1, 0.75 * scattered + 0.2, strands) * solid * mix(0.30 + 0.35 * body, 0.88, foam) * smoothstep(0.0002, 0.0016, thick));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return {
    mesh,
    update() {
      falls.forEach((f, i) => ends.forEach((array, end) => {
        const other = falls[beside[i][end]], joined = other && other.time && f.time && Math.abs(other.lip - f.lip) < 0.15
        const blend = key => joined ? (f[key] + other[key]) / 2 : f[key]
        array.set([joined ? (flow.head[f.high] + flow.head[other.high]) / 2 : flow.head[f.high], f.time ? (joined ? blend('flow') : f.flow * 0.3) * (1 - 0.9 * flow.tipped) : 0, blend('time'), blend('exit')], i * 4)
      }))
      for (const attribute of attributes) attribute.needsUpdate = true
    },
  }
}

export function createDeckWater(deck, hull, light, midships) {
  const wash = new HullWash(hull), last = deck.start + deck.cell * (deck.columns - 1), half = deck.cell * (deck.rows - 1) / 2
  const sea = new SeaAlongside(deck.start, last, half), time = { value: 0 }
  const rail = Float32Array.from({ length: deck.columns }, (_, i) => {
    const along = clamp((deck.start + deck.cell * i) / hull.length, 0, 1) * (hull.sheer.length - 1), at = Math.min(Math.floor(along), hull.sheer.length - 2)
    return THREE.MathUtils.lerp(hull.sheer[at], hull.sheer[at + 1], along - at) - 0.05
  })
  const flow = new DeckFlow(deck, rail)
  const upper = new Layer(flow, Int32Array.from({ length: flow.n }, (_, g) => flow.inside[g] || [1, -1, deck.columns, -deck.columns].some(d => flow.inside[g + d]) ? g : -1), Float32Array.from(deck.top, h => h / 1000), new Float32Array(flow.n), rail)
  const sheltered = Int32Array.from({ length: flow.n }, (_, g) => flow.hooded[g] ? flow.under[g] : flow.hooded[g + 1] && !flow.hooded[g - 1] && flow.x[g] < 4 ? g : -1)
  const lower = new Layer(flow, sheltered, Float32Array.from(deck.below, h => h / 1000))
  const meshes = [lower, upper].map((layer, i) => {
    const mesh = new THREE.Mesh(layer.geometry(), waterMaterial(layer, light, time))
    mesh.frustumCulled = false
    mesh.renderOrder = 1 + i
    mesh.onBeforeRender = lookBeneath
    return mesh
  })
  onDeck.uDeck.value = upper.surface
  onDeck.uDeckGrid.value.set(deck.start - deck.cell / 2, -half - deck.cell / 2, 1 / (deck.cell * deck.columns), 1 / (deck.cell * deck.rows))
  const swell = createField(wash.height, ACROSS, ACROSS, THREE.RedFormat)
  washed.uSwell.value = swell
  washed.uDrowned.value = upper.motion

  const falls = createFalls(flow, light, time)
  meshes.push(falls.mesh)
  const up = onDeck.uUp.value, turn = new THREE.Quaternion(), local = new THREE.Vector3(), waterPlane = new THREE.Vector4(), aboardPlane = new THREE.Vector4(), stream = [0, 0]
  return {
    flow, meshes,
    update(t, dt, ship, model) {
      time.value = t
      up.set(0, 1, 0).applyQuaternion(turn.setFromRotationMatrix(model.matrixWorld).invert())
      sea.update(model, up.y, wash)
      wash.update(dt, ship, sea, midships, up.y > UPRIGHT)
      stream[0] = -ship.speed
      flow.update(dt, up, sea, stream, model.matrixWorld.elements[13])
      flow.ease(up, sea)
      upper.update(sea, dt)
      lower.update(sea, dt)
      falls.update()
      for (const mesh of meshes) mesh.visible = up.y >= UPRIGHT
      updateField(swell, wash.height)
      washed.uSwellAt.value.set(wash.corner.x - SPREAD / 2, wash.corner.y - SPREAD / 2, 1 / (ACROSS * SPREAD), SPREAD)
    },
    planeAt(eye, model, plane) {
      const { x, z } = eye, seaAt = (x, z) => seenHeight(x, z) + wash.heightAt(x, z), sea = seaAt(x, z)
      plane.set((seaAt(x + REACH, z) - sea) / REACH, -1, (seaAt(x, z + REACH) - sea) / REACH, sea - eye.y)
      if (up.y < UPRIGHT) return plane
      model.worldToLocal(local.copy(eye))
      const i = (local.x - deck.start) / deck.cell, j = (local.z + half) / deck.cell, column = Math.floor(i), row = Math.floor(j), a = i - column, b = j - row
      const at = (field, c, r) => field.values[((row + r) * deck.columns + column + c) * 4 + (field === upper.motion ? 3 : 0)]
      const nearer = a + b < 1, share = nearer ? 1 - a - b : a + b - 1, right = nearer ? a : 1 - b, below = nearer ? b : 1 - a, own = nearer ? 0 : 1
      const blend = field => share * at(field, own, own) + right * at(field, 1, 0) + below * at(field, 0, 1)
      const corner = at(upper.surface, own, own), alongX = nearer ? at(upper.surface, 1, 0) - corner : corner - at(upper.surface, 0, 1), alongZ = nearer ? at(upper.surface, 0, 1) - corner : corner - at(upper.surface, 1, 0)
      const height = (blend(upper.surface) - local.y) * up.y
      local.set(alongX / deck.cell, -1, alongZ / deck.cell).multiplyScalar(up.y).applyQuaternion(turn.setFromRotationMatrix(model.matrixWorld))
      return plane.lerp(aboardPlane.set(local.x, local.y, local.z, height), 1 - THREE.MathUtils.smoothstep(blend(upper.motion), 0.2, 0.5))
    },
    depthOver(eye, model) {
      return clamp(this.planeAt(eye, model, waterPlane).w, -1, 9)
    },
    lively(tries, tell) {
      for (let k = 0; k < tries; k++) {
        const i = Math.floor(Math.random() * flow.n), pace = Math.hypot(flow.u[i], flow.v[i])
        if (flow.open[i] || flow.depth[i] < 0.05 || pace < 1.3) continue
        tell(local.set(flow.x[i], flow.head[i], flow.z[i]), flow.u[i], flow.v[i], clamp((pace - 1.3) / 2, 0.1, 1))
      }
    },
  }
}
