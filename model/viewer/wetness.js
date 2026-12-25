import * as THREE from 'three'

const SOAKS = 1, SHEDS = 0
const wood = [SOAKS, 0.50, 1.25, 0.34], cloth = [SOAKS, 0.42, 1.2, 0.58], cordage = [SOAKS, 0.38, 1.1, 0.62]
const paint = [SHEDS, 0.06, 1.06, 0.10], varnish = [SHEDS, 0.12, 1.12, 0.06], metal = [SHEDS, 0.04, 1, 0.13], patina = [SHEDS, 0.28, 1.25, 0.24], plastic = [SHEDS, 0.06, 1, 0.12]
const RESPONSE = {
  teak_sole: wood, grey_teak: [SOAKS, 0.55, 1.45, 0.34],
  canvas_sage: cloth, canvas_tan: cloth, cushion_taupe: cloth, cushion_teal: cloth, bag_white: [SOAKS, 0.26, 1.1, 0.5], lifesling: [SOAKS, 0.26, 1.1, 0.5], piping: cloth,
  sailcloth: [SOAKS, 0.17, 1.12, 0.40], rope: cordage, rope_plain: cordage, deck_nonskid: [SOAKS, 0.24, 1.1, 0.26],
  honey: varnish, mahogany: varnish, red_panel: varnish,
  hull_green: paint, white_paint: paint, cream_paint: paint, cabin_cream: paint, spar_cream: paint, bottom_black: [SHEDS, 0.20, 1, 0.16], letter_tan: paint, letter_white: paint,
  verdigris: patina, weathered_bronze: patina, cowl_patina: patina, galvanised: [SHEDS, 0.20, 1, 0.24], bronze: [SHEDS, 0.12, 1.1, 0.16],
  shadow: [SHEDS, 0, 1, 1], cowl_inside: [SHEDS, 0, 1, 1],
  stainless: metal, aluminium: metal, wire: metal,
}

export const soaking = { uWetness: { value: new THREE.Vector2() }, uRain: { value: 0 } }

export const responseOf = material => {
  const [soaks, darken, saturate, gloss] = RESPONSE[material.name] ?? plastic
  return { value: new THREE.Vector4(soaks, darken, saturate, gloss) }
}

export function soak(dt, { rain, wash, warmth }) {
  const [film, fibre] = [soaking.uWetness.value.x, soaking.uWetness.value.y]
  const supply = Math.min(Math.max(rain * 2.5, wash * 1.2), 1), drying = 0.6 + warmth
  const approach = (now, seconds, dries) => supply > now ? now + (supply - now) * (1 - Math.exp(-dt / seconds)) : Math.max(now - dt * drying / dries, supply)
  soaking.uWetness.value.set(approach(film, 0.8, 38), approach(fibre, 3.5, 110))
  soaking.uRain.value = Math.min(rain * 2.5, 1)
}

export const WET_DECLARE = /* glsl */`
  uniform vec2 uWetness;
  uniform float uRain;
  uniform vec4 uResponse;`

export const WET_COLOUR = /* glsl */`
  float blotch = texture2D(uLace, vBoat.xz / vec2(1.9, 1.3) + vBoat.y * 0.37).r * 0.6 + texture2D(uLace, vBoat.xy / 3.7 + 0.2).r * 0.4;
  float aloft = max(vBoat.y - 1.3, 0.0) * 0.16 * (1.0 - uRain), nearSea = 0.5 * (1.0 - smoothstep(0.2, 0.9, vBoat.y));
  float supply = mix(uWetness.x, uWetness.y, uResponse.x);
  float wet = smoothstep(0.0, 0.42, supply * (1.55 + nearSea) - 0.55 * blotch - aloft - 0.06);
  wet = max(wet, min(film * 1.8, 1.0));
  vec3 soaked = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, uResponse.z) * (1.0 - uResponse.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, max(soaked, 0.0), wet);`

export const WINDOW_DROPS = /* glsl */`
  vec3 facing = abs(normalize(vFacing));
  vec2 pane = facing.y > 0.8 ? vBoat.xz : facing.z > facing.x ? vBoat.xy : vBoat.zy;
  float soaked = clamp(max(uWetness.x, uRain), 0.0, 1.0), cover = 0.0, glow = 0.0;
  for (int i = 0; i < 3; i++) {
    float size = i == 0 ? 0.040 : i == 1 ? 0.024 : 0.055;
    vec2 p = pane / size + 13.7 * float(i);
    bool running = i == 2;
    if (running) {
      vec2 plumb = vBoat.xz - (vBoat.y - 1.9) * uUp.xz / max(uUp.y, 0.35);
      if (facing.y <= 0.8) p.x = (facing.z > facing.x ? plumb.x : plumb.y) / size + 13.7 * float(i);
      float lane = floor(p.x), pace = 0.6 + 1.6 * fract(sin(lane * 91.7) * 437.5);
      p.x += 0.16 * sin(p.y * 1.3 + lane * 4.0);
      p.y = p.y * 0.30 + uSailTime * pace * 0.55 + lane * 3.7;
    }
    vec2 id = floor(p), q = fract(p) - 0.5;
    vec4 h = fract(sin(vec4(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9)), dot(id, vec2(73.9, 157.3)))) * 43758.5);
    float age = running ? 0.5 : fract(uSailTime * (0.05 + 0.10 * h.w) + h.z);
    float radius = (0.16 + 0.24 * h.x) * smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.85, 1.0, age)) * step(h.y, soaked * (running ? 0.45 : 0.8));
    q -= (h.zw - 0.5) * 0.3;
    if (running) q.y = q.y > 0.0 ? q.y * 0.55 : q.y * 1.6;
    float d = length(q) / max(radius, 1e-3), blur = fwidth(d) + 0.12, drop = radius < 0.02 ? 0.0 : 1.0 - smoothstep(1.0 - blur, 1.0 + blur * 0.4, d);
    float shade = clamp(0.42 - 0.42 * q.y / max(radius, 1e-3), 0.0, 1.0) + 0.9 * (1.0 - smoothstep(0.10, 0.34, length(q / max(radius, 1e-3) - vec2(-0.35, 0.42))));
    glow = mix(glow, shade, drop);
    cover = max(cover, drop);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(glow), cover);
  diffuseColor.a = mix(diffuseColor.a + 0.10 * soaked, 0.62, cover);`

export const WET_ROUGHNESS = /* glsl */`
  float beads = (1.0 - uResponse.x) * smoothstep(0.42, 0.75, mix(runs, blotch, level));
  roughnessFactor = mix(roughnessFactor, uResponse.w + 0.20 * beads, wet);
  roughnessFactor = mix(roughnessFactor, 0.75, froth);`
