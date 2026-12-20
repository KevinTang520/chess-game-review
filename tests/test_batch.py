import asyncio
import threading
import unittest
from unittest.mock import Mock, AsyncMock, patch
from batch_review import ReviewQueue, fetch_chesscom_recent_games
from db import compute_pgn_hash


def game(value):
    return dict(white="a", black="b", pgn=f'[Link "https://www.chess.com/game/live/{value}"]\n1. e4')


class TestQueue(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = Mock()
        self.engine = Mock()
        self.queue = ReviewQueue(self.db, self.engine)
        self.db.review_headers.return_value = []

    async def test_skip_and_continue(self):
        old = game(1)["pgn"] + " {comment}"
        self.db.review_headers.return_value = [dict(headers=old, pgn_hash=compute_pgn_hash(old))]
        self.engine.analyze_pgn_sync.side_effect = [ValueError("bad game"), {"ok":1}]
        with patch("batch_review.fetch_chesscom_recent_games", new=AsyncMock(
                return_value={"games":[game(1),game(2),game(3),game(3)]})):
            self.queue.start("a", 4, 14)
            with self.assertRaises(ValueError):
                self.queue.start("a", 4, 14)
            await self.queue.task
        state = self.queue.state
        self.assertEqual((state["saved"],state["skipped"],len(state["errors"])), (1,2,1))
        self.db.save_review.assert_called_once_with({"ok":1})

    async def test_stop_partial(self):
        entered = threading.Event()
        release = threading.Event()
        def work(pgn, *args, progress):
            if pgn == game(2)["pgn"]:
                entered.set()
                release.wait(3)
                progress(1, 5)
            return {"ok":1}
        self.engine.analyze_pgn_sync.side_effect = work
        with patch("batch_review.fetch_chesscom_recent_games",new=AsyncMock(
                return_value={"games":[game(1),game(2),game(3)]})):
            self.queue.start("a", 3, 12)
            self.assertTrue(await asyncio.to_thread(entered.wait, 2))
            self.queue.stop()
            release.set()
            await self.queue.task
        self.assertEqual(self.queue.state["status"], "stopped")
        self.db.save_review.assert_called_once()

    async def test_multiple_months(self):
        def raw(i):
            return {"pgn":game(i)["pgn"]}
        def response(payload):
            res = Mock(status_code=200)
            res.json.return_value = payload
            return res
        with patch("httpx.AsyncClient.get", new=AsyncMock(side_effect=[
                response({"archives":["01","02","03"]}),
                response({"games":[raw(i) for i in range(9)]}),
                response({"games":[raw(8),raw(9)]}),
                response({"games":[raw(10)]})])):
            data = await fetch_chesscom_recent_games("a",11,batch=True)
        self.assertEqual(len(data["games"]),11)
        self.assertEqual(data["games"][-1]["pgn"],game(10)["pgn"])
