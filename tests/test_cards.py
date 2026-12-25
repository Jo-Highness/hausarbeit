"""Statische Prüfungen der ohne Build ausgelieferten Lovelace-Karten."""

from __future__ import annotations

from pathlib import Path
import re

import pytest

import custom_components.hausarbeit as integration

FRONTEND = Path(integration.__file__).parent / "frontend"
CARDS = sorted(FRONTEND.glob("hausarbeit-*-card.js"))
START = "// --- Datenabgleich"
END = "// --- Ende Datenabgleich"


def test_live_data_block_is_identical():
    """Die Karten sind eigenständige Module; der gemeinsame Block darf nicht auseinanderlaufen."""
    assert len(CARDS) == 3
    blocks = set()
    for card in CARDS:
        text = card.read_text(encoding="utf-8")
        blocks.add(text[text.index(START) : text.index(END)])
    assert len(blocks) == 1


@pytest.mark.parametrize("card", CARDS, ids=lambda c: c.stem)
def test_card_translations_complete(card):
    """Jede Karte hat in de/en/es dieselben Schlüssel und nutzt nur vorhandene."""
    text = card.read_text(encoding="utf-8")
    table = text[text.index("const STRINGS = {") : text.index("\n};\n")]
    keys = {
        lang: set(re.findall(r"^    (\w+):", body, re.M))
        for lang, body in re.findall(r"^  (de|en|es): \{\n(.*?)^  \},", table, re.M | re.S)
    }
    assert set(keys) == {"de", "en", "es"}
    assert keys["de"] == keys["en"] == keys["es"]
    used = set(re.findall(r"_t\(\s*\"(\w+)\"", text))
    assert used <= keys["en"]
