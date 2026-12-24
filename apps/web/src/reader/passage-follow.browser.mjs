import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { startReaderFixture } from './readerFixtureServer.mjs'

const fixture = await startReaderFixture(0)
try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
      page.setDefaultTimeout(10000)
      await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async text => { window.lastCopy = text },
      }}))
      const bar = page.locator('.reader-inline-passage')
      const reminder = page.locator('.reader-reminder')
      const passage = page.locator('.reader-passage[open]')
      const cite = page.locator('.reader-citation[open] textarea')
      const button = (parent, name) => parent.getByRole('button', { name, exact: true })
      const secondPlaying = () => page.waitForFunction(() => document.querySelector('video').currentTime > 6.1)
      const checkLink = async (parent, id) => {
        await button(parent, 'Copy link').click()
        assert.equal(new URL(await page.evaluate(() => window.lastCopy)).searchParams.get('clip'), id)
      }
      const start = async () => {
        await page.goto(fixture.origin + '/evidence/objects/synthetic-object?studio=1')
        await page.locator('.studio-rail-item').filter({ hasText: 'Vessel rim annotation' }).first().click()
        await page.waitForFunction(() => document.querySelector('video').currentTime > 2.05)
        await page.locator('video').evaluate(v => { v.playbackRate = .8 })
      }
      await start()
      await button(bar, 'Read full passage').click()
      const first = await passage.locator('blockquote').textContent()
      assert.match(first, /Synthetic segment one/)
      await secondPlaying()
      assert.equal(await passage.locator('blockquote').textContent(), first)
      await checkLink(passage, 'synthetic-clip-a')
      await button(passage, 'Cite').click()
      assert.match(await cite.inputValue(), /synthetic-clip-a/)
      await page.keyboard.press('Escape')
      await cite.waitFor({ state: 'hidden' })
      assert.equal(await passage.locator('blockquote').textContent(), first)
      await button(passage, 'Close').click()
      await bar.locator('.reader-passage-preview').filter({ hasText: 'Synthetic segment two' }).waitFor()
      await checkLink(bar, 'synthetic-clip-b')
      await page.waitForFunction(() => {
        const video = document.querySelector('video')
        return video.paused && video.currentTime > 8.8 && video.currentTime <= 9
      })
      // The browser changes paused before it dispatches the pause event.
      await bar.locator('.reader-selection-meta span').filter({ hasText: 'Selected' }).waitFor({ timeout: 700 })
      await checkLink(bar, 'synthetic-clip-b')
      await start()
      await button(bar, 'Cite').click()
      const original = await cite.inputValue()
      assert.match(original, /synthetic-clip-a/)
      await secondPlaying()
      assert.equal(await cite.inputValue(), original)
      await page.keyboard.press('Escape')
      await cite.waitFor({ state: 'hidden' })
      assert.ok(await button(bar, 'Cite').evaluate(el => document.activeElement === el), 'keyboard focus returns to Cite on the new clip')
      await checkLink(bar, 'synthetic-clip-b')
      await start()
      await button(bar, 'Copy link').focus()
      await secondPlaying()
      assert.ok(await button(bar, 'Copy link').evaluate(el => document.activeElement === el), 'keyboard focus survives automatic advance')
      await start()
      await button(bar, 'Pin').click()
      await secondPlaying()
      await checkLink(bar, 'synthetic-clip-a')
      await button(bar, 'Unpin').click()
      await checkLink(bar, 'synthetic-clip-b')
      await start()
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await reminder.locator('strong').filter({ hasText: 'Clip 1' }).waitFor()
      await secondPlaying()
      await reminder.locator('strong').filter({ hasText: 'Clip 2' }).waitFor()
      await button(reminder, 'Read passage').click()
      assert.match(await passage.locator('blockquote').textContent(), /Synthetic segment two/)
      // Dismiss, then select immediately, before a queued native close event.
      const rapidLink = async expected => {
        const state = await page.evaluate(() => {
          const panel = document.querySelector('.reader-inline-passage')
          panel.querySelector('button[aria-label="Copy link"]').click()
          return [panel.querySelector('strong').textContent, document.querySelector('video').currentTime,
            document.querySelector('.studio-clip-chip.is-active')?.innerText,
            new URL(window.lastCopy).searchParams.get('clip')]
        })
        assert.equal(state[3], expected, JSON.stringify(state))
      }
      await page.evaluate(() => {
        document.querySelector('.reader-passage[open] header button').click()
        document.querySelector('.studio-clip-chip').click()
      })
      await rapidLink('synthetic-clip-a')
      // A pre-seek video frame can arrive after a successful backward seek.
      await page.waitForFunction(() => {
        const v = document.querySelector('video')
        return !v.paused && !v.seeking && v.currentTime > 2.22 && v.currentTime < 4
      })
      await checkLink(bar, 'synthetic-clip-a')
      await button(bar, 'Cite').click()
      await cite.waitFor()
      await page.evaluate(() => {
        document.querySelector('.reader-citation[open] button[aria-label="Close citation dialog"]').click()
        document.querySelectorAll('.studio-clip-chip')[1].click()
      })
      await rapidLink('synthetic-clip-b')
      console.log('PASS', engine.name(), 'live reminder, nested and direct citation, keyboard focus, pin, unpin, link, final stop and immediate selection after closing')
    } finally { await browser.close() }
  }
} finally { await fixture.close() }
