"""
tests/test_phase2.py
Phase 2 单元测试：SQLite 存储与秒开删除、AI 教练缓存防重复扣费、网页设置脱敏持久化、跨对局弱点聚合与体检报告。
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import server  # noqa: E402
from coach_service import coach_service  # noqa: E402
from db import ReviewDatabase  # noqa: E402


def _make_sample_analysis(white: str = "KevinTangROC", black: str = "OpponentA") -> dict:
    return {
        "meta": {
            "white": white,
            "black": black,
            "white_elo": "1520",
            "black_elo": "1505",
            "result": "0-1",
            "date": "2026.12.19",
            "event": "Live Chess",
            "opening": "Italian Game",
            "depth": 14,
            "total_plies": 3,
            "initial_fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
            "focus_color": "white",
            "player_username": white,
            "source": "chesscom",
        },
        "summary": {
            "white_accuracy": 61.5,
            "black_accuracy": 94.2,
            "counts": {
                "white": {"Best": 1, "Blunder": 1, "Brilliant": 0, "Great": 0, "Excellent": 0, "Good": 0, "Miss": 0, "Inaccuracy": 0, "Mistake": 0},
                "black": {"Best": 1, "Blunder": 0, "Brilliant": 0, "Great": 0, "Excellent": 0, "Good": 0, "Miss": 0, "Inaccuracy": 0, "Mistake": 0},
            },
        },
        "initial_eval": {"eval_white": "+0.20", "white_win_pct": 51.8, "best_uci": "e2e4", "best_san": "e4"},
        "moves": [
            {
                "ply": 1,
                "move_number": 1,
                "color": "white",
                "phase": "opening",
                "fen_before": "fen0",
                "fen_after": "fen1",
                "played_uci": "e2e4",
                "played_san": "e4",
                "best_uci": "e2e4",
                "best_san": "e4",
                "best_line_san": ["e4", "e5"],
                "best_line_uci": ["e2e4", "e7e5"],
                "punishment_line_san": ["e5", "Nf3"],
                "punishment_line_uci": ["e7e5", "g1f3"],
                "eval_before_white": "+0.20",
                "eval_after_white": "+0.22",
                "white_win_before": 51.8,
                "white_win_after": 52.0,
                "mover_win_before": 51.8,
                "mover_win_after": 52.0,
                "win_loss_pct": 0.0,
                "accuracy": 100.0,
                "classification": "Best",
                "classification_zh": "最佳",
                "badge": "★",
                "color_hex": "#96bc4b",
                "piece_balance_note": "双方子力完全均衡",
            },
            {
                "ply": 2,
                "move_number": 1,
                "color": "black",
                "phase": "opening",
                "fen_before": "fen1",
                "fen_after": "fen2",
                "played_uci": "e7e5",
                "played_san": "e5",
                "best_uci": "e7e5",
                "best_san": "e5",
                "best_line_san": ["e5", "Nf3"],
                "best_line_uci": ["e7e5", "g1f3"],
                "punishment_line_san": ["Nf3", "Nc6"],
                "punishment_line_uci": ["g1f3", "b8c6"],
                "eval_before_white": "+0.22",
                "eval_after_white": "+0.20",
                "white_win_before": 52.0,
                "white_win_after": 51.8,
                "mover_win_before": 48.0,
                "mover_win_after": 48.2,
                "win_loss_pct": 0.0,
                "accuracy": 100.0,
                "classification": "Best",
                "classification_zh": "最佳",
                "badge": "★",
                "color_hex": "#96bc4b",
                "piece_balance_note": "双方子力完全均衡",
            },
            {
                "ply": 3,
                "move_number": 2,
                "color": "white",
                "phase": "middlegame",
                "fen_before": "fen2",
                "fen_after": "fen3",
                "played_uci": "d1h5",
                "played_san": "Qh5",
                "best_uci": "g1f3",
                "best_san": "Nf3",
                "best_line_san": ["Nf3", "Nc6", "Bb5"],
                "best_line_uci": ["g1f3", "b8c6", "f1b5"],
                "punishment_line_san": ["Nc6", "Bc4", "g6"],
                "punishment_line_uci": ["b8c6", "f1c4", "g7g6"],
                "eval_before_white": "+0.20",
                "eval_after_white": "-2.80",
                "white_win_before": 51.8,
                "white_win_after": 26.2,
                "mover_win_before": 51.8,
                "mover_win_after": 26.2,
                "win_loss_pct": 25.6,
                "accuracy": 23.0,
                "classification": "Blunder",
                "classification_zh": "败着",
                "badge": "??",
                "color_hex": "#fa412d",
                "piece_balance_note": "双方子力完全均衡",
            },
        ],
        "pgn": "1. e4 e5 2. Qh5 0-1",
    }


class TestPhase2Features(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmp.name) / "test_reviews.db"
        self.temp_db = ReviewDatabase(db_path=self.db_path)
        self._orig_db = server.review_db
        server.review_db = self.temp_db
        self.client = TestClient(server.app)

    def tearDown(self) -> None:
        server.review_db = self._orig_db
        self._tmp.cleanup()

    def test_sqlite_review_crud_and_weakness_aggregation(self) -> None:
        """测试复盘结果保存、历史列表、免引擎秒开、弱点阶段聚合与级联删除。"""
        sample = _make_sample_analysis()
        rev_id = self.temp_db.save_review(sample)
        self.assertGreater(rev_id, 0)

        # 列表接口
        r_list = self.client.get("/api/reviews")
        self.assertEqual(r_list.status_code, 200)
        self.assertEqual(r_list.json()["total"], 1)

        # 免引擎秒开详情接口
        r_detail = self.client.get(f"/api/reviews/{rev_id}")
        self.assertEqual(r_detail.status_code, 200)
        self.assertEqual(r_detail.json()["meta"]["white"], "KevinTangROC")
        self.assertEqual(len(r_detail.json()["moves"]), 3)

        # 跨对局弱点聚合：第 3 半步在中局走出 Blunder，worst_phase 必须为 middlegame
        r_wk = self.client.get("/api/stats/weaknesses")
        self.assertEqual(r_wk.status_code, 200)
        wk = r_wk.json()
        self.assertEqual(wk["total_games"], 1)
        self.assertEqual(wk["worst_phase"], "middlegame")
        self.assertEqual(wk["by_classification"]["Blunder"], 1)
        self.assertEqual(len(wk["representative_mistakes"]), 1)

        # AI 弱点体检报告接口（Mock LLM）
        with patch.object(
            coach_service,
            "generate_weakness_report",
            new=AsyncMock(return_value={"reply": "建议加强中局后翼战术防守训练。", "model": "mock-llm"}),
        ):
            r_rep = self.client.post("/api/coach/weakness_report")
            self.assertEqual(r_rep.status_code, 200)
            self.assertIn("中局", r_rep.json()["reply"])

        # 删除记录
        r_del = self.client.delete(f"/api/reviews/{rev_id}")
        self.assertEqual(r_del.status_code, 200)
        self.assertEqual(self.client.get("/api/reviews").json()["total"], 0)
        self.assertEqual(self.client.get("/api/stats/weaknesses").json()["total_error_moves"], 0)

    def test_coach_sqlite_cache_prevents_duplicate_api_calls(self) -> None:
        """测试同一局同一着法重复点击「解析当前步」直接读 SQLite 缓存秒回，绝不二次调用大模型。"""
        sample = _make_sample_analysis()
        rev_id = self.temp_db.save_review(sample)
        move3 = sample["moves"][2]

        mock_explain = AsyncMock(
            return_value={
                "reply": "过早出后容易被黑方 Nc6 与 Nf6 追击失先。",
                "model": "qwen2.5:7b",
                "structured_context": {},
            }
        )

        with patch.object(coach_service, "explain_move", new=mock_explain):
            # 第一次点击：未命中缓存，调用大模型 1 次
            r1 = self.client.post(
                "/api/coach/explain",
                json={"move": move3, "meta": sample["meta"], "review_id": rev_id},
            )
            self.assertEqual(r1.status_code, 200)
            self.assertFalse(r1.json()["cached"])
            self.assertEqual(mock_explain.await_count, 1)

            # 第二次重复点击同一着法：直接命中 SQLite 缓存，大模型调用次数保持为 1！
            r2 = self.client.post(
                "/api/coach/explain",
                json={"move": move3, "meta": sample["meta"], "review_id": rev_id},
            )
            self.assertEqual(r2.status_code, 200)
            self.assertTrue(r2.json()["cached"])
            self.assertEqual(r2.json()["reply"], r1.json()["reply"])
            self.assertEqual(mock_explain.await_count, 1)

            # 若用户发起多轮追问，则走实时调用，不读单步静态缓存
            r3 = self.client.post(
                "/api/coach/explain",
                json={
                    "move": move3,
                    "meta": sample["meta"],
                    "review_id": rev_id,
                    "question": "那先走 Bc4 可以吗？",
                    "chat_history": [{"role": "assistant", "content": r1.json()["reply"]}],
                },
            )
            self.assertEqual(r3.status_code, 200)
            self.assertFalse(r3.json()["cached"])
            self.assertEqual(mock_explain.await_count, 2)

    def test_settings_persistence_and_api_key_masking(self) -> None:
        """测试网页端设置保存至 SQLite 且绝不在任何接口回显明文 LLM_API_KEY。"""
        raw_secret = "sk-topsecret-phase2-key-998877"
        r_save = self.client.post(
            "/api/settings",
            json={
                "llm_base_url": "https://api.deepseek.com/v1",
                "llm_model": "deepseek-chat",
                "llm_api_key": raw_secret,
                "default_depth": 16,
            },
        )
        self.assertEqual(r_save.status_code, 200)
        self.assertNotIn(raw_secret, r_save.text)
        self.assertEqual(r_save.json()["default_depth"], 16)

        r_get = self.client.get("/api/settings")
        self.assertEqual(r_get.status_code, 200)
        self.assertNotIn(raw_secret, r_get.text)
        self.assertEqual(r_get.json()["llm_model"], "deepseek-chat")
        self.assertIn("****", r_get.json()["api_key_masked"])

        # 确认 SQLite 中确实持久化了该配置
        db_saved = self.temp_db.get_all_settings()
        self.assertEqual(db_saved["LLM_MODEL"], "deepseek-chat")
        self.assertEqual(db_saved["DEFAULT_ANALYSIS_DEPTH"], "16")


if __name__ == "__main__":
    unittest.main()
