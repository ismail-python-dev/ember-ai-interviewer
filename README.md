# EmberAI

An AI interviewer that shows the evidence behind every score and leaves the decision to a person.
Built with LangGraph, LangChain, LangSmith, Gemini, FastAPI, React and Three.js.

![An answer breaking into sparks and being sorted into five lines while EmberAI thinks](docs/thinking.png)

![The report, with the words behind a score highlighted](docs/report.png)

## What it does

1. Reads a job description and picks three skills to test.
2. Asks one question per skill. If the answer is vague, it asks one follow-up.
3. Scores each answer from 1 to 5 against a fixed rubric, with quotes from the answer as evidence.
4. Writes a report, then stops until a human approves or rejects it.

## How it works

```mermaid
graph LR
  read_job --> ask --> listen
  listen --> check
  listen -- already followed up --> score
  check -- vague --> follow_up --> listen
  check -- clear --> score
  score -- next skill --> ask
  score -- finished --> report --> review
```

| File | Job |
|---|---|
| `backend/agent.py` | The LangGraph graph: what happens next |
| `backend/brain.py` | Prompts, rubric and the Gemini calls through LangChain |
| `backend/main.py` | FastAPI server that streams each step to the browser |
| `frontend/src/sparks.ts` | The particle effects (Three.js shaders) |

## Design choices

- **Quotes are checked in code.** Models can invent evidence, so any quote that isn't in the answer is removed and the reviewer is told.
- **The average is calculated in code**, not by the model.
- **A person decides.** The graph pauses with `interrupt()`, and the model is told not to recommend hiring or rejecting.
- **Failures don't lose answers.** Each step is checkpointed, so a failed API call resumes from the last step.
- **Candidate text is treated as data.** The prompt tells the model to ignore instructions inside an answer.

## Run it

Needs Python 3.11+ and Node 22+. On Windows, run `./start.ps1`, then open http://127.0.0.1:8000.

The sample interview needs no keys. Its answers and scores are written in advance, but it runs through the real graph.
For live interviews, add your own keys as shown below.

### Get your own keys

1. **Gemini (required for live interviews).** Open [Google AI Studio](https://aistudio.google.com/apikey) and sign in with a Google account. New users may already have a key there. If not, click **Create API key**. Copy the key.
2. **LangSmith (optional, records each step so you can inspect it).** Create a free account at [smith.langchain.com](https://smith.langchain.com), open **Settings > API Keys** and click **Create API Key**. Copy it straight away, because it is shown only once.
3. Copy `backend/.env.example` to `backend/.env` and fill in these lines. Leave the LangSmith one empty if you skipped it.

   ```
   GOOGLE_API_KEY=your-gemini-key
   LANGSMITH_API_KEY=your-langsmith-key
   ```

4. Restart the app. You can now paste a job description and start a live interview.

If your LangSmith account is outside the default US region, also set `LANGSMITH_ENDPOINT`. Example addresses are in `backend/.env.example`.
A new Gemini key can take about a minute to start working. Usage limits depend on your own accounts.
Keep `backend/.env` private. Git already ignores it.

Tests: `cd backend`, `pip install -r requirements-dev.txt`, then `python -m pytest`.

## Host it

`render.yaml` and `Dockerfile` are set up for Render's free plan. Create a Blueprint from this repository and enter the keys when asked.
The free plan sleeps when unused, so the first visit can take about a minute, and restarts clear any interview in progress.

## Limits

- Scores have not been tested for bias or consistency. Do not use this to make real hiring decisions.
- Interviews are kept in memory and are lost when the server restarts. A database checkpointer would fix that.
- There are no accounts. Anyone who can open the page can use it, up to a daily limit.

## Next

Score the same answer under different names and in simpler English, and measure whether the result changes.
