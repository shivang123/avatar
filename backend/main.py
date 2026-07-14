"""Avatar — FastAPI backend."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Annotated, Any

from fastapi import Cookie, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from limits import parse, storage, strategies
from pydantic import BaseModel

import auth
import config
import database
from agent import format_conversation, stream_agent_response
from tools import get_faq_by_number, load_faqs

# ── Rate limiter ──────────────────────────────────────────────────────────────

_store = storage.MemoryStorage()
_limiter = strategies.MovingWindowRateLimiter(_store)
_chat_rate = parse("20/minute")


def _check_rate(conversation_id: str) -> bool:
    return _limiter.hit(_chat_rate, "conv", conversation_id)


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(title="Avatar", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_DIST = Path(__file__).parent / "dist"

# ── Helpers ───────────────────────────────────────────────────────────────────

_QN_RE = re.compile(r"^q(\d{1,2})$", re.IGNORECASE)

MAX_MESSAGE_LEN = 20_000
_TRUNCATION_NOTE = " [...message truncated as it's too long; ask the visitor to send something more concise]"


def _sanitize_message(text: str) -> str:
    if len(text) > MAX_MESSAGE_LEN:
        return text[:MAX_MESSAGE_LEN] + _TRUNCATION_NOTE
    return text


def _require_admin(session: str | None) -> None:
    if not session or not auth.verify_session_token(session):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "owner": config.OWNER_NAME}


# ── Admin auth ────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    password: str


@app.post("/admin/login")
async def admin_login(body: LoginRequest, response: Response) -> dict:
    if body.password != config.ADMIN_PASSWORD:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong password")
    token = auth.make_session_token()
    response.set_cookie(
        key="avatar_session",
        value=token,
        httponly=True,
        secure=config.COOKIE_SECURE,
        samesite="lax",
        max_age=60 * 60 * 24 * 7,
        path="/",
    )
    return {"ok": True}


@app.post("/admin/logout")
async def admin_logout(response: Response) -> dict:
    response.delete_cookie("avatar_session", path="/")
    return {"ok": True}


@app.get("/admin/me")
async def admin_me(avatar_session: Annotated[str | None, Cookie()] = None) -> dict:
    _require_admin(avatar_session)
    return {"ok": True, "owner": config.OWNER_NAME}


# ── Admin conversations ───────────────────────────────────────────────────────

@app.get("/admin/api/conversations")
async def admin_list_conversations(
    avatar_session: Annotated[str | None, Cookie()] = None,
) -> list[dict]:
    _require_admin(avatar_session)
    return database.list_conversations()


@app.get("/admin/api/conversations/{conversation_id}")
async def admin_get_conversation(
    conversation_id: str,
    avatar_session: Annotated[str | None, Cookie()] = None,
) -> list[dict]:
    _require_admin(avatar_session)
    # Mark all messages as read and return updated rows
    updated = database.mark_conversation_read(conversation_id)
    if updated:
        return updated
    # If update returns nothing (already all read), fetch normally
    return database.get_conversation(conversation_id)


class AdminMessageRequest(BaseModel):
    content: str


@app.post("/admin/api/conversations/{conversation_id}/messages")
async def admin_post_message(
    conversation_id: str,
    body: AdminMessageRequest,
    avatar_session: Annotated[str | None, Cookie()] = None,
) -> dict:
    _require_admin(avatar_session)
    # Get conversation_name from existing messages
    existing = database.get_conversation(conversation_id)
    conv_name = existing[0].get("conversation_name") if existing else None
    msg = database.save_message(
        conversation_id=conversation_id,
        role="human",
        content=body.content.strip(),
        conversation_name=conv_name,
    )
    return msg


# ── Public conversation ───────────────────────────────────────────────────────

@app.get("/api/conversations/{conversation_id}")
async def get_conversation(conversation_id: str) -> list[dict]:
    return database.get_conversation(conversation_id)


@app.get("/api/conversations/{conversation_id}/poll")
async def poll_conversation(conversation_id: str, since: str = "") -> list[dict]:
    """Return messages newer than `since` (ISO timestamp). Used for human-message polling."""
    if not since:
        return []
    return database.get_messages_since(conversation_id, since)


# ── Chat (SSE streaming) ──────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    conversation_id: str
    message: str
    visitor_name: str = ""


@app.post("/api/chat")
async def chat(body: ChatRequest) -> StreamingResponse:
    # Rate limit
    if not _check_rate(body.conversation_id):
        raise HTTPException(status_code=429, detail="Too many messages. Please slow down.")

    raw_message = body.message.strip()
    if not raw_message:
        raise HTTPException(status_code=400, detail="Empty message")

    # Sanitize / truncate
    message = _sanitize_message(raw_message)

    # Derive conversation name from visitor name or first message preview
    visitor_label = (body.visitor_name.strip() or "Visitor")[:30]
    conv_name = visitor_label

    # Save visitor message
    existing = database.get_conversation(body.conversation_id)
    if not existing:
        # First message — set conversation_name
        pass
    else:
        conv_name = existing[0].get("conversation_name") or conv_name

    database.save_message(
        conversation_id=body.conversation_id,
        role="visitor",
        content=message,
        conversation_name=conv_name,
    )

    # ── Qn instant answer ────────────────────────────────────────────────────
    m = _QN_RE.match(raw_message)
    if m:
        n = int(m.group(1))
        faq = get_faq_by_number(n)
        if faq:
            answer_text = f"**Q{n}:** {faq['question']}\n\n{faq['answer']}"
            database.save_message(
                conversation_id=body.conversation_id,
                role="avatar",
                content=answer_text,
                conversation_name=conv_name,
            )

            async def instant_stream():
                yield f"data: {json.dumps({'type': 'instant', 'faq_number': n, 'content': answer_text})}\n\n"
                yield "data: [DONE]\n\n"

            return StreamingResponse(instant_stream(), media_type="text/event-stream")

    # ── Agent streaming ───────────────────────────────────────────────────────
    # Reload full conversation (including message just saved)
    conversation = database.get_conversation(body.conversation_id)

    async def agent_stream():
        full_content: list[str] = []
        async for chunk in stream_agent_response(conversation):
            yield chunk
            # Accumulate full content from text deltas
            try:
                data = json.loads(chunk.removeprefix("data: ").rstrip())
                if isinstance(data, dict):
                    if data.get("type") == "text":
                        full_content.append(data.get("delta", ""))
                    elif data.get("type") == "done":
                        # Save the completed avatar message
                        full_text = data.get("content") or "".join(full_content)
                        if full_text:
                            database.save_message(
                                conversation_id=body.conversation_id,
                                role="avatar",
                                content=full_text,
                                conversation_name=conv_name,
                            )
            except (json.JSONDecodeError, AttributeError):
                pass

    return StreamingResponse(
        agent_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── Config endpoint (for frontend) ───────────────────────────────────────────

@app.get("/api/config")
async def api_config() -> dict:
    return {"owner_name": config.OWNER_NAME}


# ── Static frontend ───────────────────────────────────────────────────────────
# Admin HTML is served at /admin; everything else by StaticFiles

@app.get("/admin", include_in_schema=False)
@app.get("/admin/", include_in_schema=False)
async def serve_admin() -> FileResponse:
    return FileResponse(_DIST / "admin.html")


if _DIST.exists():
    app.mount("/", StaticFiles(directory=str(_DIST), html=True), name="frontend")
