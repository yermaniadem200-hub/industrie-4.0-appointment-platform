import os
from collections.abc import Generator
from pathlib import Path
from urllib.parse import quote, urlparse, urlunparse

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv(Path(__file__).resolve().parent / ".env")
load_dotenv()


def _normalize_database_url(raw: str) -> str:
    parsed = urlparse(raw)
    if not parsed.password:
        return raw
    password = parsed.password
    if "%" not in password or any(ch in password for ch in "+@:/#"):
        password = quote(password, safe="")
    netloc = parsed.hostname or ""
    if parsed.username:
        auth = f"{quote(parsed.username, safe='')}:{password}"
        netloc = f"{auth}@{netloc}"
    if parsed.port:
        netloc = f"{netloc}:{parsed.port}"
    return urlunparse(parsed._replace(netloc=netloc))


DATABASE_URL = os.getenv("DATABASE_URL") or os.getenv("DATABASE_URL_3")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL or DATABASE_URL_3 must be set")

DATABASE_URL = _normalize_database_url(DATABASE_URL)

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
    connect_args={"sslmode": "require"} if "sslmode=" in DATABASE_URL else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db() -> Generator:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
