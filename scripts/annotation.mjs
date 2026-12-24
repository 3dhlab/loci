#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { createPlan } from '../apps/web/src/authoring/annotationDraft.js'

try {
  const [action, file, ...rest] = process.argv.slice(2)
  if (!['check', 'plan'].includes(action) || !file || rest.length) {
    throw new Error('Usage: node scripts/annotation.mjs check|plan FILE.json (or - for stdin)')
  }
  const draft = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'))
  const plan = createPlan(draft)
  console.log(JSON.stringify(action === 'plan' ? plan : {
    valid: true, schema: draft.schema, recordings: draft.recordings.length, clips: draft.playlist.length,
  }, null, 2))
} catch (error) {
  console.error(JSON.stringify({ valid: false, error: error instanceof SyntaxError ? 'Invalid JSON' : error.message }))
  process.exitCode = 1
}
