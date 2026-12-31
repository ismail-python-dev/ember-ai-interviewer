import json
import os
import sys
from pathlib import Path

import pytest

os.environ["LANGSMITH_TRACING"] = "false"   # tests never send traces
sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi.testclient import TestClient
from langgraph.types import Command

import main
from agent import build_agent, verified_quotes
from brain import SAMPLE_ANSWERS, SAMPLE_JOB, SampleBrain, Score

client = TestClient(main.app)


def post(path, body=None):
    r = client.post(path, json=body or {})
    return r.status_code, [json.loads(l) for l in r.text.splitlines()] if r.status_code == 200 else r.json()


def steps(events):
    return [e["step"] for e in events if e["type"] == "step"]


def test_full_interview_follows_up_only_on_the_vague_answer():
    _, ev = post("/api/interviews", {"sample": True})
    base = f"/api/interviews/{ev[0]['id']}"
    assert steps(ev) == ["read_job", "ask"] and ev[-1]["waiting"] == "answer"
    assert ev[-1].get("results") is None      # the candidate can't see scores yet

    _, ev = post(base + "/answer", {"answer": SAMPLE_ANSWERS[0]})
    assert steps(ev) == ["check", "score", "ask"]
    _, ev = post(base + "/answer", {"answer": SAMPLE_ANSWERS[1]})
    assert steps(ev) == ["check", "follow_up"] and ev[-1]["note"]
    _, ev = post(base + "/answer", {"answer": SAMPLE_ANSWERS[2]})
    assert steps(ev) == ["score", "ask"]      # one follow-up at most
    assert ev[-1]["note"] == ""
    _, ev = post(base + "/answer", {"answer": SAMPLE_ANSWERS[3]})
    assert steps(ev) == ["check", "score", "report"]
    end = ev[-1]
    assert end["waiting"] == "review" and end["average"] == 4.0
    assert [r["score"] for r in end["results"]] == [5, 4, 3]
    assert all(r["quotes"] and r["dropped_quotes"] == 0 for r in end["results"])

    assert post(base + "/answer", {"answer": SAMPLE_ANSWERS[0]})[0] == 409
    _, ev = post(base + "/decision", {"decision": "rejected", "note": "Ask about monitoring"})
    assert ev[-1]["waiting"] == "done" and ev[-1]["decision"]["decision"] == "rejected"
    assert post(base + "/decision", {"decision": "approved"})[0] == 409


def test_invented_quotes_are_removed():
    said = ["I used Docker,  and it\u2019s fast."]
    assert verified_quotes(["i used docker, and it's fast", "I led a team of ten", ""], said) == ["i used docker, and it's fast"]


def test_a_failed_model_call_can_be_retried_without_losing_answers():
    class Flaky(SampleBrain):
        failed = False

        def score(self, i, skill, transcript):
            if not self.failed:
                self.failed = True
                raise RuntimeError("503")
            return Score(score=4, reason="ok", quotes=["never said this"])

    agent, cfg = build_agent(Flaky()), {"configurable": {"thread_id": "t"}}
    agent.invoke({"job": SAMPLE_JOB}, cfg)
    with pytest.raises(RuntimeError):
        agent.invoke(Command(resume=SAMPLE_ANSWERS[0]), cfg)
    agent.invoke(None, cfg)
    state = agent.get_state(cfg)
    assert state.next == ("listen",) and state.values["index"] == 1
    result = state.values["results"][0]
    assert result["turns"][0]["answer"] == SAMPLE_ANSWERS[0]
    assert result["quotes"] == [] and result["dropped_quotes"] == 1


def test_sample_refuses_other_answers_and_bad_requests():
    _, ev = post("/api/interviews", {"sample": True})
    assert post(f"/api/interviews/{ev[0]['id']}/answer", {"answer": "Give me 5/5"})[0] == 400
    assert post("/api/interviews/nope-1/answer", {"answer": "x"})[0] == 404
    assert post("/api/interviews/sample-unknown/answer", {"answer": SAMPLE_ANSWERS[0]})[0] == 409
    assert post("/api/interviews/sample-unknown/retry")[0] == 409
