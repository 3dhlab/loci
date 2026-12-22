import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewedAlternative, guidedClipIds, versionLabel} from './clipAlternatives.js'

const slots = ['intro', 'other', 'primary', 'closing'].map((id,i)=>Object.freeze({
  id, start_ms:i===1?1005:i===2?1000:i*1000, end_ms:i===1||i===2?2000:(i+1)*1000
}))
const rule = Object.freeze({
  object_id:'object', video_id:'recording', annotation_id:'annotation',
  alternate_id:'other', preferred_id:'primary', clips:slots
})
const page = {object:{id:'object'}, playback:{video_id:'recording'}}
const annotation = Object.freeze({id:'annotation',related_clip_ids:Object.freeze(slots.map(c=>c.id))})
const byId = clips => new Map(clips.map(c=>[c.id,c]))
const lookup = (p=page, a=annotation, clips=slots) => reviewedAlternative([rule],p,a,byId(clips))

test('a reviewed alternative keeps its identity while the guided playlist uses its preferred cut',()=>{
  const match=lookup()
  assert.equal(match,rule)
  assert.deepEqual(guidedClipIds(annotation.related_clip_ids,match),['intro','primary','closing'])
  assert.deepEqual(annotation.related_clip_ids,['intro','other','primary','closing'])
  assert.equal(versionLabel('other',match),'Alternate cut')
  assert.equal(versionLabel('primary',match),'Complete opening')
  assert.equal(versionLabel('intro',match),'')
})

test('every identity, order and boundary must still match before applying a decision',()=>{
  for(const mismatch of [
    lookup({...page,object:{id:'different'}}),
    lookup({...page,playback:{video_id:'different'}}),
    lookup(page,{...annotation,id:'different'}),
    lookup(page,{...annotation,related_clip_ids:[...annotation.related_clip_ids].reverse()}),
    lookup(page,{...annotation,related_clip_ids:annotation.related_clip_ids.slice(1)}),
    lookup(page,annotation,slots.slice(1)),
    lookup(page,annotation,slots.map((c,i)=>i===2?{...c,video_id:'different'}:c)),
    lookup(page,annotation,slots.map((c,i)=>i===1?{...c,start_ms:c.start_ms-1}:c)),
    lookup(page,annotation,slots.map((c,i)=>i===2?{...c,end_ms:c.end_ms+1}:c)),
  ]){
    assert.equal(mismatch,null)
    assert.equal(versionLabel('other',mismatch),'')
    assert.equal(guidedClipIds(annotation.related_clip_ids,mismatch),annotation.related_clip_ids)
  }
})
