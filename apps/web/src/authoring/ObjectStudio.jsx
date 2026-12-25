import React, { useEffect, useState } from 'react'
import BrandLockup from '../components/BrandLockup'
import Annotations from './Annotations'
import Recordings from './Recordings'
import { request, asset, Field, Check, MediaChoice, Upload, unique, time, band } from './shared'
import './object-studio.css'

const sections=['Object & files','Recordings','Annotations','Review']
const blank = project=>({
  format:'loci.object/v1', id:unique('object'), title:'', accession:'', project_id:project?.project_id||crypto.randomUUID(),
  collection:project?.collection||'', summary:'',source_url:'',model:null,poster:null,camera:null,light:1,
  rights_reviewed:false,recordings:[],annotations:[]
})
function Details({doc,change,rev,upload,sources,objects}) {
  const projects=Array.from(new Map(objects.map(o=>[o.project_id,o.collection])))
  const field=(key,name,props={})=><Field name={name} value={doc[key]} set={value=>change({[key]:value})} {...props}/>
  return <div className="oa-columns">
    <section className="oa-box oa-stack">
      <h2>Collection record</h2>
      {field('title','Object title')}
      <div className="oa-two">{field('accession','Accession')}{field('id','Stable object ID',{disabled:!!rev})}</div>
      {!rev && <Field name="Choose a project" options={[['','New project'],...projects]}
        value={projects.some(([id])=>id===doc.project_id)?doc.project_id:''}
        set={id=>change({project_id:id||crypto.randomUUID(),collection:new Map(projects).get(id)||''})}/>}
      {field('collection','Collection',{disabled:!!rev||projects.some(([id])=>id===doc.project_id)})}
      {field('project_id','Project ID',{disabled:!!rev||projects.some(([id])=>id===doc.project_id)})}
      {field('summary','Description',{area:true,rows:5})}
      {field('source_url','Source record',{type:'url',placeholder:'https://'})}
    </section>
    <section className="oa-box oa-stack">
      <h2>Model and cover</h2>
      {doc.poster && <img className="oa-poster" src={asset(doc.poster)} alt="Object cover"/>}
      <MediaChoice name="Model" sources={sources} value={doc.model} ext={['glb']} upload={upload} set={s=>{
        if(s?.key===doc.model) return
        if(doc.annotations.length && !confirm('A different model can move every pin. Keep the coordinates for review?'))return
        change({model:s?.key||null,camera:null,rights_reviewed:false})
      }}/>
      <MediaChoice name="Cover" sources={sources} value={doc.poster} ext={['jpg','png']} upload={upload}
        set={s=>change({poster:s?.key||null,rights_reviewed:false})}/>
      {field('light','Lighting',{type:'number',step:0.1,min:0.5,max:4})}
      <p>Use Annotations to check the model and save its opening angle.</p>
      <Check value={doc.rights_reviewed} set={rights_reviewed=>change({rights_reviewed})}>I checked the sources, permissions and pin positions.</Check>
    </section>
  </div>
}
function Review({doc,rev,history,restore,plan,ready,prepare,dirty,check}) {
  const rows=doc.annotations.flatMap(a=>a.clips.map(c=>[a,c]))
  const [choice,select]=useState('')
  const clip=(rows.find(([,c])=>c.id===choice)||rows[0])?.[1]
  const video=doc.recordings.find(v=>v.id===clip?.video_id)
  const url=clip&&ready&&ready+clip.id+'/'
  return <div className="oa-columns">
    <section className="oa-stack">
      <div className="oa-stack oa-box">
        <h2>{ready?'Private preview ready':'Check the draft'}</h2>
        <p>{doc.recordings.length} recordings · {doc.recordings.reduce((n,v)=>n+v.cues.length,0)} timed lines · {doc.annotations.length} annotations · {rows.length} clips</p>
        {plan?.issues?.map((issue,i)=><div key={i} role="alert">{issue}</div>)}
        {plan && !plan.issues.length && <p className="oa-success">All draft checks passed.</p>}
        {plan?.changed?.length>0 && <details open><summary>Changes since the last save</summary>
          {plan.changed.map(s=><div key={s}><code>{s}</code></div>)}</details>}
        <div className="oa-row">
          <button onClick={check}>Check files and edits</button>
          <button className="primary" disabled={dirty||!rev||!!plan?.issues?.length} onClick={prepare}>
            {ready?'Verify preview':'Prepare preview'}</button>
        </div>
        <p>{dirty?'Save your draft before preparing the reader.':'Preparation verifies the sources and builds a video, cover and captions for each clip. Everything stays on this computer.'}</p>
      </div>
      <div className="oa-stack oa-box"><h2>Version history</h2>
        {history.map(h=><div className="oa-between" key={h.rev}>
          <span><b>v{h.rev} · {h.title||'Untitled'}</b>
            <small>{new Date(h.created).toLocaleString()} · {h.prepared?'Prepared':'Draft'}</small></span>
          <button disabled={rev===h.rev&&!dirty} onClick={()=>restore(h.rev)}>Load v{h.rev}</button></div>)}
        <p>Loading an earlier version brings it into the editor. Save it as a new revision to keep it.</p>
      </div>
    </section>
    <div className="oa-box oa-stack">
      <h2>Playback order</h2>
      {url && <><div><b>{clip.title}</b><small>{band(video,clip)?.speaker}</small></div><video key={url} src={url+'clip.mp4'} poster={url+'poster.jpg'} controls playsInline preload="metadata">
        <track default kind="captions" srcLang={video.language} src={url+'captions.vtt'} label={video.kind}/></video>
        <div className="oa-row">{['clip.mp4','poster.jpg','captions.vtt'].map((f,i)=>
          <a key={f} download={clip.id+'-'+f} href={url+f}>{['Video','Cover','Captions'][i]}</a>)}</div></>}
      {rows.map(([a,c],i)=><button key={c.id} className="oa-line" aria-pressed={c===clip} onClick={()=>select(c.id)}>
        <strong>{i+1} · {a.title} / {c.title}</strong>
        <small>{band(doc.recordings.find(v=>v.id===c.video_id),c)?.speaker} · {time(c.start_ms)}–{time(c.end_ms)}</small></button>)}
    </div>
  </div>
}
export default function ObjectStudio() {
  const [library,setLibrary]=useState({sources:[],objects:[]})
  const [saved,setSaved]=useState(null)
  const [doc,setDoc]=useState(null)
  const [tab,go]=useState(0)
  const [plan,setPlan]=useState(null)
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const rev=saved?.rev||0
  const dirty=!!doc && (!saved || JSON.stringify(saved.body)!==JSON.stringify(doc))
  const ready=!dirty && saved?.receipt && '/preview/'+doc.id+'/'+rev+'/'
  // Incomplete drafts can be saved. An overlong title would fail schema validation.
  // Count Unicode code points to match the API's length limit.
  const invalidPin = doc?.annotations.find(pin => [...(pin.title ?? '')].length > 255)
  const titleWarning = invalidPin && 'Shorten the annotation title to 255 characters or fewer.'
  const accept=()=>!dirty||confirm('Discard unsaved changes in this tab?')
  function change(p) {
    setDoc(prev=>({...prev,...p,...(p.recordings && (prev.recordings.length!==p.recordings.length ||
      prev.recordings.some((r,i)=>r.media!==p.recordings[i].media))?{rights_reviewed:false}:{})}))
    setPlan(null);setNote('');setError('')
  }
  async function run(action,label='Checking…') {
    setBusy(label);setError('');setNote('')
    try {await action()} catch(e) {setError(e.message)}
    finally {setBusy('')}
  }
  async function load(id,initial=false) {
    const next=await request('')
    const row=id ? await request('/'+encodeURIComponent(id)) : null
    setLibrary(next);setSaved(row);setDoc(row?.body||blank(next.objects[0]))
    setPlan(row?{issues:row.issues}:null)
    if(initial)go(row?.body.annotations.length?2:0)
    window.history.replaceState(null,'',id?'/author/'+id:'/author/new')
    document.title=(row?.body.title||'New object')+' · Loci authoring'
  }
  useEffect(()=>{
    const key=location.pathname.split('/')[2]
    run(async()=>{
      const id=key==='new'?null:key||(await request('')).objects[0]?.id
      await load(id,true)
    })
  },[])
  useEffect(()=>{
    if(!dirty && !busy)return
    const guard=e=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',guard)
    return ()=>window.removeEventListener('beforeunload',guard)
  },[dirty,busy])
  function upload(file,choose) {
    run(async()=>{
      const form=new FormData()
      form.append('file',file)
      const info=await request('/upload',form)
      setLibrary(await request(''));choose(info)
      setNote('File verified · '+info.key.slice(0,12))
    },'Verifying file…')
  }
  const save=()=>run(async()=>{
    const result=await request('/save?expected='+rev,doc)
    await load(doc.id)
    setNote('Saved v'+result.rev+(result.issues.length?' · See Review for required edits.':''))
  },'Saving…')
  const check=()=>run(async()=>setPlan(await request('/plan?expected='+rev,doc)))
  const prepare=()=>run(async()=>{
    const timer=setInterval(async()=>{
      const p=await request('/'+doc.id+'/progress').catch(()=>null)
      if(p?.total)setBusy('Verified '+p.done+' of '+p.total+' clips…')
    },900)
    try {
      await request('/'+doc.id+'/prepare?expected='+rev,{})
      await load(doc.id)
      setNote('Preview verified.')
    } finally {clearInterval(timer)}
  },'Verifying media…')
  function restore(n) {
    if(accept())run(async()=>{
      const old=await request('/'+doc.id+'?rev='+n)
      const result=await request('/plan?expected='+rev,old.body)
      setDoc(old.body);setPlan(result);setNote('Loaded v'+n+' for comparison.')
    })
  }
  function importFile(file) {
    run(async()=>{
      const body=JSON.parse(await file.text())
      if(body.id==='new')throw Error('Choose a different object ID.')
      if(saved && saved.body.id!==body.id)throw Error('Choose New object before importing a different ID.')
      if(!body.recordings || !body.annotations || !body.collection || !body.project_id)
        throw Error('Choose a complete Loci object document.')
      const result=await request('/plan?expected='+rev,body)
      if(accept()){setDoc(body);setPlan(result);go(3)}
    })
  }
  function download() {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)+'\n'],{type:'application/json'}))
    a.download=doc.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  if(!doc)return <div className="oa"><p>{error||'Opening local workspace…'}</p><a href="/author">Workspace</a></div>
  const Pane=[Details,Recordings,Annotations,Review][tab]
  return <main className="oa">
    <header className="oa-between" inert={busy?'':undefined}>
      <div className="oa-row"><BrandLockup/><span className="oa-divider">Object authoring</span>
        <span className="oa-local">Private · Local workspace</span></div>
      <div className="oa-row">
        <select aria-label="Select object" value={rev?saved.body.id:''} onChange={e=>{
          const id=e.target.value
          if(accept())run(()=>load(id,true))
        }}>{!rev&&<option value="">New object</option>}
          {library.objects.map(o=><option key={o.id} value={o.id}>{o.title||o.id}</option>)}</select>
        <button onClick={()=>{if(accept())run(()=>load(null,true))}}>＋ New object</button>
      </div>
    </header>
    <div className="oa-between oa-heading">
      <div><small>{doc.collection||'New collection'}{doc.accession?' · '+doc.accession:''}</small>
        <h1>{doc.title||'Untitled object'}</h1></div>
      <div className="oa-row">
        <span className="oa-note" role="status">{busy||note||(dirty?'Unsaved changes':'Saved · v'+rev)}</span>
        {ready && <a className="oa-link" href={'/evidence/objects/'+doc.id+'?preview='+rev} target="_blank" rel="noreferrer">Open reader ↗</a>}
        <button className="primary" disabled={!dirty||!!busy||!!titleWarning} onClick={save}>Save draft</button>
      </div>
    </div>
    {titleWarning && <div role="alert">Annotation {doc.annotations.indexOf(invalidPin)+1} · {titleWarning}</div>}
    {error && <div role="alert">{error}</div>}
    <div inert={busy?'':undefined} aria-busy={!!busy}>
      <div className="oa-between oa-tabs"><nav aria-label="Authoring steps">{sections.map((title,i)=>
        <button key={title} aria-pressed={i===tab} onClick={()=>go(i)}>{title}</button>)}</nav>
        <div className="oa-row"><Upload label="Import JSON" accept=".json" send={importFile}/><button onClick={download}>Export JSON</button></div>
      </div>
      <Pane savedBody={saved?.body}
        {...{doc,rev,go,change,ready,upload,plan,check,dirty,prepare,run,restore,...library,history:saved?.history||[]}}/>
    </div>
  </main>
}
