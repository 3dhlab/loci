import React, { useRef, useState } from 'react'
import { Field, Bounds, Upload, Player, Check, replace, remove, request, time, unique } from './shared'

export default function Recordings({doc,change,sources,upload,run}) {
  const [index,select]=useState(0)
  const [query,search]=useState('')
  const [editing,mark]=useState(null)
  const player=useRef()
  const list=doc.recordings
  const v=list[index]||list[0]
  const at=list.indexOf(v)
  const update=p=>change({recordings:replace(list,at,{...v,reviewed:false,...p})})
  const edit=(k,i,p)=>update({[k]:replace(v[k],i,{...v[k][i],...p})})
  const files=sources.filter(s=>s.key.endsWith('.mp4')&&!list.some(row=>row.media===s.key))
  function add(s) {
    if(list.some(row=>row.media===s.key)) return alert('This recording is already attached.')
    change({recordings:[...list,{id:unique('video'),title:s.name,media:s.key,language:'en',kind:'transcript',
      duration_ms:s.duration_ms,credits:[{speaker:'',date:'',start_ms:0,end_ms:s.duration_ms}],cues:[],reviewed:false}]})
    select(list.length);search('')
  }
  const seek=ms=>{player.current.currentTime=ms/1000}
  const playhead=()=>Math.round(player.current.currentTime*1000)
  return <div className="oa-columns">
    <section className="oa-stack oa-sticky">
      <div className="oa-row">
        {list.map((r,i)=><button key={r.id} aria-pressed={v===r} onClick={()=>{select(i);search('')}}>Recording {i+1}</button>)}
        <Upload label="Add MP4" accept=".mp4" send={file=>upload(file,add)}/>
      </div>
      {!!files.length && <Field name="Attach a registered file" value="" set={key=>{if(key)add(files.find(f=>f.key===key))}}
        options={[[ '', 'Select a recording' ], ...files.map(f=>[f.key,f.name+' · '+f.key.slice(0,7)])]}/>}
      {v && <section className="oa-box oa-stack">
        <Player player={player} video={v}/>
        <Field name="Recording title" value={v.title} set={title=>update({title})}/>
        <div className="oa-two">
          <Field name="Text type" options={[['translation','Translation'],['transcript','Transcript']]} value={v.kind} set={kind=>update({kind})}/>
          <Field name="Text language" value={v.language} set={language=>update({language})}/>
        </div>
        <Check value={v.reviewed} set={reviewed=>update({reviewed})}>I reviewed this recording, its credits and timed lines.</Check>
        <details><summary>Source file and removal</summary>
          <code>{v.media}</code>
          <button className="danger" onClick={()=>{
            if(doc.annotations.some(p=>p.clips.some(c=>c.video_id===v.id))) return alert('Reassign the clips that use this recording first.')
            if(confirm('Detach this recording and its timed text from the draft? The original file stays in the workspace.')) {
              change({recordings:remove(list,at)});select(0)
            }
          }}>Detach recording</button>
        </details>
      </section>}
    </section>
    {v && <section className="oa-stack">
      <div className="oa-box oa-stack">
        <h2>Speaker credits</h2>
        {v.credits.map((b,i)=><div key={i} className="oa-stack">
          <Field name="Speaker name and title" value={b.speaker} set={speaker=>edit('credits',i,{speaker})}/>
          <Field name="Recorded on" type="date" value={b.date} set={date=>edit('credits',i,{date})}/>
          <Bounds row={b} set={p=>edit('credits',i,p)}/>
          <div className="oa-row">
            <button onClick={()=>seek(b.start_ms)}>Go to start</button>
            <button onClick={()=>{
              const ms=playhead()
              if(!(b.start_ms<ms && ms<b.end_ms)) return alert('Seek within this credit to add a speaker.')
              const credits=v.credits.slice()
              credits.splice(i,1,{...b,end_ms:ms},{...b,speaker:'',start_ms:ms})
              update({credits})
            }}>Split at playhead</button>
            {i>0 && <button onClick={()=>{
              if(confirm('Extend the previous credit across this range?'))
                update({credits:remove(replace(v.credits,i-1,{...v.credits[i-1],end_ms:b.end_ms}),i)})
            }}>Merge with previous</button>}
          </div>
        </div>)}
        {!v.credits.length && <button onClick={()=>update({credits:[{speaker:'',date:'',start_ms:0,end_ms:v.duration_ms}]})}>Add credit</button>}
      </div>
      <div className="oa-box oa-stack">
        <div className="oa-between"><h2>Timed text · {v.cues.length}</h2>
          <Upload label="Import VTT or SRT" accept=".vtt,.srt" send={file=>run(async()=>{
            const data=new FormData()
            data.append('file',file)
            const cues=await request('/cues',data)
            if(!v.cues.length || confirm('Replace '+v.cues.length+' draft lines with '+cues.length+' imported lines?')) {
              update({cues});search('')
            }
          })}/>
        </div>
        <Field name="Find a line" type="search" value={query} set={search}/>
        <button onClick={()=>{
          const start_ms=playhead()
          const next=v.cues.find(t=>t.start_ms>start_ms)
          const end_ms=Math.min(start_ms+3000,next?.start_ms??v.duration_ms)
          if(end_ms<=start_ms||v.cues.some(t=>t.start_ms<=start_ms&&t.end_ms>start_ms)) return alert('Move to a gap between lines first.')
          update({cues:[...v.cues,{start_ms,end_ms,text:''}].sort((a,b)=>a.start_ms-b.start_ms)})
          search('')
          requestAnimationFrame(()=>document.querySelector('.oa-cues textarea:placeholder-shown')?.focus())
        }}>＋ Add line at playhead</button>
        <div className="oa-cues">{v.cues.map((t,i)=>editing!==i&&!t.text.toLowerCase().includes(query.toLowerCase())?null:
          <div key={i} className="oa-cue">
            <div className="oa-between">
              <button onClick={()=>seek(t.start_ms)}>▶ {time(t.start_ms)}</button>
              <button className="danger" aria-label={'Remove line '+(i+1)} onClick={()=>{
                if(confirm('Remove this timed line?'))update({cues:remove(v.cues,i)})
              }}>Remove</button>
            </div>
            <Field area rows="2" placeholder="Enter the timed line" name={'Line '+(i+1)} onFocus={()=>mark(i)} onBlur={()=>mark(null)} value={t.text} set={text=>edit('cues',i,{text})}/>
            <Bounds row={t} set={p=>edit('cues',i,p)}/>
          </div>)}</div>
      </div>
    </section>}
  </div>
}
