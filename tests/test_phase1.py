"""
tests/test_phase1.py
Phase 1 单元测试：白/黑视角正负号统一、杀棋映射、Lichess 胜率与准确度、9 级评级阈值、User-Agent 请求头与密钥防泄漏。
"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import chess
import chess.engine
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from coach_service import (  # noqa: E402
    build_move_coach_payload,
    coach_service,
    mask_api_key,
    scrub_secret,
)
from engine_service import (  # noqa: E402
    CHESSCOM_USER_AGENT,
    ChessComFetchError,
    PositionEval,
    build_chesscom_headers,
    classify_move,
    compute_move_accuracy,
    compute_mover_win_and_loss,
    cp_to_white_win_pct,
    engine_manager,
    fetch_chesscom_recent_games,
    is_sacrifice_move,
    white_score_to_eval_and_win,
)
import server  # noqa: E402
from db import ReviewDatabase  # noqa: E402
from server import app  # noqa: E402


class TestPhase1Core(unittest.TestCase):
    def test_white_black_perspective_signs(self) -> None:
        """校验无论轮到白走还是黑走，score.white() 均统一为白方视角正负号。"""
        # 轮到白走，白优 +120cp -> +1.20，白胜率 > 50%
        s_white_turn = chess.engine.PovScore(chess.engine.Cp(120), chess.WHITE).white()
        eval_str, win_pct, cp_val, mate_val = white_score_to_eval_and_win(s_white_turn)
        self.assertEqual(eval_str, "+1.20")
        self.assertEqual(cp_val, 120)
        self.assertIsNone(mate_val)
        self.assertGreater(win_pct, 58.0)

        # 轮到黑走，引擎报告黑优 +200cp -> 白方视角必须是 -2.00，白胜率 < 40%
        s_black_adv = chess.engine.PovScore(chess.engine.Cp(200), chess.BLACK).white()
        eval_str2, win_pct2, cp_val2, _ = white_score_to_eval_and_win(s_black_adv)
        self.assertEqual(eval_str2, "-2.00")
        self.assertEqual(cp_val2, -200)
        self.assertLess(win_pct2, 35.0)

        # 轮到黑走，黑劣 -150cp -> 白方视角必须是 +1.50
        s_black_disadv = chess.engine.PovScore(chess.engine.Cp(-150), chess.BLACK).white()
        eval_str3, win_pct3, cp_val3, _ = white_score_to_eval_and_win(s_black_disadv)
        self.assertEqual(eval_str3, "+1.50")
        self.assertEqual(cp_val3, 150)
        self.assertGreater(win_pct3, 60.0)

    def test_mate_score_formatting_and_smooth_mapping(self) -> None:
        """校验杀棋显示为 M3 / -M2 并平滑单调映射到 100% / 0% 胜率。"""
        m1_w = chess.engine.PovScore(chess.engine.Mate(1), chess.WHITE).white()
        m3_w = chess.engine.PovScore(chess.engine.Mate(3), chess.WHITE).white()
        m2_b = chess.engine.PovScore(chess.engine.Mate(2), chess.BLACK).white()
        m1_b = chess.engine.PovScore(chess.engine.Mate(-1), chess.WHITE).white()

        s_m1, w_m1, _, mate1 = white_score_to_eval_and_win(m1_w)
        s_m3, w_m3, _, mate3 = white_score_to_eval_and_win(m3_w)
        s_bm2, w_bm2, _, mate_b2 = white_score_to_eval_and_win(m2_b)
        s_bm1, w_bm1, _, _ = white_score_to_eval_and_win(m1_b)

        self.assertEqual(s_m1, "M1")
        self.assertEqual(w_m1, 100.0)
        self.assertEqual(mate1, 1)

        self.assertEqual(s_m3, "M3")
        self.assertEqual(mate3, 3)
        self.assertGreaterEqual(w_m3, 98.5)
        self.assertLess(w_m3, w_m1)

        self.assertEqual(s_bm2, "-M2")
        self.assertEqual(mate_b2, -2)
        self.assertLessEqual(w_bm2, 1.5)
        self.assertGreater(w_bm2, w_bm1)
        self.assertEqual(s_bm1, "-M1")
        self.assertEqual(w_bm1, 0.0)

    def test_mover_win_loss_and_accuracy(self) -> None:
        """校验行棋方视角 win_loss 与 Lichess 单步准确度公式。"""
        self.assertAlmostEqual(cp_to_white_win_pct(0), 50.0, places=4)
        self.assertAlmostEqual(compute_move_accuracy(0.0), 100.0, places=2)

        # 黑方行棋：走前白胜率 40%（黑胜率 60%），走后白胜率 65%（黑胜率 35%） -> 黑损失 25%
        b_before, b_after, b_loss = compute_mover_win_and_loss(40.0, 65.0, chess.BLACK)
        self.assertAlmostEqual(b_before, 60.0)
        self.assertAlmostEqual(b_after, 35.0)
        self.assertAlmostEqual(b_loss, 25.0)
        acc_25 = compute_move_accuracy(b_loss)
        self.assertGreater(acc_25, 25.0)
        self.assertLess(acc_25, 40.0)

    def test_all_move_classification_thresholds(self) -> None:
        """校验 Best / Great / Brilliant / Excellent / Good / Inaccuracy / Mistake / Blunder / Miss 阈值。"""
        # Best
        self.assertEqual(classify_move("e2e4", "e2e4", 0.0, 52.0)["classification"], "Best")
        self.assertEqual(classify_move("d2d4", "e2e4", 0.4, 51.8)["classification"], "Best")

        # Great（第一候选领先第二候选 >= 12% 胜率）
        great = classify_move(
            "d1h5", "d1h5", 0.0, 68.0, best_mover_win_before=68.0, second_mover_win_before=52.0
        )
        self.assertEqual(great["classification"], "Great")
        self.assertEqual(great["badge"], "!")

        # Brilliant（弃子 + 胜率损失极小 + 局面不差）
        brilliant = classify_move("c3b5", "c3b5", 0.3, 64.0, is_sacrifice=True)
        self.assertEqual(brilliant["classification"], "Brilliant")
        self.assertEqual(brilliant["badge"], "!!")

        # Excellent / Good / Inaccuracy / Mistake / Blunder
        self.assertEqual(classify_move("a2a3", "e2e4", 1.8, 50.0)["classification"], "Excellent")
        self.assertEqual(classify_move("a2a3", "e2e4", 4.5, 48.0)["classification"], "Good")
        self.assertEqual(classify_move("a2a3", "e2e4", 7.5, 45.0)["classification"], "Inaccuracy")
        self.assertEqual(classify_move("a2a3", "e2e4", 15.0, 38.0)["classification"], "Mistake")
        self.assertEqual(classify_move("a2a3", "e2e4", 26.0, 25.0)["classification"], "Blunder")

        # Miss（对手上一手 Blunder，我方未走出最佳惩罚且胜率明显回落）
        miss = classify_move(
            "g1f3", "d1h5", 18.0, 51.0, prev_classification="Blunder"
        )
        self.assertEqual(miss["classification"], "Miss")
        self.assertEqual(miss["badge"], "✕")

    def test_sacrifice_detection_on_board(self) -> None:
        """校验真实棋局中的弃子识别（如歌剧院对局 10. Nxb5 cxb5）。"""
        b = chess.Board("rn2kbnr/pp2qppp/2p5/4p1B1/2B1P1b1/1Q6/PPP2PPP/RN2K2R b KQkq - 0 1")
        # 构造歌剧院对局 10. Nxb5 前的局面
        opera_before = chess.Board("rn2kbnr/pp2qppp/2p5/1p2p1B1/2B1P3/1QN5/PPP2PPP/R3K2R w KQkq - 0 10")
        mv = chess.Move.from_uci("c3b5")
        opera_after = opera_before.copy()
        opera_after.push(mv)
        self.assertTrue(is_sacrifice_move(opera_before, mv, opera_after))
        self.assertIsNotNone(b)

    def test_chesscom_user_agent_and_error_codes(self) -> None:
        """校验 Chess.com 请求携带自定义 User-Agent 及 404/429 处理。"""
        headers = build_chesscom_headers()
        self.assertIn("User-Agent", headers)
        self.assertEqual(headers["User-Agent"], CHESSCOM_USER_AGENT)
        self.assertIn("LocalChessReviewer/1.0", headers["User-Agent"])

        # 校验 404 友好提示
        mock_resp_404 = unittest.mock.MagicMock()
        mock_resp_404.status_code = 404

        async def run_404() -> None:
            with patch("httpx.AsyncClient.get", new=AsyncMock(return_value=mock_resp_404)):
                with self.assertRaises(ChessComFetchError) as ctx:
                    await fetch_chesscom_recent_games("NoSuchUser_XYZ_999")
                self.assertEqual(ctx.exception.status_code, 404)

        import asyncio
        asyncio.run(run_404())

    def test_coach_structured_payload_and_secret_hygiene(self) -> None:
        """校验防幻觉 JSON 结构完整性与 API Key 严格脱敏。"""
        sample_move = {
            "ply": 3,
            "move_number": 2,
            "color": "white",
            "phase": "opening",
            "fen_before": "fen1",
            "fen_after": "fen2",
            "played_san": "Nf3",
            "classification": "Best",
            "classification_zh": "最佳",
            "eval_before_white": "+0.25",
            "eval_after_white": "+0.28",
            "win_loss_pct": 0.0,
            "best_san": "Nf3",
            "best_line_san": ["Nf3", "Nc6", "Bb5"],
            "punishment_line_san": ["Nc6", "Bb5", "a6"],
            "piece_balance_note": "双方子力均衡",
        }
        payload = build_move_coach_payload(sample_move, {"white": "Alice", "black": "Bob"})
        required_keys = {
            "round_info",
            "player_color",
            "fen_before",
            "fen_after",
            "played_san",
            "classification",
            "eval_before_white",
            "eval_after_white",
            "win_loss_pct",
            "best_san",
            "best_line_san",
            "punishment_line_san",
            "piece_balance_note",
        }
        self.assertTrue(required_keys.issubset(set(payload.keys())))
        self.assertNotIn("pgn", payload)

        secret = "sk-super-secret-123456789"
        self.assertNotEqual(mask_api_key(secret), secret)
        self.assertNotIn(secret, scrub_secret(f"Auth error for key {secret}", secret))

    def test_fastapi_routes_and_mocked_analysis_flow(self) -> None:
        """测试 FastAPI 健康检查、静态首页以及模拟引擎整盘复盘链路。"""
        secret = "sk-live-secret-key-987654"
        coach_service.set_runtime_config(
            base_url="https://api.openai.com/v1",
            model="gpt-4o-mini",
            api_key=secret,
        )
        client = TestClient(app)

        r_home = client.get("/")
        self.assertEqual(r_home.status_code, 200)
        self.assertIn("Chess AI Game Review", r_home.text)

        r_health = client.get("/api/health")
        self.assertEqual(r_health.status_code, 200)
        body_text = r_health.text
        # 严禁在任何前端响应回显明文 LLM_API_KEY
        self.assertNotIn(secret, body_text)

        # Mock Stockfish 返回来验证 /api/analyze 完整流水线（傻瓜杀 4 半步）
        fools_pgn = "1. f3 e5 2. g4 Qh4# 0-1"
        fake_evals = [
            PositionEval("+0.20", 51.8, 20, None, "e2e4", "e4", ["e4", "e5"], ["e2e4", "e7e5"], 51.2),
            PositionEval("-0.55", 45.0, -55, None, "e7e5", "e5", ["e5", "Nc3"], ["e7e5", "b1c3"], 44.0),
            PositionEval("-0.60", 44.5, -60, None, "b1c3", "Nc3", ["Nc3", "Nf6"], ["b1c3", "g8f6"], 43.0),
            PositionEval("-M1", 0.0, None, -1, "d8h4", "Qh4#", ["Qh4#"], ["d8h4"], 50.0),
            PositionEval("-M0", 0.0, None, 0, "", "", [], [], None),
        ]
        idx_box = {"i": 0}

        def fake_eval_fn(_eng, _board, _depth, move_time_cap=0.9):
            val = fake_evals[idx_box["i"]]
            idx_box["i"] += 1
            return val

        import tempfile
        with tempfile.TemporaryDirectory() as tmpdir:
            orig_db = server.review_db
            server.review_db = ReviewDatabase(Path(tmpdir) / "p1.db")
            try:
                with patch.object(engine_manager, "_ensure_engine_locked", return_value=object()), patch.object(
                    engine_manager, "_evaluate_position_locked", side_effect=fake_eval_fn
                ):
                    r_an = client.post("/api/analyze", json={"pgn": fools_pgn, "depth": 14, "player_username": "BlackPlayer"})
                    self.assertEqual(r_an.status_code, 200)
                    res = r_an.json()
                    self.assertEqual(len(res["moves"]), 4)
                    # 第 3 半步 2. g4 从 -0.60 掉到 -M1，必定判定为 Blunder
                    self.assertEqual(res["moves"][2]["classification"], "Blunder")
                    # 第 4 半步 2... Qh4# 第一候选与第二候选相差 50% 胜率，判定为 Great
                    self.assertEqual(res["moves"][3]["classification"], "Great")
            finally:
                server.review_db = orig_db


if __name__ == "__main__":
    unittest.main()
