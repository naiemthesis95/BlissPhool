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
// 1. FIREBASE CONFIG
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
  const winsEl = document.getElementById("stat-wins");
  const bestEl = document.getElementById("stat-best");
  const longestEl = document.getElementById("stat-longest");
  if (winsEl) winsEl.textContent = s.wins;
  if (bestEl) bestEl.textContent = s.best;
  if (longestEl) longestEl.textContent = s.longest || "-";
}

// ==========================================
// 4. STATE & DOM ELEMENTS
// ==========================================
const SUGGEST_BONUS_POINTS = 2;

const state = {
  playerId: null,
  playerName: localStorage.getItem("wg_playerName") || "",
  roomCode: null,
  roomRef: null,
  selectedCell: null,
  roomData: null,
  isSubmitting: false,
  isSolo: false,
  powerupMode: null,
  timerInterval: null,
  timerKey: "",
  lastReactionSeen: 0,
  statsCounted: false,
  lastMissedMove: null,
  boardSignature: "",
  chatSignature: ""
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
  pauseEmojiBtn: document.getElementById("pause-emoji-btn"),
  leaveBtn: document.getElementById("leave-room-btn"),
  themeBadge: document.getElementById("theme-badge"),
  turnBanner: document.getElementById("turn-banner"),
  timerBadge: document.getElementById("timer-badge"),
  scoreboard: document.getElementById("scoreboard"),
  statusBar: document.getElementById("status-bar"),
  blockBtn: document.getElementById("powerup-block-btn"),
  swapBtn: document.getElementById("powerup-swap-btn"),
  suggestBtn: document.getElementById("suggest-word-btn"),
  suggestionPanel: document.getElementById("suggestion-panel"),
  suggestionText: document.getElementById("suggestion-text"),
  approveSuggestionBtn: document.getElementById("approve-suggestion-btn"),
  rejectSuggestionBtn: document.getElementById("reject-suggestion-btn"),
  blockCount: document.getElementById("block-count"),
  swapCount: document.getElementById("swap-count"),
  emojiBar: document.getElementById("emoji-bar"),
  reactionsLayer: document.getElementById("reactions-layer"),
  board: document.getElementById("game-board"),
  letterBar: document.getElementById("letter-bar"),
  letterBarLabel: document.getElementById("letter-bar-label"),
  letterInput: document.getElementById("letter-input"),
  confirmLetterBtn: document.getElementById("confirm-letter-btn"),
  cancelLetterBtn: document.getElementById("cancel-letter-btn"),
  wordHistory: document.getElementById("word-history"),
  gameOverPanel: document.getElementById("game-over-panel"),
  winnerText: document.getElementById("winner-text"),
  awardsList: document.getElementById("awards-list"),
  restartBtn: document.getElementById("restart-btn"),
  chatMessages: document.getElementById("chat-messages"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  defModal: document.getElementById("def-modal"),
  defWord: document.getElementById("def-word"),
  defBody: document.getElementById("def-body"),
  closeDefBtn: document.getElementById("close-def-btn"),
  soundLobby: document.getElementById("sound-toggle-lobby"),
  soundGame: document.getElementById("sound-toggle-game")
};

if (els.playerName) els.playerName.value = state.playerName;
renderStats();

function syncSoundIcons() {
  const icon = soundEnabled ? "🔊" : "🔇";
  if (els.soundLobby) els.soundLobby.textContent = icon;
  if (els.soundGame) els.soundGame.textContent = icon;
}
syncSoundIcons();
[els.soundLobby, els.soundGame].forEach((btn) => {
  if (!btn) return;
  btn.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    localStorage.setItem("wg_sound", soundEnabled ? "on" : "off");
    syncSoundIcons();
  });
});

// ==========================================
// 5. ANONYMOUS AUTHENTICATION (RESILIENT)
// ==========================================
let authReadyPromise = null;

function setAuthButtonsEnabled(enabled) {
  if (els.createBtn) els.createBtn.disabled = !enabled;
  if (els.joinBtn) els.joinBtn.disabled = !enabled;
}

function showError(msg) {
  if (els.lobbyError) els.lobbyError.textContent = msg;
}

setAuthButtonsEnabled(false);

function ensureAnonymousAuth() {
  if (auth.currentUser) {
    state.playerId = auth.currentUser.uid;
    setAuthButtonsEnabled(true);
    return Promise.resolve(auth.currentUser);
  }
  if (authReadyPromise) return authReadyPromise;

  authReadyPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubscribe();
      authReadyPromise = null;
      reject(new Error("Auth timed out. Check Firebase Anonymous Auth & Authorized domains."));
    }, 10000);

    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        if (settled) return;
        if (user) {
          settled = true;
          clearTimeout(timeout);
          unsubscribe();
          state.playerId = user.uid;
          setAuthButtonsEnabled(true);
          resolve(user);
          return;
        }
        try {
          const cred = await signInAnonymously(auth);
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          unsubscribe();
          state.playerId = cred.user.uid;
          setAuthButtonsEnabled(true);
          resolve(cred.user);
        } catch (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          unsubscribe();
          authReadyPromise = null;
          reject(err);
        }
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        unsubscribe();
        authReadyPromise = null;
        reject(err);
      }
    );
  });

  return authReadyPromise;
}

showError("Connecting to Firebase...");
ensureAnonymousAuth()
  .then(() => showError(""))
  .catch((err) => {
    console.error("Anonymous auth failed:", err);
    setAuthButtonsEnabled(true);
    showError(err?.message || "Auth failed. Enable Anonymous sign-in in Firebase.");
  });

// ==========================================
// 6. FAST DICTIONARY + PERSISTENT CACHE
// ==========================================
const CORE_TWO_LETTER_DEFS = {
  AM: "First-person singular present of 'be'.",
  AN: "Indefinite article used before vowel sounds.",
  AS: "Used to refer to the function, character, or comparison.",
  AT: "Expressing location, time, or target.",
  BE: "Exist, live, or occur.",
  BY: "Identifying the agent, proximity, or means.",
  DO: "Perform, execute, or act.",
  GO: "Move from one place to another.",
  HE: "Male person or animal previously mentioned.",
  IF: "Introducing a condition or supposition.",
  IN: "Expressing inclusion within limits or space.",
  IS: "Third-person singular present of 'be'.",
  IT: "Thing previously mentioned or currently under discussion.",
  ME: "Objective case of 'I'.",
  MY: "Belonging to or associated with the speaker.",
  NO: "Negative response or denial.",
  OF: "Expressing relationship, belonging, or composition.",
  ON: "Physically in contact with and supported by a surface.",
  OR: "Used to link alternatives.",
  SO: "To such an extent; therefore.",
  TO: "Expressing motion toward or infinitive marker.",
  UP: "Toward a higher place or value.",
  US: "Objective case of 'we'.",
  WE: "Used by a speaker to refer to themselves and others."
};

const COMMON_WORDS = new Set([
  "CAT","DOG","BAT","RAT","HAT","MAT","SAT","FAT","CAR","BAR","JAR","TAR","EAR","FAR","WAR",
  "SUN","RUN","FUN","BUN","PAN","MAN","CAN","FAN","VAN","RAN","PEN","TEN","HEN","MEN","DEN",
  "BIG","DIG","FIG","PIG","WIG","SIT","HIT","BIT","FIT","PIT","LIT","HOT","POT","LOT","COT",
  "BOX","FOX","COX","MAP","TAP","CAP","LAP","NAP","GAP","CUP","PUP","BUS","TOP","HOP","POP",
  "BED","RED","LED","FED","WED","JOB","SOB","ROB","COB","AGE","ACE","ICE","OAK","OIL","OLD",
  "NEW","NOW","ONE","TWO","SIX","FLY","CRY","DRY","TRY","SKY","SHY","WHY","SEA","TEA","PEA",
  "BEE","SEE","LEE","FEE","EAT","ATE","EAR","EYE","AIR","ARM","ART","ASK","BAD","BAG","BAY",
  "BOY","TOY","JOY","KEY","LAY","PAY","SAY","WAY","DAY","MAY","PAD","SAD","MAD","DAD","LAD",
  "TREE","FREE","FLEE","KNEE","BOOK","LOOK","COOK","HOOK","GOOD","WOOD","FOOD","MOOD","ROOM",
  "TIME","LINE","MINE","FINE","PINE","WINE","FIRE","TIRE","WIRE","HIRE","GAME","NAME","CAME",
  "SAME","TAME","CAKE","MAKE","LAKE","TAKE","BAKE","HOPE","ROPE","COPE","NOPE","BOAT","COAT",
  "GOAT","ROAD","LOAD","TOAD","RAIN","PAIN","MAIN","GAIN","TAIL","MAIL","NAIL","SAIL","BEAR",
  "DEER","FEAR","NEAR","TEAR","WEAR","YEAR","BIRD","WORD","WORK","FORK","PARK","DARK","BARK",
  "MARK","STAR","WARM","FARM","HARM","CARD","HARD","YARD","HAND","LAND","SAND","BAND","SEND",
  "BEND","LEND","MEND","TEND","BEST","REST","WEST","TEST","NEST","PEST","FAST","LAST","PAST",
  "CAST","MAST","GOLD","COLD","HOLD","FOLD","SOLD","TOLD","BOLD","SHIP","CHIP","TRIP","SKIP",
  "SLIP","FLIP","GRIP","STOP","DROP","SHOP","PROP","PLOP","PLAY","STAY","GRAY","SPRAY",
  "PLAN","SCAN","SPAN","CLAN","SLAP","CLAP","TRAP","WRAP","SNAP","SWIM","SLIM","GRIM","TRIM"
]);

const wordCache = new Map();
try {
  const saved = JSON.parse(localStorage.getItem("wg_word_cache") || "[]");
  if (Array.isArray(saved)) saved.forEach(([k, v]) => wordCache.set(k, v));
} catch {}

function persistWordCache() {
  try {
    const entries = Array.from(wordCache.entries()).slice(-400);
    localStorage.setItem("wg_word_cache", JSON.stringify(entries));
  } catch {}
}

function fetchWithTimeout(url, ms = 1800) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(id));
}

async function checkWord(word) {
  const clean = (word || "").trim().toUpperCase();
  if (!/^[A-Z]{2,}$/.test(clean)) return { valid: false, def: "" };
  if (wordCache.has(clean)) return wordCache.get(clean);

  if (clean.length === 2 && Object.hasOwn(CORE_TWO_LETTER_DEFS, clean)) {
    const entry = { valid: true, def: CORE_TWO_LETTER_DEFS[clean] };
    wordCache.set(clean, entry);
    return entry;
  }

  try {
    const res = await fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${clean.toLowerCase()}`, 1800);
    if (res.ok) {
      const json = await res.json();
      const firstEntry = Array.isArray(json) ? json[0] : null;
      const def = firstEntry?.meanings?.[0]?.definitions?.[0]?.definition?.trim() || "";
      if (def) {
        const entry = { valid: true, def };
        wordCache.set(clean, entry);
        persistWordCache();
        return entry;
      }
    }
  } catch {}

  if (COMMON_WORDS.has(clean)) {
    const entry = { valid: true, def: "Common English word (offline fallback)." };
    wordCache.set(clean, entry);
    persistWordCache();
    return entry;
  }

  const fail = { valid: false, def: "" };
  wordCache.set(clean, fail);
  return fail;
}

// ==========================================
// 7. HELPERS & FULL-LINE WORD EXTRACTION
// ==========================================
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function switchScreen(screen) {
  els.lobbyScreen?.classList.remove("active");
  els.gameScreen?.classList.remove("active");
  screen?.classList.add("active");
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

function getUsedWordsSet(data) {
  const set = new Set();
  if (Array.isArray(data?.usedWords)) {
    data.usedWords.forEach((w) => {
      if (typeof w === "string" && w.trim()) set.add(w.trim().toUpperCase());
    });
  }
  if (Array.isArray(data?.history)) {
    data.history.forEach((item) => {
      if (item?.word) set.add(String(item.word).trim().toUpperCase());
    });
  }
  return set;
}

/**
 * Scans the entire row r (left-to-right) and entire column c (top-to-bottom),
 * splitting on empty cells or '#' blocks. Returns only 2+ letter words/substrings
 * where `placedLetter` is mandatory AND sits strictly at the start or end.
 */
function getWordsAtCell(grid, rows, cols, r, c, placedLetter) {
  const target = (placedLetter || "").toUpperCase();
  if (!/^[A-Z]$/.test(target)) return [];

  const getChar = (row, col) => {
    const v = grid[`${row}_${col}`] || "";
    return v === "#" ? "" : v.toUpperCase();
  };

  const candidates = [];
  const seen = new Set();

  const collectFromLine = (chars) => {
    const segments = [];
    let cur = "";
    for (const ch of chars) {
      if (ch) {
        cur += ch;
      } else if (cur.length >= 2) {
        segments.push(cur);
        cur = "";
      } else {
        cur = "";
      }
    }
    if (cur.length >= 2) segments.push(cur);

    for (const seg of segments) {
      for (let i = 0; i < seg.length; i++) {
        for (let len = 2; i + len <= seg.length; len++) {
          const sub = seg.slice(i, i + len);
          const startsOrEndsWithLetter = sub[0] === target || sub[sub.length - 1] === target;
          if (!startsOrEndsWithLetter) continue;
          if (!seen.has(sub)) {
            seen.add(sub);
            candidates.push(sub);
          }
        }
      }
    }
  };

  const rowChars = [];
  for (let col = 0; col < cols; col++) rowChars.push(getChar(r, col));
  collectFromLine(rowChars);

  const colChars = [];
  for (let row = 0; row < rows; row++) colChars.push(getChar(row, c));
  collectFromLine(colChars);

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
  if (len === 2) return 2;
  if (len === 3) return 3;
  if (len === 4) return 6;
  if (len === 5) return 10;
  return len * 2;
}

function spawnEmoji(emoji) {
  if (!els.reactionsLayer) return;
  const el = document.createElement("div");
  el.className = "float-emoji";
  el.textContent = emoji;
  el.style.left = `${15 + Math.random() * 70}%`;
  els.reactionsLayer.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function getActiveTurnOrder(data) {
  const players = data.players || {};
  const raw = Array.isArray(data.turnOrder) ? data.turnOrder : Object.keys(players);
  const filtered = raw.filter((pid) => Boolean(players[pid]));
  return filtered.length > 0 ? filtered : Object.keys(players);
}

// ==========================================
// 8. ROOM CREATION, JOINING & DAILY SOLO
// ==========================================
els.createBtn?.addEventListener("click", async () => {
  const name = els.playerName?.value.trim() || "";
  const rows = Math.max(4, Math.min(12, parseInt(els.gridRows?.value, 10) || 6));
  const cols = Math.max(4, Math.min(12, parseInt(els.gridCols?.value, 10) || 6));
  const mode = els.gameMode?.value || "classic";
  const turnTimerSec = parseInt(els.turnTimer?.value, 10) || 0;
  const theme = els.roomTheme?.value.trim() || "";

  if (!name) return showError("Please enter your name.");

  const prevText = els.createBtn.textContent;
  setAuthButtonsEnabled(false);
  els.createBtn.textContent = "Creating...";
  showError("");

  try {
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
      usedWords: [],
      chat: [],
      pendingSuggestion: null,
      paused: false,
      pausedRemainingMs: null,
      statusMessage: `${name} created a ${rows}×${cols} ${mode === "speed" ? "Speed" : "Classic"} room!`,
      filledCount: 0,
      gameOver: false,
      reaction: null
    };

    await set(ref(db, `rooms/${code}`), roomData);
    joinRoomListener(code);
  } catch (err) {
    console.error("Create room failed:", err);
    showError(err?.message || "Firebase error: Check Anonymous Auth, Authorized domains, and RTDB rules.");
  } finally {
    setAuthButtonsEnabled(true);
    els.createBtn.textContent = prevText;
  }
});

els.dailyBtn?.addEventListener("click", () => {
  const name = els.playerName?.value.trim() || "Solo Player";
  localStorage.setItem("wg_playerName", name);
  state.playerName = name;
  state.isSolo = true;
  state.playerId = state.playerId || "solo";
  state.roomCode = "DAILY";
  if (els.displayRoomCode) els.displayRoomCode.textContent = "DAILY";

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
    usedWords: [],
    chat: [],
    pendingSuggestion: null,
    paused: false,
    statusMessage: "Solo Daily Challenge: same bonus grid for everyone today!",
    filledCount: 0,
    gameOver: false
  };
  state.boardSignature = "";
  state.chatSignature = "";
  showError("");
  switchScreen(els.gameScreen);
  renderGame();
});

els.joinBtn?.addEventListener("click", async () => {
  const name = els.playerName?.value.trim() || "";
  const code = els.roomCodeInput?.value.trim().toUpperCase() || "";

  if (!name) return showError("Please enter your name.");
  if (!code) return showError("Please enter a room code.");

  const prevText = els.joinBtn.textContent;
  setAuthButtonsEnabled(false);
  els.joinBtn.textContent = "Joining...";
  showError("");

  try {
    await ensureAnonymousAuth();

    localStorage.setItem("wg_playerName", name);
    state.playerName = name;
    state.isSolo = false;

    const snapshot = await get(ref(db, `rooms/${code}`));
    if (!snapshot.exists()) {
      showError("Room not found.");
      return;
    }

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
      const order = Array.isArray(data.turnOrder) ? [...data.turnOrder] : Object.keys(data.players || {});
      if (!order.includes(state.playerId)) order.push(state.playerId);
      updates["turnOrder"] = order;
      updates["statusMessage"] = `${name} joined the room!`;
      await update(ref(db, `rooms/${code}`), updates);
    }

    joinRoomListener(code);
  } catch (err) {
    console.error("Join room failed:", err);
    showError(err?.message || "Could not join room.");
  } finally {
    setAuthButtonsEnabled(true);
    els.joinBtn.textContent = prevText;
  }
});

function joinRoomListener(code) {
  if (state.roomRef) off(state.roomRef);
  state.roomCode = code;
  state.roomRef = ref(db, `rooms/${code}`);
  state.boardSignature = "";
  state.chatSignature = "";
  if (els.displayRoomCode) els.displayRoomCode.textContent = code;
  showError("");
  switchScreen(els.gameScreen);

  onValue(state.roomRef, (snapshot) => {
    if (!snapshot.exists()) {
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
  state.timerKey = "";
  state.roomRef = null;
  state.roomCode = null;
  state.selectedCell = null;
  state.powerupMode = null;
  state.lastMissedMove = null;
  state.boardSignature = "";
  state.chatSignature = "";
  state.isSolo = false;
  els.letterBar?.classList.add("hidden");
  switchScreen(els.lobbyScreen);
}

els.leaveBtn?.addEventListener("click", leaveRoom);
els.copyCodeBtn?.addEventListener("click", () => {
  navigator.clipboard?.writeText(state.roomCode || "");
  els.copyCodeBtn.textContent = "✅";
  setTimeout(() => (els.copyCodeBtn.textContent = "📋"), 1200);
});

// ==========================================
// 9. TIMER & STUCK-TURN RECOVERY
// ==========================================
function syncTimerLoop(data, turnOrder) {
  const isSpeed = data.mode === "speed";
  const hasTurnTimer = !isSpeed && Number(data.turnTimerSec) > 0;
  if (!data || data.gameOver || data.paused || (!isSpeed && !hasTurnTimer)) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerKey = "";
    if (!data.paused) els.timerBadge?.classList.add("hidden");
    return;
  }

  const key = `${state.roomCode}|${data.mode}|${data.currentTurnIndex}|${data.turnStartedAt}|${data.roundEndsAt}|${data.turnTimerSec}`;
  if (key === state.timerKey && state.timerInterval) return;

  clearInterval(state.timerInterval);
  state.timerKey = key;
  els.timerBadge?.classList.remove("hidden");

  const tick = () => {
    const now = Date.now();
    let remaining = 0;
    if (isSpeed) {
      remaining = Math.max(0, Math.ceil(((data.roundEndsAt || now) - now) / 1000));
      if (remaining === 0 && !data.gameOver && !state.isSolo && state.roomRef) {
        update(state.roomRef, { gameOver: true, statusMessage: "Time's up! Speed Round finished." }).catch(() => {});
        clearInterval(state.timerInterval);
        state.timerInterval = null;
      }
    } else {
      const started = data.turnStartedAt || now;
      remaining = Math.max(0, Math.ceil((started + data.turnTimerSec * 1000 - now) / 1000));
      const currentPid = turnOrder[data.currentTurnIndex % turnOrder.length];
      const graceExpired = remaining === 0 && now - (started + data.turnTimerSec * 1000) > 2500;
      if ((remaining === 0 && currentPid === state.playerId || graceExpired) && !state.isSubmitting && !state.isSolo && state.roomRef) {
        const nextIdx = (data.currentTurnIndex + 1) % turnOrder.length;
        const skippedName = data.players?.[currentPid]?.name || "Player";
        update(state.roomRef, {
          turnOrder,
          currentTurnIndex: nextIdx,
          turnStartedAt: Date.now(),
          statusMessage: `${skippedName}'s turn timed out — skipped.`
        }).catch(() => {});
      }
    }
    if (els.timerBadge) {
      els.timerBadge.textContent = `${remaining}s`;
      els.timerBadge.classList.toggle("urgent", remaining <= 5);
    }
  };
  tick();
  state.timerInterval = setInterval(tick, 1000);
}

// ==========================================
// 10. PAUSE, POWER-UPS, SUGGESTIONS & CHAT
// ==========================================
els.pauseEmojiBtn?.addEventListener("click", async () => {
  if (!state.roomData) return;
  const nextPaused = !Boolean(state.roomData.paused);

  if (state.isSolo || !state.roomRef) {
    state.roomData.paused = nextPaused;
    state.roomData.statusMessage = nextPaused ? "Game paused ⏸️" : "Game resumed ▶️";
    spawnEmoji(nextPaused ? "⏸️" : "▶️");
    renderGame();
    return;
  }

  const updates = {
    paused: nextPaused,
    reaction: { emoji: nextPaused ? "⏸️" : "▶️", ts: Date.now() },
    statusMessage: nextPaused
      ? `${state.playerName} paused the game ⏸️`
      : `${state.playerName} resumed the game ▶️`
  };

  if (state.roomData.mode === "speed") {
    if (nextPaused && state.roomData.roundEndsAt) {
      updates.pausedRemainingMs = Math.max(0, state.roomData.roundEndsAt - Date.now());
    } else if (!nextPaused && state.roomData.pausedRemainingMs) {
      updates.roundEndsAt = Date.now() + state.roomData.pausedRemainingMs;
      updates.pausedRemainingMs = null;
    }
  }
  if (!nextPaused) {
    updates.turnStartedAt = Date.now();
  }

  await update(state.roomRef, updates).catch(() => {});
});

els.blockBtn?.addEventListener("click", () => {
  state.powerupMode = state.powerupMode === "block" ? null : "block";
  state.selectedCell = null;
  els.letterBar?.classList.add("hidden");
  renderGame();
});

els.swapBtn?.addEventListener("click", () => {
  state.powerupMode = state.powerupMode === "swap" ? null : "swap";
  state.selectedCell = null;
  els.letterBar?.classList.add("hidden");
  renderGame();
});

els.suggestBtn?.addEventListener("click", async () => {
  if (state.isSolo || !state.roomRef || !state.roomData) {
    if (els.statusBar) els.statusBar.textContent = "Word suggestions require a multiplayer room.";
    return;
  }
  if (state.roomData.pendingSuggestion) {
    if (els.statusBar) els.statusBar.textContent = "A word suggestion is already waiting for approval.";
    return;
  }

  const defaultWord = state.lastMissedMove?.candidates?.[0] || "";
  const raw = prompt("Suggest a missing 2+ letter word from your last move:", defaultWord);
  const word = (raw || "").trim().toUpperCase();
  if (!/^[A-Z]{2,}$/.test(word)) {
    if (els.statusBar) els.statusBar.textContent = "Enter a valid 2+ letter word (A–Z).";
    return;
  }

  const usedWords = getUsedWordsSet(state.roomData);
  if (usedWords.has(word)) {
    if (els.statusBar) els.statusBar.textContent = `"${word}" was already used in this game.`;
    return;
  }

  const basePts = scoreForWordLength(word.length);
  await update(state.roomRef, {
    pendingSuggestion: {
      word,
      basePts,
      bonusPts: SUGGEST_BONUS_POINTS,
      byUid: state.playerId,
      byName: state.playerName,
      createdAt: Date.now()
    },
    statusMessage: `${state.playerName} suggested "${word}" for approval...`
  });
});

els.approveSuggestionBtn?.addEventListener("click", async () => {
  const sug = state.roomData?.pendingSuggestion;
  if (!sug || !state.roomRef || sug.byUid === state.playerId) return;

  const target = state.roomData.players?.[sug.byUid];
  if (!target) return;

  const totalAward = (sug.basePts || 2) + (sug.bonusPts || SUGGEST_BONUS_POINTS);
  const usedWords = getUsedWordsSet(state.roomData);
  usedWords.add(sug.word);
  const nextHistory = [
    ...(state.roomData.history || []),
    { word: sug.word, pts: totalAward, by: `${sug.byName} (approved)` }
  ];
  const nextLongest = sug.word.length > (target.longestWord || "").length
    ? sug.word
    : (target.longestWord || "");

  wordCache.set(sug.word, { valid: true, def: `Approved by ${state.playerName} in room.` });
  persistWordCache();
  sfx.winWord();

  await update(state.roomRef, {
    [`players/${sug.byUid}/score`]: (target.score || 0) + totalAward,
    [`players/${sug.byUid}/streak`]: (target.streak || 0) + 1,
    [`players/${sug.byUid}/longestWord`]: nextLongest,
    history: nextHistory,
    usedWords: Array.from(usedWords),
    pendingSuggestion: null,
    statusMessage: `${state.playerName} approved "${sug.word}"! ${sug.byName} gets +${totalAward} pts (${sug.basePts} + ${sug.bonusPts} bonus).`
  });
});

els.rejectSuggestionBtn?.addEventListener("click", async () => {
  const sug = state.roomData?.pendingSuggestion;
  if (!sug || !state.roomRef || sug.byUid === state.playerId) return;

  await update(state.roomRef, {
    pendingSuggestion: null,
    statusMessage: `${state.playerName} rejected "${sug.word}".`
  });
});

els.emojiBar?.querySelectorAll(".emoji-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const emoji = btn.dataset.emoji;
    if (state.isSolo || !state.roomRef) {
      spawnEmoji(emoji);
    } else {
      update(state.roomRef, { reaction: { emoji, ts: Date.now() } }).catch(() => {});
    }
  });
});

els.chatForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.roomData) return;
  const text = els.chatInput?.value.trim() || "";
  if (!text) return;

  const entry = { by: state.playerName || "Player", text, ts: Date.now() };
  const nextChat = [...(state.roomData.chat || []), entry].slice(-60);
  if (els.chatInput) els.chatInput.value = "";

  if (state.isSolo || !state.roomRef) {
    state.roomData.chat = nextChat;
    renderChat(nextChat);
    return;
  }

  await update(state.roomRef, { chat: nextChat }).catch(() => {});
});

function renderChat(chatList) {
  if (!els.chatMessages) return;
  const list = Array.isArray(chatList) ? chatList : [];
  const sig = JSON.stringify(list);
  if (sig === state.chatSignature) return;
  state.chatSignature = sig;

  if (list.length === 0) {
    els.chatMessages.innerHTML = `<div class="muted">No messages yet.</div>`;
    return;
  }

  const frag = document.createDocumentFragment();
  list.forEach((m) => {
    const row = document.createElement("div");
    row.className = "chat-msg";
    const strong = document.createElement("strong");
    strong.textContent = `${m.by || "Player"}:`;
    row.appendChild(strong);
    row.appendChild(document.createTextNode(m.text || ""));
    frag.appendChild(row);
  });
  els.chatMessages.replaceChildren(frag);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

// ==========================================
// 11. RENDERING (CACHED BOARD REBUILD)
// ==========================================
function renderGame() {
  const data = state.roomData;
  if (!data) return;

  const turnOrder = getActiveTurnOrder(data);
  const safeIdx = turnOrder.length > 0 ? (data.currentTurnIndex || 0) % turnOrder.length : 0;
  const currentPlayerId = turnOrder[safeIdx];
  const isSpeed = data.mode === "speed";
  const isPaused = Boolean(data.paused);
  const isMyTurn = !isPaused && (isSpeed || currentPlayerId === state.playerId) && !data.gameOver;
  const currentPlayerName = data.players?.[currentPlayerId]?.name || "Player";
  const me = data.players?.[state.playerId] || { blocksLeft: 0, swapsLeft: 0 };

  if (els.pauseEmojiBtn) {
    els.pauseEmojiBtn.textContent = isPaused ? "▶️" : "⏸️";
    els.pauseEmojiBtn.classList.toggle("paused-active", isPaused);
  }

  if (els.themeBadge) {
    if (data.theme) {
      els.themeBadge.textContent = `Theme: ${data.theme} (2× bonus if matching)`;
      els.themeBadge.classList.remove("hidden");
    } else {
      els.themeBadge.classList.add("hidden");
    }
  }

  if (els.turnBanner) {
    els.turnBanner.classList.remove("waiting", "paused");
    if (data.gameOver) {
      els.turnBanner.textContent = "Game Over!";
    } else if (isPaused) {
      els.turnBanner.textContent = "Game Paused ⏸️";
      els.turnBanner.classList.add("paused");
    } else if (isSpeed) {
      els.turnBanner.textContent = "Speed Round! Play anywhere!";
    } else if (isMyTurn) {
      els.turnBanner.textContent = state.powerupMode === "block"
        ? "Tap an empty tile to LOCK 🔒"
        : state.powerupMode === "swap"
        ? "Tap a filled letter to SWAP 🔄"
        : "Your Turn! Pick an empty tile.";
    } else {
      els.turnBanner.textContent = `${currentPlayerName}'s turn...`;
      els.turnBanner.classList.add("waiting");
    }
  }

  if (els.blockCount) els.blockCount.textContent = me.blocksLeft ?? 0;
  if (els.swapCount) els.swapCount.textContent = me.swapsLeft ?? 0;
  if (els.blockBtn) {
    els.blockBtn.disabled = !isMyTurn || (me.blocksLeft ?? 0) <= 0;
    els.blockBtn.classList.toggle("active", state.powerupMode === "block");
  }
  if (els.swapBtn) {
    els.swapBtn.disabled = !isMyTurn || (me.swapsLeft ?? 0) <= 0;
    els.swapBtn.classList.toggle("active", state.powerupMode === "swap");
  }
  if (els.suggestBtn) {
    els.suggestBtn.disabled = state.isSolo || Boolean(data.pendingSuggestion);
  }

  const sug = data.pendingSuggestion;
  if (els.suggestionPanel && els.suggestionText) {
    if (sug && !state.isSolo) {
      const totalAward = (sug.basePts || 2) + (sug.bonusPts || SUGGEST_BONUS_POINTS);
      const isOwn = sug.byUid === state.playerId;
      els.suggestionText.textContent = isOwn
        ? `Waiting for another player to approve "${sug.word}" (+${totalAward} pts)...`
        : `${sug.byName} suggests "${sug.word}" → +${sug.basePts} pts + ${sug.bonusPts} bonus`;
      if (els.approveSuggestionBtn) els.approveSuggestionBtn.classList.toggle("hidden", isOwn);
      if (els.rejectSuggestionBtn) els.rejectSuggestionBtn.classList.toggle("hidden", isOwn);
      els.suggestionPanel.classList.remove("hidden");
    } else {
      els.suggestionPanel.classList.add("hidden");
    }
  }

  if (els.scoreboard) {
    els.scoreboard.innerHTML = "";
    turnOrder.forEach((pid) => {
      const p = data.players?.[pid];
      if (!p) return;
      const chip = document.createElement("div");
      chip.className = "player-chip";
      if (!isSpeed && !isPaused && pid === currentPlayerId && !data.gameOver) chip.classList.add("active-turn");
      const streakTxt = p.streak >= 2 ? ` 🔥${p.streak}` : "";
      chip.innerHTML = `<span>${p.name}${pid === state.playerId ? " (You)" : ""}${streakTxt}</span><span class="score">${p.score} pts</span>`;
      els.scoreboard.appendChild(chip);
    });
  }

  if (els.statusBar) els.statusBar.textContent = data.statusMessage || "";

  const selKey = state.selectedCell ? `${state.selectedCell.r}_${state.selectedCell.c}_${state.selectedCell.isSwap}` : "";
  const lastKey = data.lastMove ? `${data.lastMove.r}_${data.lastMove.c}` : "";
  const gridSig = `${data.rows}x${data.cols}|${isMyTurn}|${state.powerupMode || ""}|${selKey}|${lastKey}|${JSON.stringify(data.grid || {})}`;

  if (els.board && gridSig !== state.boardSignature) {
    state.boardSignature = gridSig;
    els.board.style.gridTemplateColumns = `repeat(${data.cols}, minmax(28px, 1fr))`;
    const frag = document.createDocumentFragment();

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

          if (state.powerupMode === "block") {
            if (val) return;
            sfx.drop();
            const nextTurn = isSpeed ? safeIdx : (safeIdx + 1) % turnOrder.length;
            const updates = {
              [`grid/${key}`]: "#",
              [`players/${state.playerId}/blocksLeft`]: Math.max(0, (me.blocksLeft || 1) - 1),
              filledCount: (data.filledCount || 0) + 1,
              currentTurnIndex: nextTurn,
              turnStartedAt: Date.now(),
              statusMessage: `${state.playerName} locked cell (${r + 1}, ${c + 1})! 🔒`
            };
            state.powerupMode = null;
            if (state.isSolo) {
              data.grid[key] = "#";
              me.blocksLeft = Math.max(0, (me.blocksLeft || 1) - 1);
              data.filledCount = (data.filledCount || 0) + 1;
              data.statusMessage = updates.statusMessage;
              state.boardSignature = "";
              renderGame();
            } else {
              await update(state.roomRef, updates);
            }
            return;
          }

          if (state.powerupMode === "swap") {
            if (!val) return;
            state.selectedCell = { r, c, isSwap: true };
            if (els.letterBarLabel) els.letterBarLabel.innerHTML = `Swap <strong>(${r + 1},${c + 1})</strong>:`;
            if (els.letterInput) els.letterInput.value = "";
            els.letterBar?.classList.remove("hidden");
            els.letterInput?.focus();
            renderGame();
            return;
          }

          if (val) return;
          state.selectedCell = { r, c, isSwap: false };
          if (els.letterBarLabel) els.letterBarLabel.innerHTML = `Cell <strong>(${r + 1},${c + 1})</strong>:`;
          if (els.letterInput) els.letterInput.value = "";
          els.letterBar?.classList.remove("hidden");
          els.letterInput?.focus();
          renderGame();
        });

        frag.appendChild(cell);
      }
    }

    els.board.replaceChildren(frag);
  }

  if (els.wordHistory) {
    const hist = data.history || [];
    if (hist.length === 0) {
      els.wordHistory.innerHTML = `<div class="muted">No words formed yet.</div>`;
    } else {
      const frag = document.createDocumentFragment();
      [...hist].reverse().forEach((item) => {
        const pill = document.createElement("button");
        pill.className = "word-pill";
        pill.textContent = `${item.word} +${item.pts} (${item.by})`;
        pill.addEventListener("click", async () => {
          if (!els.defModal || !els.defWord || !els.defBody) return;
          els.defWord.textContent = item.word;
          els.defBody.textContent = "Loading definition...";
          els.defModal.classList.remove("hidden");
          const checked = await checkWord(item.word);
          els.defBody.textContent = checked.valid ? checked.def : "Definition unavailable right now.";
        });
        frag.appendChild(pill);
      });
      els.wordHistory.replaceChildren(frag);
    }
  }

  renderChat(data.chat || []);

  if (!isMyTurn) {
    state.selectedCell = null;
    els.letterBar?.classList.add("hidden");
  }

  if (data.gameOver && els.gameOverPanel) {
    const list = turnOrder.map((pid) => ({ pid, ...data.players[pid] })).filter((p) => p.name);
    list.sort((a, b) => b.score - a.score);
    const winner = list[0];
    if (els.winnerText) {
      els.winnerText.textContent = winner ? `Winner: ${winner.name} (${winner.score} pts)!` : "Game Over!";
    }

    const s = loadStats();
    const myData = data.players?.[state.playerId];
    if (myData && myData.score > s.best) s.best = myData.score;
    if (myData?.longestWord && myData.longestWord.length > s.longest.length) s.longest = myData.longestWord;
    if (winner && winner.pid === state.playerId && !state.statsCounted) {
      s.wins += 1;
      state.statsCounted = true;
    }
    saveStats(s);

    if (els.awardsList) {
      const longest = [...list].sort((a, b) => (b.longestWord?.length || 0) - (a.longestWord?.length || 0))[0];
      const comboKing = [...list].sort((a, b) => (b.combos || 0) - (a.combos || 0))[0];
      const dumper = [...list].sort((a, b) => (b.misses || 0) - (a.misses || 0))[0];

      els.awardsList.innerHTML = "";
      if (longest?.longestWord) els.awardsList.innerHTML += `<div>🧠 <strong>Dictionary Brain:</strong> ${longest.name} (${longest.longestWord})</div>`;
      if (comboKing?.combos > 0) els.awardsList.innerHTML += `<div>⚡ <strong>Combo King:</strong> ${comboKing.name} (${comboKing.combos} combos)</div>`;
      if (dumper?.misses > 0) els.awardsList.innerHTML += `<div>🎲 <strong>Letter Dumper:</strong> ${dumper.name} (${dumper.misses} misses)</div>`;
    }

    els.gameOverPanel.classList.remove("hidden");
  } else {
    state.statsCounted = false;
    els.gameOverPanel?.classList.add("hidden");
  }

  syncTimerLoop(data, turnOrder);
}

els.closeDefBtn?.addEventListener("click", () => els.defModal?.classList.add("hidden"));
els.defModal?.addEventListener("click", (e) => {
  if (e.target === els.defModal) els.defModal.classList.add("hidden");
});

// ==========================================
// 12. SUBMITTING A LETTER (FULL-LINE SCAN)
// ==========================================
els.cancelLetterBtn?.addEventListener("click", () => {
  state.selectedCell = null;
  state.powerupMode = null;
  els.letterBar?.classList.add("hidden");
  renderGame();
});

els.letterInput?.addEventListener("keyup", (e) => {
  if (e.key === "Enter") els.confirmLetterBtn?.click();
});

els.confirmLetterBtn?.addEventListener("click", async () => {
  if (!state.selectedCell || !state.roomData || state.isSubmitting || state.roomData.paused) return;

  const letter = els.letterInput?.value.trim().toUpperCase() || "";
  if (!/^[A-Z]$/.test(letter)) {
    if (els.statusBar) els.statusBar.textContent = "Please enter a single letter (A–Z).";
    return;
  }

  state.isSubmitting = true;
  sfx.drop();
  if (els.statusBar) els.statusBar.textContent = "Scanning row & column...";

  const { r, c, isSwap } = state.selectedCell;
  const key = `${r}_${c}`;
  const data = state.roomData;
  const turnOrder = getActiveTurnOrder(data);
  const safeIdx = turnOrder.length > 0 ? (data.currentTurnIndex || 0) % turnOrder.length : 0;
  const me = data.players?.[state.playerId] || { name: state.playerName, score: 0, streak: 0, misses: 0, combos: 0, longestWord: "", blocksLeft: 1, swapsLeft: 1 };
  const nextGrid = { ...(data.grid || {}), [key]: letter };

  const usedWords = getUsedWordsSet(data);
  const candidates = getWordsAtCell(nextGrid, data.rows, data.cols, r, c, letter);
  const unusedCandidates = candidates.filter((w) => !usedWords.has(w));
  const checks = await Promise.all(unusedCandidates.map((word) => checkWord(word).then((res) => ({ word, res }))));
  const validWords = checks.filter((x) => x.res.valid).map((x) => x.word);

  const bestWord = validWords.length > 0
    ? [...validWords].sort((a, b) => {
        if (b.length !== a.length) return b.length - a.length;
        return scoreForWordLength(b.length) - scoreForWordLength(a.length);
      })[0]
    : "";

  const hadOnlyRepeatedValid = !bestWord && candidates.some((w) => usedWords.has(w));
  state.lastMissedMove = bestWord ? null : { r, c, key, letter, candidates: unusedCandidates };

  let pointsEarned = 0;
  let basePts = 0;
  let bonusNote = "";
  const bonusType = data.bonusMap?.[key] || "";
  const themeClean = (data.theme || "").trim().toUpperCase();

  if (bestWord) {
    basePts = scoreForWordLength(bestWord.length);
    pointsEarned = basePts;

    if (themeClean && (bestWord.includes(themeClean) || themeClean.includes(bestWord))) {
      pointsEarned *= 2;
      bonusNote += " [Theme 2×!]";
    }

    if (bonusType === "2W") {
      pointsEarned *= 2;
      bonusNote += " [2×W!]";
    } else if (bonusType === "3L") {
      pointsEarned += 2;
      bonusNote += " [3×L +2!]";
    } else if (bonusType === "MYS") {
      if (Math.random() > 0.35) {
        pointsEarned *= 2;
        bonusNote += " [Mystery: 2×!]";
      } else {
        pointsEarned += 3;
        bonusNote += " [Mystery: +3!]";
      }
    }

    const newStreak = (me.streak || 0) + 1;
    if (newStreak >= 2) {
      pointsEarned += 2;
      bonusNote += " [Streak +2!]";
    }
    sfx.winWord();
  } else {
    if (hasAdjacentLetter(data.grid || {}, data.rows, data.cols, r, c)) {
      pointsEarned = 1;
      bonusNote = " (build-up +1)";
    } else {
      sfx.miss();
    }
  }

  const longestWord = bestWord && bestWord.length > (me.longestWord || "").length
    ? bestWord
    : (me.longestWord || "");
  const newFilledCount = isSwap ? (data.filledCount || 0) : (data.filledCount || 0) + 1;
  const isGameOver = newFilledCount >= data.rows * data.cols;
  const nextTurnIndex = data.mode === "speed"
    ? safeIdx
    : (safeIdx + 1) % Math.max(1, turnOrder.length);

  const moveMsg = bestWord
    ? `${state.playerName} played '${letter}' → ${bestWord} (+${pointsEarned} pts)${bonusNote}`
    : hadOnlyRepeatedValid
    ? `${state.playerName} played '${letter}' — already-used word skipped${bonusNote}`
    : `${state.playerName} played '${letter}' — no start/end word match${bonusNote}`;

  const newHistory = bestWord
    ? [...(data.history || []), { word: bestWord, pts: basePts, by: state.playerName }]
    : (data.history || []);

  if (bestWord) usedWords.add(bestWord);

  const updatedPlayer = {
    ...me,
    name: me.name || state.playerName,
    score: (me.score || 0) + pointsEarned,
    streak: bestWord ? (me.streak || 0) + 1 : 0,
    misses: bestWord ? (me.misses || 0) : (me.misses || 0) + 1,
    combos: me.combos || 0,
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
      data.usedWords = Array.from(usedWords);
      data.gameOver = isGameOver;
      state.boardSignature = "";
      renderGame();
    } else {
      await update(state.roomRef, {
        [`grid/${key}`]: letter,
        [`players/${state.playerId}`]: updatedPlayer,
        turnOrder,
        lastMove: { r, c, letter },
        filledCount: newFilledCount,
        currentTurnIndex: nextTurnIndex,
        turnStartedAt: Date.now(),
        history: newHistory,
        usedWords: Array.from(usedWords),
        statusMessage: moveMsg,
        gameOver: isGameOver
      });
    }
  } finally {
    state.isSubmitting = false;
    state.selectedCell = null;
    state.powerupMode = null;
    els.letterBar?.classList.add("hidden");
  }
});

// Restart game
els.restartBtn?.addEventListener("click", async () => {
  if (!state.roomData) return;
  const rows = state.roomData.rows;
  const cols = state.roomData.cols;
  if (state.isSolo) {
    state.roomData.grid = makeEmptyGrid(rows, cols);
    state.roomData.filledCount = 0;
    state.roomData.lastMove = null;
    state.roomData.history = [];
    state.roomData.usedWords = [];
    state.roomData.pendingSuggestion = null;
    state.roomData.paused = false;
    state.roomData.gameOver = false;
    state.roomData.players[state.playerId] = {
      ...state.roomData.players[state.playerId],
      score: 0, streak: 0, misses: 0, combos: 0, longestWord: "", blocksLeft: 1, swapsLeft: 1
    };
    state.roomData.statusMessage = "Daily Challenge restarted!";
    state.boardSignature = "";
    renderGame();
    return;
  }

  const updates = {
    grid: makeEmptyGrid(rows, cols),
    bonusMap: generateBonusMap(rows, cols, false),
    filledCount: 0,
    lastMove: null,
    history: [],
    usedWords: [],
    pendingSuggestion: null,
    paused: false,
    pausedRemainingMs: null,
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
