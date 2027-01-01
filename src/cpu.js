// CPU。相手の様子は少し遅れて見る（反応の遅れ）。乱数は自分の種から作るので、結果は毎回同じ。

const CPU_LEVEL = {
  easy: { delay: 18, guard: .45, read: .5, aa: .25, poke: .05, jump: .008, punish: .3, parry: .1, dash: .01, throw: .03, tech: .2, airDash: .015, zone: .02, charge: .008 },
  normal: { delay: 13, guard: .7, read: .7, aa: .55, poke: .08, jump: .01, punish: .6, parry: .2, dash: .015, throw: .06, tech: .4, airDash: .03, zone: .04, charge: .015 },
  hard: { delay: 9, guard: .88, read: .85, aa: .8, poke: .1, jump: .012, punish: .85, parry: .25, dash: .02, throw: .08, tech: .65, airDash: .04, zone: .05, charge: .02 },
}

function makeCpu(seed, level = 'normal') {
  return { seed: seed | 0, k: CPU_LEVEL[level], hist: [], plan: null, until: 0, seen: null, guardAs: null, dashAct: null, techTried: false }
}

function cpuRand(m) {
  let t = m.seed = (m.seed + 0x6D2B79F5) | 0
  t = Math.imul(t ^ t >>> 15, t | 1)
  t ^= t + Math.imul(t ^ t >>> 7, t | 61)
  return ((t ^ t >>> 14) >>> 0) / 4294967296
}

// 相手の様子の写し
function snap(o) {
  return { st: o.st, t: o.t, x: o.x, y: o.y, vx: o.vx, vy: o.vy, mv: o.mv, face: o.face }
}

function reachOf(mv) { return mv && mv.box ? mv.box[2] : 0 }

// 遠くまで届く空中技（スレッシュの空中鎖）への守り。出るのが速く、見てからではガードが間に合わないので、
// 跳んだのを見た時に守るかを決める。技を出し終えたら、着地に届きそうなら近づき、着地を予想して叩く。
// 着地してすぐまた跳ぶのを繰り返されたら、着地を見た時から次の跳びを読んで守る（シェンは当身で待つこともある）
// 繰り返された回数 n だけ、外す見込みを減らす
const learn = (p, n) => 1 - (1 - p) * Math.pow(.6, n)

function airWatch(G, me, foe, o, m, k, dist, toward, lag) {
  const out = noInput()
  const fa = foe.c.moves[foe.c.pickMove(G, foe, true, {})]
  const up = o.st === 'prejump' || o.st === 'air' || (o.st === 'atk' && o.mv && o.mv.air)
  const spent = o.st === 'atk' && o.mv && o.mv.air && o.t > o.mv.startup + o.mv.active
  const hold = dir => { if (dir > 0) out.r = 1; else out.l = 1 }
  if (up && !m.jumpSeen) {
    m.jumpSeen = true; m.punTried = false
    m.airRep = m.lastLand != null && G.f - m.lastLand < 24 ? (m.airRep || 0) + 1 : 0
    // 読んで守っている間に跳ばれたら、そのまま守る。繰り返されるほど守りやすくなる（慣れ）
    m.airAs = dist < reachOf(fa) + 70 && (m.readTo > G.f || cpuRand(m) < learn(k.guard, m.airRep)) ? 'guard' : null
    // シェン：反応が速ければ（むずかしい）、跳んだのを見てから当身でも間に合う
    if (m.airAs && me.ch === 'shen' && lag <= 10 && m.airRep >= 1 && canAct(me) && cpuRand(m) < learn(k.parry * 2, m.airRep - 1)) {
      m.parryTo = G.f + 30
      out.s = 1; return out
    }
  }
  if (!up && m.jumpSeen) {
    m.jumpSeen = false; m.lastLand = G.f
    m.readTo = m.airRep >= 1 && cpuRand(m) < learn(k.read, m.airRep - 1) ? G.f + 24 : 0
    // シェン：繰り返されていれば、着地を見た時に当身を出して、次の鎖を待つ（取れば、斬り返しが遠くまで届く）。
    // 反応が遅いと（やさしい）、着地を見た時でも間に合わないので出さない
    if (m.readTo && me.ch === 'shen' && lag <= 15 && canAct(me) && dist > 110 && cpuRand(m) < learn(k.parry * 2, m.airRep - 1)) {
      m.parryTo = G.f + 30
      out.s = 1; return out
    }
  }
  if (!up) {
    // 次も跳ぶと読んで守る（近ければ読まずに、普段どおり）
    if (m.readTo > G.f && dist > 110 && (canAct(me) || me.st === 'block')) { hold(-toward); return out }
    return null
  }
  // 着地を予想する：いまの相手の高さを、見た時から lag フレーム進めて求め、そこから着地までのフレームと場所
  let reachable = false
  if (o.st !== 'prejump') {
    let y = o.y, vy = o.vy, x = o.x
    for (let i = 0; i < lag && y > 0; i++) { vy -= foe.c.gravity; y += vy; x += o.vx }
    let tl = 0
    while (y > 0 && tl < 120) { vy -= foe.c.gravity; y += vy; x += o.vx; tl++ }
    const d = Math.abs(x - me.x)
    const N = me.c.moves[me.c.pickMove(G, me, false, {})], F = me.c.moves[me.c.pickMove(G, me, false, { fwd: 1 })]
    reachable = d - tl * me.c.walkF < reachOf(F) - 10
    // 着地に合わせて叩く
    const mv = d < reachOf(N) - 10 ? N : d < reachOf(F) - 10 ? F : null
    if (canAct(me) && !m.punTried && mv && tl <= mv.startup && tl >= mv.startup - 4) {
      m.punTried = true
      if (cpuRand(m) < k.punish) { out.a = 1; if (mv === F) hold(toward); return out }
    }
  }
  // 出すまでは守る。出し終えたら、着地に届きそうなら近づく。跳びを繰り返されていれば、守ったまま下がる
  const guarding = m.airAs === 'guard' && (canAct(me) || me.st === 'block')
  if (guarding && !spent) { hold(-toward); return out }
  if (guarding && spent) {
    if (reachable) { hold(toward); return out }
    if (m.airRep >= 1) { hold(-toward); return out }
  }
  return null
}

// 投げている CPU は、近い方の壁へ向かって投げる（画面端へ運ぶ）。先を読む CPU の裏の計算でも同じ
const isThrowing = p => p.st === 'atk' && p.mv && p.mv.kind === 'throw'
function throwAim(p) {
  const I = noInput()
  if (p.x < SIM.STAGE / 2) I.l = 1; else I.r = 1
  return I
}

function cpuInput(G, idx, m) {
  if (m.search) return searchInput(G, idx, m) // 先を読む CPU（search.js）
  if (isThrowing(G.p[idx])) { m.hist.push(snap(G.p[1 - idx])); if (m.hist.length > m.k.delay) m.hist.shift(); return throwAim(G.p[idx]) }
  const me = G.p[idx], foe = G.p[1 - idx], k = m.k
  m.hist.push(snap(foe))
  if (m.hist.length > k.delay) m.hist.shift()
  const o = m.hist[0]
  const dist = Math.abs(o.x - me.x)
  const toward = o.x > me.x ? 1 : -1
  const out = noInput()
  const hold = dir => { if (dir > 0) out.r = 1; else if (dir < 0) out.l = 1 }
  if (G.phase !== 'fight') return out

  // 投げられたら、投げ抜けを狙う
  if (me.st === 'thrown') {
    if (!m.techTried && me.t >= 1) { m.techTried = true; if (cpuRand(m) < k.tech) { out.a = 1; out.s = 1 } }
    return out
  }
  m.techTried = false
  // 地上の当身の間は、方向を入れない（左右を押すとダッシュに移ってしまうため）
  // 空中鎖を読んで出した当身は、鎖が来るまで押し続ける
  if (me.st === 'atk' && me.mv.kind === 'parry' && !me.mv.air) { if (m.parryTo > G.f) out.s = 1; return out }
  // オラフの斧投げ：決めた長さだけ K を押し続けて溜める（まっすぐは、ときどき溜めたまま前へ歩く）。
  // 山なりは、離す時まで下を押して投げ分ける
  if (me.st === 'atk' && me.mv.kind === 'toss' && me.mv.holdMax) {
    if (me.holdT < (m.tossHold || 0)) { out.s = 1; if (!m.tossArc && m.tossWalk) hold(toward) }
    if (m.tossArc === 'back') hold(-toward); else if (m.tossArc) out.d = 1
    return out
  }
  // オラフの突進：ときどき J を押したままにして、叩きつけの代わりに投げる
  if (me.st === 'atk' && me.mv.kind === 'rush') { if (m.rushGrab && me.t >= 5) out.a = 1; return out }

  // スレッシュの鎖回し：決めたゲージまで回し、離すフレームに向きを入れる（前＝鎖を伸ばす、後ろ＝フック）
  if (me.st === 'atk' && me.mv.kind === 'spin') {
    if (me.gauge < (m.spinGoal || SIM.GAUGE_HALF)) { out.s = 1; if (m.spinWalk) hold(toward); return out }
    if (m.spinAs === 'chain') hold(toward); else if (m.spinAs === 'hook') hold(-toward)
    m.spinAs = null
    return out
  }

  // ダッシュ中の派生
  if (me.st === 'atk' && me.mv.kind === 'dash' && m.dashAct) {
    if (me.t === m.dashAct.at) {
      if (m.dashAct.act === 'slash') out.a = 1
      else if (m.dashAct.act === 'grab') { out.a = 1; out.s = 1 }
      else if (m.dashAct.act === 'parry') out.s = 1
      m.dashAct = null
    }
    return out
  }
  // 空中ダッシュ中の派生
  if (me.st === 'atk' && me.mv.kind === 'airdash') {
    if (me.t === 6 + (G.f % 7)) { if (dist < 110) out.a = 1; else if (cpuRand(m) < .3) out.s = 1 }
    return out
  }

  // 飛んでくる斧：一度だけ、守るか（シェンは跳ぶかダッシュですり抜けるか）を決める
  if (G.proj.length) {
    const ax = G.proj.find(x => x.o !== idx && Math.sign(x.vx) === Math.sign(me.x - x.x) && Math.abs(x.x - me.x) < Math.abs(x.vx) * k.delay + 50)
    if (ax) {
      if (m.seenAxe !== ax) {
        m.seenAxe = ax
        const r = cpuRand(m)
        m.axeAs = r < k.guard ? 'guard' : me.ch === 'shen' && r < k.guard + .08 ? 'dash' : me.ch === 'shen' && r < k.guard + .14 ? 'jump' : null
        if (m.axeAs === 'dash' && Math.abs(ax.x - me.x) > 120) m.axeAs = 'guard'
      }
      if (m.axeAs && (canAct(me) || me.st === 'block')) {
        const from = ax.x > me.x ? 1 : -1
        if (m.axeAs === 'guard') { hold(-from); return out }
        if (canAct(me)) {
          if (m.axeAs === 'dash') { hold(from); out.s = 1 } else { out.u = 1; hold(from) }
          m.axeAs = null
          return out
        }
      }
    }
  }

  // 遠くまで届く空中技を持つ相手の跳び
  const fa = foe.c.moves[foe.c.pickMove(G, foe, true, {})]
  if (reachOf(fa) >= 120) { const a = airWatch(G, me, foe, o, m, k, dist, toward, m.hist.length - 1); if (a) return a }

  // 相手の攻撃が見えたら、一度だけ守り方を決める
  const threat = o.st === 'atk' && o.mv && ((o.mv.kind === 'strike' && dist < reachOf(o.mv) + 40) || (o.mv.kind === 'chain' && dist < o.mv.reach + o.mv.from[0] + 40))
  const air = o.st === 'air' || (o.st === 'atk' && o.mv && o.mv.air)
  if (threat) {
    if (m.seen !== o.mv || m.seenEnd < G.f) {
      m.seen = o.mv; m.seenEnd = G.f + o.mv.total + 10
      let as = null
      if (cpuRand(m) < k.guard) {
        const right = o.mv.guard === 'crouch' ? 'low' : o.mv.guard === 'stand' ? 'high' : (cpuRand(m) < .5 ? 'low' : 'high')
        as = cpuRand(m) < k.read ? right : (right === 'low' ? 'high' : 'low')
        if (canAct(me) && me.ch === 'shen' && cpuRand(m) < k.parry) as = right === 'low' ? 'parryLow' : 'parryHigh'
      }
      m.guardAs = as
    }
    if (m.guardAs === 'parryHigh' || m.guardAs === 'parryLow') {
      if (canAct(me)) { out.s = 1; if (m.guardAs === 'parryLow') out.d = 1 }
      m.guardAs = null
      return out
    }
    if (m.guardAs && (canAct(me) || me.st === 'block')) {
      hold(-toward)
      if (m.guardAs === 'low') out.d = 1
      return out
    }
  } else if (me.st !== 'block') m.seen = null

  if (me.st === 'block') { hold(-toward); if (me.low) out.d = 1; return out }

  // 続けている動きがあれば続ける
  if (m.plan && G.f < m.until) { Object.assign(out, m.plan(me, toward)); return out }
  m.plan = null
  // オラフ：溜め終わったら、突進か跳び込み
  if (m.after) {
    const a = m.after; m.after = null
    if (canAct(me)) {
      if (a === 'rush') { hold(-toward); out.s = 1; m.rushGrab = cpuRand(m) < .35 } else { out.d = 1; out.s = 1 }
      return out
    }
  }

  if (!canAct(me)) {
    if (me.st === 'air' && !me.helpless) {
      // スレッシュ：背中に壁が近ければ、空中フックで前へ逃げる
      if (me.ch === 'thresh' && !me.airDash) {
        const wall = toward > 0 ? me.x - SIM.WALL : SIM.STAGE - SIM.WALL - me.x
        if (wall < 90 && dist < 200 && cpuRand(m) < .25) { out.s = 1; return out }
      }
      // シェンは前を入れて空中ダッシュ（N の K は空中当身になるため）。オラフは空中の斧投げ
      if (me.ch !== 'thresh' && !me.airDash && dist > 120 && cpuRand(m) < k.airDash) { if (me.ch === 'shen') hold(toward); out.s = 1; return out }
      if (dist < 110 && cpuRand(m) < .15) { out.a = 1; if (cpuRand(m) < .3) out.d = 1 }
    }
    return out
  }

  // 相手が飛んで近づいてくるなら対空（ときどき空中の相手を当身で待つ）
  if (air && o.y > 15 && (dist < 70 || (dist < 120 && Math.sign(o.vx) === -toward))) {
    if (cpuRand(m) < k.aa / 8) { hold(-toward); out.a = 1; return out }
    if (me.ch === 'shen' && cpuRand(m) < k.parry / 10) { out.s = 1; return out }
  }
  // 当身の空振りは投げで返す
  const parryWhiff = o.st === 'atk' && o.mv && o.mv.kind === 'parry' && !o.mv.air && o.t > o.mv.startup + 4
  if (parryWhiff && cpuRand(m) < k.punish / 3) {
    if (dist < 80) { out.a = 1; out.s = 1 } else { m.plan = (me, t) => (t > 0 ? { r: 1 } : { l: 1 }); m.until = G.f + 6; hold(toward) }
    return out
  }
  // 相手の隙に反撃
  const recovering = (o.st === 'atk' && o.mv && o.mv.kind === 'strike' && !o.mv.air && o.t > o.mv.startup + o.mv.active) || o.st === 'land'
  if (recovering && dist < 140 && cpuRand(m) < k.punish / 4) {
    out.a = 1; if (dist > 115) hold(toward); return out
  }
  // 近ければ投げ
  if (dist < 80 && (o.st === 'idle' || o.st === 'walk' || o.st === 'crouch') && cpuRand(m) < k.throw) {
    out.a = 1; out.s = 1; return out
  }
  // 中間距離からダッシュ。派生は、手前で斬る・通り抜けて斬る・つかむ・当身・何もしない
  if (me.ch === 'olaf') {
    // 離れていれば斧を投げる（その種類の斧が飛んでいなければ）
    const mine = kind => G.proj.some(x => x.o === idx && x.kind === kind)
    if (dist > 200 && cpuRand(m) < k.zone) {
      m.tossHold = cpuRand(m) < .5 ? 0 : Math.floor(cpuRand(m) * 31)
      m.tossWalk = cpuRand(m) < .4
      if (m.tossWalk && m.tossHold) m.tossHold += 20 // 歩くときは長めに持つ
      if (!mine('straight') && (dist > 240 || cpuRand(m) < .5)) { m.tossArc = false; hold(toward); out.s = 1; return out }
      if (!mine('arc')) {
        // 山なり：後ろ（遠くへ）か下（手前へ）。後ろが溜まっていると突進になるので、その時は下
        const back = toward > 0 ? me.chg.l : me.chg.r
        m.tossArc = back < SIM.CHARGE - 2 && dist > 240 ? 'back' : 'down'
        if (m.tossArc === 'back') hold(-toward); else out.d = 1
        out.s = 1; return out
      }
    }
    // 後ろか下を溜めてから、突進か跳び込み
    if (dist > 110 && dist < 300 && cpuRand(m) < k.charge) {
      const rush = dist < 260 && cpuRand(m) < .7
      m.plan = rush ? (me, t) => (t > 0 ? { l: 1 } : { r: 1 }) : () => ({ d: 1 })
      m.until = G.f + SIM.CHARGE + 3; m.after = rush ? 'rush' : 'leap'
      Object.assign(out, m.plan(me, toward))
      return out
    }
  }
  if (me.ch === 'thresh' && dist < 115 && canAct(foe) && cpuRand(m) < k.poke * .25) { out.d = 1; out.s = 1; return out } // コマ投げ
  if (me.ch === 'thresh' && dist > 140 && dist < 280 && cpuRand(m) < k.zone * (foe.ch === 'olaf' ? .6 : 1)) {
    // 離れていれば鎖を回す。ためたゲージが残っていれば、すぐ使うこともある
    const g = me.gauge
    // ゲージが半分以上あれば、前か後ろ＋K ですぐ出すことが多い
    // 鎖とフックは、ゲージの段で届く距離が同じ（1 ストックは短い）。届かなければ満タンまで回す。
    // フックは真横に飛ぶので、しゃがんでいる相手には鎖を伸ばす
    const reach = lv => me.c.moves.chainThrow.tipLv[lv - 1] + 20
    const lvOf = x => (x >= SIM.GAUGE ? 2 : 1)
    const asHook = () => foe.st !== 'crouch' && cpuRand(m) < .4
    if (g >= SIM.GAUGE_HALF && dist <= reach(lvOf(g)) && cpuRand(m) < (me.c.cpu.instant ?? .6)) {
      hold(asHook() ? -toward : toward); out.s = 1; return out
    }
    m.spinGoal = dist > reach(1) ? SIM.GAUGE : g >= SIM.GAUGE_HALF && cpuRand(m) < .5 ? g : cpuRand(m) < .6 ? SIM.GAUGE_HALF : SIM.GAUGE
    m.spinWalk = cpuRand(m) < .3
    m.spinAs = cpuRand(m) < .9 ? (asHook() ? 'hook' : 'chain') : null
    out.s = 1
    return out
  }
  if (me.ch === 'shen' && dist > 160 && dist < 300 && cpuRand(m) < k.dash) {
    hold(toward); out.s = 1
    const r = cpuRand(m)
    const act = r < .5 ? 'slash' : r < .72 ? 'grab' : r < .82 ? 'parry' : 'none'
    const D = me.c.moves.dash
    m.dashAct = { act, at: D.moveFrom + Math.floor(cpuRand(m) * (D.moveTo - D.moveFrom)) }
    return out
  }
  // スレッシュ：N 攻撃は近くだけ。離れていれば下攻撃か前攻撃
  if (me.ch === 'thresh' && dist < 160 && cpuRand(m) < k.poke * (me.c.cpu.pokeRate || 1)) {
    const r = cpuRand(m)
    if (dist < 100) { if (r < .3) out.d = 1; else if (r < .6) hold(toward) }
    else if (r < .35) out.d = 1
    else hold(toward)
    out.a = 1
    return out
  }
  // 間合いに入っていれば技を振る
  // 技を振る間合いはキャラごと（CHARS の cpu）
  const C = me.c.cpu || {}
  if (dist < (C.poke || 150) && cpuRand(m) < k.poke) {
    const r = cpuRand(m)
    if (dist < (C.low || 120) && r < .3) out.d = 1
    else if (r < .6) hold(toward)
    out.a = 1
    return out
  }
  // ときどき飛び込む
  if (dist > 110 && dist < 230 && cpuRand(m) < k.jump) {
    m.plan = (me, t) => ({ u: 1, ...(t > 0 ? { r: 1 } : { l: 1 }) }); m.until = G.f + 6
    return out
  }
  // 間合いの近くでは、先にガードを固めるか、当身で待つ（見てからでは間に合わない技があるため）
  const r = cpuRand(m)
  if (dist < 175 && canAct(foe) && r < k.guard * .18) {
    if (me.ch === 'shen' && cpuRand(m) < k.parry * .6) { out.s = 1; if (cpuRand(m) < .35) out.d = 1; return out }
    const low = cpuRand(m) < .45
    m.plan = (me, t) => ({ ...(t > 0 ? { l: 1 } : { r: 1 }), d: low ? 1 : 0 })
    m.until = G.f + 8 + Math.floor(cpuRand(m) * 10)
    Object.assign(out, m.plan(me, toward))
    return out
  }
  // 歩いて間合いを調整する
  const want = ((C.want && C.want[foe.ch]) || 150) + (cpuRand(m) - .5) * 60
  if (dist > want + 10) m.plan = (me, t) => (t > 0 ? { r: 1 } : { l: 1 })
  else if (dist < want - 40 && r < .4) m.plan = (me, t) => (t > 0 ? { l: 1 } : { r: 1 })
  else if (r < .2) m.plan = () => ({ d: 1 })
  else m.plan = () => ({})
  m.until = G.f + 8 + Math.floor(cpuRand(m) * 16)
  Object.assign(out, m.plan(me, toward))
  return out
}
