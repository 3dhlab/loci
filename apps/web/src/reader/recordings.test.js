import {test} from 'node:test'
import assert from 'node:assert/strict'
import {currentRecording, recordingPage, withRecordings} from './recordings.js'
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
  'missing transcript': p=>{delete p.transcript},
  'stale transcript': p=>{p.transcript.video_id='one'},
  'stale recording': p=>{p.playback.video_id='one'},
  'duplicated stream': p=>{p.playback.video_stream_url='/media/one'},
  'unbound clip': p=>{delete p.clips[1].video_id},
  'changed clip times': p=>{p.clips[1].start_ms++},
  'clip beyond duration': p=>{p.playback.duration_ms=90}
})) test('refuse a source with '+reason,async()=>{
  const next=response('two')
  mutate(next)
  await assert.rejects(withRecordings(response('one'),()=>next),/Recording details/)
})
test('reject a deep link resolved on the wrong clock and partially bound metadata',async()=>{
  const start=response('one')
  start.focus.clip_id='clip-two'
  await assert.rejects(withRecordings(start,response))
  delete start.focus.clip_id
  delete start.clips[1].video_id
  await assert.rejects(withRecordings(start,response))
})
