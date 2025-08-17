// ===== Numbers Pong: Number-as-Ball (Monochrome + Digit Shuffles) =====
// - The auction number N IS the ball (black & white only).
// - On paddle impacts, digits "explode" briefly AND do a shuffle:
//      digits permute to new positions, hold, then glide back.
// - Test with URL param: ?num=137
//
// Run time: 2 minutes (change RUN_SECONDS if needed)

const RUN_SECONDS = 30;

let N = 131;
let endAt = 0;
let params;
let leftPaddle, rightPaddle, hud, bg;
let numBall;

let contacts = 0;
let ringEchoes = [];
let ghostClones = [];

function getNumParam() {
  const u = new URL(window.location.href);
  const v = u.searchParams.get("num");
  if (!v) return null;
  const parsed = parseInt(v, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function isPrime(n) {
  if (n < 2) return false;
  if (n % 2 === 0) return n === 2;
  const r = Math.floor(Math.sqrt(n));
  for (let i = 3; i <= r; i += 2) if (n % 1 === 0) if (n % i === 0) return false;
  for (let i = 3; i <= r; i += 2) if (n % i === 0) return false;
  return true;
}
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
function lerpAngle(a, b, f) {
  let d = (b - a + 540) % 360 - 180;
  return (a + d * f + 360) % 360;
}
function easeOutCubic(x){ return 1 - pow(1 - x, 3); }
function easeInCubic(x){ return x*x*x; }

function applyNumberDNA(n) {
  randomSeed(n);
  noiseSeed(n);

  const prime = isPrime(n);
  const even = n % 2 === 0;

  const baseSpeed = map(n % 100, 0, 99, 3, 9);
  const surgey = (n % 11 === 0);
  const spinny = (n % 13 === 0);
  const errMag = (n % 12) + 6;
  const gridCell = 20 + (n % 25);

  // Paddle style (kept, but drawn in grayscale)
  const baseLen = 140;
  const paddleLen = clamp(baseLen - (n % 90), 60, 160);
  let thickness = 12;
  if (n % 10 === 0) thickness = 22;
  else if (prime) thickness = 10;
  else thickness = 14;

  let cornerR = 0;
  if (n % 7 === 0) cornerR = 6;
  if (n % 3 === 0) cornerR = 12;
  if (prime) cornerR = 0;

  return {
    n, prime, even,
    baseSpeed, surgey, spinny, errMag, gridCell,
    paddleLen, thickness, cornerR,
    numberSize: 22
  };
}

// ---------- Background (grayscale only) ----------
class Backdrop {
  draw(t) {
    // subtle vertical luminance gradient + faint grid (monochrome)
    noStroke();
    for (let y = 0; y < height; y++) {
      const f = y / height;
      const b = 15 - f * 7; // brightness 15% → 8%
      fill(0, 0, b);
      rect(0, y, width, 1);
    }
    stroke(0, 0, 80, 0.06);
    strokeWeight(1);
    for (let x = 0; x < width; x += params.gridCell) line(x, 0, x, height);
    for (let y = 0; y < height; y += params.gridCell) line(0, y, width, y);
  }
}

// ---------- Paddle (grayscale) ----------
class Paddle {
  constructor(x, side) {
    this.x = x;
    this.side = side; // "L" or "R"
    this.w = params.thickness;
    this.h = params.paddleLen;
    this.y = height * 0.5;
    this.cornerR = params.cornerR;
    this.color = color(0, 0, 92, 1); // light gray/white
    this.errOffset = random(1000);
    this.maxSpeed = 8;
  }
  update(targetY, t) {
    const err = (noise(t*0.001 + this.errOffset) - 0.5) * 2 * params.errMag;
    const aimY = targetY + err;
    const dy = aimY - this.y;
    const step = clamp(dy, -this.maxSpeed, this.maxSpeed);
    this.y += step;
    this.y = clamp(this.y, this.h/2 + 6, height - this.h/2 - 6);
  }
  draw() {
    push();
    noStroke();
    fill(this.color);
    rectMode(CENTER);
    rect(this.x, this.y, this.w, this.h, this.cornerR);
    pop();
  }
  getRect() {
    return { x: this.x - this.w/2, y: this.y - this.h/2, w: this.w, h: this.h };
  }
}

// ---------- Number-as-Ball with Digit Explode + Shuffle (grayscale) ----------
class NumberBall {
  constructor() {
    this.pos = createVector(width*0.5, height*0.5);
    const angle = random(TWO_PI);
    this.vel = p5.Vector.fromAngle(angle).mult(params.baseSpeed);
    if (abs(this.vel.x) < 1.5) this.vel.x = (this.vel.x < 0 ? -1 : 1) * 1.5;

    this.r = params.numberSize; // collision radius

    // deformation / fx
    this.lastImpactAt = -9999;
    this.squash = 0;
    this.shear = 0;
    this.rotatePulse = 0;
    this.spinDir = random([-1, 1]);

    // explode
    this.digits = N.toString().split('');
    this.parts = this.digits.map(d => ({
      ch: d,
      phase: random(TWO_PI),
      radius: random(16, 30),
      offset: createVector(0, 0), // explode offset (xy)
    }));
    this.explodeT = -9999;
    this.explodeDur = 420;
    this.implodeDur = 420;
    this.exploding = false;

    // shuffle (permute digit order, animate there, hold, animate back)
    this.shuffle = {
      active: false,
      t0: 0,
      toDur: 300,
      holdDur: 140,
      backDur: 320,
      perm: [...Array(this.parts.length).keys()], // identity by default
    };
  }

  startShuffle() {
    if (this.parts.length <= 1) return; // nothing to shuffle for single-digit N
    // create a new permutation different from identity
    const idxs = [...Array(this.parts.length).keys()];
    let perm = shuffleArray(idxs);
    // ensure not identical (try a couple times)
    if (perm.every((v,i)=>v===i)) perm = shuffleArray(idxs);
    this.shuffle = {
      active: true,
      t0: millis(),
      toDur: 300,
      holdDur: 140,
      backDur: 320,
      perm
    };
  }

  triggerImpact(kind) {
    this.lastImpactAt = millis();
    this.squash = 1;
    this.shear = 1;
    if (params.prime) this.rotatePulse = 1;

    // explode digits briefly on paddle impacts
    if (kind === "paddle") {
      this.exploding = true;
      this.explodeT = millis();
      this.startShuffle();
    }

    // ring echoes (grayscale)
    const count = (kind === "paddle") ? 3 : 2;
    for (let i = 0; i < count; i++) {
      ringEchoes.push({ x: this.pos.x, y: this.pos.y, r: this.r + i*6, a: 0.75 });
    }

    // ghost clones on every 5th contact
    if (kind === "paddle" && contacts > 0 && contacts % 5 === 0) {
      const now = millis();
      for (let k = 0; k < 2; k++) {
        ghostClones.push({ born: now, life: 1200, phase: random(TWO_PI), radius: 24 });
      }
    }
  }

  update(t) {
    // motion flavor
    if (params.even) {
      this.vel.y += map(noise(t*0.004), 0, 1, -0.05, 0.05);
    } else {
      const jitter = map(noise(t*0.002 + 99), 0, 1, -0.02, 0.02);
      this.vel.rotate(jitter);
    }
    if (params.surgey) {
      const phase = floor((t/1000) % 8);
      if (phase === 3 || phase === 7) {
        this.vel.mult(1.002);
        this.vel.limit(params.baseSpeed * 1.4);
      } else {
        const speed = this.vel.mag();
        const target = params.baseSpeed;
        this.vel.setMag( lerp(speed, target, 0.01) );
      }
    }

    this.pos.add(this.vel);
    this.handleWalls();

    // update explode offsets
    if (this.exploding) {
      const age = millis() - this.explodeT;
      const out = this.explodeDur;
      const back = this.implodeDur;
      if (age <= out) {
        const f = easeOutCubic(constrain(age/out, 0, 1));
        for (let p of this.parts) {
          const ang = p.phase + age * 0.01;
          const rr = p.radius * (0.9 + 0.2*sin(age*0.02));
          p.offset.set(cos(ang)*rr*f, sin(ang)*rr*f);
        }
      } else if (age <= out + back) {
        const f = easeInCubic(constrain((age - out)/back, 0, 1));
        for (let p of this.parts) p.offset.mult(1 - f);
      } else {
        this.exploding = false;
        for (let p of this.parts) p.offset.set(0, 0);
      }
    }
  }

  handleWalls() {
    let hit = false;
    if (this.pos.y < this.r + 5) { this.pos.y = this.r + 5; this.vel.y *= -1; hit = true; }
    if (this.pos.y > height - this.r - 5) { this.pos.y = height - this.r - 5; this.vel.y *= -1; hit = true; }
    if (this.pos.x < -40 || this.pos.x > width + 40) {
      // miss — rebound from center with a flash
      missFlash();
      this.pos.set(width*0.5, height*0.5);
      const ang = random(TWO_PI);
      this.vel = p5.Vector.fromAngle(ang).mult(params.baseSpeed);
      if (abs(this.vel.x) < 1.5) this.vel.x = (this.vel.x < 0 ? -1 : 1) * 1.5;
      hit = true;
    }
    if (hit) this.triggerImpact("wall");
  }

  collidePaddle(p) {
    const rect = p.getRect();
    const closestX = clamp(this.pos.x, rect.x, rect.x + rect.w);
    const closestY = clamp(this.pos.y, rect.y, rect.y + rect.h);
    const dx = this.pos.x - closestX;
    const dy = this.pos.y - closestY;
    const dist2 = dx*dx + dy*dy;
    if (dist2 <= (this.r*this.r)) {
      const hitOffset = (this.pos.y - (rect.y + rect.h/2)) / (rect.h/2);
      this.pos.x = (p.side === "L") ? rect.x + rect.w + this.r : rect.x - this.r;
      const speed = this.vel.mag();
      this.vel.x = (p.side === "L") ? abs(this.vel.x) : -abs(this.vel.x);
      this.vel.y = clamp(this.vel.y + hitOffset * 3, -speed, speed);
      if (params.spinny) {
        this.vel.rotate(radians(random(8, 15) * this.spinDir));
        this.spinDir *= -1;
      }
      this.triggerImpact("paddle");
      return true;
    }
    return false;
  }

  draw(t) {
    // deformation easing
    const dt = millis() - this.lastImpactAt;
    const squashAmt = max(0, 1 - dt/260) * this.squash;
    const shearAmt  = max(0, 1 - dt/360) * this.shear;
    const rotAmt    = max(0, 1 - dt/420) * this.rotatePulse;

    push();
    translate(this.pos.x, this.pos.y);
    rotate(radians(rotAmt * 7 * (this.vel.x > 0 ? 1 : -1)));

    // squash/stretch
    const ix = abs(this.vel.x) > abs(this.vel.y);
    const sx = ix ? 1 + 0.16*squashAmt : 1 - 0.12*squashAmt;
    const sy = ix ? 1 - 0.12*squashAmt : 1 + 0.16*squashAmt;
    scale(sx, sy);

    // italic shear
    shearX(radians(8 * shearAmt * (this.vel.x > 0 ? 1 : -1)));

    // base text sizing
    const baseSize = this.r * 2 * 0.9;
    textAlign(CENTER, CENTER);
    textStyle(NORMAL);
    textSize(baseSize);

    // Measure per-digit widths and baseline x positions
    const chars = this.parts.map(p => p.ch);
    const label = chars.join('');
    const tw = textWidth(label);
    let widths = [];
    for (let i = 0; i < this.parts.length; i++) {
      widths[i] = textWidth(chars[i]);
    }
    // center positions for each digit in normal order
    let posX = [];
    let cursor = -tw/2;
    for (let i = 0; i < widths.length; i++) {
      const w = widths[i];
      posX[i] = cursor + w/2;
      cursor += w;
    }

    // If shuffling, compute intermediate x-offsets toward permuted positions
    let offsetsX = new Array(this.parts.length).fill(0);
    if (this.shuffle.active) {
      const now = millis();
      const t0 = this.shuffle.t0;
      const t1 = t0 + this.shuffle.toDur;
      const t2 = t1 + this.shuffle.holdDur;
      const t3 = t2 + this.shuffle.backDur;
      const perm = this.shuffle.perm;

      if (now <= t1) {
        // moving to permuted positions
        const f = easeOutCubic(constrain((now - t0)/this.shuffle.toDur, 0, 1));
        for (let i = 0; i < posX.length; i++) {
          const dest = posX[perm[i]];
          offsetsX[i] = (dest - posX[i]) * f;
        }
      } else if (now <= t2) {
        // hold at permuted positions
        for (let i = 0; i < posX.length; i++) {
          const dest = posX[perm[i]];
          offsetsX[i] = (dest - posX[i]);
        }
      } else if (now <= t3) {
        // return back to original positions
        const f = easeInCubic(constrain((now - t2)/this.shuffle.backDur, 0, 1));
        for (let i = 0; i < posX.length; i++) {
          const dest = posX[perm[i]];
          offsetsX[i] = (dest - posX[i]) * (1 - f);
        }
      } else {
        // done
        this.shuffle.active = false;
      }
    }

    // Draw digits (monochrome), adding explode offset and shuffle x-offset
    noStroke();
    fill(0, 0, 95, 1); // near-white digits
    for (let i = 0; i < this.parts.length; i++) {
      const w = widths[i];
      push();
      const off = this.parts[i].offset;
      translate(posX[i] + offsetsX[i] + off.x, off.y);
      text(this.parts[i].ch, 0, 1);
      pop();
    }

    pop();
  }
}

// ---------- HUD (grayscale) ----------
class HUD {
  draw() {
    const remainingMs = Math.max(0, endAt - millis());
    const totalSec = Math.ceil(remainingMs / 1000);
    const m = floor(totalSec / 60);
    const s = totalSec % 60;
    const label = nf(m, 1) + ":" + nf(s, 2);

    const pad = 12;
    textSize(24);
    const tw = textWidth(label);
    const bx = width/2 - (tw/2 + pad);
    const by = 14;
    const bw = tw + pad*2;
    const bh = 42;

    noStroke();
    fill(0, 0, 0, 0.47);
    rect(bx, by, bw, bh, 10);

    fill(0, 0, 92, 1);
    textAlign(CENTER, CENTER);
    text(label, width/2, by + bh/2 + 1);
  }
}

// ---------- Sketch lifecycle ----------
function setup() {
  createCanvas(windowWidth, windowHeight);
  colorMode(HSB, 360, 100, 100, 1); // We'll only use saturation=0 for grayscale

  const maybe = getNumParam();
  if (maybe !== null) N = maybe;

  params = applyNumberDNA(N);

  textFont('monospace');

  bg = new Backdrop();
  leftPaddle  = new Paddle(36, "L");
  rightPaddle = new Paddle(width - 36, "R");
  numBall = new NumberBall();
  hud = new HUD();

  endAt = millis() + RUN_SECONDS * 1000;
}

function draw() {
  const t = millis();
  if (t >= endAt) {
    endScreen();
    noLoop();
    return;
  }

  bg.draw(t);

  // AI paddles follow number-ball
  leftPaddle.update(numBall.pos.y, t);
  rightPaddle.update(numBall.pos.y, t);

  // update + collisions
  numBall.update(t);
  if (numBall.collidePaddle(leftPaddle)) { contacts++; }
  if (numBall.collidePaddle(rightPaddle)) { contacts++; }

  // draw paddles + ball
  leftPaddle.draw();
  rightPaddle.draw();
  numBall.draw(t);

  // echoes & ghosts (grayscale)
  drawRingEchoes();
  drawGhostClones(t);

  hud.draw();
}

function drawRingEchoes() {
  for (let i = ringEchoes.length - 1; i >= 0; i--) {
    const e = ringEchoes[i];
    e.r += 3;
    e.a -= 0.03;
    if (e.a <= 0) { ringEchoes.splice(i, 1); continue; }
    noFill();
    strokeWeight(1.5);
    stroke(0, 0, 92, e.a);
    circle(e.x, e.y, e.r*2);
  }
}

function drawGhostClones(t) {
  for (let i = ghostClones.length - 1; i >= 0; i--) {
    const g = ghostClones[i];
    const age = t - g.born;
    if (age > g.life) { ghostClones.splice(i, 1); continue; }
    const f = age / g.life;
    const angle = g.phase + f * TWO_PI * 1.2;
    const r = g.radius * (1 + 0.2*Math.sin(f*TWO_PI));
    const x = numBall.pos.x + Math.cos(angle) * r;
    const y = numBall.pos.y + Math.sin(angle) * r;
    push();
    translate(x, y);
    noStroke();
    fill(0, 0, 0, 0.7 * (1 - f));
    textAlign(CENTER, CENTER);
    textSize(numBall.r * 0.8 * (1 - 0.2*f));
    fill(0, 0, 95, 0.8*(1-f));
    text(N.toString(), 0, 1);
    pop();
  }
}

function missFlash() {
  push();
  noStroke();
  fill(0, 0, 0, 0.6);
  rect(0, 0, width, height);
  pop();
}

function endScreen() {
  push();
  noStroke();
  fill(0, 0, 0, 0.8);
  rect(0, 0, width, height);
  textAlign(CENTER, CENTER);
  fill(0, 0, 100, 1);
  textSize(28);
  text(`Numbers Pong\nn = ${N}\nSession complete (2 min test)`, width/2, height/2);
  pop();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  leftPaddle.x = 36;
  rightPaddle.x = width - 36;
}

// ---------- Helpers ----------
function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = floor(random(i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
