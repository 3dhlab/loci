// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'

let mismatch = false
let rangeFirst = false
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
  if (rangeFirst) {
    const pin = data.annotations[0]
    const clip = data.clips[1]
    const alternate = params.video_id === second
    Object.assign(pin, { video_id: first, end_ms: 4000, related_clip_ids: [clip.id] })
    data.annotations = [pin]
    data.clips = [clip]
    if (!alternate) {
      data.selected_annotation = pin
      Object.assign(data.focus, { annotation_id: pin.id, seek_ms: 2000, start_ms: 2000, end_ms: 4000 })
      Object.assign(data.playback, { seek_ms: 2000, window_end_ms: 4000 })
    } else {
      data.transcript = { video_id: second, segments: [{ start_ms: 6000, end_ms: 9000, text: 'Alternate interpretation' }] }
      data.citation_attribution_timeline = [{ ...data.citation_attribution_timeline[0], video_id: second, speaker_label: 'Alternate Speaker' }]
    }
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
  mismatch = false
  rangeFirst = true
  page.setDefaultTimeout(7000)
  const checkCitation = async alternate => {
    const bar = page.locator('.reader-inline-passage')
    await bar.getByRole('button', { name: 'Cite', exact: true }).click()
    const dialog = page.locator('.reader-citation[open] textarea')
    const text = await dialog.inputValue()
    assert.match(text, alternate ? /Alternate Speaker/ : /Synthetic Speaker/)
    assert.match(text, alternate ? /00:06–00:09/ : /00:02–00:04/)
    assert.match(text, alternate ? /clip=synthetic-clip-b/ : /annotation=synthetic-annotation-01/)
    assert.doesNotMatch(text, alternate ? /Synthetic Speaker/ : /Alternate Speaker|clip=synthetic-clip-b/)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  for (const suffix of ['', '&annotation=synthetic-annotation-01']) {
    await page.goto(url + suffix)
    await chips.first().waitFor()
    assert.equal(await chips.count(), 1)
    assert.equal(await chips.first().getAttribute('aria-pressed'), 'false')
    await page.waitForFunction(() => {
      const video = document.querySelector('video')
      return video && !video.currentSrc.includes('alternate=1') && Math.abs(video.currentTime - 2) < 0.1
    }, null, { timeout: 7000 })
    await checkCitation(false)
    await chips.first().tap()
    await waitForSource(true)
    await checkCitation(true)
    await pin.tap()
    await waitForSource(false)
    await page.waitForFunction(() => {
      const video = document.querySelector('video')
      return video.paused && video.currentTime > 3.8 && video.currentTime <= 4
    }, null, { timeout: 7000 })
    await checkCitation(false)
  }
  console.log('PASS object and annotation entry, opening range, explicit B clip, return to A, bounded playback and citations')
  assert.deepEqual(errors, [])
  console.log('PASS 390×844 recording switch and return, captions, stable canvas and unavailable alternate')
} finally {
  await browser?.close()
  await fixture.close()
}
