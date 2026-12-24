// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'

let mismatch = false
const fixture = await startReaderFixture(0, (data, params) => {
  const first = data.playback.video_id
  const second = 'synthetic-video-b'
  data.clips[0].video_id = first
  data.clips[1].video_id = second
  if (params.video_id === second) {
    data.focus.video_id = data.playback.video_id = second
    data.playback.video_stream_url += '?alternate=1'
    data.playback.duration_ms = null
    data.transcript = null
    if (mismatch) data.model.model_url = '/different.glb'
  }
  return data
})
let browser
try {
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
  })
  await routeReaderDevelopmentApi(page, fixture.origin)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const url = fixture.origin + '/evidence/objects/synthetic-object?studio=1'
  const pin = page.locator('.studio-rail-item').filter({ hasText: 'Vessel rim annotation' })
  const chips = page.locator('.studio-clip-chip')
  const waitForSource = alternate => page.waitForFunction(alt => {
    const video = document.querySelector('video')
    const from = alt ? 6 : 2
    return video && video.currentSrc.includes('alternate=1') === alt && !video.paused &&
      video.currentTime >= from && video.currentTime < from + 2
  }, alternate, { timeout: 10000 })

  await page.goto(url)
  await page.getByRole('button', { name: 'Load 3D model', exact: true }).tap()
  const canvas = await page.waitForSelector('canvas')
  await page.waitForFunction(() => !document.querySelector('.model-canvas-loading-overlay.active'))
  await pin.tap()
  await waitForSource(false)
  await chips.nth(1).tap()
  await waitForSource(true)
  assert.equal(await page.locator('video track').count(), 0)
  await chips.first().tap()
  await waitForSource(false)
  await page.waitForFunction(() => document.querySelector('video track'))
  assert.ok(await canvas.evaluate(node => node === document.querySelector('canvas')))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  mismatch = true
  await page.goto(url)
  await page.getByRole('status').filter({ hasText: 'recordings are unavailable' }).waitFor()
  await pin.tap()
  await waitForSource(false)
  assert.equal(await chips.count(), 1)
  assert.deepEqual(errors, [])
  console.log('PASS 390×844 recording switch and return, captions, stable canvas and unavailable alternate')
} finally {
  await browser?.close()
  await fixture.close()
}
