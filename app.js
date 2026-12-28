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
  powerupMode: null,
  timerInterval: null,
  lastReactionSeen: 0,
  statsCounted: false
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
  if (!auth
