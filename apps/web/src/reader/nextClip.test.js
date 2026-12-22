import {test} from 'node:test'
import assert from 'node:assert/strict'
import {nextClipId} from './nextClip.js'

const windows = [{id:'late',startMs:9500},{id:'early',startMs:200},{id:'middle',startMs:3250}]
test('next clip follows annotation order even when the clock goes backwards',()=>{
  assert.equal(nextClipId(windows,'late'),'early')
  assert.equal(nextClipId(windows,'early'),'middle')
})
test('never wraps, infers an unrelated selection, or crosses annotations',()=>{
  for(const id of ['middle', '', undefined, 'somewhere-else']) assert.equal(nextClipId(windows,id),'')
  assert.equal(nextClipId([], 'late'),'')
  assert.equal(nextClipId(windows.slice(0,1),'late'),'')
})
test('an explicit skip from an alternate goes beyond the overlapping cut',()=>{
  const rule = {alternate_id:'alternate',preferred_id:'early'}
  assert.equal(nextClipId(windows,'alternate',rule),'middle')
  assert.equal(nextClipId(windows,'alternate',null),'')
  assert.equal(nextClipId(windows.slice(0,2),'alternate',rule),'')
})
