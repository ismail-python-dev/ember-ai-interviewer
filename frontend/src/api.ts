export type Turn = { question: string; answer: string }
export type Result = { skill: string; score: number; reason: string; quotes: string[]; dropped_quotes: number; turns: Turn[] }
export type View = {
  waiting: 'answer' | 'review' | 'done'
  role: string
  index: number
  skills: string[]
  question: string
  note: string
  results?: Result[]
  summary?: { strengths: string; gaps: string; ask_next: string }
  average?: number
  decision?: { decision: 'approved' | 'rejected'; note: string } | null
}
export type Config = { live: boolean; tracing: boolean; sampleJob: string; sampleAnswers: string[] }

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const MIN_STEP_MS = 850 // keeps very fast steps on screen long enough to see

export async function getConfig(): Promise<Config> {
  const res = await fetch('/api/config')
  if (!res.ok) throw new Error()
  return res.json()
}

/** Sends one action, reports each graph step as it runs, and resolves with the new state. */
export async function send(path: string, body: unknown, onId: (id: string) => void, onStep: (step: string) => void): Promise<View> {
  let res: Response
  try {
    res = await fetch('/api/interviews' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error("Can't reach the server. Check that the backend is running, then try again.")
  }
  if (!res.ok || !res.body) {
    const detail = (await res.json().catch(() => null))?.detail
    throw new Error(typeof detail === 'string' ? detail : 'The server refused that request. Check the length of your text.')
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let shownAt = 0
  let view: View | null = null
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.type === 'id') onId(event.id)
      if (event.type === 'error') throw new Error(event.message)
      if (event.type === 'step' || event.type === 'state') await wait(Math.max(0, shownAt + MIN_STEP_MS - Date.now()))
      if (event.type === 'step') {
        onStep(event.step)
        shownAt = Date.now()
      }
      if (event.type === 'state') view = event
    }
  }
  if (!view) throw new Error('The connection dropped. Your answers are saved, so you can try again.')
  return view
}
