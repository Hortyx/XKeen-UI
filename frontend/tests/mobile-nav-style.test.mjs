import assert from 'node:assert/strict'
import test from 'node:test'
import {
  backdropSampler,
  daylight,
  diffuseBackdrop,
  glassOptics,
  lightLens,
  measureBackdrop,
  rimLight,
  rimProfile,
  tabBlur,
  tabSampleBounds,
  trackScroll,
} from '../src/components/configuration/mobile-nav-optics.ts'

test('glass defaults to the clear preset and preserves the full range across reloads', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const entries = new Map()
  const key = 'xkeen-mobile-nav-style'
  const seed = (glassTransparency) => {
    entries.set(key, JSON.stringify({ state: { liquidGlass: false, collapseMobileNav: false, glassTransparency }, version: 0 }))
  }
  seed(undefined)
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: { getItem: (name) => entries.get(name) ?? null, setItem: (name, value) => entries.set(name, value) } },
  })
  try {
    const { useMobileNavStyle: store } = await import('../src/lib/mobile-nav-style.ts')
    assert.equal(store.getState().glassTransparency, 100)
    assert.equal(store.getState().liquidGlass, false)
    assert.equal(store.getState().collapseMobileNav, false)
    for (const [input, expected] of [
      [-1, 0],
      [0, 0],
      [17, 17],
      [30, 30],
      [50, 50],
      [79.7, 80],
      [100, 100],
      [128, 100],
      [NaN, 100],
    ]) {
      store.getState().setGlassTransparency(input)
      assert.equal(JSON.parse(entries.get(key)).state.glassTransparency, expected)
      seed(input)
      await store.persist.rehydrate()
      assert.equal(store.getState().glassTransparency, expected)
    }
    seed('100%')
    await store.persist.rehydrate()
    assert.equal(store.getState().glassTransparency, 100)
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
    else delete globalThis.window
  }
})

test('adaptive glass protects ink, ignores offscreen rows and responds to detail', () => {
  const width = 12
  const data = new Uint8ClampedArray(width * 9 * 4)
  const probe = (dark = false) => measureBackdrop({ width, data }, 3, 6, dark)
  // Keep the overscan black while setting only the visible rows to white.
  data.fill(255, 3 * width * 4, 6 * width * 4)
  const quiet = probe()
  assert.deepEqual(quiet, { risk: 0, detail: 0 })
  const clear = glassOptics(100, quiet)
  const normal = glassOptics(50, quiet)
  assert.ok(clear.gain > 0.9 && clear.gain < 1)
  assert.ok(glassOptics(100, probe(true)).gain < 0.3)
  assert.ok(clear.blur < normal.blur && clear.bend > normal.bend)
  assert.ok(clear.glint > normal.glint && clear.saturation > normal.saturation)
  assert.equal(glassOptics(0, quiet).bend, 0)
  for (let i = 0; i < data.length; i += 8) data.fill(0, i, i + 4)
  const busy = glassOptics(100, probe())
  assert.ok(busy.gain < clear.gain && busy.blur > clear.blur)
  data.fill(0)
  assert.ok(glassOptics(100, probe()).gain < 0.3)
  assert.equal(glassOptics(100, probe(true)).gain, clear.gain)
  for (let i = 0; i < data.length; i += 4) data[i] = 255
  assert.ok(glassOptics(100, probe(true)).gain < 0.6)
})

test('the clear lens folds the rim inward and preserves the center at any size', () => {
  const { bend, blur } = glassOptics(100, { risk: 0, detail: 0 })
  assert.ok(blur >= 0.4 && blur <= 0.6)
  // Source rows measured in a 144 px high reference. The second sample
  // is closer to the edge than the first, reversing the image there.
  for (const [row, source] of [
    [2, 48],
    [5, 38],
    [10, 31],
    [20, 27],
    [27, 29],
    [34, 34],
    [50, 50],
    [71, 71],
  ]) {
    const depth = (row + 0.5) / 144
    for (const height of [48, 52, 60]) {
      const offset = height * bend * rimProfile(depth)
      assert.ok(Math.abs(row + (offset * 144) / height - source) < 1.25)
    }
  }
  assert.equal(rimProfile(0.5), 0)
})

test('colour survives on a midtone backdrop while white highlights are attenuated', () => {
  const data = new Uint8ClampedArray(12 * 9 * 4)
  for (let i = 0; i < data.length; i += 4) data.set([68, 120, 157, 255], i)
  const gain = () => glassOptics(100, measureBackdrop({ width: 12, data }, 0, 9, true)).gain
  assert.ok(gain() > 0.9)
  data.fill(255, 0, 12 * 3 * 4)
  assert.ok(gain() < 0.3)
})

test('light glass folds the rim while keeping strokes in place through the centre', () => {
  const { bend } = glassOptics(100, { detail: 0, risk: 0 }, false)
  // Measured positions in the 144 px reference, from either edge inward.
  for (const [depth, source] of [
    [2.5, 48.07],
    [5.5, 39.3],
    [10.5, 31.64],
    [19.5, 27.48],
    [27.5, 29.53],
    [32.5, 32.81],
    [35.5, 35.5],
    [72, 72],
  ]) {
    const sample = depth + 144 * bend * rimProfile(depth / 144, lightLens)
    assert.ok(Math.abs(sample - source) < 0.9, `expected ${source}, got ${sample}`)
  }
  assert.equal(rimLight(0, 0), 0)
  assert.equal(rimLight(0.5, -1), rimLight(0.5, 1))
  assert.ok(rimLight(0.5, 1) > rimLight(0.5, 0.5))
  assert.ok(rimLight(0.5, 1) > 0.15 && rimLight(8, 1) < 0.001)
})

test('light transmission is stable across backgrounds and independent of the dark preset', () => {
  const page = { detail: 0, risk: 0 }
  const labels = { detail: 1, risk: 1 }
  const clear = glassOptics(100, page, false)
  assert.deepEqual(clear, glassOptics(100, labels, false))
  assert.equal(clear.gain, 1)
  assert.equal(clear.blur, 0.35)
  assert.equal(clear.saturation, daylight.chroma)
  assert.equal(glassOptics(0, labels, false).bend, 0)
  for (let t = 1; t <= 100; t++) {
    const lower = glassOptics(t - 1, page, false)
    const upper = glassOptics(t, page, false)
    assert.ok(lower.blur > upper.blur && lower.bend < upper.bend)
    assert.deepEqual(glassOptics(t, labels, true), glassOptics(t, labels))
  }
  assert.equal(glassOptics(100, page, true).bend, 61.5 / 144)
  assert.equal(glassOptics(100, page, true).blur, 0.49)
  assert.ok(glassOptics(100, labels, true).gain < 0.3)
})

test('diffuse reflection is centred, preserves flat colour and never mixes RGB channels', () => {
  const width = 25
  const height = 21
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set([i % width === 12 ? 255 : 0, 101, 0, 255], i * 4)
  const image = diffuseBackdrop({ width, height, data })
  for (let i = 0; i < width * height; i++) {
    const x = i % width
    assert.equal(image.data[4 * i], image.data[4 * (width - x - 1)])
    assert.deepEqual([...image.data.slice(4 * i + 1, 4 * i + 4)], [101, 0, 255])
  }
  assert.ok(data[12 * 4] > data[8 * 4] && data[8 * 4] > 0)
  assert.equal(data[0], 0)
  const single = new Uint8ClampedArray([40, 100, 145, 255])
  diffuseBackdrop({ width: 1, height: 1, data: single })
  assert.deepEqual([...single], [40, 100, 145, 255])
})

test('a moving line keeps its tint across probe cells and cache refreshes', () => {
  const width = 12
  const height = 39
  for (const dark of [false, true]) {
    const makeStrip = (origin) => {
      const data = new Uint8ClampedArray(width * height * 4).fill(dark ? 0 : 255)
      const line = 20 - origin
      data.fill(dark ? 255 : 0, line * width * 4, (line + 2) * width * 4)
      return backdropSampler({ width, height, data }, 15, dark)
    }
    const sample = makeStrip(0)
    const refreshed = makeStrip(10)
    const middle = sample(10)
    assert.ok(middle.risk > 0.5)
    for (let top = 10; top <= 18; top += 0.125) {
      assert.deepEqual(sample(top), middle)
      assert.deepEqual(refreshed(top - 10), middle)
    }
    const boundary = sample(20.5)
    assert.equal(boundary.risk, (sample(20).risk + sample(21).risk) / 2)
    assert.equal(boundary.detail, (sample(20).detail + sample(21).detail) / 2)
    assert.deepEqual(sample(22), { risk: 0, detail: 0 })
  }
})

test('tab blur samples only the selected region and its bounded margin', () => {
  assert.equal(tabSampleBounds(5, 0, 3, 1069), undefined)
  assert.equal(tabSampleBounds(230, 64, 3, 156), undefined)
  for (const scale of [1, 2, 3]) {
    const pane = Math.ceil(356.40625 * scale)
    for (const [x, width] of [
      [5, 84.53125],
      [179.1875, 47.40625],
      [290.34375, 61.0625],
    ]) {
      const { left, columns } = tabSampleBounds(x, width, scale, pane)
      assert.ok(Number.isInteger(left) && Number.isInteger(columns))
      assert.ok(left >= 0 && left + columns <= pane)
      assert.ok(left <= x * scale && left + columns >= (x + width) * scale)
      assert.ok(columns <= scale * (width + 8 * tabBlur) + 2)
    }
  }
})

test('small scroll steps advance between frames and stop exactly at the target', () => {
  for (const hz of [60, 120]) {
    const follow = trackScroll(40)
    let time = 0
    let previous = 40
    for (const target of [41, 42, 41, 40.5]) {
      const start = previous
      for (let frame = 0; frame < hz / 10; frame++) {
        const position = follow(target, (time += 1000 / hz))
        if (frame === 0) assert.ok(position !== target && position !== start)
        assert.ok(position >= Math.min(previous, target) && position <= Math.max(previous, target))
        previous = position
      }
      assert.equal(previous, target)
    }
    assert.equal(follow(500, time + 10), 500)
    assert.equal(follow(0, time + 20), 0)
  }
})
