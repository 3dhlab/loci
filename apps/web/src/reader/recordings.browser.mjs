// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'

let mismatch = false
let rangeFirst = false
let repeatSource = false
let singleRecording = false
const fixture = await startReaderFixture(0, (data, params) => {
  assert.equal(params.revision, undefined, 'public requests must ignore local preview revisions')
  const first = data.playback.video_id
  const second = 'synthetic-video-b'
  data.clips[0].video_id = first
  data.clips[1].video_id = second
  // Positive control: the opening clip genuinely matches the pin on A.
  Object.assign(data.annotations[0], { video_id: first, end_ms: 4000 })
  const alternate = params.video_id === second || params.clip_id === data.clips[1].id
  if (alternate) {
    data.focus.video_id = data.playback.video_id = second
    data.playback.video_stream_url += '?alternate=1'
    data.playback.duration_ms = null
    data.transcript = null
    if (mismatch) data.model.model_url = '/different.glb'
  }
  if (rangeFirst) {
    const pin = data.annotations[0]
    const later = { id: 'synthetic-clip-a2', title: 'Later on A', video_id: first, start_ms: 9500, end_ms: 11000 }
    data.clips = repeatSource ? [data.clips[1], later] : [data.clips[1]]
    if (singleRecording) data.clips = [later]
    Object.assign(pin, { video_id: first, end_ms: 4000, related_clip_ids: data.clips.map(c => c.id) })
    if (singleRecording) {
      // The public API omits recording IDs when the object has just one video.
      delete pin.video_id
      delete later.video_id
    }
    data.annotations = [pin]
    const direct = data.clips.find(c => c.id === params.clip_id)
    if (!params.video_id) {
      const { start_ms, end_ms } = direct || pin
      data.selected_annotation = pin
      data.selected_clip = direct ? { ...direct, video_id: null } : null
      Object.assign(data.focus, { source: direct ? 'clip' : data.focus.source, clip_id: direct?.id || null,
        annotation_id: pin.id, seek_ms: start_ms, start_ms, end_ms })
      Object.assign(data.playback, { seek_ms: start_ms, window_start_ms: start_ms, window_end_ms: end_ms })
      if (direct) data.canonical_url = data.canonical_url.split('?')[0] + '?clip=' + direct.id
    }
    const band = data.citation_attribution_timeline[0]
    if (alternate) {
      data.transcript = { video_id: second, segments: [{ start_ms: 6000, end_ms: 9000, text: 'Alternate interpretation' }] }
      data.citation_attribution_timeline = [{ ...band, video_id: second, speaker_label: 'Alternate Speaker' }]
    } else {
      data.citation_attribution_timeline = [{ ...band, end_ms: 9500 },
        { ...band, start_ms: 9500, speaker_label: 'Later Speaker' }]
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
  const url = fixture.origin + '/evidence/objects/synthetic-object?studio=1&preview=12'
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
  assert.equal(await chips.first().getAttribute('aria-pressed'), 'true')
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
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async text => { window.lastCopy = text },
  }}))
  const opening = { at: 2, speaker: 'Synthetic Speaker', time: '00:02–00:04' }
  const b1 = { at: 6, speaker: 'Alternate Speaker', time: '00:06–00:09', clip: 'synthetic-clip-b' }
  const a2 = { at: 9.5, speaker: 'Later Speaker', time: '00:09–00:11', clip: 'synthetic-clip-a2' }
  const checkCitation = async ({ speaker, time, clip }) => {
    const bar = page.locator('.reader-inline-passage')
    await bar.getByRole('button', { name: 'Cite', exact: true }).click()
    const dialog = page.locator('.reader-citation[open] textarea')
    const text = await dialog.inputValue()
    assert.ok(text.includes(speaker) && text.includes(time), text)
    assert.ok(text.includes(clip ? 'clip=' + clip : 'annotation=synthetic-annotation-01'), text)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await bar.getByRole('button', { name: 'Copy link', exact: true }).click()
    const params = new URL(await page.evaluate(() => window.lastCopy)).searchParams
    assert.equal(params.has('preview'), false)
    assert.equal(params.get('clip'), clip || null)
    if (!clip) assert.equal(params.get('annotation'), 'synthetic-annotation-01')
  }
  const checkLanding = async target => {
    await chips.first().waitFor()
    await page.waitForFunction(({ at, alternate }) => {
      const video = document.querySelector('video')
      return video?.readyState && !video.seeking && video.currentSrc.includes('alternate=1') === alternate &&
        Math.abs(video.currentTime - at) < 0.1
    }, { at: target.at, alternate: target === b1 })
    await checkCitation(target)
  }
  const returnToPin = async () => {
    await pin.tap()
    await waitForSource(false)
    await page.waitForFunction(() => {
      const video = document.querySelector('video')
      return video.paused && video.currentTime > 3.8 && video.currentTime <= 4
    })
    assert.equal(await page.locator('.studio-clip-chip.is-active').count(), 0)
    await checkCitation(opening)
  }
  for (const repeat of [false, true]) {
    repeatSource = repeat
    for (const suffix of ['', '&annotation=synthetic-annotation-01']) {
      await page.goto(url + suffix)
      await checkLanding(opening)
      assert.equal(await chips.count(), repeat ? 2 : 1)
      assert.match(await chips.first().innerText(), /Second linked window/)
      assert.equal(await page.locator('.studio-clip-chip.is-active').count(), 0)
      await chips.first().tap()
      await waitForSource(true)
      await checkCitation(b1)
      if (repeat) {
        assert.match(await chips.last().innerText(), /Later on A/)
        await chips.last().tap()
        await page.waitForFunction(() => {
          const v = document.querySelector('video')
          return !v.paused && !v.currentSrc.includes('alternate=1') && v.currentTime >= 9.5 && v.currentTime < 11
        })
        await checkCitation(a2)
      }
      await returnToPin()
    }
  }
  for (const target of [b1, a2]) {
    await page.goto(url + '&clip=' + target.clip)
    await checkLanding(target)
    await returnToPin()
  }
  console.log('PASS object, annotation and direct links, B1 and later A2, return to opening range, stop, attribution and sharing')
  singleRecording = true
  for (const suffix of ['', '&annotation=synthetic-annotation-01']) {
    await page.goto(url + suffix)
    await checkLanding(opening)
    assert.equal(await chips.count(), 1)
    await chips.first().tap()
    await checkCitation(a2)
    await returnToPin()
  }
  await page.goto(url + '&clip=' + a2.clip)
  await checkLanding(a2)
  await returnToPin()
  console.log('PASS single recording, standalone opening, explicit later clip, direct link and return')
  assert.deepEqual(errors, [])
  console.log('PASS 390×844 recording switch and return, captions, stable canvas and unavailable alternate')
} finally {
  await browser?.close()
  await fixture.close()
}
