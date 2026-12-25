import React, { useMemo, useRef, useState } from 'react'
import ModelCanvas from '../components/ModelCanvas'
import { Field, Bounds, Player, move, remove, replace, band, time, unique } from './shared'

function xyz(p) { return p ? [p.x,p.y,p.z] : null }
const marker = a => ({id:a.id,savedView:a.camera,title:a.title || 'New annotation',
  ...Object.fromEntries(['x','y','z'].flatMap((k,i)=>[['point_'+k,a.point[i]],['normal_'+k,a.normal?.[i]]]))})

export default function Annotations({doc,change,ready,go,savedBody}) {
  const [pinId,setPinId]=useState('')
  const [clipId,setClipId]=useState('')
  const [placing,place]=useState('')
  const [loaded,setLoaded]=useState(false)
  const [cameraChanged,setCameraChanged]=useState(false)
  const [focus,setFocus]=useState(null)
  const [homeRequest,setHomeRequest]=useState(null)
  const [status,announce]=useState('')
  const [expanded,setExpanded]=useState(true)
  const savedOpening=savedBody?.model===doc.model ? savedBody.camera : null
  const openingChanged=JSON.stringify(doc.camera)!==JSON.stringify(savedOpening)

  const camera=useRef()
  const player=useRef()
  const pins=doc.annotations
  const pin=pins.find(p=>p.id===pinId) || pins[0]
  const clips=pin?.clips||[]
  const clip=clips.find(c=>c.id===clipId) || clips[0]
  const index=clips.indexOf(clip)
  const recording=doc.recordings.find(v=>v.id===clip?.video_id)
  const markers=useMemo(()=>pins.map(marker),[pins])
  const update=p=>change({annotations:replace(pins,pins.indexOf(pin),{...pin,...p})})
  const edit=props=>update({clips:replace(clips,index,{...clip,...props})})
  function showPin(id) {
    setFocus(last=>({id,sequence:(last?.sequence||0)+1}))
    announce('')
  }
  function select(id) {
    setPinId(id)
    setClipId('')
    place('')
    if (id) showPin(id)
    else setFocus(null)
  }
  function home(view,fit=false) {
    setFocus(null)
    setHomeRequest({view,fit})
    place('')
    announce(fit?'Whole object in view.':'Returned to the saved opening view.')
  }
  function setOpening() {
    if (!camera.current) return
    change({camera:camera.current})
    announce('Opening view changed for the whole object. Save the draft to keep it.')
  }
  function angle(view) {
    update({camera:view})
    announce(view?'Viewing angle set for '+pin.title+'.':'Automatic framing restored for '+pin.title+'.')
  }
  function pick({point,normal}) {
    const pose={point:xyz(point),normal:xyz(normal)}
    if(placing==='new') {
      const id=unique('annotation')
      change({annotations:[...pins,{...pose,id,title:'New annotation',description:'',clips:[]}]})
      setPinId(id)
      setClipId('')
      setFocus(null)
      setExpanded(true)
      announce('Pin placed. Enter its name and add a clip.')
    } else if(placing==='move') update(pose)
    place('')
  }
  function add() {
    const v=recording || doc.recordings[0]
    const start=v.cues[0]?.start_ms || 0
    const id=unique('clip')
    update({clips:[...clips,{id,title:'New clip',video_id:v.id,start_ms:start,end_ms:Math.min(start+5000,v.duration_ms)}]})
    setClipId(id)
  }
  function split() {
    const ms=Math.round(player.current.currentTime*1000)
    if(!(clip.start_ms<ms && ms<clip.end_ms)) return alert('Move the playhead inside the selected range first.')
    const second={...clip,id:unique('clip'),title:clip.title+' (2)',start_ms:ms}
    const rows=clips.slice()
    rows.splice(index,1,{...clip,end_ms:ms},second)
    update({clips:rows})
    setClipId(second.id)
  }
  const speaker=clip && band(recording,clip)
  return <div className="oa-columns">
    <section className="oa-stack oa-annotation-side">
      <div className="oa-row oa-pins">
        {pins.map(p=><button key={p.id} aria-pressed={p===pin} onClick={()=>select(p.id)}>{p.title||'Untitled'} <small>{p.clips.length}</small></button>)}
        {placing ? <button onClick={()=>place('')}>Cancel placement</button> :
          <button disabled={!loaded} onClick={()=>place('new')}>＋ Place annotation</button>}
      </div>
      <div className={'oa-view'+(placing?' placing':'')} data-ready={loaded}>
        {doc.model ? <ModelCanvas modelUrl={'/media/'+doc.model} lightScale={doc.light} defaultCameraView={doc.camera}
          cameraViewKey={'author-'+(focus?.sequence||0)}
          homeRequest={homeRequest} focusAnnotation={markers.find(a=>a.id===focus?.id)||null} backgroundColor="#edf2f8"
          annotations={markers} selectedAnnotationId={pin?.id} preserveAnnotationZoom
          placementMode={!!placing} editMode={!!placing} onSelectAnnotation={a=>select(a.id)}
          onSceneReadyChange={setLoaded} onSurfacePick={pick} onCameraViewChange={value=>{camera.current=value;setCameraChanged(!!value)}}/> :
          <button onClick={()=>go(0)}>Choose a model</button>}
        {placing && <strong className="oa-instruction">Click the new position on the surface</strong>}
      </div>
      <div className="oa-view-controls">
        <div className="oa-row">
          <button disabled={!loaded} onClick={()=>home(savedOpening)}>Reset view</button>
          <button disabled={!loaded} onClick={()=>home(null,true)}>Fit object</button>
          <button disabled={!loaded||!cameraChanged||!!placing} onClick={setOpening}>Set object opening</button>
          {openingChanged && <button onClick={()=>{
            change({camera:savedOpening})
            home(savedOpening)
          }}>Undo opening change</button>}
        </div>
        <small role="status">{status||'Reset returns to the saved opening. Fit shows the entire object.'}</small>
      </div>
      {pin && <details className="oa-box oa-annotation-details" open={expanded}
        onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary>Annotation details · {pin.title}</summary>
        <div className="oa-pin-view">
          <div className="oa-between">
            <strong>{pin.camera?'Custom angle':'Automatic framing'}</strong>
            <button disabled={!loaded||!!placing} onClick={()=>place('move')}>Move pin</button>
          </div>
          <p>Rotate the model, then set the angle for this pin. Readers keep their zoom.</p>
          <div className="oa-row">
            <button disabled={!loaded||!cameraChanged||!!placing} onClick={()=>angle(camera.current)}>
              {pin.camera?'Update pin angle':'Set pin angle'}</button>
            <button disabled={!loaded||!!placing} onClick={()=>showPin(pin.id)}>Preview pin</button>
            {pin.camera && <button onClick={()=>angle(undefined)}>Clear angle</button>}
          </div>
        </div>
        <Field name="Annotation name" value={pin.title} set={title=>update({title})}/>
        <Field area rows="3" name="Description" value={pin.description} set={description=>update({description})}/>
        <small>Surface position <code>{pin.point.map(x=>x.toFixed(5)).join(', ')}</code></small>
        <div className="oa-row">
          <button disabled={pins.indexOf(pin)===0} onClick={()=>change({annotations:move(pins,pins.indexOf(pin),pins.indexOf(pin)-1)})}>Move annotation earlier</button>
          <button className="danger" onClick={()=>{
            if(confirm('Remove this annotation and its '+clips.length+' clips from the draft?')) {
              change({annotations:remove(pins,pins.indexOf(pin))});select('')
            }
          }}>Remove annotation</button>
        </div>
      </details>}
    </section>
    <section className="oa-box oa-stack">
      <div className="oa-between"><h2>{pin?.title||'Place an annotation'}</h2>
        {pin && <button disabled={!doc.recordings.length} onClick={add}>＋ Add clip</button>}</div>
      {!doc.recordings.length && <button onClick={()=>go(1)}>Add a recording first</button>}
      {pin && !clip && <p>Add clips in the order you want listeners to hear them.</p>}
      <div className="oa-choices">{clips.map((c,i)=>{
        const v=doc.recordings.find(r=>r.id===c.video_id)
        const who=band(v,c)
        return <button className="oa-clip" key={c.id} aria-pressed={c===clip} onClick={()=>setClipId(c.id)}>
          <span>{i+1}</span>
          {ready && <img alt="" src={ready+c.id+'/poster.jpg'}/>}
          <span><strong>{c.title||'Untitled clip'}</strong><small>{who?.speaker || 'Check credit'}</small></span>
          <code>{((c.end_ms-c.start_ms)/1000).toFixed(1)}s</code>
        </button>
      })}</div>
      {clip && <>
        <div className="oa-between"><b>Clip {index+1} of {clips.length}</b>
          <div className="oa-row"><button disabled={index===0} onClick={()=>{setClipId(clip.id);update({clips:move(clips,index,index-1)})}}>↑ Earlier</button>
          <button disabled={index===clips.length-1} onClick={()=>{setClipId(clip.id);update({clips:move(clips,index,index+1)})}}>↓ Later</button></div></div>
        {recording && <Player video={recording} player={player} clip={clip} onChange={edit}>
          <button onClick={split}>Split here</button></Player>}
        <Field name="Clip title" value={clip.title} set={title=>edit({title})}/>
        <Field name="Recording" value={clip.video_id} options={doc.recordings.map(v=>[v.id,v.title])} set={video_id=>{
          const v=doc.recordings.find(r=>r.id===video_id)
          const start_ms=v.cues[0]?.start_ms||0
          if(confirm('Switch recording and choose a new range from its first cue?'))
            edit({video_id,start_ms,end_ms:v.cues[0]?.end_ms||Math.min(5000,v.duration_ms)})
        }}/>
        <Bounds row={clip} set={edit}/>
        {speaker ? <p>{speaker.speaker} · {speaker.date}</p> : <p role="alert">Trim or split so one speaker covers the entire clip.</p>}
        <details><summary>Timed lines in this clip</summary>
          {recording?.cues.filter(t=>t.end_ms>clip.start_ms&&t.start_ms<clip.end_ms).map(t=>
            <button className="oa-line" key={t.start_ms} onClick={()=>{player.current.currentTime=t.start_ms/1000}}>
              <code>{time(t.start_ms)}</code> {t.text}</button>)}</details>
        <button className="danger" onClick={()=>{if(confirm('Remove this clip from the annotation?')) {
          update({clips:remove(clips,index)});setClipId('')
        }}}>Remove clip</button>
      </>}
    </section>
  </div>
}
