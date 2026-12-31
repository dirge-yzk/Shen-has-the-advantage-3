// 描画。戦いの計算（sim.js）の状態を読むだけで、書き換えない。

const SHEETS = {}
function loadSheets() {
  const keys = Object.keys(ASSETS.img)
  return Promise.all(keys.map(k => new Promise(res => {
    const im = new Image()
    im.onload = () => {
      const m = ASSETS.meta[k] || (k === 'shen/sheet' ? { cell: [248, 172], anchor: [72, 166] } : { cell: [im.width, im.height], anchor: [0, 0] })
      SHEETS[k] = { img: im, w: m.cell[0], h: m.cell[1], ax: m.anchor[0], ay: m.anchor[1], cols: Math.max(1, Math.round(im.width / m.cell[0])), n: m.frames ? m.frames.length : 12, alt: null }
      res()
    }
    im.src = ASSETS.img[k]
  })))
}

// 2人目が同じキャラのときの色違い
function altSheet(s) {
  if (s.alt) return s.alt
  const c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height
  const x = c.getContext('2d'); x.drawImage(s.img, 0, 0)
  // 紫と青は赤茶に、ピンクは金色に。肌と銀はそのまま
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, ch = mx - mn
    if (ch < .08) continue
    let h = mx === r ? ((g - b) / ch) % 6 : mx === g ? (b - r) / ch + 2 : (r - g) / ch + 4
    h = (h * 60 + 360) % 360
    const sat = ch / (1 - Math.abs(2 * l - 1))
    let nh
    if (h >= 200 && h < 315) nh = 8 + (h - 260) * .2
    else if (h >= 315 && h < 352) nh = 44
    else continue
    const C = (1 - Math.abs(2 * l - 1)) * Math.min(1, sat * 1.05), X = C * (1 - Math.abs((nh / 60) % 2 - 1)), m = l - C / 2
    const k = Math.floor(((nh % 360) + 360) % 360 / 60)
    const [rr, gg, bb] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][k]
    d[i] = (rr + m) * 255; d[i + 1] = (gg + m) * 255; d[i + 2] = (bb + m) * 255
  }
  x.putImageData(im, 0, 0)
  return s.alt = c
}

function drawCell(ctx, key, cell, x, y, face, alt) {
  const s = SHEETS[key]; if (!s) return
  cell = Math.max(0, Math.min(cell, s.n - 1))
  const sx = cell % s.cols * s.w, sy = Math.floor(cell / s.cols) * s.h
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(face, 1)
  ctx.drawImage(alt ? altSheet(s) : s.img, sx, sy, s.w, s.h, -s.ax, -s.ay, s.w, s.h)
  ctx.restore()
}

function cellOfMove(m, t) {
  let acc = 0
  for (let i = 0; i < m.dur.length; i++) { acc += m.dur[i]; if (t < acc) return m.cells[i] }
  return m.cells[m.cells.length - 1]
}

// 状態から、使う絵とコマを選ぶ
function pose(p) {
  const A = p.c.anim, t = p.t
  switch (p.st) {
    case 'idle': return [A.idle.sheet, A.idle.cells[Math.floor(t / A.idle.each) % 4]]
    case 'walk': {
      const i = Math.floor(t / A.walk.each) % 6
      return [A.walk.sheet, A.walk.cells[p.walkDir > 0 ? i : 5 - i]]
    }
    case 'crouch': return [A.crouch.sheet, t < 3 ? 0 : 1 + Math.floor(t / 16) % 2]
    case 'prejump': return [A.jump.sheet, 0]
    case 'air': if (p.helpless) return [A.jump.sheet, 3]
      return [A.jump.sheet, p.vy > 1.5 ? 1 : p.vy < -1.5 ? 3 : 2]
    case 'land':
      if (p.landCell >= 0 && p.landMv) return [p.landMv.sheet, p.landCell]
      return [A.jump.sheet, 4]
    case 'atk': return [p.mv.sheet, cellOfMove(p.mv, t)]
    case 'hit':
      if (p.low) return [A.crouchHit.sheet, t < 6 ? 0 : 1]
      return [A.hit.sheet, t < 4 ? 0 : p.stun > 6 ? 1 : 2]
    case 'block': return [p.low ? A.crouchGuard.sheet : A.guard.sheet, p.stun > 3 ? 1 : 0]
    case 'airhit': return [A.airHit.sheet, p.vy > 2 ? 0 : p.vy > -2 ? 1 : 2]
    case 'down': {
      if (t < 6) return [A.down.sheet, 1]
      if (p.hp === 0 || t < SIM.DOWN_TIME) return [A.down.sheet, 2]
      return [A.down.sheet, 3 + Math.min(2, Math.floor((t - SIM.DOWN_TIME) / (SIM.WAKE / 3)))]
    }
    case 'win': return [A.win.sheet, Math.min(3, Math.floor(t / A.win.each))]
    case 'parried': return p.y > 0 ? [A.airHit.sheet, 0] : [A.hit.sheet, 1]
    case 'thrown': return [A.thrown.sheet, p.thrownCell, p.thrownFace]
  }
  return [A.idle.sheet, 0]
}

// 効果（火花など）
const FX = []
let shake = 0
function takeEvents(G) {
  for (const e of G.ev) {
    if (e.k === 'parry' || e.k === 'tech') { FX.push({ k: e.k, x: e.x, y: e.y, t: 0, life: 16 }); sfx(e.k) }
    else if (e.k === 'hit' || e.k === 'block') {
      FX.push({ k: e.k, x: e.x, y: e.y, t: 0, life: e.k === 'hit' ? 12 : 9 })
      if (e.k === 'hit') shake = 6
      sfx(e.k)
    } else sfx(e.k)
  }
  G.ev.length = 0
}

function drawFx(ctx, cam) {
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.t++
    if (f.t > f.life) { FX.splice(i, 1); continue }
    const x = Math.round(f.x - cam), y = Math.round(SIM.FLOOR - f.y), k = f.t / f.life
    ctx.save(); ctx.globalAlpha = 1 - k
    if (f.k === 'hit') {
      ctx.fillStyle = '#fff6c8'
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4 + .3, r = 6 + k * 22
        ctx.fillRect(Math.round(x + Math.cos(a) * r) - 1, Math.round(y + Math.sin(a) * r) - 1, 3, 3)
      }
      ctx.fillStyle = '#ffd15a'; const s = Math.round(10 * (1 - k)) + 2; ctx.fillRect(x - s / 2, y - s / 2, s, s)
    } else if (f.k === 'parry' || f.k === 'tech') {
      ctx.strokeStyle = f.k === 'parry' ? '#d9b8ff' : '#ffffff'; ctx.lineWidth = 3
      ctx.beginPath(); ctx.arc(x, y, 4 + k * 30, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 12 - k * 20, y - 1, 24 + k * 40, 2)
    } else {
      ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, 5 + k * 14, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.restore()
  }
}

function camOf(G) {
  const mid = (G.p[0].x + G.p[1].x) / 2
  return Math.max(0, Math.min(SIM.STAGE - SIM.VIEW, mid - SIM.VIEW / 2))
}

function drawGame(ctx, G, opt = {}) {
  let cam = Math.round(camOf(G))
  ctx.imageSmoothingEnabled = false
  let sx = 0, sy = 0
  if (shake > 0) { sx = (shake % 2 ? 2 : -2); sy = (shake % 2 ? -1 : 1); if (G.stop === 0) shake-- }
  ctx.save(); ctx.translate(sx, sy)
  const bg = SHEETS['stage/desert']
  if (bg) ctx.drawImage(bg.img, -cam, 0)
  // 影
  for (const p of G.p) {
    ctx.fillStyle = 'rgba(40,10,30,.28)'
    const w = Math.max(14, 30 - p.y / 6)
    ctx.beginPath(); ctx.ellipse(Math.round(p.x - cam), SIM.FLOOR + 1, w, 4, 0, 0, Math.PI * 2); ctx.fill()
  }
  // 攻撃している側を手前に
  const order = [...G.p].sort((a, b) => (a.st === 'atk') - (b.st === 'atk'))
  for (const p of order) {
    const [key, cell, face] = pose(p)
    const alt = p.idx === 1 && G.p[0].ch === G.p[1].ch
    drawCell(ctx, key, cell, p.x - cam, SIM.FLOOR - p.y, face || p.face, alt)
  }
  drawFx(ctx, cam)
  if (opt.boxes) drawBoxes(ctx, G, cam)
  ctx.restore()
  drawHud(ctx, G)
}

function drawBoxes(ctx, G, cam) {
  const rect = (b, c) => { ctx.strokeStyle = c; ctx.strokeRect(Math.round(b[0] - cam) + .5, Math.round(SIM.FLOOR - b[3]) + .5, Math.round(b[2] - b[0]), Math.round(b[3] - b[1])) }
  ctx.lineWidth = 1
  for (const p of G.p) {
    const pb = pushBox(p); if (pb) rect(pb, 'rgba(255,255,255,.5)')
    for (const h of hurtBoxes(p)) rect(h, '#4f9dff')
    const hb = hitBox(p); if (hb) rect(hb, '#ff3b3b')
    ctx.fillStyle = '#7f7'; ctx.fillRect(Math.round(p.x - cam) - 2, Math.round(SIM.FLOOR - p.y), 5, 1)
  }
}

function txt(ctx, s, x, y, o = {}) {
  ctx.font = `${o.bold === false ? '' : 'bold '}${o.size || 10}px 'Yu Gothic UI',Meiryo,sans-serif`
  ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'middle'
  if (o.shadow !== false) { ctx.fillStyle = o.shadowColor || '#1a1020'; ctx.fillText(s, x + 1, y + 1) }
  ctx.fillStyle = o.color || '#fff'; ctx.fillText(s, x, y)
}

function drawHud(ctx, G) {
  const W = SIM.VIEW
  for (let i = 0; i < 2; i++) {
    const p = G.p[i], bw = 180, x = i ? W - 12 - bw : 12, y = 10
    const r = p.hp / SIM.HP
    ctx.fillStyle = '#1a1020'; ctx.fillRect(x - 1, y - 1, bw + 2, 10)
    ctx.fillStyle = '#5a2030'; ctx.fillRect(x, y, bw, 8)
    ctx.fillStyle = r > .3 ? '#ffd44a' : '#ff7a3a'
    const w = Math.ceil(bw * r)
    ctx.fillRect(i ? x + bw - w : x, y, w, 8)
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(i ? x + bw - w : x, y, w, 2)
    txt(ctx, p.c.name + (G.p[0].ch === G.p[1].ch ? (i ? ' 2' : ' 1') : ''), i ? x + bw : x, y + 17, { align: i ? 'right' : 'left', size: 10 })
    txt(ctx, String(Math.ceil(p.hp / 10)), i ? x : x + bw, y + 17, { align: i ? 'left' : 'right', size: 9, color: '#ffe9a8' })
    for (let k = 0; k < SIM.WINS; k++) {
      const cx = i ? x + bw - 60 - k * 10 : x + 60 + k * 10
      ctx.fillStyle = '#1a1020'; ctx.fillRect(cx - 4, y + 13, 8, 8)
      ctx.fillStyle = G.wins[i] > k ? '#ff5d8f' : '#4a3a55'; ctx.fillRect(cx - 3, y + 14, 6, 6)
    }
  }
  const sec = G.training ? '∞' : String(Math.ceil(G.timer / 60))
  ctx.fillStyle = '#1a1020'; ctx.fillRect(W / 2 - 15, 4, 30, 22)
  txt(ctx, sec, W / 2, 15, { align: 'center', size: 16, color: G.timer < 600 && !G.training ? '#ff8a6a' : '#fff' })

  if (G.phase === 'intro') {
    const s = G.pt < 60 ? 'ROUND ' + G.round : 'FIGHT!'
    txt(ctx, s, W / 2, 110, { align: 'center', size: 28, color: G.pt < 60 ? '#ffe9a8' : '#ff7aa8' })
  }
  if (G.phase === 'ko' && G.pt > 10) {
    const s = G.koBy === 'time' ? 'TIME UP' : (G.p[0].hp === 0 && G.p[1].hp === 0 ? 'DOUBLE K.O.' : 'K.O.')
    txt(ctx, s, W / 2, 100, { align: 'center', size: 30, color: '#ff7aa8' })
    if (G.pt > 70) {
      const w = G.koBy === 'time' ? roundWinner(G) : (G.p[0].hp === 0 && G.p[1].hp === 0 ? -1 : G.p[0].hp === 0 ? 1 : 0)
      txt(ctx, w < 0 ? '引き分け' : playerName(G, w) + ' の勝ち', W / 2, 132, { align: 'center', size: 14 })
    }
  }
}

function playerName(G, i) {
  const p = G.p[i]
  return p.c.name + (G.p[0].ch === G.p[1].ch ? (i ? ' 2' : ' 1') : '')
}

// 音（Web Audio で作る短い音）
let AC = null, muted = false
function sfx(k) {
  if (muted || !AC) return
  const t = AC.currentTime
  const tone = (f1, f2, d, type, vol) => {
    const o = AC.createOscillator(), g = AC.createGain()
    o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d)
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + d)
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d)
  }
  const noise = (d, vol, hp) => {
    const n = AC.sampleRate * d, b = AC.createBuffer(1, n, AC.sampleRate), a = b.getChannelData(0)
    for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter()
    f.type = 'highpass'; f.frequency.value = hp; s.buffer = b; g.gain.value = vol
    s.connect(f).connect(g).connect(AC.destination); s.start(t)
  }
  if (k === 'swing') noise(.09, .12, 2500)
  if (k === 'hit') { noise(.12, .35, 300); tone(180, 60, .12, 'square', .12) }
  if (k === 'block') tone(900, 600, .06, 'triangle', .12)
  if (k === 'thud') tone(120, 40, .18, 'sine', .25)
  if (k === 'parry') { tone(1400, 2200, .12, 'triangle', .14); tone(700, 1100, .2, 'sine', .1) }
  if (k === 'tech') tone(600, 300, .1, 'square', .1)
  if (k === 'grab') tone(220, 160, .08, 'square', .1)
  if (k === 'dash') noise(.14, .1, 1200)
}
