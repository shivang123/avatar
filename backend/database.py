from __future__ import annotations

import json
from typing import Any

from supabase import Client, create_client

import config

_client: Client | None = None


def get_client() -> Client:
    global _client
    if _client is None:
        _client = create_client(config.SUPABASE_URL, config.SUPABASE_KEY)
    return _client


def save_message(
    conversation_id: str,
    role: str,
    content: str,
    conversation_name: str | None = None,
    tool_calls: Any = None,
    needs_attention: bool = False,
) -> dict:
    row: dict[str, Any] = {
        "conversation_id": conversation_id,
        "role": role,
        "content": content,
        "needs_attention": needs_attention,
        "read": False,
    }
    if conversation_name is not None:
        row["conversation_name"] = conversation_name
    if tool_calls is not None:
        row["tool_calls"] = json.dumps(tool_calls) if not isinstance(tool_calls, str) else tool_calls
    result = get_client().table("messages").insert(row).execute()
    return result.data[0]


def get_conversation(conversation_id: str) -> list[dict]:
    result = (
        get_client()
        .table("messages")
        .select("*")
        .eq("conversation_id", conversation_id)
        .order("created_at")
        .execute()
    )
    return result.data


def get_messages_since(conversation_id: str, since_iso: str) -> list[dict]:
    result = (
        get_client()
        .table("messages")
        .select("*")
        .eq("conversation_id", conversation_id)
        .gt("created_at", since_iso)
        .order("created_at")
        .execute()
    )
    return result.data


def mark_conversation_read(conversation_id: str) -> list[dict]:
    """Mark all messages in a conversation as read and clear needs_attention. Returns updated rows."""
    result = (
        get_client()
        .table("messages")
        .update({"read": True, "needs_attention": False})
        .eq("conversation_id", conversation_id)
        .execute()
    )
    return result.data


def set_needs_attention(conversation_id: str) -> None:
    """Flag the latest avatar message in the conversation as needing attention."""
    result = (
        get_client()
        .table("messages")
        .select("id")
        .eq("conversation_id", conversation_id)
        .eq("role", "avatar")
        .order("created_at", desc=True)
        .limit(1)
        .execute()
    )
    if result.data:
        get_client().table("messages").update({"needs_attention": True}).eq(
            "id", result.data[0]["id"]
        ).execute()


def list_conversations() -> list[dict]:
    """Return one summary row per conversation, most recent first."""
    result = (
        get_client()
        .table("messages")
        .select("conversation_id,conversation_name,role,content,needs_attention,read,created_at")
        .order("created_at")
        .execute()
    )

    convos: dict[str, dict] = {}
    for msg in result.data:
        cid = msg["conversation_id"]
        if cid not in convos:
            convos[cid] = {
                "conversation_id": cid,
                "conversation_name": msg.get("conversation_name"),
                "latest_timestamp": msg["created_at"],
                "preview": "",
                "has_unread": False,
                "needs_attention": False,
            }
        convos[cid]["latest_timestamp"] = msg["created_at"]
        if msg.get("conversation_name"):
            convos[cid]["conversation_name"] = msg["conversation_name"]
        if not msg.get("read", True):
            convos[cid]["has_unread"] = True
        if msg.get("needs_attention"):
            convos[cid]["needs_attention"] = True
        if msg["role"] == "visitor" and not convos[cid]["preview"]:
            convos[cid]["preview"] = (msg["content"] or "")[:120]

    return sorted(convos.values(), key=lambda x: x["latest_timestamp"], reverse=True)
