"""
db.py
Phase 2 SQLite 本地持久化与缓存模块 (data/reviews.db)：
1. reviews 表：已复盘对局元信息与完整分析 JSON；
2. mistakes 表：错招记录表（阶段：开局/中局/残局、评级、胜率损失、推荐变着与惩罚变着）；
3. coach_cache 表：AI 教练解析与总结缓存表（同一局同一着法重复点击直接读缓存秒回，免重复烧 API）；
4. app_settings 表：本地持久化 LLM 配置与默认深度。
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = Path(os.environ.get("CHESS_REVIEW_DATA_DIR") or BASE_DIR / "data") / "reviews.db"

PHASE_ZH_MAP = {
    "opening": "开局",
    "middlegame": "中局",
    "endgame": "残局",
}

ERROR_CLASSIFICATIONS = ("Blunder", "Mistake", "Miss", "Inaccuracy")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def compute_pgn_hash(pgn_text: str) -> str:
    normalized = " ".join((pgn_text or "").strip().split())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


class ReviewDatabase:
    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self._lock = threading.Lock()
        self.init_db()

    @contextmanager
    def _connect(self):
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        with closing(conn):
            yield conn

    def init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS reviews (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at TEXT NOT NULL,
                    pgn_hash TEXT NOT NULL,
                    depth INTEGER NOT NULL,
                    white TEXT NOT NULL,
                    black TEXT NOT NULL,
                    white_elo TEXT DEFAULT '',
                    black_elo TEXT DEFAULT '',
                    result TEXT DEFAULT '*',
                    date_played TEXT DEFAULT '',
                    event TEXT DEFAULT '',
                    opening TEXT DEFAULT '',
                    total_plies INTEGER NOT NULL,
                    white_accuracy REAL NOT NULL,
                    black_accuracy REAL NOT NULL,
                    focus_color TEXT DEFAULT 'white',
                    player_username TEXT DEFAULT '',
                    source TEXT DEFAULT 'pgn',
                    analysis_json TEXT NOT NULL,
                    UNIQUE(pgn_hash, depth)
                );

                CREATE TABLE IF NOT EXISTS mistakes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    review_id INTEGER NOT NULL,
                    ply INTEGER NOT NULL,
                    move_number INTEGER NOT NULL,
                    color TEXT NOT NULL,
                    is_focus_player INTEGER NOT NULL DEFAULT 1,
                    phase TEXT NOT NULL,
                    classification TEXT NOT NULL,
                    win_loss_pct REAL NOT NULL,
                    played_san TEXT NOT NULL,
                    best_san TEXT DEFAULT '',
                    eval_before_white TEXT DEFAULT '',
                    eval_after_white TEXT DEFAULT '',
                    best_line_json TEXT DEFAULT '[]',
                    punishment_line_json TEXT DEFAULT '[]',
                    fen_before TEXT DEFAULT '',
                    FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_mistakes_review_id ON mistakes(review_id);
                CREATE INDEX IF NOT EXISTS idx_mistakes_phase ON mistakes(phase);

                CREATE TABLE IF NOT EXISTS coach_cache (
                    cache_key TEXT PRIMARY KEY,
                    review_id INTEGER,
                    ply INTEGER,
                    cache_type TEXT NOT NULL,
                    model TEXT DEFAULT '',
                    reply TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )
            conn.commit()

    def save_review(self, analysis: dict[str, Any]) -> int:
        """保存或更新复盘结果，并同步写入错招记录表，返回 review_id。"""
        meta = analysis.get("meta") or {}
        summary = analysis.get("summary") or {}
        moves = analysis.get("moves") or []
        pgn_text = analysis.get("pgn") or ""
        pgn_hash = compute_pgn_hash(pgn_text)
        depth = int(meta.get("depth") or 14)
        now_str = _utc_now_iso()
        focus_color = meta.get("focus_color") or "white"

        with self._lock, self._connect() as conn:
            existing = conn.execute(
                "SELECT id FROM reviews WHERE pgn_hash = ? AND depth = ?",
                (pgn_hash, depth),
            ).fetchone()

            temp_json = json.dumps(analysis, ensure_ascii=False)
            if existing:
                review_id = int(existing["id"])
                conn.execute(
                    """
                    UPDATE reviews SET
                        created_at = ?, white = ?, black = ?, white_elo = ?, black_elo = ?,
                        result = ?, date_played = ?, event = ?, opening = ?, total_plies = ?,
                        white_accuracy = ?, black_accuracy = ?, focus_color = ?,
                        player_username = ?, source = ?, analysis_json = ?
                    WHERE id = ?
                    """,
                    (
                        now_str,
                        meta.get("white", "White"),
                        meta.get("black", "Black"),
                        str(meta.get("white_elo", "")),
                        str(meta.get("black_elo", "")),
                        meta.get("result", "*"),
                        meta.get("date", ""),
                        meta.get("event", ""),
                        meta.get("opening", ""),
                        len(moves),
                        float(summary.get("white_accuracy") or 0.0),
                        float(summary.get("black_accuracy") or 0.0),
                        focus_color,
                        meta.get("player_username", ""),
                        meta.get("source", "pgn"),
                        temp_json,
                        review_id,
                    ),
                )
                conn.execute("DELETE FROM mistakes WHERE review_id = ?", (review_id,))
            else:
                cur = conn.execute(
                    """
                    INSERT INTO reviews (
                        created_at, pgn_hash, depth, white, black, white_elo, black_elo,
                        result, date_played, event, opening, total_plies,
                        white_accuracy, black_accuracy, focus_color, player_username, source, analysis_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        now_str,
                        pgn_hash,
                        depth,
                        meta.get("white", "White"),
                        meta.get("black", "Black"),
                        str(meta.get("white_elo", "")),
                        str(meta.get("black_elo", "")),
                        meta.get("result", "*"),
                        meta.get("date", ""),
                        meta.get("event", ""),
                        meta.get("opening", ""),
                        len(moves),
                        float(summary.get("white_accuracy") or 0.0),
                        float(summary.get("black_accuracy") or 0.0),
                        focus_color,
                        meta.get("player_username", ""),
                        meta.get("source", "pgn"),
                        temp_json,
                    ),
                )
                review_id = int(cur.lastrowid)

            # 将 review_id 写回 analysis_json 方便前端直接引用
            analysis["review_id"] = review_id
            conn.execute(
                "UPDATE reviews SET analysis_json = ? WHERE id = ?",
                (json.dumps(analysis, ensure_ascii=False), review_id),
            )

            # 写入错招记录表
            mistake_rows = []
            has_named_player = bool((meta.get("player_username") or "").strip())
            for mv in moves:
                cls_name = mv.get("classification", "")
                if cls_name not in ERROR_CLASSIFICATIONS:
                    continue
                is_focus = 1 if (not has_named_player or mv.get("color") == focus_color) else 0
                mistake_rows.append(
                    (
                        review_id,
                        int(mv.get("ply", 1)),
                        int(mv.get("move_number", 1)),
                        mv.get("color", "white"),
                        is_focus,
                        mv.get("phase", "middlegame"),
                        cls_name,
                        float(mv.get("win_loss_pct") or 0.0),
                        mv.get("played_san", ""),
                        mv.get("best_san", ""),
                        mv.get("eval_before_white", ""),
                        mv.get("eval_after_white", ""),
                        json.dumps(mv.get("best_line_san") or [], ensure_ascii=False),
                        json.dumps(mv.get("punishment_line_san") or [], ensure_ascii=False),
                        mv.get("fen_before", ""),
                    )
                )

            if mistake_rows:
                conn.executemany(
                    """
                    INSERT INTO mistakes (
                        review_id, ply, move_number, color, is_focus_player, phase,
                        classification, win_loss_pct, played_san, best_san,
                        eval_before_white, eval_after_white, best_line_json, punishment_line_json, fen_before
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    mistake_rows,
                )

            conn.commit()
            return review_id

    def review_headers(self):
        """Read only the PGN headers and fingerprints, without loading engine variations."""
        with self._lock, self._connect() as conn:
            return conn.execute("""
                SELECT id, pgn_hash, substr(json_extract(analysis_json, '$.pgn'), 1, 4096) AS headers
                FROM reviews
            """).fetchall()

    def list_reviews(self, limit: int = 100) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, created_at, depth, white, black, white_elo, black_elo,
                       result, date_played, event, opening, total_plies,
                       white_accuracy, black_accuracy, focus_color, player_username, source
                FROM reviews
                ORDER BY id DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_review(self, review_id: int) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT id, created_at, analysis_json FROM reviews WHERE id = ?",
                (review_id,),
            ).fetchone()
            if not row:
                return None
            data = json.loads(row["analysis_json"])
            data["review_id"] = int(row["id"])
            data["saved_at"] = row["created_at"]
            return data

    def delete_review(self, review_id: int) -> bool:
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM coach_cache WHERE review_id = ?", (review_id,))
            conn.execute("DELETE FROM mistakes WHERE review_id = ?", (review_id,))
            cur = conn.execute("DELETE FROM reviews WHERE id = ?", (review_id,))
            conn.commit()
            return cur.rowcount > 0

    @staticmethod
    def build_explain_cache_key(review_id: Optional[int], move: dict[str, Any]) -> str:
        ply = move.get("ply", 0)
        if review_id:
            return f"explain:rev:{review_id}:ply:{ply}"
        raw = f"{move.get('fen_before', '')}|{move.get('played_uci', '')}|{move.get('played_san', '')}"
        digest = hashlib.sha1(raw.encode("utf-8")).hexdigest()
        return f"explain:pos:{digest}"

    @staticmethod
    def build_summary_cache_key(review_id: Optional[int], moves: list[dict[str, Any]]) -> str:
        if review_id:
            return f"summary:rev:{review_id}"
        raw = "|".join(f"{m.get('ply')}:{m.get('played_san')}" for m in moves)
        digest = hashlib.sha1(raw.encode("utf-8")).hexdigest()
        return f"summary:pos:{digest}"

    def get_coach_cache(self, cache_key: str) -> Optional[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT cache_key, reply, model, created_at FROM coach_cache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            return dict(row) if row else None

    def set_coach_cache(
        self,
        cache_key: str,
        reply: str,
        model: str,
        cache_type: str = "explain",
        review_id: Optional[int] = None,
        ply: Optional[int] = None,
    ) -> None:
        with self._lock, self._connect() as conn:
            valid_rev_id: Optional[int] = None
            if review_id:
                exists = conn.execute("SELECT 1 FROM reviews WHERE id = ?", (review_id,)).fetchone()
                if exists:
                    valid_rev_id = review_id

            conn.execute(
                """
                INSERT INTO coach_cache (cache_key, review_id, ply, cache_type, model, reply, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    reply = excluded.reply,
                    model = excluded.model,
                    created_at = excluded.created_at
                """,
                (cache_key, valid_rev_id, ply, cache_type, model, reply, _utc_now_iso()),
            )
            conn.commit()

    def get_weakness_stats(self) -> dict[str, Any]:
        """跨历史复盘对局聚合高频失误阶段（开局/中局/残局）、错招分布与代表性错招。"""
        with self._lock, self._connect() as conn:
            game_row = conn.execute(
                """
                SELECT COUNT(*) AS cnt,
                       AVG(CASE WHEN focus_color = 'black' THEN black_accuracy ELSE white_accuracy END) AS avg_acc
                FROM reviews
                """
            ).fetchone()
            total_games = int(game_row["cnt"] or 0)
            avg_accuracy = round(float(game_row["avg_acc"] or 0.0), 1) if total_games > 0 else 0.0

            # 优先统计玩家本人（is_focus_player = 1）的失误；若为空则统计全量
            focus_cnt_row = conn.execute(
                "SELECT COUNT(*) AS c FROM mistakes WHERE is_focus_player = 1"
            ).fetchone()
            filter_clause = "WHERE m.is_focus_player = 1" if (focus_cnt_row and focus_cnt_row["c"] > 0) else ""

            rows = conn.execute(
                f"""
                SELECT m.*, r.white, r.black, r.date_played
                FROM mistakes m
                JOIN reviews r ON r.id = m.review_id
                {filter_clause}
                ORDER BY m.win_loss_pct DESC
                """
            ).fetchall()

        by_phase: dict[str, dict[str, Any]] = {
            p: {
                "phase": p,
                "label_zh": PHASE_ZH_MAP[p],
                "total": 0,
                "Blunder": 0,
                "Mistake": 0,
                "Miss": 0,
                "Inaccuracy": 0,
                "win_loss_sum": 0.0,
                "avg_win_loss": 0.0,
                "severity_score": 0.0,
            }
            for p in ("opening", "middlegame", "endgame")
        }
        by_cls: dict[str, int] = {"Blunder": 0, "Mistake": 0, "Miss": 0, "Inaccuracy": 0}
        weights = {"Blunder": 3.0, "Mistake": 2.0, "Miss": 1.8, "Inaccuracy": 0.8}

        for r in rows:
            ph = r["phase"] if r["phase"] in by_phase else "middlegame"
            cls_name = r["classification"]
            w_loss = float(r["win_loss_pct"] or 0.0)
            by_phase[ph]["total"] += 1
            if cls_name in by_cls:
                by_phase[ph][cls_name] += 1
                by_cls[cls_name] += 1
            by_phase[ph]["win_loss_sum"] += w_loss
            by_phase[ph]["severity_score"] += weights.get(cls_name, 1.0)

        worst_phase = "middlegame"
        max_sev = -1.0
        for ph, info in by_phase.items():
            if info["total"] > 0:
                info["avg_win_loss"] = round(info["win_loss_sum"] / info["total"], 1)
            del info["win_loss_sum"]
            info["severity_score"] = round(info["severity_score"], 2)
            if info["severity_score"] > max_sev and info["total"] > 0:
                max_sev = info["severity_score"]
                worst_phase = ph

        top_examples: list[dict[str, Any]] = []
        for r in rows[:6]:
            top_examples.append(
                {
                    "review_id": int(r["review_id"]),
                    "game": f"{r['white']} vs {r['black']}",
                    "date": r["date_played"] or "",
                    "ply": int(r["ply"]),
                    "move_number": int(r["move_number"]),
                    "color": r["color"],
                    "phase": r["phase"],
                    "phase_zh": PHASE_ZH_MAP.get(r["phase"], "中局"),
                    "classification": r["classification"],
                    "win_loss_pct": round(float(r["win_loss_pct"]), 1),
                    "played_san": r["played_san"],
                    "best_san": r["best_san"],
                    "eval_before_white": r["eval_before_white"],
                    "eval_after_white": r["eval_after_white"],
                    "best_line_san": json.loads(r["best_line_json"] or "[]"),
                    "punishment_line_san": json.loads(r["punishment_line_json"] or "[]"),
                }
            )

        return {
            "total_games": total_games,
            "avg_focus_accuracy": avg_accuracy,
            "total_error_moves": len(rows),
            "worst_phase": worst_phase if len(rows) > 0 else "",
            "worst_phase_zh": PHASE_ZH_MAP.get(worst_phase, "") if len(rows) > 0 else "暂无数据",
            "by_phase": by_phase,
            "by_classification": by_cls,
            "representative_mistakes": top_examples,
        }

    def get_all_settings(self) -> dict[str, str]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
            return {str(r["key"]): str(r["value"]) for r in rows}

    def save_settings(self, settings: dict[str, str]) -> None:
        if not settings:
            return
        now_str = _utc_now_iso()
        with self._lock, self._connect() as conn:
            for k, v in settings.items():
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        value = excluded.value,
                        updated_at = excluded.updated_at
                    """,
                    (k, str(v), now_str),
                )
            conn.commit()


review_db = ReviewDatabase()
