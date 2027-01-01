// キャラのデータ。数値はすべて 1/60 秒（フレーム）とドット。
// 箱は [左, 下, 右, 上]。足元の基準点から測り、右向きのときの値。y は上が正。
// 技の dur は絵のコマごとの表示フレーム数。hitCell のコマが当たる。
// guard: 'any' = 立ちでもしゃがみでも防げる（design.md の「中段」）
//        'stand' = 立ちガードだけ（「上段」）  'crouch' = しゃがみガードだけ（「下段」）

// 絵のコマ数（絵が描き直されてコマが増えたときに合わせるため）
const nFrames = k => (typeof ASSETS !== 'undefined' && ASSETS.meta[k] && ASSETS.meta[k].frames) ? ASSETS.meta[k].frames.length : 0

const CHARS = {
  shen: {
    name: 'シェン',
    walkF: 1.7, walkB: 1.4,
    jumpV: 7.2, gravity: .36, jumpF: 2.8, jumpB: 2.6, airCtl: .06, airCtlMax: .5,
    push: { w: 20, h: 80, airY: 40, airH: 70 },
    hurt: {
      stand: [-24, 0, 24, 118],
      crouch: [-26, 0, 26, 82],
      air: [-22, 10, 22, 125],
    },
    anim: {
      idle: { sheet: 'shen/idle', cells: [0, 1, 2, 3], each: 10 },
      walk: { sheet: 'shen/sheet', cells: [0, 1, 2, 3, 4, 5], each: 7 },
      crouch: { sheet: 'shen/crouch' },
      jump: { sheet: 'shen/jump' },
      guard: { sheet: 'shen/guard' },
      crouchGuard: { sheet: 'shen/crouch-guard' },
      hit: { sheet: 'shen/hit' },
      crouchHit: { sheet: 'shen/crouch-hit' },
      airHit: { sheet: 'shen/air-hit' },
      down: { sheet: 'shen/down' },
      thrown: { sheet: 'shen/thrown' },
      win: { sheet: 'shen/win', each: 12 },
    },
    moves: {
      // 地上 N 攻撃：剣を振る
      slash: {
        sheet: 'shen/sheet', cells: [6, 7, 8, 9, 10, 11], dur: [3, 4, 2, 3, 8, 8], hitCell: 3,
        dmg: 8, guard: 'any', onHit: 2, onBlock: -2,
        box: [40, 65, 150, 112], ext: [24, 72, 95, 108],
      },
      // 地上 前 攻撃：前進して突く
      thrust: {
        sheet: 'shen/thrust', cells: [0, 1, 2, 3, 4], dur: [5, 4, 3, 8, 8], hitCell: 2,
        dmg: 9, guard: 'any', onHit: 1, onBlock: -3, advance: 6,
        box: [40, 50, 140, 85], ext: [24, 55, 90, 82],
      },
      // 地上 後ろ 攻撃：対空。上半身の食らい判定が小さい
      antiAir: {
        sheet: 'shen/anti-air', cells: [0, 1, 2, 3, 4], dur: [3, 3, 6, 8, 8], hitCell: 2,
        dmg: 9, guard: 'any', onHit: 1, onBlock: -6,
        box: [-10, 60, 75, 200], hurt: [-24, 0, 24, 75],
      },
      // 地上 下 攻撃：しゃがみから足元を斬る
      lowSlash: {
        sheet: 'shen/low-slash', cells: [0, 1, 2, 3], dur: [4, 3, 3, 14], hitCell: 2,
        dmg: 6, guard: 'crouch', onHit: 1, onBlock: -3, crouching: true,
        box: [30, 0, 128, 28], ext: [26, 0, 80, 26],
      },
      // 空中 N・前 攻撃：振り下ろし
      airSlash: {
        sheet: 'shen/air-slash', cells: [0, 1, 2, 3], dur: [3, 3, 6, 999], hitCell: 2,
        dmg: 8, guard: 'stand', air: true, onHit: 3, onBlock: 0,
        box: [15, 10, 75, 70],
      },
      // 空中 下 攻撃：とんおり（斜め下へ急降下）
      dive: {
        sheet: 'shen/dive', cells: [0, 1], dur: [5, 999], hitCell: 1,
        dmg: 7, guard: 'stand', air: true, onHit: 2, onBlock: -2,
        dive: { vx: 3.2, vy: -6.5 }, landCell: 2, landTime: 10,
        box: [35, 0, 95, 45],
      },

      // ---- スキル ----
      // 地上 N スキル：上半身の当身（中段・上段の物理を取る）
      parryHigh: {
        kind: 'parry', sheet: 'shen/parry-high', cells: [0, 1, 2, 0], dur: [3, 8, 13, 18], hitCell: 1, activeLen: 21, holdMax: 60,
        catches: ['any', 'stand'], counter: 'parryHighCounter', grabbable: true,
      },
      parryHighCounter: {
        kind: 'counter', sheet: 'shen/parry-high-counter', cells: [0, 1, 2, 3], dur: [4, 5, 3, 14], hitCell: 2,
        dmg: 12, reach: 90,
      },
      // 地上 下スキル：下段の当身
      parryLow: {
        kind: 'parry', sheet: 'shen/parry-low', cells: [0, 1, 0], dur: [3, 21, 18], hitCell: 1, holdMax: 60,
        catches: ['crouch'], counter: 'parryLowCounter', crouching: true, grabbable: true,
      },
      parryLowCounter: {
        kind: 'counter', sheet: 'shen/parry-low-counter', cells: [0, 1, 2], dur: [4, 3, 14], hitCell: 1,
        dmg: 10, reach: 90, crouching: true,
      },
      // 地上 前・後ろスキル：ダッシュ。体をすり抜ける
      dash: {
        // 絵が4コマ（4コマ目が止まり）になったら、止まりのコマを使う。後ろへは back-dash の絵があれば使う
        kind: 'dash', sheet: 'shen/dash', cells: nFrames('shen/dash') >= 4 ? [0, 1, 2, 1, 2, 3] : [0, 1, 2, 1, 2, 0], dur: [7, 3, 3, 3, 3, 12],
        backSheet: 'shen/back-dash', backCells: [0, 1, 2, 1, 2, 3],
        // 走り出す前に 7 フレーム固まり、その分速く走る（全体は 31 フレームのまま、距離は約 200 ドット）
        moveFrom: 7, moveTo: 19, speed: 200 / 12, crouching: true, grabbable: true,
      },
      // ダッシュ中に攻撃：その場で斬る。斬る時に相手の方を向く
      dashSlash: {
        kind: 'strike', sheet: 'shen/dash-slash', cells: [0, 1, 2, 3], dur: [3, 3, 3, 12], hitCell: 2,
        dmg: 10, guard: 'any', onHit: 0, onBlock: -3, down: true, turn: true,
        box: [30, 30, 120, 100], ext: [24, 40, 80, 95],
      },
      // 攻撃+スキル：つかみ
      grab: {
        kind: 'grab', sheet: 'shen/grab', cells: [0, 1, 2], dur: [7, 2, 18], hitCell: 1,
        range: 85, throw: 'throw',
      },
      throw: {
        kind: 'throw', sheet: 'shen/throw', cells: [0, 1, 2, 3], dur: [8, 10, 10, 14],
        dmg: 12, tech: 5, slam: 3, anchor: [72, 166],
        // 投げられる相手の位置と絵（assets/shen/throw.json の victim）
        victim: (typeof ASSETS !== 'undefined' && ASSETS.meta['shen/throw'] && ASSETS.meta['shen/throw'].victim) || [
          { frame: 0, flip: true, at: [145, 161] }, { frame: 1, flip: true, at: [88, 131] },
          { frame: 2, flip: false, at: [165, 158] }, { frame: 2, flip: false, at: [200, 166] }],
      },
      // 空中スキル：空中ダッシュ（1回のジャンプで1回）
      airDash: {
        kind: 'airdash', air: true, sheet: 'shen/air-dash', cells: [0, 1], dur: [3, 14],
        moveFrom: 3, moveTo: 17, speed: 14,
      },
      // 空中ダッシュ中にスキル：空中当身（物理をすべて取る）
      airParry: {
        kind: 'parry', air: true, sheet: 'shen/air-parry', cells: [0, 1], dur: [3, 999], hitCell: 1, activeLen: 14, holdMax: 40,
        catches: ['any', 'stand', 'crouch'], counter: 'airParryCounter',
      },
      airParryCounter: {
        kind: 'counter', air: true, sheet: 'shen/air-parry-counter', cells: [0, 1, 2], dur: [3, 5, 999], hitCell: 2,
        dmg: 10, reach: 70,
      },
    },
  },
}

// 押したボタンと向きから技を選ぶ
function pickMove(air, fwd, back, down) {
  if (air) return down ? 'dive' : 'airSlash'
  if (down) return 'lowSlash'
  if (back) return 'antiAir'
  if (fwd) return 'thrust'
  return 'slash'
}

// 地上スキル（N・下・前・後ろ）
function pickSkill(air, fwd, back, down) {
  if (air) return 'airDash'
  if (down) return 'parryLow'
  if (fwd || back) return 'dash'
  return 'parryHigh'
}

// 技の発生・持続・硬直を dur から求める。kind のない技は打撃
for (const c of Object.values(CHARS)) for (const [id, m] of Object.entries(c.moves)) {
  m.id = id
  m.kind = m.kind || 'strike'
  m.total = m.dur.reduce((a, b) => a + b, 0)
  if (m.hitCell === undefined) { m.startup = m.total; m.active = 0 }
  else {
    m.startup = m.dur.slice(0, m.hitCell).reduce((a, b) => a + b, 0)
    m.active = m.activeLen || m.dur[m.hitCell]
  }
}
