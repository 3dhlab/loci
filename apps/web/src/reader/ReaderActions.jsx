import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatReaderCitation } from './readerCitation.js'

function SymbolIcon({ name }) {
  const icons = {
    transcript: <path d="M8 5h13M8 12h13M8 19h8M3 5h.5M3 12h.5M3 19h.5" />,
    link: <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />,
    cite: <path fill="currentColor" stroke="none" d="M3 6h8v7q0 6-7 7v-3q3-.6 3-4H3zm11 0h8v7q0 6-7 7v-3q3-.6 3-4h-4z" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1"/></>,
    done: <path d="m4 12 5 5L20 6" />,
  }
  return <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

// Keep the same actions in the active reading surface, including an enlarged model.
export default function ReaderActions({ record, formats, format, setFormat, onTranscript, onDialogChange, selection, pinned }) {
  const [snapshot, setSnapshot] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const generation = useRef(0)
  const dialog = useRef(null)
  const opener = useRef(null)
  const preview = useRef(null)
  const manual = useRef(null)
  const formatted = snapshot ? formatReaderCitation(format, snapshot) : ''
  const scope = selection ? 'passage' : 'playback'
  const linked = Boolean(feedback && !feedback.citation && !feedback.manual)
  const clear = () => { generation.current++; setFeedback(null) }
  // Keep the same buttons mounted for keyboard users. Only the previous
  // passage's clipboard result expires when playback changes the target.
  useLayoutEffect(() => {
    setFeedback(null)
    return () => { generation.current++ }
  }, [selection?.key])
  useLayoutEffect(() => {
    if (!snapshot) return
    const node = dialog.current
    if (!node.open) node.showModal()
    // Fit short references to their text and let long URLs wrap on phones.
    // The CSS ceiling keeps the actions reachable in a short viewport.
    const field = preview.current
    let width = 0
    const resize = () => {
      if (!field.clientWidth || width === field.clientWidth) return
      width = field.clientWidth
      field.style.height = '0px'
      field.style.height = (field.scrollHeight + 2) + 'px'
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(field.parentElement)
    return () => observer.disconnect()
  }, [snapshot, format])
  useEffect(() => {
    if (!feedback) return
    if (feedback.manual) {
      const field = feedback.citation ? preview.current : manual.current
      field?.focus()
      field?.select()
      if (field) field.scrollTop = 0
      return
    }
    const timer = setTimeout(() => setFeedback(null), 2500)
    return () => clearTimeout(timer)
  }, [feedback])
  // The native close event can arrive a frame after the dialog disappeared.
  // Release the citation during the dismiss action so the next click can follow.
  function closeCitation() {
    dialog.current?.close()
    clear()
    onDialogChange(false)
    setSnapshot(null)
    opener.current?.focus({ preventScroll: true })
  }
  async function copy(value, citation) {
    const request = ++generation.current
    try {
      await navigator.clipboard.writeText(value)
      if (generation.current === request) setFeedback({ citation, message: citation ? 'Citation copied.' : 'Link copied.' })
    } catch {
      if (generation.current === request) setFeedback({ citation, manual: value, message: 'Copy the selected text manually.' })
    }
  }
  return <>
    <div className="reader-actions" role="group" aria-label={pinned ? 'Pinned passage actions' : selection ? 'Passage actions' : 'Playback actions'}>
      {onTranscript && <button type="button" onClick={onTranscript}><SymbolIcon name="transcript"/>Transcript</button>}
      <button type="button" disabled={!record.canonicalUrl} aria-label="Copy link" title={'Copy link to this ' + scope}
        onClick={() => copy(record.canonicalUrl, false)}>
        <SymbolIcon name={linked ? 'done' : 'link'}/><span className="reader-link-label">
          <span style={{ visibility: linked ? 'hidden' : 'visible' }}>Copy link</span>
          {linked && <span>Copied</span>}
        </span>
      </button>
      <button type="button" className="reader-cite" ref={opener} aria-haspopup="dialog" title={'Cite this ' + scope}
        onClick={() => { clear(); onDialogChange(true, selection); setSnapshot(record) }}><SymbolIcon name="cite"/>Cite</button>
    </div>
    {feedback && !feedback.citation && <div className={linked ? 'reader-link-success' : 'reader-copy-status'}>
      <p role="status">{feedback.message}</p>
      {feedback.manual && <textarea ref={manual} aria-label="Copy link manually" value={feedback.manual} readOnly />}
    </div>}
    {snapshot && <dialog className="reader-citation" ref={dialog} aria-label={'Cite ' + scope}
      onCancel={event => { event.preventDefault(); closeCitation() }}
      onClose={event => { if (event.target === dialog.current && !event.target.open) closeCitation() }}
      onClick={e => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeCitation()
      }}>
      <div className="reader-citation-head">
        <div><h2>Cite {scope}</h2><p>{snapshot.objectTitle} <span className="reader-citation-time">· {snapshot.timeLabel}</span>{snapshot.note && <span className="reader-credit-note"> · {snapshot.note}</span>}</p></div>
        <button type="button" aria-label="Close citation dialog" onClick={closeCitation}><SymbolIcon name="close"/></button>
      </div>
      <div className="reader-citation-body">
        {import.meta.env.VITE_LOCAL_AUTHORING === '1' && (
          <p>This link opens a private revision in your local workspace. Use a published record for a public citation.</p>
        )}
        <div className="reader-formats" role="radiogroup" aria-label="Citation format">
          {formats.map(option => <label key={option.id}>
            <input type="radio" name="citation-format" checked={format === option.id}
              onChange={() => { clear(); setFormat(option.id) }} />
            <span>{option.label}</span>
          </label>)}
        </div>
        <textarea key={format} className="reader-citation-text" ref={preview} readOnly value={formatted}
          aria-label={formats.find(option => option.id === format)?.label + ' citation text'} />
        <details className="reader-citation-details">
          <summary>Citation details</summary>
          <dl>
            {[
              ['Passage', snapshot.momentTitle], ['Speaker', snapshot.speakerDetail],
              ['Recorded', snapshot.recordedDate || 'Unavailable'], ['Collection', snapshot.collectionName],
              ['Accessed', snapshot.accessDate], ['Link', snapshot.canonicalUrl &&
                <a className="evidence-citation-link" href={snapshot.canonicalUrl} target="_blank" rel="noreferrer">{snapshot.canonicalUrl}</a>],
            ].map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        </details>
      </div>
      <div className="reader-citation-foot">
        <span role="status">{feedback?.citation ? feedback.message : ''}</span>
        <button type="button" className="reader-copy-citation" onClick={() => copy(formatted, true)}>
          <SymbolIcon name={feedback?.citation && !feedback.manual ? 'done' : 'copy'}/>Copy citation
        </button>
      </div>
    </dialog>}
  </>
}
