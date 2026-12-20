function setupTactics(stop, username, jump, train) {
  const $ = id => document.getElementById(id);
  const dialog = $("tactics"), body = $("tBody"), player = $("tPlayer");
  let serial = 0, mode = "found", stats, query;
  const rate = (n, total) => total ? (100 * n / total).toFixed(1) + "%" : "—";

  async function request(url, method = "GET") {
    const response = await fetch(url, {method, cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || "请求失败");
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
    return [w+" 胜 "+d+" 和 "+l+" 负",rate(w,w+d+l),mean(games)];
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
    b.textContent = practice ? "重走" : "复盘 ›";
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
        <div>已复盘<strong>${games.length} 局</strong></div><div>胜率<strong>${percent}</strong></div>
        <div>平均准确率<strong>${accuracy}</strong></div></div>
        <div class="tPanel"><div class="tBar"><b>准确率趋势</b>${score}</div>
        ${trend.length ? chart(trend,true) : "暂无准确率"}
        <div class="tBar"><span>较早</span><span>按对局时间 · 0–100%</span><span>最近</span></div></div>`;
      const colorRow = table("执色表现",["执色","局数","胜和负","胜率","准确率"]);
      for (const color of ["white","black"]) {
        const group = games.filter(g=>g.side===color);
        colorRow(color==="white"?"白方":"黑方",group.length,...record(group));
      }
      const gameRow = table("复盘记录 · 仅统计本地已分析对局",["日期","对手","执色","结果","准确率",""]);
      for (const g of games) gameRow(g.date,g.opponent,g.side==="white"?"白":"黑",outcomes[g.outcome],mean([g]),openButton(g));
    } else if (index===1) {
      const phaseRow = table("阶段失误率 · 败着、失误和错失合计",["阶段","手数","败着","失误","错失","失误率"]);
      for (const [phase,label] of Object.entries({opening:"开局",middlegame:"中局",endgame:"残局"})) {
        const {moves=0,Blunder=0,Mistake=0,Miss=0}=stats.phases[phase];
        phaseRow(label,moves,Blunder,Mistake,Miss,rate(Blunder+Mistake+Miss,moves));
      }
      const groups = new Map();
      for (const g of games) {
        if (!groups.has(g.opening)) groups.set(g.opening,[]);
        groups.get(g.opening).push(g);
      }
      const openingRow = table("开局表现 · 按对局数排序",["开局","局数","胜和负","胜率","准确率"]);
      for (const [name,group] of [...groups].sort((a,b)=>b[1].length-a[1].length))
        openingRow(name,group.length,...record(group));
    } else {
      const done = p => !!localStorage.getItem("solved:"+stats.player.toLowerCase()+":"+p.fen+":"+p.best);
      const puzzles = stats.puzzles;
      const n = puzzles.filter(done).length;
      page.innerHTML = `<div class="tPanel"><div class="tBar"><b>已答对 ${n} / ${puzzles.length} 题</b><strong>${rate(n,puzzles.length)}</strong></div>
        <progress max="${puzzles.length||1}" value="${n}"></progress>
        <span>当前浏览器记录 · 相同局面去重 · 优先显示待练和胜率损失较大的题</span></div>`;
      const add = table("个人错题",["对手","回合","类型","胜率损失","状态",""]);
      for (const p of [...puzzles].sort((a,b)=>Number(done(a))-Number(done(b))))
        add(games.find(g=>g.id===p.id).opponent,p.number,kinds[p.kind],p.loss.toFixed(1)+"%",done(p)?"已答对":"待练",openButton(p,true));
    }
  }
  tabs.forEach((btn,i) => btn.onclick = () => show(i));

  async function load(name) {
    const token = ++serial;
    query = "?" + new URLSearchParams({player:name, side:$("tSide").value, limit:$("tLimit").value});
    stats = null;
    page.textContent = body.textContent = "正在逐手统计…";
    try {
      const data = await request("/api/stats/tactics" + query);
      if (token !== serial) return;
      stats = data;
      player.replaceChildren();
      for (const p of new Set([data.player, ...data.players])) player.add(new Option(p || "未识别棋手", p));
      if (!stats.games) {
        page.textContent = body.textContent = "未找到匹配的复盘。请切换棋手或执棋方，或在导入时填写你的用户名并完成复盘。";
        return;
      }
      query = "?" + new URLSearchParams({player:data.player, side:$("tSide").value, limit:$("tLimit").value});
      body.innerHTML = `
        <div class="tBar"><div><button id="tFound">我发现的</button><button id="tAllowed">我允许的</button></div>
        <span>按对局时间 · ${data.games} 局</span></div>
        <section id="tResults"></section>
        <div class="tBar"><button class="primary-btn" id="tAI">AI 解读战术</button>
        <span>仅发送两组汇总数字 · 按需调用已配置的教练，可能计费</span></div>
        <div id="tReport" role="status"></div>`;
      $("tFound").onclick = () => render("found");
      $("tAllowed").onclick = () => render("allowed");
      $("tAI").onclick = async () => {
        const out = $("tReport"), button = $("tAI");
        button.disabled = true;
        out.textContent = "正在生成训练建议…";
        try {
          const res = await request("/api/coach/tactics" + query, "POST");
          out.textContent = (res.cached ? "已缓存 · " : "") + res.reply;
        } catch (err) {
          out.textContent = err.message;
          button.disabled = false;
        }
        if (out.isConnected && dialog.open) out.scrollIntoView({block:"nearest"});
      };
      render(mode);
      show(active);
    } catch (err) {
      if (token === serial) page.textContent = body.textContent = err.message;
    }
  }

  function chart(trend, accuracy=false) {
    const points = trend.map((g,i) => [trend.length === 1 ? 345 : 10 + i*670/(trend.length-1),
      105 - 100*g.hits/(g.moves || 1)]);
    const line = points.map(p => p.join(",")).join(" ");
    return `<svg viewBox="0 0 690 115" role="img" aria-label="${accuracy?"准确率趋势":"逐局战术手数占比趋势"}">
      <defs><linearGradient id="tFill" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
      <path d="M10 5H680 M10 55H680 M10 105H680" stroke="#ffffff20" stroke-dasharray="4 4"/>
      ${points.length > 1 ? `<polygon points="10,105 ${line} 680,105" fill="url(#tFill)"/>
        <polyline points="${line}" fill="none" stroke="currentColor" stroke-width="2.5"/>` : ""}
      ${points.map(([x,y],i) => `<circle cx="${x}" cy="${y}" r="${points.length>50?2:4}" fill="currentColor"><title>复盘 #${trend[i].id} · ${accuracy?"":trend[i].hits+"/"+trend[i].moves+" 手 · "}${rate(trend[i].hits,trend[i].moves)}</title></circle>`).join("")}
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
      <div class="tPanel"><strong>${rate(you.hits,you.moves)}</strong>　${you.hits} / ${you.moves} 手　
      ${found ? "实战走出的战术" : "走后对方可用的战术 · 按引擎首选应招"}
      ${chart(trend)}<div class="tBar"><span>较早</span><span>每局命中手数占比 · 纵轴 0–100%</span><span>最近</span></div></div>
      <table><thead><tr><th>战术类型</th><th>次数</th><th>我的占比</th><th>相近分对手</th></tr></thead><tbody></tbody></table>
      <p>相近分对手取自同局双方分差 ≤ 150 的本地记录（${stats.peers} 局 · ${peer.moves} 手）。${stats.peers<10?"样本较少，仅供参考。":""}</p>
      <p>按各自行棋手数计算，同一手可属多类，趋势只计一次。形态不代表走法优劣，允许也不代表对方实际抓住了机会。</p>`;
    const table = results.querySelector("tbody");
    const keys = Object.keys(stats.labels).sort((a,b) => (you.counts[b]||0)-(you.counts[a]||0));
    for (const key of keys) {
      const n = you.counts[key] || 0;
      const row = table.insertRow();
      row.innerHTML = `<td>${stats.labels[key]}</td><td>${n}</td>
      <td><i style="width:${65*n/(you.counts[keys[0]]||1)}%"></i>${rate(n,you.moves)}</td>
      <td>${rate(peer.counts[key]||0,peer.moves)}</td>`;
      if (!n) continue;
      const btn = document.createElement("button");
      btn.textContent = stats.labels[key] + " ›";
      btn.setAttribute("aria-expanded","false");
      row.cells[0].replaceChildren(btn);
      const detail = table.insertRow();
      detail.hidden = true;
      const cell = detail.insertCell();
      cell.colSpan = 4;
      cell.textContent = "查看近期实例　";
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
  async function syncBatch(path="/api/batch", options={}) {
    clearTimeout(timer);
    const current = ++generation;
    try {
      const response = await fetch(path, {cache:"no-store", ...options});
      const data = await response.json();
      if (current !== generation) return;
      if (!response.ok) {
        $("batchErrors").textContent = typeof data.detail === "string" ? data.detail : "请检查用户名和分析参数";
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
      const failed = data.errors.length;
      const done = data.saved + data.skipped + failed;
      const title = {fetching:"正在拉取", running:"复盘中", stopping:"正在停止", stopped:"已停止",
        done:data.total ? "已完成" : "未找到公开对局", failed:"拉取或分析失败"}[data.status];
      $("batchBadge").textContent = title + (data.total ? " · " + done + "/" + data.total : "");
      const detail = data.current ? " · " + data.current + (data.positions ? " · 局面 " + (data.position+1) + "/" + data.positions : "") : "";
      $("batchStatus").textContent = data.username + " · " + title + " · 新增 " + data.saved +
        " · 已有 " + data.skipped + " · 失败 " + failed + detail;
      $("batchErrors").textContent = [data.message,...data.errors].filter(Boolean).join("\n");
      bar.hidden = !busy;
      bar.max = data.total || 1;
      if (data.total) bar.value = done + (data.positions ? data.position/data.positions : 0);
      else bar.removeAttribute("value");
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
      $("batchErrors").textContent = "暂时无法连接本地服务，正在重新查询任务状态…";
      timer = setTimeout(syncBatch, 3500);
    }
  }
  $("batchForm").onsubmit = e => {
    e.preventDefault();
    const user = batchUser.value.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(user)) {
      $("batchErrors").textContent = "请输入有效的 Chess.com 用户名";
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
