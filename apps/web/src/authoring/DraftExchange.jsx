import { useState } from 'react'
import { createPlan, exportDraft } from './annotationDraft.js'
import './draft.css'

export default function DraftExchange({ edit, model, videos, load }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const [message, setMessage] = useState('')
  function review() {
    setError('')
    setMessage('')
    setPreview(null)
    try {
      setPreview(createPlan(JSON.parse(text), { model, videos }).body)
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Check the JSON syntax.' : e.message)
    }
  }
  function useDraft() {
    try {
      const body = createPlan(JSON.parse(text), { model, videos }).body
      load(body)
      setPreview(null)
      setMessage('Loaded as a new annotation. Check the point and clips before saving.')
    } catch (e) {
      setError(e.message)
    }
  }
  function download() {
    setError('')
    setMessage('')
    try {
      const json = JSON.stringify(exportDraft(edit, model, videos), null, 2)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([json + '\n'], { type: 'application/json' }))
      link.download = 'annotation.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      setMessage('Draft exported. Keep the file with your private project.')
    } catch (e) {
      setError(e.message)
    }
  }
  return <details className="annotation-exchange">
    <summary>Exchange a draft</summary>
    <p>Export the point and clip sequence for a collaborator or an agent. The file includes project identifiers and review notes.</p>
    <button type="button" onClick={download}>Export draft</button>
    <label>Draft JSON
      <textarea rows={4} spellCheck={false} value={text} placeholder="Paste an annotation draft"
        onChange={event => { setText(event.target.value); setPreview(null); setError(''); setMessage('') }} />
    </label>
    <button type="button" className="ghost" onClick={review} disabled={!text.trim()}>Check draft</button>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {preview && <div className="annotation-plan">
      <strong>{preview.title}</strong>
      <p>{preview.description}</p>
      <ol>{preview.playlist.map((row, i) => <li key={i}>
        {row.label} · {videos.find(v => v.id === row.video_id)?.title} · {row.start_ms}–{row.end_ms} ms
        {row.speaker_label && ' · ' + row.speaker_label}{row.caption_language && ' · ' + row.caption_language}
      </li>)}</ol>
      <p>Loading replaces the unsaved form. Export any work you want to keep first. Existing saved annotations stay intact.</p>
      <button type="button" onClick={useDraft}>Load as new annotation</button>
    </div>}
  </details>
}
