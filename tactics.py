"""Local tactical patterns from played moves and the engine's first reply."""
import re
from collections import Counter
from functools import lru_cache

import chess

LABELS = {
    "fork": "捉双", "pin": "绝对牵制", "discovery": "闪击",
    "mate": "一步将杀", "loose": "吃无保护子", "defender": "移除防守子",
    "trapped": "困子迹象", "sac": "弃子迹象", "check": "其他将军",
}
VALUES = [0, 1, 3, 3, 5, 9, 100]


@lru_cache(maxsize=16000)
def patterns(fen, uci):
    b = chess.Board(fen)
    m = b.parse_uci(uci)
    if not m:
        raise ValueError("null move")
    us, dst = b.turn, m.to_square
    them = not us
    a = b.copy(stack=False)
    a.push(m)
    tags = []
    if a.is_checkmate():
        return ("mate",)
    enemy = a.occupied_co[them]
    targets = enemy & ~a.pawns
    attacks = a.attacks_mask(dst)
    value = VALUES[a.piece_type_at(dst)]
    captured = VALUES[b.piece_type_at(dst) or 0]
    recapture = any(a.generate_legal_captures(to_mask=chess.BB_SQUARES[dst]))
    if captured and not recapture:
        tags.append("loose")
    if value in (3, 5, 9) and value >= captured + 2 and recapture and not a.is_attacked_by(us, dst):
        tags.append("sac")
    threats = 0
    for sq in chess.scan_forward(targets):
        kind = a.piece_type_at(sq)
        # A newly revealed attack by a stationary slider.
        sliders = a.bishops | a.rooks | a.queens
        if (a.attackers_mask(us, sq) & sliders & b.occupied_co[us]
                & ~b.attackers_mask(us, sq)):
            tags.append("discovery")
        if kind != chess.KING:
            if a.is_pinned(them, sq) and not b.is_pinned(them, sq):
                tags.append("pin")
            if (captured and b.attacks_mask(dst) & chess.BB_SQUARES[sq]
                    and not a.is_attacked_by(them, sq) and a.is_attacked_by(us, sq)):
                tags.append("defender")
        if attacks & chess.BB_SQUARES[sq] and (
                VALUES[kind] > value or not a.is_attacked_by(them, sq)):
            threats += 1
            if (kind != chess.KING and not a.is_check() and not recapture
                    and not b.is_attacked_by(us, sq)
                    and not any(not a.is_attacked_by(us, escape.to_square)
                                for escape in a.generate_legal_moves(from_mask=chess.BB_SQUARES[sq]))):
                tags.append("trapped")
    if threats >= 2:
        tags.append("fork")
    if a.is_check() and not tags:
        tags.append("check")
    return tuple(dict.fromkeys(tags))


def bucket():
    return {"moves": 0, "hits": 0, "counts": Counter()}


def record(group, tags):
    group["moves"] += 1
    group["hits"] += bool(tags)
    group["counts"].update(tags)


def summarize(db, player="", limit=20, side="all"):
    reviews = db.list_reviews(limit=-1)
    # Backfilled older games have larger database IDs. Sort by PGN date and time.
    times = {}
    for header in db.review_headers():
        match = re.search(r'\[(?:UTCTime|StartTime) "(\d{2}:\d{2}:\d{2})"', header["headers"] or "")
        times[header["id"]] = match[1] if match else ""
    reviews.sort(key=lambda r: (r["date_played"].replace("?", "0"), times.get(r["id"], ""), r["id"]), reverse=True)
    names = {}
    for row in reviews:
        name = (row["player_username"] or "").strip()
        if name and name.casefold() in [row[c].strip().casefold() for c in ("white", "black")]:
            names.setdefault(name.casefold(), name)
    named = bool(names)
    if not names:
        for row in reviews:
            for c in ("white", "black"):
                name = row[c].strip()
                if name and name != "?":
                    names.setdefault(name.casefold(), name)
    key = player.strip().casefold() or (next(iter(names), "") if named else "")
    modes = {mode: {"you": bucket(), "peer": bucket(), "examples": {}, "trend": []}
             for mode in ("found", "allowed")}
    history = []
    puzzles = {}
    phases = {name: Counter() for name in ("opening", "middlegame", "endgame")}
    games = peers = 0
    for row in reviews:
        if not key or games >= limit:
            break
        color = next((c for c in ("white", "black") if row[c].strip().casefold() == key), None)
        if not color or side not in ("all", color):
            continue
        review = db.get_review(row["id"])
        if not review or not review["moves"]:
            continue
        try:
            w, b = int(row["white_elo"]), int(row["black_elo"])
            peer = min(w, b) > 0 and abs(w - b) <= 150
        except (TypeError, ValueError):
            peer = False
        games += 1
        peers += peer
        result = row.get("result")
        won = "1-0" if color == "white" else "0-1"
        outcome = ("win" if result == won else "loss" if result in ("0-1", "1-0")
                   else "draw" if result == "1/2-1/2" else "unknown")
        other = "black" if color == "white" else "white"
        history.append(dict(id=row["id"], date=row["date_played"], side=color,
                            opponent=row[other], outcome=outcome, opening=row.get("opening") or "未识别",
                            accuracy=row.get(color + "_accuracy")))
        points = {mode: bucket() for mode in modes}
        for mv in review["moves"]:
            mine = mv["color"] == color
            if mine:
                kind = mv.get("classification")
                phase = phases.get(mv.get("phase"))
                if phase is not None:
                    phase["moves"] += 1
                    phase[kind or "unknown"] += 1
                if kind in ("Blunder", "Mistake", "Miss", "Inaccuracy") and mv.get("best_uci") and mv.get("fen_before"):
                    puzzles.setdefault(mv["fen_before"], dict(id=row["id"], ply=mv["ply"],
                        fen=mv["fen_before"], best=mv["best_uci"], kind=kind,
                        number=mv["move_number"], loss=mv.get("win_loss_pct", 0)))
            if not mine and not peer:
                continue
            line = mv.get("punishment_line_uci") or []
            for mode, data in modes.items():
                found = mode == "found"
                try:
                    tags = (patterns(mv["fen_before"], mv["played_uci"]) if found else
                            patterns(mv["fen_after"], line[0]) if line else ())
                except (KeyError, ValueError, TypeError):
                    continue
                record(data["you" if mine else "peer"], tags)
                if mine:
                    record(points[mode], tags)
                    for tag in tags:
                        samples = data["examples"].setdefault(tag, [])
                        if len(samples) < 5:
                            samples.append({"id": row["id"], "ply": mv["ply"],
                                "move": str(mv["move_number"]) + (". " if color == "white" else "... ") + mv["played_san"],
                                "reply": "" if found else (mv.get("punishment_line_san") or line)[0]})
        for mode, data in modes.items():
            data["trend"].append(dict(points[mode], id=row["id"], date=row["date_played"]))
    for data in modes.values():
        data["trend"].reverse()
    return dict(players=list(names.values()), player=names.get(key, player), games=games,
                peers=peers, labels=LABELS, **modes, history=history, phases=phases,
                puzzles=sorted(puzzles.values(), key=lambda p: -p["loss"]))


def coach_payload(stats):
    result = {"复盘局数": stats["games"], "以下为战术形态次数，可重叠": {}}
    for mode, title in [("found", "实战走出"), ("allowed", "走后引擎首选应招可用")]:
        group = stats[mode]["you"]
        result["以下为战术形态次数，可重叠"][title] = {
            "总手数": group["moves"], "命中手数": group["hits"],
            **{label: group["counts"][tag] for tag, label in LABELS.items()}}
    return result
