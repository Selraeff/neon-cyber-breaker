import { sfx } from './audio.js';
import { ParticleSystem, ScreenShake } from './particles.js';

// Safe localStorage wrapper for restricted sandbox iframes (e.g. YouTube Playables)
const safeStorage = {
  getItem(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch (e) {
      console.warn("Storage read blocked:", e);
    }
    return null;
  },
  setItem(key, value) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch (e) {
      console.warn("Storage write blocked:", e);
    }
  }
};

// Session fallback for when localStorage is blocked in sandboxed iframes
let sessionHighScore = null;
let sessionLeaderboard = null;

// Virtual Screen Dimensions (Preserves game math scaling across viewports)
const V_WIDTH = 800;
const V_HEIGHT = 1000;

// Game State Enum
const STATES = {
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  GAMEOVER: 'GAMEOVER',
  SETTINGS: 'SETTINGS',
  LEADERBOARD: 'LEADERBOARD',
  NAMEINPUT: 'NAMEINPUT'
};

const TRANSLATIONS = {
  tr: {
    playGame: "OYUNU OYNA",
    leaderboard: "LİDERLİK TABLOSU",
    settings: "AYARLAR",
    back: "GERİ",
    playAgain: "TEKRAR OYNA",
    mainMenu: "ANA MENÜ",
    soundEffects: "SES EFEKTLERİ",
    screenShake: "EKRAN SALLANTISI",
    enterUsername: "KULLANICI ADI GİR",
    startGame: "OYUNA BAŞLA",
    playerNamePlaceholder: "OYUNCU",
    topBreakers: "EN İYİLER",
    noRecordsYet: "KAYITLI SKOR YOK",
    gameOver: "OYUN BİTTİ",
    finalScore: "TOPLAM SKOR",
    newHighScore: "YENİ REKOR!",
    hudScore: "SKOR",
    hudLives: "CAN",
    hudLevel: "SEVİYE",
    expandPaddle: "GENİŞ RAKET",
    laserCannons: "LAZER TOPLARI",
    slowMotion: "AĞIR ÇEKİM",
    tapToLaunch: "FIRLATMAK İÇİN DOKUN VEYA BOŞLUĞA BAS",
    highScore: "EN YÜKSEK SKOR: "
  },
  en: {
    playGame: "PLAY GAME",
    leaderboard: "LEADERBOARD",
    settings: "SETTINGS",
    back: "BACK",
    playAgain: "PLAY AGAIN",
    mainMenu: "MAIN MENU",
    soundEffects: "SOUND EFFECTS",
    screenShake: "SCREEN SHAKE",
    enterUsername: "ENTER USERNAME",
    startGame: "START GAME",
    playerNamePlaceholder: "PLAYER",
    topBreakers: "TOP BREAKERS",
    noRecordsYet: "NO RECORDS YET",
    gameOver: "GAME OVER",
    finalScore: "FINAL SCORE",
    newHighScore: "NEW HIGH SCORE!",
    hudScore: "SCORE",
    hudLives: "LIVES",
    hudLevel: "LEVEL",
    expandPaddle: "EXPAND PADDLE",
    laserCannons: "LASER CANNONS",
    slowMotion: "SLOW MOTION",
    tapToLaunch: "TAP OR SPACE TO LAUNCH",
    highScore: "HIGH SCORE: "
  }
};

class Game {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.ctx = this.canvas.getContext('2d');
    
    // Systems
    this.particles = new ParticleSystem();
    this.shake = new ScreenShake();
    
    // State
    this.state = STATES.MENU;
    this.score = 0;
    
    // Load highscore with session fallback
    if (sessionHighScore === null) {
      sessionHighScore = parseInt(safeStorage.getItem('cyberbreaker_highscore')) || 0;
    }
    this.highScore = sessionHighScore;
    this.lives = 3;
    this.level = 1;
    this.maxLevels = 10;
    this.playerName = 'PLAYER';
    this.isPausedBySystem = false;

    // Detect Language from YouTube or Browser
    this.lang = 'en';
    if (typeof ytgame !== 'undefined' && ytgame.system && ytgame.system.getLanguage) {
      try {
        const ytLang = ytgame.system.getLanguage();
        if (ytLang) this.lang = ytLang.split('-')[0].toLowerCase();
      } catch (e) {
        console.warn("Could not get YouTube language", e);
      }
    } else {
      const navLang = navigator.language || navigator.userLanguage;
      if (navLang) this.lang = navLang.split('-')[0].toLowerCase();
    }
    if (!TRANSLATIONS[this.lang]) this.lang = 'en';

    // Apply Localization
    this.applyLocalization();
    
    // Gameplay variables
    this.balls = [];
    this.bricks = [];
    this.powerups = [];
    this.lasers = [];
    this.ballLaunched = false;
    
    // Paddle Object
    this.paddle = {
      x: V_WIDTH / 2 - 75,
      y: V_HEIGHT - 80,
      width: 150,
      targetWidth: 150, // For smooth expansion transition
      height: 18,
      speed: 12,
      color: '#00f3ff',
      laserActive: false,
      laserTimer: 0,
      laserMaxDuration: 8000, // 8 seconds
      lastShot: 0,
      shieldActive: false
    };

    // Keyboard State
    this.keys = {};
    
    // Touch / Mouse Pointer State
    this.pointerX = null;
    this.isPointerDown = false;

    // Resizing
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    // Settings
    this.soundEnabled = true;
    this.shakeEnabled = true;

    // Initialization
    this.initDOM();
    this.initControls();
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());
    
    // Trigger YouTube Playables: First Frame Ready
    this.signalFirstFrame();

    // YouTube System Event hooks
    this.initSystemEvents();

    this.gameReadySignaled = false;

    // Start Game Loop
    this.lastTime = 0;
    requestAnimationFrame((t) => this.gameLoop(t));
  }

  // SDK Helper: Signals YouTube Playables that the first frame has rendered
  signalFirstFrame() {
    console.log("YouTube Playables SDK: Calling firstFrameReady");
    if (typeof ytgame !== 'undefined' && ytgame.game && ytgame.game.firstFrameReady) {
      try {
        ytgame.game.firstFrameReady();
      } catch (err) {
        console.error("Error calling firstFrameReady:", err);
      }
    }
  }

  // SDK Helper: Signals YouTube Playables that the game is fully ready for play
  signalGameReady() {
    console.log("YouTube Playables SDK: Calling gameReady");
    if (typeof ytgame !== 'undefined' && ytgame.game && ytgame.game.gameReady) {
      try {
        ytgame.game.gameReady();
      } catch (err) {
        console.error("Error calling gameReady:", err);
      }
    }
  }

  // SDK Helper: Registers pause and resume callback listeners
  initSystemEvents() {
    if (typeof ytgame !== 'undefined' && ytgame.system) {
      try {
        ytgame.system.onPause(() => {
          console.log("YouTube Playables SDK: onPause event triggered");
          this.isPausedBySystem = true;
          sfx.toggle(false); // Mute synth audio
        });

        ytgame.system.onResume(() => {
          console.log("YouTube Playables SDK: onResume event triggered");
          this.isPausedBySystem = false;
          sfx.toggle(this.soundEnabled); // Restore sound setting
        });
      } catch (err) {
        console.error("YouTube Playables SDK: Error initializing system event listeners:", err);
      }
    }
  }

  initDOM() {
    // Buttons
    document.getElementById('start-btn').addEventListener('click', () => {
      sfx.init();
      sfx.playPaddleHit();
      this.showScreen(STATES.NAMEINPUT);
    });

    document.getElementById('name-submit-btn').addEventListener('click', () => {
      sfx.playPaddleHit();
      const input = document.getElementById('player-name-input');
      this.playerName = input.value.trim().toUpperCase() || 'PLAYER';
      this.startGame();
    });

    document.getElementById('settings-btn').addEventListener('click', () => {
      sfx.init();
      sfx.playWallHit();
      this.showScreen(STATES.SETTINGS);
    });

    document.getElementById('settings-back-btn').addEventListener('click', () => {
      sfx.playWallHit();
      this.showScreen(STATES.MENU);
    });

    document.getElementById('leaderboard-btn').addEventListener('click', () => {
      sfx.init();
      sfx.playWallHit();
      this.showScreen(STATES.LEADERBOARD);
    });

    document.getElementById('leaderboard-back-btn').addEventListener('click', () => {
      sfx.playWallHit();
      this.showScreen(STATES.MENU);
    });

    document.getElementById('restart-btn').addEventListener('click', () => {
      sfx.playPaddleHit();
      this.startGame();
    });

    document.getElementById('menu-btn').addEventListener('click', () => {
      sfx.playWallHit();
      this.showScreen(STATES.MENU);
    });

    // Toggle Settings
    const soundToggle = document.getElementById('sound-toggle');
    soundToggle.addEventListener('change', (e) => {
      this.soundEnabled = e.target.checked;
      sfx.toggle(this.soundEnabled);
      if (this.soundEnabled) sfx.playPaddleHit();
    });

    const shakeToggle = document.getElementById('shake-toggle');
    shakeToggle.addEventListener('change', (e) => {
      this.shakeEnabled = e.target.checked;
      this.shake.enabled = this.shakeEnabled;
    });

    // High Score UI
    document.getElementById('menu-high-score').innerText = this.pad(this.highScore);
  }

  showScreen(state) {
    this.state = state;
    
    // Hide all overlays
    document.getElementById('main-menu').classList.remove('active');
    document.getElementById('settings-menu').classList.remove('active');
    document.getElementById('name-menu').classList.remove('active');
    document.getElementById('leaderboard-menu').classList.remove('active');
    document.getElementById('game-over').classList.remove('active');
    document.getElementById('hud').classList.remove('active');

    if (state === STATES.MENU) {
      document.getElementById('main-menu').classList.add('active');
      document.getElementById('menu-high-score').innerText = this.pad(this.highScore);
    } else if (state === STATES.SETTINGS) {
      document.getElementById('settings-menu').classList.add('active');
    } else if (state === STATES.NAMEINPUT) {
      document.getElementById('name-menu').classList.add('active');
      const input = document.getElementById('player-name-input');
      input.value = '';
      setTimeout(() => input.focus(), 150);
    } else if (state === STATES.LEADERBOARD) {
      document.getElementById('leaderboard-menu').classList.add('active');
      this.renderLocalLeaderboard();
    } else if (state === STATES.GAMEOVER) {
      document.getElementById('game-over').classList.add('active');
      document.getElementById('final-score').innerText = this.pad(this.score);
      
      const newHigh = this.score > this.highScore;
      if (newHigh) {
        this.highScore = this.score;
        sessionHighScore = this.score;
        safeStorage.setItem('cyberbreaker_highscore', this.highScore);
        document.getElementById('new-high-score-badge').style.display = 'inline-block';
      } else {
        document.getElementById('new-high-score-badge').style.display = 'none';
      }
    } else if (state === STATES.PLAYING) {
      document.getElementById('hud').classList.add('active');
    }
  }

  resizeCanvas() {
    const w = window.innerWidth;
    const h = window.innerHeight;

    // Calculate aspect ratios
    const targetAspect = V_WIDTH / V_HEIGHT;
    const windowAspect = w / h;

    if (windowAspect > targetAspect) {
      // Screen is wider than target aspect ratio (bars on side)
      this.canvas.height = h;
      this.canvas.width = h * targetAspect;
      this.scale = h / V_HEIGHT;
      this.offsetX = (w - this.canvas.width) / 2;
      this.offsetY = 0;
    } else {
      // Screen is taller than target aspect ratio (bars on top/bottom)
      this.canvas.width = w;
      this.canvas.height = w / targetAspect;
      this.scale = w / V_WIDTH;
      this.offsetX = 0;
      this.offsetY = (h - this.canvas.height) / 2;
    }

    // Apply positioning styles to canvas to center it
    this.canvas.style.position = 'absolute';
    this.canvas.style.left = `${this.offsetX}px`;
    this.canvas.style.top = `${this.offsetY}px`;
    this.canvas.style.width = `${this.canvas.width}px`;
    this.canvas.style.height = `${this.canvas.height}px`;

    // Align HUD & Menu Overlays properly to match canvas position
    const hud = document.getElementById('hud');
    hud.style.width = `${this.canvas.width}px`;
    hud.style.height = `${this.canvas.height}px`;
    hud.style.left = `${this.offsetX}px`;
    hud.style.top = `${this.offsetY}px`;

    const overlays = document.querySelectorAll('.overlay');
    overlays.forEach(overlay => {
      overlay.style.width = `${this.canvas.width}px`;
      overlay.style.height = `${this.canvas.height}px`;
      overlay.style.left = `${this.offsetX}px`;
      overlay.style.top = `${this.offsetY}px`;
    });
  }

  initControls() {
    // Keyboard listeners
    window.addEventListener('keydown', (e) => {
      this.keys[e.key] = true;
      
      // Spacebar shoots lasers or launches ball
      if (e.key === ' ' && this.state === STATES.PLAYING) {
        e.preventDefault(); // Stop scrolling browser
        if (!this.ballLaunched) {
          this.launchBall();
        } else {
          this.shootLaser();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.key] = false;
    });

    // Pointer events (handles both mouse and touch input seamlessly)
    const handlePointerMove = (clientX) => {
      // Convert browser coordinate to Virtual Canvas coordinate
      const relativeX = clientX - this.offsetX;
      this.pointerX = relativeX / this.scale;
    };

    window.addEventListener('pointerdown', (e) => {
      this.isPointerDown = true;
      handlePointerMove(e.clientX);
      
      if (this.state === STATES.PLAYING) {
        if (!this.ballLaunched) {
          this.launchBall();
        } else {
          this.shootLaser();
        }
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (this.isPointerDown) {
        handlePointerMove(e.clientX);
      }
    });

    window.addEventListener('pointerup', () => {
      this.isPointerDown = false;
      this.pointerX = null;
    });

    window.addEventListener('pointercancel', () => {
      this.isPointerDown = false;
      this.pointerX = null;
    });
  }

  startGame() {
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.powerups = [];
    this.lasers = [];
    this.particles.clear();
    
    this.resetPaddle();
    this.loadLevel(this.level);
    this.showScreen(STATES.PLAYING);
    this.updateHUD();

    // Game is now running
  }

  resetPaddle() {
    this.paddle.x = V_WIDTH / 2 - 75;
    this.paddle.width = 150;
    this.paddle.targetWidth = 150;
    this.paddle.laserActive = false;
    this.paddle.shieldActive = false;
    this.updatePowerupHUD();
  }

  spawnBall(x, y, vx = 0, vy = -7, radius = 9) {
    this.balls.push({
      x: x,
      y: y,
      vx: vx,
      vy: vy,
      radius: radius,
      color: '#fff',
      trailTimer: 0
    });
  }

  resetBall() {
    this.balls = [];
    this.ballLaunched = false;
    this.spawnBall(this.paddle.x + this.paddle.width / 2, this.paddle.y - 9, 0, 0);
  }

  launchBall() {
    if (this.ballLaunched || this.balls.length === 0) return;
    this.ballLaunched = true;
    const ball = this.balls[0];
    ball.vx = (Math.random() - 0.5) * 4;
    ball.vy = -7;
    sfx.playPaddleHit();
  }

  loadLevel(levelNum) {
    this.resetBall();
    this.bricks = [];
    this.powerups = [];
    this.lasers = [];
    
    // Grid Setup
    let rows = 8;
    const cols = 9;
    const brickWidth = 72;
    const brickHeight = 24;
    const startX = (V_WIDTH - (cols * brickWidth + (cols - 1) * 8)) / 2;
    const startY = 120;

    // Cyberpunk Level Layout Schemes
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let health = 1;
        let scoreVal = 100;
        let color = '#ff007f'; // default magenta
        let spawn = true;

        if (levelNum === 1) {
          // Standard grid
          if (r >= 5) { spawn = false; continue; }
          health = r <= 1 ? 2 : 1;
          color = r <= 1 ? '#00f3ff' : r <= 3 ? '#ff007f' : '#ffb700';
        } else if (levelNum === 2) {
          // Space Invader layout pattern
          const pattern = [
            [0,0,1,0,0,0,1,0,0],
            [0,0,0,1,0,1,0,0,0],
            [0,0,1,1,1,1,1,0,0],
            [0,1,1,0,1,0,1,1,0],
            [1,1,1,1,1,1,1,1,1],
            [1,0,1,1,1,1,1,0,1],
            [1,0,1,0,0,0,1,0,1]
          ];
          if (r < pattern.length) {
            spawn = pattern[r][c] === 1;
            health = r === 4 ? 3 : r >= 5 ? 1 : 2;
            color = health === 3 ? '#00ff66' : health === 2 ? '#ffb700' : '#ff007f';
          } else {
            spawn = false;
          }
        } else if (levelNum === 3) {
          // Fortress Layout (shield layout around top)
          if (r >= 6) { spawn = false; continue; }
          const isEdge = r === 0 || c === 0 || c === cols - 1 || r === 5;
          const isCenter = r > 1 && r < 4 && c > 1 && c < cols - 2;
          if (isCenter) {
            spawn = (r === 2 && c === Math.floor(cols / 2));
            health = 3;
            color = '#ffb700';
          } else {
            spawn = isEdge;
            health = 2;
            color = '#00f3ff';
          }
        } else if (levelNum === 4) {
          // Spiral/Alternating pattern
          if (r >= 7) { spawn = false; continue; }
          const centerX = Math.floor(cols / 2);
          const centerY = 3;
          const dist = Math.abs(c - centerX) + Math.abs(r - centerY);
          spawn = dist % 2 === 0;
          health = dist === 0 ? 3 : dist === 2 ? 2 : 1;
          color = health === 3 ? '#00ff66' : health === 2 ? '#00f3ff' : '#ff007f';
        } else if (levelNum === 5) {
          // Level 5: Crossroads ("X" shape)
          if (r >= 7) { spawn = false; continue; }
          const diff = Math.abs(c - r);
          const sum = c + r;
          spawn = (diff === 1 || sum === cols - 1 || sum === cols - 2);
          health = r === 3 ? 3 : 1;
          color = health === 3 ? '#ffb700' : '#ff007f';
        } else if (levelNum === 6) {
          // Level 6: Heart shape
          const heart = [
            [0,1,1,0,0,0,1,1,0],
            [1,1,1,1,0,1,1,1,1],
            [1,1,1,1,1,1,1,1,1],
            [0,1,1,1,1,1,1,1,0],
            [0,0,1,1,1,1,1,0,0],
            [0,0,0,1,1,1,0,0,0],
            [0,0,0,0,1,0,0,0,0]
          ];
          if (r < heart.length) {
            spawn = heart[r][c] === 1;
            health = r <= 2 ? 2 : 1;
            color = r <= 1 ? '#ff007f' : '#b500ff';
          } else {
            spawn = false;
          }
        } else if (levelNum === 7) {
          // Level 7: Pyramid (triangle)
          if (r >= 6) { spawn = false; continue; }
          const limit = r;
          spawn = (c >= 4 - limit && c <= 4 + limit);
          health = r === 0 ? 3 : r <= 2 ? 2 : 1;
          color = health === 3 ? '#00ff66' : health === 2 ? '#ffb700' : '#00f3ff';
        } else if (levelNum === 8) {
          // Level 8: Hourglass
          if (r >= 7) { spawn = false; continue; }
          const limit = Math.abs(r - 3);
          spawn = (c >= 4 - limit && c <= 4 + limit);
          health = r === 3 ? 3 : 1;
          color = health === 3 ? '#ff007f' : '#00f3ff';
        } else if (levelNum === 9) {
          // Level 9: Checkerboard
          if (r >= 6) { spawn = false; continue; }
          spawn = (r + c) % 2 === 0;
          health = r <= 2 ? 2 : 1;
          color = spawn ? '#ffb700' : '#ff007f';
        } else {
          // Level 10: Cyber Grid (Final Challenge)
          if (r >= 6) { spawn = false; continue; }
          health = r % 2 === 0 ? 3 : 2;
          color = health === 3 ? '#00ff66' : '#00f3ff';
        }

        if (spawn) {
          this.bricks.push({
            x: startX + c * (brickWidth + 8),
            y: startY + r * (brickHeight + 8),
            width: brickWidth,
            height: brickHeight,
            maxHealth: health,
            health: health,
            color: color,
            scoreVal: scoreVal * health
          });
        }
      }
    }
  }

  shootLaser() {
    if (!this.paddle.laserActive) return;
    const now = Date.now();
    if (now - this.paddle.lastShot > 350) { // Cooldown of 350ms
      // Shoot two lasers from edges of the paddle
      this.lasers.push({ x: this.paddle.x + 10, y: this.paddle.y, vy: -12, color: '#ffb700' });
      this.lasers.push({ x: this.paddle.x + this.paddle.width - 10, y: this.paddle.y, vy: -12, color: '#ffb700' });
      sfx.playLaser();
      this.paddle.lastShot = now;
    }
  }

  spawnPowerup(x, y) {
    if (Math.random() > 0.85) { // 15% drop rate
      const types = ['P', 'M', 'L', 'S', 'T']; // Expand, Multi, Laser, Shield, SlowTime
      const colors = { P: '#00f3ff', M: '#ff007f', L: '#ffb700', S: '#00ff66', T: '#b500ff' };
      const type = types[Math.floor(Math.random() * types.length)];
      this.powerups.push({
        x: x,
        y: y,
        type: type,
        vy: 3.5,
        radius: 12,
        color: colors[type]
      });
    }
  }

  activatePowerup(type) {
    sfx.playPowerup();
    
    // Clean reset only for timed buffs
    if (['P', 'L', 'T'].includes(type)) {
      this.deactivatePowerups();
    }
    
    switch (type) {
      case 'P': // Expand paddle
        this.paddle.targetWidth = 220;
        // Keep tracking duration
        this.paddle.laserActive = false; // Mutually exclusive
        this.activePowerupType = 'P';
        this.powerupTimer = 10000; // 10s
        this.powerupMax = 10000;
        break;
      
      case 'M': // Multiball
        // Split all current balls into three
        const currentBalls = [...this.balls];
        currentBalls.forEach(ball => {
          this.spawnBall(ball.x, ball.y, ball.vx - 2, ball.vy - 1);
          this.spawnBall(ball.x, ball.y, ball.vx + 2, ball.vy - 1);
        });
        break;

      case 'L': // Laser shooting
        this.paddle.laserActive = true;
        this.paddle.targetWidth = 150; // shrink paddle back to standard
        this.activePowerupType = 'L';
        this.powerupTimer = this.paddle.laserMaxDuration;
        this.powerupMax = this.paddle.laserMaxDuration;
        break;

      case 'S': // Shield active
        this.paddle.shieldActive = true;
        break;

      case 'T': // Slow Time
        this.balls.forEach(ball => {
          // Slow down velocity slightly
          ball.vx *= 0.65;
          ball.vy *= 0.65;
        });
        this.activePowerupType = 'T';
        this.powerupTimer = 8000; // 8s
        this.powerupMax = 8000;
        break;
    }

    this.updatePowerupHUD();
  }

  deactivatePowerups() {
    this.paddle.targetWidth = 150;
    this.paddle.laserActive = false;
    this.activePowerupType = null;
    this.updatePowerupHUD();
  }

  updateHUD() {
    document.getElementById('hud-score').innerText = this.pad(this.score);
    document.getElementById('hud-level').innerText = this.pad(this.level, 2);
    
    // Refresh lives display
    const livesDiv = document.getElementById('hud-lives');
    livesDiv.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const node = document.createElement('div');
      node.className = `life-node ${i >= this.lives ? 'lost' : ''}`;
      livesDiv.appendChild(node);
    }
  }

  updatePowerupHUD() {
    const pContainer = document.getElementById('powerup-hud');
    const pName = document.getElementById('powerup-name');
    const pBar = document.getElementById('powerup-bar');

    if (this.activePowerupType && this.powerupTimer > 0) {
      pContainer.classList.remove('hidden');
      const t = TRANSLATIONS[this.lang];
      const names = { P: t.expandPaddle, L: t.laserCannons, T: t.slowMotion };
      pName.innerText = names[this.activePowerupType] || 'POWER ACTIVE';
      const pct = (this.powerupTimer / this.powerupMax) * 100;
      pBar.style.width = `${pct}%`;
      // Color matching the powerup
      const colors = { P: '#00f3ff', L: '#ffb700', T: '#b500ff' };
      pBar.style.backgroundColor = colors[this.activePowerupType];
      pBar.style.boxShadow = `0 0 8px ${colors[this.activePowerupType]}`;
    } else {
      pContainer.classList.add('hidden');
    }
  }

  pad(num, size = 6) {
    let s = num + "";
    while (s.length < size) s = "0" + s;
    return s;
  }

  // Update Game Logic
  update(dt) {
    this.shake.update();

    // 1. Move Paddle smoothly towards target pointer x position or keyboard input
    let moveDir = 0;
    if (this.keys['ArrowLeft'] || this.keys['a'] || this.keys['A']) {
      moveDir = -1;
    } else if (this.keys['ArrowRight'] || this.keys['d'] || this.keys['D']) {
      moveDir = 1;
    }

    if (moveDir !== 0) {
      this.paddle.x += moveDir * this.paddle.speed;
    } else if (this.pointerX !== null) {
      // Smooth centering of paddle to input pointer X coordinate
      const targetX = this.pointerX - this.paddle.width / 2;
      this.paddle.x += (targetX - this.paddle.x) * 0.35; // lerp ease
    }

    // Smoothly scale paddle width
    if (Math.abs(this.paddle.width - this.paddle.targetWidth) > 1) {
      this.paddle.x -= (this.paddle.targetWidth - this.paddle.width) / 2; // Keep center stable
      this.paddle.width += (this.paddle.targetWidth - this.paddle.width) * 0.1;
    }

    // Clamp paddle within walls
    this.paddle.x = Math.max(10, Math.min(V_WIDTH - this.paddle.width - 10, this.paddle.x));

    // 2. Update Power-up Buff Duration timers
    if (this.activePowerupType && this.powerupTimer > 0) {
      this.powerupTimer -= dt;
      if (this.powerupTimer <= 0) {
        this.deactivatePowerups();
      } else {
        this.updatePowerupHUD();
      }
    }

    // 3. Move and Update Lasers
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.y += l.vy;

      // Off-screen check
      if (l.y < 0) {
        this.lasers.splice(i, 1);
        continue;
      }

      // Check collision with bricks
      let hit = false;
      for (let j = this.bricks.length - 1; j >= 0; j--) {
        const b = this.bricks[j];
        if (l.x >= b.x && l.x <= b.x + b.width && l.y >= b.y && l.y <= b.y + b.height) {
          hit = true;
          this.hitBrick(b, j, l.x, l.y);
          break;
        }
      }

      if (hit) {
        this.lasers.splice(i, 1);
      }
    }

    // 4. Move and Update Powerups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const p = this.powerups[i];
      p.y += p.vy;

      // Bottom boundary drop check
      if (p.y - p.radius > V_HEIGHT) {
        this.powerups.splice(i, 1);
        continue;
      }

      // Check collision with paddle
      const paddleCenterY = this.paddle.y + this.paddle.height / 2;
      const isWithinX = p.x >= this.paddle.x && p.x <= this.paddle.x + this.paddle.width;
      const isWithinY = p.y + p.radius >= this.paddle.y && p.y - p.radius <= this.paddle.y + this.paddle.height;

      if (isWithinX && isWithinY) {
        this.activatePowerup(p.type);
        this.powerups.splice(i, 1);
      }
    }

    // 5. Update Ball Physics and Interactions
    if (!this.ballLaunched && this.balls.length > 0) {
      const b = this.balls[0];
      b.x = this.paddle.x + this.paddle.width / 2;
      b.y = this.paddle.y - b.radius;
    } else {
      for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];

      // Spawn movement trails
      b.trailTimer += dt;
      if (b.trailTimer > 35) { // Spawn trace spark every 35ms
        this.particles.spawnTrail(b.x, b.y, this.paddle.color);
        b.trailTimer = 0;
      }

      // Apply displacement
      b.x += b.vx;
      b.y += b.vy;

      // Speed limits (Ensure balls don't fly too slow/fast breaking physics)
      const curSpeed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      const minSpeed = 5;
      const maxSpeed = this.activePowerupType === 'T' ? 6 : 14;
      
      if (curSpeed < minSpeed && curSpeed > 0) {
        const factor = minSpeed / curSpeed;
        b.vx *= factor;
        b.vy *= factor;
      } else if (curSpeed > maxSpeed) {
        const factor = maxSpeed / curSpeed;
        b.vx *= factor;
        b.vy *= factor;
      }

      // Wall bounces (Left & Right)
      if (b.x - b.radius <= 10) {
        b.x = 10 + b.radius;
        b.vx = -b.vx;
        sfx.playWallHit();
        this.particles.spawnExplosion(b.x, b.y, '#fff', 3, 0.5);
      } else if (b.x + b.radius >= V_WIDTH - 10) {
        b.x = V_WIDTH - 10 - b.radius;
        b.vx = -b.vx;
        sfx.playWallHit();
        this.particles.spawnExplosion(b.x, b.y, '#fff', 3, 0.5);
      }

      // Ceiling bounce
      if (b.y - b.radius <= 10) {
        b.y = 10 + b.radius;
        b.vy = -b.vy;
        sfx.playWallHit();
        this.particles.spawnExplosion(b.x, b.y, '#fff', 3, 0.5);
      }

      // Bottom death boundary / Shield bounce
      if (b.y + b.radius >= V_HEIGHT) {
        if (this.paddle.shieldActive) {
          b.y = V_HEIGHT - b.radius - 10;
          b.vy = -Math.abs(b.vy);
          this.paddle.shieldActive = false;
          sfx.playPaddleHit();
          this.shake.trigger(10, 20);
          this.particles.spawnExplosion(b.x, V_HEIGHT - 5, '#00ff66', 20, 2);
          continue;
        }

        // Remove ball
        this.balls.splice(i, 1);
        continue;
      }

      // Paddle Collision bounce logic
      if (b.vy > 0 &&
          b.y + b.radius >= this.paddle.y &&
          b.y - b.radius <= this.paddle.y + this.paddle.height &&
          b.x + b.radius >= this.paddle.x &&
          b.x - b.radius <= this.paddle.x + this.paddle.width) {
        
        b.y = this.paddle.y - b.radius; // Push above paddle
        
        // Calculate hit position relative to paddle center to alter bounce vector angle
        const paddleCenter = this.paddle.x + this.paddle.width / 2;
        const relativeHitX = b.x - paddleCenter;
        
        // Normalize hit ratio (-1 to 1)
        const hitPct = relativeHitX / (this.paddle.width / 2);
        
        // Bounce vector calculation
        const baseSpeed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        const maxBounceAngle = 60 * Math.PI / 180; // 60 degrees maximum
        const bounceAngle = hitPct * maxBounceAngle;

        b.vx = baseSpeed * Math.sin(bounceAngle);
        b.vy = -baseSpeed * Math.cos(bounceAngle);
        
        sfx.playPaddleHit();
        this.particles.spawnExplosion(b.x, b.y, this.paddle.color, 6, 0.8);
        this.shake.trigger(2, 5);
        continue;
      }

      // Brick Collision solver
      for (let j = this.bricks.length - 1; j >= 0; j--) {
        const br = this.bricks[j];
        
        // AABB Aprox check
        if (b.x + b.radius >= br.x &&
            b.x - b.radius <= br.x + br.width &&
            b.y + b.radius >= br.y &&
            b.y - b.radius <= br.y + br.height) {
          
          // Determine collision direction axis to flip velocity component
          const prevBallX = b.x - b.vx;
          const prevBallY = b.y - b.vy;

          if (prevBallY + b.radius <= br.y) {
            // Hit Top Side
            b.y = br.y - b.radius;
            b.vy = -Math.abs(b.vy);
          } else if (prevBallY - b.radius >= br.y + br.height) {
            // Hit Bottom Side
            b.y = br.y + br.height + b.radius;
            b.vy = Math.abs(b.vy);
          } else if (prevBallX + b.radius <= br.x) {
            // Hit Left Side
            b.x = br.x - b.radius;
            b.vx = -Math.abs(b.vx);
          } else {
            // Hit Right Side
            b.x = br.x + br.width + b.radius;
            b.vx = Math.abs(b.vx);
          }

          this.hitBrick(br, j, b.x, b.y);
          break; // break brick loop for this ball to prevent double hits
        }
      }
    }
    } // Closes the else block

    // 6. Handle Life Loss / Game Over / Level Complete states
    if (this.balls.length === 0) {
      this.lives--;
      this.deactivatePowerups();
      this.updateHUD();
      
      if (this.lives <= 0) {
        sfx.playGameOver();
        this.submitScoreToYouTube(this.score);
        this.saveToLocalLeaderboard(this.score);
        this.showScreen(STATES.GAMEOVER);
      } else {
        sfx.playGameOver();
        this.shake.trigger(12, 25);
        this.resetBall();
      }
    }

    // Level progression check
    if (this.bricks.length === 0 && this.state === STATES.PLAYING) {
      this.level++;
      if (this.level > this.maxLevels) {
        // Victory! Roll back to level 1 with speed boosts
        this.level = 1;
      }
      this.loadLevel(this.level);
      this.updateHUD();
      sfx.playPowerup();
      this.shake.trigger(8, 15);
    }

    // Update particles
    this.particles.update();
  }

  // Handle Brick Collision hits
  hitBrick(brick, index, contactX, contactY) {
    brick.health--;
    
    if (brick.health <= 0) {
      // Destructed
      this.bricks.splice(index, 1);
      this.score += brick.scoreVal;
      this.updateHUD();
      
      sfx.playBrickDestroy(brick.maxHealth >= 3);
      this.particles.spawnExplosion(contactX, contactY, brick.color, 15, 1.2);
      this.shake.trigger(brick.maxHealth * 3, 10);
      
      // Spawn floating Power-ups
      this.spawnPowerup(brick.x + brick.width / 2, brick.y + brick.height);
    } else {
      // Hit but not broken
      sfx.playWallHit();
      this.shake.trigger(2, 6);
      this.particles.spawnExplosion(contactX, contactY, brick.color, 4, 0.6);
      
      // Shift brick color slightly to show damage
      brick.color = this.adjustColorBrightness(brick.color, -30);
    }
  }

  // Helper utility to make brick colors darker/brighter on damage
  adjustColorBrightness(hex, percent) {
    let num = parseInt(hex.replace("#",""), 16),
        amt = Math.round(2.55 * percent),
        R = (num >> 16) + amt,
        G = (num >> 8 & 0x00FF) + amt,
        B = (num & 0x0000FF) + amt;
    return "#" + (0x1000000 + (R<255?R<0?0:R:255)*0x10000 + (G<255?G<0?0:G:255)*0x100 + (B<255?B<0?0:B:255)).toString(16).slice(1);
  }

  // Rendering Loop
  draw() {
    this.ctx.save();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Apply scale matrix to fit canvas resolution coordinates
    this.ctx.scale(this.scale, this.scale);

    // Apply Screen Shake translates
    this.shake.apply(this.ctx);

    // Draw Background Grid (cyberpunk look)
    this.drawBackgroundGrid();

    // Draw Shield Barrier
    if (this.paddle.shieldActive) {
      this.ctx.save();
      this.ctx.strokeStyle = '#00ff66';
      this.ctx.lineWidth = 4;
      this.ctx.shadowBlur = 15;
      this.ctx.shadowColor = '#00ff66';
      this.ctx.beginPath();
      this.ctx.moveTo(10, V_HEIGHT - 6);
      this.ctx.lineTo(V_WIDTH - 10, V_HEIGHT - 6);
      this.ctx.stroke();
      this.ctx.restore();
    }

    // Draw Bricks
    this.bricks.forEach(b => {
      this.ctx.save();
      this.ctx.fillStyle = b.color;
      this.ctx.shadowBlur = 10;
      this.ctx.shadowColor = b.color;
      this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      this.ctx.lineWidth = 1;

      // Rounded neon rect
      this.drawRoundedRect(this.ctx, b.x, b.y, b.width, b.height, 4);
      this.ctx.fill();
      this.ctx.stroke();

      // Inner specular light highlight
      this.ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      this.ctx.fillRect(b.x + 2, b.y + 2, b.width - 4, 3);
      this.ctx.restore();
    });

    // Draw Lasers
    this.lasers.forEach(l => {
      this.ctx.save();
      this.ctx.fillStyle = l.color;
      this.ctx.shadowBlur = 15;
      this.ctx.shadowColor = l.color;
      this.ctx.fillRect(l.x - 2, l.y - 12, 4, 16);
      this.ctx.restore();
    });

    // Draw Powerups
    this.powerups.forEach(p => {
      this.ctx.save();
      this.ctx.fillStyle = p.color;
      this.ctx.shadowBlur = 12;
      this.ctx.shadowColor = p.color;
      
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      this.ctx.fill();

      // Write letter centered inside symbol
      this.ctx.fillStyle = '#000';
      this.ctx.font = 'bold 12px Orbitron';
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(p.type, p.x, p.y);
      this.ctx.restore();
    });

    // Draw Paddle
    this.ctx.save();
    this.ctx.fillStyle = this.paddle.color;
    this.ctx.shadowBlur = 15;
    this.ctx.shadowColor = this.paddle.color;
    
    // Draw outer frame
    this.drawRoundedRect(this.ctx, this.paddle.x, this.paddle.y, this.paddle.width, this.paddle.height, 6);
    this.ctx.fill();

    // Specular highlight line
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    this.ctx.fillRect(this.paddle.x + 8, this.paddle.y + 3, this.paddle.width - 16, 2);

    // Laser nozzles if active
    if (this.paddle.laserActive) {
      this.ctx.fillStyle = '#ffb700';
      this.ctx.shadowColor = '#ffb700';
      this.ctx.fillRect(this.paddle.x + 8, this.paddle.y - 6, 6, 6);
      this.ctx.fillRect(this.paddle.x + this.paddle.width - 14, this.paddle.y - 6, 6, 6);
    }
    this.ctx.restore();

    // Draw Balls
    this.balls.forEach(b => {
      this.ctx.save();
      this.ctx.fillStyle = b.color;
      this.ctx.shadowBlur = 10;
      this.ctx.shadowColor = '#fff';
      
      this.ctx.beginPath();
      this.ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.restore();
    });

    // Draw Particle System
    this.particles.draw(this.ctx);

    // Border borders
    this.ctx.save();
    this.ctx.strokeStyle = 'rgba(0, 243, 255, 0.3)';
    this.ctx.lineWidth = 10;
    this.ctx.strokeRect(5, 5, V_WIDTH - 10, V_HEIGHT - 10);
    this.ctx.restore();

    // Draw Launch Prompt & Aiming Line
    if (!this.ballLaunched && this.state === STATES.PLAYING) {
      // Draw dotted vertical alignment line
      this.ctx.save();
      this.ctx.strokeStyle = 'rgba(0, 243, 255, 0.4)';
      this.ctx.lineWidth = 2;
      this.ctx.setLineDash([8, 8]);
      this.ctx.beginPath();
      this.ctx.moveTo(this.balls[0].x, this.balls[0].y);
      this.ctx.lineTo(this.balls[0].x, this.balls[0].y - 200);
      this.ctx.stroke();
      this.ctx.restore();

      // Pulsing Text
      this.ctx.save();
      this.ctx.fillStyle = '#fff';
      this.ctx.shadowBlur = 12;
      this.ctx.shadowColor = '#00f3ff';
      this.ctx.font = 'bold 20px Orbitron';
      this.ctx.textAlign = 'center';
      
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 150);
      this.ctx.globalAlpha = pulse;
      this.ctx.fillText(TRANSLATIONS[this.lang].tapToLaunch, V_WIDTH / 2, V_HEIGHT / 2 + 120);
      this.ctx.restore();
    }

    this.ctx.restore();
  }

  drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height - radius);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  drawBackgroundGrid() {
    this.ctx.save();
    this.ctx.strokeStyle = 'rgba(138, 138, 176, 0.04)';
    this.ctx.lineWidth = 1;
    
    // Vertical grid lines
    const gridSpacing = 40;
    for (let x = 10; x < V_WIDTH - 10; x += gridSpacing) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, 10);
      this.ctx.lineTo(x, V_HEIGHT - 10);
      this.ctx.stroke();
    }

    // Horizontal grid lines
    for (let y = 10; y < V_HEIGHT - 10; y += gridSpacing) {
      this.ctx.beginPath();
      this.ctx.moveTo(10, y);
      this.ctx.lineTo(V_WIDTH - 10, y);
      this.ctx.stroke();
    }
    
    // Cyberpunk ambient bottom gradient
    const grad = this.ctx.createLinearGradient(0, V_HEIGHT - 200, 0, V_HEIGHT);
    grad.addColorStop(0, 'rgba(8, 8, 15, 0)');
    grad.addColorStop(1, 'rgba(0, 243, 255, 0.04)');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(10, V_HEIGHT - 200, V_WIDTH - 20, 200);

    this.ctx.restore();
  }

  // Standard high precision requestAnimationFrame game loop
  gameLoop(currentTime) {
    if (!this.lastTime) this.lastTime = currentTime;
    let dt = currentTime - this.lastTime;
    
    // Guard against massive frame jumps if browser goes inactive
    if (dt > 100) dt = 16.66;
    
    this.lastTime = currentTime;

    if (this.state === STATES.PLAYING && !this.isPausedBySystem) {
      this.update(dt);
    }
    
    this.draw();
    
    // Signal Game Ready after the first render pass
    if (!this.gameReadySignaled) {
      this.signalGameReady();
      this.gameReadySignaled = true;
    }

    requestAnimationFrame((t) => this.gameLoop(t));
  }

  loadLocalLeaderboard() {
    if (sessionLeaderboard !== null) {
      return sessionLeaderboard;
    }
    try {
      sessionLeaderboard = JSON.parse(safeStorage.getItem('cyberbreaker_leaderboard')) || [];
      return sessionLeaderboard;
    } catch (e) {
      sessionLeaderboard = [];
      return [];
    }
  }

  saveToLocalLeaderboard(newScore) {
    if (newScore <= 0) return;
    const leaderboard = this.loadLocalLeaderboard();
    const entry = {
      name: this.playerName,
      score: newScore,
      date: new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
    };
    leaderboard.push(entry);
    leaderboard.sort((a, b) => b.score - a.score);
    const topScores = leaderboard.slice(0, 10);
    sessionLeaderboard = topScores;
    safeStorage.setItem('cyberbreaker_leaderboard', JSON.stringify(topScores));
  }

  renderLocalLeaderboard() {
    const listContainer = document.getElementById('leaderboard-list');
    if (!listContainer) return;

    listContainer.innerHTML = '';
    const leaderboard = this.loadLocalLeaderboard();

    if (leaderboard.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.style.color = 'var(--text-muted)';
      emptyMsg.style.fontFamily = 'var(--font-display)';
      emptyMsg.style.padding = '20px';
      emptyMsg.innerText = TRANSLATIONS[this.lang].noRecordsYet;
      listContainer.appendChild(emptyMsg);
      return;
    }

    leaderboard.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'leaderboard-row';

      const leftGroup = document.createElement('div');
      leftGroup.className = 'leaderboard-row-left';

      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.innerText = this.pad(index + 1, 2);

      const name = document.createElement('span');
      name.className = 'name';
      name.style.color = 'var(--primary-cyan)';
      name.style.marginRight = '15px';
      name.style.fontWeight = 'bold';
      name.innerText = item.name || 'CYBER';

      const score = document.createElement('span');
      score.className = 'score';
      score.innerText = this.pad(item.score);

      leftGroup.appendChild(rank);
      leftGroup.appendChild(name);
      leftGroup.appendChild(score);

      const date = document.createElement('span');
      date.className = 'date';
      date.innerText = item.date;

      row.appendChild(leftGroup);
      row.appendChild(date);
      listContainer.appendChild(row);
    });
  }

  async submitScoreToYouTube(score) {
    console.log("YouTube Playables SDK: Submitting score:", score);
    if (typeof ytgame !== 'undefined' && ytgame.engagement && ytgame.engagement.sendScore) {
      try {
        await ytgame.engagement.sendScore({ value: score });
        console.log("YouTube Playables SDK: Score submitted successfully!");
      } catch (err) {
        console.error("YouTube Playables SDK: Failed to submit score:", err);
      }
    }
  }

  // Apply localized translations to the DOM
  applyLocalization() {
    const t = TRANSLATIONS[this.lang];
    if (!t) return;

    // Main Menu
    document.getElementById('start-btn').innerText = t.playGame;
    document.getElementById('leaderboard-btn').innerText = t.leaderboard;
    document.getElementById('settings-btn').innerText = t.settings;
    document.querySelector('.high-score-display span').innerText = t.highScore;

    // Settings
    document.querySelector('#settings-menu h2').innerText = t.settings;
    document.querySelector('.settings-list .setting-item:nth-child(1) span').innerText = t.soundEffects;
    document.querySelector('.settings-list .setting-item:nth-child(2) span').innerText = t.screenShake;
    document.getElementById('settings-back-btn').innerText = t.back;

    // Name Menu
    document.querySelector('#name-menu h2').innerText = t.enterUsername;
    document.getElementById('player-name-input').placeholder = t.playerNamePlaceholder;
    document.getElementById('name-submit-btn').innerText = t.startGame;

    // Leaderboard
    document.querySelector('#leaderboard-menu h2').innerText = t.topBreakers;
    document.getElementById('leaderboard-back-btn').innerText = t.back;

    // Game Over
    document.querySelector('#game-over h2').innerText = t.gameOver;
    document.querySelector('.score-label').innerText = t.finalScore;
    document.getElementById('new-high-score-badge').innerText = t.newHighScore;
    document.getElementById('restart-btn').innerText = t.playAgain;
    document.getElementById('menu-btn').innerText = t.mainMenu;

    // HUD labels
    document.querySelector('.score-hud .hud-label').innerText = t.hudScore;
    document.querySelector('.lives-hud .hud-label').innerText = t.hudLives;
    document.querySelector('.level-hud .hud-label').innerText = t.hudLevel;
  }
}

// Instantiate game instance on load
window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
