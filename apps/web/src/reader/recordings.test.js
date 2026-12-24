import {test} from 'node:test'
import assert from 'node:assert/strict'
import {annotationClip, currentRecording, recordingPage, withRecordings} from './recordings.js'
import {clipCard,findClipForTime} from './clipCard.js'
import {readerCitation} from './readerCitation.js'

function response(id) {
  const clips = ['one','two'].map(video_id => ({id:'clip-'+video_id,video_id,start_ms:10,end_ms:100}))
  return {
    object:{id:'item'}, model:{model_url:'/model'}, clips,
    annotations:[{id:'pin',related_clip_ids:clips.map(c=>c.id)}],
    focus:{object_id:'item',video_id:id,clip_id:'clip-'+id},
    playback:{video_id:id,video_stream_url:'/media/'+id,duration_ms:500},
    transcript:{video_id:id,segments:[{start_ms:0,end_ms:200,text:'Words '+id}]},
    citation_attribution_timeline:[{speaker_label:'Reader '+id,video_id:id,start_ms:0,end_ms:500}]
  }
}
test('existing unbound single-source pages keep their payload and need zero additional requests',async()=>{
  const page=response('one')
  page.clips.forEach(c=>delete c.video_id)
  assert.equal(await withRecordings(page,()=>assert.fail()),page)
})

test('single recording keeps the authored range unless both clip boundaries match', async () => {
  for (const video_id of [null, undefined]) {
    for (const [start_ms, end_ms] of [[250, 350], [10, 110], [9, 100], [10, 100]]) {
      const clip = { id: 'later', video_id, start_ms, end_ms }
      const pin = { id: 'pin', video_id, start_ms: 10, end_ms: 100, related_clip_ids: [clip.id] }
      const byId = new Map([[clip.id, clip]])
      const exact = start_ms === 10 && end_ms === 100
      assert.equal(annotationClip(pin, byId), exact ? clip : undefined)
      for (const source of ['annotation', 'default', 'clip']) {
        const initial = { clips: [clip], annotations: [pin], selected_annotation: pin,
          focus: { source, clip_id: clip.id }, selected_clip: clip }
        const page = await withRecordings(initial, () => assert.fail('unexpected recording request'))
        if (exact || source === 'clip') assert.equal(page, initial)
        else {
          assert.equal(page.rangeLanding, true)
          assert.equal(page.selected_clip, null)
          assert.equal(page.focus.clip_id, null)
          assert.equal(initial.focus.clip_id, clip.id)
          assert.deepEqual(page.clips, [clip])
        }
      }
    }
  }
})
test('identical times retain recording identity, stable geometry and correct pinned credit',async()=>{
  let reads=0
  const first=await withRecordings(response('one'),id=>{reads++;return response(id)})
  assert.equal(reads,1)
  const second=recordingPage(first,'two',10)
  assert.equal(second.model,first.model)
  assert.equal(second.annotations,first.annotations)
  assert.equal(second.transcript.video_id,'two')
  assert.equal(first.transcript.video_id,'one')
  const active=findClipForTime(second.clips.filter(c=>currentRecording(second,c)),60,'clip-one')
  assert.equal(active.id,'clip-two')
  assert.equal(clipCard(active,1,second,{}).speaker,'Reader two')
  const pinned=readerCitation({passage:{clipId:'clip-one',videoId:'one',startMs:10,endMs:100},
    timeline:second.citation_attribution_timeline,formatClock:String})
  assert.equal(pinned.speakerLabel,'Reader one')
  assert.equal(recordingPage(second,'one',10).transcript,first.transcript)
  assert.throws(()=>recordingPage(second,'unknown',10))
  assert.throws(()=>recordingPage(second,'one',501))
})
for (const [reason,mutate] of Object.entries({
  'another object': p=>{p.object.id='elsewhere'},
  'wrong model': p=>{p.model.model_url='/other'},
  'malformed transcript': p=>{p.transcript.segments=null},
  'wrong focus': p=>{p.focus.video_id='one'},
  'empty stream': p=>{p.playback.video_stream_url=' '},
  'invalid duration': p=>{p.playback.duration_ms='500'},
  'out of bounds seek': p=>{p.playback.seek_ms=501},
  'stale transcript': p=>{p.transcript.video_id='one'},
  'stale recording': p=>{p.playback.video_id='one'},
  'duplicated stream': p=>{p.playback.video_stream_url='/media/one'},
  'unbound clip': p=>{delete p.clips[1].video_id},
  'changed clip times': p=>{p.clips[1].start_ms++},
  'clip beyond duration': p=>{p.playback.duration_ms=90}
})) test('refuse a source with '+reason,async()=>{
  const next=response('two')
  mutate(next)
  const page=await withRecordings(response('one'),()=>next)
  assert.equal(page.playback.video_id,'one')
  assert.equal(page.model.model_url,'/model')
  assert.match(page.recordingNotice,/unavailable/)
  assert.deepEqual(page.annotations[0].related_clip_ids,['clip-one'])
  assert.deepEqual(page.clips.map(c=>c.id),['clip-one'])
  assert.throws(()=>recordingPage(page,'two',10),/Recording details/)
})
test('reject a deep link resolved on the wrong clock and partially bound metadata',async()=>{
  const start=response('one')
  start.focus.clip_id='clip-two'
  await assert.rejects(withRecordings(start,response))
  delete start.focus.clip_id
  delete start.clips[1].video_id
  await assert.rejects(withRecordings(start,response))
})

test('a landing recording without clips remains the initial view and can be restored',async()=>{
  const initial=response('landing')
  delete initial.focus.clip_id
  const page=await withRecordings(initial,response)
  assert.equal(page.playback,initial.playback)
  assert.equal(recordingPage(recordingPage(page,'two',10),'landing',0).transcript,initial.transcript)
})
test('missing transcript clears the previous text and preserves the alternate',async()=>{
  const next=response('two')
  delete next.transcript
  const page=await withRecordings(response('one'),()=>next)
  assert.deepEqual(recordingPage(page,'two',10).transcript,{video_id:'two',segments:[]})
  assert.equal(page.recordingNotice,undefined)
})
test('unknown duration allows valid seeks while enforcing every known bound',async()=>{
  for(const duration of [undefined,null]){
    const next=response('two')
    next.playback.duration_ms=duration
    const page=await withRecordings(response('one'),()=>next)
    assert.equal(recordingPage(page,'two',10).playback.window_end_ms,null)
    for(const ms of [-1,Infinity,NaN,1.2]) assert.throws(()=>recordingPage(page,'two',ms))
    assert.throws(()=>recordingPage(page,'one',501))
  }
})
test('a failed alternate cannot displace a valid sibling or leave a wrong-clock pin',async()=>{
  const initial=response('landing')
  delete initial.focus.clip_id
  initial.selected_annotation={id:'lost',related_clip_ids:['clip-one']}
  initial.annotations.push(initial.selected_annotation)
  const page=await withRecordings(initial,id=>{
    if(id==='one') throw new Error('offline')
    return response(id)
  })
  assert.equal(page.selected_annotation,null)
  assert.deepEqual(page.annotations,[{id:'pin',related_clip_ids:['clip-two']}])
  assert.equal(recordingPage(page,'two',10).playback.video_id,'two')
  assert.deepEqual(page.citation_attribution_timeline.map(b=>b.video_id),['landing','two'])
})
test('a bad initial identity or known overrun fails before any alternate request',async()=>{
  for(const change of [p=>p.focus.object_id='other',p=>p.playback.duration_ms=99,p=>p.model.model_url='']){
    const page=response('one')
    change(page)
    await assert.rejects(withRecordings(page,()=>assert.fail()),/Recording details/)
  }
})

test('an opening range survives a failed alternate and older metadata without pin IDs', async () => {
  const initial = response('landing')
  initial.focus = { object_id: 'item', video_id: 'landing', source: 'annotation', annotation_id: 'pin' }
  initial.selected_annotation = initial.annotations[0]
  const page = await withRecordings(initial, () => { throw new Error('offline') })
  assert.equal(page.rangeLanding, true)
  assert.equal(page.selected_annotation.video_id, 'landing')
  assert.deepEqual(page.annotations[0].related_clip_ids, [])
  assert.equal(initial.annotations[0].video_id, undefined)
  initial.selected_annotation.video_id = 'two'
  await assert.rejects(withRecordings(initial, response), /Recording details/)
})

test('a clip link retains access to a different range-only recording', async () => {
  const initial = response('two')
  initial.focus.source = 'clip'
  initial.selected_annotation = initial.annotations[0]
  Object.assign(initial.selected_annotation, { video_id: 'landing', start_ms: 10, end_ms: 100 })
  const page = await withRecordings(initial, response)
  const byId = new Map(page.clips.map(c => [c.id, c]))
  assert.equal(annotationClip(page.selected_annotation, byId), undefined)
  assert.equal(annotationClip({ ...page.selected_annotation, video_id: 'two' }, byId).id, 'clip-two')
  assert.equal(recordingPage(page, 'landing', 10).playback.video_id, 'landing')
  assert.equal(page.playback.video_id, 'two')
})

test('an opening clip must match both bounds and the recording, regardless of playlist position', async () => {
  for (const [start, end] of [[250, 350], [10, 110], [9, 100], [10, 100]]) {
    const initial = response('one')
    const pin = { id: 'pin', video_id: 'one', start_ms: 10, end_ms: 100,
      related_clip_ids: ['clip-two', 'clip-one'] }
    initial.annotations = [pin]
    initial.selected_annotation = pin
    initial.focus = { object_id: 'item', video_id: 'one', source: 'annotation', annotation_id: 'pin' }
    Object.assign(initial.clips[0], { start_ms: start, end_ms: end })
    const page = await withRecordings(initial, id => ({ ...response(id), clips: initial.clips }))
    const match = start === 10 && end === 100
    assert.equal(page.rangeLanding, !match)
    assert.equal(annotationClip(pin, new Map(page.clips.map(c => [c.id, c])))?.id, match ? 'clip-one' : undefined)
    assert.deepEqual(page.annotations[0].related_clip_ids, ['clip-two', 'clip-one'])
  }
})

test('a stale same-recording clip on the annotation route cannot override its range', async () => {
  const initial = response('one')
  initial.selected_annotation = { ...initial.annotations[0], video_id: 'one', start_ms: 1, end_ms: 8 }
  initial.annotations = [initial.selected_annotation]
  initial.focus.source = 'annotation'
  initial.selected_clip = initial.clips[0]
  const page = await withRecordings(initial, response)
  assert.equal(page.rangeLanding, true)
  assert.equal(page.focus.clip_id, null)
  assert.equal(page.selected_clip, null)
  assert.equal(initial.focus.clip_id, 'clip-one')
  assert.deepEqual(page.clips, initial.clips)
})
