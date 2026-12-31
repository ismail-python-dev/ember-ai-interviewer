/** A drawing of the real graph in backend/agent.py. The lit part is the step running now. */
const STEPS = [
  { id: 'read_job', label: 'Read job', x: 50 },
  { id: 'ask', label: 'Ask', x: 210 },
  { id: 'listen', label: 'Listen', x: 360 },
  { id: 'check', label: 'Check', x: 510 },
  { id: 'score', label: 'Score', x: 660 },
  { id: 'report', label: 'Report', x: 810 },
  { id: 'review', label: 'Human review', x: 940 },
]

export default function Path({ step, looped }: { step: string; looped: boolean }) {
  const at = STEPS.findIndex((s) => s.id === (step === 'follow_up' ? 'check' : step))
  return (
    <svg className="path" viewBox="0 0 1000 92" role="img" aria-label={`Interview step: ${step.replace('_', ' ')}`}>
      <line x1="50" x2="940" y1="58" y2="58" className="track" />
      {at > 0 && <line x1="50" x2={STEPS[at].x} y1="58" y2="58" className="track done" />}
      <path d="M510 50 C500 24 370 24 360 50" className={step === 'follow_up' ? 'loop on' : 'loop'} />
      <text x="435" y="24" className={step === 'follow_up' ? 'on' : ''}>Follow up</text>
      <path d="M660 50 C640 -8 230 -8 210 50" className={step === 'ask' && looped ? 'loop on' : 'loop'} />
      <text x="590" y="10" className={step === 'ask' && looped ? 'on' : ''}>Next skill</text>
      {STEPS.map((s, i) => (
        <g key={s.id} className={i === at ? 'on' : i < at ? 'past' : ''}>
          <circle cx={s.x} cy="58" r="13" className="halo" />
          <circle cx={s.x} cy="58" r="5" className="dot" />
          <text x={s.x} y="86">{s.label}</text>
        </g>
      ))}
    </svg>
  )
}
