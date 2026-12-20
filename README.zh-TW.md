# 西洋棋 AI 本機複盤工具

[簡體中文](README.md) · **繁體中文** · [English](README.en.md)

使用 Stockfish 在本機分析棋局。可從 Chess.com 匯入公開對局，或貼上 PGN 棋譜。複盤時可逐步重播、查看引擎變著，並重練錯過的機會。

## Windows 安裝程式

1. 從 [發行版本](https://github.com/KevinTang520/chess-game-review/releases/latest) 下載 **ChessGameReview-Setup-Windows-x64.exe**。
2. 在 Windows 10 或 11（x64）上執行安裝程式。
3. 從開始功能表或桌面開啟 **Chess Game Review**。在瀏覽器使用複盤工具時，請保持啟動視窗開啟。

安裝程式內含 Python、所需套件和 Stockfish。複盤紀錄和設定儲存在 `%LOCALAPPDATA%\ChessGameReview\data`。

## 棋局複盤與訓練

- **匯入與分析**：選擇 Chess.com 的近期對局，或貼上 PGN 棋譜。Stockfish 逐手分析，提供推薦走法、準確率和勝率走勢。
- **重播與重走**：自動重播可在你失誤時暫停。可繼續播放，或搭配分級提示重走，也可從錯題訓練開啟已儲存的題目。
- **個人資料中心**：查看戰績、準確率趨勢、開局、戰術和訓練進度。可對照你實戰走出的戰術與對手可能走出的戰術。
- **批次複盤**：開啟「個人資料中心」，展開「批次擷取並自動複盤」。選擇近期對局數量和分析深度，程式會略過已複盤的對局，並逐局儲存結果。

## 選用 AI 教練

在「設定」選擇雲端服務或設定本機 [Ollama](https://ollama.com/)。使用雲端 AI 時，請在各電腦填入自己的 API 金鑰。教練會依據 Stockfish 分析解釋走法及提供練習建議。一般複盤和批次複盤由本機 Stockfish 執行。

可使用主畫面右下角或個人資料中心頂部的語言按鈕，切換簡體中文、繁體中文或英文。複盤控制項和資料中心會立即切換。AI 教練的新回覆會使用所選語言，包括單步解析、追問和分析報告。
