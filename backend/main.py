"""The web server. It runs the graph and streams each step to the browser, one JSON object per line."""

import json
import logging
import os
import threading
import uuid
from datetime import date
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")   # before LangChain loads, so LangSmith sees its settings
if not os.getenv("LANGSMITH_API_KEY"):
    os.environ["LANGSMITH_TRACING"] = "false"

from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from langgraph.types import Command
from pydantic import BaseModel, Field
from typing import Literal

from agent import build_agent
from brain import SAMPLE_ANSWERS, SAMPLE_JOB, GeminiBrain, SampleBrain

log = logging.getLogger("ember")
app = FastAPI(title="EmberAI")

LIVE = bool(os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY"))
TRACING = os.getenv("LANGSMITH_TRACING", "").lower() == "true" and bool(os.getenv("LANGSMITH_API_KEY"))
DAILY_LIMIT = int(os.getenv("MAX_LIVE_INTERVIEWS_PER_DAY", "20"))   # protects the free quota

agents = {"sample": build_agent(SampleBrain())}
if LIVE:
    agents["live"] = build_agent(GeminiBrain())

lock = threading.Lock()
busy: set[str] = set()
used = {"day": date.today(), "count": 0}


class Start(BaseModel):
    sample: bool = False
    job: str = Field(default="", max_length=8000)


class Answer(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)


class Decision(BaseModel):
    decision: Literal["approved", "rejected"]
    note: str = Field(default="", max_length=1000)


def find(interview_id: str):
    mode = interview_id.split("-")[0]
    config = {
        "configurable": {"thread_id": interview_id},
        "run_name": "EmberAI interview",
        "tags": [mode],
        "metadata": {"thread_id": interview_id},   # groups one interview's runs together in LangSmith
    }
    if mode not in agents:
        raise HTTPException(404, "That interview doesn't exist.")
    return agents[mode], config


def view(agent, config) -> dict:
    """Everything the page needs to draw itself."""
    snap = agent.get_state(config)
    v = snap.values
    waiting = {"listen": "answer", "review": "review"}.get(snap.next[0]) if snap.next else "done"
    out = {
        "type": "state", "waiting": waiting, "role": v.get("role"), "index": v.get("index", 0),
        "skills": [s["name"] for s in v.get("skills", [])],
        "question": v.get("question"), "note": v.get("note"),
    }
    if waiting in ("review", "done"):   # scores stay hidden from the candidate until the end
        out |= {k: v.get(k) for k in ("results", "summary", "average", "decision")}
    return out


def run(interview_id: str, payload, expect: str | None = None):
    agent, config = find(interview_id)
    with lock:
        if interview_id in busy:
            raise HTTPException(409, "EmberAI is still working on your last answer.")
        if expect:
            nxt = agent.get_state(config).next
            if not nxt or nxt[0] != expect:
                raise HTTPException(409, "This interview isn't waiting for that. It may have expired: start a new one.")
        busy.add(interview_id)

    def lines():
        try:
            yield json.dumps({"type": "id", "id": interview_id}) + "\n"
            for event in agent.stream(payload, config, stream_mode="custom"):
                yield json.dumps({"type": "step", **event}) + "\n"
            yield json.dumps(view(agent, config)) + "\n"
        except Exception as error:
            log.exception("Interview %s failed", interview_id)
            text = str(error)
            if "429" in text or "RESOURCE_EXHAUSTED" in text:
                message = "The free Gemini limit has been reached. Wait a minute, then try again. Your answers are saved."
            elif "API_KEY_INVALID" in text or "API key not valid" in text:
                message = "Gemini rejected the API key. Check GOOGLE_API_KEY in backend/.env, then restart the server."
            else:
                message = "The AI model didn't respond properly. Your answers are saved, so you can try again."
            yield json.dumps({"type": "error", "message": message}) + "\n"
        finally:
            busy.discard(interview_id)

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-cache"})


@app.get("/api/config")
def get_config(response: Response):
    response.headers["Access-Control-Allow-Origin"] = "*"   # lets docs/index.html see that the server is awake
    return {"live": LIVE, "tracing": TRACING, "sampleJob": SAMPLE_JOB, "sampleAnswers": SAMPLE_ANSWERS}


@app.post("/api/interviews")
def start(body: Start):
    if body.sample:
        return run(f"sample-{uuid.uuid4().hex}", {"job": SAMPLE_JOB})
    if not LIVE:
        raise HTTPException(400, "Add a Gemini API key to backend/.env to run a live interview.")
    if len(body.job.strip()) < 40:
        raise HTTPException(400, "Paste a longer job description, at least a couple of sentences.")
    with lock:
        if used["day"] != date.today():
            used.update(day=date.today(), count=0)
        if used["count"] >= DAILY_LIMIT:
            raise HTTPException(429, "Today's live interviews are used up. You can still play the sample.")
        used["count"] += 1
    return run(f"live-{uuid.uuid4().hex}", {"job": body.job.strip()})


@app.post("/api/interviews/{interview_id}/answer")
def answer(interview_id: str, body: Answer):
    text = body.answer.strip()
    if not text:
        raise HTTPException(400, "Write an answer first.")
    if interview_id.startswith("sample-") and text not in SAMPLE_ANSWERS:
        raise HTTPException(400, "The sample only works with its own answers. Start a live interview to write yours.")
    return run(interview_id, Command(resume=text), expect="listen")


@app.post("/api/interviews/{interview_id}/decision")
def decide(interview_id: str, body: Decision):
    return run(interview_id, Command(resume=body.model_dump()), expect="review")


@app.post("/api/interviews/{interview_id}/retry")
def retry(interview_id: str):
    """Passing None makes LangGraph carry on from the last saved step."""
    agent, config = find(interview_id)
    if not agent.get_state(config).next:
        raise HTTPException(409, "There is nothing to retry. Start a new interview.")
    return run(interview_id, None)


DIST = Path(__file__).parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True))
