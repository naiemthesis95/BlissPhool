// @ts-nocheck
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  onValue,
  off
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// ==========================================
// 1. YOUR FIREBASE CONFIG
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyBL-NmuayBffK6FdIE5IuRk9F3UXj_aqvI",
  authDomain: "newgamewords-1939f.firebaseapp.com",
  projectId: "newgamewords-1939f",
  storageBucket: "newgamewords-1939f.firebasestorage.app",
  messagingSenderId: "901006883905",
  appId: "1:901006883905:web:3097261322b48a71d35ac0"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

// ==========================================
// 2. STATE & DOM ELEMENTS
// ==========================================
const state = {
  playerId: null,
  playerName: localStorage.getItem("wg_playerName") || "",
  roomCode: null,
  roomRef: null,
  selectedCell: null, // { r, c }
  roomData: null,
  isSubmitting: false
};

const els = {
  lobbyScreen: document.getElementById("lobby-screen"),
  gameScreen: document.getElementById("game-screen"),
  playerName: document.getElementById("player-name"),
  gridRows: document.getElementById("grid-rows"),
  gridCols: document.getElementById("grid-cols"),
  createBtn: document.getElementById("create-room-btn"),
  roomCodeInput: document.getElementById("room-code-input"),
  joinBtn: document.getElementById("join-room-btn"),
  lobbyError: document.getElementById("lobby-error"),
  displayRoomCode: document.getElementById("display-room-code"),
  copyCodeBtn: document.getElementById("copy-code-btn"),
  leaveBtn: document.getElementById("leave-room-btn"),
  turnBanner: document.getElementById("turn-banner"),
  scoreboard: document.getElementById("scoreboard"),
  statusBar: document.getElementById("status-bar"),
  board: document.getElementById("game-board"),
  letterBar: document.getElementById("letter-bar"),
  selectedCellLabel: document.getElementById("selected-cell-label"),
  letterInput: document.getElementById("letter-input"),
  confirmLetterBtn: document.getElementById("confirm-letter-btn"),
  cancelLetterBtn: document.getElementById("cancel-letter-btn"),
  gameOverPanel: document.getElementById("game-over-panel"),
  winnerText: document.getElementById("winner-text"),
  restartBtn: document.getElementById("restart-btn")
};

els.playerName.value = state.playerName;
els.createBtn.disabled = true;
els.joinBtn.disabled = true;

// ==========================================
// 3. ANONYMOUS AUTHENTICATION
// ==========================================
let authReadyPromise = null;

function ensureAnonymousAuth() {
  if (auth.currentUser) {
    state.playerId = auth.currentUser.uid;
    return Promise.resolve(auth.currentUser);
  }
  if (!authReadyPromise) {
    authReadyPromise = new Promise((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(auth, async (user) => {
        if (user) {
          state.playerId = user.uid;
          els.createBtn.disabled = false;
          els.joinBtn.disabled = false;
          unsubscribe();
          resolve(user);
        } else {
          try {
            const cred = await signInAnonymously(auth);
            state.playerId = cred.user.uid;
            els.createBtn.disabled = false;
            els.joinBtn.disabled = false;
            unsubscribe();
            resolve(cred.user);
          } catch (err) {
            unsubscribe();
            reject(err);
          }
        }
      });
    });
  }
  return authReadyPromise;
}

ensureAnonymousAuth().catch((err) => {
  console.error("Anonymous auth failed:", err);
  showError("Could not start anonymous session. Check Firebase Auth settings.");
});

// ==========================================
// 4. HELPERS
// ==========================================
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function showError(msg) {
  els.lobbyError.textContent = msg;
}

function switchScreen(screen) {
  els.lobbyScreen.classList.remove("active");
  els.gameScreen.classList.remove("active");
  screen.classList.add("active");
}

function makeEmptyGrid(rows, cols) {
  const grid = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      grid[`${r}_${c}`] = "";
    }
  }
  return grid;
}

async function isValidWord(word) {
  if (word.length < 3) return false;
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`
    );
    return res.ok;
  } catch {
    return false;
  }
}

function getWordsAtCell(grid, rows, cols, r, c) {
  const getChar = (row, col) => grid[`${row}_${col}`] || "";
  const candidates = [];

  // Horizontal scan
  let startC = c;
  while (startC > 0 && getChar(r, startC - 1)) startC--;
  let endC = c;
  while (endC < cols - 1 && getChar(r, endC + 1)) endC++;
  if (endC - startC + 1 >= 3) {
    let word = "";
    for (let col = startC; col <= endC; col++) word += getChar(r, col);
    candidates.push(word);
  }

  // Vertical scan
  let startR = r;
  while (startR > 0 && getChar(startR - 1, c)) startR--;
  let endR = r;
  while (endR < rows - 1 && getChar(endR + 1, c)) endR++;
  if (endR - startR + 1 >= 3) {
    let word = "";
    for (let row = startR; row <= endR; row++) word += getChar(row, c);
    candidates.push(word);
  }

  return candidates;
}

// ==========================================
// 5. ROOM CREATION & JOINING
// ==========================================
els.createBtn.addEventListener("click", async () => {
  const name = els.playerName.value.trim();
  const rows = Math.max(3, Math.min(12, parseInt(els.gridRows.value, 10) || 6));
  const cols = Math.max(3, Math.min(12, parseInt(els.gridCols.value, 10) || 6));

  if (!name) return showError("Please enter your name.");
  await ensureAnonymousAuth();

  localStorage.setItem("wg_playerName", name);
  state.playerName = name;

  const code = generateRoomCode();
  const roomData = {
    rows,
    cols,
    grid: makeEmptyGrid(rows, cols),
    players: {
      [state.playerId]: {
        name,
        score: 0,
        joinedAt: Date.now()
      }
    },
    turnOrder: [state.playerId],
    currentTurnIndex: 0,
    lastMove: null,
    statusMessage: `${name} created a ${rows}×${cols} room. Waiting for players...`,
    filledCount: 0,
    gameOver: false
  };

  try {
    await set(ref(db, `rooms/${code}`), roomData);
    joinRoomListener(code);
  } catch (err) {
    showError("Firebase error: Check your database rules and config.");
    console.error(err);
  }
});

els.joinBtn.addEventListener("click", async () => {
  const name = els.playerName.value.trim();
  const code = els.roomCodeInput.value.trim().toUpperCase();

  if (!name) return showError("Please enter your name.");
  if (!code) return showError("Please enter a room code.");
  await ensureAnonymousAuth();

  localStorage.setItem("wg_playerName", name);
  state.playerName = name;

  try {
    const snapshot = await get(ref(db, `rooms/${code}`));
    if (!snapshot.exists()) return showError("Room not found.");

    const data = snapshot.val();
    const updates = {};
    if (!data.players?.[state.playerId]) {
      updates[`players/${state.playerId}`] = {
        name,
        score: 0,
        joinedAt: Date.now()
      };
      const order = data.turnOrder ? [...data.turnOrder] : [];
      if (!order.includes(state.playerId)) order.push(state.playerId);
      updates["turnOrder"] = order;
      updates["statusMessage"] = `${name} joined the room!`;
      await update(ref(db, `rooms/${code}`), updates);
    }

    joinRoomListener(code);
  } catch (err) {
    showError("Could not join room.");
    console.error(err);
  }
});

function joinRoomListener(code) {
  state.roomCode = code;
  state.roomRef = ref(db, `rooms/${code}`);
  els.displayRoomCode.textContent = code;
  showError("");
  switchScreen(els.gameScreen);

  onValue(state.roomRef, (snapshot) => {
    if (!snapshot.exists()) {
      alert("Room was closed.");
      leaveRoom();
      return;
    }
    state.roomData = snapshot.val();
    renderGame();
  });
}

function leaveRoom() {
  if (state.roomRef) off(state.roomRef);
  state.roomRef = null;
  state.roomCode = null;
  state.selectedCell = null;
  els.letterBar.classList.add("hidden");
  switchScreen(els.lobbyScreen);
}

els.leaveBtn.addEventListener("click", leaveRoom);
els.copyCodeBtn.addEventListener("click", () => {
  navigator.clipboard.writeText(state.roomCode);
  els.copyCodeBtn.textContent = "✅";
  setTimeout(() => (els.copyCodeBtn.textContent = "📋"), 1200);
});

// ==========================================
// 6. RENDERING
// ==========================================
function renderGame() {
  const data = state.roomData;
  if (!data) return;

  const turnOrder = data.turnOrder || [];
  const currentPlayerId = turnOrder[data.currentTurnIndex % turnOrder.length];
  const isMyTurn = currentPlayerId === state.playerId && !data.gameOver;
  const currentPlayerName = data.players?.[currentPlayerId]?.name || "Player";

  if (data.gameOver) {
    els.turnBanner.textContent = "Game Over!";
    els.turnBanner.classList.remove("waiting");
  } else if (isMyTurn) {
    els.turnBanner.textContent = "Your Turn! Pick an empty tile.";
    els.turnBanner.classList.remove("waiting");
  } else {
    els.turnBanner.textContent = `${currentPlayerName}'s turn...`;
    els.turnBanner.classList.add("waiting");
  }

  els.scoreboard.innerHTML = "";
  turnOrder.forEach((pid) => {
    const p = data.players?.[pid];
    if (!p) return;
    const chip = document.createElement("div");
    chip.className = "player-chip";
    if (pid === currentPlayerId && !data.gameOver) chip.classList.add("active-turn");
    chip.innerHTML = `<span>${p.name}${pid === state.playerId ? " (You)" : ""}</span><span class="score">${p.score} pts</span>`;
    els.scoreboard.appendChild(chip);
  });

  els.statusBar.textContent = data.statusMessage || "";

  els.board.style.gridTemplateColumns = `repeat(${data.cols}, minmax(28px, 1fr))`;
  els.board.innerHTML = "";

  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const key = `${r}_${c}`;
      const val = data.grid?.[key] || "";
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.textContent = val;

      if (val) {
        cell.classList.add("filled");
        if (data.lastMove && data.lastMove.r === r && data.lastMove.c === c) {
          cell.classList.add("last-move");
        }
      } else if (
        state.selectedCell &&
        state.selectedCell.r === r &&
        state.selectedCell.c === c
      ) {
        cell.classList.add("selected");
      }

      cell.addEventListener("click", () => {
        if (!isMyTurn || val || state.isSubmitting) return;
        state.selectedCell = { r, c };
        els.selectedCellLabel.textContent = `(${r + 1}, ${c + 1})`;
        els.letterInput.value = "";
        els.letterBar.classList.remove("hidden");
        els.letterInput.focus();
        renderGame();
      });

      els.board.appendChild(cell);
    }
  }

  if (!isMyTurn) {
    state.selectedCell = null;
    els.letterBar.classList.add("hidden");
  }

  if (data.gameOver) {
    const sorted = turnOrder
      .map((pid) => data.players[pid])
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
    const winner = sorted[0];
    els.winnerText.textContent = winner
      ? `Winner: ${winner.name} (${winner.score} pts)!`
      : "Game Over!";
    els.gameOverPanel.classList.remove("hidden");
  } else {
    els.gameOverPanel.classList.add("hidden");
  }
}

// ==========================================
// 7. SUBMITTING A LETTER
// ==========================================
els.cancelLetterBtn.addEventListener("click", () => {
  state.selectedCell = null;
  els.letterBar.classList.add("hidden");
  renderGame();
});

els.letterInput.addEventListener("keyup", (e) => {
  if (e.key === "Enter") els.confirmLetterBtn.click();
});

els.confirmLetterBtn.addEventListener("click", async () => {
  if (!state.selectedCell || !state.roomData || state.isSubmitting) return;

  const letter = els.letterInput.value.trim().toUpperCase();
  if (!/^[A-Z]$/.test(letter)) {
    els.statusBar.textContent = "Please enter a single letter (A–Z).";
    return;
  }

  state.isSubmitting = true;
  els.statusBar.textContent = "Checking words...";

  const { r, c } = state.selectedCell;
  const data = state.roomData;
  const nextGrid = { ...(data.grid || {}), [`${r}_${c}`]: letter };

  const candidates = getWordsAtCell(nextGrid, data.rows, data.cols, r, c);
  const validWords = [];

  for (const word of candidates) {
    if (await isValidWord(word)) validWords.push(word);
  }

  const pointsEarned = validWords.reduce((sum, w) => sum + w.length, 0);
  const currentScore = data.players[state.playerId]?.score || 0;
  const newFilledCount = (data.filledCount || 0) + 1;
  const totalCells = data.rows * data.cols;
  const isGameOver = newFilledCount >= totalCells;
  const nextTurnIndex = (data.currentTurnIndex + 1) % data.turnOrder.length;

  const moveMsg =
    pointsEarned > 0
      ? `${state.playerName} placed '${letter}' and formed: ${validWords.join(", ")} (+${pointsEarned} pts)`
      : `${state.playerName} placed '${letter}' — no valid word (0 pts)`;

  try {
    await update(state.roomRef, {
      [`grid/${r}_${c}`]: letter,
      [`players/${state.playerId}/score`]: currentScore + pointsEarned,
      lastMove: { r, c, letter },
      filledCount: newFilledCount,
      currentTurnIndex: nextTurnIndex,
      statusMessage: moveMsg,
      gameOver: isGameOver
    });
  } finally {
    state.isSubmitting = false;
    state.selectedCell = null;
    els.letterBar.classList.add("hidden");
  }
});

// Restart game in same room
els.restartBtn.addEventListener("click", async () => {
  if (!state.roomData) return;
  const updates = {
    grid: makeEmptyGrid(state.roomData.rows, state.roomData.cols),
    filledCount: 0,
    lastMove: null,
    currentTurnIndex: 0,
    gameOver: false,
    statusMessage: "New game started!"
  };
  Object.keys(state.roomData.players || {}).forEach((pid) => {
    updates[`players/${pid}/score`] = 0;
  });
  await update(state.roomRef, updates);
});
