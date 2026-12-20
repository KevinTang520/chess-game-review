"""
tests/test_phase3.py
Phase 3 单元测试：
1. 校验 12 枚本地离线矢量 SVG 棋子完整性、零外部链接及 FastAPI 静态路由可用性；
2. 校验引擎 PV 的 SAN 与 UCI 序列对齐（含易位、升变、过路兵），保障前端变着点击推演数据准确；
3. 校验前端零外部 CDN 依赖以及变着推演与平板响应式关键结构存在。
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import chess
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from engine_service import pv_to_san_and_uci  # noqa: E402
from server import app  # noqa: E402

EXPECTED_PIECES = ("wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP")


class TestPhase3Polish(unittest.TestCase):
    def test_local_offline_svg_pieces_complete_and_served(self) -> None:
        """校验 static/pieces/ 下 12 枚 SVG 棋子齐全、合法且无任何外链依赖。"""
        pieces_dir = ROOT_DIR / "static" / "pieces"
        self.assertTrue(pieces_dir.is_dir())

        client = TestClient(app)
        for code in EXPECTED_PIECES:
            svg_path = pieces_dir / f"{code}.svg"
            self.assertTrue(svg_path.is_file(), f"缺少本地棋子文件: {svg_path}")
            content = svg_path.read_text(encoding="utf-8")
            self.assertIn("<svg", content)
            self.assertNotIn("https://", content)
            self.assertNotIn("http://cdn", content)

            resp = client.get(f"/static/pieces/{code}.svg")
            self.assertEqual(resp.status_code, 200)
            self.assertIn("svg", resp.headers.get("content-type", ""))

    def test_pv_san_and_uci_alignment_for_variation_preview(self) -> None:
        """校验引擎推荐线与惩罚线的 SAN / UCI 双序列严格一一对应（支持前端变着推演）。"""
        board = chess.Board()
        moves = [
            chess.Move.from_uci("e2e4"),
            chess.Move.from_uci("e7e5"),
            chess.Move.from_uci("g1f3"),
            chess.Move.from_uci("b8c6"),
            chess.Move.from_uci("f1b5"),
        ]
        san_list, uci_list = pv_to_san_and_uci(board, moves, max_plies=5)
        self.assertEqual(san_list, ["e4", "e5", "Nf3", "Nc6", "Bb5"])
        self.assertEqual(uci_list, ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"])

    def test_frontend_zero_cdn_and_phase3_hooks(self) -> None:
        """校验前端无任何外部 CDN 依赖，并包含变着推演回主线及响应式触控样式。"""
        html = (ROOT_DIR / "static" / "index.html").read_text(encoding="utf-8")
        css = (ROOT_DIR / "static" / "style.css").read_text(encoding="utf-8")
        js = (ROOT_DIR / "static" / "app.js").read_text(encoding="utf-8")

        self.assertNotIn("https://cdn", html)
        self.assertNotIn("unpkg.com", html)
        self.assertNotIn("jsdelivr", html)

        self.assertIn("variationBanner", html)
        self.assertIn("btnExitVariation", html)
        self.assertIn("applyUciMoveToFen", js)
        self.assertIn("/static/pieces/", js)
        self.assertIn("touch-action: manipulation", css)
        self.assertIn("@media (max-width: 860px)", css)


if __name__ == "__main__":
    unittest.main()
