import json
import logging
from dataclasses import dataclass
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.config import settings

logger = logging.getLogger(__name__)


class AIUnavailable(RuntimeError):
    pass


@dataclass
class AIResult:
    provider: str
    model: str
    value: dict[str, Any]
    input_tokens: int | None
    output_tokens: int | None


def _provider_configs() -> dict[str, tuple[str, str, str]]:
    configs = {}
    if settings.cloudflare_account_id and settings.cloudflare_api_token:
        base = f"https://api.cloudflare.com/client/v4/accounts/{settings.cloudflare_account_id}/ai/v1"
        configs["cloudflare"] = (base, settings.cloudflare_api_token, settings.cloudflare_model)
    if settings.ai_allow_billed_providers and settings.groq_api_key:
        configs["groq"] = ("https://api.groq.com/openai/v1", settings.groq_api_key, settings.groq_model)
    return configs


def _call(provider: str, base_url: str, api_key: str, model: str, messages: list[dict[str, str]]) -> AIResult:
    request_body = {
        "model": model,
        "messages": messages,
        "temperature": 0,
        "max_tokens": 800,
    }
    if provider == "groq":
        request_body["response_format"] = {"type": "json_object"}
    payload = json.dumps(request_body).encode()
    req = Request(
        f"{base_url}/chat/completions",
        data=payload,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(req, timeout=35) as response:
            result = json.loads(response.read())
    except HTTPError as error:
        raise AIUnavailable(f"{provider} returned HTTP {error.code}.") from error
    except (URLError, TimeoutError) as error:
        raise AIUnavailable(f"{provider} could not be reached.") from error
    try:
        content = result["choices"][0]["message"]["content"]
        value = json.loads(content)
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as error:
        raise AIUnavailable(f"{provider} returned an invalid structured response.") from error
    usage = result.get("usage") or {}
    return AIResult(provider, model, value, usage.get("prompt_tokens"), usage.get("completion_tokens"))


def complete_json(system_message: str, user_message: str) -> AIResult:
    if not settings.ai_enabled:
        raise AIUnavailable("AI analysis is disabled by the server administrator.")
    configs = _provider_configs()
    order = [name.strip() for name in settings.ai_provider_order.split(",") if name.strip()]
    messages = [{"role": "system", "content": system_message}, {"role": "user", "content": user_message}]
    failures = []
    for name in order:
        config = configs.get(name)
        if not config:
            continue
        try:
            return _call(name, *config, messages)
        except AIUnavailable as error:
            failures.append(str(error))
            logger.warning("AI provider %s failed: %s", name, error)
    if not configs:
        raise AIUnavailable("No AI provider is enabled with server credentials.")
    raise AIUnavailable("All configured AI providers are unavailable." + (" " + "; ".join(failures) if failures else ""))
