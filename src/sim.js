// 戦いの計算。描画とは分けてある。同じ種と同じ入力なら、必ず同じ結果になる。
// HP は 1/10 単位の整数で持つ（表示の 100 = 内部の 1000）。削り 1/10 を整数で扱うため。

const SIM = {
  STAGE: 720, VIEW: 480, FLOOR: 228, WALL: 24,
  HP: 1000, ROUND: 99 * 60, WINS: 2,
  INTRO: 100, KO_TIME: 200,
  STOP_HIT: 8, STOP_BLOCK: 6, STOP_PARRY: 10,
  PUSH_HIT: 14, PUSH_BLOCK: 18, PUSH_T: 8,
  BUF: 4, GRAB_WIN: 3, PREJUMP: 4, LAND: 4, DOWN_TIME: 50, WAKE: 18, WAKE_GUARD: 8,
  PARRIED_MAX: 60, TECH_STUN: 14,
  AIM_GRACE: 4, CHARGE: 42, AXE_HIT: 22, AXE_BLOCK: 16,
  GAUGE: 80, GAUGE_HALF: 40, // スレッシュの鎖のゲージ（満タン＝2 ストック、半分＝1 ストック）
  STOP_GRACE: 3, // シェンのダッシュ・オラフの突進：走り出してからこのフレーム数より前に K を離しても止まらない（軽く押しただけ）
  WHITE_DECAY: 10, WHITE_EVERY: 60, // オラフの白い体力：60 フレームごとに 1（内部の 10）減る
}

const noInput = () => ({ l: 0, r: 0, u: 0, d: 0, a: 0, s: 0 })

function rand(G) {
  let t = G.seed = (G.seed + 0x6D2B79F5) | 0
  t = Math.imul(t ^ t >>> 15, t | 1)
  t ^= t + Math.imul(t ^ t >>> 7, t | 61)
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}

function newPlayer(ch, idx) {
  return {
    idx, ch, c: CHARS[ch], x: 0, y: 0, px: 0, vx: 0, vy: 0, face: 1, hp: SIM.HP,
    st: 'idle', t: 0, mv: null, hitDone: false, stun: 0, low: false,
    pushV: 0, pushT: 0, jdir: 0, walkDir: 0, land: 0, landCell: -1,
    buf: 0, sbuf: 0, gbuf: 0, aT: 99, sT: 99,
    airDash: false, helpless: false, wakeT: 99, dashDir: 1, thrownCell: 0, thrownFace: 1, thrownBy: -1,
    chg: { l: 0, r: 0, d: 0 }, armorUsed: false, noDown: false, leapPh: '',
    gauge: 0, chain: null, pulled: false, grabLv: 0, white: 0, whiteT: 0, dmgOver: 0, dashStop: false, throwTurn: 0, kHeld: false,
    inp: noInput(), prev: noInput(), calm: 0,
  }
}

function newGame(o = {}) {
  const G = {
    seed: (o.seed ?? 1) | 0, f: 0, phase: 'intro', pt: 0, round: 1, wins: [0, 0],
    timer: SIM.ROUND, stop: 0, training: !!o.training, result: null, koBy: null,
    p: [newPlayer(o.p1 || 'shen', 0), newPlayer(o.p2 || 'shen', 1)], ev: [], proj: [],
  }
  resetRound(G)
  return G
}

function resetRound(G) {
  const mid = SIM.STAGE / 2
  G.p.forEach((p, i) => {
    Object.assign(p, newPlayer(p.ch, i), { hp: SIM.HP })
    p.x = p.px = mid + (i ? 80 : -80)
    p.face = i ? -1 : 1
  })
  G.timer = SIM.ROUND; G.proj = []
  G.phase = 'intro'; G.pt = 0; G.stop = 0; G.koBy = null
}

const isAir = p => p.st === 'air' || p.st === 'airhit' || (p.st === 'atk' && (p.mv.air || (p.mv.kind === 'leap' && p.y > 0))) || (p.st === 'parried' && p.y > 0)
const onGround = p => !isAir(p) && p.st !== 'thrown'
const canAct = p => p.st === 'idle' || p.st === 'walk' || p.st === 'crouch'
function rel(p) {
  const I = p.inp
  return { fwd: p.face > 0 ? I.r : I.l, back: p.face > 0 ? I.l : I.r, up: I.u, down: I.d }
}
function setSt(p, st) { if (p.st !== st) { p.st = st; p.t = 0 } }

// ボタンの押した瞬間と、同時押し（つかみ）の受け付け。ヒットストップ中も数える
function readButtons(p) {
  const I = p.inp, P = p.prev
  const aP = I.a && !P.a, sP = I.s && !P.s
  p.aT = aP ? 0 : p.aT + 1
  p.sT = sP ? 0 : p.sT + 1
  p.buf = aP ? SIM.BUF : Math.max(0, p.buf - 1)
  p.sbuf = sP ? SIM.BUF : Math.max(0, p.sbuf - 1)
  p.gbuf = (aP && p.sT <= SIM.GRAB_WIN) || (sP && p.aT <= SIM.GRAB_WIN) ? SIM.BUF : Math.max(0, p.gbuf - 1)
  // タメ：左・右・下を押し続けたフレーム数（離したら 0）
  p.chg.l = I.l ? p.chg.l + 1 : 0; p.chg.r = I.r ? p.chg.r + 1 : 0; p.chg.d = I.d ? p.chg.d + 1 : 0
}

function startMove(G, p, id, o) {
  const m = p.c.moves[id]
  p.st = 'atk'; p.mv = m; p.t = 0; p.hitDone = false
  p.buf = p.sbuf = p.gbuf = 0; p.holdT = 0; p.aimT = 0; p.parryFromDash = false; p.leapRise = false; p.chain = null; p.spinCd = 0
  p.grabLv = 0; p.dmgOver = 0; p.dashStop = false; p.throwTurn = 0; p.kHeld = false
  if (!m.air) p.vx = 0
  if (m.turn && o && o.x !== p.x) p.face = o.x > p.x ? 1 : -1
  if (m.kind !== 'counter' && m.kind !== 'throw') G.ev.push({ k: m.kind === 'dash' || m.kind === 'airdash' ? 'dash' : 'swing', p: p.idx })
}

function startSkill(G, p, R, air) {
  const id = p.c.pickSkill(G, p, air, R)
  if (!id) { p.sbuf = 0; return } // その種類の斧が飛んでいる間は何も出ない
  p.dashDir = R.back ? -1 : 1
  if (air) p.airDash = true // 空中のスキルは1回のジャンプで1回（シェンは空中ダッシュ・空中当身）
  if (id === 'rush') { p.armorUsed = false; p.chg.l = p.chg.r = 0 }
  if (id === 'leap') p.chg.d = 0
  // スレッシュのコマ投げ：ゲージが半分以上なら使って間合いを延ばす
  const glv = id === 'chainGrab' ? (p.gauge >= SIM.GAUGE ? 2 : p.gauge >= SIM.GAUGE_HALF ? 1 : 0) : 0
  startMove(G, p, id)
  if (glv) { p.grabLv = glv; p.gauge = 0 }
  if (id === 'airParry') { p.vx = 0; p.vy = 0 } // 空中当身はその場で止まる
  if (p.mv.kind === 'chain') initChain(p)
  if (id === 'airHook') {
    // 後ろへ投げるときは、そちらを向く。フックは真横へ飛ぶ。投げる先は決めた所で動かない
    const m = p.mv
    if (R.back) p.face = -p.face
    p.vx = p.vy = 0
    p.chain = { ph: 'out', len: 0, tx: p.x + p.face * (m.reach + m.from[0]), ty: Math.min(m.ceil, p.y + m.from[1] + m.rise) }
    p.chain.tx = Math.max(SIM.WALL, Math.min(SIM.STAGE - SIM.WALL, p.chain.tx))
    // 2 人は画面の幅より離れられないので、先は相手から画面の幅までに収める
    const o = G.p[1 - p.idx], gap = SIM.VIEW - 2 * SIM.WALL
    p.chain.tx = Math.max(o.x - gap, Math.min(o.x + gap, p.chain.tx))
  }
}

// 1人分の操作と状態の進行
function control(G, p, o) {
  const c = p.c, R = rel(p)
  p.t++; p.wakeT++
  switch (p.st) {
    case 'idle': case 'walk': case 'crouch': {
      if (p.gbuf > 0) { startMove(G, p, 'grab'); break }
      if (p.buf > 0) { startMove(G, p, p.c.pickMove(G, p, false, R)); break }
      if (p.sbuf > 0) { startSkill(G, p, R, false); break }
      if (R.up) { setSt(p, 'prejump'); p.vx = 0; break }
      if (R.down) { setSt(p, 'crouch'); p.vx = 0; break }
      if (R.fwd || R.back) {
        const d = R.fwd ? 1 : -1
        if (p.st !== 'walk' || p.walkDir !== d) { p.st = 'walk'; p.t = 0; p.walkDir = d }
        p.vx = d * p.face * (d > 0 ? c.walkF : c.walkB)
      } else { setSt(p, 'idle'); p.vx = 0 }
      break
    }
    case 'prejump':
      if (p.t >= SIM.PREJUMP) {
        const d = R.fwd ? 1 : R.back ? -1 : 0
        p.st = 'air'; p.t = 0; p.jdir = d
        p.vy = c.jumpV; p.vx = d * p.face * (d > 0 ? c.jumpF : c.jumpB); p.y = .01
        p.baseVx = p.vx
      }
      break
    case 'air':
      if (p.helpless) break
      airControl(p, R)
      if (p.buf > 0) startMove(G, p, p.c.pickMove(G, p, true, R))
      else if (p.sbuf > 0 && !p.airDash) startSkill(G, p, R, true)
      break
    case 'atk':
      runMove(G, p, o, R)
      break
    case 'land':
      p.vx = 0
      if (p.t >= p.land) { setSt(p, R.down ? 'crouch' : 'idle'); p.landCell = -1 }
      break
    case 'hit': case 'block':
      p.vx = 0
      // 跳び込みの上がりで固まっている間は、相手の跳び込みが終わるまで動けない
      if (p.leapStun) {
        if (o.st === 'atk' && o.mv.kind === 'leap') break
        p.leapStun = false; p.stun = Math.min(p.stun, 4)
      }
      // フックで引き寄せられている間は動けない（スレッシュが潰されたら、すぐ放す）
      if (p.pulled) {
        if (o.st === 'atk' && o.mv.kind === 'chain' && o.chain && o.chain.ph === 'pull') break
        p.pulled = false; p.stun = Math.min(p.stun, 4)
      }
      if (--p.stun <= 0) setSt(p, R.down ? 'crouch' : 'idle')
      break
    case 'parried':
      p.vx = 0; p.vy = 0
      if (p.t > SIM.PARRIED_MAX) setSt(p, p.y > 0 ? 'air' : 'idle')
      break
    case 'thrown': case 'airhit': case 'win':
      break
    case 'down':
      p.vx = 0
      if (p.hp > 0 && p.t >= SIM.DOWN_TIME + SIM.WAKE) { setSt(p, 'idle'); p.wakeT = 0 }
      break
  }
}

function endMove(p, R) { setSt(p, R.down ? 'crouch' : 'idle'); p.mv = null }

// 技の進行
function runMove(G, p, o, R) {
  const m = p.mv, t = p.t
  // 先に押した技を、3 フレーム以内ならつかみに切り替える（地上だけ）
  if (!m.air && p.gbuf > 0 && t <= SIM.GRAB_WIN && ['strike', 'parry', 'dash', 'toss', 'rush', 'leap', 'spin', 'chain'].includes(m.kind)) {
    startMove(G, p, 'grab'); return
  }
  switch (m.kind) {
    case 'strike':
      // 振り向く技は、出るまでのあいだ相手の方を向き直す（重なった瞬間に押し出されても向きが合うように）
      if (m.turn && t <= m.startup && o.x !== p.x) p.face = o.x > p.x ? 1 : -1
      if (m.advance && t <= m.startup) p.vx = p.face * m.advance
      else if (!m.air) p.vx = 0
      if (m.dive && t === m.startup) { p.vx = p.face * m.dive.vx; p.vy = m.dive.vy }
      if (m.dive && t < m.startup) p.vy = Math.max(p.vy, 0) * .5
      if (m.air && !m.dive && !p.fromDash) airControl(p, R)
      if (!m.air && t >= m.total) endMove(p, R)
      break
    case 'parry': {
      const end = m.startup + m.active
      // スキルを押し続けると、持続の最後のフレームで止めて当身を続ける（上限 holdMax）
      if (t === end && p.inp.s && p.holdT < m.holdMax - m.active) { p.t--; p.holdT++ }
      if (!m.air && p.t < end) {
        // 当身の間に左右を押すと、その向きのダッシュに移る
        const I = p.inp, P = p.prev
        const lp = !!I.l && !P.l, rp = !!I.r && !P.r
        if (lp !== rp && !p.parryFromDash) { p.dashDir = (rp ? 1 : -1) * p.face; startMove(G, p, 'dash'); break }
        // スキルを押したまま攻撃を押すと、つかみ
        if (p.buf > 0 && I.s) { startMove(G, p, 'grab'); break }
      }
      if (!m.air) { p.vx = 0; if (p.t >= m.total) endMove(p, R) }
      else if (p.t >= end) p.helpless = true
      break
    }
    case 'counter': {
      // 間合いを詰めて、決まった時に必ず当てる
      const dx = o.x - p.x
      if (o.x !== p.x) p.face = dx > 0 ? 1 : -1
      if (t < m.startup) {
        const left = m.startup - t + 1
        if (m.air) {
          const tx = o.x - p.face * m.reach, ty = Math.max(0, o.y + (o.y > 0 ? 10 : 30))
          p.vx = (tx - p.x) / left; p.vy = (ty - p.y) / left
        } else {
          const want = Math.abs(dx) - m.reach
          // 遠くから取ったとき（スレッシュの鎖）は、速く詰める
          p.vx = want > 0 ? Math.sign(dx) * Math.min(want / left + 1, Math.abs(dx) > 200 ? 40 : 14) : 0
        }
      } else if (!m.air) p.vx = 0
      if (t === m.startup) {
        if (m.air) { p.vx = p.face * 1; p.vy = 1 }
        if (o.st === 'parried') counterHit(G, p, o, m)
      }
      if (!m.air && t >= m.total) endMove(p, R)
      break
    }
    case 'dash': {
      // 進んでいる間に K を離すと止まる（離した瞬間だけを見る。走り出してすぐの離しは数えない）
      if (t < m.moveTo && kReleased(p, t, m)) { p.t = m.moveTo; p.dashStop = true }
      const moving = p.t >= m.moveFrom && p.t < m.moveTo
      p.vx = moving ? p.dashDir * p.face * dashSpeed(p, m) : 0
      // 止めたあと stopWin フレームは、進んでいる間と同じ派生が出る
      if (moving || (p.dashStop && p.t < m.moveTo + m.stopWin)) {
        // スキルを押したまま攻撃を押すと、つかみ（攻撃+スキルになるため）
        if (p.gbuf > 0 || (p.buf > 0 && p.inp.s)) { startMove(G, p, 'grab'); break }
        if (p.buf > 0) { startMove(G, p, 'dashSlash', o); break }
        // ダッシュから出した当身は、もうダッシュに戻れない（ダッシュと当身を隙なしで繰り返せないように）
        if (p.sbuf > 0) { startMove(G, p, R.down ? 'parryLow' : 'parryHigh'); p.parryFromDash = true; break }
      }
      if (p.t >= m.total) endMove(p, R)
      break
    }
    case 'airdash': {
      const moving = t >= m.moveFrom && t < m.moveTo
      p.vy = 0
      p.vx = moving ? p.dashDir * p.face * dashSpeed(p, m) : 0
      if (moving) {
        if (p.buf > 0) { const keep = p.vx; startMove(G, p, p.c.pickMove(G, p, true, R)); p.vx = keep * .3; p.fromDash = true; break }
        if (p.sbuf > 0) { startMove(G, p, 'airParry'); p.vx = 0; p.vy = 0; break } // 空中当身はその場で止まる
      }
      if (t >= m.moveTo) {
        // 派生しなかったら、ふつうに落ちる（空中攻撃は出せる。空中スキルはもう出ない）
        p.st = 'air'; p.t = 0; p.mv = null; p.helpless = false
        p.vx = p.dashDir * p.face * 2; p.baseVx = p.vx
      }
      break
    }
    case 'toss':
      // 手から離れるコマで斧を出す
      if (!m.air) p.vx = 0
      if (m.holdMax && t === m.startup - 1) {
        // 山なりとまっすぐは振りかぶりが同じなので、途中で技を入れ替えても動きは続く
        // 下＝手前の山なり、後ろ＝山なり、前・N＝まっすぐ
        const aim = R2 => p.c.moves[R2.down ? 'tossShort' : R2.back ? 'tossArc' : 'tossStraight']
        if (p.inp.s && p.holdT < m.holdLimit) {
          // K を押し続けている間は、振りかぶったまま溜める。相手の方を向き、前後に歩ける（下で止まる）
          p.t--; p.holdT++
          if (o.x !== p.x) p.face = o.x > p.x ? 1 : -1
          const Q = rel(p), d = Q.down ? 0 : Q.fwd ? 1 : Q.back ? -1 : 0
          p.vx = d * p.face * (d > 0 ? m.holdWalk[0] : m.holdWalk[1]); p.walkDir = d
          // 後ろ・下を離してから 4 フレームは山なりのまま（K と同時に離したつもりで、少し早く離れても山なり）
          if (Q.back || Q.down) { p.mv = aim(Q); p.aimT = SIM.AIM_GRACE }
          else if (Q.fwd) { p.mv = aim(Q); p.aimT = 0 }
          else if (p.aimT > 0) p.aimT--
          else p.mv = aim(Q)
        } else if (p.holdT > 0) {
          // 離した（または上限）：向きを入れていればその向き、入れていなければ直前の向きで投げる
          if (R.back || R.down || R.fwd) p.mv = aim(R)
        }
      }
      if (t === m.startup) {
        // 選んだ種類の斧が飛んでいたら、もう一方を投げる
        const cur = p.mv
        if (cur.pair && G.proj.some(x => x.o === p.idx && x.kind === cur.axe)) p.mv = p.c.moves[cur.pair]
        throwAxe(G, p, p.mv)
      }
      if (!m.air && t >= m.total) endMove(p, R)
      break
    case 'rush': {
      // 走る向きは走り出した時に決める。相手が前の一定距離に入ったら叩きつける
      if (t === 1) p.rushFace = p.face
      p.face = p.rushFace
      // 走っている間に K を離すと、急に止まる（隙 stopRec）
      if (t < m.moveTo && kReleased(p, t, m)) p.t = m.total - m.stopRec
      const moving = p.t >= m.moveFrom && p.t < m.moveTo
      p.vx = moving ? p.face * m.speed : 0
      const ahead = (o.x - p.x) * p.face
      if (moving && ahead > 0 && ahead <= m.trigger && !['down', 'airhit', 'thrown'].includes(o.st)) {
        // J を押していれば投げ。叩きつけのダメージは走った距離で増える
        if (p.inp.a || p.buf > 0) { startMove(G, p, m.grab); break }
        const k = (p.t - m.moveFrom) / (m.moveTo - m.moveFrom)
        const dmg = Math.round(m.dmg[0] + (m.dmg[1] - m.dmg[0]) * k)
        startMove(G, p, m.hit); p.dmgOver = dmg
        break
      }
      if (p.t >= m.total) endMove(p, R)
      break
    }
    case 'leap': {
      // しゃがんで溜める → 真上へ少し前に跳ぶ（当たる）→ 頂点で止まる → 斜め前下へ急降下（当たる）
      if (t < m.crouch) { p.vx = 0; p.leapPh = 'crouch' }
      else if (t === m.crouch) { p.vy = m.upV; p.vx = p.face * m.upVx; p.y = .01; p.leapPh = 'rise' }
      else if (p.leapPh === 'rise' && p.vy <= 0) { p.leapPh = 'apex'; p.apexT = t; p.vx = 0; p.vy = 0 }
      else if (p.leapPh === 'apex' && t >= p.apexT + m.apex) {
        // 上がりが当たっていたら、固まった相手の方へ降りる
        if (p.leapRise) p.face = Math.sign(o.x - p.x) || p.face
        p.leapPh = 'dive'; p.vx = p.face * m.diveVx; p.vy = m.diveVy
        if (p.leapRise) {
          // 上がりが当たっていたら、固まった相手の所へ降りる（下りの判定の真ん中が相手に重なるように）
          let y = p.y, vy = m.diveVy, n = 0
          while (y > 0 && n < 60) { vy -= p.c.gravity; y += vy; n++ }
          const tx = o.x - p.face * (m.diveBox[0] + m.diveBox[2]) / 2
          p.vx = Math.max(-8, Math.min(8, (tx - p.x) / Math.max(1, n)))
        }
      }
      break
    }
    case 'grab':
      p.vx = 0
      if (t >= m.total) endMove(p, R)
      break
    case 'spin': {
      // K を押している間は鎖を回し、ゲージが増える。相手の方を向き、前後に歩ける（下で止まる）
      if (o.x !== p.x) p.face = o.x > p.x ? 1 : -1
      const Q = rel(p)
      // 頭の上の当たり判定は、一度当たると rehit フレームのあいだ消える
      if (p.hitDone && ++p.spinCd >= m.rehit) { p.hitDone = false; p.spinCd = 0 }
      if (p.inp.s) {
        const d = Q.down ? 0 : Q.fwd ? 1 : Q.back ? -1 : 0
        p.vx = d * p.face * (d > 0 ? m.walk[0] : m.walk[1]); p.walkDir = d
        p.gauge = Math.min(SIM.GAUGE, p.gauge + 1)
        break
      }
      // 離した：そのフレームの向きだけで決める（直前の向きは見ない。N で離してすぐガードできるように）
      p.vx = 0
      const lv = p.gauge >= SIM.GAUGE ? 2 : p.gauge >= SIM.GAUGE_HALF ? 1 : 0
      if (lv && (Q.fwd || Q.back)) { startMove(G, p, Q.fwd ? 'chainThrow' : 'hookThrow'); initChain(p); break }
      endMove(p, Q)
      break
    }
    case 'airhook': {
      // 投げる → 引き寄せられる → 体を起こす → ふつうの空中（攻撃はできる。空中スキルはもう出ない）
      const c = p.chain
      p.vx = p.vy = 0
      if (!c) { p.st = 'air'; p.t = 0; p.mv = null; break }
      const hx = p.x + p.face * m.from[0], hy = p.y + m.from[1], full = Math.hypot(c.tx - hx, c.ty - hy)
      // 伸びきったフレームも先の当たりを見るため、引き寄せに移るのは次のフレーム
      if (c.ph === 'out') { if (c.len >= full) c.ph = 'pull'; else c.len = Math.min(full, c.len + m.out) }
      else if (c.ph === 'back') {
        // 当たった：鎖を戻してから、何も出せないまま落ちる
        c.len -= m.back
        if (c.len <= 0) { p.st = 'air'; p.t = 0; p.mv = null; p.chain = null; p.vx = 0; p.vy = 0; p.baseVx = 0; p.helpless = true }
      }
      else if (c.ph === 'pull') {
        const dx = c.tx - hx, dy = c.ty - hy, d = Math.hypot(dx, dy)
        // 進めなくなったら（壁や画面の幅で止められたら）、そこで終える
        c.stall = c.prevD !== undefined && d > c.prevD - 1 ? (c.stall || 0) + 1 : 0
        c.prevD = d
        if (d <= m.pull || c.stall >= 2) { if (d <= m.pull) { p.x += dx; p.y += dy } c.ph = 'done'; c.len = 0; c.doneT = t }
        else { p.vx = dx / d * m.pull; p.vy = dy / d * m.pull; c.len = d - m.pull }
      } else if (c.ph === 'done' && t >= c.doneT + m.after) {
        p.st = 'air'; p.t = 0; p.mv = null; p.chain = null; p.vx = p.face * .8; p.baseVx = p.vx; p.vy = 0
      }
      break
    }
    case 'chain': {
      // 振りかぶり → 伸びる → 戻る（または引き寄せる）→ 隙
      p.vx = 0
      const c = p.chain
      if (!c) { endMove(p, R); break }
      // ゲージは、つかみに切り替えられる間（3 フレーム）を過ぎてから使う
      if (t === SIM.GRAB_WIN + 1) p.gauge = 0
      if (t === m.startup) { c.ph = 'out'; c.len = 0; G.ev.push({ k: 'toss', p: p.idx }) }
      if (c.ph === 'out' && c.len >= c.reach) c.ph = 'back'
      if (c.ph === 'out') c.len = Math.min(c.reach, c.len + m.speed[c.lv - 1])
      else if (c.ph === 'back') { c.len -= m.back; if (c.len <= 0) { c.len = 0; c.ph = 'done'; c.doneT = t } }
      if (c.ph === 'done' && t >= c.doneT + m.rec) endMove(p, R)
      break
    }
    case 'throw':
      throwStep(G, p, o, m)
      if (p.st === 'atk' && p.mv === m && t >= m.total) endMove(p, R)
      break
  }
}

// 走っている間に K を離したか。走り出して STOP_GRACE フレームの時に押していたら「押し続けていた」印を付け、
// そのあと K が上がっていたら離したとみる（ヒットストップの間に離しても取りこぼさない）
function kReleased(p, t, m) {
  if (t >= m.moveFrom + SIM.STOP_GRACE && p.inp.s) p.kHeld = true
  return !!p.kHeld && !p.inp.s
}
// ダッシュの速さ（前と後ろで違う）
const dashSpeed = (p, m) => p.dashDir < 0 && m.speedB ? m.speedB : m.speed
// つかみの間合い（スレッシュのコマ投げはゲージで延びる）
const grabRange = (p, m) => m.rangeLv && p.grabLv ? m.rangeLv[p.grabLv - 1] : m.range

function airControl(p, R) {
  if (p.baseVx === undefined) p.baseVx = p.vx
  const want = R.fwd ? p.face : R.back ? -p.face : 0
  p.vx += want * p.c.airCtl
  p.vx = Math.max(p.baseVx - p.c.airCtlMax, Math.min(p.baseVx + p.c.airCtlMax, p.vx))
}

// 動きと着地
function physics(G, p) {
  p.px = p.x
  if (p.st === 'thrown' || p.st === 'parried') return
  if (isAir(p)) {
    const m = p.st === 'atk' ? p.mv : null
    const float = m && ((m.kind === 'airdash') || m.kind === 'airhook' || (m.kind === 'counter' && p.t < m.startup) || (m.kind === 'leap' && p.leapPh === 'apex'))
    if (!float) p.vy -= m && m.kind === 'leap' && p.leapPh === 'rise' && m.riseG ? m.riseG : p.c.gravity
    p.y += p.vy
    p.x += p.vx
    if (p.y <= 0) { p.y = 0; p.vy = 0; landed(G, p) }
  } else p.x += p.vx
  if (p.pushT > 0) {
    // 押し戻し。壁で止まった分は、攻撃した側が下がる
    const lo = SIM.WALL, hi = SIM.STAGE - SIM.WALL
    const nx = p.x + p.pushV, cx = Math.max(lo, Math.min(hi, nx))
    p.x = cx; p.pushT--
    const a = G.p[p.pushFrom]
    if (nx !== cx && a && onGround(a)) a.x -= nx - cx
  }
}

function landed(G, p) {
  p.airDash = false; p.helpless = false; p.fromDash = false
  // 斧で空中からはたき落とされたときは、ダウンせず足から着地する
  if (p.st === 'airhit' && p.noDown && p.hp > 0) { p.noDown = false; p.st = 'land'; p.t = 0; p.land = 10; p.landCell = -1; p.landMv = null; p.vx = 0; p.mv = null; return }
  if (p.st === 'airhit') { setSt(p, 'down'); p.vx = 0; G.ev.push({ k: 'thud', p: p.idx }); return }
  const m = p.st === 'atk' ? p.mv : null, mt = p.t
  p.vx = 0; p.baseVx = undefined
  p.st = 'land'; p.t = 0
  p.land = m && m.landTime ? m.landTime : SIM.LAND
  // スレッシュの空中攻撃：鎖を戻す前に着地すると、大きな着地の隙
  if (m && m.chainLand && mt < m.chainLand) p.land = m.landLong
  p.landCell = m && m.landCell !== undefined ? m.landCell : -1
  p.landMv = m && m.landCell !== undefined ? m : null
  p.mv = null
}

// 押し合いと、ステージの端、画面の幅
function separate(G) {
  const [a, b] = G.p
  const pa = pushBox(a), pb = pushBox(b)
  if (pa && pb && overlap(pa, pb)) {
    const s = a.x < b.x ? -1 : a.x > b.x ? 1 : (a.face > 0 ? -1 : 1)
    const ov = Math.min(pa[2], pb[2]) - Math.max(pa[0], pb[0])
    a.x += s * ov / 2; b.x -= s * ov / 2
  }
  const lo = SIM.WALL, hi = SIM.STAGE - SIM.WALL, gap = SIM.VIEW - 2 * SIM.WALL
  for (const p of G.p) p.x = Math.max(lo, Math.min(hi, p.x))
  // 画面より離れない
  const d = Math.abs(a.x - b.x)
  if (d > gap) {
    const ex = d - gap
    const away = p => { const o = G.p[1 - p.idx]; return Math.sign(p.x - p.px) === Math.sign(p.x - o.x) ? Math.abs(p.x - p.px) : 0 }
    let ea = Math.min(ex, away(a)), eb = Math.min(ex - ea, away(b))
    const left = ex - ea - eb
    a.x -= Math.sign(a.x - b.x) * (ea + left / 2); b.x -= Math.sign(b.x - a.x) * (eb + left / 2)
  }
  // まだ重なっていれば、壁にいない方を動かす
  const pa2 = pushBox(a), pb2 = pushBox(b)
  if (pa2 && pb2 && overlap(pa2, pb2)) {
    const ov = Math.min(pa2[2], pb2[2]) - Math.max(pa2[0], pb2[0])
    const s = a.x < b.x ? -1 : 1
    if (a.x <= lo + .01 || a.x >= hi - .01) b.x -= s * ov; else a.x += s * ov
  }
}

function pushBox(p) {
  const k = p.c.push
  if (p.st === 'down' || p.st === 'thrown') return null
  if (p.st === 'atk' && p.mv.kind === 'dash') return null // ダッシュは体をすり抜ける
  if (isAir(p)) return [p.x - k.w, p.y + k.airY, p.x + k.w, p.y + k.airY + k.airH]
  return [p.x - k.w, 0, p.x + k.w, k.h]
}

// 箱を世界の座標へ
function worldBox(p, b) {
  const x1 = p.face > 0 ? p.x + b[0] : p.x - b[2]
  const x2 = p.face > 0 ? p.x + b[2] : p.x - b[0]
  return [x1, p.y + b[1], x2, p.y + b[3]]
}

// スレッシュの鎖：手から先までの線（世界の座標）。当たり・止められる判定・描画で使う
const chainLine = (p, fx, fy, tx, ty) => ({ x0: p.x + p.face * fx, y0: p.y + fy, x1: p.x + p.face * tx, y1: p.y + ty })
function chainSeg(p) {
  if (p.st !== 'atk') return null
  const m = p.mv
  if (m.kind === 'airhook') {
    const c = p.chain
    if (!c || !c.len || c.ph === 'done') return null
    const hx = p.x + p.face * m.from[0], hy = p.y + m.from[1], full = Math.hypot(c.tx - hx, c.ty - hy) || 1
    const k = Math.min(1, c.len / full)
    return { x0: hx, y0: hy, x1: hx + (c.tx - hx) * k, y1: hy + (c.ty - hy) * k }
  }
  if (m.kind === 'chain') {
    const c = p.chain
    if (!c || !c.len || (c.ph !== 'out' && c.ph !== 'back' && c.ph !== 'pull')) return null
    return chainLine(p, m.from[0], m.from[1], m.from[0] + c.len, m.tipY)
  }
  if (m.chain && m.kind === 'strike') {
    // 空中攻撃：3 フレームで伸びて、当たるコマの間は伸びきり、10 フレームで戻る
    const t = p.t - m.startup, back = 10
    if (t < 0 || t >= m.active + back) return null
    const k = t < 3 ? (t + 1) / 3 : t < m.active ? 1 : 1 - (t - m.active + 1) / (back + 1)
    const [fx, fy] = m.chain.from, [tx, ty] = m.chain.to
    return chainLine(p, fx, fy, fx + (tx - fx) * k, fy + (ty - fy) * k)
  }
  return null
}

function hurtBoxes(p) {
  const h = p.c.hurt
  switch (p.st) {
    case 'airhit': case 'down': case 'win': case 'thrown': return []
    case 'air': return [worldBox(p, h.air)]
    case 'crouch': return [worldBox(p, h.crouch)]
    case 'hit': case 'block': return [worldBox(p, p.low ? h.crouch : h.stand)]
    case 'parried': return [worldBox(p, p.y > 0 ? h.air : h.stand)]
    case 'atk': {
      const m = p.mv
      if (m.kind === 'throw') return []
      if (m.air || (m.kind === 'leap' && p.y > 0)) return [worldBox(p, h.air)]
      const out = [worldBox(p, m.hurt || (m.crouching ? h.crouch : h.stand))]
      if (m.ext && p.t >= m.startup) out.push(worldBox(p, m.ext))
      return out
    }
    case 'land': return [worldBox(p, p.landMv && p.landMv.dive ? h.crouch : h.stand)]
    default: return [worldBox(p, h.stand)]
  }
}

function hitBox(p) {
  if (p.st !== 'atk' || p.hitDone) return null
  const m = p.mv
  if (m.kind === 'leap') return p.leapPh === 'rise' && !p.leapRise ? worldBox(p, m.riseBox) : p.leapPh === 'dive' ? worldBox(p, m.diveBox) : null
  // 鎖回し：頭の上でフックが回る輪（K を押している間だけ）
  if (m.kind === 'spin') {
    if (!p.inp.s || p.t < m.hitFrom) return null
    const [hx, hy] = m.hand
    return worldBox(p, [hx - m.radius - 5, hy - 12, hx + m.radius + 5, hy + 30])
  }
  if (m.kind !== 'strike') return null
  const on = m.dive ? p.t >= m.startup : p.t >= m.startup && p.t < m.startup + m.active
  return on ? worldBox(p, m.box) : null
}

const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

function airRemain(a, m) {
  let y = a.y, vy = a.vy, n = 0
  while (y > 0 && n < 300) { vy -= a.c.gravity; y += vy; n++ }
  return n + (m.chainLand && a.t + n < m.chainLand ? m.landLong : (m.landTime || SIM.LAND))
}

function canGuard(d, a, guard) {
  if (!(canAct(d) || d.st === 'block')) return false
  const I = d.inp
  const away = a.x > d.x ? I.l : a.x < d.x ? I.r : (d.face > 0 ? I.l : I.r)
  if (!away) return false
  if (guard === 'stand') return !I.d
  if (guard === 'crouch') return !!I.d
  return true
}

// 攻撃のガードの段。跳び込みは、上がりが中段、下りが上段
const atkGuard = (a, m) => m.kind === 'leap' ? (a.leapPh === 'rise' ? 'any' : 'stand') : m.guard

// スーパーアーマーで1発耐えられる状態か
function armored(d) {
  return d.st === 'atk' && !d.armorUsed && (d.mv.armor || (d.mv.armorTo !== undefined && d.t <= d.mv.armorTo))
}

// 当身が今、攻撃を取れる状態か
function parrying(p) {
  return p.st === 'atk' && p.mv.kind === 'parry' && p.t >= p.mv.startup && p.t < p.mv.startup + p.mv.active
}

function dealDamage(G, d, amt) {
  if (G.koBy === 'time') return // 時間切れのあとは体力を変えない（相打ちの KO は両方に当てる）
  const before = d.hp, a = G.p[1 - d.idx]
  d.hp = Math.max(G.training ? 1 : 0, d.hp - amt)
  const done = before - d.hp
  // オラフの白い体力：受けたダメージ ×（受ける前に減っていた体力の割合）。減った体力の分まで
  if (d.c.white && done > 0) d.white = Math.min(SIM.HP - d.hp, d.white + Math.round(done * (SIM.HP - before) / SIM.HP))
  // オラフがダメージを与えたら、同じだけ白い体力が戻る
  if (a.c.white && a.white > 0 && done > 0 && a.hp > 0) { const h = Math.min(a.white, done); a.hp += h; a.white -= h }
  if (d.hp === 0) koStart(G)
}

function knockDown(G, d, dir, vy = 4) {
  d.st = 'airhit'; d.t = 0; d.mv = null; d.helpless = false; d.noDown = false; d.leapStun = false
  d.vy = d.hp === 0 ? 5 : vy; d.vx = dir * 2; d.y = Math.max(d.y, .01)
}

function checkHits(G) {
  const hits = [], parries = []
  for (const a of G.p) {
    const d = G.p[1 - a.idx], hb = hitBox(a)
    if (!hb) continue
    const hurt = hurtBoxes(d).find(h => overlap(hb, h))
    if (!hurt) continue
    if (parrying(d) && d.mv.catches.includes(atkGuard(a, a.mv))) parries.push({ a, d, hb, hurt })
    else hits.push({ a, d, hb, hurt, m: a.mv, at: a.t, guard: atkGuard(a, a.mv) })
  }
  for (const h of parries) parrySuccess(G, h)
  for (const h of hits) applyHit(G, h)
  return hits.length + parries.length > 0
}

// 当身成功：相手はその場で固まり、シェンは斬り返しに入る
function parrySuccess(G, { a, d, hb, hurt }) {
  a.hitDone = true
  const x = (Math.max(hb[0], hurt[0]) + Math.min(hb[2], hurt[2])) / 2
  const y = (Math.max(hb[1], hurt[1]) + Math.min(hb[3], hurt[3])) / 2
  a.st = 'parried'; a.t = 0; a.mv = null; a.vx = 0; a.vy = 0; a.pushT = 0
  const counter = d.mv.counter
  startMove(G, d, counter, a)
  G.stop = SIM.STOP_PARRY
  G.ev.push({ k: 'parry', x, y, p: d.idx })
}

function counterHit(G, p, o, m) {
  const dir = Math.sign(o.x - p.x) || p.face
  dealDamage(G, o, m.dmg * 10)
  knockDown(G, o, dir)
  G.stop = SIM.STOP_HIT
  G.ev.push({ k: 'hit', x: (p.x + o.x) / 2, y: o.y + 70, p: o.idx, dmg: m.dmg })
}

// 相打ちでも両方当たるよう、技は当たった時点のものを使う
function applyHit(G, { a, d, hb, hurt, m, at, guard }) {
  const blocked = canGuard(d, a, guard)
  const dir = Math.sign(d.x - a.x) || a.face
  const rise = m.kind === 'leap' && a.leapPh === 'rise'
  const dmg = rise ? m.riseDmg : a.dmgOver || m.dmg // 突進の叩きつけは、走った距離のダメージ
  a.hitDone = true
  // スレッシュ：J の攻撃が当たるとゲージが増える（ガードでは増えない）
  if (!blocked && a.c.gaugeOnHit && m.kind === 'strike') a.gauge = Math.min(SIM.GAUGE, a.gauge + a.c.gaugeOnHit)
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  const fx = (Math.max(hb[0], hurt[0]) + Math.min(hb[2], hurt[2])) / 2
  const fy = (Math.max(hb[1], hurt[1]) + Math.min(hb[3], hurt[3])) / 2
  G.ev.push({ k: blocked ? 'block' : 'hit', x: fx, y: fy, p: d.idx, dmg })
  // スーパーアーマー：物理を1発だけ、のけぞらずに耐える（ダメージは受ける）
  if (!blocked && armored(d)) {
    d.armorUsed = true
    dealDamage(G, d, dmg * 10)
    G.ev.push({ k: 'armor', x: fx, y: fy, p: d.idx })
    if (d.hp === 0) knockDown(G, d, dir)
    return
  }
  const wasAir = isAir(d) || d.st === 'prejump'
  const low = blocked ? !!d.inp.d : canAct(d) ? d.st === 'crouch' : d.st === 'hit' ? d.low : d.st === 'atk' ? !!d.mv.crouching : false
  dealDamage(G, d, blocked ? dmg : dmg * 10)
  // 跳び込みの上がりが地上の相手に当たった：ダウンさせず固めて、下りにつなげる
  if (rise && !blocked && !wasAir && d.hp > 0) {
    a.hitDone = false; a.leapRise = true; a.vx = 0
    d.st = 'hit'; d.t = 0; d.mv = null; d.vx = 0; d.low = low; d.stun = 30; d.leapStun = true; d.pushT = 0
    return
  }
  if (!blocked && (wasAir || d.hp === 0 || m.down)) { knockDown(G, d, dir); return }
  if (d.hp === 0) { knockDown(G, d, dir); return }
  // 空中技は、攻撃した側が着地して動けるまでのフレームを先に数える。コンボにならないように
  const remain = m.air ? airRemain(a, m) : m.total - at
  d.stun = blocked && m.blockStun ? m.blockStun : remain + (blocked ? m.onBlock : m.onHit)
  d.low = low; d.leapStun = false
  d.st = blocked ? 'block' : 'hit'; d.t = 0; d.mv = null; d.vx = 0
  d.pushV = dir * (blocked ? SIM.PUSH_BLOCK : SIM.PUSH_HIT) / SIM.PUSH_T; d.pushT = SIM.PUSH_T
  d.pushFrom = a.idx
}

// ---- つかみと投げ ----
function throwable(o) {
  if (!onGround(o) || o.y > 0) return false
  if (['hit', 'block', 'down', 'airhit', 'parried', 'thrown', 'win'].includes(o.st)) return false
  if (o.wakeT <= SIM.WAKE_GUARD) return false
  if (o.st === 'atk' && o.mv.kind === 'throw') return false
  return true
}

function checkThrows(G) {
  const tries = []
  for (const a of G.p) {
    if (a.st !== 'atk' || a.mv.kind !== 'grab' || a.hitDone) continue
    const m = a.mv
    if (a.t < m.startup || a.t >= m.startup + m.active) continue
    const o = G.p[1 - a.idx]
    if (throwable(o) && Math.abs(o.x - a.x) <= grabRange(a, m)) tries.push(a)
  }
  if (tries.length === 2) {
    // 同時につかんだら、両方はじかれる
    for (const a of tries) techSplit(G, a, G.p[1 - a.idx])
    return
  }
  for (const a of tries) startThrow(G, a, G.p[1 - a.idx])
}

function startThrow(G, a, d) {
  a.hitDone = true
  if (d.x !== a.x) a.face = d.x > a.x ? 1 : -1
  startMove(G, a, a.mv.throw)
  a.throwShift = 0
  const x0 = d.x
  d.st = 'thrown'; d.t = 0; d.mv = null; d.vx = d.vy = 0; d.thrownBy = a.idx; d.pushT = 0
  placeVictim(a, d, 0)
  // 離れた所からつかんだら、最初のコマの間に引き寄せる（瞬間移動しない）
  a.pullDx = x0 - d.x
  G.ev.push({ k: 'grab', p: d.idx })
}

function techSplit(G, a, d) {
  for (const [p, s] of [[a, -1], [d, 1]]) {
    const dir = Math.sign(d.x - a.x) || a.face
    p.st = 'block'; p.t = 0; p.mv = null; p.stun = SIM.TECH_STUN; p.low = false; p.y = 0; p.vy = 0; p.vx = 0; p.thrownBy = -1
    p.pushV = s * dir * 30 / SIM.PUSH_T; p.pushT = SIM.PUSH_T; p.pushFrom = -1
    p.x = p.px = p.x
  }
  G.ev.push({ k: 'tech', x: (a.x + d.x) / 2, y: 70 })
}

// 投げの各コマで、相手をどこに・どの絵で描くか（絵のメモ victim から）
function placeVictim(a, d, cell) {
  const m = a.st === 'atk' && a.mv.victim ? a.mv : a.c.moves.throw, v = m.victim[Math.min(cell, m.victim.length - 1)]
  d.x = Math.max(SIM.WALL, Math.min(SIM.STAGE - SIM.WALL, a.x + a.face * (v.at[0] - m.anchor[0])))
  d.y = Math.max(0, m.anchor[1] - v.at[1])
  d.thrownCell = v.frame
  d.thrownFace = a.face * (v.flip ? -1 : 1)
}

// 投げる側が押している向き（前＝1、後ろ＝-1、なし＝0）。人も CPU も、裏の計算もこれで決まる
function throwWant(p) { const R = rel(p); return R.fwd ? 1 : R.back ? -1 : 0 }
// 壁に向かって投げるときは、投げ終わりの相手が画面に収まるよう、投げる側を下げる（from のコマから先を見る）
function throwShiftFor(a, m, face, from) {
  const offs = m.victim.slice(from).map(v => v.at[0] - m.anchor[0])
  const far = Math.max(0, ...offs) + 40, back = Math.min(...offs) < 0, near = Math.min(...offs) - 40
  const lo = SIM.WALL, hi = SIM.STAGE - SIM.WALL
  if (face > 0 && a.x + far > hi) return Math.max(lo, hi - far) - a.x
  if (face < 0 && a.x - far < lo) return Math.min(hi, lo + far) - a.x
  if (back && face > 0 && a.x + near < lo) return Math.min(hi, lo - near) - a.x
  if (back && face < 0 && a.x - near > hi) return Math.max(lo, hi + near) - a.x
  return 0
}

function throwStep(G, a, d, m) {
  if (d.st !== 'thrown' || d.thrownBy !== a.idx) return
  // 投げ抜け：つかまれてから tech フレーム以内に攻撃+スキル
  if (a.t <= m.tech && d.gbuf > 0) { techSplit(G, a, d); return }
  // 投げ抜けの受付が終わった時に、投げる側が押している向きで投げる向きを決める
  if (a.t === m.tech + 1) {
    const want = throwWant(a)
    if (want && want !== m.natural) a.throwTurn = 1 // 逆へ投げる：持ち上げたコマで振り向く
    a.throwShift = throwShiftFor(a, m, a.throwTurn ? -a.face : a.face, a.throwTurn ? m.turnCell : 0)
  }
  // 壁際では、投げ抜けの受付が終わってから 8 フレームかけて投げる側を下げる
  if (a.throwShift && a.t > m.tech && a.t <= m.tech + 8) a.x += a.throwShift / 8
  let acc = 0, cell = 0
  for (let i = 0; i < m.dur.length; i++) { if (a.t < acc + m.dur[i]) { cell = i; break } acc += m.dur[i]; cell = i }
  if (a.throwTurn === 1 && cell >= m.turnCell) { a.face = -a.face; a.throwTurn = 2 }
  placeVictim(a, d, cell)
  if (cell === 0 && a.pullDx) d.x = Math.max(SIM.WALL, Math.min(SIM.STAGE - SIM.WALL, d.x + a.pullDx * Math.max(0, 1 - a.t / m.dur[0])))
  const slamAt = m.dur.slice(0, m.slam).reduce((x, y) => x + y, 0)
  if (a.t === slamAt) {
    d.st = 'down'; d.t = 0; d.y = 0; d.face = -a.face; d.thrownBy = -1
    dealDamage(G, d, m.dmg * 10)
    G.stop = SIM.STOP_HIT
    G.ev.push({ k: 'hit', x: d.x, y: 30, p: d.idx, dmg: m.dmg })
    G.ev.push({ k: 'thud', p: d.idx })
  }
}

function faceEachOther(G) {
  for (const p of G.p) {
    const o = G.p[1 - p.idx]
    if ((canAct(p) || p.st === 'land' || p.st === 'prejump') && o.x !== p.x) p.face = o.x > p.x ? 1 : -1
  }
}

// ---- 斧（弾）----
function throwAxe(G, p, m) {
  if (G.proj.some(x => x.o === p.idx && x.kind === m.axe)) return // 同じ種類は画面に1本まで
  // 溜めた長さで速くなる（山なりは前への速さだけ。高さは同じで、遠くへ飛ぶ）
  const hold = m.holdMax ? Math.min(p.holdT, m.holdMax) : 0 // 速さは holdMax で頭打ち
  const k = m.holdMax ? 1 + m.holdGain * hold / m.holdMax : 1
  // ダメージも溜めた長さで増える（1/10 単位で持つ。holdMax で dmg + holdDmg）
  const dmg10 = Math.round((m.dmg + (m.holdDmg || 0) * (m.holdMax ? hold / m.holdMax : 0)) * 10)
  G.proj.push({
    o: p.idx, kind: m.axe, dmg: dmg10 / 10, dmg10, t: 0, hold,
    x: p.x + p.face * m.from[0], y: p.y + m.from[1], vx: p.face * m.pvx * k, vy: m.pvy, g: m.pg,
  })
  G.ev.push({ k: 'toss', p: p.idx })
}
const axeBox = x => [x.x - 12, x.y - 12, x.x + 12, x.y + 12]
// ダッシュで進んでいる間は、弾をすり抜ける
function passesAxes(d) {
  if (d.st !== 'atk') return false
  const m = d.mv
  return (m.kind === 'dash' || m.kind === 'airdash') && d.t >= m.moveFrom && d.t < m.moveTo
}
function moveAxes(G) {
  for (const x of G.proj) {
    x.t++; x.vy -= x.g; x.x += x.vx; x.y += x.vy
    if (x.y <= 0 || x.x < 0 || x.x > SIM.STAGE || x.t > 240) x.dead = true
  }
  // 斧どうしがぶつかると、両方消える
  for (const a of G.proj) for (const b of G.proj) {
    if (a.o < b.o && !a.dead && !b.dead && overlap(axeBox(a), axeBox(b))) {
      a.dead = b.dead = true
      G.ev.push({ k: 'clash', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    }
  }
  G.proj = G.proj.filter(x => !x.dead)
}
// 物理の攻撃の当たる判定が、相手の弾に触れたら、弾は消える（攻撃はそのまま続く）
function shootDown(G) {
  for (const a of G.p) {
    const hb = hitBox(a)
    if (!hb) continue
    for (const x of G.proj) {
      if (x.o === a.idx || x.dead || !overlap(hb, axeBox(x))) continue
      x.dead = true
      G.ev.push({ k: 'clash', x: x.x, y: x.y, p: a.idx, src: 'shoot' })
    }
  }
  G.proj = G.proj.filter(x => !x.dead)
}
// ---- スレッシュの鎖 ----
// 鎖を伸ばす・フックを出す：ゲージの段（半分以上＝1、満タン＝2）を決める。ゲージは少し後で使う（runMove）
function initChain(p) {
  const lv = p.gauge >= SIM.GAUGE ? 2 : 1, m = p.mv
  p.chain = { len: 0, ph: 'wind', lv, reach: m.reachLv ? m.reachLv[lv - 1] : m.reach }
}
const chainBox = s => [Math.min(s.x0, s.x1), Math.min(s.y0, s.y1) - 8, Math.max(s.x0, s.x1), Math.max(s.y0, s.y1) + 8]
function chainHits(G) {
  // 先に両方の当たりを決めてから、まとめて当てる（同じフレームの相打ちで 1P だけが勝たないように）
  const todo = []
  for (const a of G.p) {
    const c = a.chain
    if (!c || a.st !== 'atk' || (a.mv.kind !== 'chain' && a.mv.kind !== 'airhook')) continue
    const m = a.mv, d = G.p[1 - a.idx]
    if (m.kind === 'airhook') {
      // 空中フック：鎖に攻撃か斧が触れたら、止まって落ちる（スレッシュは動けないまま落ちる）
      const s = chainSeg(a)
      if (!s) continue
      const box = chainBox(s), hb = hitBox(d)
      const ax = G.proj.find(x => x.o === d.idx && !x.dead && overlap(box, axeBox(x)))
      if ((hb && overlap(hb, box)) || ax) {
        todo.push(() => {
          if (ax) ax.dead = true
          G.ev.push({ k: 'clash', x: s.x1, y: s.y1, p: d.idx, src: 'chain' })
          a.st = 'air'; a.t = 0; a.mv = null; a.chain = null; a.vx = 0; a.vy = 0; a.helpless = true
        })
        continue
      }
      // 伸びている間に先が相手に当たったら、ダメージ（弾）。スレッシュは動かない
      if (c.ph !== 'out' || passesAxes(d)) continue
      const tip = [s.x1 - 14, s.y1 - 14, s.x1 + 14, s.y1 + 14]
      if (hurtBoxes(d).some(h => overlap(tip, h))) todo.push(() => airHookHit(G, a, d, m, c, s))
      continue
    }
    if (c.ph === 'pull') { pullStep(G, a, d, m, c); continue }
    if (c.ph !== 'out') continue
    const s = chainSeg(a)
    if (!s) continue
    // 止められる：相手の攻撃の当たる判定や、相手の弾が鎖のどこかに触れた（スレッシュはダメージを受けない）
    const box = chainBox(s), hb = hitBox(d)
    const ax = G.proj.find(x => x.o === d.idx && !x.dead && overlap(box, axeBox(x)))
    if ((hb && overlap(hb, box)) || ax) {
      todo.push(() => { if (ax) ax.dead = true; c.ph = 'back'; G.ev.push({ k: 'clash', x: s.x1, y: s.y1, p: d.idx, src: 'chain' }) })
      continue
    }
    // 当たるのは先だけ
    if (m.mode === 'hook' && passesAxes(d)) continue
    const tip = [s.x1 - 14, s.y1 - 14, s.x1 + 14, s.y1 + 14]
    const hurt = hurtBoxes(d).find(h => overlap(tip, h))
    if (!hurt) continue
    todo.push(() => { if (m.mode === 'extend') chainStrike(G, a, d, m, c, tip, hurt); else hookHit(G, a, d, m, c, s) })
  }
  for (const f of todo) f()
  G.proj = G.proj.filter(x => !x.dead)
}
// 鎖を伸ばす（物理）の先が当たった：当身で取れる。当たればダウン
function chainStrike(G, a, d, m, c, tip, hurt) {
  c.ph = 'back'
  if (parrying(d) && d.mv.catches.includes(m.guard)) { parrySuccess(G, { a, d, hb: tip, hurt }); return }
  const blocked = canGuard(d, a, m.guard)
  const dir = Math.sign(d.x - a.x) || a.face, dmg = m.dmg[c.lv - 1]
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  G.ev.push({ k: blocked ? 'block' : 'hit', x: (tip[0] + tip[2]) / 2, y: (tip[1] + tip[3]) / 2, p: d.idx, dmg, src: 'chain' })
  if (!blocked && armored(d)) {
    d.armorUsed = true; dealDamage(G, d, dmg * 10)
    G.ev.push({ k: 'armor', x: (tip[0] + tip[2]) / 2, y: (tip[1] + tip[3]) / 2, p: d.idx })
    if (d.hp === 0) knockDown(G, d, dir)
    return
  }
  dealDamage(G, d, blocked ? dmg : dmg * 10)
  if (!blocked || d.hp === 0) { knockDown(G, d, dir); return }
  // ガード：鎖が戻り終わって動けるまでの残りに、ガードの不利を足す
  const remain = Math.ceil(c.len / m.back) + m.rec
  d.stun = remain + m.onBlock; d.low = !!d.inp.d
  d.st = 'block'; d.t = 0; d.mv = null; d.vx = 0; d.leapStun = false
  d.pushV = dir * SIM.PUSH_BLOCK / SIM.PUSH_T; d.pushT = SIM.PUSH_T; d.pushFrom = -1
}
// フック（弾）の先が当たった：ガードされても引き寄せる。当身では取れない
function hookHit(G, a, d, m, c, s) {
  const blocked = canGuard(d, a, 'any')
  const dir = Math.sign(d.x - a.x) || a.face, dmg10 = m.dmg[c.lv - 1] * 10
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  G.ev.push({ k: blocked ? 'block' : 'hit', x: s.x1, y: s.y1, p: d.idx, dmg: dmg10 / 10, src: 'hook' })
  const low = blocked ? !!d.inp.d : d.st === 'crouch'
  dealDamage(G, d, blocked ? Math.round(dmg10 / 10) : dmg10)
  if (d.hp === 0) { knockDown(G, d, dir); c.ph = 'back'; return }
  c.ph = 'pull'
  d.st = blocked ? 'block' : 'hit'; d.t = 0; d.mv = null; d.vx = 0; d.vy = 0; d.stun = 999; d.pulled = true
  d.low = low; d.pushT = 0; d.helpless = false; d.leapStun = false; d.airDash = false
}
// 空中フックの先が当たった：弾なので当身では取れない。のけぞりは、スレッシュが着地して動けるまで＋adv（連続技にならない）
function airHookHit(G, a, d, m, c, s) {
  c.ph = 'back'
  const blocked = canGuard(d, a, 'any')
  const dir = Math.sign(d.x - a.x) || a.face, dmg10 = m.dmg * 10
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  G.ev.push({ k: blocked ? 'block' : 'hit', x: s.x1, y: s.y1, p: d.idx, dmg: m.dmg, src: 'airHook' })
  const wasAir = isAir(d) || d.st === 'prejump'
  const low = blocked ? !!d.inp.d : canAct(d) ? d.st === 'crouch' : d.st === 'hit' ? d.low : d.st === 'atk' ? !!d.mv.crouching : false
  dealDamage(G, d, blocked ? Math.round(dmg10 / 10) : dmg10)
  if (d.hp === 0) { knockDown(G, d, dir); return }
  if (!blocked && wasAir) { knockDown(G, d, dir, 2); d.noDown = true; return } // 斧と同じく足から着地
  // 鎖を戻し終えたフレームから落ち始めるので、1 引く
  d.stun = Math.ceil(c.len / m.back) + airRemain(a, {}) - 1 + (blocked ? m.blockAdv : m.hitAdv)
  d.low = low; d.leapStun = false
  d.st = blocked ? 'block' : 'hit'; d.t = 0; d.mv = null; d.vx = 0
  d.pushV = dir * (blocked ? SIM.PUSH_BLOCK : SIM.PUSH_HIT) / SIM.PUSH_T; d.pushT = SIM.PUSH_T; d.pushFrom = -1
}
// 引き寄せ：鎖を戻しながら相手を運ぶ。着いたら、スレッシュが adv フレーム先に動ける
function pullStep(G, a, d, m, c) {
  const end = m.pullTo - m.from[0]
  c.len = Math.max(end, c.len - m.back)
  d.x = Math.max(SIM.WALL, Math.min(SIM.STAGE - SIM.WALL, a.x + a.face * (m.from[0] + c.len)))
  d.y = Math.max(0, d.y - 8)
  if (c.len <= end) {
    d.y = 0; d.pulled = false; d.stun = m.rec + (d.st === 'block' ? m.blockAdv : m.adv)
    c.ph = 'done'; c.len = 0; c.doneT = a.t
  }
}
function axeHits(G) {
  for (const x of G.proj) {
    const d = G.p[1 - x.o]
    if (passesAxes(d)) continue
    const bx = axeBox(x), hurt = hurtBoxes(d).find(h => overlap(bx, h))
    if (!hurt) continue
    x.dead = true
    axeHit(G, x, d)
  }
  G.proj = G.proj.filter(x => !x.dead)
}
// 斧が当たった：のけぞりは斧が当たった時から数える。弾なのでダウンしない。当身では取れない
function axeHit(G, x, d) {
  const from = { x: x.x - Math.sign(x.vx || 1) * 40 }
  const blocked = canGuard(d, from, 'any')
  const dir = Math.sign(x.vx) || (d.x > x.x ? 1 : -1)
  G.stop = blocked ? SIM.STOP_BLOCK : SIM.STOP_HIT
  G.ev.push({ k: blocked ? 'block' : 'hit', x: x.x, y: x.y, p: d.idx, dmg: x.dmg, src: 'axe' })
  const wasAir = isAir(d) || d.st === 'prejump'
  const low = blocked ? !!d.inp.d : canAct(d) ? d.st === 'crouch' : d.st === 'hit' ? d.low : d.st === 'atk' ? !!d.mv.crouching : false
  dealDamage(G, d, blocked ? Math.round(x.dmg10 / 10) : x.dmg10) // 削りは 1/10
  if (d.hp === 0) { knockDown(G, d, dir); return }
  if (!blocked && wasAir) { knockDown(G, d, dir, 2); d.noDown = true; return }
  d.stun = blocked ? SIM.AXE_BLOCK : SIM.AXE_HIT
  d.low = low; d.leapStun = false
  d.st = blocked ? 'block' : 'hit'; d.t = 0; d.mv = null; d.vx = 0
  d.pushV = dir * (blocked ? SIM.PUSH_BLOCK : SIM.PUSH_HIT) / SIM.PUSH_T; d.pushT = SIM.PUSH_T
  d.pushFrom = -1
}

function koStart(G) {
  if (G.phase !== 'fight') return
  G.phase = 'ko'; G.pt = 0; G.koBy = 'ko'
}

function roundWinner(G) {
  const [a, b] = G.p
  if (a.hp === b.hp) return -1
  return a.hp > b.hp ? 0 : 1
}

// 1フレーム進める
function step(G, i1, i2) {
  G.f++
  G.p[0].prev = G.p[0].inp; G.p[1].prev = G.p[1].inp
  const free = G.phase === 'fight' || G.phase === 'ko'
  G.p[0].inp = G.phase === 'fight' ? { ...i1 } : noInput()
  G.p[1].inp = G.phase === 'fight' ? { ...i2 } : noInput()
  // 左右を同時に押したら、左右とも押していない扱い
  for (const p of G.p) if (p.inp.l && p.inp.r) { p.inp.l = 0; p.inp.r = 0 }
  if (G.phase === 'end') return
  for (const p of G.p) readButtons(p)
  if (G.stop > 0) { G.stop--; return }
  G.pt++
  if (G.phase === 'intro') {
    for (const p of G.p) p.t++
    if (G.pt >= SIM.INTRO) { G.phase = 'fight'; G.pt = 0 }
    return
  }
  if (!free) return
  for (const p of G.p) control(G, p, G.p[1 - p.idx])
  for (const p of G.p) physics(G, p)
  separate(G)
  faceEachOther(G)
  if (G.proj.length) moveAxes(G)
  if (G.phase === 'fight') {
    if (G.proj.length) shootDown(G)
    if (G.p.some(p => p.chain)) chainHits(G)
    checkHits(G)
    checkThrows(G)
    if (G.proj.length) axeHits(G)
  }

  if (G.phase === 'fight') {
    if (G.training) {
      for (const p of G.p) {
        if (canAct(p)) p.calm++; else p.calm = 0
        if (p.calm > 60) { p.hp = SIM.HP; p.white = 0 }
        if (p.hp <= 0) p.hp = 1
      }
    } else if (--G.timer <= 0) { G.timer = 0; G.phase = 'ko'; G.pt = 0; G.koBy = 'time' }
    // オラフの白い体力は、1 秒ごとに 1 減る
    for (const p of G.p) {
      if (p.white <= 0) { p.whiteT = 0; continue }
      if (++p.whiteT >= SIM.WHITE_EVERY) { p.whiteT = 0; p.white = Math.max(0, p.white - SIM.WHITE_DECAY) }
    }
  }
  if (G.phase === 'ko') koPhase(G)
}

function koPhase(G) {
  const w = G.koBy === 'time' ? roundWinner(G) : (G.p[0].hp === 0 && G.p[1].hp === 0 ? -1 : G.p[0].hp === 0 ? 1 : 0)
  if (G.pt === 70 && w >= 0) {
    const p = G.p[w]
    if (!isAir(p) && p.st !== 'thrown') { p.st = 'win'; p.t = 0; p.mv = null; p.vx = 0 }
  }
  if (G.pt === 70 && w >= 0 && G.p[w].st !== 'win') G.pt--
  if (G.pt >= SIM.KO_TIME) {
    if (w < 0) { G.wins[0]++; G.wins[1]++ } else G.wins[w]++
    G.lastWinner = w
    if (G.wins[0] >= SIM.WINS || G.wins[1] >= SIM.WINS) {
      G.phase = 'end'
      G.result = G.wins[0] === G.wins[1] ? -1 : G.wins[0] > G.wins[1] ? 0 : 1
    } else { G.round++; resetRound(G) }
  }
}

// 状態の要約（同じ結果かを比べるため）
function hashGame(G) {
  let h = 2166136261
  const s = JSON.stringify([G.f, G.phase, G.round, G.wins, G.timer, G.p.map(p => [p.st, p.t, p.hp, Math.round(p.x * 100), Math.round(p.y * 100)])]) +
    (G.proj.length ? JSON.stringify(G.proj.map(x => [x.o, x.kind, Math.round(x.x), Math.round(x.y)])) : '')
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(16)
}
