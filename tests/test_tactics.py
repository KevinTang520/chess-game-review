import unittest
from unittest.mock import Mock, patch, AsyncMock
import chess
from fastapi.testclient import TestClient
import server
from tactics import patterns, summarize, coach_payload


class TestTactics(unittest.TestCase):
    def setUp(self):
        board = chess.Board()
        board.push_san("f3")
        board.push_san("e5")
        fen = board.fen()
        board.push_san("g4")
        self.db = Mock()
        self.db.review_headers.return_value = []
        self.db.list_reviews.return_value = [
            dict(id=1, player_username="Me", white="me", black="Other",
                 white_elo="700", black_elo="800", date_played="2026.12.19")]
        self.db.get_review.return_value = {"moves": [
            dict(color="white", ply=3, move_number=2, fen_before=fen, fen_after=board.fen(),
                 played_uci="g2g4", played_san="g4", punishment_line_uci=["d8h4"])]}

    def test_allowed_mate(self):
        stats = summarize(self.db, "ME")
        self.assertEqual(stats["found"]["you"]["hits"], 0)
        self.assertEqual(stats["allowed"]["you"]["counts"]["mate"], 1)
        self.assertEqual(stats["allowed"]["examples"]["mate"][0]["ply"], 3)
        self.assertNotIn("Other", str(coach_payload(stats)))

    def test_filters(self):
        self.assertEqual(summarize(self.db, side="black")["games"], 0)
        self.assertEqual(summarize(self.db, "unknown")["games"], 0)
        self.db.list_reviews.return_value[0]["white_elo"] = "?"
        self.assertEqual(summarize(self.db)["peers"], 0)

    def test_fork_pin_and_discovery(self):
        self.assertIn("fork", patterns("r3k3/8/8/1N6/8/8/8/1K6 w - - 0 1", "b5c7"))
        self.assertIn("pin", patterns("4k3/4n3/8/8/8/8/8/K2R4 w - - 0 1", "d1e1"))
        self.assertIn("discovery", patterns("4k3/8/8/8/8/8/4B3/K3R3 w - - 0 1", "e2d3"))

    def test_cache_and_privacy(self):
        self.db.get_coach_cache.side_effect = [None, {"reply": "ok"}]
        with patch.object(server, "review_db", self.db), patch.object(
            server.coach_service, "tactics_report", new_callable=AsyncMock,
            return_value={"model":"mock", "reply":"ok"}) as report:
            client = TestClient(server.app)
            self.assertFalse(client.post("/api/coach/tactics").json()["cached"])
            self.assertTrue(client.post("/api/coach/tactics").json()["cached"])
            report.assert_awaited_once()
            self.assertNotIn("g2g4", str(report.call_args))
            self.assertNotIn("Me", str(report.call_args))
