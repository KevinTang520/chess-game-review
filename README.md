# ♟ 国际象棋 AI Game Review 本地复盘工具

参考 **Chess.com Game Review** 交互体验构建的完整本地国际象棋复盘工作台。采用 **Python FastAPI + 原生 Stockfish (UCI) + SQLite 本地数据沉淀 + 防幻觉中文 AI 教练 + 零构建链现代暗色前端（离线矢量 SVG 棋子）**。

---

## ✨ 功能全景
1. **Windows 稳定引擎算力**：
   - 采用同步 `SimpleEngine.popen_uci` + 线程锁 + `asyncio.to_thread` 架构，彻底规避 Windows 异步子进程兼容性问题；自动根据 CPU 逻辑核心数分配 `Threads` 与 `256MB Hash`。
   - 对每半步进行 `MultiPV=2` 分析，统一换算为**白方视角**（含杀棋 `M3` / `-M2` 平滑胜率映射），采用 Lichess 公开公式计算单步与整盘准确度，支持 **9 级着法徽章评级**（`!!` 妙手 / `!` 好棋 / `★` 最佳 / `👍` 优秀 / `✓` 良好 / `✕` 错失 / `?!` 欠妥 / `?` 失误 / `??` 败着）。
2. **双渠道棋谱导入**：
   - **Chess.com 拉取**：默认填入用户名 `KevinTangROC`（可任意修改），一键拉取近期公开对局，若我方执黑自动翻转视角使我方朝下。
   - **标准 PGN 粘贴**：支持任意平台导出的 PGN 棋谱，并内置一键载入经典「歌剧院对局」示例。
3. **离线矢量 SVG 棋盘与变着交互推演**：
   - 内置 12 枚本地标准 Staunton 矢量 SVG 棋子（`static/pieces/*.svg`），断网离线 100% 清晰无破图。
   - 棋盘精准叠加 **绿色最佳推荐箭头**、**红/橙色失误箭头** 与 **右上角评级徽章**（翻转棋盘坐标同步翻转）。
   - **引擎变着临时推演**：点击「推荐最佳」或「对手应对/惩罚」中的任意一步变着，可在棋盘上实时推演变化局面并提示下一步箭头，支持 `↩ 退回原对局主线` 或按 `Esc` 立即返回。
   - **原生 SVG 胜率折线图**：高亮标出 `Blunder` / `Mistake` / `Miss` 拐点，点击曲线任意位置直接跳转对应回合。
4. **防幻觉中文 AI 教练 + SQLite 秒开缓存**：
   - 绝不向大模型投喂裸 PGN 瞎算棋！后端组装 13 项引擎结构化变着 JSON，强制大模型严格依据 `best_line_san` 与 `punishment_line_san` 解读棋理。
   - 支持按需**「解析当前步 + 多轮追问」**、**「本局 3 大关键失误总结」**与跨对局**「🩺 近期高频弱点诊断与训练建议」**。
   - 所有已复盘对局与单步 AI 解析均自动存入 `data/reviews.db`，历史抽屉免引擎秒开重放，同一着法重复点击解析直接读本地缓存秒回、不重复消耗 Token。

---

## 🚀 快速启动指南（Windows）

### 第一步：放入原生 Stockfish 引擎
1. 前往 Stockfish 官网下载 Windows 版本：<https://stockfishchess.org/download/>（通常为 `stockfish-windows-x86-64-avx2.zip`）。
2. 解压后将可执行文件重命名为 **`stockfish.exe`**，放入项目下的 `engine/` 文件夹：
   ```text
   chess-game-review/
   └── engine/
       └── stockfish.exe
   ```
   > 提示：即使忘记重命名（如保留 `stockfish-windows-x86-64-avx2.exe` 在 `engine/` 目录内），程序也会自动扫描识别。

### 第二步：一键启动服务
首次运行前确认依赖已安装（如已存在 `.venv` 可直接跳过）：
```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```
双击运行根目录下的 **`start.bat`**：
- 自动启动 FastAPI 后端并打开浏览器访问 <http://127.0.0.1:8000>。

---

## 🤖 AI 教练配置（本地免费 Ollama / 云端 API 一键切换）

你既可以复制 `.env.example` 为 `.env` 配置，也可以直接在**网页右上角点击「⚙️ 设置」弹窗**可视化修改（密钥脱敏持久化保存在本地 SQLite，绝不明文回显）：

### 方案 A：本地 Ollama（免费、断网可用）
1. 安装并启动 [Ollama](https://ollama.com/)，拉取中文能力良好的模型（例如）：
   ```powershell
   ollama pull qwen2.5:7b
   ```
2. 在网页右上角「⚙️ 设置」点击快捷按钮 **「本地 Ollama」**：
   - `LLM_BASE_URL`：`http://localhost:11434/v1`
   - `LLM_MODEL`：`qwen2.5:7b`（或你本地已安装的模型名）
   - `LLM_API_KEY`：`ollama`（或直接留空）

### 方案 B：云端大模型（DeepSeek / OpenAI / Gemini 兼容端点）
在网页右上角「⚙️ 设置」点击对应预设标签并填入你的 API Key 即可：
- **DeepSeek**：`https://api.deepseek.com/v1` · 模型 `deepseek-chat`
- **OpenAI**：`https://api.openai.com/v1` · 模型 `gpt-4o-mini` 或 `gpt-4o`
- **Gemini OpenAI 兼容端点**：`https://generativelanguage.googleapis.com/v1beta/openai/` · 模型 `gemini-2.5-flash`

---

## 📱 同 Wi-Fi 手机 / iPad 平板局域网复盘指南

本工具已针对平板与手机触控操作做专门响应式优化（44px 触控按钮、零双击缩放延迟、窄屏自适应折叠布局）：

1. 用记事本打开 `start.bat`，将：
   ```bat
   set HOST=127.0.0.1
   ```
   修改为：
   ```bat
   set HOST=0.0.0.0
   ```
2. 在电脑终端运行 `ipconfig`，查看当前无线局域网 IPv4 地址（例如 `192.168.1.105`）。
3. 重新双击 `start.bat`（若弹出 Windows 防火墙提示，请勾选「专用网络」允许访问）。
4. 在连接同一 Wi-Fi 的平板或手机浏览器打开 `http://192.168.1.105:8000`，即可躺在沙发上流畅复盘！

---

## 🧪 运行自动化测试
```powershell
.\.venv\Scripts\python.exe -m py_compile server.py engine_service.py coach_service.py db.py
.\.venv\Scripts\python.exe -m unittest discover -s tests -p "test_phase*.py" -v
```

## 在另一台 Windows 电脑使用

登录有权访问此仓库的 GitHub 账号，下载 **Code → Download ZIP** 并解压。安装 Python 3.11 或更新版本，并按上方说明将官方 Stockfish 放到 `engine/stockfish.exe`。在解压后的项目目录打开 PowerShell，运行：

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\start.bat
```

启动后访问 <http://127.0.0.1:8000/>。批量复盘入口位于 **个人数据中心 → 批量拉取并自动复盘**。若需要 AI 教练，请在该电脑的「设置」页配置模型及 API 密钥。历史复盘和 AI 设置保存在该电脑的本地数据库，训练答题进度保存在浏览器。

### Windows 安装包

从 [Releases](https://github.com/KevinTang520/chess-game-review/releases/latest) 下载 **ChessGameReview-Windows-x64-Setup.exe**。在 Windows 10/11 x64 上双击安装，然后通过开始菜单或桌面快捷方式启动。安装包已内置 Python 运行时、依赖和 Stockfish。保持启动窗口打开即可在浏览器中使用。

安装版将历史和设置保存在 `%LOCALAPPDATA%\ChessGameReview\data`。使用 AI 教练时，请在应用内单独配置 API 密钥。
