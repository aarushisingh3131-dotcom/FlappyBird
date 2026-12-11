/**
 * PIXEL FLAP — Retro Arcade Flappy Bird-Style Game
 * Organized into modular services (StorageService, SoundEngine, FlappyGame)
 * so cloud/Firebase leaderboard sync can be plugged in later.
 */

(() => {
  "use strict";

  // =========================================================================
  // 1. CONFIGURATION & CONSTANTS
  // =========================================================================
  const CONFIG = {
    WIDTH: 400,
    HEIGHT: 600,
    GROUND_HEIGHT: 76,

    // Bird physics (pixels & seconds)
    BIRD_X: 105,
    BIRD_RADIUS: 14,
    GRAVITY: 1380,
    FLAP_VELOCITY: -405,
    MAX_FALL_SPEED: 560,

    // Pipes & difficulty scaling
    PIPE_WIDTH: 58,
    PIPE_SPACING: 215,
    BASE_SPEED: 155,
    MAX_SPEED: 270,
    SPEED_PER_POINT: 2.2,
    BASE_GAP: 148,
    MIN_GAP: 112,
    GAP_REDUCTION_PER_POINT: 0.8,
    MOVING_PIPE_START_SCORE: 20,

    // Restart guard so rapid taps at crash don't skip Game Over
    GAME_OVER_COOLDOWN_MS: 420,
    MAX_LEADERBOARD_ENTRIES: 10,
  };

  const MEDALS = [
    { id: "platinum", label: "PLATINUM", minScore: 80, icon: "◆" },
    { id: "gold", label: "GOLD", minScore: 50, icon: "★" },
    { id: "silver", label: "SILVER", minScore: 25, icon: "★" },
    { id: "bronze", label: "BRONZE", minScore: 10, icon: "★" },
  ];

  function getMedalForScore(score) {
    for (const medal of MEDALS) {
      if (score >= medal.minScore) return medal;
    }
    return { id: "none", label: "NO MEDAL", minScore: 0, icon: "☆" };
  }

  function getNextMilestone(score) {
    const asc = [...MEDALS].reverse();
    for (const medal of asc) {
      if (score < medal.minScore) {
        return { medal, remaining: medal.minScore - score };
      }
    }
    return null;
  }

  // =========================================================================
  // 2. STORAGE SERVICE (Local-only; swap/extend for Cloud/Firebase later)
  // =========================================================================
  const StorageService = {
    KEYS: {
      NICKNAME: "pixelflap_nickname",
      PERSONAL_BEST: "pixelflap_personal_best",
      LEADERBOARD: "pixelflap_local_leaderboard",
      MUTED: "pixelflap_muted",
    },

    _readJSON(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    },

    _writeJSON(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Ignore quota/private-mode errors gracefully
      }
    },

    getNickname() {
      try {
        return window.localStorage.getItem(this.KEYS.NICKNAME) || "";
      } catch {
        return "";
      }
    },

    setNickname(name) {
      const cleaned = name.trim().toUpperCase().slice(0, 12);
      try {
        window.localStorage.setItem(this.KEYS.NICKNAME, cleaned);
      } catch {
        // Ignore storage errors
      }
      return cleaned;
    },

    getPersonalBest() {
      try {
        const val = Number(window.localStorage.getItem(this.KEYS.PERSONAL_BEST));
        return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
      } catch {
        return 0;
      }
    },

    setPersonalBest(score) {
      try {
        window.localStorage.setItem(this.KEYS.PERSONAL_BEST, String(Math.floor(score)));
      } catch {
        // Ignore storage errors
      }
    },

    getMuted() {
      try {
        return window.localStorage.getItem(this.KEYS.MUTED) === "true";
      } catch {
        return false;
      }
    },

    setMuted(muted) {
      try {
        window.localStorage.setItem(this.KEYS.MUTED, String(Boolean(muted)));
      } catch {
        // Ignore storage errors
      }
    },

    getLeaderboard() {
      const entries = this._readJSON(this.KEYS.LEADERBOARD, []);
      if (!Array.isArray(entries)) return [];
      return entries
        .filter((e) => e && typeof e.nickname === "string" && Number.isFinite(e.score))
        .sort((a, b) => b.score - a.score || (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, CONFIG.MAX_LEADERBOARD_ENTRIES);
    },

    /**
     * Records a completed run locally.
     * Cloud integration hook: later this can also push to Firestore/Realtime DB.
     */
    recordRun(nickname, score) {
      const prevBest = this.getPersonalBest();
      const isNewBest = score > prevBest;
      const personalBest = isNewBest ? score : prevBest;
      if (isNewBest) {
        this.setPersonalBest(personalBest);
      }

      if (score > 0) {
        const entries = this.getLeaderboard();
        entries.push({
          nickname: nickname || "PLAYER",
          score,
          medal: getMedalForScore(score).id,
          timestamp: Date.now(),
        });
        entries.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp);
        this._writeJSON(
          this.KEYS.LEADERBOARD,
          entries.slice(0, CONFIG.MAX_LEADERBOARD_ENTRIES)
        );
      }

      return { personalBest, isNewBest };
    },
  };

  // =========================================================================
  // 3. RETRO SOUND ENGINE (Web Audio API — zero external assets)
  // =========================================================================
  class SoundEngine {
    constructor(initialMuted = false) {
      this.muted = initialMuted;
      this.ctx = null;
    }

    _ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    isMuted() {
      return this.muted;
    }

    playFlap() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.08);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    }

    playScore() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const notes = [659.25, 987.77]; // E5 -> B5
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        const start = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.11, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.125);
      });
    }

    playMilestone() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const arp = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
      arp.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "square";
        const start = now + idx * 0.06;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.07, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.15);
      });
    }

    playHit() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  }

  // =========================================================================
  // 4. GAME CONTROLLER & RENDERER
  // =========================================================================
  class FlappyGame {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.ctx = this.canvas.getContext("2d");

      // UI Elements
      this.ui = {
        headerNickname: document.getElementById("headerNickname"),
        playerTagBtn: document.getElementById("playerTagBtn"),
        muteBtn: document.getElementById("muteBtn"),
        hudOverlay: document.getElementById("hudOverlay"),
        hudLevel: document.getElementById("hudLevel"),
        hudBest: document.getElementById("hudBest"),

        nicknameScreen: document.getElementById("nicknameScreen"),
        nicknameForm: document.getElementById("nicknameForm"),
        nicknameInput: document.getElementById("nicknameInput"),
        nicknameError: document.getElementById("nicknameError"),

        startScreen: document.getElementById("startScreen"),
        startNickname: document.getElementById("startNickname"),
        startBest: document.getElementById("startBest"),
        startPlayBtn: document.getElementById("startPlayBtn"),
        changeNameBtn: document.getElementById("changeNameBtn"),

        gameOverScreen: document.getElementById("gameOverScreen"),
        medalBadge: document.getElementById("medalBadge"),
        medalIcon: document.getElementById("medalIcon"),
        medalLabel: document.getElementById("medalLabel"),
        finalScore: document.getElementById("finalScore"),
        finalBest: document.getElementById("finalBest"),
        newBestBadge: document.getElementById("newBestBadge"),
        nextMilestoneText: document.getElementById("nextMilestoneText"),
        restartBtn: document.getElementById("restartBtn"),
        gameOverNameBtn: document.getElementById("gameOverNameBtn"),

        panelPersonalBest: document.getElementById("panelPersonalBest"),
        leaderboardList: document.getElementById("leaderboardList"),
      };

      this.sound = new SoundEngine(StorageService.getMuted());
      this.nickname = StorageService.getNickname();
      this.personalBest = StorageService.getPersonalBest();

      // Game State
      this.state = "NICKNAME"; // NICKNAME | START | PLAYING | GAME_OVER
      this.score = 0;
      this.level = 1;
      this.gameOverTimestamp = 0;
      this.lastFrameTime = 0;
      this.elapsed = 0;

      // Entities & FX
      this.bird = { x: CONFIG.BIRD_X, y: 260, vy: 0, rot: 0, wingTimer: 0 };
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.groundOffset = 0;
      this.cloudOffset = 0;
      this.cityOffset = 0;
      this.shakeTimer = 0;
      this.flashAlpha = 0;
      this.milestoneBanner = null;

      this._bindEvents();
      this._syncMuteUI();
      this._refreshProfileUI();
      this._renderLeaderboard();

      if (this.nickname) {
        this._enterStartScreen();
      } else {
        this._enterNicknameScreen();
      }

      requestAnimationFrame((ts) => this._loop(ts));
    }

    // -----------------------------------------------------------------------
    // Event Binding
    // -----------------------------------------------------------------------
    _bindEvents() {
      // Nickname form
      this.ui.nicknameForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const raw = this.ui.nicknameInput.value.trim();
        if (!raw) {
          this.ui.nicknameError.textContent = "Please enter a nickname (1-12 chars).";
          this.ui.nicknameInput.focus();
          return;
        }
        if (!/^[a-zA-Z0-9 _-]+$/.test(raw)) {
          this.ui.nicknameError.textContent = "Use letters, numbers, spaces, - or _.";
          this.ui.nicknameInput.focus();
          return;
        }
        this.ui.nicknameError.textContent = "";
        this.nickname = StorageService.setNickname(raw);
        this._refreshProfileUI();
        this._renderLeaderboard();
        this._enterStartScreen();
      });

      // Buttons
      this.ui.playerTagBtn.addEventListener("click", () => this._enterNicknameScreen());
      this.ui.changeNameBtn.addEventListener("click", () => this._enterNicknameScreen());
      this.ui.gameOverNameBtn.addEventListener("click", () => this._enterNicknameScreen());

      this.ui.muteBtn.addEventListener("click", () => this._toggleMute());

      this.ui.startPlayBtn.addEventListener("click", () => {
        this._startGame(true);
      });

      this.ui.restartBtn.addEventListener("click", () => {
        this._startGame(true);
      });

      // Pointer / Touch on Canvas
      this.canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        if (this.state === "PLAYING") {
          this._flap();
        } else if (this.state === "START") {
          this._startGame(true);
        }
      });

      // Keyboard controls
      window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : "";
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") {
          return;
        }

        if (e.code === "KeyM") {
          e.preventDefault();
          this._toggleMute();
          return;
        }

        if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
          e.preventDefault();
          if (e.repeat) return;

          if (this.state === "PLAYING") {
            this._flap();
          } else if (this.state === "START") {
            this._startGame(true);
          } else if (this.state === "GAME_OVER" && e.code === "Space") {
            if (performance.now() - this.gameOverTimestamp >= CONFIG.GAME_OVER_COOLDOWN_MS) {
              this._startGame(true);
            }
          }
          return;
        }

        if (e.code === "Enter" && this.state === "GAME_OVER") {
          e.preventDefault();
          if (performance.now() - this.gameOverTimestamp >= CONFIG.GAME_OVER_COOLDOWN_MS) {
            this._startGame(true);
          }
        }
      });
    }

    // -----------------------------------------------------------------------
    // Screen & UI Transitions
    // -----------------------------------------------------------------------
    _hideAllOverlays() {
      this.ui.nicknameScreen.classList.add("hidden");
      this.ui.startScreen.classList.add("hidden");
      this.ui.gameOverScreen.classList.add("hidden");
      this.ui.hudOverlay.classList.add("hidden");
    }

    _enterNicknameScreen() {
      this.state = "NICKNAME";
      this._hideAllOverlays();
      this.ui.nicknameError.textContent = "";
      this.ui.nicknameInput.value = this.nickname || "";
      this.ui.nicknameScreen.classList.remove("hidden");
      setTimeout(() => this.ui.nicknameInput.focus(), 30);
    }

    _enterStartScreen() {
      this.state = "START";
      this._resetWorld();
      this._hideAllOverlays();
      this._refreshProfileUI();
      this.ui.startScreen.classList.remove("hidden");
    }

    _startGame(initialFlap = true) {
      this._resetWorld();
      this.state = "PLAYING";
      this._hideAllOverlays();
      this.ui.hudOverlay.classList.remove("hidden");
      this._updateHud();
      if (initialFlap) {
        this._flap();
      }
    }

    _triggerGameOver() {
      if (this.state === "GAME_OVER") return;
      this.state = "GAME_OVER";
      this.gameOverTimestamp = performance.now();
      this.shakeTimer = 0.28;
      this.flashAlpha = 0.85;
      this.sound.playHit();
      this._spawnBurst(this.bird.x, this.bird.y, "#ff5964", 16);

      const { personalBest, isNewBest } = StorageService.recordRun(this.nickname, this.score);
      this.personalBest = personalBest;

      this._refreshProfileUI();
      this._renderLeaderboard();
      this._populateGameOverCard(isNewBest);

      this.ui.hudOverlay.classList.add("hidden");
      this.ui.gameOverScreen.classList.remove("hidden");
    }

    _populateGameOverCard(isNewBest) {
      const medal = getMedalForScore(this.score);
      this.ui.medalBadge.className = `medal-badge medal-${medal.id}`;
      this.ui.medalIcon.textContent = medal.icon;
      this.ui.medalLabel.textContent = medal.label;

      this.ui.finalScore.textContent = String(this.score);
      this.ui.finalBest.textContent = String(this.personalBest);
      this.ui.newBestBadge.classList.toggle("hidden", !isNewBest);

      const next = getNextMilestone(this.score);
      if (next) {
        this.ui.nextMilestoneText.textContent = `${next.remaining} more for ${next.medal.label} MEDAL (${next.medal.minScore})`;
      } else {
        this.ui.nextMilestoneText.textContent = "MAX MEDAL UNLOCKED — ARCADE LEGEND!";
      }
    }

    _toggleMute() {
      const next = !this.sound.isMuted();
      this.sound.setMuted(next);
      StorageService.setMuted(next);
      this._syncMuteUI();
    }

    _syncMuteUI() {
      const muted = this.sound.isMuted();
      this.ui.muteBtn.textContent = muted ? "SFX: OFF" : "SFX: ON";
      this.ui.muteBtn.setAttribute("aria-pressed", String(muted));
      this.ui.muteBtn.classList.toggle("muted", muted);
    }

    _refreshProfileUI() {
      const display = this.nickname || "---";
      this.ui.headerNickname.textContent = display;
      this.ui.startNickname.textContent = display;
      this.ui.startBest.textContent = String(this.personalBest);
      this.ui.panelPersonalBest.textContent = String(this.personalBest);
      this.ui.hudBest.textContent = `BEST ${this.personalBest}`;
    }

    _updateHud() {
      this.level = Math.floor(this.score / 10) + 1;
      this.ui.hudLevel.textContent = `LVL ${this.level}`;
      this.ui.hudBest.textContent = `BEST ${Math.max(this.personalBest, this.score)}`;
    }

    _renderLeaderboard() {
      const entries = StorageService.getLeaderboard();
      const list = this.ui.leaderboardList;
      list.innerHTML = "";

      if (entries.length === 0) {
        const empty = document.createElement("li");
        empty.className = "leaderboard-empty";
        empty.textContent = "No local scores yet. Fly through pipes to set the first record!";
        list.appendChild(empty);
        return;
      }

      entries.forEach((entry, index) => {
        const li = document.createElement("li");
        li.className = "leaderboard-row";
        if (this.nickname && entry.nickname === this.nickname) {
          li.classList.add("is-current-player");
        }

        const rank = document.createElement("span");
        rank.className = "lb-rank";
        rank.textContent = `#${index + 1}`;

        const name = document.createElement("span");
        name.className = "lb-name";
        name.textContent = entry.nickname;

        const medalInfo = getMedalForScore(entry.score);
        const medal = document.createElement("span");
        medal.className = `lb-medal medal-${medalInfo.id}`;
        medal.textContent = medalInfo.id === "none" ? "-" : medalInfo.label.slice(0, 3);
        medal.title = medalInfo.label;

        const score = document.createElement("span");
        score.className = "lb-score";
        score.textContent = String(entry.score);

        li.append(rank, name, medal, score);
        list.appendChild(li);
      });
    }

    // -----------------------------------------------------------------------
    // World & Gameplay Logic
    // -----------------------------------------------------------------------
    _resetWorld() {
      this.score = 0;
      this.level = 1;
      this.bird = {
        x: CONFIG.BIRD_X,
        y: (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT) * 0.45,
        vy: 0,
        rot: 0,
        wingTimer: 0,
      };
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.milestoneBanner = null;
      this.shakeTimer = 0;
      this.flashAlpha = 0;
      this._spawnPipe(CONFIG.WIDTH + 90);
    }

    _getDifficulty() {
      const speed = Math.min(
        CONFIG.BASE_SPEED + this.score * CONFIG.SPEED_PER_POINT,
        CONFIG.MAX_SPEED
      );
      const gap = Math.max(
        CONFIG.BASE_GAP - this.score * CONFIG.GAP_REDUCTION_PER_POINT,
        CONFIG.MIN_GAP
      );
      return { speed, gap };
    }

    _flap() {
      this.bird.vy = CONFIG.FLAP_VELOCITY;
      this.bird.wingTimer = 0.22;
      this.sound.playFlap();
      this._spawnBurst(this.bird.x - 10, this.bird.y + 4, "#f4f1de", 5);
    }

    _spawnPipe(xPos) {
      const { gap } = this._getDifficulty();
      const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const margin = 58;
      const minCenter = margin + gap / 2;
      const maxCenter = playableHeight - margin - gap / 2;
      const baseY = minCenter + Math.random() * (maxCenter - minCenter);

      // Gentle vertical oscillation on select pipes once score >= 20
      const canMove = this.score >= CONFIG.MOVING_PIPE_START_SCORE && Math.random() < 0.45;
      const moveAmp = canMove ? Math.min(12 + (this.score - 20) * 0.4, 24) : 0;

      this.pipes.push({
        x: xPos,
        baseY,
        gapY: baseY,
        gap,
        passed: false,
        moveAmp,
        moveSpeed: 1.8 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
      });
    }

    _spawnBurst(x, y, color, count) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spd = 40 + Math.random() * 140;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 30,
          size: 3 + Math.floor(Math.random() * 3),
          color,
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
        });
      }
    }

    _loop(timestamp) {
      if (!this.lastFrameTime) this.lastFrameTime = timestamp;
      const dt = Math.min((timestamp - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = timestamp;
      this.elapsed += dt;

      this._update(dt);
      this._draw();

      requestAnimationFrame((ts) => this._loop(ts));
    }

    _update(dt) {
      const { speed } = this._getDifficulty();
      const scrollSpeed = this.state === "PLAYING" ? speed : this.state === "GAME_OVER" ? 0 : 55;

      // Parallax scroll
      this.groundOffset = (this.groundOffset + scrollSpeed * dt) % 24;
      this.cloudOffset = (this.cloudOffset + scrollSpeed * 0.18 * dt) % CONFIG.WIDTH;
      this.cityOffset = (this.cityOffset + scrollSpeed * 0.35 * dt) % CONFIG.WIDTH;

      if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.8);

      // Update particles & popups
      this.particles = this.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
        p.life -= dt;
        return p.life > 0;
      });

      this.popups = this.popups.filter((pop) => {
        pop.y -= 36 * dt;
        pop.life -= dt;
        return pop.life > 0;
      });

      if (this.milestoneBanner) {
        this.milestoneBanner.life -= dt;
        if (this.milestoneBanner.life <= 0) this.milestoneBanner = null;
      }

      if (this.state === "START" || this.state === "NICKNAME") {
        // Gentle idle bob
        this.bird.y = (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT) * 0.45 + Math.sin(this.elapsed * 4) * 7;
        this.bird.rot = Math.sin(this.elapsed * 4) * 0.08;
        this.bird.wingTimer = (this.elapsed % 0.4) < 0.2 ? 0.15 : 0;
        return;
      }

      if (this.state !== "PLAYING") return;

      // Bird physics
      this.bird.vy = Math.min(this.bird.vy + CONFIG.GRAVITY * dt, CONFIG.MAX_FALL_SPEED);
      this.bird.y += this.bird.vy * dt;
      if (this.bird.wingTimer > 0) this.bird.wingTimer = Math.max(0, this.bird.wingTimer - dt);

      // Smooth arcade tilt
      const targetRot =
        this.bird.vy < 0
          ? -0.42
          : Math.min((this.bird.vy / CONFIG.MAX_FALL_SPEED) * 1.35, 1.25);
      this.bird.rot += (targetRot - this.bird.rot) * Math.min(1, dt * 10);

      // Ceiling clamp
      if (this.bird.y - CONFIG.BIRD_RADIUS < 0) {
        this.bird.y = CONFIG.BIRD_RADIUS;
        this.bird.vy = 0;
      }

      // Ground collision
      const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      if (this.bird.y + CONFIG.BIRD_RADIUS >= groundY) {
        this.bird.y = groundY - CONFIG.BIRD_RADIUS;
        this._triggerGameOver();
        return;
      }

      // Pipe movement & spawning
      for (const pipe of this.pipes) {
        pipe.x -= speed * dt;
        if (pipe.moveAmp > 0) {
          pipe.gapY = pipe.baseY + Math.sin(this.elapsed * pipe.moveSpeed + pipe.phase) * pipe.moveAmp;
        }

        // Score check
        if (!pipe.passed && pipe.x + CONFIG.PIPE_WIDTH < this.bird.x) {
          pipe.passed = true;
          this._onPointScored();
        }

        // Collision check (circle vs pipe rects with forgiving 2px inset)
        if (this._checkPipeCollision(pipe, groundY)) {
          this._triggerGameOver();
          return;
        }
      }

      // Remove offscreen pipes & spawn new ones
      if (this.pipes.length > 0 && this.pipes[0].x + CONFIG.PIPE_WIDTH < -20) {
        this.pipes.shift();
      }
      const lastPipe = this.pipes[this.pipes.length - 1];
      if (!lastPipe || lastPipe.x < CONFIG.WIDTH - CONFIG.PIPE_SPACING) {
        this._spawnPipe(lastPipe ? lastPipe.x + CONFIG.PIPE_SPACING : CONFIG.WIDTH + 40);
      }
    }

    _onPointScored() {
      const prevMedal = getMedalForScore(this.score);
      this.score += 1;
      const newMedal = getMedalForScore(this.score);
      this._updateHud();

      this.popups.push({
        x: this.bird.x + 12,
        y: this.bird.y - 22,
        text: "+1",
        life: 0.65,
      });

      if (newMedal.id !== prevMedal.id && newMedal.id !== "none") {
        this.sound.playMilestone();
        this.milestoneBanner = {
          text: `${newMedal.label} MEDAL!`,
          life: 1.6,
        };
        this._spawnBurst(this.bird.x, this.bird.y, "#ffd166", 14);
      } else {
        this.sound.playScore();
      }
    }

    _checkPipeCollision(pipe, groundY) {
      const r = CONFIG.BIRD_RADIUS - 2; // Slight arcade forgiveness
      const bx = this.bird.x;
      const by = this.bird.y;

      const topHeight = pipe.gapY - pipe.gap / 2;
      const bottomY = pipe.gapY + pipe.gap / 2;

      // Top pipe rect: [pipe.x, 0, PIPE_WIDTH, topHeight]
      // Bottom pipe rect: [pipe.x, bottomY, PIPE_WIDTH, groundY - bottomY]
      return (
        this._circleRectCollide(bx, by, r, pipe.x, 0, CONFIG.PIPE_WIDTH, topHeight) ||
        this._circleRectCollide(bx, by, r, pipe.x, bottomY, CONFIG.PIPE_WIDTH, groundY - bottomY)
      );
    }

    _circleRectCollide(cx, cy, r, rx, ry, rw, rh) {
      const nearestX = Math.max(rx, Math.min(cx, rx + rw));
      const nearestY = Math.max(ry, Math.min(cy, ry + rh));
      const dx = cx - nearestX;
      const dy = cy - nearestY;
      return dx * dx + dy * dy < r * r;
    }

    // -----------------------------------------------------------------------
    // Canvas Rendering
    // -----------------------------------------------------------------------
    _draw() {
      const ctx = this.ctx;
      ctx.save();

      if (this.shakeTimer > 0) {
        const mag = (this.shakeTimer / 0.28) * 6;
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      this._drawSky(ctx);
      this._drawClouds(ctx);
      this._drawCityscape(ctx);
      this._drawPipes(ctx);
      this._drawGround(ctx);
      this._drawBird(ctx);
      this._drawParticles(ctx);
      this._drawPopups(ctx);

      if (this.state === "PLAYING") {
        this._drawLiveScore(ctx);
      }

      if (this.milestoneBanner) {
        this._drawMilestoneBanner(ctx);
      }

      if (this.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${this.flashAlpha})`;
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      }

      ctx.restore();
    }

    _drawSky(ctx) {
      // Shift sky palette smoothly as score climbs: Day -> Sunset -> Night
      const grad = ctx.createLinearGradient(0, 0, 0, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT);
      if (this.score < 15) {
        grad.addColorStop(0, "#1d3557");
        grad.addColorStop(1, "#457b9d");
      } else if (this.score < 35) {
        grad.addColorStop(0, "#2b193d");
        grad.addColorStop(1, "#c8553d");
      } else {
        grad.addColorStop(0, "#090d1e");
        grad.addColorStop(1, "#1b264f");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT);

      // Twinkling retro stars at higher scores
      if (this.score >= 15) {
        ctx.fillStyle = "rgba(255, 248, 214, 0.75)";
        const stars = [
          [42, 48], [115, 82], [190, 36], [260, 95],
          [330, 52], [365, 130], [78, 150], [225, 138],
        ];
        stars.forEach(([sx, sy], idx) => {
          const twinkle = Math.sin(this.elapsed * 3 + idx) > -0.2 ? 3 : 2;
          ctx.fillRect(sx, sy, twinkle, twinkle);
        });
      }
    }

    _drawClouds(ctx) {
      ctx.fillStyle = "rgba(244, 241, 222, 0.2)";
      const positions = [40, 175, 310];
      positions.forEach((baseX, i) => {
        const x = ((baseX - this.cloudOffset + CONFIG.WIDTH) % (CONFIG.WIDTH + 90)) - 45;
        const y = 78 + (i % 2) * 44;
        ctx.fillRect(x, y, 56, 16);
        ctx.fillRect(x + 10, y - 10, 34, 12);
      });
    }

    _drawCityscape(ctx) {
      const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const buildings = [
        { w: 34, h: 78 }, { w: 26, h: 52 }, { w: 42, h: 96 },
        { w: 30, h: 64 }, { w: 38, h: 86 }, { w: 28, h: 58 },
      ];
      const totalWidth = buildings.reduce((acc, b) => acc + b.w + 6, 0);

      for (let pass = 0; pass < 3; pass++) {
        let x = pass * totalWidth - (this.cityOffset % totalWidth);
        for (const b of buildings) {
          ctx.fillStyle = "#16213e";
          ctx.fillRect(x, groundY - b.h, b.w, b.h);
          ctx.fillStyle = "rgba(255, 209, 102, 0.25)";
          for (let wy = groundY - b.h + 8; wy < groundY - 12; wy += 14) {
            ctx.fillRect(x + 6, wy, 5, 6);
            if (b.w > 28) ctx.fillRect(x + b.w - 11, wy, 5, 6);
          }
          x += b.w + 6;
        }
      }
    }

    _drawPipes(ctx) {
      const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      for (const pipe of this.pipes) {
        const topH = Math.max(0, pipe.gapY - pipe.gap / 2);
        const bottomY = pipe.gapY + pipe.gap / 2;
        const bottomH = Math.max(0, groundY - bottomY);

        // Top pipe
        this._drawSinglePipe(ctx, pipe.x, 0, CONFIG.PIPE_WIDTH, topH, true);
        // Bottom pipe
        this._drawSinglePipe(ctx, pipe.x, bottomY, CONFIG.PIPE_WIDTH, bottomH, false);
      }
    }

    _drawSinglePipe(ctx, x, y, w, h, isTop) {
      if (h <= 0) return;

      // Main pipe body
      ctx.fillStyle = "#3ec767";
      ctx.fillRect(x, y, w, h);

      // Left highlight & right shadow for 8-bit depth
      ctx.fillStyle = "#7cf29c";
      ctx.fillRect(x + 4, y, 8, h);
      ctx.fillStyle = "#228b44";
      ctx.fillRect(x + w - 10, y, 10, h);

      // Outline
      ctx.strokeStyle = "#0b132b";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      // Pipe lip / cap
      const capH = 22;
      const capY = isTop ? y + h - capH : y;
      if (h >= capH) {
        ctx.fillStyle = "#52e08a";
        ctx.fillRect(x - 4, capY, w + 8, capH);
        ctx.fillStyle = "#228b44";
        ctx.fillRect(x + w - 8, capY, 12, capH);
        ctx.strokeRect(x - 4, capY, w + 8, capH);
      }
    }

    _drawGround(ctx) {
      const y = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      ctx.fillStyle = "#ded895";
      ctx.fillRect(0, y, CONFIG.WIDTH, CONFIG.GROUND_HEIGHT);

      // Top grass strip
      ctx.fillStyle = "#52e08a";
      ctx.fillRect(0, y, CONFIG.WIDTH, 14);

      // Scrolling chevron/stripe pattern
      ctx.fillStyle = "#38b366";
      for (let gx = -24; gx < CONFIG.WIDTH + 24; gx += 24) {
        ctx.fillRect(gx - this.groundOffset, y + 4, 12, 6);
      }

      // Ground top border
      ctx.fillStyle = "#0b132b";
      ctx.fillRect(0, y, CONFIG.WIDTH, 3);
      ctx.fillRect(0, y + 14, CONFIG.WIDTH, 3);
    }

    _drawBird(ctx) {
      ctx.save();
      ctx.translate(this.bird.x, this.bird.y);
      ctx.rotate(this.bird.rot);

      // Body
      ctx.fillStyle = "#ffd166";
      ctx.strokeStyle = "#0b132b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-15, -12, 30, 24, 6);
      ctx.fill();
      ctx.stroke();

      // Belly highlight
      ctx.fillStyle = "#fff3b0";
      ctx.fillRect(-10, -8, 16, 6);

      // Wing (flaps up/down)
      const wingY = this.bird.wingTimer > 0 ? -4 : 2;
      ctx.fillStyle = "#f4a261";
      ctx.fillRect(-10, wingY, 14, 9);
      ctx.strokeRect(-10, wingY, 14, 9);

      // Eye
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(4, -8, 9, 9);
      ctx.strokeRect(4, -8, 9, 9);
      ctx.fillStyle = "#0b132b";
      ctx.fillRect(9, -5, 3, 4);

      // Beak
      ctx.fillStyle = "#ff5964";
      ctx.fillRect(12, 0, 10, 7);
      ctx.strokeRect(12, 0, 10, 7);

      ctx.restore();
    }

    _drawParticles(ctx) {
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    _drawPopups(ctx) {
      ctx.font = 'bold 16px "Courier New", monospace';
      ctx.textAlign = "center";
      for (const pop of this.popups) {
        ctx.globalAlpha = Math.max(0, pop.life / 0.65);
        ctx.fillStyle = "#0b132b";
        ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
        ctx.fillStyle = "#ffd166";
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;
    }

    _drawLiveScore(ctx) {
      ctx.font = 'bold 42px "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = "#0b132b";
      ctx.fillText(String(this.score), CONFIG.WIDTH / 2 + 3, 63);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(this.score), CONFIG.WIDTH / 2, 60);
    }

    _drawMilestoneBanner(ctx) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.milestoneBanner.life * 1.5);
      ctx.fillStyle = "rgba(11, 14, 26, 0.85)";
      ctx.fillRect(70, 86, 260, 32);
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 2;
      ctx.strokeRect(70, 86, 260, 32);

      ctx.font = 'bold 14px "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffd166";
      ctx.fillText(this.milestoneBanner.text, CONFIG.WIDTH / 2, 107);
      ctx.restore();
    }
  }

  // =========================================================================
  // 5. BOOTSTRAP
  // =========================================================================
  window.addEventListener("DOMContentLoaded", () => {
    new FlappyGame();
  });
})();
