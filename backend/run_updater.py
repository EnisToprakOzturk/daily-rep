"""Entry point for the "DailyRep Update" task: uv run --no-project python backend\\run_updater.py (from the repo root).

WHY a script and not `python -m app.updater`: -m needs the backend folder as the working directory, and from there
uv runs backend/.venv even with --no-project; the updater must not, because it replaces that venv.
"""
import sys

from app.updater import main

if __name__ == "__main__":
    sys.exit(main())
