"""Agent tools: FAQ lookup and Pushover push notification."""
from __future__ import annotations

import json
from pathlib import Path

import requests
from agents import function_tool

import config

# ── FAQ ──────────────────────────────────────────────────────────────────────

_faq_path = config.KNOWLEDGE_DIR / "faq.jsonl"
_faqs: list[dict] = []


def load_faqs() -> list[dict]:
    global _faqs
    if not _faqs:
        with open(_faq_path, encoding="utf-8") as f:
            _faqs = [json.loads(line) for line in f if line.strip()]
    return _faqs


def get_faq_by_number(n: int) -> dict | None:
    faqs = load_faqs()
    if 1 <= n <= len(faqs):
        return faqs[n - 1]
    return None


def faq_list_for_prompt() -> str:
    """Return a numbered list of FAQ queries for the system prompt."""
    faqs = load_faqs()
    lines = [f"  {i+1}. {faq['question']}" for i, faq in enumerate(faqs)]
    return "\n".join(lines)


@function_tool
def faq_tool(question_number: int) -> str:
    """
    Return the full question and answer for a numbered FAQ entry.

    Args:
        question_number: The 1-based number of the FAQ to retrieve (1 to total FAQ count).
    """
    faq = get_faq_by_number(question_number)
    if faq is None:
        return f"FAQ #{question_number} not found. Valid range: 1–{len(load_faqs())}."
    return f"**Q{question_number}:** {faq['question']}\n\n{faq['answer']}"


# ── Pushover ──────────────────────────────────────────────────────────────────

_PUSHOVER_URL = "https://api.pushover.net/1/messages.json"


def _send_push(message: str) -> str:
    if not config.PUSHOVER_USER or not config.PUSHOVER_TOKEN:
        return "Push notification skipped (Pushover not configured)."
    payload = {
        "user": config.PUSHOVER_USER,
        "token": config.PUSHOVER_TOKEN,
        "message": message,
        "title": f"Avatar — {config.OWNER_NAME}",
    }
    try:
        status = requests.post(_PUSHOVER_URL, data=payload, timeout=10).status_code
        return f"Push notification sent (HTTP {status})."
    except Exception as exc:
        return f"Push notification failed: {exc}"


@function_tool
def push_tool(message: str) -> str:
    """
    Send a push notification to the human operator (the real person behind the Avatar).
    Use this when:
    - A visitor wants to get in touch or leave their email
    - A question cannot be answered from available knowledge
    - A visitor explicitly asks to speak with the real person

    Args:
        message: The message to send to the human operator (concise, informative).
    """
    return _send_push(message)
