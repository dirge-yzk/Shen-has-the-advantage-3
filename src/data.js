// キャラのデータ。数値はすべて 1/60 秒（フレーム）とドット。
// 箱は [左, 下, 右, 上]。足元の基準点から測り、右向きのときの値。y は上が正。
// 技の dur は絵のコマごとの表示フレーム数。hitCell のコマが当たる。
// guard: 'any' = 立ちでもしゃがみでも防げる（design.md の「中段」）
//        'stand' = 立ちガードだけ（「上段」）  'crouch' = しゃがみガードだけ（「下段」）

// 絵のコマ数（絵が描き直されてコマが増えたときに合わせるため）
const nFrames = k => (typeof ASSETS !== 'undefined' && ASSETS.meta[k] && ASSETS.meta[k].frames) ? ASSETS.meta[k].frames.length : 0

// 絵のメモにある鎖を握った手の位置（hand）を、足元からの [前, 上] に直す。なければ fb（今の絵から測った値）
const handOf = (k, cell, fb) => {
  const M = typeof ASSETS !== 'undefined' && ASSETS.meta[k]
  if (!M || !M.hand || !M.hand[cell]) return fb
  return [M.hand[cell][0] - M.anchor[0], M.anchor[1] - M.hand[cell][1]]
}
// スレッシュの描き直した絵（鎖回しの JSON に hand がある）が来ているか。来るまでは、今ある絵で代わりにする
const THRESH_NEW = typeof ASSETS !== 'undefined' && !!(ASSETS.meta['thresh/spin'] && ASSETS.meta['thresh/spin'].hand)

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
        kind: 'parry', sheet: 'shen/parry-high', cells: [0, 1, 2, 0], dur: [3, 8, 13, 28], hitCell: 1, activeLen: 21, holdMax: 60,
        catches: ['any', 'stand'], counter: 'parryHighCounter', grabbable: true,
      },
      parryHighCounter: {
        kind: 'counter', sheet: 'shen/parry-high-counter', cells: [0, 1, 2, 3], dur: [4, 5, 3, 14], hitCell: 2,
        dmg: 12, reach: 90,
      },
      // 地上 下スキル：下段の当身
      parryLow: {
        kind: 'parry', sheet: 'shen/parry-low', cells: [0, 1, 0], dur: [3, 21, 28], hitCell: 1, holdMax: 60,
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
        // 走り出す前に 7 フレーム固まり、その分速く走る（全体は 31 フレーム、距離は前 240・後ろ 160 ドット）
        // 進んでいる間に K を離すと止まり、止まってから stopWin フレームは派生が出る
        moveFrom: 7, moveTo: 19, speed: 240 / 12, speedB: 160 / 12, stopWin: 4, crouching: true, grabbable: true,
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
      // 空中 前・後ろスキル：空中ダッシュ。N スキルは空中当身。真上・真下は何も出ない（1回のジャンプで1回）
      airDash: {
        kind: 'airdash', air: true, sheet: 'shen/air-dash', cells: [0, 1], dur: [3, 14],
        moveFrom: 3, moveTo: 17, speed: 14 * 1.2, speedB: 14 * .8,
      },
      // 空中 N スキル、空中ダッシュ中にスキル：空中当身（物理をすべて取る）
      airParry: {
        kind: 'parry', air: true, sheet: 'shen/air-parry', cells: [0, 1], dur: [3, 999], hitCell: 1, activeLen: 14, holdMax: 40,
        catches: ['any', 'stand', 'crouch'], counter: 'airParryCounter',
      },
      airParryCounter: {
        kind: 'counter', air: true, sheet: 'shen/air-parry-counter', cells: [0, 1, 2], dur: [3, 5, 999], hitCell: 2,
        dmg: 10, reach: 70,
      },
    },
    pickMove: (G, p, air, R) => pickMove(air, R.fwd, R.back, R.down),
    pickSkill: (G, p, air, R) => pickSkill(air, R.fwd, R.back, R.down, R.up),
  },

  // ---- オラフ：斧を2本持った力押し。弾とスーパーアーマー ----
  olaf: {
    name: 'オラフ',
    // CPU が技を振る間合い・下段を混ぜる間合い・保つ間合い（相手ごと。手の長いシェンには、斧が届く遠めで待つ）
    cpu: { poke: 150, low: 120, want: { shen: 220, olaf: 150, thresh: 150 } },
    white: true, // 白い体力（受けたダメージの一部が白く残り、ダメージを与えると戻る）
    walkF: 1.4, walkB: 1.1,
    jumpV: 6.8, gravity: .36, jumpF: 2.4, jumpB: 2.2, airCtl: .05, airCtlMax: .4,
    push: { w: 24, h: 90, airY: 40, airH: 80 },
    hurt: {
      stand: [-30, 0, 30, 130],
      crouch: [-32, 0, 32, 90],
      air: [-28, 10, 28, 135],
    },
    anim: {
      idle: { sheet: 'olaf/idle', cells: [0, 1, 2, 3], each: 10 },
      walk: { sheet: 'olaf/walk', cells: [0, 1, 2, 3, 4, 5], each: 8 },
      crouch: { sheet: 'olaf/crouch' },
      jump: { sheet: 'olaf/jump' },
      guard: { sheet: 'olaf/guard' },
      crouchGuard: { sheet: 'olaf/crouch-guard' },
      hit: { sheet: 'olaf/hit' },
      crouchHit: { sheet: 'olaf/crouch-hit' },
      airHit: { sheet: 'olaf/air-hit' },
      down: { sheet: 'olaf/down' },
      thrown: { sheet: 'olaf/thrown' },
      win: { sheet: 'olaf/win', each: 12 },
    },
    moves: {
      // N 攻撃：片手の斧を短く振る（隙が少ない）
      axe: {
        sheet: 'olaf/axe', cells: [0, 1, 2, 3], dur: [4, 4, 3, 13], hitCell: 2,
        dmg: 7, guard: 'any', onHit: 2, onBlock: -1,
        box: [20, 50, 100, 112], ext: [24, 55, 70, 105],
      },
      // 前 攻撃：踏み込んで2本の斧を交差させる
      doubleAxe: {
        sheet: 'olaf/double-axe', cells: [0, 1, 2, 3, 4], dur: [6, 7, 4, 9, 8], hitCell: 2,
        dmg: 11, guard: 'any', onHit: 1, onBlock: -4, advance: 3,
        box: [30, 30, 125, 120], ext: [24, 40, 90, 115],
      },
      // 後ろ 攻撃：大振り（上段。対空にもなる）
      bigSwing: {
        sheet: 'olaf/big-swing', cells: [0, 1, 2, 3, 4, 5], dur: [3, 4, 4, 6, 9, 10], hitCell: 3,
        dmg: 12, guard: 'stand', onHit: 0, onBlock: -8,
        box: [-10, 60, 110, 215], ext: [20, 80, 90, 190],
      },
      // 下 攻撃：しゃがんで足元を払う（リーチは短い）
      lowAxe: {
        sheet: 'olaf/low-axe', cells: [0, 1, 2, 3], dur: [4, 4, 3, 13], hitCell: 2,
        dmg: 6, guard: 'crouch', onHit: 1, onBlock: -3, crouching: true,
        box: [20, 0, 92, 34], ext: [26, 0, 70, 30],
      },
      // 空中 N・前 攻撃：振り下ろし
      airAxe: {
        sheet: 'olaf/air-axe', cells: [0, 1, 2, 3], dur: [3, 5, 6, 999], hitCell: 2,
        dmg: 9, guard: 'stand', air: true, onHit: 3, onBlock: 0,
        box: [10, 0, 82, 75],
      },
      grab: {
        kind: 'grab', sheet: 'olaf/grab', cells: [0, 1, 2], dur: [7, 2, 18], hitCell: 1,
        range: 85, throw: 'throw',
      },
      throw: {
        kind: 'throw', sheet: 'olaf/throw', cells: [0, 1, 2, 3], dur: [8, 10, 10, 14],
        dmg: 12, tech: 5, slam: 3, anchor: [90, 184],
        victim: (typeof ASSETS !== 'undefined' && ASSETS.meta['olaf/throw'] && ASSETS.meta['olaf/throw'].victim) || [
          { frame: 0, flip: true, at: [158, 176] }, { frame: 1, flip: true, at: [96, 104] },
          { frame: 2, flip: false, at: [190, 176] }, { frame: 2, flip: false, at: [221, 184] }],
      },
      // 地上の斧投げ（弾）。振りかぶりは2つとも同じで、投げる動きだけが違う。
      // 長押しで溜めると速くなり（30 フレームで最大）、溜めたまま歩ける（最大 holdLimit）。
      // 溜めなしは押した時の向き、溜めたら離した時の向きで投げ分ける（N・前＝まっすぐ、後ろ・下＝山なり）
      tossStraight: {
        kind: 'toss', sheet: 'olaf/toss-straight', cells: [0, 1, 2, 3], dur: [7, 7, 4, 20], hitCell: 2, pair: 'tossArc',
        axe: 'straight', from: [50, 66], pvx: 5, pvy: 0, pg: 0, dmg: 7, holdDmg: 3, // しゃがんだシェンにも当たる高さ。溜めきりで 10
        holdMax: 30, holdGain: .8, holdLimit: 120, holdWalk: [1, .8], holdWalkSheet: 'olaf/hold-walk', glow: [-40, 130],
      },
      tossArc: {
        kind: 'toss', sheet: 'olaf/toss-straight', cells: [0, 1, 2, 3], dur: [7, 7, 4, 20], hitCell: 2, pair: 'tossStraight',
        lobSheet: 'olaf/toss-lob', lobCells: [0, 1], // 投げる動きだけ別の絵（上へ放り上げる）
        axe: 'arc', from: [55, 140], pvx: 3.5, pvy: 6, pg: .25, dmg: 7, holdDmg: 3,
        holdMax: 30, holdGain: .8, holdLimit: 120, holdWalk: [1, .8], holdWalkSheet: 'olaf/hold-walk', glow: [-40, 130],
      },
      // 下スキル：手前に落ちる山なり（山なりと同じ種類の斧）
      tossShort: {
        kind: 'toss', sheet: 'olaf/toss-straight', cells: [0, 1, 2, 3], dur: [7, 7, 4, 20], hitCell: 2, pair: 'tossStraight',
        lobSheet: 'olaf/toss-lob', lobCells: [0, 1],
        axe: 'arc', from: [55, 140], pvx: 2.3, pvy: 6, pg: .25, dmg: 7, holdDmg: 3,
        holdMax: 30, holdGain: .8, holdLimit: 120, holdWalk: [1, .8], holdWalkSheet: 'olaf/hold-walk', glow: [-40, 130],
      },
      // 空中スキル（どの向きでも）：空中からまっすぐ（少し下向き）。溜めはない
      airToss: {
        kind: 'toss', air: true, sheet: 'olaf/air-toss', cells: [0, 1, 2], dur: [4, 4, 999], hitCell: 1,
        axe: 'straight', from: [40, 60], pvx: 5, pvy: -1.2, pg: 0, dmg: 7,
      },
      // 後ろタメ スキル：スーパーアーマーの突進。相手の前まで来ると自動で叩きつける（J を押していれば投げ）。
      // 走っている間に K を離すと止まる（隙 stopRec）。叩きつけのダメージは走った距離で dmg[0]〜dmg[1]
      rush: {
        kind: 'rush', sheet: 'olaf/charge', cells: [0], dur: [66],
        moveFrom: 6, moveTo: 50, speed: 6, trigger: 95, hit: 'chargeHit', grab: 'rushGrab', armor: true, stopRec: 14, dmg: [10, 16],
      },
      // 突進投げ：叩きつけの間合いでつかむ。出るまではスーパーアーマー
      rushGrab: {
        kind: 'grab', sheet: 'olaf/grab', cells: [0, 1, 2], dur: [4, 2, 20], hitCell: 1,
        range: 110, throw: 'rushThrow', armorTo: 4,
      },
      chargeHit: {
        sheet: 'olaf/charge-hit', cells: [0, 1, 2], dur: [5, 4, 20], hitCell: 1,
        dmg: 13, guard: 'any', onHit: 0, onBlock: -8, advance: 3, down: true, armorTo: 5,
        box: [30, 20, 130, 125], ext: [24, 30, 90, 120],
      },
      // 下タメ スキル：真上に跳んで、頂点から急降下。上がりが当たると相手は固まり、下りまでつながる
      // 上がりは重力を強くして速く上がる（高さ約 100 を約 16 フレームで）
      leap: {
        kind: 'leap', sheet: 'olaf/leap', cells: [0, 1, 2, 3, 4], dur: [8, 60],
        crouch: 8, upV: 12.5, riseG: .78, upVx: 2.2, apex: 4, diveVx: 5, diveVy: -8,
        dmg: 10, riseDmg: 4, down: true, blockStun: 16, landTime: 18, landCell: 4,
        riseBox: [-30, 40, 55, 160], diveBox: [0, -10, 75, 70],
      },
    },
    pickMove: (G, p, air, R) => air ? 'airAxe' : R.down ? 'lowAxe' : R.back ? 'bigSwing' : R.fwd ? 'doubleAxe' : 'axe',
    pickSkill: (G, p, air, R) => {
      const free = k => !G.proj.some(x => x.o === p.idx && x.kind === k)
      if (air) return free('straight') ? 'airToss' : null
      const back = p.face > 0 ? p.chg.l : p.chg.r
      if (R.down && p.chg.d >= SIM.CHARGE) return 'leap'
      if (R.back && back >= SIM.CHARGE) return 'rush'
      if (!free('straight') && !free('arc')) return null // 両方飛んでいる間は何も出ない
      return R.down ? 'tossShort' : R.back ? 'tossArc' : 'tossStraight' // 飛んでいる種類なら、投げる時にもう一方へ替える
    },
  },
  thresh: {
    name: 'スレッシュ',
    // 手の長い鎖で、遠めから振る
    // pokeRate：近くで技を振る多さ（ほかのキャラの何倍か）。instant：ゲージがあるとき、回さずにすぐ出す割合
    cpu: { poke: 160, low: 180, pokeRate: .25, instant: .6, want: { shen: 200, olaf: 170, thresh: 180 } },
    gaugeOnHit: 8, // J の攻撃が当たると増えるゲージ（ガードでは増えない）
    walkF: 1.3, walkB: 1.0,
    jumpV: 7.0, gravity: .36, jumpF: 2.6, jumpB: 2.4, airCtl: .06, airCtlMax: .45,
    push: { w: 20, h: 90, airY: 40, airH: 80 },
    hurt: {
      stand: [-24, 0, 24, 132],
      crouch: [-26, 0, 26, 88],
      air: [-22, 10, 22, 135],
    },
    anim: {
      idle: { sheet: 'thresh/idle', cells: [0, 1, 2, 3], each: 12 },
      walk: { sheet: 'thresh/walk', cells: [0, 1, 2, 3, 4, 5], each: 6 },
      crouch: { sheet: 'thresh/crouch' },
      jump: { sheet: 'thresh/jump' },
      guard: { sheet: 'thresh/guard' },
      crouchGuard: { sheet: 'thresh/crouch-guard' },
      hit: { sheet: 'thresh/hit' },
      crouchHit: { sheet: 'thresh/crouch-hit' },
      airHit: { sheet: 'thresh/air-hit' },
      down: { sheet: 'thresh/down' },
      thrown: { sheet: 'thresh/thrown' },
      win: { sheet: 'thresh/win', each: 14 },
    },
    moves: {
      // N 攻撃：短く持った鎖で、すばやく前を払う（隙が少ない）
      // N 攻撃：鉤爪の手甲で、すぐ前を引っかく（フックは使わない）。新しい絵が来るまでは、つかみの絵で代わりにする
      jab: THRESH_NEW ? {
        sheet: 'thresh/jab', cells: [0, 1, 2, 3], dur: [5, 3, 3, 11], hitCell: 1,
        dmg: 5, guard: 'any', onHit: 2, onBlock: -1,
        box: [30, 75, 100, 122], ext: [24, 80, 70, 115],
      } : {
        sheet: 'thresh/grab', cells: [0, 1, 2], dur: [5, 3, 14], hitCell: 1,
        dmg: 5, guard: 'any', onHit: 2, onBlock: -1,
        box: [30, 75, 100, 122], ext: [24, 80, 70, 115],
      },
      // 前 攻撃：鎖を頭上で回してから、前へ大きく横なぎ（範囲が広い。振りが大きく隙も大きい）
      wideSwing: {
        sheet: 'thresh/wide-swing', cells: [0, 1, 2, 3, 4, 5], dur: [5, 5, 4, 5, 7, 12], hitCell: 3,
        dmg: 11, guard: 'any', onHit: 0, onBlock: -8,
        box: [60, 70, 245, 125], ext: [24, 80, 110, 120],
      },
      // 後ろ 攻撃：鎖を前の上へ振り上げる。地上の相手の頭にも当たる。上の判定は遅いので、対空は早めに出す
      chainUp: {
        sheet: 'thresh/chain-up', cells: [0, 1, 2, 3, 4], dur: [5, 5, 6, 6, 14], hitCell: 2, activeLen: 12,
        dmg: 9, guard: 'any', onHit: 0, onBlock: -7,
        box: [30, 100, 180, 265], // 2 つの当たるコマ（斜め上・真上）をまとめた箱
      },
      // 下 攻撃：鎖を床すれすれに長く払う下段（長いが、後隙が大きい）
      lowChain: {
        sheet: 'thresh/low-chain', cells: [0, 1, 2, 3], dur: [7, 5, 6, 16], hitCell: 2,
        dmg: 5, guard: 'crouch', onHit: -2, onBlock: -12, crouching: true,
        box: [40, 0, 200, 30], ext: [26, 0, 150, 30],
      },
      // 空中 攻撃（どの向きでも）：斜め前下へ鎖（先だけ当たる）。鎖を戻す前に着地すると、大きな着地の隙
      airChain: {
        sheet: 'thresh/air-chain', cells: [0, 1, 2], dur: [4, 8, 999], hitCell: 1,
        dmg: 7, guard: 'stand', air: true, onHit: 2, onBlock: -2,
        box: [120, -60, 185, 5], chainLand: 24, landLong: 22,
        chain: { from: [60, 64], to: [160, -40] },
      },
      grab: {
        kind: 'grab', sheet: 'thresh/grab', cells: [0, 1, 2], dur: [7, 2, 18], hitCell: 1,
        range: 85, throw: 'throw',
      },
      // 投げ：鎖で縛って、後ろの床へ叩きつける
      throw: {
        kind: 'throw', sheet: 'thresh/throw', cells: [0, 1, 2, 3], dur: [8, 10, 10, 14],
        dmg: 12, tech: 5, slam: 3, anchor: [90, 194],
        victim: (typeof ASSETS !== 'undefined' && ASSETS.meta['thresh/throw'] && ASSETS.meta['thresh/throw'].victim) || [
          { frame: 0, flip: true, at: [164, 188] }, { frame: 1, flip: true, at: [95, 92] },
          { frame: 2, flip: true, at: [10, 184] }, { frame: 2, flip: true, at: [-30, 194] }],
      },
      // 地上スキル（N・前・後ろ）：K を押し続けて鎖を回す（ゲージが増える。歩ける。ガードはできない）。
      // 離したフレームの向きで、前＝鎖を伸ばす、後ろ＝フック、N・下＝何もしない（ゲージ半分以上で出る）
      // 鎖は頭の上で、フックを水平に振り回す。頭の上に当たり判定（対空）。立っている相手には届かない高さ。
      // 新しい絵が来るまでは、コマ投げの「頭上で回す」コマで代わりにする
      spin: {
        kind: 'spin', sheet: THRESH_NEW ? 'thresh/spin' : 'thresh/chain-grab', cells: THRESH_NEW ? [0, 1, 2, 3] : [2], dur: [999],
        walk: [1, .8], walkSheet: THRESH_NEW ? 'thresh/spin-walk' : null,
        hand: THRESH_NEW ? handOf('thresh/spin', 0, [10, 175]) : [1, 154], radius: 80, lap: 16,
        hitFrom: 8, rehit: 20, dmg: 4, guard: 'any', down: true, blockStun: 12,
      },
      // 鎖を伸ばす：物理。先だけが当たる。鎖全体に「止められる判定」（相手の攻撃・弾が触れると戻る）
      chainThrow: {
        kind: 'chain', mode: 'extend', sheet: 'thresh/chain-throw', cells: [0, 1, 2], dur: [5, 1, 10], hitCell: 1,
        wind0: 5, outCell: 1, recCell: 2, rec: 10, from: handOf('thresh/chain-throw', 1, [85, 64]), tipY: 64, tip: 260, tipLv: [173, 260], speed: [14, 20], back: 22, // tip：体の真ん中から鎖の先まで（ゲージの段ごと tipLv）
        dmg: [9, 12], guard: 'any', onBlock: -6, down: true,
      },
      // フック：弾。鎖を後ろへ回してから投げる。当たれば（ガードされても）引き寄せて、スレッシュが有利
      hookThrow: {
        kind: 'chain', mode: 'hook', sheet: 'thresh/hook-throw', cells: [0, 1, 2, 3], dur: [8, 5, 1, 12], hitCell: 2,
        wind0: 8, outCell: 2, pullCell: 3, recCell: 3, rec: 12, from: handOf('thresh/hook-throw', 2, [80, 100]), tipLv: [173, 260], // 鎖を伸ばすのと同じ
        // 振りかぶりで、鎖を一度、体の後ろへ回す（ゲームで描く）。手の位置は振りかぶりの 2 コマ
        windHand: [handOf('thresh/hook-throw', 0, [-52, 116]), handOf('thresh/hook-throw', 1, [-35, 146])], tip: 260, speed: [12, 17], back: 16, // 手の高さから真横（tipY は下で手の高さにする）
        pullTo: 70, dmg: [5, 7], adv: 8, blockAdv: 4,
      },
      // 下スキル：コマ投げ。遠くまで届き、ダメージも大きい。投げ抜けできる。外すと隙が大きい
      chainGrab: {
        kind: 'grab', sheet: 'thresh/chain-grab', cells: [0, 0, 0], dur: [10, 2, 28], hitCell: 1,
        range: 120, rangeLv: [160, 200], throw: 'chainSlam', // ゲージがあれば使って間合いが延びる
        hands: [0, 1, 2, 3, 4].map(i => handOf('thresh/chain-grab', i, [[85, 92], [30, 82], [1, 154], [82, 89], [-25, 76]][i])),
      },
      // 鎖で縛って引き寄せ、頭の上で回して前へ投げ飛ばす（相手は約 200 先に落ちる）
      chainSlam: {
        kind: 'throw', sheet: 'thresh/chain-grab', cells: [0, 1, 2, 3, 4], dur: [8, 8, 10, 8, 14],
        dmg: 16, tech: 5, slam: 4, anchor: [90, 234],
        victim: (typeof ASSETS !== 'undefined' && ASSETS.meta['thresh/chain-grab'] && ASSETS.meta['thresh/chain-grab'].victim) || [
          { frame: 0, flip: true, at: [209, 232] }, { frame: 0, flip: true, at: [160, 218] }, { frame: 1, flip: true, at: [96, 116] },
          { frame: 1, flip: false, at: [222, 158] }, { frame: 2, flip: false, at: [288, 228] }],
      },
      // 空中スキル：フックを真横へ投げる（前か後ろ。1 回のジャンプで 1 回）。当たればダメージ（弾）で、動かずに落ちる。
      // 当たらずに伸びきったら、そこまで自分を引き寄せる。鎖に攻撃や斧が触れると止まって落ちる
      airHook: {
        kind: 'airhook', air: true, sheet: 'thresh/air-hook', cells: [0, 1, 2], dur: [6, 10, 8],
        from: handOf('thresh/air-hook', 0, [60, 100]), reach: 150, rise: 0, out: 25, pull: 15, back: 25, after: 8, ceil: 210,
        dmg: 6, hitAdv: 2, blockAdv: 0,
      },
    },
    pickMove: (G, p, air, R) => air ? 'airChain' : R.down ? 'lowChain' : R.back ? 'chainUp' : R.fwd ? 'wideSwing' : 'jab',
    // ゲージが半分以上あれば、前か後ろ＋K ですぐ出る。なければ回す
    pickSkill: (G, p, air, R) => air ? 'airHook' : R.down ? 'chainGrab'
      : (R.fwd || R.back) && p.gauge >= SIM.GAUGE_HALF ? (R.fwd ? 'chainThrow' : 'hookThrow') : 'spin',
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
function pickSkill(air, fwd, back, down, up) {
  if (air) return fwd || back ? 'airDash' : up || down ? null : 'airParry'
  if (down) return 'parryLow'
  if (fwd || back) return 'dash'
  return 'parryHigh'
}

// 突進投げ：オラフのふつうの投げと同じ動きで、ダメージだけ大きい
CHARS.olaf.moves.rushThrow = { ...CHARS.olaf.moves.throw, dmg: 14 }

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

// 鎖の伸びる長さ（手から先）は、体から先までの距離 tip から決める。絵が変わって手の位置が動いても、届く距離は変わらない
for (const id of ['chainThrow', 'hookThrow']) {
  const m = CHARS.thresh.moves[id]; m.reach = m.tip - m.from[0]
  if (m.tipLv) m.reachLv = m.tipLv.map(x => x - m.from[0])
  if (id === 'hookThrow') m.tipY = m.from[1] // フックは手の高さから真横に飛ぶ
}

// 投げ：逆へ投げるときに振り向くコマ（相手が投げる側のいちばん真上に来るコマ）と、ふつうの向き（最後のコマの相手が前なら 1、後ろなら -1）
for (const c of Object.values(CHARS)) for (const m of Object.values(c.moves)) {
  if (m.kind !== 'throw') continue
  const offs = m.victim.map(v => v.at[0] - m.anchor[0])
  let best = 0
  for (let i = 0; i < m.slam; i++) if (Math.abs(offs[i]) < Math.abs(offs[best])) best = i
  m.turnCell = best; m.natural = Math.sign(offs[offs.length - 1]) || 1
}
