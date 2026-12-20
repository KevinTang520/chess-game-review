"""Verify coach preferences and language-specific caching without contacting a provider."""
from tempfile import TemporaryDirectory
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

import server
from db import ReviewDatabase


class CoachLanguageTests(unittest.TestCase):
    move = {"ply": 1, "played_uci": "e2e4", "played_san": "e4", "best_san": "e4"}

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        db = ReviewDatabase(Path(directory.name) / "test.db")
        self.enterContext(patch.object(server, "review_db", db))
        self.provider = AsyncMock(side_effect=self.reply)
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=self.provider)))
        self.enterContext(patch.object(server.coach_service, "_build_client", return_value=(client, "test-model", "")))
        self.client = TestClient(server.app)

    @staticmethod
    def reply(*, messages, **kwargs):
        prompt = messages[0]["content"]
        responses = {
            "Write the entire response in Simplified Chinese": "控制中心",
            "Write the entire response in Traditional Chinese": "控制中心的棋勢",
            "Write the entire response in English": "Control the center.",
        }
        for prefix, response in responses.items():
            if prompt.startswith(prefix):
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=response))])
        raise AssertionError("Missing coach language instruction")

    def test_move_and_summary_caches_are_isolated_by_language(self):
        for path, payload in [
            ("/api/coach/explain", {"move": self.move}),
            ("/api/coach/summary", {"moves": [self.move]}),
        ]:
            first = self.client.post(path, json=payload).json()
            english = self.client.post(path + "?locale=en", json=payload).json()
            traditional = self.client.post(path + "?locale=zh-TW", json=payload).json()
            self.assertEqual([first["reply"], english["reply"], traditional["reply"]],
                             ["控制中心", "Control the center.", "控制中心的棋勢"])
            self.assertFalse(english["cached"])
            self.assertTrue(self.client.post(path + "?locale=en", json=payload).json()["cached"])
        self.assertEqual(self.provider.await_count, 6)

    def test_followup_and_reports_use_selected_language(self):
        response = self.client.post("/api/coach/explain?locale=en", json={
            "move": self.move,
            "question": "這步棋好在哪裡？",
            "chat_history": [{"role": "assistant", "content": "保持優勢。"}],
        })
        self.assertEqual(response.json()["reply"], "Control the center.")
        self.assertEqual(response.json()["cached"], False)
        self.assertEqual(self.client.post("/api/coach/explain?locale=invalid", json={"move": self.move}).status_code, 422)

        with patch.object(server.review_db, "get_weakness_stats", return_value={"total_games": 1}):
            weakness = self.client.post("/api/coach/weakness_report?locale=zh-TW").json()
            self.assertEqual(weakness["reply"], "控制中心的棋勢")

        with patch.object(server, "tactical_stats", return_value={"games": 1}), patch.object(
            server.tactics, "coach_payload", return_value={"games": 1}
        ):
            english = self.client.post("/api/coach/tactics?locale=en").json()
            simplified = self.client.post("/api/coach/tactics").json()
            self.assertEqual(english["reply"], "Control the center.")
            self.assertEqual(simplified["reply"], "控制中心")
            self.assertTrue(self.client.post("/api/coach/tactics?locale=en").json()["cached"])
