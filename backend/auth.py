"""Admin session auth — signed httpOnly cookie using itsdangerous."""
from __future__ import annotations

from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

import config

_serializer = URLSafeTimedSerializer(config.SESSION_SECRET)
_SALT = "avatar-admin-session"
_MAX_AGE = 60 * 60 * 24 * 7  # 7 days


def make_session_token() -> str:
    return _serializer.dumps({"admin": True}, salt=_SALT)


def verify_session_token(token: str) -> bool:
    try:
        data = _serializer.loads(token, salt=_SALT, max_age=_MAX_AGE)
        return bool(data.get("admin"))
    except (BadSignature, SignatureExpired):
        return False
