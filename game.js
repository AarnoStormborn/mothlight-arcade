(() => {
  "use strict";

  // ---------- Setup ----------
  const W = 540, H = 960;
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  canvas.width = W;
  canvas.height = H;

  const app = document.getElementById("app");
  const overlay = document.getElementById("overlay");
  const overlayMsg = document.getElementById("overlay-msg");
  const startBtn = document.getElementById("start-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const muteBtn = document.getElementById("mute-btn");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");

  const BEST_KEY = "mothlight-arcade-best";
  let best = Number(localStorage.getItem(BEST_KEY)) || 0;
  bestEl.textContent = best;

  // ---------- Tuning ----------
  const GRAVITY = 1500;      // px/s^2
  const FLAP_VY = -470;      // px/s, set on each flutter
  const MOTH_R = 16;
  const PAIR_GAP_BASE = 230; // vertical opening between lamp-posts
  const POST_W = 58;
  const SPAWN_DIST = 300;    // px between post pairs
  const LANTERN_R = 11;

  // ---------- State ----------
  let state = "menu";        // menu | playing | paused | over
  let moth, posts, lanterns, motes, score, distance, speed, time, lastT, shake, flash;
  let muted = localStorage.getItem("mothlight-arcade-muted") === "1";
  let audio = null;
  let stars = [];

  function resetWorld() {
    moth = { x: W * 0.3, y: H * 0.5, vy: 0, tilt: 0, wing: 0, trail: [] };
    posts = [];
    lanterns = [];
    motes = [];
    score = 0;
    distance = 0;
    speed = 150;
    time = 0;
    shake = 0;
    flash = 0;
    scoreEl.textContent = "0";
    // Lay out the opening pairs spaced apart, starting just off-screen right.
    for (let i = 0; i < 4; i++) spawnPair(W + POST_W + i * SPAWN_DIST);
  }

  if (stars.length === 0) {
    for (let i = 0; i < 70; i++) {
      stars.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.4 + 0.3, s: Math.random() * 0.3 + 0.05, p: Math.random() * 6 });
    }
  }

  // Spawns a lamp-post pair with a gap, plus lanterns in the gap.
  // Posts scroll left-to-right? No: they scroll upward (moth goes right-forward).
  // Posts are placed at a given y (world y via scroll). We use a "rise" model: posts move down.
  function spawnPair(x) {
    const gap = Math.max(170, PAIR_GAP_BASE - Math.min(score, 60) * 0.8);
    const minC = 120 + gap / 2, maxC = H - 120 - gap / 2;
    const center = minC + Math.random() * (maxC - minC);
    // Alternate swing: some posts sway horizontally.
    const swing = score > 5 && Math.random() < 0.35;
    const p = {
      x, gapTop: center - gap / 2, gapBot: center + gap / 2,
      sway: swing ? (Math.random() * 18 + 10) : 0,
      swayPh: Math.random() * Math.PI * 2,
    };
    posts.push(p);
    // Lanterns: 3 in a vertical line in the middle of the gap, just after the post.
    for (let i = 0; i < 3; i++) {
      lanterns.push({
        x: p.x + POST_W / 2 + 70,
        ly: center + (i - 1) * 42,
        taken: false, ph: Math.random() * 6,
        parentPost: p,
        offsetY: (i - 1) * 42,
      });
    }
  }

  // ---------- Audio (synthesised, no files) ----------
  function ensureAudio() {
    if (audio || muted) return audio;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audio = new AC();
    return audio;
  }
  function tone(freq, dur = 0.12, type = "sine", vol = 0.12, slide = 0) {
    if (muted) return;
    const a = ensureAudio();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, a.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), a.currentTime + dur);
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur + 0.02);
  }
  const sfx = {
    flap: () => tone(420, 0.09, "triangle", 0.08, 180),
    chime: () => { const n = 880 + Math.random() * 200; tone(n, 0.18, "sine", 0.12); setTimeout(() => tone(n * 1.5, 0.14, "sine", 0.07), 60); },
    crash: () => tone(180, 0.45, "sawtooth", 0.14, -140),
    start: () => { tone(520, 0.1, "triangle", 0.09); setTimeout(() => tone(780, 0.14, "triangle", 0.09), 90); },
  };

  // ---------- Controls ----------
  function flutter() {
    if (state === "menu" || state === "over") { start(); }
    if (state !== "playing") return;
    moth.vy = FLAP_VY;
    moth.wing = 1;
    sfx.flap();
  }

  function start() {
    resetWorld();
    state = "playing";
    app.className = "playing";
    overlay.classList.add("hidden");
    sfx.start();
    lastT = performance.now();
  }

  function togglePause() {
    if (state === "playing") { state = "paused"; app.className = "paused"; showOverlay("Paused", "Press P, Space or tap the button to keep flying.", "Resume"); }
    else if (state === "paused") { state = "playing"; app.className = "playing"; overlay.classList.add("hidden"); lastT = performance.now(); }
  }

  function toggleMute() {
    muted = !muted;
    localStorage.setItem("mothlight-arcade-muted", muted ? "1" : "0");
    muteBtn.classList.toggle("off", muted);
    muteBtn.setAttribute("aria-pressed", String(muted));
  }

  function showOverlay(title, msg, btnLabel) {
    overlay.querySelector("h1").innerHTML = title === "Mothlight Arcade" ? "Mothlight <span>Arcade</span>" : title;
    overlayMsg.textContent = msg;
    startBtn.textContent = btnLabel;
    overlay.classList.remove("hidden");
  }

  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      if (e.repeat) return;
      if (state === "paused") togglePause(); else flutter();
    } else if (e.code === "KeyP" || e.code === "Escape") {
      if (state === "playing" || state === "paused") togglePause();
    } else if (e.code === "KeyM") {
      toggleMute();
    } else if (e.code === "Enter" && (state === "menu" || state === "over")) {
      start();
    }
  });

  // Pointer / touch: tap canvas to flutter. Use pointerdown so it works on touch and mouse.
  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); flutter(); });
  startBtn.addEventListener("click", () => {
    if (state === "paused") togglePause();
    else start();
  });
  startBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  pauseBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePause(); });
  muteBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleMute(); });
  if (muted) muteBtn.classList.add("off");
  muteBtn.setAttribute("aria-pressed", String(muted));

  // Pause when tab hidden
  document.addEventListener("visibilitychange", () => { if (document.hidden && state === "playing") togglePause(); });

  // ---------- Update ----------
  function gameOver() {
    state = "over";
    app.className = "over";
    sfx.crash();
    shake = 14;
    flash = 1;
    const finalScore = score;
    if (finalScore > best) {
      best = finalScore;
      localStorage.setItem(BEST_KEY, String(best));
      bestEl.textContent = best;
    }
    const newBest = finalScore > 0 && finalScore === best;
    const title = "Moth grounded";
    const msg = `You gathered ${finalScore} light${finalScore === 1 ? "" : "s"}.` + (newBest && finalScore > 0 ? " New best!" : ` Best: ${best}.`) + " Tap or press Space to try again.";
    setTimeout(() => showOverlay(title, msg, "Fly again"), 500);
  }

  function update(dt) {
    time += dt;
    speed = Math.min(420, 150 + score * 4 + time * 2);

    // Moth physics
    moth.vy += GRAVITY * dt;
    moth.y += moth.vy * dt;
    moth.tilt = Math.max(-0.5, Math.min(1.1, moth.vy / 700));
    moth.wing = Math.max(0, moth.wing - dt * 3);
    moth.trail.push({ x: moth.x, y: moth.y, life: 1 });
    if (moth.trail.length > 26) moth.trail.shift();
    for (const t of moth.trail) t.life -= dt * 2.4;

    // Scroll
    const dx = speed * dt;
    distance += dx;
    for (const p of posts) {
      p.x -= dx;
      if (p.sway) p.swayPh += dt * 1.6;
    }
    for (const l of lanterns) l.x -= dx;
    for (const s of stars) s.x -= s.s * speed * dt * 0.25, s.x < 0 && (s.x += W);

    // Spawn new pairs when the last one is far enough left
    const last = posts[posts.length - 1];
    if (!last || W - last.x > SPAWN_DIST) spawnPair(W + POST_W);

    // Recycle offscreen things
    posts = posts.filter(p => p.x > -POST_W * 2);
    lanterns = lanterns.filter(l => l.x > -40);

    // Ambient motes
    if (Math.random() < dt * 6) motes.push({ x: W + 10, y: Math.random() * H, vx: -(30 + Math.random() * 40), life: 1, r: 1 + Math.random() * 1.5 });
    for (const m of motes) { m.x += m.vx * dt; m.life -= dt * 0.25; }
    motes = motes.filter(m => m.life > 0 && m.x > -10);

    // Lanterns: collect
    // Lamp-posts first (so lanterns follow the sway), then lanterns.
    for (const p of posts) p.drawX = p.x + sway(p);
    for (const l of lanterns) {
      if (l.taken) continue;
      const p = l.parentPost;
      const ly = l.ly; // lanterns stay put vertically; the gap sways only in x
      l.drawY = ly;
      const d = Math.hypot(moth.x - l.x, moth.y - ly);
      if (d < MOTH_R + LANTERN_R + 4) {
        l.taken = true;
        score += 1;
        scoreEl.textContent = score;
        sfx.chime();
        for (let i = 0; i < 10; i++) motes.push({ x: l.x, y: ly, vx: (Math.random() - 0.5) * 120, life: 1, r: 2, burst: true });
      }
    }

    // Lamp-post collision
    for (const p of posts) {
      const px = p.drawX;
      const hitX = moth.x + MOTH_R * 0.7 > px && moth.x - MOTH_R * 0.7 < px + POST_W;
      if (hitX && (moth.y - MOTH_R < p.gapTop || moth.y + MOTH_R > p.gapBot)) { gameOver(); return; }
    }

    // Floor / ceiling
    if (moth.y + MOTH_R > H - 20 || moth.y - MOTH_R < 0) { gameOver(); return; }
    // Fly-by wrap at top/bottom edges would be unfair; keep hard bounds.

    shake = Math.max(0, shake - dt * 40);
    flash = Math.max(0, flash - dt * 1.5);
  }

  // Swaying posts shift horizontally by a sine wave.
  function sway(p) { return p.sway ? Math.sin(p.swayPh) * p.sway : 0; }

  // ---------- Draw ----------
  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    // Sky gradient
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1a1240");
    g.addColorStop(0.55, "#3a1d5c");
    g.addColorStop(1, "#7a2f5e");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const s of stars) {
      const tw = 0.5 + 0.5 * Math.sin(performance.now() * 0.002 + s.p);
      ctx.globalAlpha = 0.35 + tw * 0.55;
      ctx.fillStyle = "#fff6e0";
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Distant hills silhouette
    ctx.fillStyle = "rgba(20,8,36,0.7)";
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H - 60 - Math.sin(x * 0.02 + distance * 0.0015) * 26 - Math.sin(x * 0.05) * 8);
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();

    // Lamp-posts
    for (const p of posts) drawPost(p);

    // Lanterns
    for (const l of lanterns) if (!l.taken) drawLantern(l);

    // Motes
    for (const m of motes) {
      ctx.globalAlpha = Math.max(0, m.life) * 0.8;
      ctx.fillStyle = m.burst ? "#ffd27a" : "#e9dcff";
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Moth trail
    if (moth) {
      for (let i = 0; i < moth.trail.length; i++) {
        const t = moth.trail[i];
        if (t.life <= 0) continue;
        ctx.globalAlpha = t.life * 0.35;
        ctx.fillStyle = "#ffd27a";
        ctx.beginPath(); ctx.arc(t.x, t.y, MOTH_R * 0.5 * t.life, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      drawMoth();
    }

    ctx.restore();

    // Flash on crash
    if (flash > 0) { ctx.fillStyle = `rgba(255,220,200,${flash * 0.35})`; ctx.fillRect(0, 0, W, H); }

    // Ground strip
    ctx.fillStyle = "#16082a";
    ctx.fillRect(0, H - 20, W, 20);
  }

  function drawPost(p) {
    const x = p.drawX ?? p.x; // drawX is set in update(); fallback for the first frame
    const top = p.gapTop, bot = p.gapBot;
    const c1 = "#2b1a3d", c2 = "#4a2f63";
    // Top post
    const gt = ctx.createLinearGradient(x, 0, x + POST_W, 0);
    gt.addColorStop(0, c2); gt.addColorStop(0.5, c1); gt.addColorStop(1, "#1d0f2c");
    ctx.fillStyle = gt;
    ctx.fillRect(x, 0, POST_W, top);
    ctx.fillRect(x - 8, top - 16, POST_W + 16, 16);
    // Bottom post
    ctx.fillRect(x, bot, POST_W, H - bot - 20);
    ctx.fillRect(x - 8, bot, POST_W + 16, 16);
    // Lamp heads (glowing caps)
    ctx.shadowColor = "#ffb56b"; ctx.shadowBlur = 18;
    ctx.fillStyle = "#ffb56b";
    ctx.beginPath(); ctx.arc(x + POST_W / 2, top - 22, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + POST_W / 2, bot + 22, 8, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawLantern(l) {
    const y = l.drawY ?? l.ly;
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() * 0.006 + l.ph);
    ctx.shadowColor = "#ffd27a";
    ctx.shadowBlur = 22 * pulse;
    const rg = ctx.createRadialGradient(l.x, y, 1, l.x, y, LANTERN_R * 2.4);
    rg.addColorStop(0, `rgba(255,240,190,${0.9 * pulse})`);
    rg.addColorStop(1, "rgba(255,160,80,0)");
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(l.x, y, LANTERN_R * 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff1c2";
    ctx.beginPath(); ctx.arc(l.x, y, LANTERN_R, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawMoth() {
    const { x, y, tilt, wing } = moth;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    const flapAmt = 0.5 + 0.5 * Math.sin(performance.now() * 0.04) + wing * 0.6;
    // Wings
    ctx.shadowColor = "#c7b6ff"; ctx.shadowBlur = 14;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      ctx.fillStyle = "rgba(199,182,255,0.85)";
      ctx.beginPath();
      ctx.ellipse(-2, -10 - flapAmt * 6, 22, 11 + flapAmt * 6, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,122,182,0.7)";
      ctx.beginPath();
      ctx.ellipse(-4, -4, 12, 6, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.shadowBlur = 0;
    // Body
    ctx.fillStyle = "#2a1640";
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 14, 0, 0, Math.PI * 2); ctx.fill();
    // Eyes
    ctx.fillStyle = "#ffd27a";
    ctx.beginPath(); ctx.arc(4, -4, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // ---------- Loop ----------
  function frame(now) {
    if (!lastT) lastT = now;
    const dt = Math.min(0.033, (now - lastT) / 1000);
    lastT = now;
    if (state === "playing") update(dt);
    if (state !== "menu") draw(); else drawMenuBackground(now);
    requestAnimationFrame(frame);
  }

  function drawMenuBackground(now) {
    if (state === "menu") {
      // Gentle idle animation behind the title card
      const t = now / 1000;
      moth.y = H * 0.45 + Math.sin(t * 2) * 20;
      moth.tilt = Math.cos(t * 2) * 0.1;
    }
    draw();
  }

  // Initial world so the menu backdrop renders
  resetWorld();
  requestAnimationFrame(frame);
  // Small read/drive hook used by the test harness (tests/sim.js).
  window.__mothlight = { get state() { return state; }, get score() { return score; }, get best() { return best; }, get moth() { return moth; }, get posts() { return posts; }, get lanterns() { return lanterns; }, start, update, flutter, togglePause, gameOver };
})();
