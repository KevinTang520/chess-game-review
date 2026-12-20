const dashboardLanguage = (() => {
  const translations = {
    "个人数据中心": ["個人資料中心","Personal Dashboard"],
    "统计棋手": ["統計棋手","Player"],
    "执棋方": ["執棋方","Side"],
    "不分执色": ["不分執色","Both colors"],
    "我执白": ["我執白","As White"],
    "我执黑": ["我執黑","As Black"],
    "复盘范围": ["複盤範圍","Review range"],
    "关闭统计": ["關閉統計","Close dashboard"],
    "批量拉取并自动复盘": ["批次擷取並自動複盤","Batch download and review"],
    "拉取局数": ["擷取局數","Games to download"],
    "批量分析深度": ["批次分析深度","Analysis depth"],
    "12 · 快速": ["12 · 快速","12 · Quick"],
    "14 · 标准": ["14 · 標準","14 · Standard"],
    "16 · 深入": ["16 · 深入","16 · Deep"],
    "18 · 精算": ["18 · 精算","18 · Thorough"],
    "开始批量复盘": ["開始批次複盤","Start batch review"],
    "停止任务": ["停止任務","Stop batch"],
    "仅分析所选范围内未复盘的标准对局，每局完成即保存。可关闭面板或刷新网页，请保持本地服务运行。": ["只分析所選範圍內未複盤的標準對局，並逐局儲存。關閉面板或重新整理網頁後，本機服務仍可繼續分析。","Reviews unprocessed standard games and saves each result. Keep the local server running to continue after closing or refreshing this page."],
    "统计页面": ["統計頁面","Dashboard tabs"],
    "对局总览": ["對局總覽","Overview"],
    "开局与阶段": ["開局與階段","Openings & phases"],
    "战术统计": ["戰術統計","Tactics"],
    "训练进度": ["訓練進度","Training progress"],
    "胜": ["勝","Win"],
    "负": ["負","Loss"],
    "和": ["和","Draw"],
    "未定": ["未定","Unknown"],
    "败着": ["敗著","Blunder"],
    "失误": ["失誤","Mistake"],
    "错失": ["錯失","Miss"],
    "欠妥": ["欠妥","Inaccuracy"],
    "重走": ["重走","Retry"],
    "复盘 ›": ["複盤 ›","Review ›"],
    "已复盘": ["已複盤","Reviewed"],
    "胜率": ["勝率","Win rate"],
    "平均准确率": ["平均準確率","Average accuracy"],
    "准确率趋势": ["準確率趨勢","Accuracy trend"],
    "暂无准确率": ["暫無準確率","No accuracy data"],
    "较早": ["較早","Earlier"],
    "最近": ["最近","Latest"],
    "按对局时间 · 0–100%": ["依對局時間 · 0–100%","By game date · 0–100%"],
    "执色表现": ["執色表現","Performance by color"],
    "执色": ["執色","Color"],
    "局数": ["局數","Games"],
    "胜和负": ["勝和負","W–D–L"],
    "准确率": ["準確率","Accuracy"],
    "白方": ["白方","White"],
    "黑方": ["黑方","Black"],
    "复盘记录 · 仅统计本地已分析对局": ["複盤紀錄 · 僅含本機已分析對局","Review history · Locally analyzed games"],
    "日期": ["日期","Date"],
    "对手": ["對手","Opponent"],
    "结果": ["結果","Result"],
    "白": ["白","White"],
    "黑": ["黑","Black"],
    "阶段失误率 · 败着、失误和错失合计": ["各階段失誤率 · 敗著、失誤與錯失合計","Error rate by phase · Blunders, mistakes and misses"],
    "阶段": ["階段","Phase"],
    "手数": ["手數","Moves"],
    "失误率": ["失誤率","Error rate"],
    "开局": ["開局","Opening"],
    "中局": ["中局","Middlegame"],
    "残局": ["殘局","Endgame"],
    "开局表现 · 按对局数排序": ["開局表現 · 依對局數排序","Opening performance · By games played"],
    "当前浏览器记录 · 相同局面去重 · 优先显示待练和胜率损失较大的题": ["目前瀏覽器紀錄 · 相同局面僅計一次 · 優先顯示待練和勝率損失較大的題目","Stored in this browser · Unique positions · Unsolved and higher-impact puzzles first"],
    "个人错题": ["個人錯題","Your puzzles"],
    "回合": ["回合","Move"],
    "类型": ["類型","Type"],
    "胜率损失": ["勝率損失","Win probability loss"],
    "状态": ["狀態","Status"],
    "已答对": ["已答對","Solved"],
    "待练": ["待練","Unsolved"],
    "未识别": ["未識別","Unknown"],
    "正在逐手统计…": ["正在逐手統計…","Calculating statistics…"],
    "未识别棋手": ["未識別棋手","Unknown player"],
    "未找到匹配的复盘。请切换棋手或执棋方，或在导入时填写你的用户名并完成复盘。": ["找不到符合條件的複盤。請切換棋手或執棋方，也可以匯入時填寫使用者名稱並完成複盤。","No matching reviews. Change the player or side, or enter your username and review a game."],
    "我发现的": ["我發現的","Tactics played"],
    "我允许的": ["我允許的","Tactics allowed"],
    "AI 解读战术": ["AI 解讀戰術","AI tactics advice"],
    "仅发送两组汇总数字 · 按需调用已配置的教练，可能计费": ["僅傳送兩組彙總數字 · 按需呼叫已設定的教練，可能產生費用","Sends aggregate counts to the configured coach. Usage charges may apply."],
    "正在生成训练建议…": ["正在產生訓練建議…","Generating training advice…"],
    "已缓存 · ": ["已快取 · ","Cached · "],
    "逐局战术手数占比趋势": ["各局戰術手數占比走勢","Tactics rate over time"],
    "实战走出的战术": ["實戰走出的戰術","Tactics played in the game"],
    "走后对方可用的战术 · 按引擎首选应招": ["走後對手可用的戰術 · 依引擎首選應手","Opponent tactics in the engine’s top reply"],
    "每局命中手数占比 · 纵轴 0–100%": ["每局命中手數占比 · 縱軸 0–100%","Share of moves with a tactic · 0–100%"],
    "战术类型": ["戰術類型","Tactic"],
    "次数": ["次數","Count"],
    "我的占比": ["我的占比","My rate"],
    "相近分对手": ["相近分對手","Similar-rated opponents"],
    "样本较少，仅供参考。": ["樣本較少，僅供參考。","Small sample."],
    "按各自行棋手数计算，同一手可属多类，趋势只计一次。形态不代表走法优劣，允许也不代表对方实际抓住了机会。": ["依各自行棋手數計算，同一手可屬多類，趨勢只計一次。戰術形態本身無法評估走法優劣，對手也可能沒有把握機會。","Rates use each side’s move count. One move can match multiple tactics and counts once in the trend. Patterns describe positions, and available replies may go unplayed."],
    "查看近期实例": ["查看近期實例","Recent examples"],
    "捉双": ["捉雙","Fork"],
    "绝对牵制": ["絕對牽制","Absolute pin"],
    "闪击": ["閃擊","Discovered attack"],
    "一步将杀": ["一步將殺","Mate in one"],
    "吃无保护子": ["吃無保護子","Undefended piece capture"],
    "移除防守子": ["移除防守子","Removing the defender"],
    "困子迹象": ["困子跡象","Possible trapped piece"],
    "弃子迹象": ["棄子跡象","Possible sacrifice"],
    "其他将军": ["其他將軍","Other checks"],
    "请检查用户名和分析参数": ["請檢查使用者名稱和分析參數","Check the username and analysis settings"],
    "正在拉取": ["正在擷取","Downloading"],
    "复盘中": ["複盤中","Analyzing"],
    "正在停止": ["正在停止","Stopping"],
    "已停止": ["已停止","Stopped"],
    "已完成": ["已完成","Completed"],
    "未找到公开对局": ["找不到公開對局","No public games found"],
    "拉取或分析失败": ["擷取或分析失敗","Download or analysis failed"],
    "局面": ["局面","Position"],
    "新增": ["新增","New"],
    "已有": ["已有","Skipped"],
    "失败": ["失敗","Failed"],
    "暂时无法连接本地服务，正在重新查询任务状态…": ["暫時無法連線至本機服務，正在重新查詢任務狀態…","Local server unavailable. Retrying…"],
    "请输入有效的 Chess.com 用户名": ["請輸入有效的 Chess.com 使用者名稱","Enter a valid Chess.com username"],
    "请求失败": ["請求失敗","Request failed"],
    "复盘": ["複盤","Review"],
    "本地统计": ["本機統計","Local statistics"],
    "语言": ["語言","Language"],
    "{0} 局": ["{0} 局","{0} games"],
    "{0} 手": ["{0} 手","{0} moves"],
    "近 {0} 局": ["近 {0} 局","Last {0} reviews"],
    "最近 {0} 局": ["最近 {0} 局","Last {0} games"],
    "Chess.com 用户名": ["Chess.com 使用者名稱","Chess.com username"],
    "{0} 胜 {1} 和 {2} 负": ["{0} 勝 {1} 和 {2} 負","{0} W · {1} D · {2} L"],
    "已答对 {0} / {1} 题": ["已答對 {0} / {1} 題","Solved {0} of {1}"],
    "按对局时间 · {0} 局": ["依對局時間 · {0} 局","By game date · {0} games"],
    "相近分对手取自同局双方分差 ≤ 150 的本地记录（{0} 局 · {1} 手）。": ["相近積分對手取自同局雙方分差 ≤ 150 的本機紀錄（{0} 局 · {1} 手）。","Similar-rated opponents are from local games within a 150-point rating difference ({0} games · {1} moves)."]
  };
  let locale = "zh-CN";
  try {
    locale = localStorage.getItem("dashboardLanguage") || "zh-CN";
  } catch {
    // The current page can still switch languages with storage disabled.
  }
  if (!["zh-CN", "zh-TW", "en"].includes(locale)) locale = "zh-CN";
  function t(source, ...values) {
    const index = {"zh-TW": 0, en: 1}[locale];
    if (locale === "en" && source === "{0} 局" && Number(values[0]) === 1) {
      return "1 game";
    }
    const translation = Object.hasOwn(translations, source) ? translations[source][index] : undefined;
    return (translation || source).replace(/\{(\d+)\}/g, (match, number) => values[number] ?? match);
  }

  function initialize() {
    const panel = document.getElementById("tactics");
    const mainControl = document.getElementById("mainLanguageControl");
    const languageButtons = document.querySelectorAll("[data-review-locale]");
    const opener = document.getElementById("openTactics");
    const labels = [...document.querySelectorAll("[data-dashboard-text]"), opener]
      .map(node => [node, node.dataset.dashboardPattern || node.textContent, node.dataset.dashboardValue]);
    const attributes = [...document.querySelectorAll("[data-dashboard-attributes]")].flatMap(node =>
      node.dataset.dashboardAttributes.split(" ").map(name => [node, name, node.getAttribute(name)])
    );
    function update() {
      panel.lang = opener.lang = mainControl.lang = locale;
      for (const button of languageButtons) {
        button.setAttribute("aria-pressed", button.dataset.reviewLocale === locale);
      }
      for (const [node, source, value] of labels) node.textContent = t(source, value);
      for (const [node, name, source] of attributes) node.setAttribute(name, t(source));
      reviewLanguage.setLocale(locale);
    }
    for (const button of languageButtons) {
      button.addEventListener("click", () => {
        if (locale === button.dataset.reviewLocale) return;
        locale = button.dataset.reviewLocale;
        update();
        try {
          localStorage.setItem("dashboardLanguage", locale);
        } catch {
          // The selection remains active until the page closes.
        }
        document.dispatchEvent(new Event("reviewlanguagechange"));
      });
    }
    update();
  }
  function coachUrl(path) {
    const url = new URL(path, location.origin);
    url.searchParams.set("locale", locale);
    return url.pathname + url.search;
  }
  return {t, initialize, coachUrl, get locale() { return locale; }};
})();
