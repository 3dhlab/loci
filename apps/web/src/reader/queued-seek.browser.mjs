// A stale seeked task can run while the element reports the new seek's
// clock. Reproduce the ordering without modifying the player or media fixture.
import { strict as assert } from 'node:assert'
import { chromium, webkit } from 'playwright'
import { startReaderFixture } from './readerFixtureServer.mjs'
const fixture = await startReaderFixture(0)
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch({ headless: true })
    try {
      const page = await browser.newPage({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, reducedMotion:'reduce' })
      page.setDefaultTimeout(9000)
      await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
        value: { writeText(value) { window.lastCopy = value; return Promise.resolve() } },
      }))
      await page.goto(fixture.origin + '/evidence/objects/synthetic-object?studio=1')
      await page.locator('.studio-rail-item').filter({ hasText: 'Vessel rim annotation' }).click()
      await page.waitForFunction(() => {
        const video = document.querySelector('video')
        return video.readyState >= 2 && !video.seeking && video.currentTime > 2.1
      })
      const second = page.locator('.studio-clip-chip').nth(1)
      const queued = await second.evaluate(button => {
        const media = document.querySelector('video')
        media.pause()
        button.click()
        const seeking = media.seeking
        media.dispatchEvent(new Event('seeked'))
        return seeking
      })
      assert.equal(queued, true, 'test requires a real seek in flight')
      await page.waitForFunction(() => {
        const media = document.querySelector('video')
        return !media.seeking && media.currentTime > 6.1 && !media.paused
      })
      await page.locator('.reader-actions').getByRole('button', { name:'Copy link', exact:true }).click()
      const url = new URL(await page.evaluate(() => window.lastCopy))
      assert.equal(url.searchParams.get('clip'), 'synthetic-clip-b', 'stale completion consumed the latest clip seek')
      assert.equal(url.searchParams.get('annotation_context'), 'synthetic-annotation-01')
      assert.equal(await second.getAttribute('aria-pressed'), 'true')
      await page.waitForFunction(() => {
        const media = document.querySelector('video')
        return media.paused && media.currentTime > 8.8 && media.currentTime <= 9
      })
      console.log('PASS',engine.name(),browser.version(),'stale completion ignored, selected clip and annotation survive, bounded playback stops')
    } finally { await browser.close() }
  }
} finally { await fixture.close() }
