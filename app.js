/* 五子棋（中国规则/禁手）PWA - 工程可用版判定
 * 黑棋：禁手（长连/双三/双四）；黑棋必须正好五连胜
 * 白棋：无禁手；白棋五连及以上即胜
 */

const SIZE = 15;
const EMPTY = 0,
  BLACK = 1,
  WHITE = 2;

const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const msgEl = document.getElementById("msg");
const newBtn = document.getElementById("newBtn");
const undoBtn = document.getElementById("undoBtn");
const modeSel = document.getElementById("modeSel");

let mode = modeSel.value; // beginner | standard
let board = makeBoard();
let turn = BLACK;
let history = [];
let gameOver = false;
let lastMove = null;
let lastForbidden = null;

const margin = 18;
const cell = (canvas.width - margin * 2) / (SIZE - 1);

function makeBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
}

function setMessage(text, danger = false) {
  msgEl.textContent = text;
  msgEl.classList.toggle("danger", !!danger);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // grid
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  for (let i = 0; i < SIZE; i++) {
    const x = margin + i * cell;
    const y = margin + i * cell;
    // vertical
    ctx.beginPath();
    ctx.moveTo(x, margin);
    ctx.lineTo(x, canvas.height - margin);
    ctx.stroke();
    // horizontal
    ctx.beginPath();
    ctx.moveTo(margin, y);
    ctx.lineTo(canvas.width - margin, y);
    ctx.stroke();
  }

  // star points (approx)
  const stars = [3, 7, 11];
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  for (const r of stars) {
    for (const c of stars) {
      const x = margin + c * cell;
      const y = margin + r * cell;
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // pieces
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      const v = board[r][c];
      if (v === EMPTY) continue;
      const x = margin + c * cell;
      const y = margin + r * cell;

      // piece
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = v === BLACK ? "#151515" : "#f2f2f2";
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.stroke();

      // last move highlight
      if (lastMove && lastMove.r === r && lastMove.c === c) {
        ctx.beginPath();
        ctx.arc(x, y, cell * 0.18, 0, Math.PI * 2);
        ctx.fillStyle = v === BLACK ? "#ffcc00" : "#2b6cff";
        ctx.fill();
      }
    }
  }

  // forbidden highlight (optional)
  if (lastForbidden && lastForbidden.cells?.length) {
    ctx.strokeStyle = "#ff4d4f";
    ctx.lineWidth = 3;
    for (const p of lastForbidden.cells) {
      const x = margin + p.c * cell;
      const y = margin + p.r * cell;
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }
}

function coordFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (canvas.width / rect.width);
  const y = (e.clientY - rect.top) * (canvas.height / rect.height);

  const c = Math.round((x - margin) / cell);
  const r = Math.round((y - margin) / cell);

  if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
  const px = margin + c * cell;
  const py = margin + r * cell;
  const dist = Math.hypot(px - x, py - y);
  if (dist > cell * 0.52) return null;
  return { r, c };
}

function inBounds(r, c) {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

const DIRS = [
  [0, 1], // horiz
  [1, 0], // vert
  [1, 1], // diag \
  [1, -1], // diag /
];

function countInDir(r, c, dr, dc, color) {
  let k = 0;
  let rr = r + dr,
    cc = c + dc;
  while (inBounds(rr, cc) && board[rr][cc] === color) {
    k++;
    rr += dr;
    cc += dc;
  }
  return k;
}

function maxLineLenThrough(r, c, color) {
  // assumes board[r][c] == color already placed
  let best = 1;
  for (const [dr, dc] of DIRS) {
    const a = countInDir(r, c, dr, dc, color);
    const b = countInDir(r, c, -dr, -dc, color);
    best = Math.max(best, 1 + a + b);
  }
  return best;
}

function getLineString(r, c, dr, dc, span = 4) {
  // returns 2*span+1 chars around (r,c): 'B','W','E','X'(out)
  let s = "";
  for (let k = -span; k <= span; k++) {
    const rr = r + k * dr;
    const cc = c + k * dc;
    if (!inBounds(rr, cc)) {
      s += "X";
      continue;
    }
    const v = board[rr][cc];
    s += v === BLACK ? "B" : v === WHITE ? "W" : "E";
  }
  return s;
}

function checkWinAfterMove(r, c, color) {
  const len = maxLineLenThrough(r, c, color);
  if (color === BLACK) return len === 5; // 必须正好五连
  return len >= 5; // 白棋>=五连
}

/**
 * 下面的禁手判定：工程可用版
 * 1) 长连：黑棋落子形成 >=6 连
 * 2) 双四：本手同时形成 >=2 个“四”（冲四或活四）
 * 3) 双三：本手同时形成 >=2 个“活三”
 */
function isBlackForbidden(r, c) {
  // overline
  if (maxLineLenThrough(r, c, BLACK) >= 6) {
    return { type: "长连禁手", cells: [{ r, c }] };
  }

  let fours = 0;
  let threes = 0;

  for (const [dr, dc] of DIRS) {
    const line = getLineString(r, c, dr, dc, 4);
    // Normalize: focus around center index 4
    // Count "four" patterns (with one empty to make five): live four / rush four
    // Common patterns for black (B): EBBBBE, BBBBE, EBBBB, BBEBB, BBE BB, etc.
    // We'll count if there exists a 6-length window that matches a four threat.
    fours += countFourThreats(line);
    threes += countOpenThrees(line);
  }

  if (fours >= 2) return { type: "双四禁手", cells: [{ r, c }] };
  if (threes >= 2) return { type: "双三禁手", cells: [{ r, c }] };
  return null;
}

function countFourThreats(line) {
  // line length 9; center at 4 includes 'B'
  // We treat windows 6 or 7 to capture one-gap fours.
  // Only count once per direction for simplicity (max 1).
  const patterns = [
    "EBBBBE", // 活四
    "BBBBE", // 冲四（右侧空）
    "EBBBB", // 冲四（左侧空）
    "BBEBB", // 眠四（中间一空）
    "BEBBB",
    "BBBEB",
  ];
  // block by W or X; if window contains W, ignore that window
  for (let win = 0; win <= line.length - 6; win++) {
    const sub6 = line.slice(win, win + 6);
    if (sub6.includes("W") || sub6.includes("X")) continue;
    if (patterns.includes(sub6)) return 1;
  }
  // check 5-len rush patterns
  const patterns5 = ["BBBBE", "EBBBB"];
  for (let win = 0; win <= line.length - 5; win++) {
    const sub5 = line.slice(win, win + 5);
    if (sub5.includes("W") || sub5.includes("X")) continue;
    if (patterns5.includes(sub5)) return 1;
  }
  return 0;
}

function countOpenThrees(line) {
  // “活三”典型： EBBBE、EBBEBE、EBEBBE（可延伸成活四）
  // 我们用 5~6 窗口做近似识别，方向最多计 1。
  const patterns5 = ["EBBBE"]; // 最核心的活三
  const patterns6 = ["EBBEBE", "EBEBBE", "EEBBBE", "EBBBEE"]; // 常见变体（近似）
  for (let win = 0; win <= line.length - 6; win++) {
    const sub6 = line.slice(win, win + 6);
    if (sub6.includes("W") || sub6.includes("X")) continue;
    if (patterns6.includes(sub6)) return 1;
  }
  for (let win = 0; win <= line.length - 5; win++) {
    const sub5 = line.slice(win, win + 5);
    if (sub5.includes("W") || sub5.includes("X")) continue;
    if (patterns5.includes(sub5)) return 1;
  }
  return 0;
}

function place(r, c) {
  if (gameOver) return;
  if (board[r][c] !== EMPTY) return;

  lastForbidden = null;

  board[r][c] = turn;
  history.push({ r, c, color: turn });
  lastMove = { r, c };

  // forbidden only in standard mode and only for black
  if (mode === "standard" && turn === BLACK) {
    const forb = isBlackForbidden(r, c);
    if (forb) {
      gameOver = true;
      lastForbidden = forb;
      setMessage(`❌ 黑棋触发【${forb.type}】，按中国规则：黑棋判负。`, true);
      draw();
      return;
    }
  }

  // win check
  if (checkWinAfterMove(r, c, turn)) {
    gameOver = true;
    setMessage(`✅ ${turn === BLACK ? "黑棋" : "白棋"}获胜！`, false);
    draw();
    return;
  }

  // draw?
  if (history.length >= SIZE * SIZE) {
    gameOver = true;
    setMessage("平局：棋盘已满。", false);
    draw();
    return;
  }

  // switch
  turn = turn === BLACK ? WHITE : BLACK;
  setMessage(`轮到：${turn === BLACK ? "黑棋" : "白棋"} 落子`, false);
  draw();
}

function undo() {
  if (history.length === 0) return;
  if (gameOver) {
    gameOver = false;
    lastForbidden = null;
  }
  const last = history.pop();
  board[last.r][last.c] = EMPTY;

  // restore turn
  turn = last.color;

  lastMove = history.length
    ? { r: history[history.length - 1].r, c: history[history.length - 1].c }
    : null;
  setMessage(`已悔棋。轮到：${turn === BLACK ? "黑棋" : "白棋"} 落子`, false);
  draw();
}

function reset() {
  board = makeBoard();
  history = [];
  turn = BLACK;
  gameOver = false;
  lastMove = null;
  lastForbidden = null;
  setMessage(`新开一局。轮到：黑棋 落子`, false);
  draw();
}

canvas.addEventListener("click", (e) => {
  const p = coordFromEvent(e);
  if (!p) return;
  place(p.r, p.c);
});

newBtn.addEventListener("click", reset);
undoBtn.addEventListener("click", undo);
modeSel.addEventListener("change", () => {
  mode = modeSel.value;
  reset();
});

// PWA install prompt
let deferredPrompt = null;
const installBtn = document.getElementById("installBtn");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.style.display = "inline-block";
});

installBtn.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.style.display = "none";
});

// Service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

reset();
