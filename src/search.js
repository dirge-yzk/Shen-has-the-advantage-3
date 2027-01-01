// 先を読む CPU（調整用）。動ける時に、自分の候補の動きと相手の候補の動きを組み合わせて、
// 状態を写して裏で数十フレーム先まで進め、その表から相手に読まれにくい混ぜ方を求めて選ぶ。
// 乱数は CPU の種から作るので、結果は毎回同じ。相手の CPU の中身や、相手がそのフレームに押したボタンは見ない。

// techRead：投げ抜けの受付（5 フレーム）より反応が遅いとき、読みで投げ抜けを押す割合
const SEARCH = { cap: 70, iters: 300, delay: 0, techRead: .35 }

// ---- 状態を写す（技の決まりなどの動かない物は、写さずに同じ物を指す）----
const STATIC_OBJ = new WeakSet()
let staticMarked = false
function markStatic(o) {
  if (!o || typeof o !== 'object' || STATIC_OBJ.has(o)) return
  STATIC_OBJ.add(o)
  for (const k in o) markStatic(o[k])
}
function deepCopy(v) {
  if (v === null || typeof v !== 'object' || STATIC_OBJ.has(v)) return v
  if (Array.isArray(v)) return v.map(deepCopy)
  const o = {}
  for (const k in v) o[k] = deepCopy(v[k])
  return o
}
function cloneGame(G) {
  if (!staticMarked) { markStatic(CHARS); markStatic(SIM); staticMarked = true }
  const S = deepCopy(G)
  S.ev = []
  return S
}

// ---- 候補の動き：フレームごとの入力の並び。向きは相手から見た前・後ろ ----
// 入力 { f: 前, b: 後ろ, u, d, a, s }。len フレームで終わり、そのあとはガードを続ける
const press = (k, at, v) => (k === at ? v : {})
const MACROS = {
  wait: { len: 6, f: () => ({}) },
  guard: { len: 8, f: () => ({ b: 1 }) },
  guardLow: { len: 8, f: () => ({ b: 1, d: 1 }) },
  walkF: { len: 8, f: () => ({ f: 1 }) },
  walkF16: { len: 16, f: () => ({ f: 1 }) },
  N: { len: 1, f: () => ({ a: 1 }) },
  F: { len: 2, f: () => ({ f: 1, a: 1 }) },
  B: { len: 2, f: () => ({ b: 1, a: 1 }) },
  D: { len: 2, f: () => ({ d: 1, a: 1 }) },
  grab: { len: 1, f: () => ({ a: 1, s: 1 }) },
  jumpF: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : {}) },
  jumpFa6: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : press(k, 11, { a: 1 })) },
  jumpFa14: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : press(k, 19, { a: 1 })) },
  jumpFa22: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : press(k, 27, { a: 1 })) },
  jumpUa8: { len: 30, f: k => (k < 5 ? { u: 1 } : press(k, 13, { a: 1 })) },
  jumpBa8: { len: 30, f: k => (k < 5 ? { u: 1, b: 1 } : press(k, 13, { a: 1 })) },
  // シェン
  parryH: { len: 22, f: () => ({ s: 1 }) },
  parryL: { len: 22, f: () => ({ s: 1, d: 1 }) },
  dashSlash: { len: 14, f: k => (k === 0 ? { f: 1, s: 1 } : press(k, 12, { a: 1 })) },
  dashGrab: { len: 14, f: k => (k === 0 ? { f: 1, s: 1 } : press(k, 12, { a: 1, s: 1 })) },
  dashThrough: { len: 30, f: k => (k === 0 ? { f: 1, s: 1 } : {}) },
  dashBack: { len: 20, f: k => (k === 0 ? { b: 1, s: 1 } : {}) },
  // K を押したまま走り、走り出して 3 フレームで離して止まる（そのあと押し直して当身・J+K でつかみ）
  dashStop: { len: 16, f: k => (k < 10 ? { ...(k === 0 ? { f: 1 } : {}), s: 1 } : {}) },
  dashStopGrab: { len: 16, f: k => (k < 10 ? { ...(k === 0 ? { f: 1 } : {}), s: 1 } : press(k, 11, { a: 1, s: 1 })) },
  dashStopParry: { len: 30, f: k => (k < 10 ? { ...(k === 0 ? { f: 1 } : {}), s: 1 } : k >= 11 && k < 30 ? { s: 1 } : {}) },
  jumpParry: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : k >= 12 && k < 26 ? { s: 1 } : {}) },
  jumpDashSlash: { len: 30, f: k => (k < 5 ? { u: 1, f: 1 } : k === 10 ? { f: 1, s: 1 } : press(k, 16, { a: 1 })) },
  jumpDash: { len: 34, f: k => (k < 5 ? { u: 1, f: 1 } : k === 10 ? { f: 1, s: 1 } : press(k, 30, { a: 1 })) },
  // オラフ
  tossStraight: { len: 2, f: k => (k === 0 ? { f: 1, s: 1 } : {}) },
  tossHold: { len: 22, f: k => (k < 20 ? { s: 1, ...(k === 0 ? { f: 1 } : {}) } : {}) },
  tossArc: { len: 2, f: k => (k === 0 ? { b: 1, s: 1 } : { b: 1 }) },
  tossShort: { len: 2, f: k => (k === 0 ? { d: 1, s: 1 } : { d: 1 }) },
  rushCharge: { len: 46, f: k => (k < 44 ? { b: 1 } : { b: 1, s: 1 }) },
  leapCharge: { len: 46, f: k => (k < 44 ? { d: 1 } : { d: 1, s: 1 }) },
  rushNow: { len: 2, f: () => ({ b: 1, s: 1 }) },
  rushGrabNow: { len: 50, f: k => (k < 2 ? { b: 1, s: 1 } : k >= 6 ? { a: 1 } : {}) }, // 叩きつけの地点で J を押していれば投げ
  rushStopNow: { len: 20, f: k => (k < 16 ? { ...(k < 2 ? { b: 1 } : {}), s: 1 } : {}) }, // 走って K を離して止まる
  leapNow: { len: 2, f: () => ({ d: 1, s: 1 }) },
  // スレッシュ（鎖回しは K を押し続け、離すフレームの向きで出し分ける）
  spinHalfChain: { len: 43, f: k => (k < 42 ? { s: 1 } : { f: 1 }) },
  spinHalfHook: { len: 43, f: k => (k < 42 ? { s: 1 } : { b: 1 }) },
  spinHalfKeep: { len: 43, f: k => (k < 42 ? { s: 1 } : {}) },
  spinFullChain: { len: 83, f: k => (k < 82 ? { s: 1 } : { f: 1 }) },
  spinFullHook: { len: 83, f: k => (k < 82 ? { s: 1 } : { b: 1 }) },
  spinTap: { len: 12, f: k => (k < 11 ? { s: 1 } : {}) },
  chainNow: { len: 2, f: k => (k === 0 ? { f: 1, s: 1 } : {}) },
  hookNow: { len: 2, f: k => (k === 0 ? { b: 1, s: 1 } : {}) },
  chainGrab: { len: 2, f: k => (k === 0 ? { d: 1, s: 1 } : {}) },
  jumpHook: { len: 34, f: k => (k < 5 ? { u: 1, f: 1 } : press(k, 12, { f: 1, s: 1 })) }, // 空中で真横へフック
  jumpHookUp: { len: 34, f: k => (k < 5 ? { u: 1 } : press(k, 14, { s: 1 })) },
  jumpHookB: { len: 34, f: k => (k < 5 ? { u: 1, b: 1 } : press(k, 12, { b: 1, s: 1 })) },
}
for (const [id, m] of Object.entries(MACROS)) m.id = id

// キャラごとの候補。me は動ける時の自分（ゲージや溜めで、出せる物を変える）
function myMacros(me, G) {
  const L = ['wait', 'guard', 'guardLow', 'walkF', 'walkF16', 'N', 'F', 'B', 'D', 'grab', 'jumpF', 'jumpFa6', 'jumpFa14', 'jumpFa22', 'jumpUa8', 'jumpBa8']
  if (me.ch === 'shen') L.push('parryH', 'parryL', 'dashSlash', 'dashGrab', 'dashThrough', 'dashBack', 'dashStop', 'dashStopGrab', 'dashStopParry', 'jumpParry', 'jumpDashSlash', 'jumpDash')
  if (me.ch === 'olaf') {
    L.push('tossStraight', 'tossHold', 'tossArc', 'tossShort', 'rushCharge', 'leapCharge')
    const back = me.face > 0 ? me.chg.l : me.chg.r
    if (back >= SIM.CHARGE - 1) L.push('rushNow', 'rushGrabNow', 'rushStopNow')
    if (me.chg.d >= SIM.CHARGE - 1) L.push('leapNow')
  }
  if (me.ch === 'thresh') {
    L.push('spinHalfChain', 'spinHalfHook', 'spinHalfKeep', 'spinFullChain', 'spinFullHook', 'spinTap', 'chainGrab', 'jumpHook', 'jumpHookUp', 'jumpHookB')
    if (me.gauge >= SIM.GAUGE_HALF) L.push('chainNow', 'hookNow')
  }
  return L.map(id => MACROS[id])
}
// 相手の候補（少なめ）：動けるなら、守る・速い技・長い技・つかみ・跳び込み・キャラの飛び道具
// 相手の溜めやゲージは、見えている状態から分かる
function foeMacros(foe) {
  const L = ['wait', 'guard', 'guardLow', 'walkF', 'N', 'F', 'D', 'grab', 'jumpFa6', 'jumpFa14', 'jumpUa8']
  if (foe.ch === 'shen') L.push('parryH', 'parryL', 'dashSlash', 'dashGrab', 'jumpParry')
  if (foe.ch === 'olaf') {
    L.push('tossStraight', 'tossArc')
    const back = foe.face > 0 ? foe.chg.l : foe.chg.r
    if (back >= SIM.CHARGE - 12) L.push('rushNow', 'rushGrabNow')
    if (foe.chg.d >= SIM.CHARGE - 12) L.push('leapNow')
  }
  if (foe.ch === 'thresh') {
    L.push('spinHalfChain', 'spinHalfHook', 'chainGrab', 'jumpHook')
    if (foe.gauge >= SIM.GAUGE_HALF) L.push('chainNow', 'hookNow')
  }
  return L.map(id => MACROS[id])
}

// 相手から見た前・後ろを、左右の入力に直す
function absInput(rel, p, o) {
  const face = o.x > p.x ? 1 : o.x < p.x ? -1 : p.face
  const I = noInput()
  if (rel.f) { if (face > 0) I.r = 1; else I.l = 1 }
  if (rel.b) { if (face > 0) I.l = 1; else I.r = 1 }
  if (rel.u) I.u = 1
  if (rel.d) I.d = 1
  if (rel.a) I.a = 1
  if (rel.s) I.s = 1
  return I
}
// 候補が終わったあとの守り：相手の技の段に合わせてガード（空中・技の途中は何も押さない）
function guardRel(p, o) {
  if (o.st === 'atk' && o.mv && o.mv.kind === 'strike' && atkGuard(o, o.mv) === 'crouch') return { b: 1, d: 1 }
  return { b: 1 }
}
// 動けるようになるまでのフレーム（だいたい）
function busy(p) {
  if (canAct(p)) return 0
  switch (p.st) {
    case 'atk': return p.mv && p.mv.total < 900 ? Math.max(0, p.mv.total - p.t) : 14
    case 'hit': case 'block': return p.stun
    case 'land': return Math.max(0, p.land - p.t)
    case 'down': return Math.max(0, SIM.DOWN_TIME - p.t) + SIM.WAKE
    case 'thrown': case 'airhit': return 45
    case 'prejump': case 'air': return 10
    case 'parried': return 30
    default: return 8
  }
}
const wallDist = p => Math.min(p.x - SIM.WALL, SIM.STAGE - SIM.WALL - p.x)

// 自分（i）から見た点。体力の差の変わり方、先に動けるか、画面端、ゲージ・溜め・飛んでいる斧
function evalState(S, i, hp0) {
  const me = S.p[i], foe = S.p[1 - i]
  let v = (me.hp - foe.hp) - hp0
  if (foe.hp === 0) v += 400
  if (me.hp === 0) v -= 400
  const adv = Math.max(-25, Math.min(25, busy(foe) - busy(me)))
  v += adv * 3
  v += Math.max(-20, Math.min(20, (wallDist(me) - wallDist(foe)) * .12))
  const res = p => (p.ch === 'thresh' ? p.gauge * .6 : 0) + (p.ch === 'olaf' ? Math.min(SIM.CHARGE, Math.max(p.chg.l, p.chg.r, p.chg.d)) * .25 : 0) + (p.c.white ? p.white * .3 : 0)
  v += res(me) - res(foe)
  for (const x of S.proj) v += (x.o === i ? 1 : -1) * 12
  return v
}

// 1 本の筋を進める。mine：自分の候補（delay フレームの後から）、his：相手の候補（最初から）
// watch：このフレームの相手の様子を控える（相手の癖を覚えるため）
const foeKey = p => p.st + (p.mv ? ':' + p.mv.id : '') + ':' + Math.round(p.x / 8) + ':' + Math.round(p.y / 8)
function rollout(root, i, pre, mine, his, hp0, watch, rec) {
  const S = cloneGame(root), keep = { ...root.p[1 - i].inp }
  const d = pre.length
  let fs = -1 // 相手が動けるようになったフレーム。相手の候補はそこから始める
  let end = d + mine.len
  for (let f = 0; f < end + SEARCH.cap; f++) {
    const me = S.p[i], foe = S.p[1 - i]
    if (fs < 0 && his && (canAct(foe) || (foe.st === 'air' && !foe.helpless))) { fs = f; end = Math.max(end, fs + his.len) }
    let ri, rf
    if (f < d) ri = pre[f]
    else if (f - d < mine.len) ri = absInput(mine.f(f - d, me, S), me, foe)
    else ri = absInput(guardRel(me, foe), me, foe)
    // 動けるようになるまでの相手は、押していたボタンをそのまま押し続ける（溜めや鎖回しを続ける）
    if (!his) rf = f < d + mine.len ? keep : absInput(guardRel(foe, me), foe, me)
    else if (fs < 0) rf = keep
    else if (f - fs < his.len) rf = absInput(his.f(f - fs, foe, S), foe, me)
    else rf = absInput(guardRel(foe, me), foe, me)
    // 投げている側は、ふつうの CPU と同じく近い方の壁へ投げる
    if (isThrowing(me)) ri = throwAim(me)
    if (isThrowing(foe)) rf = throwAim(foe)
    step(S, i ? rf : ri, i ? ri : rf)
    S.ev.length = 0
    if (f + 1 === watch) rec.key = foeKey(S.p[1 - i])
    if (S.phase !== 'fight') break
    if (f >= end && f + 1 >= (watch || 0) && busy(S.p[0]) === 0 && busy(S.p[1]) === 0) break
  }
  return evalState(S, i, hp0)
}

// 表から混ぜ方を求める（後悔の少ない方へ寄せていく。両者の平均の混ぜ方が読まれにくい混ぜ方に近づく）
function mixedStrategy(M) {
  const R = M.length, C = M[0].length
  const rr = new Array(R).fill(0), rc = new Array(C).fill(0)
  const sr = new Array(R).fill(0)
  const pos = (r, n) => { let s = 0; for (const x of r) if (x > 0) s += x; return r.map(x => (s > 0 ? Math.max(0, x) / s : 1 / n)) }
  for (let it = 0; it < SEARCH.iters; it++) {
    const pr = pos(rr, R), pc = pos(rc, C)
    const ur = new Array(R).fill(0), uc = new Array(C).fill(0)
    let v = 0
    for (let a = 0; a < R; a++) for (let b = 0; b < C; b++) { ur[a] += M[a][b] * pc[b]; uc[b] -= M[a][b] * pr[a] }
    for (let a = 0; a < R; a++) v += pr[a] * ur[a]
    for (let a = 0; a < R; a++) rr[a] += ur[a] - v
    let vc = 0
    for (let b = 0; b < C; b++) vc += pc[b] * uc[b]
    for (let b = 0; b < C; b++) rc[b] += uc[b] - vc
    for (let a = 0; a < R; a++) sr[a] += pr[a]
  }
  const s = sr.reduce((x, y) => x + y, 0)
  return sr.map(x => x / s)
}

// 相手が、読む間ずっと動けないか（長い隙やダウン）。それなら相手の候補は 1 つだけ
const foeCommitted = (p, d) => !canAct(p) && !(p.st === 'air' && !p.helpless) && busy(p) > d + 25

function decide(G, idx, m, root, pre) {
  const me = root.p[idx], foe = root.p[1 - idx]
  const hp0 = me.hp - foe.hp
  const mine = myMacros(G.p[idx], G)
  const his = foeCommitted(foe, pre.length) ? [null] : foeMacros(foe)
  const h = pre.length + 8
  const K = mine.map(() => his.map(() => ({})))
  const M = mine.map((a, ai) => his.map((b, bi) => rollout(root, idx, pre, a, b, hp0, h, K[ai][bi])))
  const P = mixedStrategy(M)
  let r = cpuRand(m), pick = 0
  for (; pick < P.length - 1; pick++) { r -= P[pick]; if (r < 0) break }
  // 相手の癖：これまでに見た相手の動きの回数で重みを付け、それに一番強い動きを選ぶ（慣れるほど多く）
  if (his[0]) {
    const q = his.map(b => 1 + 4 * (m.seenFoe[b.id] || 0))
    const qs = q.reduce((x, y) => x + y, 0)
    let best = 0, bv = -Infinity
    M.forEach((row, a) => { const v = row.reduce((s, x, b) => s + x * q[b] / qs, 0); if (v > bv) { bv = v; best = a } })
    const conf = Object.values(m.seenFoe).reduce((x, y) => x + y, 0)
    if (cpuRand(m) < Math.min(.85, conf / 12)) pick = best
  }
  // 選んだ動きでの、相手の候補ごとの h フレーム後の様子を控えて、あとで本当の相手と比べる
  if (his[0]) m.pending.push({ at: root.f + h, ids: his.map(b => b.id), keys: K[pick].map(x => x.key) })
  m.last = { M, P, ids: mine.map(x => x.id), pick: mine[pick].id }
  m.stats[mine[pick].id] = (m.stats[mine[pick].id] || 0) + 1
  return mine[pick]
}

// 毎フレーム呼ぶ。反応の遅れ d：d フレーム前の状態から、その後の自分の入力は分かっているものとして読む
function searchInput(G, idx, m) {
  const me = G.p[idx], foe = G.p[1 - idx]
  const d = m.delay
  if (!m.ring) { m.ring = []; m.sent = []; m.stats = {}; m.pending = []; m.seenFoe = {} }
  m.ring.push(cloneGame(G))
  if (m.ring.length > d + 1) m.ring.shift()
  // 前に控えた予想と、見えてきた本当の相手を比べて、合った動きを数える（古いほど薄める）
  const seenNow = m.ring[0]
  while (m.pending.length && m.pending[0].at <= seenNow.f) {
    const pd = m.pending.shift()
    if (pd.at !== seenNow.f) continue
    const key = foeKey(seenNow.p[1 - idx])
    const hit = pd.ids.filter((id, j) => pd.keys[j] === key)
    if (hit.length && hit.length < pd.ids.length) {
      for (const id in m.seenFoe) m.seenFoe[id] *= .93
      for (const id of hit) m.seenFoe[id] = (m.seenFoe[id] || 0) + 1 / hit.length
    }
  }
  let out = noInput()
  if (G.phase !== 'fight') { m.plan = null; m.sent.push(out); if (m.sent.length > d) m.sent.shift(); return out }
  // 投げられたら：見えてから投げ抜け（遅れが投げ抜けの受付より長ければ間に合わない）
  if (me.st === 'thrown') {
    m.plan = null
    if (!m.techAs) {
      const win = foe.mv && foe.mv.tech || 5
      m.techAs = d < win || cpuRand(m) < SEARCH.techRead ? 'tech' : 'no'
    }
    if (m.techAs === 'tech' && me.t >= Math.min(d, 1)) { out.a = 1; out.s = 1 }
  } else {
    m.techAs = null
    // 食らったり、ガードさせられたら、今の動きはやめる
    if (m.plan && (me.st === 'hit' || me.st === 'block' || me.st === 'airhit' || me.st === 'down' || me.st === 'parried')) m.plan = null
    if (m.plan && m.k0 >= m.plan.len) m.plan = null
    if (!m.plan && m.ring[0].phase === 'fight' && (canAct(me) || (me.st === 'block' && me.stun <= 1))) {
      const root = m.ring[0]
      const pre = m.sent.slice(-Math.min(d, m.ring.length - 1))
      m.plan = decide(G, idx, m, root, pre); m.k0 = 0
    }
    if (m.plan && m.k0 < m.plan.len) out = absInput(m.plan.f(m.k0, me, G), me, foe)
    else out = absInput(guardRel(me, m.ring[0].p[1 - idx]), me, foe) // 段は、見えている（遅れた）相手から決める
    if (m.plan) m.k0++
    if (isThrowing(me)) out = throwAim(me)
  }
  m.sent.push(out)
  if (m.sent.length > d) m.sent.shift()
  return out
}

function makeSearchCpu(seed, delay = SEARCH.delay) {
  return { seed: seed | 0, search: true, delay, plan: null, k0: 0 }
}

// ---- 強さと調整の表（?bench=種類.遅れ.回数 で開くと、計算して #out に書く。重いので ?test には入れない）----
// 種類：bots（連打の型に勝てるか）、hard（つよい CPU と）、max（先を読む CPU どうし：調整の結果）
const BENCH_BOTS = {
  fwdMash: (me, o, f) => ({ ...absInput({ f: 1 }, me, o), a: f % 2 }),
  nMash: (me, o, f) => ({ ...noInput(), a: f % 2 }),
  jumpIn: (me, o, f) => benchJump(me, o, f, 1),
  jumpUp: (me, o, f) => benchJump(me, o, f, 0),
  jumpBack: (me, o, f) => benchJump(me, o, f, -1),
}
function benchJump(me, o, f, dir) {
  const rel = {}
  if (canAct(me) || me.st === 'prejump') { if (canAct(me)) rel.u = 1; if (dir > 0) rel.f = 1; if (dir < 0) rel.b = 1 } else if (me.y > 30 && f % 2) rel.a = 1
  return absInput(rel, me, o)
}
// 1 試合。who：[0 の入力の関数, 1 の入力の関数]（G, idx, f）
function benchMatch(c1, c2, who, seed) {
  const G = newGame({ seed, p1: c1, p2: c2 })
  const r = { hits: [{}, {}], rounds: 0, timeups: 0 }
  const t0 = performance.now()
  for (let f = 0; f < 60 * 60 * 12 && G.phase !== 'end'; f++) {
    const a = who[0](G, 0, f), b = who[1](G, 1, f)
    step(G, a, b)
    for (const e of G.ev) if (e.k === 'hit' || e.k === 'block') {
      const at = G.p[1 - e.p], id = e.src || (at.mv ? at.mv.id : at.landMv ? at.landMv.id : '?')
      const h = r.hits[1 - e.p]; h[id] = (h[id] || 0) + 1
    }
    G.ev.length = 0
    if (G.koBy === 'time' && G.pt === 1) r.timeups++
    if (G.phase === 'ko' && G.pt === 1) r.rounds++
  }
  r.result = G.result; r.ms = Math.round(performance.now() - t0)
  return r
}
const searchSide = (seed, delay) => { const m = makeSearchCpu(seed, delay); const f = (G, i) => cpuInput(G, i, m); f.m = m; return f }
const addPicks = (to, ch, m) => { if (!m || !m.stats) return; for (const [k, v] of Object.entries(m.stats)) to[ch + ':' + k] = (to[ch + ':' + k] || 0) + v }
function runBench(spec) {
  const [kind, ds, ns, ts] = spec.split('.')
  const delay = +ds || 0, n = +ns || 2
  if (ts !== undefined) SEARCH.techRead = +ts / 100 // 4 つめ：投げ抜けを読む割合（%）
  const CH = ['shen', 'olaf', 'thresh'], out = { kind, delay, n, rows: {} }
  let ms = 0, games = 0
  const add = r => { ms += r.ms; games++ }
  if (kind === 'bots') {
    for (const bot of Object.keys(BENCH_BOTS)) for (const bc of CH) for (const cc of CH) {
      let w = 0, l = 0
      for (let s = 1; s <= n; s++) {
        const side = s % 2, B = (G, i, f) => BENCH_BOTS[bot](G.p[i], G.p[1 - i], f), S = searchSide(s * 5 + 2, delay)
        const r = benchMatch(side ? cc : bc, side ? bc : cc, side ? [S, B] : [B, S], s * 7 + 1); add(r)
        const cpu = side ? 0 : 1
        if (r.result === cpu) w++; else if (r.result === 1 - cpu) l++
      }
      out.rows[`${bot} ${bc} vs ${cc}`] = `${w}-${l}`
    }
  }
  if (kind === 'hard' || kind === 'max') {
    for (const a of CH) for (const b of CH) {
      if (kind === 'max' && CH.indexOf(b) < CH.indexOf(a)) continue
      const S = { w: 0, l: 0, d: 0, rounds: 0, timeups: 0, hits: {}, picks: {} }
      for (let s = 1; s <= n; s++) {
        const side = s % 2 // 左右を入れ替える
        const A = searchSide(s * 5 + 2, delay)
        const B = kind === 'hard' ? (() => { const m = makeCpu(s * 3 + 1, 'hard'); return (G, i) => cpuInput(G, i, m) })() : searchSide(s * 13 + 7, delay)
        const r = benchMatch(side ? b : a, side ? a : b, side ? [B, A] : [A, B], s * 11 + 3); add(r)
        const ai = side ? 1 : 0
        if (r.result === ai) S.w++; else if (r.result === 1 - ai) S.l++; else S.d++
        S.rounds += r.rounds; S.timeups += r.timeups
        addPicks(S.picks, a, A.m); addPicks(S.picks, b, B.m)
        for (const [k, v] of Object.entries(r.hits[ai])) S.hits[a + ':' + k] = (S.hits[a + ':' + k] || 0) + v
        for (const [k, v] of Object.entries(r.hits[1 - ai])) S.hits[b + ':' + k] = (S.hits[b + ':' + k] || 0) + v
      }
      out.rows[`${a} vs ${b}`] = S
    }
  }
  out.techRead = SEARCH.techRead
  out.games = games; out.msPerGame = Math.round(ms / Math.max(1, games))
  return out
}
