#!/usr/bin/env python3
"""Read-only adapter to the translation project's authorized OpenAI connection.

No keys are copied to Reader. No translation, alignment, status or usage file is written.
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import sys
from pathlib import Path

sys.dont_write_bytecode = True


def connection(project: Path) -> dict:
    pipeline = project.resolve() / "tools" / "pipeline"
    sys.path.insert(0, str(pipeline))
    import env_load  # noqa: F401 — existing private environment loader, read-only

    text = (pipeline / "draft_lib.py").read_text(encoding="utf-8")
    names = {"TEAM_DRAFT_MODEL", "TEAM_DRAFT_REASONING", "TEAM_DRAFT_MODEL_REVIEWED_ON"}
    values = {}
    for node in ast.parse(text).body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id in names:
                    values[target.id] = ast.literal_eval(node.value)
    if not values.get("TEAM_DRAFT_MODEL") or not values.get("TEAM_DRAFT_REASONING"):
        raise RuntimeError("The translation project's reviewed GPT settings are missing.")
    from usage_lib import MODEL_RATES

    model = values["TEAM_DRAFT_MODEL"]
    if model not in MODEL_RATES:
        raise RuntimeError("The translation project has no price assumptions for its selected model.")
    fingerprint = hashlib.sha256()
    for name in ("draft_lib.py", "env_load.py", "usage_lib.py"):
        fingerprint.update((pipeline / name).read_bytes())
    return {"provider": "openai", "model": model, "reasoning": values["TEAM_DRAFT_REASONING"],
            "reviewedOn": values.get("TEAM_DRAFT_MODEL_REVIEWED_ON"), "configured": bool(os.environ.get("OPENAI_API_KEY")),
            "rates": MODEL_RATES[model], "sourceSha256": fingerprint.hexdigest(), "project": str(project.resolve()),
            "courseCeilingUsd": float(os.environ.get("LBF_TEAM_DAILY_BUDGET_USD", "50"))}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--request", type=Path)
    args = parser.parse_args()
    settings = connection(args.project)
    if args.inspect:
        print(json.dumps(settings))
        return 0
    if not args.request or not settings["configured"]:
        print(json.dumps({"ok": False, "error": "The translation project's OPENAI_API_KEY is unavailable."}))
        return 2
    request = json.loads(args.request.read_text(encoding="utf-8"))
    if request.get("model") != settings["model"] or request.get("reasoning") != settings["reasoning"]:
        raise RuntimeError("The course request does not match the translation project's reviewed model settings.")
    limit = request.get("maxCompletionTokens")
    if not isinstance(limit, int) or not 1 <= limit <= 16000:
        raise RuntimeError("The course completion limit is invalid.")
    os.environ["LBF_GPT_MODEL"] = settings["model"]
    os.environ["LBF_GPT_REASONING"] = settings["reasoning"]
    from draft_lib import OpenAIResponseError, call_openai
    from usage_lib import call_cost

    try:
        value, usage = call_openai(request["system"], request["user"], max_completion_tokens=limit)
    except OpenAIResponseError as exc:
        usage = dict(exc.usage)
        usage["usd"] = round(call_cost(usage), 8)
        print(json.dumps({"ok": False, "error": "The provider returned an unusable JSON response. Usage is recorded; no automatic paid retry was made.", "usage": usage}))
        return 0
    except RuntimeError as exc:
        # Provider bodies may contain account/key details. Report only a bounded category.
        text = str(exc).lower()
        code = None
        try:
            detail = json.loads(str(exc)).get("error", {})
            proposed = str(detail.get("code") or detail.get("type") or "")
            if proposed and all(c.isalnum() or c in "_-" for c in proposed):
                code = proposed[:100]
        except (ValueError, AttributeError):
            pass
        category = "authentication" if any(x in text for x in ("api_key", "unauthorized", "authentication", "401")) else "account quota" if code == "insufficient_quota" else "rate or request-size limit" if any(x in text for x in ("rate_limit", "429", "tokens per min")) else "model availability" if "model" in text else "provider connection"
        print(json.dumps({"ok": False, "providerCode": code, "error": f"The translation project's OpenAI request failed: {category}" + (f" ({code})" if code else "") + ". No model was substituted."}))
        return 0
    usage = dict(usage)
    usage["usd"] = round(call_cost(usage), 8)
    print(json.dumps({"ok": True, "value": value, "usage": usage, "connectionSha256": settings["sourceSha256"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, RuntimeError):
        print(json.dumps({"ok": False, "error": "The translation project's model connection could not be loaded. No source data or credentials were changed."}))
        raise SystemExit(2)
