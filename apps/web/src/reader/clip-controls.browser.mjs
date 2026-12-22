// Build the reader with a relative API base and set READER_TEST_DIST.
// The test uses only the generated cube and short recording in the repository.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { startReaderFixture } from './readerFixtureServer.mjs'

const fixture = await startReaderFixture(0)
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch({ headless: true })
    try {
      for (const mode of ['console', 'focus']) {
        const reduced = mode === 'focus'
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
          reducedMotion: reduced ? 'reduce' : 'no-preference',
        })
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        page.setDefaultTimeout(7000)
        // Select an annotation in the Console rail before entering Focus.
        await page.addInitScript(() => localStorage.setItem('loci.studio.view', 'console'))
        await page.goto(fixture.origin + '/evidence/objects/synthetic-object?studio=1')
        const next = page.getByRole('button', { name: 'Next clip', exact: true })
        await next.waitFor()
        assert.equal(await page.locator('.reader-surface').getAttribute('data-studio-view'), 'console')
        assert.equal(await next.getAttribute('aria-disabled'), 'true')
        const captions = page.getByRole('button', { name: 'Toggle captions' })
        await captions.click()
        await page.evaluate(() => { window.beforeSkip = document.querySelector('video') })
        await page.locator('.studio-rail-item').filter({ hasText: 'Vessel rim annotation' }).click()
        await page.waitForFunction(() => !window.beforeSkip.paused && window.beforeSkip.currentTime >= 2 && window.beforeSkip.currentTime < 4)
        if (mode === 'focus') {
          const menu = page.locator('.reader-menu > summary')
          await menu.click()
          await page.getByRole('radio', { name: 'Focus', exact: true }).click()
          await menu.click()
        }
        assert.equal(await page.locator('.reader-surface').getAttribute('data-studio-view'), mode)
        assert.equal(await next.getAttribute('aria-disabled'), 'false')
        if (reduced) await next.tap()
        else await next.press('Enter')
        await page.waitForFunction(() => {
          const v = window.beforeSkip
          return !v.seeking && !v.paused && v.currentTime >= 6 && v.currentTime < 9
        })
        assert(await page.evaluate(() => window.beforeSkip === document.querySelector('video')))
        assert.equal(await next.getAttribute('aria-disabled'), 'true')
        assert.equal(await captions.getAttribute('aria-pressed'), 'true')
        assert.match(await page.locator('.reader-inline-passage strong').innerText(), /^Clip 2/)
        await page.waitForFunction(() => window.beforeSkip.paused && window.beforeSkip.currentTime > 8.8)
        await next.press('Space')
        assert(await page.evaluate(() => window.beforeSkip.paused && window.beforeSkip.currentTime > 8.8))

        const reminder = page.locator('.reader-reminder')
        // The short Focus transcript can fit in portrait with the passage still visible.
        if (mode === 'focus') await page.setViewportSize({ width: 667, height: 320 })
        await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
        const bottom = await page.locator('.reader-inline-passage').evaluate(e => e.getBoundingClientRect().bottom)
        assert(bottom < -2, 'Expected passage to scroll out of view, bottom ' + bottom)
        await reminder.waitFor()
        const read = reminder.getByRole('button', { name: 'Read passage' })
        assert((await read.boundingBox()).height >= 44)
        assert((await read.locator('span').boundingBox()).height < 36)
        await read.press('Enter')
        await page.getByRole('dialog', { name: 'Full recorded passage' }).waitFor()
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => document.activeElement === document.querySelector('.reader-reminder button'))
        await page.evaluate(() => {
          window.reminderExit = false
          document.addEventListener('animationstart', e => {
            if (e.animationName === 'reader-reminder-out') window.reminderExit = true
          })
          scrollTo(0, 0)
        })
        await reminder.waitFor({ state: 'detached' })
        assert.equal(await page.evaluate(() => window.reminderExit), !reduced)
        assert.deepEqual(errors, [])
        console.log('PASS', engine.name(), mode, 'captions, bounded skip, last clip, reminder focus and motion')
        await page.close()
      }
    } finally { await browser.close() }
  }
} finally { await fixture.close() }
