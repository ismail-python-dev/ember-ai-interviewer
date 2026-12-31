import { useEffect, useRef, useState } from 'react'
import { getConfig, send, type Config, type View } from './api'
import { createSparks, type Mood, type Sparks } from './sparks'
import Path from './Path'
import Report from './Report'

const THINKING: Record<string, string> = {
  read_job: 'Reading the job',
  ask: 'Choosing the next question',
  check: 'Checking your answer',
  follow_up: 'Asking for more detail',
  score: 'Scoring against the rubric',
  report: 'Writing the report',
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const sparks = useRef<Sparks | null>(null)
  const id = useRef('')
  const box = useRef<HTMLTextAreaElement>(null)
  const jobBox = useRef<HTMLTextAreaElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const [config, setConfig] = useState<Config | null>(null)
  const [offline, setOffline] = useState(false)
  const [view, setView] = useState<View | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('read_job')
  const [error, setError] = useState('')
  const [canRetry, setCanRetry] = useState(false)
  const [sample, setSample] = useState(false)
  const [answered, setAnswered] = useState(0)
  const [job, setJob] = useState('')
  const [text, setText] = useState('')

  useEffect(() => {
    getConfig().then(setConfig, () => setOffline(true))
    try {
      sparks.current = createSparks(canvas.current!)
    } catch {
      document.body.classList.add('plain') // the page still works without the sparks
    }
    return () => sparks.current?.destroy()
  }, [])

  const reviewing = view && view.waiting !== 'answer'
  const mood: Mood = busy && !reviewing ? 'thinking' : reviewing ? 'resting' : view ? 'asking' : 'idle'

  useEffect(() => {
    sparks.current?.set(mood)
    if (mood !== 'asking') return
    box.current?.focus({ preventScroll: true })
    const calm = setTimeout(() => sparks.current?.set('listening'), 2600)
    return () => clearTimeout(calm)
  }, [mood, view?.question])

  // the landing headline and every question are built out of sparks
  const forging = !busy && !reviewing && !error
  useEffect(() => {
    if (!forging) return
    let live = true
    document.fonts.ready.then(() => live && sparks.current?.form(heading.current))
    return () => { live = false }
  }, [forging, view?.question])

  async function act(path: string, body: unknown, after?: () => void) {
    setBusy(true)
    setError('')
    setCanRetry(false)
    let accepted = path.endsWith('/retry')
    try {
      const next = await send(path, body, (x) => { id.current = x; accepted = true; after?.() }, setStep)
      setView(next)
      setStep(next.waiting === 'answer' ? 'listen' : 'review')
      if (next.waiting !== 'answer') scrollTo(0, 0)
    } catch (e) {
      setError((e as Error).message)
      setCanRetry(accepted) // the server saved our input, so resume instead of sending it twice
    } finally {
      setBusy(false)
    }
  }

  const start = (isSample: boolean) => {
    if (!isSample) sparks.current?.burst(jobBox.current)
    setSample(isSample)
    setAnswered(0)
    setText(isSample ? config!.sampleAnswers[0] : '')
    setStep('read_job')
    act('', { sample: isSample, job })
  }
  const answer = () => {
    sparks.current?.burst(box.current)
    act(`/${id.current}/answer`, { answer: text }, () => {
      const n = answered + 1
      setAnswered(n)
      setText(sample ? (config!.sampleAnswers[n] ?? '') : '')
    })
  }
  const restart = () => {
    setView(null)
    setError('')
    setCanRetry(false)
    id.current = ''
    scrollTo(0, 0)
  }

  const stalled = !busy && canRetry && error

  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="brand">
        <button onClick={restart} disabled={busy}>EmberAI</button>
        {sample && (view || busy) && <span>Sample interview<em>, with answers and scores written in advance</em></span>}
      </div>

      {busy && !reviewing ? (
        <main className="thinking"><p role="status" key={step}>{THINKING[step] ?? 'Thinking'}</p></main>
      ) : stalled && !reviewing ? (
        <main className="room">
          <h1 className="question">EmberAI lost its train of thought</h1>
          <p className="error" role="alert">{error}</p>
          <div className="actions">
            <button className="primary" onClick={() => act(`/${id.current}/retry`, {})}>Try again</button>
            <button onClick={restart}>Start over</button>
          </div>
        </main>
      ) : reviewing ? (
        <Report view={view} busy={busy} error={error} onRestart={restart}
          onDecide={(decision, note) => act(`/${id.current}/decision`, { decision, note })} />
      ) : view ? (
        <main className="room">
          <p className="where">Skill {view.index + 1} of {view.skills.length}: {view.skills[view.index]}</p>
          {view.note && <p className="note">{view.note}</p>}
          <h1 className="question forged" key={view.question} ref={heading}>{view.question}</h1>
          <form onSubmit={(e) => { e.preventDefault(); answer() }}>
            <label htmlFor="answer">{sample ? 'Sample answer' : 'Your answer'}</label>
            <textarea id="answer" ref={box} rows={5} maxLength={4000} value={text} readOnly={sample}
              onChange={(e) => { setText(e.target.value); sparks.current?.stir() }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) answer() }} />
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions">
              <button className="primary" disabled={!text.trim()}>Send answer</button>
              {!sample && <span className="hint">Ctrl + Enter also sends</span>}
            </div>
          </form>
        </main>
      ) : (
        <main className="setup">
          <h1 className="forged" ref={heading}>The interviewer that shows its reasons</h1>
          <p className="lead">Paste a job description. EmberAI asks about the three skills that matter most and backs each score with the candidate's own words. A person makes the final call.</p>
          <form onSubmit={(e) => { e.preventDefault(); start(false) }}>
            <label htmlFor="job">Job description</label>
            <textarea id="job" ref={jobBox} rows={5} maxLength={8000} value={job} disabled={!config?.live}
              placeholder={config && !config.live ? 'Live interviews need a Gemini key in backend/.env' : ''}
              onChange={(e) => { setJob(e.target.value); sparks.current?.stir() }} />
            {(error || offline) && <p className="error" role="alert">{error || "Can't reach the server. Start the backend, then reload this page."}</p>}
            <div className="actions">
              {config?.live && <button className="primary" disabled={job.trim().length < 40}>Start interview</button>}
              <button type="button" className={config?.live ? '' : 'primary'} disabled={!config} onClick={() => start(true)}>Play the sample</button>
            </div>
            {config?.live && <p className="hint">Don't paste anything private. Google may use free-tier text to improve its products.</p>}
          </form>
        </main>
      )}

      {(view || busy) && !reviewing && <footer><Path step={stalled ? 'check' : step} looped={answered > 0} /></footer>}
    </>
  )
}
