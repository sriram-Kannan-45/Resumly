from __future__ import annotations

import json
import re
from typing import Any

_THINK_PATTERNS = [
    re.compile(r"<think\b[^>]*>[\s\S]*?</think>", re.IGNORECASE),
    re.compile(r"<reasoning\b[^>]*>[\s\S]*?</reasoning>", re.IGNORECASE),
    re.compile(r"<\|thought\|>[\s\S]*?<\|/thought\|>", re.IGNORECASE),
]


def strip_thinking_tags(text: str) -> tuple[str, bool]:
    cleaned = text
    had = False
    for pat in _THINK_PATTERNS:
        if pat.search(cleaned):
            had = True
            cleaned = pat.sub("", cleaned)
    return cleaned.strip(), had


def _extract_balanced(text: str) -> str | None:
    obj_i = text.find("{")
    arr_i = text.find("[")
    if obj_i != -1 and (arr_i == -1 or obj_i < arr_i):
        start, opener, closer = obj_i, "{", "}"
    elif arr_i != -1:
        start, opener, closer = arr_i, "[", "]"
    else:
        return None
    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == opener:
            depth += 1
        elif ch == closer:
            depth -= 1
            if depth == 0:
                return text[start : i + 1]
    return None


def extract_json_object(raw_text: str) -> tuple[Any, bool]:
    cleaned, had_think = strip_thinking_tags(raw_text)
    fence = re.search(r"```(?:json|JSON)?\s*([\s\S]*?)```", cleaned)
    candidate = fence.group(1).strip() if fence else cleaned

    try:
        return json.loads(candidate), had_think
    except json.JSONDecodeError:
        pass

    balanced = _extract_balanced(candidate) or _extract_balanced(cleaned)
    if not balanced:
        raise ValueError("No complete JSON object found in model output.")

    try:
        return json.loads(balanced), had_think
    except json.JSONDecodeError:
        repaired = re.sub(r",\s*([}\]])", r"\1", balanced.replace("\u201c", '"').replace("\u201d", '"'))
        return json.loads(repaired), had_think
