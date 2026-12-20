"""
coach_service.py
OpenAI 兼容大模型教练代理：结构化防幻觉提词组装、单步解析与多轮追问、本局 3 大关键失误总结。
严禁向大模型投喂裸 PGN，严禁在日志或前端响应中回显明文 LLM_API_KEY。
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Literal, Optional
from urllib.parse import urlparse

from dotenv import load_dotenv
from openai import AsyncOpenAI

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

CoachLocale = Literal["zh-CN", "zh-TW", "en"]
COACH_LANGUAGES = {
    "zh-CN": "Simplified Chinese (zh-CN), using simplified characters",
    "zh-TW": "Traditional Chinese (zh-TW), using traditional characters and natural Taiwanese terminology",
    "en": "English",
}


def coach_system_message(instructions: str, locale: CoachLocale) -> dict[str, str]:
    return {
        "role": "system",
        "content": (
            f"Write the entire response in {COACH_LANGUAGES[locale]}. "
            "This applies to headings and explanations, even when the question or reference data uses another language. "
            "Keep player names, chess notation, and quoted moves as written.\n\n"
            + instructions
        ),
    }


def coach_answer(completion, locale: CoachLocale) -> str:
    answer = (completion.choices[0].message.content or "").strip()
    return answer or {
        "zh-CN": "教练没有返回内容，请检查模型设置。",
        "zh-TW": "教練未傳回內容，請檢查模型設定。",
        "en": "The coach returned no text. Check the model settings.",
    }[locale]


SYSTEM_PROMPT_EXPLAIN = """你是一位经验丰富、温和客观、表达通俗自然的国际象棋私人教练。
你正在协助棋手复盘单步棋。请注意以下铁律（防幻觉最高准则）：
1. 你收到的是由 Stockfish 引擎严格计算出的结构化 JSON 数据（所有评分均为统一的白方视角，正数代表白优，负数代表黑优，M3 代表白方3步杀，-M2 代表黑方2步杀）。
2. 【绝对禁止自行算棋或编造变着】：解释“对手会如何惩罚/应对”时，必须严格依据 JSON 中的 `punishment_line_san`；解释“如果按引擎推荐走会如何发展”时，必须严格依据 `best_line_san` 与 `best_san`。不得捏造任何引擎变着之外的战术、吃子或杀棋！
3. 如果实战着法（`played_san`）就是最佳着法（`best_san`）或评级为 Brilliant/Great/Best/Excellent，请给予肯定，结合 `best_line_san` 点明这步棋在局面、子力协调或战术上的妙处。
4. 如果是 Inaccuracy/Mistake/Blunder/Miss，请温和客观地指出：
   - 这步棋的问题出在哪里（丢分/忽视威胁/错过战术）；
   - 对手接下来最强惩罚路线是什么（引用 `punishment_line_san`）；
   - 原本更好的走法是什么、后续思路如何（引用 `best_san` 与 `best_line_san`）。
5. 语言简洁清晰、分段易读（控制在 180~320 字左右），多用通俗棋理（如王的安全、中心控制、子力出动、战术捉双/牵制等），不要堆砌生硬术语或直接背诵 JSON 字段名。"""

SYSTEM_PROMPT_SUMMARY = """你是一位专业且有温度的国际象棋复盘教练。
下面给你提供本局棋的双方准确度概览，以及由 Stockfish 筛选出的【本局最关键的最多 3 个转折/失误点】结构化数据。
请生成一份简明扼要的复盘总结（约 220~380 字），包含：
1. 本局整体发挥简评（结合双方准确度与对局走势）；
2. 逐一点评这几个关键失误/转折点（严格依据每个节点的 `played_san`、`best_san`、`punishment_line_san`、`best_line_san`，严禁编造数据之外的着法）；
3. 给出 1~2 条下一局立刻用得上的针对性改进建议。"""

SYSTEM_PROMPT_WEAKNESS = """你是一位资深国际象棋训练师。
下面给你提供棋手近期多局复盘聚合出的【失误阶段统计（开局/中局/残局）】、【错招等级分布（Blunder/Mistake/Miss/Inaccuracy）】以及【代表性高损错招样本（全部由 Stockfish 严格算出）】。
请撰写一份简明、有洞察力且可执行的《近期高频弱点诊断与训练建议》（约 280~450 字），包含：
1. 核心痛点定位（指出最薄弱的阶段与主要失分形态）；
2. 结合 2~3 个代表性错招样本点明共性原因（必须严格引用数据中的 `played_san`、`best_san` 与引擎变着，严禁编造不存在的着法）；
3. 制定 2~3 条具体可落地的日常训练处方（如战术题主题、开局原则或残局定式练习）。"""


class CoachConfigError(ValueError):
    """LLM 配置缺失或无效时抛出的异常（不含敏感密钥）。"""


def is_local_ollama_url(base_url: str) -> bool:
    """判断是否为本地 Ollama 或本机免密推理端点。"""
    if not base_url:
        return False
    parsed = urlparse(base_url)
    host = (parsed.hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or ":11434" in base_url


def mask_api_key(raw_key: Optional[str]) -> str:
    """对 API Key 做安全脱敏展示，绝不暴露明文。"""
    key = (raw_key or "").strip()
    if not key:
        return ""
    if key.lower() == "ollama":
        return "ollama"
    if len(key) <= 8:
        return "****"
    return f"{key[:3]}****{key[-3:]}"


def scrub_secret(text: str, secret: Optional[str]) -> str:
    """确保任何异常消息或日志中都不会意外夹带明文 API Key。"""
    if not text:
        return ""
    cleaned = str(text)
    sec = (secret or "").strip()
    if sec and sec.lower() != "ollama" and len(sec) >= 4:
        cleaned = cleaned.replace(sec, "***REDACTED***")
    return cleaned


def build_move_coach_payload(move: dict[str, Any], meta: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """
    严格按防幻觉规范拼装 13 个结构化字段，绝不传入裸 PGN。
    """
    meta = meta or {}
    move_num = move.get("move_number", 1)
    color = move.get("color", "white")
    side_zh = "白方" if color == "white" else "黑方"
    phase_map = {"opening": "开局", "middlegame": "中局", "endgame": "残局"}
    phase_zh = phase_map.get(move.get("phase", ""), "对局中")

    white_player = meta.get("white", "White")
    black_player = meta.get("black", "Black")
    round_info = f"第 {move_num} 回合（总第 {move.get('ply', 1)} 半步 · {phase_zh}）| 白方: {white_player} vs 黑方: {black_player}"

    return {
        "round_info": round_info,
        "player_color": f"{color} ({side_zh})",
        "fen_before": move.get("fen_before", ""),
        "fen_after": move.get("fen_after", ""),
        "played_san": move.get("played_san", ""),
        "classification": f"{move.get('classification', '')} ({move.get('classification_zh', '')})",
        "eval_before_white": move.get("eval_before_white", "+0.00"),
        "eval_after_white": move.get("eval_after_white", "+0.00"),
        "win_loss_pct": move.get("win_loss_pct", 0.0),
        "best_san": move.get("best_san", ""),
        "best_line_san": move.get("best_line_san") or [],
        "punishment_line_san": move.get("punishment_line_san") or [],
        "piece_balance_note": move.get("piece_balance_note", ""),
    }


def pick_top_critical_moments(
    moves: list[dict[str, Any]],
    focus_color: Optional[str] = None,
    top_k: int = 3,
) -> list[dict[str, Any]]:
    """
    从整盘着法中筛选最关键的最多 3 个失误/转折点（按关注方筛选，未选边时分析双方）。
    """
    error_classes = {"Blunder", "Mistake", "Miss", "Inaccuracy"}
    if focus_color in ("white", "black"):
        moves = [m for m in moves if m.get("color") == focus_color]
    candidates = [m for m in moves if m.get("classification") in error_classes]

    if not candidates:
        candidates = sorted(moves, key=lambda m: float(m.get("win_loss_pct", 0.0)), reverse=True)
    else:
        candidates = sorted(candidates, key=lambda m: float(m.get("win_loss_pct", 0.0)), reverse=True)

    # 取胜率损失最大的前 top_k 个，再按对局先后顺序排列方便叙述
    selected = candidates[:top_k]
    selected.sort(key=lambda m: int(m.get("ply", 0)))
    return selected


class CoachService:
    """管理 LLM 客户端配置与按需教练问答调用。"""

    def __init__(self) -> None:
        self._runtime_overrides: dict[str, str] = {}

    def set_runtime_config(
        self,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
        api_key: Optional[str] = None,
    ) -> None:
        if base_url is not None:
            self._runtime_overrides["LLM_BASE_URL"] = base_url.strip()
        if model is not None:
            self._runtime_overrides["LLM_MODEL"] = model.strip()
        if api_key is not None and api_key.strip() != "":
            self._runtime_overrides["LLM_API_KEY"] = api_key.strip()

    def get_effective_config(self) -> dict[str, str]:
        base_url = (
            self._runtime_overrides.get("LLM_BASE_URL")
            or os.getenv("LLM_BASE_URL")
            or "http://localhost:11434/v1"
        ).strip()
        model = (
            self._runtime_overrides.get("LLM_MODEL")
            or os.getenv("LLM_MODEL")
            or "qwen2.5:7b"
        ).strip()
        api_key = (
            self._runtime_overrides.get("LLM_API_KEY")
            if "LLM_API_KEY" in self._runtime_overrides
            else (os.getenv("LLM_API_KEY") or "")
        ).strip()
        return {
            "base_url": base_url,
            "model": model,
            "api_key": api_key,
        }

    def get_public_config(self) -> dict[str, Any]:
        """返回给前端的安全配置信息（绝不含明文 api_key）。"""
        cfg = self.get_effective_config()
        raw_key = cfg["api_key"]
        local_mode = is_local_ollama_url(cfg["base_url"])
        return {
            "llm_base_url": cfg["base_url"],
            "llm_model": cfg["model"],
            "has_api_key": bool(raw_key) or local_mode,
            "api_key_masked": mask_api_key(raw_key),
            "is_local_ollama": local_mode,
        }

    def _build_client(self) -> tuple[AsyncOpenAI, str, str]:
        cfg = self.get_effective_config()
        base_url = cfg["base_url"]
        model = cfg["model"]
        raw_key = cfg["api_key"]

        if not base_url:
            raise CoachConfigError("尚未配置 LLM_BASE_URL，请在 .env 或右上角设置中填写大模型接口地址。")
        if not model:
            raise CoachConfigError("尚未配置 LLM_MODEL，请在 .env 或右上角设置中填写模型名称。")

        if is_local_ollama_url(base_url):
            effective_key = raw_key if raw_key else "ollama"
        else:
            if not raw_key:
                raise CoachConfigError(
                    "当前使用的是云端大模型接口，但尚未配置 LLM_API_KEY。请在右上角「设置」或 .env 文件中配置密钥，或切换至本地 Ollama (http://localhost:11434/v1)。"
                )
            effective_key = raw_key

        client = AsyncOpenAI(
            base_url=base_url,
            api_key=effective_key,
            timeout=45.0,
        )
        return client, model, raw_key

    async def explain_move(
        self,
        move: dict[str, Any],
        meta: Optional[dict[str, Any]] = None,
        question: Optional[str] = None,
        chat_history: Optional[list[dict[str, str]]] = None,
        locale: CoachLocale = "zh-CN",
    ) -> dict[str, Any]:
        """解析当前选中着法，或针对该步进行多轮追问。"""
        client, model, raw_key = self._build_client()
        structured = build_move_coach_payload(move, meta)
        context_json = json.dumps(structured, ensure_ascii=False, indent=2)

        messages: list[dict[str, str]] = [
            coach_system_message(SYSTEM_PROMPT_EXPLAIN, locale),
            {
                "role": "user",
                "content": (
                    "以下是当前着法的 Stockfish 引擎结构化评估数据（严禁超出此数据编造变着）：\n"
                    f"```json\n{context_json}\n```\n"
                    + (
                        "请帮我通俗、清晰地复盘解析这一步棋。"
                        if not (question and question.strip()) and not chat_history
                        else "请基于上述引擎数据准备回答我的问题。"
                    )
                ),
            },
        ]

        if chat_history:
            for item in chat_history[-8:]:
                role = item.get("role", "")
                content = (item.get("content") or "").strip()
                if role in ("user", "assistant") and content:
                    messages.append({"role": role, "content": content})

        if question and question.strip():
            messages.append({"role": "user", "content": question.strip()})

        try:
            completion = await client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.4,
            )
            answer = coach_answer(completion, locale)
            return {
                "reply": answer,
                "model": model,
                "structured_context": structured,
            }
        except Exception as exc:
            safe_msg = scrub_secret(str(exc), raw_key)
            raise RuntimeError(f"调用 AI 教练失败：{safe_msg}") from exc

    async def summarize_game(
        self,
        moves: list[dict[str, Any]],
        meta: Optional[dict[str, Any]] = None,
        summary_stats: Optional[dict[str, Any]] = None,
        locale: CoachLocale = "zh-CN",
    ) -> dict[str, Any]:
        """只提取本局最关键的最多 3 个失误/转折点生成简短复盘总结。"""
        if not moves:
            raise ValueError("当前没有可总结的对局着法数据。")

        client, model, raw_key = self._build_client()
        meta = meta or {}
        summary_stats = summary_stats or {}
        focus_color = meta.get("focus_color")

        critical_moves = pick_top_critical_moments(moves, focus_color=focus_color, top_k=3)
        critical_payloads = [build_move_coach_payload(m, meta) for m in critical_moves]

        overview = {
            "white": meta.get("white", "White"),
            "black": meta.get("black", "Black"),
            "result": meta.get("result", "*"),
            "focus_color": focus_color or "both",
            "white_accuracy": summary_stats.get("white_accuracy"),
            "black_accuracy": summary_stats.get("black_accuracy"),
            "total_plies": len(moves),
            "top_3_critical_moments": critical_payloads,
        }

        messages = [
            coach_system_message(SYSTEM_PROMPT_SUMMARY, locale),
            {
                "role": "user",
                "content": (
                    "请根据以下对局概览与本局最关键的 3 个转折/失误点结构化数据，生成简短复盘总结：\n"
                    f"```json\n{json.dumps(overview, ensure_ascii=False, indent=2)}\n```"
                ),
            },
        ]

        try:
            completion = await client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.45,
            )
            answer = coach_answer(completion, locale)
            return {
                "reply": answer,
                "model": model,
                "critical_plies": [m.get("ply") for m in critical_moves],
            }
        except Exception as exc:
            safe_msg = scrub_secret(str(exc), raw_key)
            raise RuntimeError(f"生成复盘总结失败：{safe_msg}") from exc

    async def generate_weakness_report(self, stats_payload: dict[str, Any], locale: CoachLocale = "zh-CN") -> dict[str, Any]:
        """基于跨对局聚合的阶段弱点统计与代表性错招，生成《近期高频弱点诊断与训练建议》。"""
        total_games = int(stats_payload.get("total_games") or 0)
        if total_games <= 0:
            raise ValueError("历史复盘库中暂无对局记录，请先复盘至少 1 局棋后再生成体检报告。")

        client, model, raw_key = self._build_client()
        messages = [
            coach_system_message(SYSTEM_PROMPT_WEAKNESS, locale),
            {
                "role": "user",
                "content": (
                    "以下是棋手近期历史复盘聚合出的弱点统计与代表性错招结构化数据，请生成《近期高频弱点诊断与训练建议》：\n"
                    f"```json\n{json.dumps(stats_payload, ensure_ascii=False, indent=2)}\n```"
                ),
            },
        ]

        return await self._report(client, model, raw_key, messages, locale)

    async def tactics_report(self, payload, locale: CoachLocale = "zh-CN"):
        messages = [
            coach_system_message("你是国际象棋教练。只按给定汇总写一段简短的战术建议，引用次数，给两项练习。允许指对手引擎首选应招中的形态，未必实战发生或是失误。命中率不是准确率，弃子和困子只是迹象。勿虚构棋步、等级、全站数据或意图，指出小样本限制。纯文本。", locale),
            {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
        ]
        return await self._report(*self._build_client(), messages, locale)

    async def _report(self, client, model, raw_key, messages, locale):
        try:
            completion = await client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.45,
            )
            answer = coach_answer(completion, locale)
            return {
                "reply": answer,
                "model": model,
            }
        except Exception as exc:
            safe_msg = scrub_secret(str(exc), raw_key)
            raise RuntimeError(f"生成训练报告失败：{safe_msg}") from exc


coach_service = CoachService()
