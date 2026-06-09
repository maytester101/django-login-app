#!/usr/bin/env python
"""Vercel build: require a real Postgres URL, then migrate (avoid silent SQLite migrate)."""
import os
import subprocess
import sys

# Keep in sync with config.settings._database_url() key list.
DB_ENV_KEYS = (
    "DATABASE_URL",
    "DATABASE_URL_UNPOOLED",
    "POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "NEON_DATABASE_URL",
    "DATABASE_URL_POSTGRES_PRISMA_URL",
    "DATABASE_URL_POSTGRES_URL",
    "DATABASE_URL_POSTGRES_URL_NON_POOLING",
)


def _valid_db_url(value: str) -> bool:
    s = value.strip().lower()
    if not s:
        return False
    if "..." in s and s.startswith("postgres"):
        return False
    if s in ("postgresql://...", "postgres://..."):
        return False
    return True


def _db_env_key() -> str | None:
    for key in DB_ENV_KEYS:
        v = os.environ.get(key)
        if v and _valid_db_url(v):
            return key
    return None


def _print_build_diagnostics() -> None:
    print("Vercel build diagnostics:", file=sys.stderr)
    print(f"  DJANGO_SECRET_KEY set: {bool((os.environ.get('DJANGO_SECRET_KEY') or '').strip())}", file=sys.stderr)
    for key in DB_ENV_KEYS:
        v = os.environ.get(key)
        if not v or not v.strip():
            status = "missing"
        elif _valid_db_url(v):
            status = "set (valid)"
        else:
            status = "set (placeholder/invalid)"
        print(f"  {key}: {status}", file=sys.stderr)


def main() -> int:
    on_vercel = bool(os.environ.get("VERCEL"))
    db_key = _db_env_key()

    if on_vercel and not db_key:
        print(
            "Build error: No Postgres URL for this build. Link Neon to django-login-api and "
            "ensure DATABASE_URL (or DATABASE_URL_UNPOOLED / POSTGRES_URL) is available for "
            "Production builds (Vercel → Settings → Environment Variables → check Builds), "
            "then redeploy.",
            file=sys.stderr,
        )
        _print_build_diagnostics()
        return 1

    if on_vercel and not (os.environ.get("DJANGO_SECRET_KEY") or "").strip():
        print(
            "Build error: DJANGO_SECRET_KEY is required on Vercel. Add it under "
            "Settings → Environment Variables (Production, enabled for Builds), then redeploy.",
            file=sys.stderr,
        )
        _print_build_diagnostics()
        return 1

    if db_key:
        print(f"Using database env var: {db_key}", file=sys.stderr)

    try:
        subprocess.check_call([sys.executable, "manage.py", "migrate", "--noinput"])
    except subprocess.CalledProcessError:
        print(
            "Build error: manage.py migrate failed. Confirm Neon is linked, the connection "
            "string is valid, and the database is reachable from Vercel builds.",
            file=sys.stderr,
        )
        if on_vercel:
            _print_build_diagnostics()
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
