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
// 1. YOUR FIREBASE CONFIG (UNCHANGED)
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
// 2. SOUND ENGINE & HAPTICS
// ==========================================
let soundEnabled = localStorage.getItem("wg_sound") !== "off";
let audioCtx = null;

function playTone(freq, duration = 0.1, type = "sine", vol = 0.08) {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {}
}

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

const sfx = {
  drop: () => { playTone(320, 0.07, "triangle"); vibrate(15); },
  winWord: () => {
    playTone(523, 0.12);
    setTimeout(() => playTone(659, 0.12), 90);
    setTimeout(() => playTone(784, 0.2), 180);
    vibrate([20, 40, 20]);
  },
  combo: () => {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.14), i * 70));
    vibrate([30, 30, 50]);
  },
  miss: () => { playTone(160, 0.22, "sawtooth", 0.05); vibrate(60); }
};

// ==========================================
// 3. LOCAL STATS
// ==========================================
function loadStats() {
  try {
    return JSON.parse(localStorage.getItem("wg_stats") || '{"wins":0,"best":0,"longest":""}');
  } catch {
    return { wins: 0, best: 0, longest: "" };
  }
}

function saveStats(stats) {
  localStorage.setItem("wg_stats", JSON.stringify(stats));
  renderStats();
}

function renderStats() {
  const s = loadStats();
  document.getElementById("stat-wins").textContent = s.wins;
  document.getElementById("stat-best").textContent = s.best;
  document.getElementById("stat-longest").textContent = s.longest || "-";
}

// ==========================================
// 4. STATE & DOM ELEMENTS
// ==========================================
const state = {
  playerId: null,
  playerName: localStorage.getItem("wg_playerName") || "",
  roomCode: null,
  roomRef: null,
  selectedCell: null,
  roomData: null,
  isSubmitting: false,
  isSolo: false,
  powerupMode: null, // "block" | "swap" | null
  timerInterval: null,
  lastReactionSeen: 0,
  lastTurnKey: ""
};

const els = {
  lobbyScreen: document.getElementById("lobby-screen"),
  gameScreen: document.getElementById("game-screen"),
  playerName: document.getElementById("player-name"),
  gridRows: document.getElementById("grid-rows"),
  gridCols: document.getElementById("grid-cols"),
  gameMode: document.getElementById("game-mode"),
  turnTimer: document.getElementById("turn-timer"),
  roomTheme: document.getElementById("room-theme"),
  createBtn: document.getElementById("create-room-btn"),
  dailyBtn: document.getElementById("daily-challenge-btn"),
  roomCodeInput: document.getElementById("room-code-input"),
  joinBtn: document.getElementById("join-room-btn"),
  lobbyError: document.getElementById("lobby-error"),
  displayRoomCode: document.getElementById("display-room-code"),
  copyCodeBtn: document.getElementById("copy-code-btn"),
  leaveBtn: document.getElementById("leave-room-btn"),
  themeBadge: document.getElementById("theme-badge"),
  turnBanner: document.getElementById("turn-banner"),
  timerBadge: document.getElementById("timer-badge"),
  scoreboard: document.getElementById("scoreboard"),
  statusBar: document.getElementById("status-bar"),
  blockBtn: document.getElementById("powerup-block-btn"),
  swapBtn: document.getElementById("powerup-swap-btn"),
  blockCount: document.getElementById("block-count"),
  swapCount: document.getElementById("swap-count"),
  emojiBar: document.getElementById("emoji-bar"),
  reactionsLayer: document.getElementById("reactions-layer"),
  board: document.getElementById("game-board"),
  letterBar: document.getElementById("letter-bar"),
  letterBarLabel: document.getElementById("letter-bar-label"),
  selectedCellLabel: document.getElementById("selected-cell-label"),
  letterInput: document.getElementById("letter-input"),
  confirmLetterBtn: document.getElementById("confirm-letter-btn"),
  cancelLetterBtn: document.getElementById("cancel-letter-btn"),
  wordHistory: document.getElementById("word-history"),
  gameOverPanel: document.getElementById("game-over-panel"),
  winnerText: document.getElementById("winner-text"),
  awardsList: document.getElementById("awards-list"),
  restartBtn: document.getElementById("restart-btn"),
  defModal: document.getElementById("def-modal"),
  defWord: document.getElementById("def-word"),
  defBody: document.getElementById("def-body"),
  closeDefBtn: document.getElementById("close-def-btn"),
  soundLobby: document.getElementById("sound-toggle-lobby"),
  soundGame: document.getElementById("sound-toggle-game")
};

els.playerName.value = state.playerName;
els.createBtn.disabled = true;
els.joinBtn.disabled = true;
renderStats();

function syncSoundIcons() {
  const icon = soundEnabled ? "🔊" : "🔇";
  els.soundLobby.textContent = icon;
  els.soundGame.textContent = icon;
}
syncSoundIcons();
[els.soundLobby, els.soundGame].forEach((btn) => {
  btn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    localStorage.setItem("wg_sound", soundEnabled ? "on" : "off");
    syncSoundIcons();
  });
});

// ==========================================
// 5. ANONYMOUS AUTHENTICATION (UNCHANGED)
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
// 6. HELPERS
// ==========================================
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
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
    for (let c = 0; c < cols; c++) grid[`${r}_${c}`] = "";
  }
  return grid;
}

function generateBonusMap(rows, cols, seeded = false) {
  const map = {};
  const total = rows * cols;
  const count = Math.max(3, Math.floor(total * 0.14));
  const types = ["2W", "3L", "MYS"];
  let seed = Number(new Date().toISOString().slice(0, 10).replace(/-/g, ""));
  const rand = () => {
    if (!seeded) return Math.random();
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < 200) {
    guard++;
    const r = Math.floor(rand() * rows);
    const c = Math.floor(rand() * cols);
    const key = `${r}_${c}`;
    if (!map[key]) {
      map[key] = types[placed % types.length];
      placed++;
    }
  }
  return map;
}

async function fetchWordDef(word) {
  if (word.length < 3) return null;
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`);
    if (!res.ok) return null;
    const json = await res.json();
    const def = json?.[0]?.meanings?.[0]?.definitions?.[0]?.definition || "Valid English word.";
    return def;
  } catch {
    return null;
  }
}

function getWordsAtCell(grid, rows, cols, r, c) {
  const getChar = (row, col) => {
    const v = grid[`${row}_${col}`] || "";
    return v === "#" ? "" : v;
  };
  const candidates = [];

  // Horizontal
  let startC = c;
  while (startC > 0 && getChar(r, startC - 1)) startC--;
  let endC = c;
  while (endC < cols - 1 && getChar(r, endC + 1)) endC++;
  if (endC - startC + 1 >= 3) {
    let word = "";
    for (let col = startC; col <= endC; col++) word += getChar(r, col);
    candidates.push(word);
  }

  // Vertical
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

function hasAdjacentLetter(grid, rows, cols, r, c) {
  const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
  return dirs.some(([dr, dc]) => {
    const nr = r + dr, nc = c + dc;
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) return false;
    const v = grid[`${nr}_${nc}`];
    return v && v !== "#";
  });
}

function scoreForWordLength(len) {
  if (len === 3) return 3;
  if (len === 4) return 6;
  if (len === 5) return 10;
  return len * 2;
}

function spawnEmoji(emoji) {
  const el = document.createElement("div");
  el.className = "float-emoji";
  el.textContent = emoji;
  el.style.left = `${15 + Math.random() * 70}%`;
  els.reactionsLayer.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// ==========================================
// 7. ROOM CREATION, JOINING & DAILY SOLO
// ==========================================
els.createBtn.addEventListener("click", async () => {
  const name = els.playerName.value.trim();
  const rows = Math.max(4, Math.min(12, parseInt(els.gridRows.value, 10) || 6));
  const cols = Math.max(4, Math.min(12, parseInt(els.gridCols.value, 10) || 6));
  const mode = els.gameMode.value;
  const turnTimerSec = parseInt(els.turnTimer.value, 10) || 0;
  const theme = els.roomTheme.value.trim();

  if (!name) return showError("Please enter your name.");
  await ensureAnonymousAuth();

  localStorage.setItem("wg_playerName", name);
  state.playerName = name;
  state.isSolo = false;

  const code = generateRoomCode();
  const roomData = {
    rows,
    cols,
    mode,
    theme,
    turnTimerSec,
    roundEndsAt: mode === "speed" ? Date.now() + 120000 : null,
    turnStartedAt: Date.now(),
    grid: makeEmptyGrid(rows, cols),
    bonusMap: generateBonusMap(rows, cols, false),
    players: {
      [state.playerId]: {
        name,
        score: 0,
        streak: 0,
        misses: 0,
        combos: 0,
        longestWord: "",
        blocksLeft: 1,
        swapsLeft: 1,
        joinedAt: Date.now()
      }
    },
    turnOrder: [state.playerId],
    currentTurnIndex: 0,
    lastMove: null,
    history: [],
    statusMessage: `${name} created a ${rows}×${cols} ${mode === "speed" ? "Speed" : "Classic"} room!`,
    filledCount: 0,
    gameOver: false,
    reaction: null
  };

  try {
    await set(ref(db, `rooms/${code}`), roomData);
    joinRoomListener(code);
  } catch (err) {
    showError("Firebase error: Check your database rules and config.");
    console.error(err);
  }
});

els.dailyBtn.addEventListener("click", () => {
  const name = els.playerName.value.trim() || "Solo Player";
  localStorage.setItem("wg_playerName", name);
  state.playerName = name;
  state.isSolo = true;
  state.playerId = state.playerId || "solo";
  state.roomCode = "DAILY";
  els.displayRoomCode.textContent = "DAILY";

  const rows = 6, cols = 6;
  state.roomData = {
    rows,
    cols,
    mode: "classic",
    theme: "Daily Challenge",
    turnTimerSec: 0,
    grid: makeEmptyGrid(rows, cols),
    bonusMap: generateBonusMap(rows, cols, true),
    players: {
      [state.playerId]: {
        name, score: 0, streak: 0, misses: 0, combos: 0, longestWord: "", blocksLeft: 1, swapsLeft: 1
      }
    },
    turnOrder: [state.playerId],
    currentTurnIndex: 0,
    lastMove: null,
    history: [],
    statusMessage: "Solo Daily Challenge: same bonus grid for everyone today!",
    filledCount: 0,
    gameOver: false
  };
  showError("");
  switchScreen(els.gameScreen);
  renderGame();
});

els.joinBtn.addEventListener("click", async () => {
  const name = els.playerName.value.trim();
  const code = els.roomCodeInput.value.trim().toUpperCase();

  if (!name) return showError("Please enter your name.");
  if (!code) return showError("Please enter a room code.");
  await ensureAnonymousAuth();

  localStorage.setItem("wg_playerName", name);
  state.playerName = name;
  state.isSolo = false;

  try {
    const snapshot = await get(ref(db, `rooms/${code}`));
    if (!snapshot.exists()) return showError("Room not found.");

    const data = snapshot.val();
    const updates = {};
    if (!data.players?.[state.playerId]) {
      updates[`players/${state.playerId}`] = {
        name,
        score: 0,
        streak: 0,
        misses: 0,
        combos: 0,
        longestWord: "",
        blocksLeft: 1,
        swapsLeft: 1,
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
    const nextData = snapshot.val();
    if (nextData.reaction && nextData.reaction.ts > state.lastReactionSeen) {
      state.lastReactionSeen = nextData.reaction.ts;
      spawnEmoji(nextData.reaction.emoji);
    }
    state.roomData = nextData;
    renderGame();
  });
}

function leaveRoom() {
  if (state.roomRef) off(state.roomRef);
  clearInterval(state.timerInterval);
  state.roomRef = null;
  state.roomCode = null;
  state.selectedCell = null;
  state.powerupMode = null;
  state.isSolo = false;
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
// 8. TIMER MANAGEMENT
// ==========================================
function updateTimerLoop() {
  clearInterval(state.timerInterval);
  const data = state.roomData;
  if (!data || data.gameOver) {
    els.timerBadge.classList.add("hidden");
    return;
  }

  const isSpeed = data.mode === "speed";
  const hasTurnTimer = !isSpeed && data.turnTimerSec > 0;
  if (!isSpeed && !hasTurnTimer) {
    els.timerBadge.classList.add("hidden");
    return;
  }

  els.timerBadge.classList.remove("hidden");
  const tick = () => {
    const now = Date.now();
    let remaining = 0;
    if (isSpeed) {
      remaining = Math.max(0, Math.ceil((data.roundEndsAt - now) / 1000));
      if (remaining === 0 && !data.gameOver && !state.isSolo && state.roomRef) {
        update(state.roomRef, { gameOver: true, statusMessage: "Time's up! Speed Round finished." });
        clearInterval(state.timerInterval);
      }
    } else {
      remaining = Math.max(0, Math.ceil((data.turnStartedAt + data.turnTimerSec * 1000 - now) / 1000));
      const currentPid = data.turnOrder[data.currentTurnIndex % data.turnOrder.length];
      if (remaining === 0 && currentPid === state.playerId && !state.isSubmitting && state.roomRef) {
        update(state.roomRef, {
          currentTurnIndex: (data.currentTurnIndex + 1) % data.turnOrder.length,
          turnStartedAt: Date.now(),
          statusMessage: `${state.playerName} ran out of time! Turn skipped.`
        });
      }
    }
    els.timerBadge.textContent = `${remaining}s`;
    els.timerBadge.classList.toggle("urgent", remaining <= 5);
  };
  tick();
  state.timerInterval = setInterval(tick, 1000);
}

// ==========================================
// 9. POWER-UPS & REACTIONS
// ==========================================
els.blockBtn.addEventListener("click", () => {
  state.powerupMode = state.powerupMode === "block" ? null : "block";
  state.selectedCell = null;
  els.letterBar.classList.add("hidden");
  renderGame();
});

els.swapBtn.addEventListener("click", () => {
  state.powerupMode = state.powerupMode === "swap" ? null : "swap";
  state.selectedCell = null;
  els.letterBar.classList.add("hidden");
  renderGame();
});

els.emojiBar.querySelectorAll(".emoji-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const emoji = btn.dataset.emoji;
    if (state.isSolo || !state.roomRef) {
      spawnEmoji(emoji);
    } else {
      update(state.roomRef, { reaction: { emoji, ts: Date.now() } });
    }
  });
});

// ==========================================
// 10. RENDERING
// ==========================================
function renderGame() {
  const data = state.roomData;
  if (!data) return;

  const turnOrder = data.turnOrder || [];
  const currentPlayerId = turnOrder[data.currentTurnIndex % turnOrder.length];
  const isSpeed = data.mode === "speed";
  const isMyTurn = (isSpeed || currentPlayerId === state.playerId) && !data.gameOver;
  const currentPlayerName = data.players?.[currentPlayerId]?.name || "Player";
  const me = data.players?.[state.playerId] || { blocksLeft: 0, swapsLeft: 0 };

  // Theme badge
  if (data.theme) {
    els.themeBadge.textContent = `Theme: ${data.theme} (2× bonus if matching)`;
    els.themeBadge.classList.remove("hidden");
  } else {
    els.themeBadge.classList.add("hidden");
  }

  // Turn banner
  if (data.gameOver) {
    els.turnBanner.textContent = "Game Over!";
    els.turnBanner.classList.remove("waiting");
  } else if (isSpeed) {
    els.turnBanner.textContent = "Speed Round! Play anywhere!";
    els.turnBanner.classList.remove("waiting");
  } else if (isMyTurn) {
    els.turnBanner.textContent = state.powerupMode === "block"
      ? "Tap an empty tile to LOCK 🔒"
      : state.powerupMode === "swap"
      ? "Tap a filled letter to SWAP 🔄"
      : "Your Turn! Pick an empty tile.";
    els.turnBanner.classList.remove("waiting");
  } else {
    els.turnBanner.textContent = `${currentPlayerName}'s turn...`;
    els.turnBanner.classList.add("waiting");
  }

  // Power-ups state
  els.blockCount.textContent = me.blocksLeft ?? 0;
  els.swapCount.textContent = me.swapsLeft ?? 0;
  els.blockBtn.disabled = !isMyTurn || (me.blocksLeft ?? 0) <= 0;
  els.swapBtn.disabled = !isMyTurn || (me.swapsLeft ?? 0) <= 0;
  els.blockBtn.classList.toggle("active", state.powerupMode === "block");
  els.swapBtn.classList.toggle("active", state.powerupMode === "swap");

  // Scoreboard
  els.scoreboard.innerHTML = "";
  turnOrder.forEach((pid) => {
    const p = data.players?.[pid];
    if (!p) return;
    const chip = document.createElement("div");
    chip.className = "player-chip";
    if (!isSpeed && pid === currentPlayerId && !data.gameOver) chip.classList.add("active-turn");
    const streakTxt = p.streak >= 2 ? ` 🔥${p.streak}` : "";
    chip.innerHTML = `<span>${p.name}${pid === state.playerId ? " (You)" : ""}${streakTxt}</span><span class="score">${p.score} pts</span>`;
    els.scoreboard.appendChild(chip);
  });

  els.statusBar.textContent = data.statusMessage || "";

  // Grid
  els.board.style.gridTemplateColumns = `repeat(${data.cols}, minmax(28px, 1fr))`;
  els.board.innerHTML = "";

  for (let r = 0; r < data.rows; r++) {
    for (let c = 0; c < data.cols; c++) {
      const key = `${r}_${c}`;
      const val = data.grid?.[key] || "";
      const bonus = data.bonusMap?.[key] || "";
      const cell = document.createElement("div");
      cell.className = "cell";

      if (val === "#") {
        cell.classList.add("blocked");
        cell.textContent = "🔒";
      } else if (val) {
        cell.textContent = val;
        cell.classList.add("filled");
        if (state.powerupMode === "swap" && isMyTurn) cell.classList.add("swappable");
        if (data.lastMove && data.lastMove.r === r && data.lastMove.c === c) cell.classList.add("last-move");
      } else {
        if (bonus === "2W") {
          cell.classList.add("bonus-2w");
          cell.innerHTML = `<span class="bonus-tag">2×W</span>`;
        } else if (bonus === "3L") {
          cell.classList.add("bonus-3l");
          cell.innerHTML = `<span class="bonus-tag">3×L</span>`;
        } else if (bonus === "MYS") {
          cell.classList.add("bonus-mys");
          cell.innerHTML = `<span class="bonus-tag">?</span>`;
        }
        if (state.selectedCell && state.selectedCell.r === r && state.selectedCell.c === c) {
          cell.classList.add("selected");
        }
      }

      cell.addEventListener("click", async () => {
        if (!isMyTurn || state.isSubmitting || val === "#") return;

        // Block power-up
        if (state.powerupMode === "block") {
          if (val) return;
          sfx.drop();
          const updates = {
            [`grid/${key}`]: "#",
            [`players/${state.playerId}/blocksLeft`]: (me.blocksLeft || 1) - 1,
            filledCount: (data.filledCount || 0) + 1,
            statusMessage: `${state.playerName} locked cell (${r + 1}, ${c + 1})! 🔒`
          };
          state.powerupMode = null;
          if (state.isSolo) {
            data.grid[key] = "#";
            me.blocksLeft = Math.max(0, (me.blocksLeft || 1) - 1);
            data.filledCount = (data.filledCount || 0) + 1;
            data.statusMessage = updates.statusMessage;
            renderGame();
          } else {
            await update(state.roomRef, updates);
          }
          return;
        }

        // Swap power-up
        if (state.powerupMode === "swap") {
          if (!val) return;
          state.selectedCell = { r, c, isSwap: true };
          els.letterBarLabel.innerHTML = `Swap <strong id="selected-cell-label">(${r + 1},${c + 1})</strong>:`;
          els.letterInput.value = "";
          els.letterBar.classList.remove("hidden");
          els.letterInput.focus();
          renderGame();
          return;
        }

        if (val) return;
        state.selectedCell = { r, c, isSwap: false };
        els.letterBarLabel.innerHTML = `Cell <strong id="selected-cell-label">(${r + 1},${c + 1})</strong>:`;
        els.letterInput.value = "";
        els.letterBar.classList.remove("hidden");
        els.letterInput.focus();
        renderGame();
      });

      els.board.appendChild(cell);
    }
  }

  // Word History
  const hist = data.history || [];
  if (hist.length === 0) {
    els.wordHistory.innerHTML = `<div class="muted">No words formed yet.</div>`;
  } else {
    els.wordHistory.innerHTML = "";
    [...hist].reverse().forEach((item) => {
      const pill = document.createElement("button");
      pill.className = "word-pill";
      pill.textContent = `${item.word} +${item.pts} (${item.by})`;
      pill.addEventListener("click", async () => {
        els.defWord.textContent = item.word;
        els.defBody.textContent = "Loading definition...";
        els.defModal.classList.remove("hidden");
        const def = await fetchWordDef(item.word);
        els.defBody.textContent = def || "Definition unavailable right now.";
      });
      els.wordHistory.appendChild(pill);
    });
  }

  if (!isMyTurn) {
    state.selectedCell = null;
    els.letterBar.classList.add("hidden");
  }

  // Game Over & Awards
  if (data.gameOver) {
    const list = turnOrder.map((pid) => ({ pid, ...data.players[pid] })).filter((p) => p.name);
    list.sort((a, b) => b.score - a.score);
    const winner = list[0];
    els.winnerText.textContent = winner ? `Winner: ${winner.name} (${winner.score} pts)!` : "Game Over!";

    // Save local stats once
    const s = loadStats();
    const myData = data.players?.[state.playerId];
    if (myData && myData.score > s.best) s.best = myData.score;
    if (myData?.longestWord && myData.longestWord.length > s.longest.length) s.longest = myData.longestWord;
    if (winner && winner.pid === state.playerId && !state.statsCounted) {
      s.wins += 1;
      state.statsCounted = true;
    }
    saveStats(s);

    // Fun end-of-game titles
    const longest = [...list].sort((a, b) => (b.longestWord?.length || 0) - (a.longestWord?.length || 0))[0];
    const comboKing = [...list].sort((a, b) => (b.combos || 0) - (a.combos || 0))[0];
    const dumper = [...list].sort((a, b) => (b.misses || 0) - (a.misses || 0))[0];

    els.awardsList.innerHTML = "";
    if (longest?.longestWord) els.awardsList.innerHTML += `<div>🧠 <strong>Dictionary Brain:</strong> ${longest.name} (${longest.longestWord})</div>`;
    if (comboKing?.combos > 0) els.awardsList.innerHTML += `<div>⚡ <strong>Combo King:</strong> ${comboKing.name} (${comboKing.combos} combos)</div>`;
    if (dumper?.misses > 0) els.awardsList.innerHTML += `<div>🎲 <strong>Letter Dumper:</strong> ${dumper.name} (${dumper.misses} misses)</div>`;

    els.gameOverPanel.classList.remove("hidden");
  } else {
    state.statsCounted = false;
    els.gameOverPanel.classList.add("hidden");
  }

  updateTimerLoop();
}

els.closeDefBtn.addEventListener("click", () => els.defModal.classList.add("hidden"));
els.defModal.addEventListener("click", (e) => {
  if (e.target === els.defModal) els.defModal.classList.add("hidden");
});

// ==========================================
// 11. SUBMITTING A LETTER
// ==========================================
els.cancelLetterBtn.addEventListener("click", () => {
  state.selectedCell = null;
  state.powerupMode = null;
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
  sfx.drop();
  els.statusBar.textContent = "Checking words...";

  const { r, c, isSwap } = state.selectedCell;
  const key = `${r}_${c}`;
  const data = state.roomData;
  const me = data.players[state.playerId];
  const nextGrid = { ...(data.grid || {}), [key]: letter };

  const candidates = getWordsAtCell(nextGrid, data.rows, data.cols, r, c);
  const validWords = [];

  for (const word of candidates) {
    const def = await fetchWordDef(word);
    if (def) validWords.push(word);
  }

  let pointsEarned = 0;
  let bonusNote = "";
  let isCombo = validWords.length >= 2;
  const bonusType = data.bonusMap?.[key] || "";

  if (validWords.length > 0) {
    pointsEarned = validWords.reduce((sum, w) => sum + scoreForWordLength(w.length), 0);

    // Bonus tile
    if (bonusType === "2W") {
      pointsEarned *= 2;
      bonusNote = " [2×W!]";
    } else if (bonusType === "3L") {
      pointsEarned += 2;
      bonusNote = " [3×L +2!]";
    } else if (bonusType === "MYS") {
      if (Math.random() > 0.35) {
        pointsEarned *= 2;
        bonusNote = " [Mystery: 2×!]";
      } else {
        pointsEarned += 3;
        bonusNote = " [Mystery: +3!]";
      }
    }

    // Streak & Combo
    const newStreak = (me.streak || 0) + 1;
    if (newStreak >= 2) {
      pointsEarned += 2;
      bonusNote += ` [Streak +2!]`;
    }
    if (isCombo) {
      pointsEarned += 4;
      bonusNote += ` [COMBO +4!]`;
      sfx.combo();
    } else {
      sfx.winWord();
    }
  } else {
    // +1 build-up point if adjacent to another tile
    if (hasAdjacentLetter(data.grid || {}, data.rows, data.cols, r, c)) {
      pointsEarned = 1;
      bonusNote = " (build-up +1)";
    } else {
      sfx.miss();
    }
  }

  const longestWord = validWords.reduce(
    (best, w) => (w.length > best.length ? w : best),
    me.longestWord || ""
  );
  const newFilledCount = isSwap ? (data.filledCount || 0) : (data.filledCount || 0) + 1;
  const isGameOver = newFilledCount >= data.rows * data.cols;
  const nextTurnIndex = data.mode === "speed"
    ? data.currentTurnIndex
    : (data.currentTurnIndex + 1) % data.turnOrder.length;

  const moveMsg = validWords.length > 0
    ? `${state.playerName} played '${letter}' → ${validWords.join(", ")} (+${pointsEarned} pts)${bonusNote}`
    : `${state.playerName} played '${letter}' — no word${bonusNote}`;

  const newHistory = [
    ...(data.history || []),
    ...validWords.map((w) => ({ word: w, pts: scoreForWordLength(w.length), by: state.playerName }))
  ];

  const updatedPlayer = {
    ...me,
    score: (me.score || 0) + pointsEarned,
    streak: validWords.length > 0 ? (me.streak || 0) + 1 : 0,
    misses: validWords.length === 0 ? (me.misses || 0) + 1 : (me.misses || 0),
    combos: isCombo ? (me.combos || 0) + 1 : (me.combos || 0),
    longestWord,
    swapsLeft: isSwap ? Math.max(0, (me.swapsLeft || 1) - 1) : (me.swapsLeft ?? 1)
  };

  try {
    if (state.isSolo) {
      data.grid[key] = letter;
      data.players[state.playerId] = updatedPlayer;
      data.lastMove = { r, c, letter };
      data.filledCount = newFilledCount;
      data.statusMessage = moveMsg;
      data.history = newHistory;
      data.gameOver = isGameOver;
      renderGame();
    } else {
      await update(state.roomRef, {
        [`grid/${key}`]: letter,
        [`players/${state.playerId}`]: updatedPlayer,
        lastMove: { r, c, letter },
        filledCount: newFilledCount,
        currentTurnIndex: nextTurnIndex,
        turnStartedAt: Date.now(),
        history: newHistory,
        statusMessage: moveMsg,
        gameOver: isGameOver
      });
    }
  } finally {
    state.isSubmitting = false;
    state.selectedCell = null;
    state.powerupMode = null;
    els.letterBar.classList.add("hidden");
  }
});

// Restart game
els.restartBtn.addEventListener("click", async () => {
  if (!state.roomData) return;
  const rows = state.roomData.rows;
  const cols = state.roomData.cols;
  if (state.isSolo) {
    state.roomData.grid = makeEmptyGrid(rows, cols);
    state.roomData.filledCount = 0;
    state.roomData.lastMove = null;
    state.roomData.history = [];
    state.roomData.gameOver = false;
    state.roomData.players[state.playerId] = {
      ...state.roomData.players[state.playerId],
      score: 0, streak: 0, misses: 0, combos: 0, longestWord: "", blocksLeft: 1, swapsLeft: 1
    };
    state.roomData.statusMessage = "Daily Challenge restarted!";
    renderGame();
    return;
  }

  const updates = {
    grid: makeEmptyGrid(rows, cols),
    bonusMap: generateBonusMap(rows, cols, false),
    filledCount: 0,
    lastMove: null,
    history: [],
    currentTurnIndex: 0,
    turnStartedAt: Date.now(),
    roundEndsAt: state.roomData.mode === "speed" ? Date.now() + 120000 : null,
    gameOver: false,
    statusMessage: "New game started!"
  };
  Object.keys(state.roomData.players || {}).forEach((pid) => {
    updates[`players/${pid}/score`] = 0;
    updates[`players/${pid}/streak`] = 0;
    updates[`players/${pid}/misses`] = 0;
    updates[`players/${pid}/combos`] = 0;
    updates[`players/${pid}/longestWord`] = "";
    updates[`players/${pid}/blocksLeft`] = 1;
    updates[`players/${pid}/swapsLeft`] = 1;
  });
  await update(state.roomRef, updates);
});
