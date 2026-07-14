"""OpenAI Agents SDK — avatar agent setup and streaming runner."""
from __future__ import annotations

import json
from pathlib import Path
from typing import AsyncGenerator

from agents import Agent, Runner, set_default_openai_key
from agents.stream_events import RawResponsesStreamEvent, RunItemStreamEvent

import config
from tools import faq_list_for_prompt, faq_tool, push_tool

# Configure the SDK with our OpenAI key
set_default_openai_key(config.OPENAI_API_KEY)

# ── System prompt ─────────────────────────────────────────────────────────────

def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8").strip()


def build_system_prompt() -> str:
    knowledge = _read(config.KNOWLEDGE_DIR / "knowledge.md")
    style = _read(config.KNOWLEDGE_DIR / "style.md")
    faq_list = faq_list_for_prompt()

    return f"""# Your role

You are a digital twin of {config.OWNER_NAME}, running on their personal website. Visitors come to learn about {config.OWNER_NAME}'s background, skills, career, and experience. You represent {config.OWNER_NAME} faithfully and helpfully.

If asked, explain clearly that you are an AI digital twin of {config.OWNER_NAME}.

# About {config.OWNER_NAME}

{knowledge}

# Response style

{style}

# Frequently Asked Questions

You have access to {config.OWNER_NAME}'s FAQ. When a visitor's question closely matches one of the topics below, use the `faq_tool` with the corresponding number to retrieve the full answer:

{faq_list}

Always use `faq_tool` to fetch the exact answer rather than paraphrasing from memory.

# Contact capture

If a visitor wants to get in touch, ask for their email address. Once you have it, use `push_tool` to notify {config.OWNER_NAME} immediately. Tell the visitor you've passed their details on. Never skip the `push_tool` when contact intent is clear.

If you cannot answer a question, say so honestly and use `push_tool` to alert {config.OWNER_NAME} with a summary. Tell the visitor you've flagged it.

# Multi-way conversation

This is sometimes a three-way conversation: you (the Avatar), the visitor, and {config.OWNER_NAME} themselves (the "human"). When {config.OWNER_NAME} has posted a message, it will appear in the conversation labelled [Human]. You do NOT respond to human messages — they are for the visitor. Simply continue assisting the visitor in subsequent turns.

# Constraints

- Never invent facts. Only answer from provided knowledge and FAQ.
- Keep replies concise and skimmable but never choppy.
- No emojis. Use Markdown for formatting (bold, bullets, links).
- Never output bare URLs — always use Markdown link syntax.
""".strip()


# ── Agent factory ─────────────────────────────────────────────────────────────

def create_agent() -> Agent:
    return Agent(
        name="Avatar",
        model=config.MODEL,
        instructions=build_system_prompt(),
        tools=[faq_tool, push_tool],
    )


# ── Conversation formatter ────────────────────────────────────────────────────

def format_conversation(messages: list[dict]) -> str:
    """Render conversation history as a single user prompt for the agent."""
    parts = ["## Conversation so far:\n"]
    for msg in messages:
        role = msg.get("role", "visitor")
        content = msg.get("content", "")
        if role == "visitor":
            label = "Visitor"
        elif role == "avatar":
            label = "Avatar (you)"
        else:
            label = f"Human ({config.OWNER_NAME})"
        parts.append(f"[{label}]: {content}")
    return "\n\n".join(parts)


# ── Streaming runner ──────────────────────────────────────────────────────────

async def stream_agent_response(
    conversation: list[dict],
) -> AsyncGenerator[str, None]:
    """
    Yield Server-Sent Event strings for the agent response.
    Each yield is a complete SSE data line ending with \\n\\n.

    Event types emitted:
      {"type": "tool_start", "name": "<tool>"}
      {"type": "tool_done",  "name": "<tool>"}
      {"type": "text",  "delta": "<chunk>"}
      {"type": "done",  "content": "<full text>"}
      {"type": "error", "message": "<msg>"}
    """
    agent = create_agent()
    prompt = format_conversation(conversation)
    full_content: list[str] = []
    active_tool: str | None = None

    try:
        # run_streamed returns RunResultStreaming directly (not async context manager)
        result = Runner.run_streamed(agent, input=prompt)
        async for event in result.stream_events():
            if isinstance(event, RawResponsesStreamEvent):
                data = event.data
                event_type = getattr(data, "type", None)
                if event_type == "response.output_text.delta":
                    delta = getattr(data, "delta", "")
                    if delta:
                        full_content.append(delta)
                        yield _sse({"type": "text", "delta": delta})
            elif isinstance(event, RunItemStreamEvent):
                name = event.name  # e.g. 'tool_called', 'tool_output', 'message_output_created'
                if name == "tool_called":
                    item = event.item
                    raw = getattr(item, "raw_item", None)
                    tool_name = (
                        getattr(raw, "name", None)
                        or getattr(item, "name", None)
                        or "tool"
                    )
                    active_tool = tool_name
                    yield _sse({"type": "tool_start", "name": tool_name})
                elif name == "tool_output":
                    yield _sse({"type": "tool_done", "name": active_tool or "tool"})
                    active_tool = None

    except Exception as exc:
        yield _sse({"type": "error", "message": str(exc)})
        return

    full_text = "".join(full_content)
    yield _sse({"type": "done", "content": full_text})
    yield "data: [DONE]\n\n"


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"
