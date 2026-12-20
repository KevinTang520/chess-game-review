/* =========================================================
   app.js — 国际象棋 AI Game Review 前端完整交互逻辑 (Phase 1 + 2 + 3)
   包含：
   - 本地离线 Kosal Violet 棋子渲染（static/pieces/kosal_violet/*.svg）
   - 引擎变着（Best Line / Punishment Line）点击临时推演 + 下一步箭头 + 一键回主线
   - SVG 最佳/失误箭头 + 目标格右上角徽章（翻转同步映射）
   - 原生 SVG 胜率变化曲线图（点击跳转 + 失误拐点高亮）
   - SQLite 历史抽屉、教练缓存秒开、LLM 设置弹窗、跨对局弱点体检
   ========================================================= */

(() => {
  "use strict";

  const INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  const SAMPLE_PGN = `[Event "Opera Game"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8
13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

  const PIECE_CODES = {
    K: "wK", Q: "wQ", R: "wR", B: "wB", N: "wN", P: "wP",
    k: "bK", q: "bQ", r: "bR", b: "bB", n: "bN", p: "bP",
  };

  const UNICODE_FALLBACK = {
    K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
    k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟",
  };

  // 预加载全部 12 枚本地离线 Kosal Violet 棋子，确保切换零闪烁
  Object.values(PIECE_CODES).forEach((code) => {
    const img = new Image();
    img.src = `/static/pieces/kosal_violet/${code}.svg`;
  });

  const CLASSIFICATION_ORDER = [
    { key: "Brilliant", zh: "妙手", badge: "!!", color: "#1baca6" },
    { key: "Great", zh: "好棋", badge: "!", color: "#5c8bb0" },
    { key: "Best", zh: "最佳", badge: "★", color: "#96bc4b" },
    { key: "Excellent", zh: "优秀", badge: "👍", color: "#96bc4b" },
    { key: "Good", zh: "良好", badge: "✓", color: "#97af8b" },
    { key: "Miss", zh: "错失", badge: "✕", color: "#ff7769" },
    { key: "Inaccuracy", zh: "欠妥", badge: "?!", color: "#f7c631" },
    { key: "Mistake", zh: "失误", badge: "?", color: "#ffa459" },
    { key: "Blunder", zh: "败着", badge: "??", color: "#fa412d" },
  ];

  const LLM_PRESETS = {
    ollama: { url: "http://localhost:11434/v1", model: "qwen2.5:7b", keyPlaceholder: "ollama（本地免密可留空）" },
    deepseek: { url: "https://api.deepseek.com/v1", model: "deepseek-chat", keyPlaceholder: "输入 DeepSeek API Key (sk-...)" },
    openai: { url: "https://api.openai.com/v1", model: "gpt-4o-mini", keyPlaceholder: "输入 OpenAI API Key (sk-...)" },
    gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash", keyPlaceholder: "输入 Gemini API Key" },
  };

  const state = {
    review: null,
    currentPly: 0,
    isFlipped: false,
    autoPlayTimer: null,
    coachRequest: null,
    coachLocale: dashboardLanguage.locale,
    coachSessions: new Map(),
    fetchedGames: [],
    coachChatsByPly: {},
    summaryChat: null,
    summaryCached: false,
    // Phase 3：引擎变着临时推演状态
    // { kind: 'best' | 'punish', stepIndex: number, lineSan: string[], lineUci: string[], fens: string[] }
    variationPreview: null,
  };

  const el = {
    engineStatusBadge: document.getElementById("engineStatusBadge"),
    coachStatusBadge: document.getElementById("coachStatusBadge"),
    historyCountBadge: document.getElementById("historyCountBadge"),
    btnOpenHistory: document.getElementById("btnOpenHistory"),
    btnOpenWeakness: document.getElementById("btnOpenWeakness"),
    btnOpenSettings: document.getElementById("btnOpenSettings"),

    globalAlert: document.getElementById("globalAlert"),
    tabChessCom: document.getElementById("tabChessCom"),
    tabPgn: document.getElementById("tabPgn"),
    btnLoadSample: document.getElementById("btnLoadSample"),
    panelChessCom: document.getElementById("panelChessCom"),
    panelPgn: document.getElementById("panelPgn"),
    chesscomUser: document.getElementById("chesscomUser"),
    btnFetchGames: document.getElementById("btnFetchGames"),
    chesscomGamesSelect: document.getElementById("chesscomGamesSelect"),
    pgnInput: document.getElementById("pgnInput"),
    depthSelect: document.getElementById("depthSelect"),
    btnAnalyze: document.getElementById("btnAnalyze"),
    analyzeProgressText: document.getElementById("analyzeProgressText"),

    topColorDot: document.getElementById("topColorDot"),
    topPlayerName: document.getElementById("topPlayerName"),
    topPlayerElo: document.getElementById("topPlayerElo"),
    bottomColorDot: document.getElementById("bottomColorDot"),
    bottomPlayerName: document.getElementById("bottomPlayerName"),
    bottomPlayerElo: document.getElementById("bottomPlayerElo"),
    gameResultTag: document.getElementById("gameResultTag"),
    plyIndicator: document.getElementById("plyIndicator"),

    variationBanner: document.getElementById("variationBanner"),
    variationBannerText: document.getElementById("variationBannerText"),
    btnVarPrev: document.getElementById("btnVarPrev"),
    btnVarNext: document.getElementById("btnVarNext"),
    btnExitVariation: document.getElementById("btnExitVariation"),

    evalBarContainer: document.getElementById("evalBarContainer"),
    evalBarBlack: document.getElementById("evalBarBlack"),
    evalBarWhite: document.getElementById("evalBarWhite"),
    evalScoreLabel: document.getElementById("evalScoreLabel"),

    chessboard: document.getElementById("chessboard"),
    boardOverlay: document.getElementById("boardOverlay"),

    btnFirst: document.getElementById("btnFirst"),
    btnPrev: document.getElementById("btnPrev"),
    reviewSide: document.getElementById("reviewSide"),
    pauseMode: document.getElementById("pauseMode"),
    plyProgress: document.getElementById("plyProgress"),
    playbackHint: document.getElementById("playbackHint"),
    btnPlay: document.getElementById("btnPlay"),
    btnNext: document.getElementById("btnNext"),
    btnLast: document.getElementById("btnLast"),
    btnFlip: document.getElementById("btnFlip"),

    btnNextMistake: document.getElementById("btnNextMistake"),
    accWhiteName: document.getElementById("accWhiteName"),
    accWhiteVal: document.getElementById("accWhiteVal"),
    accBlackName: document.getElementById("accBlackName"),
    accBlackVal: document.getElementById("accBlackVal"),

    winRateChart: document.getElementById("winRateChart"),
    chartHoverHint: document.getElementById("chartHoverHint"),

    insightEmpty: document.getElementById("insightEmpty"),
    insightBody: document.getElementById("insightBody"),
    insightBadge: document.getElementById("insightBadge"),
    insightMoveTitle: document.getElementById("insightMoveTitle"),
    insightEvalShift: document.getElementById("insightEvalShift"),
    insightWinLoss: document.getElementById("insightWinLoss"),
    insightBestLine: document.getElementById("insightBestLine"),
    insightPunishLine: document.getElementById("insightPunishLine"),

    classificationStats: document.getElementById("classificationStats"),
    moveListContainer: document.getElementById("moveListContainer"),

    btnExplainMove: document.getElementById("btnExplainMove"),
    btnGameSummary: document.getElementById("btnGameSummary"),
    coachMessages: document.getElementById("coachMessages"),
    coachLoading: document.getElementById("coachLoading"),
    coachAskForm: document.getElementById("coachAskForm"),
    coachQuestionInput: document.getElementById("coachQuestionInput"),
    btnSendQuestion: document.getElementById("btnSendQuestion"),

    drawerBackdrop: document.getElementById("drawerBackdrop"),
    historyDrawer: document.getElementById("historyDrawer"),
    btnCloseHistory: document.getElementById("btnCloseHistory"),
    historyList: document.getElementById("historyList"),

    settingsModal: document.getElementById("settingsModal"),
    btnCloseSettings: document.getElementById("btnCloseSettings"),
    btnCancelSettings: document.getElementById("btnCancelSettings"),
    settingsForm: document.getElementById("settingsForm"),
    setBaseUrl: document.getElementById("setBaseUrl"),
    setModel: document.getElementById("setModel"),
    setApiKey: document.getElementById("setApiKey"),
    setKeyHint: document.getElementById("setKeyHint"),
    setDefaultDepth: document.getElementById("setDefaultDepth"),
    settingsSaveMsg: document.getElementById("settingsSaveMsg"),

    weaknessModal: document.getElementById("weaknessModal"),
    btnCloseWeakness: document.getElementById("btnCloseWeakness"),
    weaknessStatsContent: document.getElementById("weaknessStatsContent"),
    btnGenerateWeaknessReport: document.getElementById("btnGenerateWeaknessReport"),
    weaknessReportLoading: document.getElementById("weaknessReportLoading"),
    weaknessReportOutput: document.getElementById("weaknessReportOutput"),
  };

  // ---------------- 棋局 FEN 与 UCI 推演工具 ----------------
  function showAlert(msg) {
    if (!msg) {
      el.globalAlert.classList.add("hidden");
      el.globalAlert.textContent = "";
      return;
    }
    el.globalAlert.textContent = msg;
    el.globalAlert.classList.remove("hidden");
  }

  function createSvgEl(tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function parseFenBoard(fen) {
    const placement = (fen || INITIAL_FEN).split(" ")[0];
    const rows = placement.split("/");
    const grid = {};
    for (let r = 0; r < 8; r++) {
      const rankNum = 8 - r;
      let fileIdx = 0;
      for (const ch of rows[r] || "") {
        if (ch >= "1" && ch <= "8") {
          fileIdx += parseInt(ch, 10);
        } else {
          const sq = String.fromCharCode(97 + fileIdx) + String(rankNum);
          grid[sq] = ch;
          fileIdx += 1;
        }
      }
    }
    return grid;
  }

  /**
   * Phase 3：在前端基于当前合法 FEN 执行单步引擎 UCI 着法（完整支持吃过路兵、王车易位、升变），
   * 返回推演后的新 FEN 字符串，用于点击引擎变着时的本地零延迟棋盘推演。
   */
  function applyUciMoveToFen(fen, uci) {
    if (!fen || !uci || uci.length < 4) return fen;
    const parts = fen.split(" ");
    const grid = parseFenBoard(fen);
    const turn = parts[1] || "w";
    const rights = parts[2] || "-";
    const epTarget = parts[3] || "-";

    const fromSq = uci.slice(0, 2);
    const toSq = uci.slice(2, 4);
    const promo = uci.length >= 5 ? uci[4] : "";

    const revoke = { a1: "Q", h1: "K", e1: "KQ", a8: "q", h8: "k", e8: "kq" };
    const lost = (revoke[fromSq] || "") + (revoke[toSq] || "");
    const castling = [...rights].filter(right => !lost.includes(right)).join("") || "-";
    const movingPiece = grid[fromSq];
    if (!movingPiece) return fen;

    const fromFile = fromSq.charCodeAt(0) - 97;
    const fromRank = parseInt(fromSq[1], 10);
    const toFile = toSq.charCodeAt(0) - 97;
    const toRank = parseInt(toSq[1], 10);

    // 1. 吃过路兵：兵斜走且目标格为空（或等于 epTarget）
    if ((movingPiece === "P" || movingPiece === "p") && fromFile !== toFile && !grid[toSq]) {
      const capturedPawnSq = String.fromCharCode(97 + toFile) + String(fromRank);
      delete grid[capturedPawnSq];
    }

    // 2. 王车易位：王横移 2 格时同步移动对应车
    if ((movingPiece === "K" || movingPiece === "k") && Math.abs(toFile - fromFile) === 2) {
      const rankStr = String(fromRank);
      if (toFile === 6) {
        // 短易位 h -> f
        grid["f" + rankStr] = grid["h" + rankStr];
        delete grid["h" + rankStr];
      } else if (toFile === 2) {
        // 长易位 a -> d
        grid["d" + rankStr] = grid["a" + rankStr];
        delete grid["a" + rankStr];
      }
    }

    // 3. 移动棋子并处理升变
    delete grid[fromSq];
    if (promo) {
      grid[toSq] = turn === "w" ? promo.toUpperCase() : promo.toLowerCase();
    } else {
      grid[toSq] = movingPiece;
    }

    // 4. 更新下一步过路兵目标格
    let nextEp = "-";
    if ((movingPiece === "P" || movingPiece === "p") && Math.abs(toRank - fromRank) === 2) {
      const midRank = (fromRank + toRank) / 2;
      nextEp = String.fromCharCode(97 + fromFile) + String(midRank);
    }

    // 5. 序列化回 FEN 棋盘段
    const rankStrings = [];
    for (let rank = 8; rank >= 1; rank--) {
      let emptyCount = 0;
      let rowStr = "";
      for (let file = 0; file < 8; file++) {
        const sq = String.fromCharCode(97 + file) + String(rank);
        if (grid[sq]) {
          if (emptyCount > 0) {
            rowStr += String(emptyCount);
            emptyCount = 0;
          }
          rowStr += grid[sq];
        } else {
          emptyCount += 1;
        }
      }
      if (emptyCount > 0) rowStr += String(emptyCount);
      rankStrings.push(rowStr);
    }

    const nextTurn = turn === "w" ? "b" : "w";
    return `${rankStrings.join("/")} ${nextTurn} ${castling} ${nextEp} 0 1`;
  }

  function buildVariationFens(baseFen, uciList) {
    const fens = [];
    let cur = baseFen;
    for (const u of uciList) {
      cur = applyUciMoveToFen(cur, u);
      fens.push(cur);
    }
    return fens;
  }

  function squareToGrid(sq, isFlipped) {
    const file = sq.charCodeAt(0) - 97;
    const rank = parseInt(sq[1], 10) - 1;
    return isFlipped ? { col: 7 - file, row: rank } : { col: file, row: 7 - rank };
  }

  function gridToSquare(col, row, isFlipped) {
    const file = isFlipped ? 7 - col : col;
    const rank = isFlipped ? row : 7 - row;
    return String.fromCharCode(97 + file) + String(rank + 1);
  }

  function parseUci(uci) {
    if (!uci || uci.length < 4) return null;
    return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  }

  function getCurrentMoveObj() {
    if (!state.review || state.currentPly <= 0) return null;
    return state.review.moves[state.currentPly - 1] || null;
  }

  function getActiveBoardFen() {
    if (state.variationPreview) {
      const vp = state.variationPreview;
      return vp.fens[vp.stepIndex] || INITIAL_FEN;
    }
    if (!state.review) return INITIAL_FEN;
    if (state.currentPly <= 0) return state.review.meta.initial_fen || INITIAL_FEN;
    const mv = state.review.moves[state.currentPly - 1];
    return mv ? mv.fen_after : INITIAL_FEN;
  }

  // ---------------- Phase 3：变着推演启动与退回主线 ----------------
  function enterVariationPreview(kind, stepIndex) {
    const mv = getCurrentMoveObj();
    if (!mv) return;
    stopAutoPlay();

    const lineSan = kind === "best" ? mv.best_line_san || [] : mv.punishment_line_san || [];
    const lineUci = kind === "best" ? mv.best_line_uci || [] : mv.punishment_line_uci || [];
    if (!lineSan.length || !lineUci.length) return;

    const baseFen = kind === "best" ? mv.fen_before : mv.fen_after;
    const fens = buildVariationFens(baseFen, lineUci);
    const clampedIdx = Math.max(0, Math.min(lineUci.length - 1, stepIndex));

    state.variationPreview = {
      kind,
      stepIndex: clampedIdx,
      lineSan,
      lineUci,
      fens,
    };
    renderBoard();
  }

  function stepVariationPreview(delta) {
    if (!state.variationPreview) return;
    const vp = state.variationPreview;
    const nextIdx = vp.stepIndex + delta;
    if (nextIdx < 0 || nextIdx >= vp.lineUci.length) return;
    const moved = Math.max(vp.stepIndex, nextIdx);
    vp.stepIndex = nextIdx;
    renderBoard();
    studio.animate(vp.lineUci[moved], vp.lineSan[moved], delta < 0);
  }

  function exitVariationPreview() {
    if (!state.variationPreview) return;
    state.variationPreview = null;
    renderBoard();
  }

  // ---------------- 棋盘与离线 Kosal Violet 棋子 + 箭头渲染 ----------------
  function renderBoard() {
    const fen = studio.current();
    const pieceMap = parseFenBoard(fen);
    const mv = getCurrentMoveObj();
    const vp = state.variationPreview;

    const hlMoveSquares = new Set();
    const hlPreviewSquares = new Set();
    let checkedKingSq = null;

    if (studio.inBranch()) {
      const uci = studio.last().uci;
      if (uci) {
        hlPreviewSquares.add(uci.slice(0, 2));
        hlPreviewSquares.add(uci.slice(2, 4));
      }
    } else if (vp) {
      const curUci = vp.lineUci[vp.stepIndex];
      const curSan = vp.lineSan[vp.stepIndex] || "";
      if (curUci && curUci.length >= 4) {
        hlPreviewSquares.add(curUci.slice(0, 2));
        hlPreviewSquares.add(curUci.slice(2, 4));
      }
      if (curSan.includes("+") || curSan.includes("#")) {
        const turnInFen = (fen.split(" ")[1] || "w");
        const kingChar = turnInFen === "w" ? "K" : "k";
        for (const [sq, p] of Object.entries(pieceMap)) {
          if (p === kingChar) {
            checkedKingSq = sq;
            break;
          }
        }
      }
    } else if (mv) {
      if (mv.played_uci && mv.played_uci.length >= 4) {
        hlMoveSquares.add(mv.played_uci.slice(0, 2));
        hlMoveSquares.add(mv.played_uci.slice(2, 4));
      }
      if (mv.played_san.includes("+") || mv.played_san.includes("#")) {
        const targetKingChar = mv.color === "white" ? "k" : "K";
        for (const [sq, p] of Object.entries(pieceMap)) {
          if (p === targetKingChar) {
            checkedKingSq = sq;
            break;
          }
        }
      }
    }

    drawSquares(el.chessboard, pieceMap, state.isFlipped, hlMoveSquares, hlPreviewSquares, checkedKingSq);
    renderVariationBanner();
    if (studio.inBranch()) el.boardOverlay.replaceChildren();
    else renderOverlaySVG(mv, vp);
    renderEvalBar(mv);
    renderPlayerBars();
    if (studio.inBranch()) {
      el.plyIndicator.textContent = fen.split(" ")[1] === "w" ? "推演 · 白方走" : "推演 · 黑方走";
    }
    studio.refresh();
    renderMoveInsight(mv);
    renderWinRateChart();
    highlightActivePlyInList();
    updateControlButtons();
  }

  function drawSquares(board, pieceMap, flipped, hlMoveSquares, hlPreviewSquares = new Set(), checkedKingSq = null) {
    const interactive = board === trainingBoard;
    board.innerHTML = "";
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const sq = gridToSquare(col, row, flipped);
        const fileIdx = sq.charCodeAt(0) - 97;
        const rankIdx = parseInt(sq[1], 10) - 1;
        const isLight = (fileIdx + rankIdx) % 2 === 1;

        const sqDiv = document.createElement(interactive ? "button" : "div");
        if (interactive) sqDiv.setAttribute("aria-label", [sq, pieceMap[sq]].filter(Boolean).join(" "));
        sqDiv.className = `square ${isLight ? "light" : "dark"}`;
        sqDiv.dataset.square = sq;

        if (hlPreviewSquares.has(sq)) {
          sqDiv.classList.add("hl-preview");
        } else if (hlMoveSquares.has(sq)) {
          sqDiv.classList.add("hl-move");
        }
        if (checkedKingSq === sq) sqDiv.classList.add("in-check");

        if (col === 0) {
          const rSpan = document.createElement("span");
          rSpan.className = "coord-rank";
          rSpan.textContent = sq[1];
          sqDiv.appendChild(rSpan);
        }
        if (row === 7) {
          const fSpan = document.createElement("span");
          fSpan.className = "coord-file";
          fSpan.textContent = sq[0];
          sqDiv.appendChild(fSpan);
        }

        const pc = pieceMap[sq];
        if (pc && PIECE_CODES[pc]) {
          const code = PIECE_CODES[pc];
          const img = document.createElement("img");
          img.className = "board-piece";
          img.src = `/static/pieces/kosal_violet/${code}.svg`;
          img.alt = code;
          img.draggable = false;
          img.onerror = () => {
            img.replaceWith(createFallbackGlyph(pc));
          };
          sqDiv.appendChild(img);
        }
        board.appendChild(sqDiv);
      }
    }

  }

  function createFallbackGlyph(pc) {
    const span = document.createElement("span");
    const isWhite = pc === pc.toUpperCase();
    span.className = `piece-glyph ${isWhite ? "piece-white" : "piece-black"}`;
    span.textContent = UNICODE_FALLBACK[pc] || pc;
    return span;
  }

  function renderVariationBanner() {
    const vp = state.variationPreview;
    if (!vp) {
      el.variationBanner.classList.add("hidden");
      return;
    }
    el.variationBanner.classList.remove("hidden");
    const kindLabel = vp.kind === "best" ? "推荐最佳线" : "对手惩罚线";
    const curSan = vp.lineSan[vp.stepIndex] || "";
    const nextSan = vp.lineSan[vp.stepIndex + 1];
    el.variationBannerText.textContent = `${kindLabel} 第 ${vp.stepIndex + 1}/${vp.lineSan.length} 步：${curSan}${
      nextSan ? `（下一步箭头：${nextSan}）` : "（变着终点）"
    }`;
    el.btnVarPrev.disabled = vp.stepIndex <= 0;
    el.btnVarNext.disabled = vp.stepIndex >= vp.lineSan.length - 1;
  }

  function buildArrowPolygon(fromSq, toSq, color, opacity = 0.86) {
    const a = squareToGrid(fromSq, state.isFlipped);
    const b = squareToGrid(toSq, state.isFlipped);
    const x1 = a.col * 100 + 50;
    const y1 = a.row * 100 + 50;
    const x2 = b.col * 100 + 50;
    const y2 = b.row * 100 + 50;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return null;

    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    const startOffset = 18;
    const headLen = 34;
    const shaftHalf = 10.5;
    const headHalf = 25;

    const sx = x1 + ux * startOffset;
    const sy = y1 + uy * startOffset;
    const hx = x2 - ux * headLen;
    const hy = y2 - uy * headLen;

    const pts = [
      `${sx + px * shaftHalf},${sy + py * shaftHalf}`,
      `${hx + px * shaftHalf},${hy + py * shaftHalf}`,
      `${hx + px * headHalf},${hy + py * headHalf}`,
      `${x2},${y2}`,
      `${hx - px * headHalf},${hy - py * headHalf}`,
      `${hx - px * shaftHalf},${hy - py * shaftHalf}`,
      `${sx - px * shaftHalf},${sy - py * shaftHalf}`,
    ].join(" ");

    return createSvgEl("polygon", {
      points: pts,
      fill: color,
      "fill-opacity": opacity,
      stroke: "rgba(0,0,0,0.28)",
      "stroke-width": "1.5",
      "stroke-linejoin": "round",
    });
  }

  function renderOverlaySVG(mv, vp) {
    el.boardOverlay.innerHTML = "";

    // Phase 3：若处于变着临时推演模式，绘制当前变着落子箭头 + 下一步预示箭头
    if (vp) {
      const curPair = parseUci(vp.lineUci[vp.stepIndex]);
      if (curPair) {
        const curArrow = buildArrowPolygon(curPair.from, curPair.to, "#38bdf8", 0.78);
        if (curArrow) el.boardOverlay.appendChild(curArrow);
      }
      const nextUci = vp.lineUci[vp.stepIndex + 1];
      const nextPair = parseUci(nextUci);
      if (nextPair) {
        const nextColor = vp.kind === "best" ? "#62b53a" : "#ffa459";
        const nextArrow = buildArrowPolygon(nextPair.from, nextPair.to, nextColor, 0.9);
        if (nextArrow) el.boardOverlay.appendChild(nextArrow);
      }
      return;
    }

    if (!mv) return;

    const bestPair = parseUci(mv.best_uci);
    const playedPair = parseUci(mv.played_uci);

    // 1) 绿色箭头标引擎最佳着法
    if (bestPair) {
      const greenArrow = buildArrowPolygon(bestPair.from, bestPair.to, "#62b53a", 0.85);
      if (greenArrow) el.boardOverlay.appendChild(greenArrow);
    }

    // 2) 红/橙色箭头标 Mistake / Blunder / Miss 实际着法
    const badClasses = { Mistake: "#ffa459", Blunder: "#fa412d", Miss: "#ff6252" };
    if (playedPair && badClasses[mv.classification] && mv.played_uci !== mv.best_uci) {
      const badArrow = buildArrowPolygon(playedPair.from, playedPair.to, badClasses[mv.classification], 0.88);
      if (badArrow) el.boardOverlay.appendChild(badArrow);
    }

    // 3) 目标格右上角小圆徽章（随棋盘翻转自动同步映射）
    if (playedPair) {
      const dest = squareToGrid(playedPair.to, state.isFlipped);
      const cx = dest.col * 100 + 82;
      const cy = dest.row * 100 + 18;
      const g = createSvgEl("g");
      const circle = createSvgEl("circle", {
        cx,
        cy,
        r: 16,
        fill: mv.color_hex || "#96bc4b",
        stroke: "#181715",
        "stroke-width": "2.5",
      });
      const text = createSvgEl("text", {
        x: cx,
        y: cy + 5,
        "text-anchor": "middle",
        fill: "#111111",
        "font-size": mv.badge && mv.badge.length >= 2 ? "14" : "15",
        "font-weight": "900",
        "font-family": "Segoe UI, Arial, sans-serif",
      });
      text.textContent = mv.badge || "★";
      g.appendChild(circle);
      g.appendChild(text);
      el.boardOverlay.appendChild(g);
    }
  }

  function renderEvalBar(mv, evaluation) {
    let whiteWin = 52.0;
    let evalText = "+0.20";
    if (state.review) {
      if (mv) {
        whiteWin = mv.white_win_after;
        evalText = mv.eval_after_white;
      } else if (state.review.initial_eval) {
        whiteWin = state.review.initial_eval.white_win_pct;
        evalText = state.review.initial_eval.eval_white;
      }
    }
    if (studio.inBranch()) {
      whiteWin = 50;
      evalText = "…";
    }
    if (evaluation) {
      whiteWin = evaluation.win;
      evalText = evaluation.score;
    }
    const clampedWhite = Math.max(3, Math.min(97, whiteWin));
    el.evalBarContainer.classList.toggle("flipped", state.isFlipped);
    el.evalBarWhite.style.height = `${clampedWhite}%`;
    el.evalBarBlack.style.height = `${100 - clampedWhite}%`;
    el.evalScoreLabel.textContent = evalText;

    const blackWinning = whiteWin < 50;
    const putLabelTop = state.isFlipped ? !blackWinning : blackWinning;
    el.evalScoreLabel.classList.toggle("black-winning", putLabelTop);
  }

  // ---------------- 原生 SVG 胜率变化折线图 ----------------
  function renderWinRateChart() {
    const svg = el.winRateChart;
    svg.innerHTML = "";
    const W = 500;
    const H = 110;
    const padY = 6;

    svg.appendChild(
      createSvgEl("line", {
        x1: 0,
        y1: H / 2,
        x2: W,
        y2: H / 2,
        stroke: "rgba(255,255,255,0.18)",
        "stroke-width": "1",
        "stroke-dasharray": "4,4",
      })
    );

    if (!state.review || !state.review.moves || state.review.moves.length === 0) {
      const hint = createSvgEl("text", {
        x: W / 2,
        y: H / 2 + 4,
        "text-anchor": "middle",
        fill: "#777570",
        "font-size": "12",
      });
      hint.textContent = "复盘后此处生成整盘白方胜率曲线";
      svg.appendChild(hint);
      return;
    }

    const moves = state.review.moves;
    const total = moves.length;
    const initWin = state.review.initial_eval ? state.review.initial_eval.white_win_pct : 52.0;

    const points = [{ ply: 0, win: initWin, mv: null }];
    for (const m of moves) points.push({ ply: m.ply, win: m.white_win_after, mv: m });

    const plyToX = (ply) => (total <= 1 ? W / 2 : (ply / total) * W);
    const winToY = (win) => {
      const clamped = Math.max(0, Math.min(100, win));
      return padY + ((100 - clamped) / 100) * (H - padY * 2);
    };

    const areaCoords = [`0,${H}`];
    const lineCoords = [];
    for (const pt of points) {
      const x = plyToX(pt.ply).toFixed(1);
      const y = winToY(pt.win).toFixed(1);
      areaCoords.push(`${x},${y}`);
      lineCoords.push(`${x},${y}`);
    }
    areaCoords.push(`${W},${H}`);

    svg.appendChild(createSvgEl("polygon", { points: areaCoords.join(" "), fill: "rgba(238, 238, 213, 0.22)" }));
    svg.appendChild(
      createSvgEl("polyline", {
        points: lineCoords.join(" "),
        fill: "none",
        stroke: "#eeeed5",
        "stroke-width": "2",
        "stroke-linejoin": "round",
      })
    );

    const curX = plyToX(state.currentPly);
    const curPt = points[state.currentPly] || points[0];
    const curY = winToY(curPt.win);

    svg.appendChild(createSvgEl("line", { x1: curX, y1: 0, x2: curX, y2: H, stroke: "#81b64c", "stroke-width": "2" }));

    const highlightColors = { Blunder: "#fa412d", Mistake: "#ffa459", Miss: "#ff7769" };
    for (const pt of points) {
      if (!pt.mv) continue;
      const col = highlightColors[pt.mv.classification];
      if (!col) continue;
      const dot = createSvgEl("circle", {
        cx: plyToX(pt.ply),
        cy: winToY(pt.win),
        r: pt.mv.classification === "Blunder" ? "4.6" : "3.8",
        fill: col,
        stroke: "#151412",
        "stroke-width": "1.2",
      });
      const title = createSvgEl("title");
      const prefix = pt.mv.color === "white" ? `${pt.mv.move_number}.` : `${pt.mv.move_number}...`;
      title.textContent = `${prefix} ${pt.mv.played_san} (${pt.mv.classification_zh} · 损失 ${pt.mv.win_loss_pct}%)`;
      dot.appendChild(title);
      svg.appendChild(dot);
    }

    svg.appendChild(
      createSvgEl("circle", {
        cx: curX,
        cy: curY,
        r: "5",
        fill: "#81b64c",
        stroke: "#ffffff",
        "stroke-width": "1.8",
      })
    );
  }

  function handleChartPointer(e, shouldJump) {
    if (!state.review || !state.review.moves || !state.review.moves.length) return;
    const rect = el.winRateChart.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nearestPly = Math.round(ratio * state.review.moves.length);

    if (nearestPly === 0) {
      el.chartHoverHint.textContent = "初始局面";
    } else {
      const mv = state.review.moves[nearestPly - 1];
      if (mv) {
        const prefix = mv.color === "white" ? `${mv.move_number}.` : `${mv.move_number}...`;
        el.chartHoverHint.textContent = `${prefix} ${mv.played_san} (${mv.eval_after_white} · ${mv.classification_zh})`;
      }
    }

    if (shouldJump) {
      stopAutoPlay();
      goToPly(nearestPly);
    }
  }

  function renderPlayerBars() {
    const meta = state.review ? state.review.meta : null;
    const whiteName = meta ? meta.white : "白方 (White)";
    const blackName = meta ? meta.black : "黑方 (Black)";
    const whiteElo = meta && meta.white_elo ? `(${meta.white_elo})` : "";
    const blackElo = meta && meta.black_elo ? `(${meta.black_elo})` : "";

    if (!state.isFlipped) {
      el.topColorDot.className = "color-dot black-dot";
      el.topPlayerName.textContent = blackName;
      el.topPlayerElo.textContent = blackElo;
      el.bottomColorDot.className = "color-dot white-dot";
      el.bottomPlayerName.textContent = whiteName;
      el.bottomPlayerElo.textContent = whiteElo;
    } else {
      el.topColorDot.className = "color-dot white-dot";
      el.topPlayerName.textContent = whiteName;
      el.topPlayerElo.textContent = whiteElo;
      el.bottomColorDot.className = "color-dot black-dot";
      el.bottomPlayerName.textContent = blackName;
      el.bottomPlayerElo.textContent = blackElo;
    }

    el.gameResultTag.textContent = meta ? `结果: ${meta.result} · Depth ${meta.depth}` : "*";
    if (!state.review || state.currentPly === 0) {
      el.plyIndicator.textContent = `初始局面 (0 / ${state.review ? state.review.moves.length : 0})`;
    } else {
      const mv = getCurrentMoveObj();
      const prefix = mv.color === "white" ? `${mv.move_number}.` : `${mv.move_number}...`;
      el.plyIndicator.textContent = state.variationPreview
        ? `🔬 推演分支中 · 原主线 ${prefix} ${mv.played_san}`
        : `${prefix} ${mv.played_san} (${state.currentPly} / ${state.review.moves.length})`;
    }
  }

  // ---------------- Phase 3：可点击推演的引擎变着按钮渲染 ----------------
  function renderPvChips(container, kind, sanList, uciList) {
    container.innerHTML = "";
    if (!sanList || sanList.length === 0) {
      const emptySpan = document.createElement("span");
      emptySpan.style.color = "var(--text-muted)";
      emptySpan.textContent = "（无后续变着）";
      container.appendChild(emptySpan);
      return;
    }

    const vp = state.variationPreview;
    sanList.forEach((san, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pv-step-chip";
      if (vp && vp.kind === kind && vp.stepIndex === idx) {
        btn.classList.add(kind === "best" ? "active-best" : "active-punish");
      }
      btn.textContent = `${idx + 1}. ${san}`;
      btn.title = "点击在棋盘上推演此步变化与下一步提示箭头";
      if (uciList && uciList[idx]) {
        btn.addEventListener("click", () => {
          if (vp && vp.kind === kind && vp.stepIndex === idx) {
            exitVariationPreview();
          } else {
            enterVariationPreview(kind, idx);
          }
        });
      }
      container.appendChild(btn);
    });
  }

  const reasons = new WeakMap();
  async function showReason(move) {
    const box = document.getElementById("mistakeReason");
    box.classList.add("hidden");
    if (!move?.best_uci || !["Mistake", "Miss", "Blunder", "Inaccuracy"].includes(move.classification)) return;
    if (!reasons.has(move)) {
      const body = { fen: move.fen_before, played: move.played_uci, best: move.best_uci,
        reply: move.punishment_line_uci?.[0] || "" };
      reasons.set(move, fetch("/api/training/reason", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      }).then(response => response.json()).then(data => data.reason).catch(() => ""));
    }
    const reason = await reasons.get(move);
    if (reason && getCurrentMoveObj() === move) {
      box.textContent = reason;
      box.classList.remove("hidden");
    }
  }

  function renderMoveInsight(mv) {
    showReason(mv);
    if (!mv) {
      el.insightEmpty.textContent = state.review ? "已载入对局。点击播放，或从棋谱选择一步查看评估。" : "导入对局或打开历史复盘，也可以直接在棋盘上试走。";
      el.insightEmpty.classList.remove("hidden");
      el.insightBody.classList.add("hidden");
      return;
    }
    el.insightEmpty.classList.add("hidden");
    el.insightBody.classList.remove("hidden");

    el.insightBadge.textContent = `${mv.badge} ${mv.classification_zh} (${mv.classification})`;
    el.insightBadge.style.backgroundColor = mv.color_hex || "#96bc4b";

    const movePrefix = mv.color === "white" ? `${mv.move_number}.` : `${mv.move_number}...`;
    el.insightMoveTitle.textContent = `${movePrefix} ${mv.played_san}`;
    el.insightEvalShift.textContent = `${mv.eval_before_white} → ${mv.eval_after_white}`;
    el.insightWinLoss.textContent = `行棋方胜率损失：${mv.win_loss_pct}% · 单步准确度：${mv.accuracy}%`;

    renderPvChips(el.insightBestLine, "best", mv.best_line_san, mv.best_line_uci);
    renderPvChips(el.insightPunishLine, "punish", mv.punishment_line_san, mv.punishment_line_uci);
  }

  function renderReviewSummaryAndMoves() {
    if (!state.review) {
      el.accWhiteVal.textContent = "--";
      el.accBlackVal.textContent = "--";
      el.classificationStats.innerHTML = "";
      el.moveListContainer.innerHTML = '<div class="empty-placeholder">暂无着法记录</div>';
      return;
    }

    const { meta, summary, moves } = state.review;
    el.accWhiteName.textContent = meta.white || "白方";
    el.accBlackName.textContent = meta.black || "黑方";
    el.accWhiteVal.textContent = `${summary.white_accuracy}%`;
    el.accBlackVal.textContent = `${summary.black_accuracy}%`;

    el.classificationStats.innerHTML = "";
    for (const item of CLASSIFICATION_ORDER) {
      const wCnt = summary.counts.white[item.key] || 0;
      const bCnt = summary.counts.black[item.key] || 0;
      const row = document.createElement("div");
      row.className = "cls-stat-row";
      row.title = `点击跳到下一处「${item.zh} (${item.key})」`;
      row.innerHTML = `
        <span class="cls-count-w" style="color:${wCnt > 0 ? item.color : "var(--text-muted)"}">${wCnt}</span>
        <span class="cls-label-center">
          <span class="cls-mini-badge" style="background:${item.color}">${item.badge}</span>
          <span>${item.zh}</span>
        </span>
        <span class="cls-count-b" style="color:${bCnt > 0 ? item.color : "var(--text-muted)"}">${bCnt}</span>
      `;
      row.addEventListener("click", () => jumpToNextClassification([item.key]));
      el.classificationStats.appendChild(row);
    }

    el.moveListContainer.innerHTML = "";
    for (let i = 0; i < moves.length; i += 2) {
      const wMove = moves[i];
      const bMove = moves[i + 1] || null;
      const pairRow = document.createElement("div");
      pairRow.className = "move-pair-row";

      const numSpan = document.createElement("span");
      numSpan.className = "move-num-cell";
      numSpan.textContent = `${wMove.move_number}.`;
      pairRow.appendChild(numSpan);

      pairRow.appendChild(createMovePlyButton(wMove));
      pairRow.appendChild(bMove ? createMovePlyButton(bMove) : document.createElement("span"));
      el.moveListContainer.appendChild(pairRow);
    }
  }

  function createMovePlyButton(mv) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "move-ply-btn";
    btn.dataset.ply = String(mv.ply);

    const sanSpan = document.createElement("span");
    sanSpan.textContent = mv.played_san;

    const badgeSpan = document.createElement("span");
    badgeSpan.className = "ply-badge-tag";
    badgeSpan.style.backgroundColor = mv.color_hex || "#96bc4b";
    badgeSpan.textContent = mv.badge;

    btn.appendChild(sanSpan);
    btn.appendChild(badgeSpan);
    btn.addEventListener("click", () => goToPly(mv.ply));
    return btn;
  }

  function highlightActivePlyInList() {
    const buttons = el.moveListContainer.querySelectorAll(".move-ply-btn");
    buttons.forEach((btn) => {
      const isCurrent = Number(btn.dataset.ply) === state.currentPly;
      btn.classList.toggle("active", isCurrent);
      if (!isCurrent) return;

      // Keep the selected move visible without scrolling the page.
      const list = el.moveListContainer;
      const buttonRect = btn.getBoundingClientRect();
      const visibleTop = list.getBoundingClientRect().top + list.clientTop;
      const visibleBottom = visibleTop + list.clientHeight;
      if (buttonRect.top < visibleTop) {
        list.scrollTop += buttonRect.top - visibleTop;
      } else if (buttonRect.bottom > visibleBottom) {
        list.scrollTop += buttonRect.bottom - visibleBottom;
      }
    });
  }

  function updateControlButtons() {
    const hasReview = Boolean(state.review && state.review.moves.length > 0);
    const hasMoveSelected = Boolean(hasReview && state.currentPly > 0);
    const busy = Boolean(state.coachRequest);
    const atEnd = !hasReview || state.currentPly >= state.review.moves.length;
    el.btnFirst.disabled = el.btnPrev.disabled = !hasMoveSelected;
    el.btnLast.disabled = el.btnNext.disabled = atEnd;
    el.btnPlay.disabled = !hasReview;
    retryCurrent.disabled = !getCurrentMoveObj()?.best_uci || Boolean(state.variationPreview);
    el.plyProgress.textContent = hasReview ? `${state.currentPly} / ${state.review.moves.length} 半步` : "";
    el.btnNextMistake.disabled = !hasReview || !el.reviewSide.value;
    el.btnGameSummary.disabled = !hasReview || busy;
    el.btnExplainMove.disabled = !hasMoveSelected || busy;
    el.coachQuestionInput.disabled = !hasMoveSelected;
    el.btnSendQuestion.disabled = !hasMoveSelected || busy;
  }

  function applyLoadedReview(data, statusLabel = "") {
    stopAutoPlay();
    cancelCoachRequest();
    state.review = data;
    state.currentPly = 0;
    state.variationPreview = null;
    state.coachSessions.clear();
    state.coachChatsByPly = {};
    state.summaryChat = null;
    state.summaryCached = false;
    el.reviewSide.disabled = false;
    identifyPlayer();
    state.isFlipped = el.reviewSide.value === "black";
    if (data.pgn && !el.pgnInput.value.trim()) el.pgnInput.value = data.pgn;
    if (statusLabel) el.analyzeProgressText.textContent = statusLabel;

    studio.toggleImport(false);
    renderReviewSummaryAndMoves();
    goToPly(0);
    studio.overview();
  }

  function playerKey(reviewId) {
    return `reviewSide:${el.chesscomUser.value.trim().toLowerCase()}:${reviewId}`;
  }

  function playerSide(meta, reviewId) {
    const saved = localStorage.getItem(playerKey(reviewId));
    if (saved === "white" || saved === "black") return saved;
    const username = el.chesscomUser.value.trim().toLowerCase();
    const matches = ["white", "black"].filter(side =>
      username && meta[side]?.trim().toLowerCase() === username
    );
    return matches.length === 1 ? matches[0] : "";
  }

  function identifyPlayer() {
    el.reviewSide.value = playerSide(state.review.meta, state.review.review_id);
  }

  function isMyMistake(move) {
    if (move.color !== el.reviewSide.value) return false;
    if (el.pauseMode.value === "blunder") return move.classification === "Blunder";
    if (move.classification === "Inaccuracy") return el.pauseMode.value === "all";
    return ["Blunder", "Mistake", "Miss"].includes(move.classification);
  }

  function updatePlaybackHint() {
    if (!state.review) return;
    el.playbackHint.classList.remove("paused");
    const side = el.reviewSide.value;
    el.playbackHint.textContent = side
      ? `我方 · ${state.review.meta[side]}（${side === "white" ? "白方" : "黑方"}）`
      : "未匹配到用户名，请在「我执」中选择一方。";
  }

  function goToPly(targetPly, autoplay = false) {
    if (!autoplay) stopAutoPlay();
    updatePlaybackHint();
    const prev = state.currentPly;
    const mainline = !studio.inBranch() && !state.variationPreview;
    studio.reset();
    const maxPly = state.review ? state.review.moves.length : 0;
    state.variationPreview = null; // 切换主线半步时自动退出临时变着预览
    state.currentPly = Math.max(0, Math.min(maxPly, targetPly));
    renderBoard();
    if (mainline && Math.abs(prev - state.currentPly) === 1) {
      const move = state.review.moves[Math.max(prev, state.currentPly) - 1];
      studio.animate(move.played_uci, move.played_san, prev > state.currentPly);
    }
    renderCoachThreadForCurrentPly();
  }

  function stopAutoPlay() {
    if (state.autoPlayTimer) {
      clearInterval(state.autoPlayTimer);
      state.autoPlayTimer = null;
    }
    el.btnPlay.textContent = "▶ 播放";
    el.btnPlay.classList.remove("playing");
  }

  function toggleAutoPlay() {
    if (state.autoPlayTimer) {
      stopAutoPlay();
      return;
    }
    if (!state.review || state.review.moves.length === 0) return;
    state.variationPreview = null;
    if (!el.reviewSide.value && el.pauseMode.value !== "off") {
      updatePlaybackHint();
      return;
    }
    if (state.currentPly >= state.review.moves.length) goToPly(0);
    updatePlaybackHint();
    el.btnPlay.textContent = "⏸ 暂停";
    el.btnPlay.classList.add("playing");
    state.autoPlayTimer = setInterval(() => {
      if (!state.review || state.currentPly >= state.review.moves.length) {
        stopAutoPlay();
        return;
      }
      const move = state.review.moves[state.currentPly];
      goToPly(move.ply, true);
      if (el.pauseMode.value !== "off" && isMyMistake(move)) {
        stopAutoPlay();
        if (autoExplain.checked && move.classification !== "Inaccuracy") {
          studio.coach();
          if (!state.coachChatsByPly[move.ply]?.length) requestExplainCurrentMove();
        } else studio.overview();
        if (autoRetry.checked && move.best_uci && !training.open) retryMove(move);
        el.playbackHint.classList.add("paused");
        el.playbackHint.textContent = `已暂停 · 第 ${move.move_number} 回合，你的 ${move.played_san} 是${move.classification_zh}`;
        if (state.currentPly < state.review.moves.length) el.btnPlay.textContent = "▶ 继续";
      } else if (state.currentPly === state.review.moves.length) {
        stopAutoPlay();
      }
    }, 1100);
  }

  function jumpToNextClassification(targetKeys) {
    if (!state.review || !state.review.moves.length) return;
    const moves = state.review.moves;
    const keySet = new Set(targetKeys);
    for (let offset = 1; offset <= moves.length; offset++) {
      const idx = (state.currentPly - 1 + offset + moves.length) % moves.length;
      if (keySet.has(moves[idx].classification)) {
        goToPly(moves[idx].ply);
        return;
      }
    }
  }

  // ---------------- API：健康状态、拉棋与复盘 ----------------
  async function checkHealth(syncDepthSelect = false) {
    try {
      const resp = await fetch("/api/health");
      const data = await resp.json();

      if (syncDepthSelect && data.default_depth) {
        el.depthSelect.value = String(data.default_depth);
      }
      if (typeof data.saved_reviews_count === "number") {
        el.historyCountBadge.textContent = String(data.saved_reviews_count);
      }

      if (data.engine && data.engine.available) {
        el.engineStatusBadge.textContent = `Stockfish 就绪 (${data.engine.threads}核 / ${data.engine.hash_mb}MB)`;
        el.engineStatusBadge.className = "status-pill status-ok";
        showAlert("");
      } else {
        el.engineStatusBadge.textContent = "未检测到 Stockfish";
        el.engineStatusBadge.className = "status-pill status-warn";
        showAlert(data.engine ? data.engine.message : "请将 stockfish.exe 放入 engine/stockfish.exe");
      }

      if (data.coach) {
        const modeLabel = data.coach.is_local_ollama ? "Ollama 本地" : "云端 API";
        el.coachStatusBadge.textContent = `教练: ${data.coach.llm_model} (${modeLabel})`;
      }
    } catch (_err) {
      el.engineStatusBadge.textContent = "后端未连接";
      el.engineStatusBadge.className = "status-pill status-warn";
    }
  }

  let gamesRequest = 0;

  function resetGameList(message) {
    state.fetchedGames = [];
    el.chesscomGamesSelect.replaceChildren(new Option(message, ""));
    el.chesscomGamesSelect.disabled = true;
  }

  async function fetchChessComGames() {
    const username = el.chesscomUser.value.trim();
    if (!username) {
      showAlert("请先输入 Chess.com 用户名。");
      return;
    }
    showAlert("");
    const request = ++gamesRequest;
    resetGameList("正在加载近期对局…");
    el.btnFetchGames.disabled = true;
    el.btnFetchGames.textContent = "拉取中...";

    try {
      const resp = await fetch(`/api/chesscom/games?username=${encodeURIComponent(username)}`, { cache: "no-store" });
      const data = await resp.json();
      if (request !== gamesRequest) return;
      if (!resp.ok) throw new Error(data.detail || `拉取失败 (HTTP ${resp.status})`);

      state.fetchedGames = data.games || [];
      el.chesscomGamesSelect.innerHTML = "";

      if (state.fetchedGames.length === 0) {
        el.chesscomGamesSelect.disabled = true;
        el.chesscomGamesSelect.innerHTML = `<option value="">该用户近期没有公开的标准国际象棋对局</option>`;
        return;
      }

      el.chesscomGamesSelect.disabled = false;
      state.fetchedGames.forEach((g, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        const localTime = new Date(g.end_time * 1000).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
        const label = g.end_time ? g.label.replace(/^\[[^\]]*\]/, "[" + localTime + "]") : g.label;
        opt.textContent = `${idx === 0 ? "最新" : "第 " + (idx + 1) + " 局"} / 共 ${state.fetchedGames.length} 局 · ${label}`;
        el.chesscomGamesSelect.appendChild(opt);
      });
      el.chesscomGamesSelect.selectedIndex = 0;
    } catch (err) {
      if (request !== gamesRequest) return;
      resetGameList("加载失败，请点击「拉取近期对局」重试");
      showAlert(err.message || "拉取 Chess.com 对局失败");
    } finally {
      if (request !== gamesRequest) return;
      el.btnFetchGames.disabled = false;
      el.btnFetchGames.textContent = "拉取近期对局";
    }
  }

  async function startAnalyze() {
    stopAutoPlay();
    showAlert("");

    let pgn = el.pgnInput.value.trim();
    const fromChessCom = !el.panelChessCom.classList.contains("hidden");
    if (fromChessCom) {
      const selected = state.fetchedGames[el.chesscomGamesSelect.value];
      if (!selected) {
        showAlert("请等待对局加载完成，或点击「拉取近期对局」重试。");
        return;
      }
      pgn = selected.pgn;
    }

    if (!pgn) {
      showAlert("请先从 Chess.com 拉取一局棋，或切换到「粘贴 PGN 棋谱」输入棋谱后再开始复盘。");
      return;
    }

    const depth = Number(el.depthSelect.value) || 14;
    const playerUsername = el.chesscomUser.value.trim();

    el.btnAnalyze.disabled = true;
    const startTs = Date.now();
    const timer = setInterval(() => {
      const sec = ((Date.now() - startTs) / 1000).toFixed(1);
      el.analyzeProgressText.textContent = `Stockfish (Depth ${depth}) 正在逐手精算中... 已用时 ${sec}s`;
    }, 200);

    try {
      const resp = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pgn,
          depth,
          player_username: playerUsername || null,
          source: fromChessCom ? "chesscom" : "pgn",
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || `分析失败 (HTTP ${resp.status})`);

      const totalSec = ((Date.now() - startTs) / 1000).toFixed(1);
      applyLoadedReview(data, `✅ 复盘完成并已存入本地历史库（共 ${data.moves.length} 半步，耗时 ${totalSec}s）`);
      checkHealth(false);
    } catch (err) {
      el.analyzeProgressText.textContent = "";
      showAlert(err.message || "引擎分析出错");
    } finally {
      clearInterval(timer);
      el.btnAnalyze.disabled = false;
    }
  }

  // ---------------- 历史复盘侧边抽屉 ----------------
  function escapeText(value) {
    const span = document.createElement("span");
    span.textContent = value;
    return span.innerHTML;
  }

  async function openHistoryDrawer() {
    stopAutoPlay();
    el.drawerBackdrop.classList.remove("hidden");
    el.historyDrawer.classList.remove("hidden");
    await refreshHistoryList();
  }

  function closeHistoryDrawer() {
    el.drawerBackdrop.classList.add("hidden");
    el.historyDrawer.classList.add("hidden");
  }

  async function refreshHistoryList() {
    el.historyList.innerHTML = '<div class="empty-placeholder">加载历史记录中...</div>';
    try {
      const resp = await fetch("/api/reviews");
      const data = await resp.json();
      const items = data.reviews || [];
      el.historyCountBadge.textContent = String(items.length);

      if (items.length === 0) {
        el.historyList.innerHTML = '<div class="empty-placeholder">暂无已保存的复盘记录，先分析一局棋吧！</div>';
        return;
      }

      el.historyList.innerHTML = "";
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "history-item";
        card.innerHTML = `
          <div class="history-item-top">
            <span>⚪ ${escapeText(item.white)} vs ⚫ ${escapeText(item.black)}</span>
            <span>${escapeText(item.result)}</span>
          </div>
          <div class="history-item-meta">
            <span>准确度: 白 ${item.white_accuracy}% / 黑 ${item.black_accuracy}%</span>
            <span>· Depth ${item.depth}</span>
            <span>· ${item.total_plies} 半步</span>
            <span>· ${escapeText(item.date_played || item.created_at)}</span>
          </div>
          <div class="history-item-actions">
            <button type="button" class="primary-btn hist-open-btn" data-open-id="${item.id}">⚡ 秒开重放</button>
            <button type="button" class="hist-del-btn" data-del-id="${item.id}">🗑 删除</button>
          </div>
        `;

        card.querySelector("[data-open-id]").addEventListener("click", async () => {
          const r = await fetch(`/api/reviews/${item.id}`);
          const revData = await r.json();
          if (r.ok) {
            closeHistoryDrawer();
            applyLoadedReview(revData, `📂 已从本地历史库秒开：${item.white} vs ${item.black}（免跑引擎）`);
          } else {
            showAlert(revData.detail || "读取历史复盘失败");
          }
        });

        card.querySelector("[data-del-id]").addEventListener("click", async () => {
          const r = await fetch(`/api/reviews/${item.id}`, { method: "DELETE" });
          if (r.ok) await refreshHistoryList();
        });

        el.historyList.appendChild(card);
      }
    } catch (_err) {
      el.historyList.innerHTML = '<div class="empty-placeholder">读取历史库失败</div>';
    }
  }

  // ---------------- 网页端 LLM 设置弹窗 ----------------
  async function openSettingsModal() {
    stopAutoPlay();
    el.settingsSaveMsg.classList.add("hidden");
    el.setApiKey.value = "";
    el.settingsModal.classList.remove("hidden");

    try {
      const resp = await fetch("/api/settings");
      const cfg = await resp.json();
      el.setBaseUrl.value = cfg.llm_base_url || "";
      el.setModel.value = cfg.llm_model || "";
      el.setDefaultDepth.value = String(cfg.default_depth || 14);
      if (cfg.api_key_masked) {
        el.setKeyHint.textContent = `当前已保存密钥：${cfg.api_key_masked}（留空则保持不变）`;
      } else if (cfg.is_local_ollama) {
        el.setKeyHint.textContent = "当前为本地 Ollama 免密模式（可留空）";
      } else {
        el.setKeyHint.textContent = "当前尚未配置 API Key，请输入后保存";
      }
    } catch (_err) {
      el.setKeyHint.textContent = "读取配置失败";
    }
  }

  function closeSettingsModal() {
    el.settingsModal.classList.add("hidden");
  }

  async function saveSettings(e) {
    e.preventDefault();
    const payload = {
      llm_base_url: el.setBaseUrl.value.trim(),
      llm_model: el.setModel.value.trim(),
      llm_api_key: el.setApiKey.value.trim() || null,
      default_depth: Number(el.setDefaultDepth.value) || 14,
    };

    try {
      const resp = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "保存设置失败");

      el.depthSelect.value = String(data.default_depth || payload.default_depth);
      el.setApiKey.value = "";
      el.setKeyHint.textContent = data.api_key_masked
        ? `当前已保存密钥：${data.api_key_masked}（留空保持不变）`
        : "已保存（本地免密模式）";
      el.settingsSaveMsg.textContent = "✅ 设置已安全保存至本地 SQLite 并立即生效！";
      el.settingsSaveMsg.classList.remove("hidden");
      checkHealth(false);
    } catch (err) {
      el.settingsSaveMsg.textContent = `❌ ${err.message}`;
      el.settingsSaveMsg.classList.remove("hidden");
    }
  }

  // ---------------- 个人高频弱点统计与 AI 体检报告 ----------------
  async function openWeaknessModal() {
    stopAutoPlay();
    el.weaknessModal.classList.remove("hidden");
    el.weaknessReportOutput.classList.add("hidden");
    el.weaknessStatsContent.innerHTML = '<div class="empty-placeholder">正在统计历史复盘数据...</div>';

    try {
      const resp = await fetch("/api/stats/weaknesses");
      const stats = await resp.json();

      if (!stats.total_games) {
        el.weaknessStatsContent.innerHTML =
          '<div class="empty-placeholder">本地历史库中暂无复盘记录。请先复盘 1~3 局棋，系统会自动沉淀你的开/中/残局错招分布！</div>';
        el.btnGenerateWeaknessReport.disabled = true;
        return;
      }

      el.btnGenerateWeaknessReport.disabled = false;
      const maxPhaseTotal = Math.max(
        1,
        stats.by_phase.opening.total,
        stats.by_phase.middlegame.total,
        stats.by_phase.endgame.total
      );

      const phaseRowsHtml = ["opening", "middlegame", "endgame"]
        .map((p) => {
          const info = stats.by_phase[p];
          const widthPct = Math.round((info.total / maxPhaseTotal) * 100);
          return `
            <div class="phase-bar-row">
              <div class="phase-bar-top">
                <span>${info.label_zh}</span>
                <span>共 ${info.total} 次失误（败着 ${info.Blunder} · 失误 ${info.Mistake} · 错失 ${info.Miss} · 欠妥 ${info.Inaccuracy} | 均损 ${info.avg_win_loss}%）</span>
              </div>
              <div class="phase-bar-track">
                <div class="phase-bar-fill" style="width:${widthPct}%"></div>
              </div>
            </div>
          `;
        })
        .join("");

      const examplesHtml = (stats.representative_mistakes || [])
        .map(
          (ex) => `
          <div class="wk-example-item">
            <span><strong>[${ex.phase_zh} · ${ex.classification}]</strong> ${escapeText(ex.game)} · 第 ${ex.move_number} 回合 <code>${ex.played_san}</code>（推荐 <code>${ex.best_san}</code>）</span>
            <span style="color:#ff9488">胜率损失 -${ex.win_loss_pct}%</span>
          </div>
        `
        )
        .join("");

      el.weaknessStatsContent.innerHTML = `
        <div class="weakness-summary-grid">
          <div class="wk-stat-card">
            <div class="wk-stat-label">累计复盘局数</div>
            <div class="wk-stat-val">${stats.total_games} 局</div>
          </div>
          <div class="wk-stat-card">
            <div class="wk-stat-label">平均准确度</div>
            <div class="wk-stat-val" style="color:#a6e26e">${stats.avg_focus_accuracy}%</div>
          </div>
          <div class="wk-stat-card">
            <div class="wk-stat-label">最常失分薄弱阶段</div>
            <div class="wk-stat-val" style="color:#ffa459">${stats.worst_phase_zh}</div>
          </div>
        </div>
        <div class="phase-bars">${phaseRowsHtml}</div>
        ${
          examplesHtml
            ? `<div class="sub-card-title">代表性高损错招样本</div><div class="wk-examples-list">${examplesHtml}</div>`
            : ""
        }
      `;
    } catch (_err) {
      el.weaknessStatsContent.innerHTML = '<div class="empty-placeholder">加载弱点统计失败</div>';
    }
  }

  let weaknessRequest = null;

  async function generateWeaknessReport() {
    const controller = new AbortController();
    weaknessRequest = controller;
    el.btnGenerateWeaknessReport.disabled = true;
    el.weaknessReportLoading.classList.remove("hidden");
    el.weaknessReportOutput.classList.add("hidden");

    try {
      const resp = await fetch(dashboardLanguage.coachUrl("/api/coach/weakness_report"), { method: "POST", signal: controller.signal });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || "生成体检报告失败");

      if (controller.signal.aborted) return;
      el.weaknessReportOutput.textContent = data.reply;
      el.weaknessReportOutput.classList.remove("hidden");
    } catch (err) {
      if (controller.signal.aborted) return;
      el.weaknessReportOutput.textContent = `❌ ${err.message}`;
      el.weaknessReportOutput.classList.remove("hidden");
    } finally {
      if (weaknessRequest === controller) {
        weaknessRequest = null;
        el.weaknessReportLoading.classList.add("hidden");
        el.btnGenerateWeaknessReport.disabled = false;
      }
    }
  }

  // ---------------- AI 教练面板交互 ----------------
  function appendCoachBubble(role, text, contextTag = "") {
    const welcome = el.coachMessages.querySelector(".coach-welcome");
    if (welcome) welcome.remove();

    const div = document.createElement("div");
    div.className = `chat-bubble ${role}`;

    if (contextTag) {
      const tag = document.createElement("div");
      tag.className = "chat-context-tag";
      tag.textContent = contextTag;
      div.appendChild(tag);
      div.appendChild(document.createElement("br"));
    }

    const span = document.createElement("span");
    for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)) {
      const bold = part.startsWith("**");
      if (bold || part.startsWith("`")) {
        const mark = document.createElement(bold ? "strong" : "code");
        mark.textContent = bold ? part.slice(2, -2) : part.slice(1, -1);
        span.append(mark);
      } else span.append(part);
    }
    div.appendChild(span);

    el.coachMessages.appendChild(div);
    el.coachMessages.scrollTop = el.coachMessages.scrollHeight;
  }

  function renderCoachThreadForCurrentPly() {
    el.coachMessages.innerHTML = "";
    const mv = getCurrentMoveObj();

    if (state.summaryChat && (!mv || !(state.coachChatsByPly[state.currentPly] || []).length)) {
      const tag = state.summaryCached ? "📝 本局关键转折 · ⚡缓存秒开" : "📝 本局关键转折";
      appendCoachBubble("assistant", state.summaryChat, tag);
    }

    const thread = state.coachChatsByPly[state.currentPly] || [];
    if (thread.length > 0 && mv) {
      const moveLabel = `${mv.color === "white" ? mv.move_number + "." : mv.move_number + "..."} ${mv.played_san} (${mv.classification_zh})`;
      thread.forEach((turn, idx) => {
        let tag = "";
        if (idx === 0 && turn.role === "assistant") {
          tag = `🔍 单步解析 · ${moveLabel}${turn.cached ? " · ⚡缓存秒开" : ""}`;
        }
        appendCoachBubble(turn.role, turn.content, tag);
      });
      return;
    }

    if (!state.summaryChat) {
      el.coachMessages.innerHTML = `
        <div class="coach-welcome">
          <p>当前选中：<strong>${mv ? (mv.color === "white" ? mv.move_number + ". " : mv.move_number + "... ") + mv.played_san + " (" + mv.classification_zh + ")" : "初始局面"}</strong></p>
          <ul>
            <li>点击上方<strong>「解析当前步」</strong>，AI 教练将严格依据引擎推荐线与惩罚变着拆解得失（重复点击读本地 SQLite 缓存秒回）。</li>
            <li>点击中栏<strong>「推荐最佳 / 对手惩罚」</strong>里的任意一步，可在棋盘上实时推演后续局面与下一步箭头。</li>
          </ul>
        </div>
      `;
    }
  }

  function cancelCoachRequest() {
    state.coachRequest?.abort();
    state.coachRequest = null;
    el.coachLoading.classList.add("hidden");
  }

  function beginCoachRequest() {
    stopAutoPlay();
    state.coachRequest = new AbortController();
    el.coachLoading.classList.remove("hidden");
    updateControlButtons();
    return state.coachRequest.signal;
  }

  async function requestExplainCurrentMove(followUpQuestion = "") {
    const mv = getCurrentMoveObj();
    if (!mv || !state.review || state.coachRequest) return;

    const ply = state.currentPly;
    const history = state.coachChatsByPly[ply]
      ? state.coachChatsByPly[ply].map((t) => ({ role: t.role, content: t.content }))
      : [];

    if (followUpQuestion) appendCoachBubble("user", followUpQuestion);

    const signal = beginCoachRequest();

    try {
      const resp = await fetch(dashboardLanguage.coachUrl("/api/coach/explain"), {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          move: mv,
          meta: { ...state.review.meta, focus_color: el.reviewSide.value || null },
          question: followUpQuestion || null,
          chat_history: followUpQuestion ? history : [],
          review_id: state.review.review_id || null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || `教练调用失败 (HTTP ${resp.status})`);

      if (signal.aborted) return;
      if (!followUpQuestion) {
        state.coachChatsByPly[ply] = [{ role: "assistant", content: data.reply, cached: Boolean(data.cached) }];
      } else {
        if (!state.coachChatsByPly[ply]) state.coachChatsByPly[ply] = [];
        state.coachChatsByPly[ply].push({ role: "user", content: followUpQuestion });
        state.coachChatsByPly[ply].push({ role: "assistant", content: data.reply, cached: false });
      }
      if (state.currentPly === ply) renderCoachThreadForCurrentPly();
    } catch (err) {
      if (!signal.aborted && state.currentPly === ply) appendCoachBubble("error", err.message || "调用 AI 教练失败");
    } finally {
      if (!signal.aborted) {
        state.coachRequest = null;
        el.coachLoading.classList.add("hidden");
        updateControlButtons();
      }
    }
  }

  async function requestGameSummary() {
    if (!state.review || !state.review.moves.length) return;
    if (state.coachRequest) return;
    const signal = beginCoachRequest();

    try {
      const resp = await fetch(dashboardLanguage.coachUrl("/api/coach/summary"), {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moves: state.review.moves,
          meta: { ...state.review.meta, focus_color: el.reviewSide.value || null },
          summary: state.review.summary,
          review_id: state.review.review_id || null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detail || `生成总结失败 (HTTP ${resp.status})`);

      if (signal.aborted) return;
      state.summaryChat = data.reply;
      state.summaryCached = Boolean(data.cached);
      const tag = data.cached ? "📝 本局关键转折 · ⚡缓存秒开" : "📝 本局关键转折";
      appendCoachBubble("assistant", data.reply, tag);
    } catch (err) {
      if (!signal.aborted) appendCoachBubble("error", err.message || "生成复盘总结失败");
    } finally {
      if (!signal.aborted) {
        state.coachRequest = null;
        el.coachLoading.classList.add("hidden");
        updateControlButtons();
      }
    }
  }

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    el.tabChessCom.addEventListener("click", () => {
      el.tabChessCom.classList.add("active");
      el.tabPgn.classList.remove("active");
      el.panelChessCom.classList.remove("hidden");
      el.panelPgn.classList.add("hidden");
      if (el.chesscomUser.value.trim() && !el.btnFetchGames.disabled) fetchChessComGames();
    });

    el.tabPgn.addEventListener("click", () => {
      el.tabPgn.classList.add("active");
      el.tabChessCom.classList.remove("active");
      el.panelPgn.classList.remove("hidden");
      el.panelChessCom.classList.add("hidden");
    });

    el.btnLoadSample.addEventListener("click", () => {
      el.tabPgn.click();
      el.pgnInput.value = SAMPLE_PGN;
      showAlert("");
    });

    el.btnFetchGames.addEventListener("click", fetchChessComGames);
    el.chesscomGamesSelect.addEventListener("change", () => showAlert(""));

    el.btnAnalyze.addEventListener("click", startAnalyze);

    el.btnFirst.addEventListener("click", () => { stopAutoPlay(); goToPly(0); });
    el.btnPrev.addEventListener("click", () => { stopAutoPlay(); goToPly(state.currentPly - 1); });
    el.btnPlay.addEventListener("click", toggleAutoPlay);
    el.btnNext.addEventListener("click", () => { stopAutoPlay(); goToPly(state.currentPly + 1); });
    el.btnLast.addEventListener("click", () => {
      stopAutoPlay();
      goToPly(state.review ? state.review.moves.length : 0);
    });
    el.btnFlip.addEventListener("click", () => {
      state.isFlipped = !state.isFlipped;
      renderBoard();
    });

    // Phase 3：变着推演控制按钮
    el.btnVarPrev.addEventListener("click", () => stepVariationPreview(-1));
    el.btnVarNext.addEventListener("click", () => stepVariationPreview(1));
    el.btnExitVariation.addEventListener("click", exitVariationPreview);

    function refreshPlayer() {
      stopAutoPlay();
      cancelCoachRequest();
      state.summaryChat = null;
      state.summaryCached = false;
      for (const session of state.coachSessions.values()) {
        session.summary = null;
        session.cached = false;
      }
      updatePlaybackHint();
      updateControlButtons();
      renderCoachThreadForCurrentPly();
    }
    el.reviewSide.addEventListener("change", () => {
      if (state.review?.review_id) localStorage.setItem(playerKey(state.review.review_id), el.reviewSide.value);
      refreshPlayer();
    });
    el.chesscomUser.addEventListener("input", () => {
      gamesRequest++;
      resetGameList("用户名已更改，请点击「拉取近期对局」");
      el.btnFetchGames.disabled = false;
      el.btnFetchGames.textContent = "拉取近期对局";
    });
    el.chesscomUser.addEventListener("change", () => {
      localStorage.setItem("reviewUsername", el.chesscomUser.value.trim());
      if (state.review) {
        identifyPlayer();
        refreshPlayer();
      }
    });
    el.pauseMode.addEventListener("change", () => {
      localStorage.setItem("reviewPauseMode", el.pauseMode.value);
      stopAutoPlay();
      updatePlaybackHint();
    });
    el.btnNextMistake.addEventListener("click", () => {
      stopAutoPlay();
      updatePlaybackHint();
      if (!el.reviewSide.value) return;
      const moves = state.review.moves;
      const next = moves.find(move => move.ply > state.currentPly && isMyMistake(move))
        || moves.find(isMyMistake);
      if (next) {
        goToPly(next.ply);
        studio.overview();
      }
      else el.playbackHint.textContent = "本局没有符合条件的我方失误。";
    });

    // SVG 胜率折线图交互
    el.winRateChart.addEventListener("mousemove", (e) => handleChartPointer(e, false));
    el.winRateChart.addEventListener("mouseleave", () => { el.chartHoverHint.textContent = ""; });
    el.winRateChart.addEventListener("click", (e) => handleChartPointer(e, true));

    // 历史抽屉
    el.btnOpenHistory.addEventListener("click", openHistoryDrawer);
    el.btnCloseHistory.addEventListener("click", closeHistoryDrawer);
    el.drawerBackdrop.addEventListener("click", closeHistoryDrawer);

    // 设置弹窗
    el.btnOpenSettings.addEventListener("click", openSettingsModal);
    el.btnCloseSettings.addEventListener("click", closeSettingsModal);
    el.btnCancelSettings.addEventListener("click", closeSettingsModal);
    el.settingsForm.addEventListener("submit", saveSettings);
    document.querySelectorAll(".preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const preset = LLM_PRESETS[chip.dataset.preset];
        if (!preset) return;
        el.setBaseUrl.value = preset.url;
        el.setModel.value = preset.model;
        el.setApiKey.placeholder = preset.keyPlaceholder;
      });
    });

    // 弱点体检弹窗
    setupTactics(stopAutoPlay, () => el.chesscomUser.value.trim(), (review, ply) => {
      applyLoadedReview(review, "已打开战术实例");
      goToPly(ply);
    }, (move, player) => retryMove({...move, practicePlayer: player}));
    el.btnOpenWeakness.addEventListener("click", openWeaknessModal);
    el.btnCloseWeakness.addEventListener("click", () => el.weaknessModal.classList.add("hidden"));
    el.btnGenerateWeaknessReport.addEventListener("click", generateWeaknessReport);

    document.addEventListener("reviewlanguagechange", () => {
      if (state.coachLocale === dashboardLanguage.locale) return;
      cancelCoachRequest();
      state.coachSessions.set(state.coachLocale, {
        chats: state.coachChatsByPly,
        summary: state.summaryChat,
        cached: state.summaryCached,
      });
      state.coachLocale = dashboardLanguage.locale;
      const session = state.coachSessions.get(state.coachLocale);
      state.coachChatsByPly = session?.chats || {};
      state.summaryChat = session?.summary || null;
      state.summaryCached = session?.cached || false;

      weaknessRequest?.abort();
      weaknessRequest = null;
      el.weaknessReportLoading.classList.add("hidden");
      el.weaknessReportOutput.classList.add("hidden");
      el.btnGenerateWeaknessReport.disabled = false;
      renderCoachThreadForCurrentPly();
      updateControlButtons();
    });

    // 教练按钮与多轮追问
    el.btnExplainMove.addEventListener("click", () => requestExplainCurrentMove(""));
    el.btnGameSummary.addEventListener("click", requestGameSummary);
    el.coachAskForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = el.coachQuestionInput.value.trim();
      if (!q || state.coachRequest) return;
      el.coachQuestionInput.value = "";
      requestExplainCurrentMove(q);
    });

    // 快捷键
    document.addEventListener("keydown", (e) => {
      if (training.open || document.getElementById("tactics").open) return;
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (studio.inBranch() && ["ArrowLeft", "ArrowRight", " ", "Escape"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "Escape") studio.leave();
        if (e.key === "ArrowLeft") studio.undo();
        return;
      }
      if (e.key === "Escape") {
        if (state.variationPreview) {
          exitVariationPreview();
          return;
        }
        closeHistoryDrawer();
        closeSettingsModal();
        el.weaknessModal.classList.add("hidden");
        return;
      }
      if ([el.historyDrawer, el.settingsModal, el.weaknessModal].some(panel => !panel.classList.contains("hidden"))) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stopAutoPlay();
        if (state.variationPreview) {
          if (state.variationPreview.stepIndex > 0) stepVariationPreview(-1);
          else exitVariationPreview();
        } else {
          goToPly(state.currentPly - 1);
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stopAutoPlay();
        if (state.variationPreview) {
          if (state.variationPreview.stepIndex < state.variationPreview.lineUci.length - 1) stepVariationPreview(1);
          else exitVariationPreview();
        } else {
          goToPly(state.currentPly + 1);
        }
      } else if (e.key === " ") {
        e.preventDefault();
        toggleAutoPlay();
      } else if (e.key === "Home") {
        e.preventDefault();
        stopAutoPlay();
        goToPly(0);
      } else if (e.key === "End") {
        e.preventDefault();
        stopAutoPlay();
        goToPly(state.review ? state.review.moves.length : 0);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        state.isFlipped = !state.isFlipped;
        renderBoard();
      }
    });
  }

  el.chesscomUser.value = localStorage.getItem("reviewUsername") || el.chesscomUser.value;
  el.pauseMode.value = localStorage.getItem("reviewPauseMode") || "major";
  // 训练局面独立于复盘，关闭后保留原来的棋步和朝向。
  const training = document.getElementById("training");
  const autoRetry = document.getElementById("autoRetry");
  const retryCurrent = document.getElementById("retryCurrent");
  const trainingBoard = document.getElementById("trainingBoard");
  const feedback = document.getElementById("trainingFeedback");
  const progress = document.getElementById("trainingProgress");
  const markUnsolved = document.getElementById("markUnsolved");
  const task = document.getElementById("trainingTask");
  const promotion = document.getElementById("promotion");
  const level = document.getElementById("trainingLevel");
  const unsolved = document.getElementById("unsolved");
  const nextPuzzle = document.getElementById("nextPuzzle");
  const solution = document.getElementById("showSolution");
  let library = [];
  let queue = [];
  let index = 0;
  let selected = "";
  let promotionTarget = "";
  let libraryRequest = null;

  function solvedKey(move) {
    return `solved:${(move.practicePlayer || el.chesscomUser.value.trim()).toLowerCase()}:${move.fen_before}:${move.best_uci}`;
  }

  function updateProgress() {
    const solved = queue.filter(move => localStorage.getItem(solvedKey(move))).length;
    markUnsolved.classList.toggle("hidden", !localStorage.getItem(solvedKey(queue[index])));
    progress.textContent = queue.length > 1
      ? `第 ${index + 1} / ${queue.length} 题 · 已答对 ${solved} 题`
      : solved ? "已答对 · 可重复练习" : "找出好棋，接近首选的走法也算答对";
  }

  const hintButton = document.getElementById("getHint");
  let hintLevel = 0;
  let grading;
  function cancelGrading() {
    grading?.abort();
    grading = null;
  }

  function showPuzzle() {
    cancelGrading();
    hintLevel = 0;
    hintButton.disabled = false;
    hintButton.textContent = "提示";
    const move = queue[index];
    selected = "";
    promotionTarget = "";
    promotion.classList.add("hidden");
    solution.disabled = false;
    task.classList.remove("hidden");
    updateProgress();
    const side = move.color === "white" ? "白方" : "黑方";
    document.getElementById("trainingContext").textContent =
      `${move.opponent ? "对阵 " + move.opponent + " · " : ""}第 ${move.move_number} 回合 · ${side}走`;
    drawSquares(trainingBoard, parseFenBoard(move.fen_before), move.color === "black", new Set());
    feedback.dataset.result = "";
    feedback.textContent = "先点己方棋子，再点目标格。";
    nextPuzzle.textContent = index + 1 < queue.length ? "下一题" : "返回复盘";
  }

  function openPractice(single) {
    stopAutoPlay();
    document.getElementById("trainingFilters").classList.toggle("hidden", single);
    document.getElementById("trainingTitle").textContent = single ? "重走这一步" : "错题训练";
    markUnsolved.classList.add("hidden");
    task.classList.add("hidden");
    training.showModal();
  }

  function retryMove(move) {
    openPractice(true);
    queue = [move];
    index = 0;
    showPuzzle();
  }

  function filterLibrary() {
    cancelGrading();
    queue = library.filter(move => {
      if (unsolved.checked && localStorage.getItem(solvedKey(move))) return false;
      if (level.value === "Blunder") return move.classification === "Blunder";
      return level.value === "all" || move.classification !== "Inaccuracy";
    });
    index = 0;
    if (queue.length) showPuzzle();
    else {
      markUnsolved.classList.add("hidden");
      task.classList.add("hidden");
      progress.textContent = library.length ? "当前筛选下没有题目，请更换条件。" : "没有匹配的个人错题，请检查用户名或先复盘一局。";
    }
  }

  async function loadTraining() {
    openPractice(false);
    library = [];
    progress.textContent = "正在整理历史错题…";
    level.disabled = unsolved.disabled = true;
    libraryRequest = new AbortController();
    const signal = libraryRequest.signal;
    async function readHistory(path) {
      const response = await fetch(path, { signal });
      if (!response.ok) throw new Error("读取历史复盘失败，请重新打开训练。");
      return response.json();
    }
    try {
      const { reviews } = await readHistory("/api/reviews");
      const positions = new Set();
      for (const review of reviews) {
        const side = review.id === state.review?.review_id
          ? el.reviewSide.value : playerSide(review, review.id);
        if (!side) continue;
        const data = await readHistory("/api/reviews/" + review.id);
        if (signal.aborted) return;
        for (const move of data.moves) {
          if (move.color !== side || !move.best_uci || !move.fen_before) continue;
          if (!["Blunder", "Mistake", "Miss", "Inaccuracy"].includes(move.classification)) continue;
          if (positions.has(move.fen_before)) continue;
          positions.add(move.fen_before);
          library.push({ ...move, opponent: side === "white" ? review.black : review.white });
        }
      }
      if (signal.aborted) return;
      library.sort((a, b) => b.win_loss_pct - a.win_loss_pct);
      filterLibrary();
    } catch (error) {
      if (!signal.aborted) progress.textContent = error.message;
    } finally {
      if (!signal.aborted) level.disabled = unsolved.disabled = false;
    }
  }

  function giveHint() {
    const move = queue[index];
    if (solution.disabled || grading) return;
    hintLevel++;
    const from = move.best_uci.slice(0, 2);
    const to = move.best_uci.slice(2, 4);
    const pieces = parseFenBoard(move.fen_before);
    if (hintLevel === 1) {
      const san = move.best_san;
      if (san.endsWith("#")) feedback.textContent = "找一步将杀，先看对方王的逃生格。";
      else if (san.includes("+")) feedback.textContent = "先看看有哪些将军能迫使对手应对。";
      else if (san.includes("x")) feedback.textContent = "检查所有能吃子的走法，再算一遍对方能否回吃。";
      else if (san.startsWith("O-O")) feedback.textContent = "想想如何同时保护王和启动车。";
      else if (san.includes("=")) feedback.textContent = "检查哪枚兵可以升变。";
      else feedback.textContent = "试着改善棋子位置，留意" + (Number(to[1]) > 4 ? "第 5 至 8 横线" : "第 1 至 4 横线") + "的落点。";
      hintButton.textContent = "提示棋子";
    } else if (hintLevel === 2) {
      const name = {k:"王",q:"后",b:"象",r:"车",n:"马",p:"兵"}[pieces[from].toLowerCase()];
      trainingBoard.querySelector(`[data-square="${from}"]`).classList.add("hint-piece");
      feedback.textContent = `试试移动 ${from} 的${name}，看看它有哪些安全落点。`;
      hintButton.textContent = "提示落点";
    } else {
      feedback.textContent = `推荐路线是 ${from} → ${to}，可以自己走一遍。`;
      hintButton.disabled = true;
    }
  }
  hintButton.onclick = giveHint;

  async function answer(candidate) {
    const move = queue[index];
    promotion.classList.add("hidden");
    promotionTarget = "";
    cancelGrading();
    let san = move.best_san;
    if (candidate && candidate !== move.best_uci) {
      const controller = new AbortController();
      grading = controller;
      feedback.textContent = "Stockfish 正在比较两种走法…";
      trainingBoard.querySelector(".selected")?.classList.remove("selected");
      selected = "";
      try {
        const response = await fetch("/api/training/grade", {
          method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fen: move.fen_before, best: move.best_uci, candidate })
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        grading = null;
        if (!response.ok) throw new Error();
        if (result.illegal) {
          feedback.textContent = "这步不符合走棋规则，请重新选择。";
          return;
        }
        if (!result.accepted) {
          feedback.dataset.result = "retry";
          if (hintLevel < 3) giveHint();
          else feedback.textContent = "再试一次，或点击「看答案」。";
          feedback.textContent = result.san + " 还有改进空间。" + feedback.textContent;
          return;
        }
        san = result.san;
      } catch {
        if (controller.signal.aborted) return;
        grading = null;
        feedback.textContent = "引擎暂时无法评分，请重试或查看答案。";
        return;
      }
    }
    if (candidate) localStorage.setItem(solvedKey(move), "1");
    updateProgress();
    solution.disabled = hintButton.disabled = true;
    const uci = candidate || move.best_uci;
    const fen = applyUciMoveToFen(move.fen_before, uci);
    const squares = new Set([uci.slice(0, 2), uci.slice(2, 4)]);
    drawSquares(trainingBoard, parseFenBoard(fen), move.color === "black", squares);
    feedback.dataset.result = candidate ? "correct" : "";
    const verdict = !candidate ? "" : candidate === move.best_uci ? "答对了！" : `${san} 也是好棋！`;
    feedback.textContent = `${verdict}推荐 ${move.best_san} · 实战 ${move.played_san}（${move.classification_zh}）`;
  }

  trainingBoard.addEventListener("click", event => {
    const cell = event.target.closest(".square");
    if (!cell || solution.disabled || grading) return;
    const move = queue[index];
    feedback.dataset.result = "";
    const square = cell.dataset.square;
    const pieces = parseFenBoard(move.fen_before);
    const piece = pieces[square];
    if (piece && (piece === piece.toUpperCase()) === (move.color === "white")) {
      trainingBoard.querySelector(".selected")?.classList.remove("selected");
      selected = selected === square ? "" : square;
      promotion.classList.add("hidden");
      promotionTarget = "";
      if (selected) cell.classList.add("selected");
      feedback.textContent = selected ? `已选 ${selected}，请点目标格。` : "请选择己方棋子。";
    } else if (!selected) {
      feedback.textContent = "请先选择己方棋子。";
    } else if (pieces[selected].toLowerCase() === "p" && "18".includes(square[1])) {
      promotionTarget = square;
      promotion.classList.remove("hidden");
      feedback.textContent = "请选择升变棋子。";
    } else {
      answer(selected + square);
    }
  });
  promotion.addEventListener("click", event => {
    if (promotionTarget && event.target.dataset.promote) answer(selected + promotionTarget + event.target.dataset.promote);
  });
  const autoExplain = document.getElementById("autoExplain");
  autoExplain.checked = localStorage.getItem("autoExplain") === "on";
  autoExplain.onchange = () => localStorage.setItem("autoExplain", autoExplain.checked ? "on" : "off");
  autoRetry.checked = localStorage.getItem("autoRetry") === "on";
  autoRetry.onchange = () => localStorage.setItem("autoRetry", autoRetry.checked ? "on" : "off");
  retryCurrent.onclick = () => retryMove(getCurrentMoveObj());
  document.getElementById("openTraining").onclick = loadTraining;
  document.getElementById("exitTraining").onclick = () => training.close();
  document.getElementById("retryPuzzle").onclick = showPuzzle;
  markUnsolved.onclick = () => {
    localStorage.removeItem(solvedKey(queue[index]));
    showPuzzle();
  };
  solution.onclick = () => answer("");
  nextPuzzle.onclick = () => {
    if (++index < queue.length) showPuzzle();
    else training.close();
  };
  training.onclose = () => {
    libraryRequest?.abort();
    cancelGrading();
  };
  level.onchange = unsolved.onchange = filterLibrary;

  const studio = createStudio({
    board: el.chessboard, getFen: getActiveBoardFen, redraw: renderBoard,
    resetPreview: () => { state.variationPreview = null; },
    stop: stopAutoPlay, setEval: result => renderEvalBar(null, result)
  });
  bindEvents();
  renderBoard();
  checkHealth(true);
  document.getElementById("toggleImport").addEventListener("click", () => {
    if (!document.getElementById("importPanel").classList.contains("hidden")
        && !el.panelChessCom.classList.contains("hidden") && el.chesscomUser.value.trim()
        && !el.btnFetchGames.disabled) fetchChessComGames();
  });
})();
