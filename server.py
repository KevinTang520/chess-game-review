"""
server.py
FastAPI 服务入口、API 路由注册、SQLite 历史/缓存/设置集成与 static/ 静态资源托管。
"""

from __future__ import annotations

import os
import asyncio
import hashlib
import json
from typing import Literal
import tactics
from batch_review import ReviewQueue
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

from coach_service import CoachConfigError, CoachLocale, build_move_coach_payload, coach_service  # noqa: E402
from db import review_db  # noqa: E402
from engine_service import (  # noqa: E402
    ALLOWED_DEPTHS,
    ChessComFetchError,
    StockfishNotFoundError,
    engine_manager,
    describe_mistake,
    fetch_chesscom_recent_games,
)


batch_queue = ReviewQueue(review_db, engine_manager)

def _load_persisted_settings() -> None:
    """启动时加载 SQLite 中持久化的 LLM 配置。"""
    saved = review_db.get_all_settings()
    coach_service.set_runtime_config(
        base_url=saved.get("LLM_BASE_URL"),
        model=saved.get("LLM_MODEL"),
        api_key=saved.get("LLM_API_KEY"),
    )


_load_persisted_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    _load_persisted_settings()
    yield
    if batch_queue.busy():
        batch_queue.stop()
        await asyncio.gather(batch_queue.task, return_exceptions=True)
    engine_manager.close()


app = FastAPI(
    title="国际象棋 AI Game Review 本地复盘工具",
    version="2.0.0",
    lifespan=lifespan,
)

STATIC_DIR = BASE_DIR / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)


class AnalyzeRequest(BaseModel):
    pgn: str = Field(..., description="标准 PGN 棋谱文本")
    depth: int = Field(default=14, description="分析深度：12 / 14 / 16 / 18")
    player_username: Optional[str] = Field(default=None, description="当前玩家用户名，用于自动朝向与统计")
    source: str = Field(default="pgn", description="棋谱来源：pgn 或 chesscom")


class ChatTurn(BaseModel):
    role: str
    content: str


class CoachExplainRequest(BaseModel):
    move: dict[str, Any]
    meta: Optional[dict[str, Any]] = None
    question: Optional[str] = None
    chat_history: Optional[list[ChatTurn]] = None
    review_id: Optional[int] = None
    force_refresh: bool = False


class CoachSummaryRequest(BaseModel):
    moves: list[dict[str, Any]]
    meta: Optional[dict[str, Any]] = None
    summary: Optional[dict[str, Any]] = None
    review_id: Optional[int] = None
    force_refresh: bool = False


class SettingsUpdateRequest(BaseModel):
    llm_base_url: str = Field(..., min_length=1)
    llm_model: str = Field(..., min_length=1)
    llm_api_key: Optional[str] = Field(default=None, description="留空则保持原密钥不变")
    default_depth: int = Field(default=14)


def get_default_depth() -> int:
    saved = review_db.get_all_settings()
    raw = saved.get("DEFAULT_ANALYSIS_DEPTH") or os.getenv("DEFAULT_ANALYSIS_DEPTH", "14")
    try:
        val = int(raw)
        return val if val in ALLOWED_DEPTHS else 14
    except ValueError:
        return 14


@app.get("/api/health")
async def api_health() -> dict[str, Any]:
    """返回引擎、AI 教练脱敏配置与历史复盘数量（绝不回显明文 API Key）。"""
    return {
        "status": "ok",
        "engine": engine_manager.get_status(),
        "coach": coach_service.get_public_config(),
        "default_depth": get_default_depth(),
        "allowed_depths": list(ALLOWED_DEPTHS),
        "saved_reviews_count": len(review_db.list_reviews(limit=500)),
    }


@app.get("/api/settings")
async def api_get_settings() -> dict[str, Any]:
    """获取当前前端设置弹窗所需的脱敏配置信息（绝不返回明文 API Key）。"""
    pub = coach_service.get_public_config()
    pub["default_depth"] = get_default_depth()
    pub["allowed_depths"] = list(ALLOWED_DEPTHS)
    return pub


@app.post("/api/settings")
async def api_update_settings(req: SettingsUpdateRequest) -> dict[str, Any]:
    """在网页端安全修改并持久化 LLM 配置与默认深度（不回显明文 Key）。"""
    if req.default_depth not in ALLOWED_DEPTHS:
        raise HTTPException(status_code=400, detail=f"默认深度必须为 {list(ALLOWED_DEPTHS)} 之一。")

    updates: dict[str, str] = {
        "LLM_BASE_URL": req.llm_base_url.strip(),
        "LLM_MODEL": req.llm_model.strip(),
        "DEFAULT_ANALYSIS_DEPTH": str(req.default_depth),
    }
    new_key = (req.llm_api_key or "").strip()
    if new_key:
        updates["LLM_API_KEY"] = new_key

    review_db.save_settings(updates)
    coach_service.set_runtime_config(
        base_url=updates["LLM_BASE_URL"],
        model=updates["LLM_MODEL"],
        api_key=new_key if new_key else None,
    )

    pub = coach_service.get_public_config()
    pub["default_depth"] = req.default_depth
    pub["message"] = "设置已保存并立即生效"
    return pub


@app.get("/api/chesscom/games")
async def api_chesscom_games(
    username: str = Query(default="KevinTangROC", min_length=1, description="Chess.com 用户名"),
) -> dict[str, Any]:
    """从 Chess.com 公开档案接口拉取最近一个月标准对局。"""
    try:
        return await fetch_chesscom_recent_games(username=username)
    except ChessComFetchError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


class Attempt(BaseModel):
    fen: str = Field(max_length=160)
    best: str = Field(max_length=5)
    candidate: str = Field(max_length=5)


@app.post("/api/training/grade")
def grade_attempt(req: Attempt) -> dict[str, Any]:
    try:
        return engine_manager.grade_attempt(req.fen, req.best, req.candidate)
    except ValueError:
        return {"illegal": True}
    except (RuntimeError, StockfishNotFoundError) as exc:
        raise HTTPException(status_code=503, detail="暂时无法核对着法，请稍后重试。") from exc


class MistakeContext(BaseModel):
    fen: str = Field(max_length=160)
    best: str = Field(max_length=5)
    played: str = Field(max_length=5)
    reply: str = Field(default="", max_length=5)


@app.post("/api/training/reason")
def mistake_reason(req: MistakeContext) -> dict[str, str]:
    try:
        return {"reason": describe_mistake(req.fen, req.played, req.best, req.reply)}
    except ValueError:
        return {"reason": ""}


class StudyRequest(BaseModel):
    fen: str = Field(min_length=1, max_length=160)
    evaluate: bool = False


@app.post("/api/study")
def api_study(req: StudyRequest) -> dict[str, Any]:
    try:
        return engine_manager.study_position(req.fen, req.evaluate)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="局面无效，请返回主线后重试。") from exc
    except StockfishNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


class BatchRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    count: int = Field(default=10, ge=1, le=100)
    depth: Literal[12, 14, 16, 18] = 14


@app.post("/api/batch")
async def start_batch(req: BatchRequest):
    if not engine_manager.get_status()["available"]:
        raise HTTPException(503, "请先安装本地 Stockfish")
    try:
        return batch_queue.start(req.username, req.count, req.depth)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc


@app.get("/api/batch")
async def batch_state():
    return batch_queue.state.copy()


@app.post("/api/batch/{job_id}/stop")
async def stop_batch(job_id: str):
    if batch_queue.state.get("id") != job_id:
        raise HTTPException(409, "任务已变更，请刷新进度")
    batch_queue.stop()
    return batch_queue.state.copy()


@app.post("/api/analyze")
async def api_analyze(req: AnalyzeRequest) -> dict[str, Any]:
    """使用本地 Stockfish 对 PGN 进行逐半步 MultiPV=2 深度分析与评级，并自动存入本地 SQLite。"""
    if batch_queue.busy():
        raise HTTPException(409, "正在批量复盘，请先等待完成或在个人数据中心停止任务。")
    if req.depth not in ALLOWED_DEPTHS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的分析深度 {req.depth}，可选深度为：{list(ALLOWED_DEPTHS)}。",
        )
    try:
        result = await engine_manager.analyze_pgn(
            pgn_text=req.pgn,
            depth=req.depth,
            player_username=req.player_username,
            source=req.source,
        )
        review_id = review_db.save_review(result)
        result["review_id"] = review_id
        return result
    except StockfishNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"引擎分析过程中出现异常：{exc}") from exc


@app.get("/api/reviews")
async def api_list_reviews() -> dict[str, Any]:
    """列出已保存的历史复盘对局列表。"""
    items = review_db.list_reviews(limit=100)
    return {"reviews": items, "total": len(items)}


@app.get("/api/reviews/{review_id}")
async def api_get_review(review_id: int) -> dict[str, Any]:
    """从 SQLite 直接读取历史复盘完整 JSON，免重新跑引擎。"""
    item = review_db.get_review(review_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"未找到 ID 为 {review_id} 的复盘记录。")
    return item


@app.delete("/api/reviews/{review_id}")
async def api_delete_review(review_id: int) -> dict[str, Any]:
    """删除单条历史复盘记录及其关联错招与缓存。"""
    deleted = review_db.delete_review(review_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"未找到 ID 为 {review_id} 的复盘记录。")
    return {"deleted": True, "review_id": review_id}


def coach_locale_cache_key(key: str, locale: CoachLocale) -> str:
    # Older reports were generated under the Simplified Chinese default.
    return key if locale == "zh-CN" else f"{key}:locale={locale}"


@app.post("/api/coach/explain")
async def api_coach_explain(req: CoachExplainRequest, locale: CoachLocale = "zh-CN") -> dict[str, Any]:
    """按需触发单步 AI 教练解析（首次解析自动写入 SQLite 缓存，重复点击直接秒回）与多轮追问。"""
    is_initial_explain = not (req.question and req.question.strip()) and not req.chat_history
    cache_key = coach_locale_cache_key(review_db.build_explain_cache_key(req.review_id, req.move), locale)

    if is_initial_explain and not req.force_refresh:
        cached = review_db.get_coach_cache(cache_key)
        if cached:
            return {
                "reply": cached["reply"],
                "model": cached["model"],
                "cached": True,
                "structured_context": build_move_coach_payload(req.move, req.meta),
            }

    try:
        history_dicts = [t.model_dump() for t in (req.chat_history or [])]
        res = await coach_service.explain_move(
            move=req.move,
            meta=req.meta,
            question=req.question,
            chat_history=history_dicts,
            locale=locale,
        )
        if is_initial_explain:
            review_db.set_coach_cache(
                cache_key=cache_key,
                reply=res["reply"],
                model=res["model"],
                cache_type="explain",
                review_id=req.review_id,
                ply=int(req.move.get("ply") or 0),
            )
        res["cached"] = False
        return res
    except CoachConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/coach/summary")
async def api_coach_summary(req: CoachSummaryRequest, locale: CoachLocale = "zh-CN") -> dict[str, Any]:
    """按需触发本局 3 大关键失误/转折点 AI 复盘总结（带 SQLite 缓存）。"""
    focus = (req.meta or {}).get("focus_color")
    side = focus if focus in ("white", "black") else "both"
    cache_key = coach_locale_cache_key(f"{review_db.build_summary_cache_key(req.review_id, req.moves)}:{side}", locale)
    if not req.force_refresh:
        cached = review_db.get_coach_cache(cache_key)
        if cached:
            return {
                "reply": cached["reply"],
                "model": cached["model"],
                "cached": True,
            }

    try:
        res = await coach_service.summarize_game(
            moves=req.moves,
            meta=req.meta,
            summary_stats=req.summary,
            locale=locale,
        )
        review_db.set_coach_cache(
            cache_key=cache_key,
            reply=res["reply"],
            model=res["model"],
            cache_type="summary",
            review_id=req.review_id,
        )
        res["cached"] = False
        return res
    except CoachConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/stats/tactics")
def tactical_stats(player: str = "", limit: Literal["10", "20", "50", "100"] = "20",
                   side: Literal["white", "black", "all"] = "all"):
    return tactics.summarize(review_db, player, int(limit), side)


@app.post("/api/coach/tactics")
async def tactical_report(player: str = "", limit: Literal["10", "20", "50", "100"] = "20",
                          side: Literal["white", "black", "all"] = "all", locale: CoachLocale = "zh-CN"):
    stats = await asyncio.to_thread(tactical_stats, player, limit, side)
    if not stats["games"]:
        raise HTTPException(400, "当前筛选没有对局")
    payload = tactics.coach_payload(stats)
    config = coach_service.get_effective_config()
    digest = json.dumps([config["model"], config["base_url"], payload])
    key = coach_locale_cache_key("tactics:v1:" + hashlib.sha256(digest.encode()).hexdigest(), locale)
    cached = review_db.get_coach_cache(key)
    if cached:
        return {"reply": cached["reply"], "cached": True}
    try:
        report = await coach_service.tactics_report(payload, locale=locale)
    except (CoachConfigError, ValueError, RuntimeError) as exc:
        raise HTTPException(502, str(exc)) from exc
    review_db.set_coach_cache(key, report["reply"], report["model"], "tactics")
    return {"reply": report["reply"], "cached": False}


@app.get("/api/stats/weaknesses")
async def api_stats_weaknesses() -> dict[str, Any]:
    """跨历史对局汇总个人最常失误阶段（开局/中局/残局）与 Blunder/Mistake 分布。"""
    return review_db.get_weakness_stats()


@app.post("/api/coach/weakness_report")
async def api_coach_weakness_report(locale: CoachLocale = "zh-CN") -> dict[str, Any]:
    """基于历史聚合统计与代表性错招，生成《近期高频弱点诊断与训练建议》。"""
    stats = review_db.get_weakness_stats()
    try:
        report = await coach_service.generate_weakness_report(stats, locale=locale)
        return {
            "reply": report["reply"],
            "model": report["model"],
            "stats": stats,
        }
    except CoachConfigError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/")
async def serve_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("server:app", host=host, port=port, reload=False)
