// SPDX-License-Identifier: Apache-2.0
// Run only via scripts/ci/test-object-authoring-recovery.py --browser.
// The parent supplies a new disposable server, generated media and an empty workspace.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const [origin, phase, reverse] = process.argv.slice(2)
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
assert.ok(['fresh', 'restored'].includes(phase))
const fixture = path => fileURLToPath(new URL('../fixtures/' + path, import.meta.url))
const track = name => fileURLToPath(new URL('../../../../docs/media/object-authoring/' + name, import.meta.url))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
// Keep test links inside the disposable browser rather than the OS clipboard.
await page.context().addInitScript(() => {
  Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async value => { window.copiedLink = value },
  } })
})
const errors = []
page.on('pageerror', err => errors.push(err.message))
await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort())
const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
const field = name => page.getByLabel(name, { exact: true })
const fill = (name, text) => field(name).fill(text)
const idle = () => page.locator('[aria-busy="false"]').waitFor()
const ready = () => page.locator('.oa-view[data-ready=true]').waitFor()

async function upload(accept, file) {
  const pending = page.waitForResponse(r => r.request().method() === 'POST' && r.url().startsWith(origin + '/local/'))
  await page.locator('input[accept="' + accept + '"]').setInputFiles(file)
  assert.ok((await pending).ok(), 'upload failed for ' + accept)
  await idle()
}

async function createObject() {
  assert.deepEqual(await (await page.request.get(origin + '/local')).json(), { objects: [], sources: [] })
  await page.goto(origin + '/author/new')
  await fill('Object title', 'Color study')
  await fill('Accession', 'DEMO-01')
  await fill('Stable object ID', 'color-study')
  await fill('Collection', 'Teaching collection')
  await upload('.glb', fixture('synthetic-cube.glb'))
  await upload('.jpg,.png', fixture('synthetic-poster.png'))
  await button('Recordings').click()
  for (const [title, speaker, file, captions] of [
    ['Forward sequence', 'Robin Example', fixture('synthetic-12s.mp4'), 'forward.vtt'],
    ['Reverse sequence', 'Sam Example', reverse, 'reverse.vtt'],
  ]) {
    await upload('.mp4', file)
    await fill('Recording title', title)
    await fill('Speaker name and title', speaker)
    await fill('Recorded on', '2026-01-02')
    await upload('.vtt,.srt', track(captions))
    assert.equal(await page.locator('.oa-cue').count(), 3)
    await page.getByRole('checkbox').check()
  }
  await button('Annotations').click()
  await ready()
  await button(/Place annotation/).click()
  const canvas = page.locator('.oa-view canvas').first()
  await canvas.click()
  await fill('Annotation name', '𐐀'.repeat(256))
  await page.getByRole('alert').filter({ hasText: '255 characters' }).waitFor()
  assert.ok(await button('Save draft').isDisabled())
  await fill('Annotation name', '𐐀'.repeat(255))
  assert.ok(await button('Save draft').isEnabled())
  await fill('Annotation name', 'Upper edge')
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  const x = box.x + box.width * .48
  const y = box.y + box.height * .72
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 55, y - 25, { steps: 20 })
  await page.mouse.up()
  await button('Set pin angle').click()
  await button('Reset view').click()
  await button('Fit object').click()
  await button('Preview pin').click()
  for (const [index, title, start, end] of [[0, 'The front face', '250', '3900'], [1, 'The far face', '500', '3750']]) {
    await button(/Add clip/).click()
    if (index) {
      const recording = field('Recording')
      const original = await recording.inputValue()
      for (const confirm of [false, true]) {
        const dialog = page.waitForEvent('dialog')
        const change = recording.selectOption({ index })
        const prompt = await dialog
        assert.equal(prompt.type(), 'confirm')
        assert.match(prompt.message(), /^Switch recording/)
        if (confirm) await prompt.accept()
        else await prompt.dismiss()
        await change
        assert.equal((await recording.inputValue()) !== original, confirm)
      }
    }
    await fill('Clip title', title)
    await fill('Start (ms)', start)
    await fill('End (ms)', end)
    await button('Play range').click()
    await page.waitForFunction(ms => {
      const v = document.querySelector('video')
      return v.paused && Math.abs(v.currentTime * 1000 - ms) < 100
    }, Number(end))
  }
  await button('Object & files').click()
  await page.getByRole('checkbox').check()
  await button('Review').click()
  await button('Check files and edits').click()
  await page.getByText('All draft checks passed.').waitFor()
  const save = page.waitForResponse(r => r.url().startsWith(origin + '/local/save?'))
  await button('Save draft').click()
  const saved = await (await save).json()
  assert.equal(saved.rev, 1)
  assert.deepEqual(saved.issues, [])
  await page.waitForURL(origin + '/author/color-study')
  await idle()
  await button('Review').click()
  await page.getByText('v1 · Color study', { exact: true }).waitFor()
  await button('Prepare preview').click()
  await page.getByText('Private preview ready', { exact: true }).waitFor()
}

async function checkPreviewCitation(reader, row) {
  const pin = row.body.annotations[0]
  const clip = pin.clips[1]
  const passage = reader.locator('.reader-inline-passage')
  await passage.getByRole('button', { name: 'Copy link', exact: true }).click()
  const copied = await reader.evaluate(() => window.copiedLink)
  const url = new URL(copied)
  assert.equal(url.origin, origin)
  assert.equal(url.searchParams.get('preview'), String(row.rev))
  assert.equal(url.searchParams.get('clip'), clip.id)
  assert.equal(url.searchParams.get('annotation_context'), pin.id)
  await passage.getByRole('button', { name: 'Cite', exact: true }).click()
  const citation = await reader.locator('.reader-citation[open] textarea').inputValue()
  assert.ok(citation.includes(copied) && citation.includes('Sam Example') && citation.includes('Color study'))

  // After recovery, revision 3 is current. Replay revision 1 and check every
  // recording request, even though the restored content matches the original.
  url.searchParams.set('preview', '1')
  const requests = []
  reader.on('request', request => {
    const target = new URL(request.url())
    if (target.pathname === '/api/v1/public/evidence/objects/color-study') requests.push(target.searchParams)
  })
  await reader.goto(url.href)
  for (const reload of [false, true]) {
    if (reload) await reader.reload()
    await passage.filter({ hasText: 'Sam Example' }).filter({ hasText: 'Violet marks' }).waitFor()
    await reader.waitForFunction(({ media, start }) => {
      const player = document.querySelector('video')
      return player?.readyState && !player.seeking && player.currentSrc.endsWith(media) &&
        Math.abs(player.currentTime * 1000 - start) < 100
    }, { media: row.body.recordings[1].media, start: clip.start_ms })
    assert.equal(reader.url(), url.href)
    assert.ok(requests.some(query => query.get('clip_id') === clip.id))
    assert.ok(requests.some(query => query.get('video_id') === row.body.recordings[0].id))
    assert.ok(requests.every(query => query.get('revision') === '1'))
    requests.length = 0
  }
}

async function verifyReader(revision) {
  const row = await (await page.request.get(origin + '/local/color-study')).json()
  assert.equal(row.rev, revision)
  assert.ok(row.body.annotations[0].camera)
  assert.deepEqual(row.body.annotations[0].clips.map(c => c.video_id), row.body.recordings.map(r => r.id))
  const link = page.getByRole('link', { name: /Open reader/ })
  assert.equal(await link.getAttribute('href'), '/evidence/objects/color-study?preview=' + revision)
  const opened = page.waitForEvent('popup')
  await link.click()
  const reader = await opened
  reader.on('pageerror', err => errors.push(err.message))
  const pin = reader.locator('.model-pin-callout').filter({ hasText: 'Upper edge' }).first()
  reader.setDefaultTimeout(10000)
  await pin.waitFor()
  await reader.locator('.model-canvas-loading-overlay.active').waitFor({ state: 'hidden' })
  // Projected pin labels can move a fraction of a pixel as the camera settles.
  if (revision === 1) {
    const label = pin.locator('.model-pin-label')
    await reader.waitForFunction(() => {
      const el = document.querySelector('.model-pin-label')
      const box = el?.getBoundingClientRect()
      return box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('.model-pin-callout')
    })
    const bounds = await label.boundingBox()
    await reader.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  } else {
    await pin.press('Enter')
  }
  const canvas = await reader.waitForSelector('canvas')
  for (const [i, speaker, line] of [[0, 'Robin Example', 'Blue marks'], [1, 'Sam Example', 'Violet marks']]) {
    if (i) await reader.getByRole('button', { name: 'Next clip', exact: true }).click()
    console.log('Checking playback', revision, i)
    await reader.waitForFunction(key => {
      const video = document.querySelector('video')
      return video?.currentSrc.endsWith(key) && !video.paused && video.currentTime > .55
    }, row.body.recordings[i].media)
    const passage = reader.locator('.reader-inline-passage')
    await passage.filter({ hasText: speaker }).filter({ hasText: line }).waitFor()
    assert.ok(await canvas.evaluate(node => node === document.querySelector('canvas')))
  }
  await reader.waitForFunction(() => {
    const v = document.querySelector('video')
    return v.paused && Math.abs(v.currentTime - 3.75) < .12
  })
  await checkPreviewCitation(reader, row)
  await reader.close()
  await page.reload()
  await ready()
  assert.equal(await field('Annotation name').inputValue(), 'Upper edge')
  assert.equal(await field('Clip title').inputValue(), 'The front face')
}

try {
  page.setDefaultTimeout(15000)
  if (phase === 'fresh') await createObject()
  else {
    await page.goto(origin + '/author/color-study')
    await ready()
  }
  await verifyReader(phase === 'fresh' ? 1 : 3)
  assert.deepEqual(errors, [])
  console.log('PASS', phase, 'editor, reader, two independently credited recordings and reopen')
} catch (error) {
  for (const tab of page.context().pages()) {
    console.error(await tab.locator('video').evaluateAll(nodes => nodes.map(v => [v.paused, v.currentTime, v.error?.code])))
    console.error(await tab.locator('.reader-inline-passage').allTextContents())
  }
  console.error('Current step', page.url(), await page.locator('[role=alert],.oa-note').allTextContents(), errors)
  throw error
} finally {
  await browser.close()
}
