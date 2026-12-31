import { useEffect, useRef, useState } from 'react'
import type { View } from './api'

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Splits an answer so the quoted parts can be highlighted. */
function highlight(answer: string, quotes: string[]) {
  const patterns = quotes
    .map((q) => q.trim().replace(/^[\s.,"']+|[\s.,"']+$/g, ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((q) => q.split(/\s+/).map((w) => escape(w).replace(/['’]/g, "['’]").replace(/["“”]/g, '["“”]')).join('\\s+'))
  if (!patterns.length) return answer
  return answer.split(new RegExp(`(${patterns.join('|')})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

function Embers({ score }: { score: number }) {
  return (
    <span className="embers" role="img" aria-label={`${score} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= score ? 'lit' : ''} style={{ animationDelay: `${n * 110}ms` }} />)}
    </span>
  )
}

type Props = { view: View; busy: boolean; error: string; onDecide: (d: 'approved' | 'rejected', note: string) => void; onRestart: () => void }

export default function Report({ view, busy, error, onDecide, onRestart }: Props) {
  const [open, setOpen] = useState(0)
  const [note, setNote] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus({ preventScroll: true }), [])
  const results = view.results!
  const r = results[open]
  const decided = view.decision

  return (
    <main className="report">
      <header>
        <h1 ref={title} tabIndex={-1}>{view.role} interview</h1>
        <p className="lead">The average score is {view.average!.toFixed(1)} out of 5. Choose a skill to see the words behind its score.</p>
      </header>

      <section className="evidence" aria-label="Scores and evidence">
        <div className="skills">
          {results.map((x, i) => (
            <button key={x.skill} aria-pressed={i === open} onClick={() => setOpen(i)}>
              <span>{x.skill}</span>
              <Embers score={x.score} />
            </button>
          ))}
        </div>
        <div className="transcript" key={open} aria-live="polite">
          <p className="reason">{r.reason}</p>
          {r.turns.map((t, i) => (
            <div key={i} className="turn">
              <p className="q">{t.question}</p>
              <p className="a">{highlight(t.answer, r.quotes)}</p>
            </div>
          ))}
          {r.quotes.length === 0 && <p className="hint">EmberAI found no usable quote for this score, so check it yourself.</p>}
          {r.dropped_quotes > 0 && <p className="hint">{r.dropped_quotes} {r.dropped_quotes === 1 ? 'quote was' : 'quotes were'} removed for not matching the answer.</p>}
        </div>
      </section>

      <section className="summary" aria-label="Summary">
        <div><h2>Strengths</h2><p>{view.summary!.strengths}</p></div>
        <div><h2>Gaps</h2><p>{view.summary!.gaps}</p></div>
        <div><h2>Ask next</h2><p>{view.summary!.ask_next}</p></div>
      </section>

      <section className="decision" aria-label="Your decision" aria-live="polite">
        {decided ? (
          <>
            <h2>You {decided.decision} this report</h2>
            {decided.note && <p>Your note: {decided.note}</p>}
            <button className="primary" onClick={onRestart}>Start another interview</button>
          </>
        ) : (
          <>
            <h2>Do you agree with this report?</h2>
            <p>EmberAI doesn't decide. Approve the report if the evidence supports the scores, or reject it if it doesn't.</p>
            <label htmlFor="note">Note (optional)</label>
            <textarea id="note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => onDecide('approved', note)}>Approve report</button>
              <button disabled={busy} onClick={() => onDecide('rejected', note)}>Reject report</button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
