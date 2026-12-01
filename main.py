"""Root entry point so `uvicorn main:app` works from the project directory."""

import importlib.util
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent / "backend"
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

spec = importlib.util.spec_from_file_location("backend_main", BACKEND / "main.py")
if spec is None or spec.loader is None:
    raise ImportError(f"Cannot load FastAPI app from {BACKEND / 'main.py'}")

module = importlib.util.module_from_spec(spec)
sys.modules["backend_main"] = module
spec.loader.exec_module(module)

app = module.app
