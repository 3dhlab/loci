import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import ReaderActions from './ReaderActions'

// Crossfade the excerpt alone. The departing text is decorative, stays out
// of the accessibility tree and never participates in copying or hit testing.
function PassagePreview({ selection }) {
  const last = useRef(selection)
  const [leaving, setLeaving] = useState(null)
  useLayoutEffect(() => {
    const before = last.current
    last.current = selection
    if (before.key === selection.key || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setLeaving(before.text)
    const timer = window.setTimeout(() => setLeaving(null), 170)
    return () => window.clearTimeout(timer)
  }, [selection.key])
  return <div className="reader-excerpt" data-changing={Boolean(leaving)}>
    {leaving && <div key={selection.key} className="reader-excerpt-old" aria-hidden="true">{leaving}</div>}
    <div key={'text-' + selection.key} className="reader-passage-preview" aria-label="Passage preview">
      {selection.text || 'This passage has no published transcript.'}
    </div>
  </div>
}

// The same selection is used by the compact summary and the complete reader.
export default function PinnedPassage({ selection, formatClock, citationTools, active = true, onTranscript, pinned, playing, onTogglePin, onReadingChange, onSelectRelated, floating = false, onHeight }) {
  const dialog = useRef(null)
  const bar = useRef(null)
  const reminder = useRef(null)
  const restoreFocus = useRef(true)
  const [reminderPhase, setReminderPhase] = useState('hidden')
  const showReminder = reminderPhase !== 'hidden' && Boolean(selection)
  const returnToReminder = useRef(false)
  const [reading, setReading] = useState(false)
  const opener = useRef(null)
  useEffect(() => {
    if (!floating || !selection) {
      setReminderPhase('hidden')
      return
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => {
      if (!bar.current || document.querySelector('dialog:modal')) {
        setReminderPhase('hidden')
        return
      }
      const bottom = bar.current.getBoundingClientRect().bottom
      setReminderPhase(phase => {
        if (bottom < -2) return 'visible'
        if (bottom < 0) return phase
        return phase === 'hidden' || motion.matches ? 'hidden' : 'leaving'
      })
    }
    const observer = new MutationObserver(update)
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    const resize = new ResizeObserver(update)
    resize.observe(bar.current)
    motion.addEventListener('change', update)
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    update()
    return () => {
      resize.disconnect()
      observer.disconnect()
      motion.removeEventListener('change', update)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [floating, selection?.key])
  useEffect(() => {
    if (reminderPhase !== 'leaving') return
    // Keep bottom clearance until the fade ends. Cancel on scroll reversal.
    const timer = window.setTimeout(() => setReminderPhase('hidden'), 190)
    return () => window.clearTimeout(timer)
  }, [reminderPhase])
  useEffect(() => {
    if (reminderPhase === 'visible' && returnToReminder.current && !reading) {
      returnToReminder.current = false
      reminder.current?.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [reminderPhase, reading])
  useEffect(() => {
    if (!onHeight) return
    if (!showReminder || !reminder.current) { onHeight(0); return }
    const observer = new ResizeObserver(() => onHeight(reminder.current?.getBoundingClientRect().height || 0))
    observer.observe(reminder.current)
    return () => { observer.disconnect(); onHeight(0) }
  }, [onHeight, showReminder])
  function read(event) {
    restoreFocus.current = true
    opener.current = event.currentTarget
    onReadingChange(true)
    setReading(true)
    dialog.current.showModal()
  }
  function close() {
    dialog.current.close()
    setReading(false)
    onReadingChange(false)
    if (!restoreFocus.current || !selection) return
    if (!opener.current?.isConnected && floating && bar.current?.getBoundingClientRect().bottom < -2) {
      returnToReminder.current = true
    } else {
      const control = opener.current?.isConnected ? opener.current : bar.current?.querySelector('.reader-read')
      control?.focus({ preventScroll: true })
    }
  }
  const choices = selection?.relatedChoices || []
  const choiceIndex = choices.findIndex(choice => (choice.key && choice.key === selection?.key) ||
    (selection?.clipId ? choice.id === selection.clipId : choice.startMs === selection?.startMs && choice.endMs === selection?.endMs))
  const readLabel = 'Read full passage'
  const readButton = <button className="reader-read" type="button" onClick={read}>{readLabel}</button>
  const actions = active && citationTools && <ReaderActions
    {...citationTools} selection={selection} pinned={pinned}
    onTranscript={onTranscript && (() => {
      restoreFocus.current = false
      if (dialog.current.open) close()
      onTranscript()
    })}
  />
  const compactAttribution = selection?.participantPairs?.length ? selection.participantPairs.map(pair => `${pair.name} · ${pair.date || 'Date unavailable'}`).join('; ') : selection?.attribution
  const status = pinned ? 'Pinned' : reading ? 'Reading' : playing ? 'Now playing' : 'Selected'
  const pinButton = <button className="reader-pin-toggle" type="button"
    title={pinned ? 'Return to the current passage' : 'Keep this passage as playback advances'}
    onClick={() => {
      if (pinned && dialog.current.open) close()
      onTogglePin()
    }}>
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"
      fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d="M14 3l7 7-2 2-2-1-4 4v4l-8-8h4l4-4-1-2zM9 15l-6 6"/>
    </svg>{pinned ? 'Unpin' : 'Pin'}
  </button>
  const metadata = selection ? <><strong aria-live="polite" aria-atomic="true">{selection.title}</strong><span>{status} · {formatClock(selection.startMs)}–{formatClock(selection.endMs)} · Timeline: {compactAttribution}</span></> : null
  return <>
    <section ref={bar} className={`reader-selection${floating ? ' reader-inline-passage' : ''}`} aria-label="Selected passage">
      {selection ? <>
        <div className="reader-selection-meta"><div>{metadata}{readButton}</div>{pinButton}</div>
        <PassagePreview selection={selection} />
        {!reading && actions}
      </> : <><div className="reader-no-pin"><strong>No passage selected</strong>
        <p>Choose an annotation, clip or transcript line to read a passage.</p>
        {citationTools && <span>Playback · {citationTools.record.momentTitle} · {citationTools.record.timeLabel}</span>}</div>{actions}</>}
    </section>
    {showReminder ? (
      <aside ref={reminder} className="reader-reminder" aria-label={pinned ? "Pinned passage reminder" : "Passage reminder"}
        data-phase={reminderPhase} {...(reminderPhase === 'leaving' ? { inert: '' } : {})}>
        <span className="reader-reminder-info">
          <strong title={selection.title}>{pinned ? "Pinned · " : ""}{selection.title}</strong>
          <span>{formatClock(selection.startMs)}–{formatClock(selection.endMs)}</span>
        </span>
        <button type="button" onClick={read} aria-haspopup="dialog">
          <span>Read passage<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="m4 10 4-4 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg></span>
        </button>
      </aside>
    ) : null}
    <dialog ref={dialog} className="reader-dialog reader-passage" aria-label="Full recorded passage"
      onCancel={event => { if (event.target === event.currentTarget) { event.preventDefault(); close() } }}
      onClose={event => { if (reading && event.target === event.currentTarget && !event.target.open) close() }}>
      <header><h2>Recorded passage</h2><button type="button" autoFocus onClick={close}>Close</button></header>
      {selection ? <div className="reader-dialog-body"><div className="reader-full-meta">{metadata}{pinButton}</div>
        <blockquote tabIndex={0}>{selection.text || 'This passage has no published transcript.'}</blockquote>
        <section className="reader-citation-tools" aria-label="Passage citation and navigation">
          {reading && actions}
          {selection.provenance?.qualification ? <p>{selection.provenance.qualification}</p> : null}
          {selection.relatedChoices?.length && onSelectRelated ? <label>Recorded interpretations of this part<select aria-label="Recorded interpretations of this part" value={choiceIndex >= 0 ? (choices[choiceIndex].key || choices[choiceIndex].id) : ''} onChange={event => onSelectRelated(event.target.value)}>{choiceIndex < 0 ? <option value="">Choose passage</option> : null}{choices.map((choice, index) => <option key={choice.key || choice.id} value={choice.key || choice.id}>Clip {index + 1} · {choice.title} · {formatClock(choice.startMs)}–{formatClock(choice.endMs)}{choice.participantPairs?.length ? ` · ${choice.participantPairs.map(pair => `${pair.name} · ${pair.date || 'Date unavailable'}`).join('; ')}` : ''}</option>)}</select></label> : null}
        </section></div> : <p>No passage selected.</p>}
    </dialog>
  </>
}
