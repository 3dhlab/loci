import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPlan, exportDraft } from './annotationDraft.js'

const example = () => JSON.parse(readFileSync(new URL('../../../../examples/annotation.json', import.meta.url)))
function workspace(d) {
  return {
    model: { id: d.model_id, object_id: d.object_id, sha256_checksum: d.model_sha256 },
    videos: d.recordings.map(v => ({ ...v, sha256_checksum: v.sha256 })),
  }
}

test('export, edit and load keep the primary recording aligned with the first clip', () => {
  const d = example()
  const w = workspace(d)
  d.playlist.reverse()
  const plan = createPlan(d, w)
  assert.equal(plan.method, 'POST')
  assert.equal(plan.body.video_id, d.playlist[0].video_id)
  assert.equal(plan.body.start_ms, 4000)
  assert.equal(plan.body.playlist[0].speaker_label, 'Lee Example')
  assert.deepEqual(createPlan(exportDraft(plan.body, w.model, w.videos), w), plan)
  assert.throws(() => exportDraft({ ...plan.body, point_x: ' ' }, w.model, w.videos))
})

test('reject a different workspace, changed bytes or invalid editable evidence', () => {
  for (const change of [
    d => d.object_id = d.model_id, d => d.model_sha256 = 'd'.repeat(64),
    d => d.recordings[0].sha256 = 'c'.repeat(64), d => d.recordings.push(d.recordings[0]),
    d => d.recordings[1].duration_ms++, d => d.playlist[1].start_ms = -1,
    d => d.playlist[1].end_ms = 12001, d => d.playlist[1].start_ms = 5000.5,
    d => d.playlist[1].video_id = 'unknown', d => d.playlist[1].label = ' ',
    d => d.normal = [0, 0, 0], d => d.point[0] = null, d => d.playlist = [],
    d => d.playlist[0].is_published = true, d => d.is_published = true, d => d.schema += 'x',
  ]) {
    const d = example()
    const w = workspace(d)
    change(d)
    assert.throws(() => createPlan(d, w))
  }
})

test('editor export and offline check and plan enforce 255 Unicode characters before POST', () => {
  const script = fileURLToPath(new URL('../../../../scripts/annotation.mjs', import.meta.url))
  for (const char of ['A', 'ẹ', '𐐀']) {
    const d = example()
    const w = workspace(d)
    d.title = char.repeat(255)
    const { body } = createPlan(d, w)
    assert.equal(exportDraft(body, w.model, w.videos).title, d.title)
    assert.throws(() => exportDraft({ ...body, title: d.title + char }, w.model, w.videos), /255 characters/)
    for (const action of ['check', 'plan']) {
      const run = title => spawnSync(process.execPath, [script, action, '-'], {
        input: JSON.stringify({ ...d, title }), encoding: 'utf8',
      })
      const good = run(d.title)
      assert.equal(good.status, 0, good.stderr)
      if (action === 'plan') assert.equal(JSON.parse(good.stdout).body.title, d.title)
      const bad = run(d.title + char)
      assert.equal(bad.status, 1)
      assert.equal(bad.stdout, '')
      assert.match(bad.stderr, /255 characters/)
    }
  }
})
