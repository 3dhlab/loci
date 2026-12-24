// Exercise real decode and the native pause/ended pair with no external requests.
// Build with VITE_API_BASE_URL=/ and --outDir dist-ci before running.
import { strict as assert } from 'node:assert'
import { chromium, webkit, firefox } from 'playwright'
import { startReaderFixture, routeReaderDevelopmentApi } from './readerFixtureServer.mjs'

const engine = process.argv[2] || 'chromium'
const executablePath = process.argv[3] || undefined
let end = 12019
const fixture = await startReaderFixture(0, data => ({
  ...data,
  annotations: data.annotations.map(pin => ({ ...pin, start_ms: 10500, end_ms: end })),
  clips: [{ ...data.clips[0], start_ms: 10500, end_ms: end }, data.clips[1]],
}))
let browser
try {
  browser = await ({ chromium, webkit, firefox })[engine].launch({ headless: true, executablePath })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  await routeReaderDevelopmentApi(page, fixture.origin)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const url = fixture.origin + '/evidence/objects/synthetic-object?studio=1'
  const rail = page.locator('.studio-rail-item').filter({ hasText: 'Vessel rim annotation' })
  const video = page.locator('video')
  const wait = fn => page.waitForFunction(fn, null, { timeout: 10000 })
  for (end of [12019, 12000]) {
    await page.goto(url)
    await rail.click()
    await wait(() => document.querySelector('video').currentTime > 10.5)
    await wait(() => {
      const v = document.querySelector('video')
      return !v.paused && v.currentTime > 6.2 && v.currentTime < 9
    })
    assert.equal(await page.locator('.studio-clip-chip').nth(1).getAttribute('aria-pressed'), 'true')
    await wait(() => {
      const v = document.querySelector('video')
      return v.paused && v.currentTime > 8.8 && v.currentTime <= 9
    })
    console.log('PASS', engine, browser.version(), 'native end', end, 'next plays and stops')
  }
  await rail.click()
  await wait(() => document.querySelector('video').currentTime > 10.6)
  await video.evaluate(v => { v.pause(); v.currentTime = 11.8 })
  await wait(() => !document.querySelector('video').seeking)
  assert.equal(await video.evaluate(v => v.paused), true)
  await video.evaluate(v => v.play())
  await wait(() => document.querySelector('video').ended)
  assert.equal(await video.evaluate(v => v.ended && v.paused), true)
  assert.deepEqual(errors, [])
  console.log('PASS user pause and scrub cancellation')
} finally {
  await browser?.close()
  await fixture.close()
}
