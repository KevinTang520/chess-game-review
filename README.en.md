# Chess Game Review

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · **English**

Review chess games locally with Stockfish. Import public games from Chess.com or paste a PGN. Use the analysis board to replay moves, inspect engine variations, and practice missed opportunities.

## Windows installer

1. Download **ChessGameReview-Setup-Windows-x64.exe** from [Releases](https://github.com/KevinTang520/chess-game-review/releases/latest).
2. Run the installer on Windows 10 or 11 (x64).
3. Open **Chess Game Review** from the Start menu or desktop. Keep its launcher window open while using the review page in your browser.

The installer includes Python, the required packages, and Stockfish. Review history and settings are stored in `%LOCALAPPDATA%\ChessGameReview\data`.

## Game review and training

- **Import and analyze** — Select a recent Chess.com game or paste a PGN. Stockfish evaluates each move and provides candidate lines, accuracy scores, and a win probability chart.
- **Replay and retry** — Playback can pause at your mistakes. Continue watching or retry the position with progressive hints. Review saved mistakes in the training panel.
- **Personal dashboard** — See results, accuracy trends, openings, tactics, and training progress. Compare tactical patterns that appeared in your moves with ones your opponent could have played.
- **Batch review** — In **个人数据中心** (Personal Dashboard), expand **批量拉取并自动复盘** (Batch Review). Choose how many recent games to fetch and the analysis depth. The app skips games already reviewed and saves each completed game.

## Optional AI coach

In **设置** (Settings), choose a cloud provider or set up local [Ollama](https://ollama.com/). For cloud AI, enter your own API key on each computer. The coach uses Stockfish's analysis to explain moves and suggest exercises. Game review and batch review use Stockfish locally.

Use the language selector at the bottom right of the main screen or in the Personal Dashboard to switch between Simplified Chinese, Traditional Chinese, and English. The review controls and dashboard update immediately. AI coach responses and engine explanations can still appear in Chinese.
