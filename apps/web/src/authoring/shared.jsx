import React, { useEffect, useRef, useState } from 'react'

export async function request(path, data) {
  const form = data instanceof FormData
  const result = await fetch('/local' + path, data === undefined ? {} : {
    method: 'POST', headers: { 'X-Loci-Local':'1', ...(form ? {} : {'Content-Type':'application/json'}) },
    body: form ? data : JSON.stringify(data)
  })
  const info = await result.json().catch(() => null)
  if (!result.ok) {
    const detail = info?.detail
    throw Error(Array.isArray(detail) ? detail.slice(0,3).map(x => x.loc.slice(1).join(' / ')+' — '+x.msg).join('. ') :
      detail || 'Could not complete the request. Your edits are still here.')
  }
  return info
}
export const asset = key => key ? '/media/'+key : undefined
export const unique = kind => kind+'-'+crypto.randomUUID().slice(0,12)
export const time = n => String(Math.floor(n / 60000)).padStart(2,'0')+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0')
export const replace = (rows,i,row) => rows.map((value,k)=>k===i ? row : value)
export const remove = (rows,i) => rows.filter((v,k)=>k!==i)
export function move(rows,i,j) {
  const out = rows.slice()
  const [item] = out.splice(i,1)
  out.splice(j,0,item)
  return out
}
export const band = (v,c) => v?.credits.find(b=>b.start_ms<=c.start_ms && c.end_ms<=b.end_ms)
export function Field({name,value,set,options,area=false,type='text',...props}) {
  const Element = area ? 'textarea' : options ? 'select' : 'input'
  return <label className="oa-field">{name}
    <Element aria-label={name} {...props} type={Element==='input'?type:undefined} value={value??''}
      onChange={e=>set(type==='number'? Number(e.target.value) : e.target.value)}>
      {options?.map(([v,label])=><option key={v} value={v}>{label}</option>)}
    </Element></label>
}
export function Check({value,set,children}) {
  return <label className="oa-check"><input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/>{children}</label>
}
export function Upload({label,accept,send}) {
  const el = useRef()
  return <><input ref={el} type="file" hidden accept={accept} aria-label={label} onChange={event=>{
    const f = event.target.files[0]
    if(f) send(f)
    event.target.value=''
  }}/><button onClick={()=>el.current.click()}>{label}</button></>
}
export function MediaChoice({sources,value,ext,name,set,upload}) {
  const rows = sources.filter(s=>ext.includes(s.key.split('.').pop()))
  return <div className="oa-pair">
    <Field name={name} value={value} set={k=>set(rows.find(r=>r.key===k))}
      options={[[ '', 'Select a file' ], ...rows.map(r=>[r.key,r.name+' · '+r.key.slice(0,7)])]}/>
    <Upload label={'Add '+name.toLowerCase()} accept={ext.map(k=>'.'+k).join(',')} send={file=>upload(file,set)}/>
  </div>
}
export function Player({video,player,clip,onChange,children}) {
  const [head,setHead] = useState(0)
  const [error,setError] = useState('')
  const bound = useRef(false)
  const start = clip?.start_ms ?? 0
  const end = clip?.end_ms ?? video.duration_ms
  useEffect(()=>{
    const node=player.current
    node.pause()
    bound.current=false
    setError('')
    const seek = ()=>{node.currentTime=start/1000; setHead(start)}
    if(node.readyState) seek()
    else node.addEventListener('loadedmetadata',seek,{once:true})
    return ()=>node.removeEventListener('loadedmetadata',seek)
  },[video.media,clip?.id,player])
  useEffect(()=>{
    const node=player.current
    let frame
    const tick = ()=>{
      if(node.paused) return
      if(bound.current && node.currentTime*1000>=end) {
        node.pause()
        node.currentTime=end/1000
        bound.current=false
        return
      }
      frame=requestAnimationFrame(tick)
    }
    const play=()=>{cancelAnimationFrame(frame); tick()}
    node.addEventListener('play',play)
    play()
    return ()=>{cancelAnimationFrame(frame); node.removeEventListener('play',play)}
  },[player,end,video.media])
  const cue=video.cues.find(t=>t.start_ms<=head && head<t.end_ms)
  return <>
    <video key={video.media} ref={player} playsInline src={asset(video.media)} preload="metadata" controls
      onError={()=>setError('This recording could not be opened. Check the registered MP4.')}
      onTimeUpdate={e=>setHead(Math.round(e.target.currentTime*1000))}/>
    {error && <p role="alert">{error}</p>}
    <div className="oa-caption"><code>{time(head)}</code><span>{cue?.text || '—'}</span></div>
    {clip && <div className="oa-row oa-trim">
      <button className="primary" disabled={start>=end || end>video.duration_ms} onClick={()=>{
        const node=player.current
        node.currentTime=start/1000
        bound.current=true
        node.play().catch(()=>setError('Press play to listen.'))
      }}>Play range</button>
      <button onClick={()=>onChange({start_ms:Math.round(player.current.currentTime*1000)})}>Set in</button>
      <button onClick={()=>onChange({end_ms:Math.round(player.current.currentTime*1000)})}>Set out</button>
      {children}
    </div>}
  </>
}
export function Bounds({row,set}) {
  return <div className="oa-two">{['start_ms','end_ms'].map((field,i)=>
    <Field key={field} name={i?'End (ms)':'Start (ms)'} type="number" min="0" step="1"
      value={row[field]} set={value=>set({[field]:value})}/>)}</div>
}
