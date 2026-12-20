function setupTactics(stop, username, jump, train) {
  const {t} = dashboardLanguage;
  const $ = id => document.getElementById(id);
  const dialog = $("tactics"), body = $("tBody"), player = $("tPlayer");
  let serial = 0, mode = "found", stats, query;
  let tacticsRequest = null;
  const rate = (n, total) => total ? (100 * n / total).toFixed(1) + "%" : "—";

  async function request(url, method = "GET", signal) {
    const response = await fetch(url, {method, signal, cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || t("请求失败"));
    return data;
  }

  const page = $("tPage"), tabs = [...$("tNav").children];
  const outcomes = {win:"胜",loss:"负",draw:"和",unknown:"未定"};
  const kinds = {Blunder:"败着",Mistake:"失误",Miss:"错失",Inaccuracy:"欠妥"};
  let active = 0;
  const mean = games => {
    const values = games.map(g => g.accuracy).filter(Number.isFinite);
    return values.length ? (values.reduce((a,b) => a+b,0)/values.length).toFixed(1)+"%" : "—";
  };
  function record(games) {
    const count = result => games.filter(g => g.outcome === result).length;
    const w=count("win"), d=count("draw"), l=count("loss");
    return [t("{0} 胜 {1} 和 {2} 负",w,d,l),rate(w,w+d+l),mean(games)];
  }
  function table(title, columns) {
    const h = document.createElement("h3");
    h.textContent = title;
    const t = document.createElement("table");
    const row = t.createTHead().insertRow();
    columns.forEach(name => row.insertCell().textContent = name);
    const rows = t.createTBody();
    page.append(h,t);
    return (...values) => {
      const r = rows.insertRow();
      for (const value of values) {
        const cell = r.insertCell();
        if (value instanceof Node) cell.append(value);
        else cell.textContent = value;
      }
    };
  }
  function openButton(item, practice=false) {
    const b = document.createElement("button");
    b.textContent = practice ? t("重走") : t("复盘 ›");
    b.onclick = async () => {
      try {
        const review = await request("/api/reviews/"+item.id);
        if (!dialog.open || !b.isConnected) return;
        dialog.close();
        if (practice) train(review.moves.find(m => m.ply === item.ply),stats.player);
        else jump(review,0);
      } catch (err) { b.textContent = err.message; }
    };
    return b;
  }
  function show(index) {
    active = index;
    tabs.forEach((btn,i) => btn.setAttribute("aria-pressed", i===index));
    page.hidden = index===2;
    body.hidden = !page.hidden;
    dialog.scrollTop = 0;
    if (!stats?.games || page.hidden) return;
    page.replaceChildren();
    const games = stats.history;
    if (index===0) {
      const [score,percent,accuracy] = record(games);
      const trend = games.filter(g => Number.isFinite(g.accuracy)).reverse()
        .map(g => ({id:g.id, hits:g.accuracy, moves:100}));
      page.innerHTML = `<div class="tMetrics">
        <div>${t("已复盘")}<strong>${t("{0} 局",games.length)}</strong></div><div>${t("胜率")}<strong>${percent}</strong></div>
        <div>${t("平均准确率")}<strong>${accuracy}</strong></div></div>
        <div class="tPanel"><div class="tBar"><b>${t("准确率趋势")}</b>${score}</div>
        ${trend.length ? chart(trend,true) : t("暂无准确率")}
        <div class="tBar"><span>${t("较早")}</span><span id="tPeriod">${t("按对局时间 · 0–100%")}</span><span>${t("最近")}</span></div></div>`;
      const colorRow = table(t("执色表现"),[t("执色"),t("局数"),t("胜和负"),t("胜率"),t("准确率")]);
      for (const color of ["white","black"]) {
        const group = games.filter(g=>g.side===color);
        colorRow(color==="white"?t("白方"):t("黑方"),group.length,...record(group));
      }
      const gameRow = table(t("复盘记录 · 仅统计本地已分析对局"),[t("日期"),t("对手"),t("执色"),t("结果"),t("准确率"),""]);
      for (const g of games) gameRow(g.date,g.opponent,g.side==="white"?t("白"):t("黑"),t(outcomes[g.outcome]),mean([g]),openButton(g));
    } else if (index===1) {
      const phaseRow = table(t("阶段失误率 · 败着、失误和错失合计"),[t("阶段"),t("手数"),t("败着"),t("失误"),t("错失"),t("失误率")]);
      for (const [phase,label] of Object.entries({opening:t("开局"),middlegame:t("中局"),endgame:t("残局")})) {
        const {moves=0,Blunder=0,Mistake=0,Miss=0}=stats.phases[phase];
        phaseRow(label,moves,Blunder,Mistake,Miss,rate(Blunder+Mistake+Miss,moves));
      }
      const groups = new Map();
      for (const g of games) {
        if (!groups.has(g.opening)) groups.set(g.opening,[]);
        groups.get(g.opening).push(g);
      }
      const openingRow = table(t("开局表现 · 按对局数排序"),[t("开局"),t("局数"),t("胜和负"),t("胜率"),t("准确率")]);
      for (const [name,group] of [...groups].sort((a,b)=>b[1].length-a[1].length))
        openingRow(name === "未识别" ? t(name) : name,group.length,...record(group));
    } else {
      const done = p => !!localStorage.getItem("solved:"+stats.player.toLowerCase()+":"+p.fen+":"+p.best);
      const puzzles = stats.puzzles;
      const n = puzzles.filter(done).length;
      page.innerHTML = `<div class="tPanel"><div class="tBar"><b>${t("已答对 {0} / {1} 题",n,puzzles.length)}</b><strong>${rate(n,puzzles.length)}</strong></div>
        <progress max="${puzzles.length||1}" value="${n}"></progress>
        <span>${t("当前浏览器记录 · 相同局面去重 · 优先显示待练和胜率损失较大的题")}</span></div>`;
      const add = table(t("个人错题"),[t("对手"),t("回合"),t("类型"),t("胜率损失"),t("状态"),""]);
      for (const p of [...puzzles].sort((a,b)=>Number(done(a))-Number(done(b))))
        add(games.find(g=>g.id===p.id).opponent,p.number,t(kinds[p.kind]),p.loss.toFixed(1)+"%",done(p)?t("已答对"):t("待练"),openButton(p,true));
    }
  }
  tabs.forEach((btn,i) => btn.onclick = () => show(i));

  let statusMessage = "";
  async function load(name) {
    const token = ++serial;
    query = "?" + new URLSearchParams({player:name, side:$("tSide").value, limit:$("tLimit").value});
    stats = null;
    statusMessage = "正在逐手统计…";
    page.textContent = body.textContent = t(statusMessage);
    try {
      const data = await request("/api/stats/tactics" + query);
      if (token !== serial) return;
      stats = data;
      player.replaceChildren();
      for (const p of new Set([data.player, ...data.players])) player.add(new Option(p || t("未识别棋手"), p));
      if (!stats.games) {
        statusMessage = "未找到匹配的复盘。请切换棋手或执棋方，或在导入时填写你的用户名并完成复盘。";
        page.textContent = body.textContent = t(statusMessage);
        return;
      }
      statusMessage = "";
      query = "?" + new URLSearchParams({player:data.player, side:$("tSide").value, limit:$("tLimit").value});
      body.innerHTML = `
        <div class="tBar"><div><button id="tFound">${t("我发现的")}</button><button id="tAllowed">${t("我允许的")}</button></div>
        <span id="tPeriod">${t("按对局时间 · {0} 局",data.games)}</span></div>
        <section id="tResults"></section>
        <div class="tBar"><button class="primary-btn" id="tAI">${t("AI 解读战术")}</button>
        <span id="tAIInfo">${t("仅发送两组汇总数字 · 按需调用已配置的教练，可能计费")}</span></div>
        <div id="tReport" role="status"></div>`;
      $("tFound").onclick = () => render("found");
      $("tAllowed").onclick = () => render("allowed");
      $("tAI").onclick = async () => {
        const out = $("tReport"), button = $("tAI");
        const controller = new AbortController();
        tacticsRequest = controller;
        button.disabled = true;
        out.textContent = t("正在生成训练建议…");
        try {
          const url = dashboardLanguage.coachUrl("/api/coach/tactics" + query);
          const res = await request(url, "POST", controller.signal);
          if (controller.signal.aborted) return;
          out.textContent = (res.cached ? t("已缓存 · ") : "") + res.reply;
        } catch (err) {
          if (controller.signal.aborted) return;
          out.textContent = err.message;
          button.disabled = false;
        } finally {
          if (tacticsRequest === controller) tacticsRequest = null;
        }
        if (out.isConnected && dialog.open) out.scrollIntoView({block:"nearest"});
      };
      render(mode);
      show(active);
    } catch (err) {
      if (token === serial) {
        statusMessage = err.message;
        page.textContent = body.textContent = t(statusMessage);
      }
    }
  }

  function chart(trend, accuracy=false) {
    const points = trend.map((g,i) => [trend.length === 1 ? 345 : 10 + i*670/(trend.length-1),
      105 - 100*g.hits/(g.moves || 1)]);
    const line = points.map(p => p.join(",")).join(" ");
    return `<svg viewBox="0 0 690 115" role="img" aria-label="${accuracy?t("准确率趋势"):t("逐局战术手数占比趋势")}">
      <defs><linearGradient id="tFill" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
      <path d="M10 5H680 M10 55H680 M10 105H680" stroke="#ffffff20" stroke-dasharray="4 4"/>
      ${points.length > 1 ? `<polygon points="10,105 ${line} 680,105" fill="url(#tFill)"/>
        <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2.5"/>` : ""}
      ${points.map(([x,y],i) => `<circle cx="${x}" cy="${y}" r="${points.length>50?2:4}" fill="currentColor"><title>${t("复盘")} #${trend[i].id} · ${accuracy?"":t("{0} 手",trend[i].hits+"/"+trend[i].moves)+" · "}${rate(trend[i].hits,trend[i].moves)}</title></circle>`).join("")}
    </svg>`;
  }

  function render(next) {
    mode = next;
    const found = mode === "found";
    const {you, peer, trend, examples} = stats[mode];
    $("tFound").setAttribute("aria-pressed", found);
    $("tAllowed").setAttribute("aria-pressed", !found);
    const results = $("tResults");
    results.style.setProperty("--tone", found ? "#78dcd1" : "#ffb57c");
    results.innerHTML = `
      <div class="tPanel"><strong>${rate(you.hits,you.moves)}</strong>　${t("{0} 手",you.hits+" / "+you.moves)}　
      ${found ? t("实战走出的战术") : t("走后对方可用的战术 · 按引擎首选应招")}
      ${chart(trend)}<div class="tBar"><span>${t("较早")}</span><span>${t("每局命中手数占比 · 纵轴 0–100%")}</span><span>${t("最近")}</span></div></div>
      <table><thead><tr><th>${t("战术类型")}</th><th>${t("次数")}</th><th>${t("我的占比")}</th><th>${t("相近分对手")}</th></tr></thead><tbody></tbody></table>
      <p>${t("相近分对手取自同局双方分差 ≤ 150 的本地记录（{0} 局 · {1} 手）。", stats.peers, peer.moves)} ${stats.peers<10?t("样本较少，仅供参考。"):""}</p>
      <p>${t("按各自行棋手数计算，同一手可属多类，趋势只计一次。形态不代表走法优劣，允许也不代表对方实际抓住了机会。")}</p>`;
    const table = results.querySelector("tbody");
    const keys = Object.keys(stats.labels).sort((a,b) => (you.counts[b]||0)-(you.counts[a]||0));
    for (const key of keys) {
      const n = you.counts[key] || 0;
      const row = table.insertRow();
      row.innerHTML = `<td>${t(stats.labels[key])}</td><td>${n}</td>
      <td><i style="width:${65*n/(you.counts[keys[0]]||1)}%"></i>${rate(n,you.moves)}</td>
      <td>${rate(peer.counts[key]||0,peer.moves)}</td>`;
      if (!n) continue;
      const btn = document.createElement("button");
      btn.textContent = t(stats.labels[key]) + " ›";
      btn.setAttribute("aria-expanded","false");
      row.cells[0].replaceChildren(btn);
      const detail = table.insertRow();
      detail.hidden = true;
      const cell = detail.insertCell();
      cell.colSpan = 4;
      cell.textContent = t("查看近期实例") + " ";
      btn.onclick = () => {
        detail.hidden = !detail.hidden;
        btn.setAttribute("aria-expanded", !detail.hidden);
      };
      for (const item of examples[key]) {
        const link = document.createElement("button");
        link.textContent = "#" + item.id + " · " + item.move + (item.reply ? " → " + item.reply : "");
        link.onclick = async () => {
          try {
            const review = await request("/api/reviews/" + item.id);
            if (!dialog.open || !link.isConnected) return;
            dialog.close();
            jump(review,item.ply);
          } catch (e) { link.textContent = e.message; }
        };
        cell.append(link);
      }
    }
  }

  const batchUser = $("batchUser"), count = $("batchCount"), depth = $("batchDepth");
  const start = $("batchStart"), cancel = $("batchStop"), bar = $("batchProgress");
  let timer, job, generation = 0, observed = "";
  function controls(busy) {
    for (const field of [batchUser,count,depth]) field.disabled = busy;
    start.hidden = busy;
    cancel.hidden = !busy;
  }
  function paintBatch(data, busy) {
    if (data.status === "idle") return;
    const failed = data.errors.length;
    const done = data.saved + data.skipped + failed;
    const title = {fetching:t("正在拉取"), running:t("复盘中"), stopping:t("正在停止"), stopped:t("已停止"),
      done:data.total ? t("已完成") : t("未找到公开对局"), failed:t("拉取或分析失败")}[data.status];
    $("batchBadge").textContent = title + (data.total ? " · " + done + "/" + data.total : "");
    const detail = data.current ? " · " + data.current + (data.positions ? " · " + t("局面") + " " + (data.position+1) + "/" + data.positions : "") : "";
    $("batchStatus").textContent = data.username + " · " + title + " · " + t("新增") + " " + data.saved +
      " · " + t("已有") + " " + data.skipped + " · " + t("失败") + " " + failed + detail;
    $("batchErrors").textContent = [data.message,...data.errors].filter(Boolean).join("\n");
    bar.hidden = !busy;
    bar.max = data.total || 1;
    if (data.total) bar.value = done + (data.positions ? data.position/data.positions : 0);
    else bar.removeAttribute("value");
  }
  async function syncBatch(path="/api/batch", options={}) {
    clearTimeout(timer);
    const current = ++generation;
    try {
      const response = await fetch(path, {cache:"no-store", ...options});
      const data = await response.json();
      if (current !== generation) return;
      if (!response.ok) {
        $("batchErrors").textContent = typeof data.detail === "string" ? data.detail : t("请检查用户名和分析参数");
        if (response.status === 409) return syncBatch();
        start.disabled = cancel.disabled = false;
        return;
      }
      job = data;
      const busy = ["fetching","running","stopping"].includes(data.status);
      controls(busy);
      start.disabled = false;
      cancel.disabled = data.status === "stopping";
      if (data.status === "idle") {
        $("batchBadge").textContent = "Chess.com";
        $("batchStatus").textContent = "";
        bar.hidden = true;
        return;
      }
      if (busy) {
        batchUser.value = data.username;
        count.value = String(data.count);
        depth.value = String(data.depth);
      }
      paintBatch(data, busy);
      if (busy) timer = setTimeout(syncBatch, 1100);
      const stamp = data.id + ":" + data.status;
      if (!busy && stamp !== observed && data.saved) {
        fetch("/api/health").then(r=>r.json()).then(h=>{
          $("historyCountBadge").textContent = h.saved_reviews_count;
        }).catch(()=>{});
        if (dialog.open) load(player.value || data.username);
      }
      observed = stamp;
    } catch (err) {
      if (current !== generation) return;
      $("batchErrors").textContent = t("暂时无法连接本地服务，正在重新查询任务状态…");
      timer = setTimeout(syncBatch, 3500);
    }
  }
  $("batchForm").onsubmit = e => {
    e.preventDefault();
    const user = batchUser.value.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(user)) {
      $("batchErrors").textContent = t("请输入有效的 Chess.com 用户名");
      return;
    }
    start.disabled = true;
    $("batchErrors").textContent = "";
    $("tSide").value = "all";
    $("tLimit").value = count.value === "5" ? "10" : count.value;
    load(user);
    syncBatch("/api/batch",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({username:user,count:Number(count.value),depth:Number(depth.value)})});
  };
  cancel.onclick = () => {
    if (!job?.id) return;
    cancel.disabled = true;
    syncBatch("/api/batch/"+job.id+"/stop",{method:"POST"});
  };
  document.addEventListener("reviewlanguagechange", () => {
    tacticsRequest?.abort();
    tacticsRequest = null;
    if ($("tReport")) {
      $("tReport").textContent = "";
      $("tAI").disabled = false;
    }
    if (job) paintBatch(job, ["fetching", "running", "stopping"].includes(job.status));
    const unidentified = player.querySelector('option[value=""]');
    if (unidentified) unidentified.textContent = t("未识别棋手");
    if (!dialog.open) return;
    if (statusMessage) {
      page.textContent = body.textContent = t(statusMessage);
      return;
    }
    if (!$("tResults")) return;
    $("tFound").textContent = t("我发现的");
    $("tAllowed").textContent = t("我允许的");
    $("tAI").textContent = t("AI 解读战术");
    $("tPeriod").textContent = t("按对局时间 · {0} 局", stats.games);
    $("tAIInfo").textContent = t("仅发送两组汇总数字 · 按需调用已配置的教练，可能计费");
    render(mode);
    show(active);
  });
  syncBatch();

  $("openTactics").onclick = () => {
    stop();
    dialog.showModal();
    if (!batchUser.disabled) batchUser.value = player.value || username();
    syncBatch();
    load(player.value || username());
  };
  $("tClose").onclick = () => dialog.close();
  dialog.onclose = () => ++serial;
  for (const input of [player,$("tSide"),$("tLimit")]) input.onchange = () => {
    if (input === player && !batchUser.disabled) batchUser.value = player.value;
    load(player.value);
  };
}
