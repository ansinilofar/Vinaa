import json
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from app.config import settings


class SupabaseRequestError(RuntimeError):
    pass


def request(path: str, *, method: str = "GET", body: bytes | None = None, content_type: str = "application/json", bearer: str | None = None, prefer: str | None = None):
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise SupabaseRequestError("Supabase server credentials are not configured.")
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {bearer or settings.supabase_service_role_key}",
        "Content-Type": content_type,
    }
    if prefer:
        headers["Prefer"] = prefer
    req = Request(f"{settings.supabase_url.rstrip('/')}/{path.lstrip('/')}", data=body, headers=headers, method=method)
    try:
        with urlopen(req, timeout=30) as response:
            data = response.read()
            return json.loads(data) if data else None
    except HTTPError as error:
        raise SupabaseRequestError(f"Supabase request failed with status {error.code}.") from error
    except (URLError, TimeoutError) as error:
        raise SupabaseRequestError("Could not connect to Supabase.") from error


def download_storage_object(path: str) -> bytes:
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise SupabaseRequestError("Supabase server credentials are not configured.")
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
    }
    req = Request(f"{settings.supabase_url.rstrip('/')}/storage/v1/object/question-papers/{quote(path.lstrip('/'), safe='/')}", headers=headers)
    try:
        with urlopen(req, timeout=60) as response:
            return response.read()
    except HTTPError as error:
        raise SupabaseRequestError(f"Supabase Storage download failed with status {error.code}.") from error
    except (URLError, TimeoutError) as error:
        raise SupabaseRequestError("Could not download the paper from Supabase Storage.") from error


def verify_admin(access_token: str) -> str:
    if not settings.supabase_url or not (settings.supabase_anon_key or settings.supabase_service_role_key):
        raise SupabaseRequestError("Supabase server credentials are not configured.")
    # Validate the caller's JWT with Supabase Auth; never trust IDs supplied by the browser.
    api_key = settings.supabase_anon_key or settings.supabase_service_role_key
    req = Request(
        f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
        headers={"apikey": api_key, "Authorization": f"Bearer {access_token}"},
    )
    try:
        with urlopen(req, timeout=15) as response:
            user = json.loads(response.read())
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as error:
        raise PermissionError("A valid signed-in session is required.") from error
    user_id = user.get("id")
    if not user_id:
        raise PermissionError("A valid signed-in session is required.")
    rows = request(f"rest/v1/admin_users?user_id=eq.{quote(user_id)}&select=user_id&limit=1")
    if not rows:
        raise PermissionError("Administrator access is required.")
    return user_id
