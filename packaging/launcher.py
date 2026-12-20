"""Start the installed app and keep its data outside the program directory."""
import argparse
import json
import os
from pathlib import Path
import threading
import time
import urllib.error
import urllib.request
import webbrowser


def is_review_server(url):
    try:
        with urllib.request.urlopen(url + "/api/health", timeout=1) as response:
            data = json.load(response)
        return "engine" in data and "saved_reviews_count" in data
    except (OSError, ValueError):
        return False


def open_when_ready(url):
    for _ in range(50):
        if is_review_server(url):
            webbrowser.open(url)
            return
        time.sleep(0.2)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--data-dir", type=Path,
                        default=Path(os.environ["LOCALAPPDATA"]) / "ChessGameReview" / "data")
    options = parser.parse_args()
    os.environ["CHESS_REVIEW_DATA_DIR"] = str(options.data_dir.resolve())
    url = f"http://127.0.0.1:{options.port}"
    if is_review_server(url):
        if not options.no_browser:
            webbrowser.open(url)
        return
    import server
    import uvicorn

    if not options.no_browser:
        threading.Thread(target=open_when_ready, args=(url,), daemon=True).start()
    uvicorn.run(server.app, host="127.0.0.1", port=options.port)


if __name__ == "__main__":
    main()
