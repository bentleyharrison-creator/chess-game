const boardEl = document.getElementById("board");
const moveListEl = document.getElementById("moveList");
const statusEl = document.getElementById("gameStatus");
const toastEl = document.getElementById("toast");

const glyph = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};
const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
let board, turn, selected, legalMoves, lastMove, history, captured, flipped, gameOver, whiteTime, blackTime, timer;
let enPassant = null;
let undoStates = [];

function setup() {
  board = Array(64).fill(null);
  const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
  for (let i = 0; i < 8; i++) {
    board[i] = { t: back[i], c: "b", moved: false };
    board[8 + i] = { t: "p", c: "b", moved: false };
    board[48 + i] = { t: "p", c: "w", moved: false };
    board[56 + i] = { t: back[i], c: "w", moved: false };
  }
  turn = "w";
  selected = null;
  legalMoves = [];
  lastMove = null;
  history = [];
  captured = { w: [], b: [] };
  flipped = false;
  gameOver = false;
  enPassant = null;
  undoStates = [];
  whiteTime = 600;
  blackTime = 600;
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  render();
  renderHistory();
  statusEl.textContent = "Your turn";
  document.getElementById("clockWhite").classList.add("active-clock");
  document.getElementById("clockBlack").classList.remove("active-clock");
}

function rc(index) { return [Math.floor(index / 8), index % 8]; }
function index(r, c) { return r * 8 + c; }
function inBoard(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
function enemy(color) { return color === "w" ? "b" : "w"; }
function cloneBoard(source = board) { return source.map(p => p ? { ...p } : null); }

function render() {
  boardEl.innerHTML = "";
  const kingInCheck = findKing(turn) !== -1 && isAttacked(findKing(turn), enemy(turn));
  for (let displayRow = 0; displayRow < 8; displayRow++) {
    for (let displayCol = 0; displayCol < 8; displayCol++) {
      const r = flipped ? 7 - displayRow : displayRow;
      const c = flipped ? 7 - displayCol : displayCol;
      const i = index(r, c);
      const square = document.createElement("button");
      square.className = `square ${(r + c) % 2 ? "dark" : "light"}`;
      square.dataset.index = i;
      const piece = board[i];
      square.setAttribute("aria-label", `${String.fromCharCode(97 + c)}${8 - r}${piece ? ` ${piece.c === "w" ? "white" : "black"} ${piece.t === "n" ? "knight" : ({ k: "king", q: "queen", r: "rook", b: "bishop", p: "pawn" }[piece.t])}` : " empty square"}`);
      if (selected === i) square.classList.add("selected");
      if (lastMove && (lastMove.from === i || lastMove.to === i)) square.classList.add(lastMove.from === i ? "last-from" : "last-to");
      if (kingInCheck && board[i]?.t === "k" && board[i].c === turn) square.classList.add("check");
      const move = legalMoves.find(m => m.to === i);
      if (move) square.classList.add(board[i] || move.enPassant ? "capture" : "move-dot");
      if (!flipped ? c === 0 : c === 7) {
        const rank = document.createElement("span");
        rank.className = "coord rank";
        rank.textContent = 8 - r;
        square.appendChild(rank);
      }
      if (!flipped ? r === 7 : r === 0) {
        const file = document.createElement("span");
        file.className = "coord file";
        file.textContent = String.fromCharCode(97 + c);
        square.appendChild(file);
      }
      if (board[i]) {
        const piece = document.createElement("span");
        piece.className = `piece ${board[i].c === "w" ? "white" : "black"}`;
        piece.textContent = glyph[board[i].c][board[i].t];
        square.appendChild(piece);
      }
      square.addEventListener("click", () => onSquareClick(i));
      boardEl.appendChild(square);
    }
  }
  renderCaptured();
}

function onSquareClick(i) {
  if (gameOver || turn !== "w") return;
  if (selected !== null) {
    const move = legalMoves.find(m => m.to === i);
    if (move) {
      makeMove(move);
      selected = null;
      legalMoves = [];
      render();
      if (!gameOver) {
        statusEl.textContent = "Thinking...";
        setTimeout(playBot, 420);
      }
      return;
    }
  }
  selected = board[i]?.c === "w" ? i : null;
  legalMoves = selected !== null ? getLegalMoves(selected) : [];
  render();
}

function pseudoMoves(from) {
  const p = board[from];
  if (!p) return [];
  const [r, c] = rc(from);
  const moves = [];
  const add = (to, extra = {}) => moves.push({ from, to, ...extra });
  const directions = (dirs) => {
    for (const [dr, dc] of dirs) {
      let rr = r + dr, cc = c + dc;
      while (inBoard(rr, cc)) {
        const to = index(rr, cc);
        if (!board[to]) {
          add(to);
        } else {
          if (board[to].c !== p.c) add(to, { capture: true });
          break;
        }
        rr += dr; cc += dc;
      }
    }
  };
  if (p.t === "p") {
    const dir = p.c === "w" ? -1 : 1;
    const start = p.c === "w" ? 6 : 1;
    const one = r + dir;
    if (inBoard(one, c) && !board[index(one, c)]) {
      add(index(one, c), { promotion: one === 0 || one === 7 });
      const two = r + dir * 2;
      if (r === start && !board[index(two, c)]) add(index(two, c), { double: true });
    }
    for (const dc of [-1, 1]) {
      const cc = c + dc, rr = r + dir;
      if (!inBoard(rr, cc)) continue;
      const to = index(rr, cc);
      if (board[to]?.c === enemy(p.c)) add(to, { capture: true, promotion: rr === 0 || rr === 7 });
      if (enPassant && enPassant === to) add(to, { capture: true, enPassant: true });
    }
  } else if (p.t === "n") {
    for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
      const rr = r + dr, cc = c + dc;
      if (!inBoard(rr, cc)) continue;
      const to = index(rr, cc);
      if (!board[to] || board[to].c !== p.c) add(to, { capture: !!board[to] });
    }
  } else if (p.t === "b") {
    directions([[-1,-1],[-1,1],[1,-1],[1,1]]);
  } else if (p.t === "r") {
    directions([[-1,0],[1,0],[0,-1],[0,1]]);
  } else if (p.t === "q") {
    directions([[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]);
  } else if (p.t === "k") {
    for (const dr of [-1,0,1]) for (const dc of [-1,0,1]) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (!inBoard(rr, cc)) continue;
      const to = index(rr, cc);
      if (!board[to] || board[to].c !== p.c) add(to, { capture: !!board[to] });
    }
    if (!p.moved && !isAttacked(from, enemy(p.c))) {
      const rank = p.c === "w" ? 7 : 0;
      const rightRook = board[index(rank, 7)];
      if (rightRook?.t === "r" && rightRook.c === p.c && !rightRook.moved &&
          !board[index(rank, 5)] && !board[index(rank, 6)] &&
          !isAttacked(index(rank, 5), enemy(p.c)) && !isAttacked(index(rank, 6), enemy(p.c))) {
        add(index(rank, 6), { castle: "k" });
      }
      const leftRook = board[index(rank, 0)];
      if (leftRook?.t === "r" && leftRook.c === p.c && !leftRook.moved &&
          !board[index(rank, 1)] && !board[index(rank, 2)] && !board[index(rank, 3)] &&
          !isAttacked(index(rank, 3), enemy(p.c)) && !isAttacked(index(rank, 2), enemy(p.c))) {
        add(index(rank, 2), { castle: "q" });
      }
    }
  }
  return moves;
}

function getLegalMoves(from) {
  const piece = board[from];
  if (!piece) return [];
  const original = cloneBoard();
  const result = pseudoMoves(from).filter(move => {
    const test = cloneBoard(original);
    applyMoveToBoard(test, move, true);
    board = test;
    const king = findKing(piece.c);
    const safe = king !== -1 && !isAttacked(king, enemy(piece.c));
    board = cloneBoard(original);
    return safe;
  });
  board = original;
  return result;
}

function applyMoveToBoard(target, move, preview = false) {
  const p = target[move.from];
  if (!p) return;
  const capturedPiece = move.enPassant ? target[index(rc(move.to)[0] - (p.c === "w" ? -1 : 1), rc(move.to)[1])] : target[move.to];
  if (move.enPassant) {
    const [tr, tc] = rc(move.to);
    target[index(p.c === "w" ? tr + 1 : tr - 1, tc)] = null;
  }
  target[move.to] = { ...p, moved: true };
  target[move.from] = null;
  if (move.promotion) target[move.to].t = "q";
  if (move.castle) {
    const [r] = rc(move.to);
    if (move.castle === "k") {
      target[index(r, 5)] = { ...target[index(r, 7)], moved: true };
      target[index(r, 7)] = null;
    } else {
      target[index(r, 3)] = { ...target[index(r, 0)], moved: true };
      target[index(r, 0)] = null;
    }
  }
}

function findKing(color) {
  return board.findIndex(p => p?.t === "k" && p.c === color);
}

function isAttacked(square, byColor) {
  const [r, c] = rc(square);
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p || p.c !== byColor) continue;
    if (p.t === "p") {
      const dir = p.c === "w" ? -1 : 1;
      const [pr, pc] = rc(i);
      if (r === pr + dir && (c === pc - 1 || c === pc + 1)) return true;
    } else if (p.t === "n") {
      const [pr, pc] = rc(i);
      if (Math.abs(r - pr) * Math.abs(c - pc) === 2) return true;
    } else if (p.t === "k") {
      const [pr, pc] = rc(i);
      if (Math.max(Math.abs(r - pr), Math.abs(c - pc)) === 1) return true;
    } else {
      const [pr, pc] = rc(i);
      const dr = r - pr, dc = c - pc;
      let aligned = false;
      if (p.t === "b" && Math.abs(dr) === Math.abs(dc)) aligned = true;
      if (p.t === "r" && (dr === 0 || dc === 0)) aligned = true;
      if (p.t === "q" && (dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc))) aligned = true;
      if (aligned) {
        const sr = dr === 0 ? 0 : Math.sign(dr), sc = dc === 0 ? 0 : Math.sign(dc);
        let rr = pr + sr, cc = pc + sc;
        let clear = true;
        while (rr !== r || cc !== c) {
          if (board[index(rr, cc)]) { clear = false; break; }
          rr += sr; cc += sc;
        }
        if (clear) return true;
      }
    }
  }
  return false;
}

function makeMove(move) {
  undoStates.push({
    board: cloneBoard(),
    turn,
    history: history.map(h => ({ ...h, move: { ...h.move } })),
    captured: { w: [...captured.w], b: [...captured.b] },
    enPassant,
    lastMove: lastMove ? { ...lastMove } : null
  });
  const piece = board[move.from];
  const capturedPiece = move.enPassant ? board[index(rc(move.to)[0] + (piece.c === "w" ? 1 : -1), rc(move.to)[1])] : board[move.to];
  if (capturedPiece) captured[piece.c].push(capturedPiece.t);
  if (move.enPassant) {
    const [tr, tc] = rc(move.to);
    board[index(piece.c === "w" ? tr + 1 : tr - 1, tc)] = null;
  }
  board[move.to] = { ...piece, moved: true };
  board[move.from] = null;
  if (move.promotion) board[move.to].t = "q";
  if (move.castle) {
    const [r] = rc(move.to);
    if (move.castle === "k") {
      board[index(r, 5)] = { ...board[index(r, 7)], moved: true };
      board[index(r, 7)] = null;
    } else {
      board[index(r, 3)] = { ...board[index(r, 0)], moved: true };
      board[index(r, 0)] = null;
    }
  }
  enPassant = move.double ? index((rc(move.from)[0] + rc(move.to)[0]) / 2, rc(move.to)[1]) : null;
  lastMove = { from: move.from, to: move.to };
  history.push({ move, piece: piece.t, color: piece.c, captured: capturedPiece?.t, castle: move.castle, promotion: move.promotion });
  turn = enemy(turn);
  renderHistory();
  updateClock();
  checkGameState();
}

function allLegalMoves(color) {
  const moves = [];
  const original = cloneBoard();
  for (let i = 0; i < 64; i++) {
    if (board[i]?.c !== color) continue;
    board = cloneBoard(original);
    const pseudo = pseudoMoves(i);
    for (const move of pseudo) {
      const test = cloneBoard(board);
      applyMoveToBoard(test, move, true);
      board = test;
      const king = findKing(color);
      if (king !== -1 && !isAttacked(king, enemy(color))) moves.push(move);
      board = cloneBoard(original);
    }
  }
  board = original;
  return moves;
}

function checkGameState() {
  const moves = allLegalMoves(turn);
  const king = findKing(turn);
  const inCheck = king !== -1 && isAttacked(king, enemy(turn));
  if (!moves.length) {
    gameOver = true;
    clearInterval(timer);
    if (inCheck) {
      const winner = turn === "w" ? "Black" : "White";
      statusEl.textContent = `Checkmate — ${winner} wins`;
      showToast(`${winner} wins by checkmate`);
    } else {
      statusEl.textContent = "Draw by stalemate";
      showToast("Draw by stalemate");
    }
  } else if (inCheck) {
    statusEl.textContent = turn === "w" ? "You are in check" : "Chess Master is in check";
  } else {
    statusEl.textContent = turn === "w" ? "Your turn" : "Chess Master is thinking...";
  }
  render();
}

function playBot() {
  if (gameOver || turn !== "b") return;
  const moves = allLegalMoves("b");
  if (!moves.length) { checkGameState(); return; }
  let best = null, bestScore = -Infinity;
  for (const move of moves) {
    let score = Math.random() * 1.5;
    if (move.capture) score += value[board[move.to]?.t] || 2;
    if (move.promotion) score += 8;
    const [r] = rc(move.to);
    if (board[move.from]?.t === "p") score += (7 - r) * 0.12;
    if (move.castle) score += 1;
    if (score > bestScore) { bestScore = score; best = move; }
  }
  makeMove(best);
  if (!gameOver) statusEl.textContent = "Your turn";
  render();
}

function renderHistory() {
  if (!history.length) {
    moveListEl.innerHTML = '<div class="opening-message">New 10 min game</div>';
    return;
  }
  moveListEl.innerHTML = "";
  for (let i = 0; i < history.length; i += 2) {
    const row = document.createElement("div");
    row.className = "move-row";
    const w = history[i], b = history[i + 1];
    row.innerHTML = `<span class="move-number">${i / 2 + 1}.</span>
      <span class="move-cell ${i === history.length - 1 ? "latest" : ""}">${notation(w)}</span>
      <span class="move-cell ${i + 1 === history.length - 1 ? "latest" : ""}">${b ? notation(b) : ""}</span>`;
    moveListEl.appendChild(row);
  }
  moveListEl.scrollTop = moveListEl.scrollHeight;
}

function notation(h) {
  if (h.castle) return h.castle === "k" ? "O-O" : "O-O-O";
  const file = String.fromCharCode(97 + rc(h.move.to)[1]);
  const rank = 8 - rc(h.move.to)[0];
  if (h.piece === "p") {
    const captureFile = h.captured ? String.fromCharCode(97 + rc(h.move.from)[1]) : "";
    return `${captureFile}${h.captured ? "x" : ""}${file}${rank}${h.promotion ? "=Q" : ""}`;
  }
  return `${h.piece.toUpperCase()}${h.captured ? "x" : ""}${file}${rank}`;
}

function renderCaptured() {
  const order = { q: 0, r: 1, b: 2, n: 3, p: 4 };
  const whiteCaptured = captured.w.sort((a,b) => order[a]-order[b]).map(t => glyph.b[t]).join("");
  const blackCaptured = captured.b.sort((a,b) => order[a]-order[b]).map(t => glyph.w[t]).join("");
  document.getElementById("capturedBlack").textContent = whiteCaptured;
  document.getElementById("capturedWhite").textContent = blackCaptured;
}

function tick() {
  if (gameOver) return;
  if (turn === "w") whiteTime--; else blackTime--;
  updateClock();
  if (whiteTime <= 0 || blackTime <= 0) {
    gameOver = true;
    clearInterval(timer);
    const winner = whiteTime <= 0 ? "Black" : "White";
    statusEl.textContent = `Timeout — ${winner} wins`;
    showToast(`${winner} wins on time`);
  }
}

function updateClock() {
  document.getElementById("clockWhite").textContent = formatTime(whiteTime);
  document.getElementById("clockBlack").textContent = formatTime(blackTime);
  document.getElementById("clockWhite").classList.toggle("active-clock", turn === "w");
  document.getElementById("clockBlack").classList.toggle("active-clock", turn === "b");
}
function formatTime(seconds) {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const s = Math.max(0, seconds) % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function undoMove() {
  if (!undoStates.length) {
    showToast("No move to undo");
    return;
  }
  let state = undoStates.pop();
  if (turn === "w" && undoStates.length) state = undoStates.pop();
  board = cloneBoard(state.board);
  turn = state.turn;
  history = state.history;
  captured = state.captured;
  enPassant = state.enPassant;
  lastMove = state.lastMove;
  gameOver = false;
  selected = null;
  legalMoves = [];
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  render();
  renderHistory();
  updateClock();
  statusEl.textContent = "Your turn";
  showToast("Move undone");
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toastEl.classList.remove("show"), 1800);
}

document.getElementById("flipButton").addEventListener("click", () => { flipped = !flipped; render(); });
document.getElementById("newButton").addEventListener("click", setup);
document.getElementById("resignButton").addEventListener("click", () => {
  if (gameOver) return;
  gameOver = true;
  clearInterval(timer);
  statusEl.textContent = "You resigned — Black wins";
  showToast("You resigned");
});
document.getElementById("undoButton").addEventListener("click", undoMove);
document.getElementById("hintButton").addEventListener("click", () => {
  if (turn !== "w" || gameOver) return;
  const moves = allLegalMoves("w");
  if (!moves.length) return;
  const move = moves.find(m => m.capture) || moves[0];
  selected = move.from;
  legalMoves = [move];
  render();
  showToast("Try this move");
});

setup();
