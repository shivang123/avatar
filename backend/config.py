import os
from pathlib import Path
from dotenv import load_dotenv

_root = Path(__file__).resolve().parents[1]
load_dotenv(_root / ".env", override=True)


def _require(key: str) -> str:
    val = os.environ.get(key, "").strip()
    if not val:
        raise RuntimeError(f"Missing required environment variable: {key}")
    return val


OPENAI_API_KEY: str = _require("OPENAI_API_KEY")
SUPABASE_URL: str = _require("SUPABASE_URL")
SUPABASE_KEY: str = _require("SUPABASE_KEY")
ADMIN_PASSWORD: str = _require("ADMIN_PASSWORD")
OWNER_NAME: str = os.environ.get("OWNER_NAME", "Avatar").strip()
PUSHOVER_USER: str = os.environ.get("PUSHOVER_USER", "").strip()
PUSHOVER_TOKEN: str = os.environ.get("PUSHOVER_TOKEN", "").strip()
SESSION_SECRET: str = (os.environ.get("SESSION_SECRET") or f"avatar::{ADMIN_PASSWORD}").strip()
COOKIE_SECURE: bool = os.environ.get("COOKIE_SECURE", "0").strip() == "1"

# Strip OpenRouter "openai/" prefix — use native OpenAI model names
_raw_model = os.environ.get("MODEL", "gpt-4o-mini").strip()
MODEL: str = _raw_model.removeprefix("openai/") if _raw_model.startswith("openai/") else _raw_model

KNOWLEDGE_DIR = _root / "knowledge"
