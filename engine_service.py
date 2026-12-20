"""
engine_service.py
Stockfish 同步线程安全封装、Lichess 胜率与准确度计算、9 级着法分类、Chess.com 对局拉取。
"""

from __future__ import annotations

import asyncio
import io
import math
import os
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional, Callable

import chess
import chess.engine
import chess.pgn
import httpx

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_ENGINE_REL = "engine/stockfish.exe"
ALLOWED_DEPTHS = (12, 14, 16, 18)
CHESSCOM_USER_AGENT = "LocalChessReviewer/1.0 (contact: local-user@example.com)"

PIECE_VALUES: dict[chess.PieceType, int] = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}

PIECE_NAMES_ZH: dict[chess.PieceType, str] = {
    chess.PAWN: "兵",
    chess.KNIGHT: "马",
    chess.BISHOP: "象",
    chess.ROOK: "车",
    chess.QUEEN: "后",
}

CLASSIFICATION_META: dict[str, dict[str, str]] = {
    "Brilliant": {"zh": "妙手", "badge": "!!", "color": "#1baca6"},
    "Great": {"zh": "好棋", "badge": "!", "color": "#5c8bb0"},
    "Best": {"zh": "最佳", "badge": "★", "color": "#96bc4b"},
    "Excellent": {"zh": "优秀", "badge": "👍", "color": "#96bc4b"},
    "Good": {"zh": "良好", "badge": "✓", "color": "#97af8b"},
    "Miss": {"zh": "错失", "badge": "✕", "color": "#ff7769"},
    "Inaccuracy": {"zh": "欠妥", "badge": "?!", "color": "#f7c631"},
    "Mistake": {"zh": "失误", "badge": "?", "color": "#ffa459"},
    "Blunder": {"zh": "败着", "badge": "??", "color": "#fa412d"},
}


class StockfishNotFoundError(FileNotFoundError):
    """未找到 Stockfish 可执行文件时抛出的友好中文异常。"""


class ChessComFetchError(Exception):
    """Chess.com 公开 API 拉取失败时抛出的带状态码异常。"""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def resolve_stockfish_path(custom_path: Optional[str] = None) -> Path:
    """解析 Stockfish 路径：优先环境变量/配置路径，其次自动扫描 engine/ 目录下的 stockfish*.exe。"""
    raw = (custom_path or os.getenv("STOCKFISH_PATH") or DEFAULT_ENGINE_REL).strip()
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = BASE_DIR / candidate
    if candidate.is_file():
        return candidate

    engine_dir = BASE_DIR / "engine"
    if engine_dir.is_dir():
        matches = sorted(engine_dir.glob("stockfish*.exe"))
        if matches:
            return matches[0]

    return candidate


def cp_to_white_win_pct(cp: float) -> float:
    """Lichess 公开厘兵转白方胜率公式 (0 ~ 100)。"""
    clamped = max(-4000.0, min(4000.0, float(cp)))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * clamped)) - 1.0)


def white_score_to_eval_and_win(
    white_score: chess.engine.Score,
) -> tuple[str, float, Optional[int], Optional[int]]:
    """
    将已经过 score.white() 转换的白方视角分数统一格式化为：
    (显示文本 eval_str, 白方胜率 white_win_pct, cp_white, mate_white)
    杀棋格式为 M3 / -M2，并平滑单调映射到 ~100% / ~0%。
    """
    if white_score.is_mate():
        mate_num = white_score.mate() or 0
        is_white_mating = white_score > chess.engine.Cp(0)
        if is_white_mating:
            abs_m = abs(mate_num)
            eval_str = f"M{abs_m}"
            win_pct = 100.0 if abs_m <= 1 else max(98.5, 100.0 - (abs_m - 1) * 0.15)
            return eval_str, round(win_pct, 4), None, abs_m
        else:
            abs_m = abs(mate_num)
            eval_str = f"-M{abs_m}"
            win_pct = 0.0 if abs_m <= 1 else min(1.5, (abs_m - 1) * 0.15)
            return eval_str, round(win_pct, 4), None, -abs_m

    cp_val = white_score.score()
    if cp_val is None:
        cp_val = 0
    eval_str = f"{cp_val / 100.0:+.2f}"
    win_pct = cp_to_white_win_pct(cp_val)
    return eval_str, round(win_pct, 4), int(cp_val), None


def compute_mover_win_and_loss(
    white_win_before: float,
    white_win_after: float,
    mover_color: chess.Color,
) -> tuple[float, float, float]:
    """站在当前行棋方视角计算走前胜率、走后胜率与胜率损失 win_loss。"""
    if mover_color == chess.WHITE:
        before_m = white_win_before
        after_m = white_win_after
    else:
        before_m = 100.0 - white_win_before
        after_m = 100.0 - white_win_after
    win_loss = max(0.0, before_m - after_m)
    return round(before_m, 4), round(after_m, 4), round(win_loss, 4)


def compute_move_accuracy(win_loss: float) -> float:
    """Lichess 单步准确度公开公式 (0 ~ 100)。"""
    raw = 103.1668 * math.exp(-0.04354 * max(0.0, float(win_loss))) - 3.1669
    return round(max(0.0, min(100.0, raw)), 2)


def detect_game_phase(board: chess.Board, ply: int) -> str:
    """根据子力总值与回合数判断阶段：opening / middlegame / endgame。"""
    non_pawn_material = 0
    for pt in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN):
        cnt = len(board.pieces(pt, chess.WHITE)) + len(board.pieces(pt, chess.BLACK))
        non_pawn_material += cnt * PIECE_VALUES[pt]

    if non_pawn_material <= 20:
        return "endgame"
    if ply <= 20:
        return "opening"
    return "middlegame"


def describe_piece_balance(board: chess.Board) -> str:
    """生成客观子力对比说明，辅助 AI 教练避免子力幻觉。"""
    white_total = 0
    black_total = 0
    diffs: list[str] = []

    for pt in (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT, chess.PAWN):
        w_cnt = len(board.pieces(pt, chess.WHITE))
        b_cnt = len(board.pieces(pt, chess.BLACK))
        white_total += w_cnt * PIECE_VALUES[pt]
        black_total += b_cnt * PIECE_VALUES[pt]
        if w_cnt != b_cnt:
            side = "白多" if w_cnt > b_cnt else "黑多"
            diffs.append(f"{side}{abs(w_cnt - b_cnt)}{PIECE_NAMES_ZH[pt]}")

    net = white_total - black_total
    if net == 0 and not diffs:
        return f"双方子力完全均衡（各 {white_total} 分）"
    net_str = f"白方子力领先 +{net} 分" if net > 0 else (f"黑方子力领先 +{abs(net)} 分" if net < 0 else "双方子力总分持平")
    detail = "，".join(diffs) if diffs else "同种子力数量相同"
    return f"{net_str}（白 {white_total} vs 黑 {black_total}；{detail}）"


def is_sacrifice_move(
    board_before: chess.Board,
    move: chess.Move,
    board_after: chess.Board,
) -> bool:
    """
    检测行棋方是否主动弃子或置高价值棋子于可被对手合法吃掉的位置：
    1) 走出的子（马/象/车/后）吃入低价值目标后，落点可被对手合法白吃或以小换大；
    2) 走棋后己方另一枚马/象/车/后暴露在对手合法白吃或以小换大的火力下。
    """
    mover = board_before.turn
    opp = not mover

    moved_piece = board_before.piece_at(move.from_square)
    if moved_piece is None:
        return False

    if board_before.is_en_passant(move):
        captured_val = 1
    else:
        cap_piece = board_before.piece_at(move.to_square)
        captured_val = PIECE_VALUES.get(cap_piece.piece_type, 0) if cap_piece else 0

    moved_type_after = move.promotion if move.promotion else moved_piece.piece_type
    moved_val = PIECE_VALUES.get(moved_type_after, 0)

    # 统计走后对手所有合法吃子着法：target_sq -> 对手最小攻击子分值
    opp_min_attacker: dict[int, int] = {}
    for opp_move in board_after.legal_moves:
        if board_after.is_capture(opp_move):
            atk_piece = board_after.piece_at(opp_move.from_square)
            if atk_piece is None:
                continue
            atk_val = 100 if atk_piece.piece_type == chess.KING else PIECE_VALUES.get(atk_piece.piece_type, 0)
            prev = opp_min_attacker.get(opp_move.to_square)
            if prev is None or atk_val < prev:
                opp_min_attacker[opp_move.to_square] = atk_val

    # 情形 1：主动送吃刚落子的子力
    if moved_val >= 3 and (moved_val - captured_val) >= 2 and move.to_square in opp_min_attacker:
        min_atk = opp_min_attacker[move.to_square]
        defended = board_after.is_attacked_by(mover, move.to_square)
        if not defended or (min_atk + captured_val + 1 <= moved_val):
            return True

    # 情形 2：弃置另一枚重子/轻子不顾
    for sq, pc in board_after.piece_map().items():
        if pc.color != mover or sq == move.to_square:
            continue
        val = PIECE_VALUES.get(pc.piece_type, 0)
        if val >= 3 and val >= captured_val + 2 and sq in opp_min_attacker:
            min_atk = opp_min_attacker[sq]
            defended = board_after.is_attacked_by(mover, sq)
            if not defended or (min_atk + 2 <= val):
                return True

    return False


def classify_move(
    played_uci: str,
    best_uci: str,
    win_loss: float,
    mover_win_after: float,
    best_mover_win_before: Optional[float] = None,
    second_mover_win_before: Optional[float] = None,
    is_sacrifice: bool = False,
    prev_classification: Optional[str] = None,
) -> dict[str, str]:
    """
    按规范对单步着法进行 9 级分类，返回英文名、中文标签、徽章与主题色。
    """
    is_engine_top = bool(best_uci and played_uci == best_uci)

    # 1. Brilliant：主动弃子/给子可被吃，局面仍不差且胜率损失极小
    if (
        is_sacrifice
        and win_loss <= 2.0
        and 42.0 <= mover_win_after <= 98.5
        and (is_engine_top or win_loss <= 1.5)
    ):
        key = "Brilliant"
    # 2. Great：最佳着法领先第二候选 >= 12% 胜率且自身走出关键手无大失误
    elif (
        best_mover_win_before is not None
        and second_mover_win_before is not None
        and (best_mover_win_before - second_mover_win_before) >= 12.0
        and (is_engine_top or win_loss <= 2.0)
        and mover_win_after >= 20.0
    ):
        key = "Great"
    # 3. Best：与引擎首选一致，或 win_loss <= 0.5
    elif is_engine_top or win_loss <= 0.5:
        key = "Best"
    # 4. Miss：对手上一手刚走出 Mistake/Blunder，我方未抓住惩罚且胜率明显回落
    elif (
        prev_classification in ("Mistake", "Blunder")
        and not is_engine_top
        and win_loss > 8.0
        and mover_win_after >= 20.0
    ):
        key = "Miss"
    # 5. 常规阈值分级
    elif win_loss <= 2.0:
        key = "Excellent"
    elif win_loss <= 5.0:
        key = "Good"
    elif win_loss <= 10.0:
        key = "Inaccuracy"
    elif win_loss <= 20.0:
        key = "Mistake"
    else:
        key = "Blunder"

    meta = CLASSIFICATION_META[key]
    return {
        "classification": key,
        "classification_zh": meta["zh"],
        "badge": meta["badge"],
        "color": meta["color"],
    }


def pv_to_san_and_uci(board: chess.Board, pv_moves: list[chess.Move], max_plies: int = 5) -> tuple[list[str], list[str]]:
    """将引擎输出的 PV 变着安全转换为可读 SAN 序列与 UCI 序列（默认最多 5 半步）。"""
    san_list: list[str] = []
    uci_list: list[str] = []
    temp = board.copy()
    for mv in pv_moves[:max_plies]:
        if mv not in temp.legal_moves:
            break
        san_list.append(temp.san(mv))
        uci_list.append(mv.uci())
        temp.push(mv)
    return san_list, uci_list


@dataclass
class PositionEval:
    eval_white_str: str
    white_win_pct: float
    cp_white: Optional[int]
    mate_white: Optional[int]
    best_uci: str
    best_san: str
    best_line_san: list[str]
    best_line_uci: list[str]
    second_white_win_pct: Optional[float]


class StockfishEngineManager:
    """
    Windows 友好的同步 Stockfish 管理器：
    统一使用 SimpleEngine.popen_uci + threading.Lock + asyncio.to_thread。
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._engine: Optional[chess.engine.SimpleEngine] = None
        self._engine_path: Optional[Path] = None

    def get_status(self) -> dict[str, Any]:
        path = resolve_stockfish_path()
        exists = path.is_file()
        cpu_count = os.cpu_count() or 2
        threads = max(1, min(8, cpu_count // 2 or 1))
        return {
            "available": exists,
            "path": str(path),
            "threads": threads,
            "hash_mb": 256,
            "message": "Stockfish 引擎就绪"
            if exists
            else f"未检测到 Stockfish 引擎：请将 Windows 版 stockfish.exe 放入 {BASE_DIR / 'engine' / 'stockfish.exe'}",
        }

    def _ensure_engine_locked(self) -> chess.engine.SimpleEngine:
        path = resolve_stockfish_path()
        if not path.is_file():
            raise StockfishNotFoundError(
                f"未找到 Stockfish 引擎文件（期望路径：{path}）。"
                "请从 https://stockfishchess.org/download/ 下载 Windows 版 Stockfish，"
                "解压并重命名为 stockfish.exe 后放入项目的 engine/ 文件夹。"
            )

        if self._engine is not None and self._engine_path == path:
            try:
                self._engine.ping()
                return self._engine
            except Exception:
                self._close_locked()

        engine = chess.engine.SimpleEngine.popen_uci(str(path))
        cpu_count = os.cpu_count() or 2
        threads = max(1, min(8, cpu_count // 2 or 1))
        config: dict[str, Any] = {}
        if "Threads" in engine.options:
            config["Threads"] = threads
        if "Hash" in engine.options:
            config["Hash"] = 256
        if config:
            engine.configure(config)

        self._engine = engine
        self._engine_path = path
        return engine

    def _close_locked(self) -> None:
        if self._engine is not None:
            try:
                self._engine.quit()
            except Exception:
                try:
                    self._engine.close()
                except Exception:
                    pass
            self._engine = None

    def close(self) -> None:
        with self._lock:
            self._close_locked()

    def grade_attempt(self, fen: str, best: str, attempt: str) -> dict[str, Any]:
        board = chess.Board(fen)
        if not board.is_valid() or board.is_game_over():
            raise ValueError("无效训练局面")
        reference = board.parse_uci(best)
        candidate = board.parse_uci(attempt)
        if not reference or not candidate:
            raise ValueError("必须走子")
        result = {"san": board.san(candidate), "accepted": candidate == reference}
        if candidate == reference:
            return result
        with self._lock:
            engine = self._ensure_engine_locked()
            lines = engine.analyse(board, chess.engine.Limit(depth=15, time=1.2),
                                   multipv=2, root_moves=[reference, candidate])
        scores = {line["pv"][0]: line["score"].pov(board.turn) for line in lines if line.get("pv")}
        if reference not in scores or candidate not in scores:
            raise RuntimeError("评分不完整，请重试。")
        original, chosen = scores[reference], scores[candidate]
        if chosen >= original:
            result["accepted"] = True
        elif original.is_mate() or chosen.is_mate():
            result["accepted"] = bool(original.is_mate() and chosen.is_mate()
                                      and original.mate() > 0 and chosen.mate() > 0)
        else:
            gap = original.score() - chosen.score()
            loss = cp_to_white_win_pct(original.score()) - cp_to_white_win_pct(chosen.score())
            result["accepted"] = gap <= 35 and loss <= 2.0
        return result

    def study_position(self, fen: str, evaluate: bool) -> dict[str, Any]:
        """Return legal continuations or three engine lines for the displayed position."""
        board = chess.Board(fen)
        if not board.is_valid() or board.castling_rights != board.clean_castling_rights():
            raise ValueError("局面无效，请返回主线后重试。")
        if board.is_game_over():
            return {"end": "将死" if board.is_checkmate() else "和棋", "moves": {}, "lines": []}
        if not evaluate:
            moves = {}
            for move in list(board.legal_moves):
                san = board.san(move)
                board.push(move)
                moves[move.uci()] = {"san": san, "fen": board.fen()}
                board.pop()
            threats = {}
            for square in chess.SquareSet(board.occupied_co[board.turn]):
                attackers = board.attackers(not board.turn, square)
                if attackers:
                    threats[chess.square_name(square)] = [chess.square_name(a) for a in attackers]
            return {"moves": moves, "threats": threats, "check": board.is_check()}

        with self._lock:
            engine = self._ensure_engine_locked()
            infos = engine.analyse(board, chess.engine.Limit(depth=15, time=0.85), multipv=3)
        lines = []
        for info in infos:
            san, uci = pv_to_san_and_uci(board, info.get("pv", []), max_plies=5)
            if uci:
                score, win, _, _ = white_score_to_eval_and_win(info["score"].white())
                lines.append({"score": score, "win": win, "san": san, "uci": uci})
        return {"lines": lines}

    def _evaluate_position_locked(
        self,
        engine: chess.engine.SimpleEngine,
        board: chess.Board,
        depth: int,
        move_time_cap: float = 1.2,
    ) -> PositionEval:
        """在持锁状态下对单个局面执行 MultiPV=2 分析。"""
        if board.is_game_over():
            if board.is_checkmate():
                # 当前轮到走棋的一方被将死
                if board.turn == chess.WHITE:
                    return PositionEval("-M0", 0.0, None, 0, "", "", [], [], None)
                else:
                    return PositionEval("M0", 100.0, None, 0, "", "", [], [], None)
            return PositionEval("+0.00", 50.0, 0, None, "", "", [], [], None)

        limit = chess.engine.Limit(depth=depth, time=move_time_cap)
        infos = engine.analyse(board, limit, multipv=2)
        if isinstance(infos, dict):
            infos = [infos]

        if not infos:
            return PositionEval("+0.00", 50.0, 0, None, "", "", [], [], None)

        top = infos[0]
        top_white_score = top["score"].white()
        eval_str, white_win, cp_w, mate_w = white_score_to_eval_and_win(top_white_score)

        pv = top.get("pv") or []
        best_line_san, best_line_uci = pv_to_san_and_uci(board, pv, max_plies=5)
        best_san = best_line_san[0] if best_line_san else ""
        best_uci = best_line_uci[0] if best_line_uci else ""

        second_white_win: Optional[float] = None
        if len(infos) >= 2 and "score" in infos[1]:
            _, second_white_win, _, _ = white_score_to_eval_and_win(infos[1]["score"].white())

        return PositionEval(
            eval_white_str=eval_str,
            white_win_pct=white_win,
            cp_white=cp_w,
            mate_white=mate_w,
            best_uci=best_uci,
            best_san=best_san,
            best_line_san=best_line_san,
            best_line_uci=best_line_uci,
            second_white_win_pct=second_white_win,
        )

    def analyze_pgn_sync(
        self,
        pgn_text: str,
        depth: int = 14,
        player_username: Optional[str] = None,
        source: str = "pgn",
        progress: Optional[Callable[[int, int], None]] = None,
    ) -> dict[str, Any]:
        """同步解析并逐手分析整盘 PGN。"""
        if not pgn_text or not pgn_text.strip():
            raise ValueError("PGN 棋谱内容不能为空，请粘贴有效的国际象棋 PGN 文本。")

        norm_depth = depth if depth in ALLOWED_DEPTHS else 14
        time_cap = {12: 0.6, 14: 0.9, 16: 1.3, 18: 1.8}.get(norm_depth, 0.9)

        game = chess.pgn.read_game(io.StringIO(pgn_text.strip()))
        if game is None:
            raise ValueError("无法解析该 PGN 文本，请检查棋谱格式是否正确。")

        board = game.board()
        initial_fen = board.fen()
        mainline_moves = list(game.mainline_moves())
        if not mainline_moves:
            raise ValueError("该 PGN 中未包含任何有效着法（0 步对局无法复盘）。")

        headers = dict(game.headers)
        white_name = headers.get("White", "White") or "White"
        black_name = headers.get("Black", "Black") or "Black"
        result_str = headers.get("Result", "*") or "*"
        date_str = headers.get("UTCDate") or headers.get("Date") or ""
        event_str = headers.get("Event", "Chess Game") or "Chess Game"
        white_elo = headers.get("WhiteElo", "")
        black_elo = headers.get("BlackElo", "")
        opening_name = headers.get("ECOUrl", "").split("/")[-1].replace("-", " ") if headers.get("ECOUrl") else headers.get("Opening", headers.get("ECO", ""))

        # 确定默认朝向：若匹配 player_username 且执黑，则前端默认黑方朝下
        focus_color = "white"
        if player_username:
            uname_lower = player_username.strip().lower()
            if black_name.strip().lower() == uname_lower:
                focus_color = "black"
            elif white_name.strip().lower() == uname_lower:
                focus_color = "white"

        # 构建局面序列 P_0 .. P_N
        boards_seq: list[chess.Board] = [board.copy()]
        temp_b = board.copy()
        for mv in mainline_moves:
            temp_b.push(mv)
            boards_seq.append(temp_b.copy())

        # 在锁内一次性顺序评估 P_0 .. P_N（每个局面 MultiPV=2）
        evals: list[PositionEval] = []
        with self._lock:
            engine = self._ensure_engine_locked()
            for i, b_state in enumerate(boards_seq):
                if progress:
                    progress(i, len(boards_seq))
                try:
                    ev = self._evaluate_position_locked(engine, b_state, norm_depth, move_time_cap=time_cap)
                except chess.engine.EngineTerminatedError:
                    self._close_locked()
                    engine = self._ensure_engine_locked()
                    ev = self._evaluate_position_locked(engine, b_state, norm_depth, move_time_cap=time_cap)
                evals.append(ev)

        # 逐半步组装评估、胜率、准确度、惩罚变着与评级
        moves_report: list[dict[str, Any]] = []
        white_accuracies: list[float] = []
        black_accuracies: list[float] = []
        counts: dict[str, dict[str, int]] = {
            "white": {k: 0 for k in CLASSIFICATION_META},
            "black": {k: 0 for k in CLASSIFICATION_META},
        }
        prev_classification: Optional[str] = None

        for idx, mv in enumerate(mainline_moves):
            ply = idx + 1
            b_before = boards_seq[idx]
            b_after = boards_seq[idx + 1]
            ev_before = evals[idx]
            ev_after = evals[idx + 1]

            mover_color = b_before.turn
            color_str = "white" if mover_color == chess.WHITE else "black"
            move_number = (ply + 1) // 2
            played_san = b_before.san(mv)
            played_uci = mv.uci()

            mover_before, mover_after, win_loss = compute_mover_win_and_loss(
                ev_before.white_win_pct,
                ev_after.white_win_pct,
                mover_color,
            )

            # 如果走出的就是引擎第一推荐，消除固定深度 +1 半步地平线波动带来的虚高 win_loss
            if ev_before.best_uci and played_uci == ev_before.best_uci:
                win_loss = 0.0

            acc = compute_move_accuracy(win_loss)
            if color_str == "white":
                white_accuracies.append(acc)
            else:
                black_accuracies.append(acc)

            # 计算走前第一候选与第二候选站在行棋方视角的胜率差（用于 Great 判定）
            best_mover_win = (
                ev_before.white_win_pct if mover_color == chess.WHITE else 100.0 - ev_before.white_win_pct
            )
            second_mover_win: Optional[float] = None
            if ev_before.second_white_win_pct is not None:
                second_mover_win = (
                    ev_before.second_white_win_pct
                    if mover_color == chess.WHITE
                    else 100.0 - ev_before.second_white_win_pct
                )

            sac = is_sacrifice_move(b_before, mv, b_after)
            cls_info = classify_move(
                played_uci=played_uci,
                best_uci=ev_before.best_uci,
                win_loss=win_loss,
                mover_win_after=mover_after,
                best_mover_win_before=best_mover_win,
                second_mover_win_before=second_mover_win,
                is_sacrifice=sac,
                prev_classification=prev_classification,
            )

            cls_name = cls_info["classification"]
            counts[color_str][cls_name] += 1
            prev_classification = cls_name

            phase = detect_game_phase(b_before, ply)
            piece_note = describe_piece_balance(b_after)

            moves_report.append(
                {
                    "ply": ply,
                    "move_number": move_number,
                    "color": color_str,
                    "phase": phase,
                    "fen_before": b_before.fen(),
                    "fen_after": b_after.fen(),
                    "played_uci": played_uci,
                    "played_san": played_san,
                    "best_uci": ev_before.best_uci,
                    "best_san": ev_before.best_san,
                    "best_line_san": ev_before.best_line_san,
                    "best_line_uci": ev_before.best_line_uci,
                    "punishment_line_san": ev_after.best_line_san,
                    "punishment_line_uci": ev_after.best_line_uci,
                    "eval_before_white": ev_before.eval_white_str,
                    "eval_after_white": ev_after.eval_white_str,
                    "cp_before_white": ev_before.cp_white,
                    "cp_after_white": ev_after.cp_white,
                    "mate_before_white": ev_before.mate_white,
                    "mate_after_white": ev_after.mate_white,
                    "white_win_before": round(ev_before.white_win_pct, 2),
                    "white_win_after": round(ev_after.white_win_pct, 2),
                    "mover_win_before": round(mover_before, 2),
                    "mover_win_after": round(mover_after, 2),
                    "win_loss_pct": round(win_loss, 2),
                    "accuracy": acc,
                    "is_sacrifice": sac,
                    "classification": cls_name,
                    "classification_zh": cls_info["classification_zh"],
                    "badge": cls_info["badge"],
                    "color_hex": cls_info["color"],
                    "piece_balance_note": piece_note,
                }
            )

        white_acc_overall = round(sum(white_accuracies) / len(white_accuracies), 1) if white_accuracies else 0.0
        black_acc_overall = round(sum(black_accuracies) / len(black_accuracies), 1) if black_accuracies else 0.0

        return {
            "meta": {
                "white": white_name,
                "black": black_name,
                "white_elo": white_elo,
                "black_elo": black_elo,
                "result": result_str,
                "date": date_str,
                "event": event_str,
                "opening": opening_name,
                "depth": norm_depth,
                "total_plies": len(moves_report),
                "initial_fen": initial_fen,
                "focus_color": focus_color,
                "player_username": player_username or "",
                "source": source,
            },
            "summary": {
                "white_accuracy": white_acc_overall,
                "black_accuracy": black_acc_overall,
                "counts": counts,
            },
            "initial_eval": {
                "eval_white": evals[0].eval_white_str,
                "white_win_pct": round(evals[0].white_win_pct, 2),
                "best_uci": evals[0].best_uci,
                "best_san": evals[0].best_san,
            },
            "moves": moves_report,
            "pgn": pgn_text.strip(),
        }

    async def analyze_pgn(
        self,
        pgn_text: str,
        depth: int = 14,
        player_username: Optional[str] = None,
        source: str = "pgn",
    ) -> dict[str, Any]:
        """通过 asyncio.to_thread 在工作线程运行同步 Stockfish 分析。"""
        return await asyncio.to_thread(
            self.analyze_pgn_sync,
            pgn_text,
            depth,
            player_username,
            source,
        )


def build_chesscom_headers() -> dict[str, str]:
    """返回合规的自定义 User-Agent 请求头，防止 Chess.com 公开接口返回 403。"""
    return {
        "User-Agent": CHESSCOM_USER_AGENT,
        "Cache-Control": "no-cache",
        "Accept": "application/json",
    }


async def fetch_chesscom_recent_games(username: str, max_games: int = 30, *, batch: bool = False) -> dict[str, Any]:
    """
    调用 Chess.com 公开接口拉取用户最近一个月的标准国际象棋对局列表。
    妥善处理 404 / 429 与网络超时。
    """
    clean_user = (username or "").strip()
    if not clean_user:
        raise ChessComFetchError("请输入有效的 Chess.com 用户名。", status_code=400)

    archives_url = f"https://api.chess.com/pub/player/{clean_user}/games/archives"
    headers = build_chesscom_headers()
    refresh = {"refresh": int(datetime.now(timezone.utc).timestamp())}

    async with httpx.AsyncClient(headers=headers, timeout=15.0, follow_redirects=True) as client:
        try:
            resp = await client.get(archives_url, params=refresh)
        except httpx.RequestError as exc:
            raise ChessComFetchError(f"连接 Chess.com 失败，请检查网络连接：{exc}", status_code=502) from exc

        if resp.status_code == 404:
            raise ChessComFetchError(f"未在 Chess.com 找到用户「{clean_user}」，请检查用户名是否正确。", status_code=404)
        if resp.status_code == 429:
            raise ChessComFetchError("Chess.com 接口请求过于频繁（HTTP 429），请稍等十几秒后再试。", status_code=429)
        if resp.status_code == 403:
            raise ChessComFetchError("Chess.com 拒绝了请求（HTTP 403），请稍后再试。", status_code=403)
        if resp.status_code >= 400:
            raise ChessComFetchError(f"Chess.com 接口返回异常（HTTP {resp.status_code}）。", status_code=502)

        archives: list[str] = resp.json().get("archives") or []
        if not archives:
            return {"username": clean_user, "archive_url": "", "games": []}

        # 批量模式按需逐月补齐，手动模式只读最近两个月。
        archives = sorted(set(archives))
        latest_url = archives[-1]
        urls_to_fetch = archives[::-1] if batch else archives[-2:][::-1]
        seen = set()

        collected: list[dict[str, Any]] = []
        for idx, arch_url in enumerate(urls_to_fetch):
            if idx and len(collected) >= (max_games if batch else min(8, max_games)):
                break
            try:
                g_resp = await client.get(arch_url, params=refresh if idx == 0 else None)
            except httpx.RequestError as exc:
                if batch or idx == 0:
                    raise ChessComFetchError(f"拉取月度棋谱失败：{exc}", status_code=502) from exc
                break

            if g_resp.status_code == 429:
                raise ChessComFetchError("Chess.com 接口触发限流（HTTP 429），请稍后重试。", status_code=429)
            if g_resp.status_code >= 400:
                if batch or idx == 0:
                    raise ChessComFetchError(f"获取月度对局失败（HTTP {g_resp.status_code}）。", status_code=502)
                break

            raw_games = g_resp.json().get("games") or []
            for item in sorted(raw_games, key=lambda game: game.get("end_time") or 0, reverse=True):
                if item.get("rules", "chess") != "chess":
                    continue
                pgn_str = item.get("pgn")
                if not pgn_str:
                    continue

                identity = item.get("url") or pgn_str
                if identity in seen:
                    continue
                seen.add(identity)
                w_info = item.get("white") or {}
                b_info = item.get("black") or {}
                end_ts = item.get("end_time") or 0
                dt_str = (
                    datetime.fromtimestamp(end_ts).strftime("%Y-%m-%d %H:%M")
                    if end_ts
                    else ""
                )
                w_user = w_info.get("username", "White")
                b_user = b_info.get("username", "Black")
                w_res = w_info.get("result", "")
                b_res = b_info.get("result", "")
                time_class = item.get("time_class", "chess")

                if w_res == "win":
                    score_label = "1-0"
                elif b_res == "win":
                    score_label = "0-1"
                else:
                    score_label = "½-½"

                collected.append(
                    {
                        "url": item.get("url", ""),
                        "end_time": end_ts,
                        "date_display": dt_str,
                        "time_class": time_class,
                        "white": w_user,
                        "white_rating": w_info.get("rating", ""),
                        "black": b_user,
                        "black_rating": b_info.get("rating", ""),
                        "result": score_label,
                        "label": f"[{dt_str}] {w_user} ({w_info.get('rating', '?')}) vs {b_user} ({b_info.get('rating', '?')}) · {score_label} · {time_class}",
                        "pgn": pgn_str,
                    }
                )
                if len(collected) >= max_games:
                    break

    return {
        "username": clean_user,
        "archive_url": latest_url,
        "games": collected,
    }


def describe_mistake(fen: str, played: str, best: str, reply: str) -> str:
    """Describe verified tactics in the recorded PV without guessing longer exchanges."""
    board = chess.Board(fen)
    if not board.is_valid():
        raise ValueError("无效局面")
    names = " 兵马象车后王"
    def target(position, square):
        return chess.square_name(square) + " 的" + names[position.piece_type_at(square)]

    recommended = board.parse_uci(best)
    if not recommended:
        raise ValueError("缺少推荐着法")
    move = board.parse_uci(played)
    if not move:
        raise ValueError("缺少实战着法")
    after = board.copy()
    after.push(move)
    board.push(recommended)
    if board.is_checkmate() and not after.is_checkmate():
        return "漏掉一步将杀，推荐着法可以直接结束对局。"
    board.pop()
    if reply:
        response = after.parse_uci(reply)
        if not response:
            raise ValueError("无效应手")
        san = after.san(response)
        capture = after.is_capture(response)
        after.push(response)
        if after.is_checkmate():
            return f"漏防将杀，对手可以走 {san} 直接将死。"
        square = response.to_square
        victims = [sq for sq in after.attacks(square)
                   if after.color_at(sq) == after.turn and after.piece_type_at(sq) != chess.PAWN]
        if len(victims) >= 2:
            return f"允许双攻，对手走 {san} 后同时攻击" + "、".join(target(after, sq) for sq in victims) + "。"
        after.pop()
        if capture and not after.is_en_passant(response):
            after.push(response)
            can_retake = any(m.to_square == square for m in after.legal_moves)
            after.pop()
            if not can_retake:
                return f"对手可用 {san} 吃掉 {target(after, square)}，你无法立即回吃。"
    if board.is_capture(recommended) and not board.is_en_passant(recommended):
        square = recommended.to_square
        if not board.is_attacked_by(not board.turn, square):
            return f"错过吃子机会，{target(board, square)}没有其他对方棋子保护。"
    if board.gives_check(recommended):
        return "推荐着法可以先将军，迫使对手应将。"
    if board.is_capture(recommended):
        return "推荐着法可以先吃子，留意对方的回吃和后续变化。"
    return ""


engine_manager = StockfishEngineManager()
