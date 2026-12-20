"""One cancellable background queue per desktop server."""
import asyncio
import re
import threading
from uuid import uuid4

from db import compute_pgn_hash
from engine_service import ChessComFetchError, StockfishNotFoundError, fetch_chesscom_recent_games


def fingerprints(pgn, digest=None):
    keys = {digest or compute_pgn_hash(pgn)}
    match = re.search(r'^\[Link "https?://(?:www\.)?chess\.com/game/(live|daily)/([\w-]+)', pgn, re.M | re.I)
    if match:
        keys.add(match[1].lower() + "/" + match[2].lower())
    return keys


class BatchStopped(Exception):
    pass


class ReviewQueue:
    def __init__(self, db, engine):
        self.db = db
        self.engine = engine
        self.task = None
        self.state = {"status": "idle"}
        self.stop_event = threading.Event()

    def busy(self):
        return self.task is not None and not self.task.done()

    def start(self, user, count, depth):
        if self.busy():
            raise ValueError("已有批量任务在运行")
        self.stop_event.clear()
        self.state = dict(id=uuid4().hex, status="fetching", username=user, count=count,
                          depth=depth, total=0, saved=0, skipped=0, errors=[], current="", position=0, positions=0)
        self.task = asyncio.create_task(self._run(user, count, depth))
        return self.state.copy()

    def stop(self):
        if self.busy():
            self.stop_event.set()
            if self.state["status"] == "fetching":
                self.state["status"] = "stopped"
                self.task.cancel()
            else:
                self.state["status"] = "stopping"

    def _progress(self, position, positions):
        if self.stop_event.is_set():
            raise BatchStopped()
        self.state.update(position=position, positions=positions)

    def existing(self):
        seen = set()
        for row in self.db.review_headers():
            seen.update(fingerprints(row["headers"] or "", row["pgn_hash"]))
        return seen

    async def _run(self, user, count, depth):
        state = self.state
        try:
            response = await fetch_chesscom_recent_games(user, count, batch=True)
            games = response["games"][:count]
            seen = await asyncio.to_thread(self.existing)
            pending = []
            for game in games:
                keys = fingerprints(game["pgn"])
                if seen.intersection(keys):
                    state["skipped"] += 1
                else:
                    pending.append(game)
                    seen.update(keys)
            state.update(status="running", total=len(games))
            for game in pending:
                self._progress(0, 0)
                label = game["white"] + " vs " + game["black"]
                state["current"] = label
                try:
                    result = await asyncio.to_thread(self.engine.analyze_pgn_sync,
                        game["pgn"], depth, user, "chesscom", progress=self._progress)
                    if self.stop_event.is_set():
                        raise BatchStopped()
                    await asyncio.to_thread(self.db.save_review, result)
                    state["saved"] += 1
                except (BatchStopped, StockfishNotFoundError):
                    raise
                except Exception as exc:
                    state["errors"].append(f"{label} · {str(exc)[:160]}")
            state["status"] = "stopped" if self.stop_event.is_set() else "done"
        except (BatchStopped, asyncio.CancelledError):
            state["status"] = "stopped"
        except Exception as exc:
            state.update(status="failed", message=str(exc) if isinstance(exc, (ChessComFetchError, StockfishNotFoundError))
                         else f"批量复盘失败：{str(exc)[:180]}")
        finally:
            state["current"] = ""
