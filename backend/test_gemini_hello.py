"""Check that Gemini answers a single bonjour. Does not touch the application UI."""

from __future__ import annotations

import os
import warnings
from pathlib import Path

from dotenv import load_dotenv

warnings.filterwarnings("ignore", message="Field name .* shadows an attribute in parent")
from google import genai

load_dotenv(Path(__file__).resolve().parent / ".env")

API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.6-flash").strip() or "gemini-3.6-flash"


def _reply_text(response) -> str:
    chunks: list[str] = []
    for candidate in response.candidates or []:
        content = getattr(candidate, "content", None)
        for part in getattr(content, "parts", None) or []:
            text = getattr(part, "text", None)
            if text:
                chunks.append(text)
    return "".join(chunks).strip()


def main() -> int:
    if not API_KEY:
        print("GEMINI_API_KEY est absente de backend/.env")
        return 1

    client = genai.Client(api_key=API_KEY)
    response = client.models.generate_content(
        model=MODEL,
        contents="bonjour",
    )
    reply = _reply_text(response)
    if not reply:
        print(f"Le modèle {MODEL} n'a renvoyé aucun texte.")
        return 1

    print(f"model={MODEL}")
    print(reply)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        message = str(exc).replace(API_KEY, "[clé masquée]") if API_KEY else str(exc)
        print(f"Échec de l'appel Gemini : {message}")
        raise SystemExit(1) from None
