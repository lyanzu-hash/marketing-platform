"""Replace the offline consultation engine, preserving both clients' chat views."""
from pathlib import Path


def integrate(text: str) -> str:
    engine = text.index("function createVideoConsultation(")
    first = text.find("function vagueVideoFeedback(")
    start = engine if first == -1 else first
    end = text.index("\n}\n", engine) + 2
    code = Path(__file__).with_name("conversation-engine.js").read_text(encoding="utf-8")
    return text[:start] + code.rstrip() + text[end:]
