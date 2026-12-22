import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import './ModelLoadStage.css'

// One binary request per attempt. The same bytes, including any embedded
// texture, pass to the scene loader through a short-lived object URL.
const idleLimit = 30000

class StageBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onFailure() }
  render() { return this.state.failed ? null : this.props.children }
}

function ObjectMark() {
  return <svg className="model-load-mark" viewBox="0 0 88 76" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeLinejoin="round" strokeWidth="1.7" strokeLinecap="round">
      <path d="M44 5 71 20 44 35 17 20Z" fill="currentColor" fillOpacity=".06" />
      <path d="M17 20v31l27 16V35L17 20Z" fill="currentColor" fillOpacity=".12" />
      <path d="M71 20v31L44 67V35l27-15Z" fill="currentColor" fillOpacity=".22" />
      <path d="M44 5v31m0 0L17 51m27-15 27 15" strokeDasharray="2 4" opacity=".5" />
      <path d="M11 47c-17 10-5 20 23 23m43-23c16 9 7 18-14 22m3-5-5 5 7 3" />
    </g>
  </svg>
}

export default function ModelLoadStage({ url, active, deferred, onRequest, highRisk, objectName, children }) {
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState(deferred ? 'idle' : 'loading')
  const [progress, setProgress] = useState(null)
  const [source, setSource] = useState('')
  const region = useRef(null)
  const button = useRef(null)
  const busy = phase === 'loading' || phase === 'preparing'
  const ready = phase === 'ready'
  const failed = phase === 'failed'
  const fail = useCallback(() => setPhase('failed'), [])
  const onRendered = useCallback((drawn) => {
    setPhase(value => value === 'failed' ? value : (drawn ? 'ready' : 'preparing'))
  }, [])

  useEffect(() => {
    if (!active) setPhase(deferred ? 'idle' : 'loading')
  }, [active, deferred])

  useEffect(() => {
    if (!active) return
    let disposed = false
    let localUrl
    let timer
    const xhr = new XMLHttpRequest()
    function failedRequest() {
      clearTimeout(timer)
      if (!disposed) fail()
    }
    function guard() {
      clearTimeout(timer)
      timer = window.setTimeout(() => { xhr.abort(); failedRequest() }, idleLimit)
    }
    xhr.open('GET', url)
    xhr.responseType = 'blob'
    xhr.onprogress = event => {
      if (disposed) return
      guard()
      if (event.lengthComputable && event.total > 0 && event.loaded < event.total) {
        setProgress(Math.floor(100 * event.loaded / event.total))
      }
    }
    xhr.onerror = failedRequest
    xhr.onload = async () => {
      clearTimeout(timer)
      if (disposed) return
      if (xhr.status !== 200 || !(xhr.response?.size >= 12)) return failedRequest()
      setPhase('preparing')
      try {
        const header = new DataView(await xhr.response.slice(0, 12).arrayBuffer())
        if (disposed) return
        if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 ||
            header.getUint32(8, true) !== xhr.response.size) return failedRequest()
        localUrl = URL.createObjectURL(xhr.response)
        setSource(localUrl)
      } catch { failedRequest() }
    }
    // StrictMode can dispose a mount before it commits. Cancel that request.
    queueMicrotask(() => {
      if (disposed) return
      setProgress(null)
      setPhase('loading')
      guard()
      xhr.send()
    })
    return () => {
      disposed = true
      clearTimeout(timer)
      xhr.abort()
      if (localUrl) URL.revokeObjectURL(localUrl)
    }
  }, [url, active, attempt, fail])

  useEffect(() => {
    if (phase !== 'preparing') return
    const timeout = window.setTimeout(fail, idleLimit)
    return () => clearTimeout(timeout)
  }, [phase, fail])

  useLayoutEffect(() => {
    if (ready && document.activeElement === button.current) region.current?.focus({ preventScroll: true })
  }, [ready])

  const label = failed ? 'Try again' : phase === 'idle' ? 'Load 3D model'
    : phase === 'loading' ? 'Loading 3D' : 'Preparing view'
  const hint = failed ? 'The model couldn’t load. You can still watch the clips.'
    : phase === 'preparing' || ready ? 'Preparing the model and controls.'
    : phase === 'loading' ? 'The clips are available while the model loads.'
    : highRisk ? 'Large model. Loading may be slow on this device. You can still watch the clips.' : 'Rotate the object and select its annotations.'

  function activate() {
    if (busy || ready) return
    setProgress(null)
    setPhase('loading')
    if (failed) {
      setSource('')
      setAttempt(n => n + 1)
    } else onRequest()
  }

  return (
    <div ref={region} className="model-load-stage" role="group" tabIndex={-1}
      aria-label={`${objectName || "Object"} 3D view`} data-phase={phase}>
      <span role="status" aria-live="polite" aria-atomic="true" className="model-load-announce">
        {ready ? 'Interactive 3D view available.' : failed ? '3D loading failed. Try again.' : label}
      </span>
      <div className="model-load-scene" aria-busy={busy} {...(!ready ? { inert: '' } : {})}>
        {source && !failed && <StageBoundary key={attempt} onFailure={fail}>
          <Suspense fallback={null}>{children(source, onRendered, fail)}</Suspense>
        </StageBoundary>}
      </div>
      <div className="model-load-cover" aria-hidden={ready}>
        <ObjectMark />
        <button ref={button} type="button" className="model-load-action"
          onClick={activate} aria-disabled={busy} tabIndex={ready ? -1 : 0}
          aria-describedby="model-load-detail">
          {phase === 'loading' && progress !== null && <span className="model-load-fill" style={{ width: progress + '%' }} />}
          {busy && <span className="model-load-spinner" aria-hidden="true" />}
          <span>{label}{phase === 'loading' && progress !== null ? ' · ' + progress + '%' : ''}</span>
        </button>
        <span className="model-load-detail" id="model-load-detail">{hint}</span>
      </div>
    </div>
  )
}
