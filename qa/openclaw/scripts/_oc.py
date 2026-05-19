"""
Shared helpers for OpenClaw Python scripts.

All HTTP work uses the standard library (urllib + http.client) so the
harness needs no extra dependencies beyond what already exists in the
project's .venv.

Local Ollama only. No cloud LLM calls.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any


REPO_ROOT = Path(__file__).resolve().parents[3]
OC_DIR = REPO_ROOT / "qa" / "openclaw"
CONFIG_PATH = OC_DIR / "config.local.json"


class OpenClawError(RuntimeError):
    """Raised for any user-facing OpenClaw failure."""


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        raise OpenClawError(f"missing {CONFIG_PATH}")
    try:
        return json.loads(CONFIG_PATH.read_text("utf-8"))
    except json.JSONDecodeError as exc:
        raise OpenClawError(f"invalid JSON in {CONFIG_PATH}: {exc}") from exc


def model_for_role(role: str) -> str:
    config = load_config()
    model = (config.get("models") or {}).get(role)
    if not model:
        raise OpenClawError(f"no model mapped for role '{role}' in config.local.json")
    return model


def ollama_url() -> str:
    return (load_config().get("ollamaUrl") or "http://127.0.0.1:11434").rstrip("/")


def django_url() -> str:
    return (load_config().get("djangoUrl") or "http://127.0.0.1:8000").rstrip("/")


def next_url() -> str:
    return (load_config().get("nextUrl") or "http://localhost:3002").rstrip("/")


def username_prefix() -> str:
    return load_config().get("usernamePrefix") or "oc_"


def ollama_options() -> dict:
    return dict(load_config().get("options") or {})


# ---------------------------------------------------------------------------
# Ollama chat client
# ---------------------------------------------------------------------------


@dataclass
class ChatMessage:
    role: str  # "system" | "user" | "assistant"
    content: str


def ollama_chat(
    model: str,
    messages: list[ChatMessage],
    *,
    extra_options: dict | None = None,
    timeout_seconds: float = 600.0,
) -> str:
    """Send a chat request to local Ollama and return the assistant text.

    Streams the response (Ollama's default) and assembles the final text.
    Raises OpenClawError on transport or HTTP errors.
    """

    options = ollama_options()
    if extra_options:
        options.update(extra_options)

    payload = {
        "model": model,
        "messages": [{"role": m.role, "content": m.content} for m in messages],
        "stream": True,
        "options": options,
    }

    request = urllib.request.Request(
        url=f"{ollama_url()}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    chunks: list[str] = []
    try:
        with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
            for raw_line in response:
                line = raw_line.decode("utf-8").strip()
                if not line:
                    continue
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                message = event.get("message") or {}
                fragment = message.get("content")
                if isinstance(fragment, str):
                    chunks.append(fragment)
                if event.get("done"):
                    break
    except urllib.error.URLError as exc:
        raise OpenClawError(f"could not reach Ollama at {ollama_url()}: {exc}") from exc

    return "".join(chunks)


# ---------------------------------------------------------------------------
# JSON salvage (mirrors the repair logic used by the Testing Platform)
# ---------------------------------------------------------------------------


_FENCE_PATTERN = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)


def extract_first_json(text: str) -> Any:
    """Best-effort extraction of the first JSON object/array from `text`.

    Tries, in order:
      1. The text as-is.
      2. The contents of the first ```json ... ``` fence.
      3. The substring between the first `{` (or `[`) and the matching
         closing brace/bracket.
    Returns the parsed value or raises OpenClawError.
    """

    candidates: list[str] = [text.strip()]

    fence_match = _FENCE_PATTERN.search(text)
    if fence_match:
        candidates.append(fence_match.group(1).strip())

    for opening, closing in (("{", "}"), ("[", "]")):
        start = text.find(opening)
        if start == -1:
            continue
        depth = 0
        for index in range(start, len(text)):
            char = text[index]
            if char == opening:
                depth += 1
            elif char == closing:
                depth -= 1
                if depth == 0:
                    candidates.append(text[start : index + 1])
                    break

    last_error: Exception | None = None
    for candidate in candidates:
        if not candidate:
            continue
        try:
            return json.loads(candidate)
        except json.JSONDecodeError as exc:
            last_error = exc
            continue
    raise OpenClawError(
        f"model output did not contain parseable JSON: {last_error}"
    )


# ---------------------------------------------------------------------------
# Filesystem helpers
# ---------------------------------------------------------------------------


def session_timestamp() -> str:
    return time.strftime("%Y-%m-%d-%H-%M-%S", time.localtime())


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def append_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(content)


def read_text_safe(path: Path) -> str:
    try:
        return path.read_text("utf-8")
    except FileNotFoundError:
        return ""


# ---------------------------------------------------------------------------
# Pretty logging
# ---------------------------------------------------------------------------


def log(message: str) -> None:
    sys.stdout.write(f"openclaw: {message}\n")
    sys.stdout.flush()


def warn(message: str) -> None:
    sys.stderr.write(f"openclaw: warn: {message}\n")
    sys.stderr.flush()


def die(message: str, code: int = 1) -> "NoReturn":  # noqa: F821
    sys.stderr.write(f"openclaw: error: {message}\n")
    sys.stderr.flush()
    sys.exit(code)
