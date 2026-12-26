"""Makes the knowledge base's own maths checker importable. Read-only."""

import os
import sys
from pathlib import Path


def knowledge_dir() -> Path:
    configured = os.environ.get("KNOWLEDGE_DIR")
    if configured:
        return Path(configured)
    return Path(__file__).resolve().parents[4] / "knowledge_base" / "knowledge"


sys.path.append(str(knowledge_dir() / "quadratics"))

from kcaa_math import check_answer, discriminant, parse_equation  # noqa: E402

__all__ = ["check_answer", "discriminant", "knowledge_dir", "parse_equation"]
