function createStudio({ board, getFen, redraw, stop, resetPreview, setEval }) {
  const byId = id => document.getElementById(id);
  const panel = byId("importPanel");
  const note = byId("boardNote");
  const lines = byId("lines");
  const status = byId("analysisStatus");
  const history = [];
  const options = byId("promotionChoices");
  const cache = new Map();
  let pane = "overview";
  let selected = "";
  let pointer = null;
  let position;
  let request;
  let timer;
  let threats = false;
  let sound = localStorage.getItem("sound") !== "off";
  let audio;
  const current = () => history.at(-1)?.fen || getFen();
  const inBranch = () => history.length > 0;

  function toggleImport(open) {
    panel.classList.toggle("hidden", !open);
    byId("toggleImport").setAttribute("aria-expanded", open);
  }
  byId("toggleImport").onclick = () => {
    stop();
    toggleImport(panel.classList.contains("hidden"));
  };

  function switchPane(name) {
    pane = name;
    for (const button of document.querySelectorAll("[data-pane]")) {
      const active = button.dataset.pane === name;
      button.setAttribute("aria-pressed", active);
      byId(button.dataset.pane).classList.toggle("hidden", !active);
    }
    if (name === "analysis") stop();
    redraw();
  }
  document.querySelectorAll("[data-pane]").forEach(button => {
    button.onclick = () => {
      if (button.dataset.pane === pane) return;
      if (inBranch()) reset();
      switchPane(button.dataset.pane);
    };
  });

  function updateSound() {
    byId("sound").textContent = sound ? "音效开" : "音效关";
    byId("sound").setAttribute("aria-pressed", sound);
  }
  function enableAudio() {
    if (!sound || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state === "suspended") audio.resume();
  }
  document.addEventListener("pointerdown", enableAudio);
  document.addEventListener("keydown", enableAudio);
  byId("sound").onclick = () => {
    sound = !sound;
    localStorage.setItem("sound", sound ? "on" : "off");
    enableAudio();
    updateSound();
  };
  updateSound();

  function animate(uci, san, reverse = false) {
    if (!uci) return;
    const square = name => board.querySelector('[data-square="' + name + '"]');
    const from = square(uci.slice(reverse ? 2 : 0, reverse ? 4 : 2));
    const to = square(uci.slice(reverse ? 0 : 2, reverse ? 2 : 4));
    const piece = to?.querySelector("img");
    if (piece && from && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const dx = from.offsetLeft - to.offsetLeft;
      const dy = from.offsetTop - to.offsetTop;
      piece.animate([{ transform: `translate(${dx}px, ${dy}px)`, zIndex: 3 },
        { transform: "translate(0,0)", zIndex: 3 }], { duration: 205, easing: "ease-out" });
    }
    if (!sound || !audio) return;
    const check = /[+#]/.test(san);
    const capture = san.includes("x");
    const tones = check ? [530, 790] : capture ? [210, 135] : [310];
    tones.forEach((frequency, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const time = audio.currentTime + i * (check ? 0.09 : 0.04);
      osc.type = "triangle";
      osc.frequency.setValueAtTime(frequency, time);
      osc.frequency.exponentialRampToValueAtTime(frequency * (check ? 0.95 : 0.48), time + 0.1);
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.exponentialRampToValueAtTime(0.14, time + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
      osc.connect(gain).connect(audio.destination);
      osc.start(time);
      osc.stop(time + 0.16);
    });
  }

  const scale = byId("scale");
  scale.value = localStorage.getItem("boardScale") || "100";
  scale.oninput = () => {
    document.documentElement.style.setProperty("--scale", scale.value / 100);
    localStorage.setItem("boardScale", scale.value);
  };
  scale.oninput();
  const area = board.closest(".col-board");
  function updateFullscreen() {
    const full = document.fullscreenElement || area.classList.contains("immersive");
    byId("expand").textContent = full ? "退出全屏" : "全屏";
  }
  byId("expand").onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (area.classList.contains("immersive")) {
      area.classList.remove("immersive");
    } else {
      try {
        await area.requestFullscreen();
      } catch {
        area.classList.add("immersive");
      }
    }
    updateFullscreen();
  };
  document.addEventListener("fullscreenchange", updateFullscreen);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && area.classList.contains("immersive") && !document.querySelector("dialog[open]")) {
      area.classList.remove("immersive");
      updateFullscreen();
      event.stopImmediatePropagation();
    }
  });

  async function query(fen, evaluate, signal) {
    const key = JSON.stringify({ fen, evaluate });
    if (cache.has(key)) return cache.get(key);
    const response = await fetch("/api/study", {
      method: "POST", body: key, headers: { "Content-Type": "application/json" }, signal
    });
    const result = await response.json();
    if (!response.ok) throw Error(response.status === 404 ? "请重新启动复盘程序以启用局面分析。" : result.detail);
    if (cache.size >= 160) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }

  function select(square) {
    selected = square;
    options.classList.add("hidden");
    for (const tile of board.children) {
      const name = tile.dataset.square;
      tile.classList.toggle("picked", name === selected);
      tile.classList.toggle("legal", !!selected && Object.keys(position.moves).some(u => u.startsWith(selected + name)));
    }
  }

  function showLines(data) {
    lines.replaceChildren();
    status.textContent = data.end || (current().split(" ")[1] === "w" ? "白方走" : "黑方走");
    for (const line of data.lines) {
      const row = document.createElement("button");
      const score = document.createElement("strong");
      score.textContent = line.score;
      row.append(score, document.createTextNode(line.san.join("  ")));
      row.onclick = () => play(line.uci[0]);
      lines.append(row);
    }
    if (inBranch() && data.lines.length) setEval(data.lines[0]);
    if (data.end) {
      const whiteLost = current().split(" ")[1] === "w";
      const draw = data.end === "和棋";
      setEval({ score: draw ? "½" : (whiteLost ? "-M0" : "M0"), win: draw ? 50 : (whiteLost ? 0 : 100) });
    }
  }

  function refresh() {
    request?.abort();
    clearTimeout(timer);
    request = new AbortController();
    const signal = request.signal;
    const fen = current();
    clearPointer();
    position = null;
    selected = "";
    options.classList.add("hidden");
    note.textContent = "";
    byId("branch").classList.toggle("hidden", !inBranch());
    byId("explore").textContent = inBranch() ? "结束推演" : "自由推演";
    byId("branchText").textContent = history.slice(1).map(step => step.san).join("  ") || "点选或拖动棋子";
    byId("branchText").scrollLeft = byId("branchText").scrollWidth;
    byId("undoBranch").disabled = history.length < 2;
    area.classList.toggle("studying", inBranch());
    query(fen, false, signal).then(result => {
      if (signal.aborted) return;
      position = result;
      const attacked = Object.entries(result.threats || {});
      if (threats) {
        for (const [name, sources] of attacked) {
          const tile = board.querySelector('[data-square="' + name + '"]');
          tile.classList.add("attacked");
          tile.title = "受到 " + sources.join("、") + " 攻击";
        }
      }
      const side = fen.split(" ")[1] === "w" ? "白方" : "黑方";
      note.textContent = result.end || (threats ? side + "受攻：" + (attacked.map(([name]) => name).join("、") || "无") : "");
    }).catch(error => { if (!signal.aborted) note.textContent = error.message; });
    if (pane !== "analysis") return;
    lines.replaceChildren();
    status.textContent = "正在分析当前局面…";
    timer = setTimeout(async () => {
      try {
        const data = await query(fen, true, signal);
        if (!signal.aborted) showLines(data);
      } catch (error) {
        if (!signal.aborted) status.textContent = error.message;
      }
    }, 160);
  }

  function reset() {
    history.length = 0;
    clearPointer();
  }
  function leave() {
    reset();
    resetPreview();
    switchPane("overview");
  }
  function begin() {
    stop();
    if (!inBranch()) history.push({ fen: current() });
  }
  function play(uci) {
    const move = position?.moves[uci];
    if (!move) return;
    begin();
    history.push({ ...move, uci });
    switchPane("analysis");
    animate(uci, move.san);
  }
  function undo() {
    if (history.length < 2) return;
    const move = history.pop();
    redraw();
    animate(move.uci, move.san, true);
  }
  byId("explore").onclick = () => {
    if (inBranch()) return leave();
    begin();
    switchPane("analysis");
  };
  byId("undoBranch").onclick = undo;
  byId("leaveBranch").onclick = leave;
  byId("threats").onclick = () => {
    threats = !threats;
    byId("threats").setAttribute("aria-pressed", threats);
    byId("threats").textContent = threats ? "隐藏威胁" : "显示威胁";
    redraw();
  };

  function attempt(target) {
    const choices = Object.keys(position.moves).filter(u => u.startsWith(selected + target));
    if (choices.length === 1) return play(choices[0]);
    if (choices.length > 1) {
      options.replaceChildren();
      for (const uci of choices) {
        const button = document.createElement("button");
        button.className = "ctrl-btn";
        button.textContent = "升变为" + ({q:"后", r:"车", b:"象", n:"马"})[uci[4]];
        button.onclick = () => play(uci);
        options.append(button);
      }
      options.classList.remove("hidden");
    } else select("");
  }

  function clearPointer() {
    pointer?.ghost?.remove();
    if (pointer?.piece) pointer.piece.style.visibility = "";
    pointer = null;
  }
  board.onpointerdown = event => {
    if (!position || event.button !== 0 || !event.isPrimary) return;
    const tile = event.target.closest(".square");
    const name = tile?.dataset.square;
    if (!name) return;
    stop();
    const movable = Object.keys(position.moves).some(u => u.startsWith(name));
    if (!movable && !selected) return;
    event.preventDefault();
    const deselect = name === selected;
    if (movable) select(name);
    pointer = { x: event.clientX, y: event.clientY, name, movable, deselect, piece: tile.querySelector("img") };
    board.setPointerCapture(event.pointerId);
  };
  board.onpointermove = event => {
    if (!pointer?.movable || !pointer.piece || !event.isPrimary) return;
    if (!pointer.ghost) {
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5) return;
      const ghost = pointer.piece.cloneNode();
      ghost.className = "drag-piece";
      ghost.style.width = pointer.piece.offsetWidth + "px";
      area.append(ghost);
      pointer.ghost = ghost;
      pointer.piece.style.visibility = "hidden";
    }
    pointer.ghost.style.left = event.clientX + "px";
    pointer.ghost.style.top = event.clientY + "px";
  };
  board.onpointerup = event => {
    if (!pointer || !event.isPrimary) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("#chessboard .square")?.dataset.square;
    const { name, ghost, movable, deselect } = pointer;
    clearPointer();
    if (!position || !target) return;
    if (ghost || !movable || target !== name) attempt(target);
    else if (deselect && target === name) select("");
  };
  board.onpointercancel = clearPointer;
  return { refresh, current, reset, inBranch, leave, undo, animate, toggleImport,
    last: () => history.at(-1), coach: () => switchPane("coach"), overview: () => switchPane("overview") };
}
