const reviewLanguage = (() => {
  const labels = {
    "国际象棋 Chess AI Game Review 复盘室": ["西洋棋複盤工具","Chess Game Review"],
    "棋局复盘": ["棋局複盤","Chess Game Review"],
    "＋ 导入对局": ["＋ 匯入對局","＋ Import game"],
    "错题训练": ["錯題訓練","Mistake training"],
    "历史复盘": ["歷史複盤","Review history"],
    "弱点体检": ["弱點分析","Weakness report"],
    "设置": ["設定","Settings"],
    "Chess.com 拉取对局": ["從 Chess.com 擷取對局","Chess.com games"],
    "粘贴 PGN 棋谱": ["貼上 PGN 棋譜","Paste PGN"],
    "载入示例棋谱": ["載入範例棋譜","Load example"],
    "用户名": ["使用者名稱","Username"],
    "输入 Chess.com 用户名": ["輸入 Chess.com 使用者名稱","Enter Chess.com username"],
    "拉取近期对局": ["擷取近期對局","Fetch recent games"],
    "拉取中...": ["正在擷取…","Fetching…"],
    "正在加载近期对局…": ["正在載入近期對局…","Loading recent games…"],
    "该用户近期没有公开的标准国际象棋对局": ["此使用者近期沒有公開的標準西洋棋對局","No recent public standard games for this player"],
    "选择近期对局": ["選擇近期對局","Select a recent game"],
    "在此粘贴标准 PGN 棋谱文本（例如从 Chess.com / Lichess 导出的 PGN）...": ["在此貼上標準 PGN 棋譜，例如從 Chess.com 或 Lichess 匯出的棋譜。","Paste a PGN exported from Chess.com, Lichess, or another source."],
    "分析深度": ["分析深度","Analysis depth"],
    "Depth 12（极速）": ["Depth 12（快速）","Depth 12 (Quick)"],
    "Depth 14（标准推荐）": ["Depth 14（標準）","Depth 14 (Standard)"],
    "Depth 16（深度精算）": ["Depth 16（深入）","Depth 16 (Deep)"],
    "Depth 18（大师慢算）": ["Depth 18（精算）","Depth 18 (Thorough)"],
    "开始 AI 复盘": ["開始 AI 複盤","Analyze game"],
    "黑方 (Black)": ["黑方","Black"],
    "白方 (White)": ["白方","White"],
    "初始局面": ["初始局面","Starting position"],
    "推演 · 白方走": ["推演 · 白方走","Variation · White to move"],
    "推演 · 黑方走": ["推演 · 黑方走","Variation · Black to move"],
    "🔬 变着推演": ["🔬 變著推演","🔬 Variation"],
    "↩ 退回原对局主线": ["↩ 返回對局主線","↩ Return to main line"],
    "▶ 播放": ["▶ 播放","▶ Play"],
    "⏸ 暂停": ["⏸ 暫停","⏸ Pause"],
    "▶ 继续": ["▶ 繼續","▶ Resume"],
    "⇅ 翻转": ["⇅ 翻轉","⇅ Flip"],
    "自由推演": ["自由推演","Explore"],
    "显示威胁": ["顯示威脅","Show threats"],
    "隐藏威胁": ["隱藏威脅","Hide threats"],
    "音效开": ["音效開","Sound on"],
    "音效关": ["音效關","Sound off"],
    "大小": ["大小","Size"],
    "全屏": ["全螢幕","Full screen"],
    "退出全屏": ["離開全螢幕","Exit full screen"],
    "撤回": ["復原","Undo"],
    "回主线": ["回主線","Main line"],
    "点选或拖动棋子": ["點選或拖曳棋子","Click or drag a piece"],
    "快捷键：": ["快捷鍵：","Shortcuts:"],
    "步进 ·": ["步進 ·","Step ·"],
    "自动播放 ·": ["自動播放 ·","Play ·"],
    "翻转棋盘": ["翻轉棋盤","Flip board"],
    "对局准确度": ["對局準確率","Game accuracy"],
    "⏭ 我的下一处失误": ["⏭ 我的下一次失誤","⏭ My next mistake"],
    "白方胜率走势": ["白方勝率走勢","White win probability"],
    "· 点击跳转": ["· 點擊跳轉","· Click to jump"],
    "复盘面板": ["複盤面板","Review panels"],
    "棋谱": ["棋譜","Moves"],
    "分析": ["分析","Analysis"],
    "AI 教练": ["AI 教練","AI coach"],
    "选择「导入对局」或「历史复盘」开始。也可以直接在棋盘上试走。": ["選擇「匯入對局」或「歷史複盤」開始，也可以直接在棋盤上試走。","Import a game, open a saved review, or try a move on the board."],
    "导入对局或打开历史复盘，也可以直接在棋盘上试走。": ["匯入對局或開啟歷史複盤，也可以直接在棋盤上試走。","Import a game, open a saved review, or try a move on the board."],
    "已载入对局。点击播放，或从棋谱选择一步查看评估。": ["已載入對局。按播放或從棋譜選擇一步查看評估。","Game loaded. Play it back or select a move to see its evaluation."],
    "复盘后此处生成整盘白方胜率曲线": ["複盤後會在此顯示整局白方勝率曲線","White’s win probability will appear here after analysis"],
    "★ 最佳": ["★ 最佳","★ Best"],
    "点击下方任意一步变着，可在棋盘上临时推演后续变化与下一步箭头：": ["點擊下方任一變著，即可在棋盤上推演後續走法。","Select a move below to explore the variation."],
    "推荐最佳：": ["推薦最佳：","Best line:"],
    "对手应对/惩罚：": ["對手應對／懲罰：","Opponent’s reply:"],
    "（无后续变着）": ["（無後續變著）","(No continuation)"],
    "我执": ["我執","I played"],
    "请选择": ["請選擇","Select side"],
    "自动暂停": ["自動暫停","Auto-pause"],
    "失误、败着、错失": ["失誤、敗著、錯失","Mistakes, blunders and misses"],
    "败着、失误、错失": ["敗著、失誤、錯失","Blunders, mistakes and misses"],
    "仅败着": ["僅敗著","Blunders only"],
    "包括欠妥": ["包括欠妥","Include inaccuracies"],
    "关闭": ["關閉","Off"],
    "自动打开重走": ["自動開啟重走","Open retry automatically"],
    "自动讲解我的失误": ["自動講解我的失誤","Explain my mistakes automatically"],
    "重走当前步": ["重走目前這一步","Retry current move"],
    "逐手棋谱": ["逐手棋譜","Move list"],
    "暂无着法记录": ["暫無著法紀錄","No moves yet"],
    "着法评级统计": ["著法評級統計","Move classifications"],
    "（点击任意行跳转对应着法）": ["（點擊任一列跳至對應著法）","(Click a row to jump to a move)"],
    "当前局面 · Stockfish": ["目前局面 · Stockfish","Current position · Stockfish"],
    "评分以白方为准。点击候选着法开始推演，也可以直接拖动棋子。": ["評分以白方為準。點擊候選著法開始推演，或直接拖曳棋子。","Scores are from White’s perspective. Select a candidate move or drag a piece to explore."],
    "AI 国际象棋私人教练": ["AI 西洋棋個人教練","AI chess coach"],
    "依据 Stockfish 推荐线解读当前着法": ["依據 Stockfish 推薦線解讀目前著法","Move explanations based on Stockfish lines"],
    "解析当前步": ["解析目前著法","Explain current move"],
    "本局关键转折": ["本局關鍵轉折","Key turning points"],
    "你好！我是你的本地复盘教练。": ["你好！我是你的本機複盤教練。","I’m your local game review coach."],
    "AI 教练正在结合 Stockfish 变着思考中...": ["AI 教練正在分析 Stockfish 變著…","The AI coach is reviewing Stockfish’s lines…"],
    "针对当前步继续追问教练（例如：如果我先出象会怎样？）": ["詢問教練這一步的後續變化，例如先出象會怎樣？","Ask a follow-up about this move."],
    "发送": ["傳送","Send"],
    "历史复盘列表": ["歷史複盤清單","Saved reviews"],
    "本地历史复盘库": ["本機歷史複盤庫","Saved reviews"],
    "所有复盘结果已自动保存在本地 SQLite，点击「重开」无需重跑引擎即可秒开。": ["複盤結果會自動儲存在本機，開啟已儲存的對局即可直接查看。","Reviews are saved locally. Open a saved game to see its existing analysis."],
    "加载中...": ["載入中…","Loading…"],
    "加载历史记录中...": ["正在載入歷史紀錄…","Loading saved reviews…"],
    "暂无已保存的复盘记录，先分析一局棋吧！": ["尚無已儲存的複盤，請先分析一局。","No saved reviews yet. Analyze a game to get started."],
    "读取历史库失败": ["讀取歷史庫失敗","Could not load review history"],
    "⚡ 秒开重放": ["⚡ 開啟複盤","⚡ Open review"],
    "🗑 删除": ["🗑 刪除","🗑 Delete"],
    "AI 教练模型与引擎默认设置": ["AI 教練模型與引擎預設設定","Coach and engine settings"],
    "快捷填充：": ["快速設定：","Presets:"],
    "本地 Ollama": ["本機 Ollama","Local Ollama"],
    "Gemini 兼容": ["Gemini 相容","Gemini-compatible"],
    "LLM_BASE_URL（OpenAI 兼容接口地址）": ["LLM_BASE_URL（OpenAI 相容端點）","LLM_BASE_URL (OpenAI-compatible endpoint)"],
    "LLM_MODEL（模型名称）": ["LLM_MODEL（模型名稱）","LLM_MODEL (Model name)"],
    "LLM_API_KEY（安全脱敏存储，留空则保持原密钥不变）": ["LLM_API_KEY（留空以保留現有金鑰）","LLM_API_KEY (Leave blank to keep the current key)"],
    "本地 Ollama 可填 ollama 或留空": ["本機 Ollama 可輸入 ollama 或留空","Use ollama or leave blank for local Ollama"],
    "默认 Stockfish 分析深度": ["預設 Stockfish 分析深度","Default Stockfish depth"],
    "当前尚未配置 API Key，请输入后保存": ["尚未設定 API 金鑰，請輸入並儲存","Enter an API key and save"],
    "当前为本地 Ollama 免密模式（可留空）": ["本機 Ollama 可不填金鑰","Local Ollama can run without a key"],
    "取消": ["取消","Cancel"],
    "保存并立即生效": ["儲存並套用","Save and apply"],
    "读取配置失败": ["讀取設定失敗","Could not load settings"],
    "个人高频弱点统计与 AI 训练体检": ["個人弱點統計與 AI 訓練分析","Weaknesses and AI training advice"],
    "正在汇总历史对局数据...": ["正在統整歷史對局資料…","Summarizing saved games…"],
    "生成《近期高频弱点诊断与训练建议》": ["產生近期弱點分析與訓練建議","Generate training advice"],
    "AI 训练师正在归纳你的历史错招共性...": ["AI 教練正在整理以往失誤…","The AI coach is reviewing your past mistakes…"],
    "标为待练": ["標為待練","Mark unsolved"],
    "关闭训练": ["關閉訓練","Close training"],
    "错题类型": ["錯題類型","Mistake type"],
    "仅未答对": ["僅未答對","Unsolved only"],
    "升变为": ["升變為","Promote to"],
    "后": ["后","Queen"],
    "车": ["車","Rook"],
    "象": ["象","Bishop"],
    "马": ["馬","Knight"],
    "再试一次": ["再試一次","Try again"],
    "提示": ["提示","Hint"],
    "提示棋子": ["提示棋子","Show piece"],
    "提示落点": ["提示落點","Show destination"],
    "看答案": ["看答案","Show solution"],
    "下一题": ["下一題","Next puzzle"],
    "返回复盘": ["返回複盤","Back to review"],
    "重走这一步": ["重走這一步","Retry this move"],
    "先点己方棋子，再点目标格。": ["先點己方棋子，再點目標格。","Select your piece, then its destination."],
    "正在整理历史错题…": ["正在整理歷史錯題…","Loading saved mistakes…"],
    "本局没有符合条件的我方失误。": ["本局沒有符合條件的失誤。","No matching mistakes in this game."],
    "国际象棋复盘棋盘": ["西洋棋複盤棋盤","Chess review board"],
    "当前密钥状态：检测中...": ["正在檢查金鑰狀態…","Checking API key status…"],
    "检测引擎中...": ["正在檢查引擎…","Checking engine…"],
    "LLM: 加载中": ["LLM：載入中","LLM: Loading"],
    "未检测到 Stockfish": ["未偵測到 Stockfish","Stockfish unavailable"],
    "后端未连接": ["後端未連線","Local server unavailable"]
  };
  const patterns = [
    [/^初始局面( \(0 \/ \d+\))$/, "初始局面$1", "Starting position$1"],
    [/^结果: (.+) · Depth (\d+)$/, "結果：$1 · Depth $2", "Result: $1 · Depth $2"],
    [/^(\d+ \/ \d+) 半步$/, "$1 半步", "$1 half-moves"],
    [/^行棋方胜率损失：(\d+(?:\.\d+)?)% · 单步准确度：(\d+(?:\.\d+)?)%$/, "行棋方勝率損失：$1% · 單步準確率：$2%", "Win probability loss: $1% · Move accuracy: $2%"]
  ];
  const texts = new WeakMap();
  const attrs = new WeakMap();
  const translatedAttrs = ["title", "aria-label", "placeholder"];
  const untouched = "#tactics, #mainLanguageControl, #openTactics, #coachMessages, #weaknessReportOutput, script, style";
  let locale = "zh-CN";
  let observer;

  function translate(source) {
    if (locale === "zh-CN") return source;
    const key = source.trim();
    if (!key) return source;
    const index = locale === "zh-TW" ? 0 : 1;
    const pair = Object.hasOwn(labels, key) ? labels[key] : undefined;
    const match = pair ? null : patterns.find(([pattern]) => pattern.test(key));
    const value = pair?.[index] ?? (match ? key.replace(match[0], match[index + 1]) : dashboardLanguage.t(key));
    return source.replace(key, () => value);
  }

  function syncText(node) {
    const current = node.data;
    const previous = texts.get(node);
    const source = previous?.rendered === current ? previous.source : current;
    const rendered = translate(source);
    if (rendered !== current) node.data = rendered;
    if (rendered !== source) texts.set(node, {source, rendered});
    else texts.delete(node);
  }

  function syncAttributes(element, names = translatedAttrs) {
    const cache = attrs.get(element) || {};
    for (const name of names) {
      const current = element.getAttribute(name);
      if (current === null) {
        delete cache[name];
        continue;
      }
      const previous = cache[name];
      const source = previous?.rendered === current ? previous.source : current;
      const rendered = translate(source);
      if (current !== rendered) element.setAttribute(name, rendered);
      if (rendered !== source) cache[name] = {source, rendered};
      else delete cache[name];
    }
    if (Object.keys(cache).length) attrs.set(element, cache);
    else attrs.delete(element);
  }

  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.parentElement?.closest(untouched)) syncText(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.closest(untouched)) return;
    syncAttributes(node);
    for (const child of node.childNodes) visit(child);
  }

  function setLocale(nextLocale) {
    locale = nextLocale;
    document.documentElement.lang = locale;
    visit(document.querySelector("title"));
    visit(document.body);
    if (observer) return;
    observer = new MutationObserver(records => {
      for (const entry of records) {
        if (entry.type === "attributes") {
          if (!entry.target.closest(untouched)) syncAttributes(entry.target, [entry.attributeName]);
        } else if (entry.type === "characterData") visit(entry.target);
        else for (const node of entry.addedNodes) if (node.isConnected) visit(node);
      }
    });
    observer.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: translatedAttrs
    });
  }

  return {setLocale};
})();
