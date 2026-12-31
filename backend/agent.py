"""The interview, written as a LangGraph graph.

    read_job -> ask -> listen -> check -> score -> (next skill: ask) or report -> review
                         ^          |
                         +- follow_up (only once per skill, only if the answer was vague)

Why a graph and not a plain script?
  * It branches: a vague answer takes a different path from a clear one.
  * It pauses: `interrupt()` stops the run until a person answers, for seconds or for days.
  * It recovers: every step is checkpointed, so a failed API call resumes where it stopped.
"""

import operator
import re
from typing import Annotated, TypedDict

from langgraph.checkpoint.memory import InMemorySaver
from langgraph.config import get_stream_writer
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from brain import Brain


class Interview(TypedDict, total=False):
    job: str
    role: str
    skills: list[dict]
    index: int                # which skill we are on
    question: str             # the question on screen
    note: str                 # why we are following up
    turns: list[dict]         # questions and answers for the current skill
    results: Annotated[list[dict], operator.add]
    summary: dict
    average: float
    decision: dict


def _plain(text: str) -> str:
    """Ignore case, spacing and punctuation style when comparing a quote with an answer."""
    text = text.replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    return re.sub(r"\s+", " ", text).strip(" .,\"'").lower()


def verified_quotes(quotes: list[str], answers: list[str]) -> list[str]:
    """Keep only quotes the candidate really said. Models sometimes invent evidence."""
    said = [_plain(a) for a in answers]
    return [q for q in quotes if _plain(q) and any(_plain(q) in a for a in said)]


def build_agent(brain: Brain, checkpointer=None):
    def step(name: str):
        get_stream_writer()({"step": name})   # tells the UI which step is running

    def read_job(state: Interview):
        step("read_job")
        plan = brain.plan(state["job"])
        skills = [s.model_dump() for s in plan.skills[:3]]
        if not skills:
            raise RuntimeError("No skills were found in that job description.")
        return {"role": plan.role, "skills": skills, "index": 0, "results": []}

    def ask(state: Interview):
        step("ask")
        return {"question": state["skills"][state["index"]]["question"], "note": "", "turns": []}

    def listen(state: Interview):
        # interrupt() pauses here. The value sent back on resume becomes `answer`.
        # This node runs again from the top on resume, so nothing before it may have side effects.
        answer = interrupt({"for": "answer"})
        return {"turns": state["turns"] + [{"question": state["question"], "answer": answer}]}

    def check(state: Interview):
        step("check")
        turn = state["turns"][-1]
        result = brain.check(state["index"], turn["question"], turn["answer"])
        vague = result.verdict == "vague" and result.follow_up.strip()
        return {"note": result.reason if vague else "", "question": result.follow_up if vague else state["question"]}

    def follow_up(state: Interview):
        step("follow_up")
        return {}

    def score(state: Interview):
        step("score")
        skill = state["skills"][state["index"]]["name"]
        turns = state["turns"]
        transcript = "\n".join(f"Interviewer: {t['question']}\nCandidate: {t['answer']}" for t in turns)
        result = brain.score(state["index"], skill, transcript)
        quotes = verified_quotes(result.quotes, [t["answer"] for t in turns])
        return {
            "index": state["index"] + 1,
            "results": [{"skill": skill, "score": result.score, "reason": result.reason, "quotes": quotes,
                         "dropped_quotes": len(result.quotes) - len(quotes), "turns": turns}],
        }

    def report(state: Interview):
        step("report")
        results = state["results"]
        return {
            "summary": brain.summarise(state["role"], results).model_dump(),
            "average": round(sum(r["score"] for r in results) / len(results), 1),  # maths stays in code
        }

    def review(state: Interview):
        return {"decision": interrupt({"for": "review"})}

    # ---------- Choosing the next step ----------
    def after_listen(state: Interview):
        return "score" if len(state["turns"]) > 1 else "check"   # never more than one follow-up

    def after_check(state: Interview):
        return "follow_up" if state["note"] else "score"

    def after_score(state: Interview):
        return "ask" if state["index"] < len(state["skills"]) else "report"

    graph = StateGraph(Interview)
    for node in (read_job, ask, listen, check, follow_up, score, report, review):
        graph.add_node(node.__name__, node)
    graph.add_edge(START, "read_job")
    graph.add_edge("read_job", "ask")
    graph.add_edge("ask", "listen")
    graph.add_conditional_edges("listen", after_listen, ["check", "score"])
    graph.add_conditional_edges("check", after_check, ["follow_up", "score"])
    graph.add_edge("follow_up", "listen")
    graph.add_conditional_edges("score", after_score, ["ask", "report"])
    graph.add_edge("report", "review")
    graph.add_edge("review", END)
    return graph.compile(checkpointer=checkpointer or InMemorySaver())
