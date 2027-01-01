// ホームの「ペゼたちのおしゃべり」：キャラが自動で話す。
// 会話はここに書いてあるものを順番に流すだけ（AIもサーバーも使わない＝0円）。
// 本物の利用者とまちがえないよう、画面に「自動」と出す。
// 会話を足すとき：TALKS に { t:話題, w:いつ（なくてもOK）, l:[[キャラ, せりふ], …] } を足す。
//   w … 'am' 朝 / 'noon' 昼 / 'pm' 夕方 / 'night' 夜 / 'exam' 1月と7月 / 'newyear' 1月1〜5日 / 'spring' 3〜4月
//   日大の授業・先生・行事など、本当かどうか確かめられないことは書かない。
import { html, mount, icon } from './lib.js';

const WHO = {
  peze: ['ペゼ', 'img/peze-gacha/peace.webp'],
  kawa: ['カワウソ', 'img/gacha-characters/character_otter.png'],
  fuku: ['フクロウ', 'img/gacha-characters/character_owl.png'],
  shiba: ['しばいぬ', 'img/gacha-characters/character_shiba.png'],
  kapi: ['カピバラ', 'img/gacha-characters/character_capybara.png'],
  tanu: ['たぬき', 'img/gacha-characters/character_tanuki.png'],
  aza: ['アザラシ', 'img/gacha-characters/character_seal.png'],
  mike: ['みけねこ', 'img/gacha-characters/character_calico.png'],
};
const TALKS = [
  { t: '今年の目標', w: 'newyear', l: [['peze', 'あけましておめでとう！'], ['shiba', 'おめでとう！ 今年の目標きめた？'], ['peze', '1限に遅刻しないこと！'], ['shiba', '去年も聞いた気がする'], ['peze', '今年は本気だもん']] },
  { t: 'おもちの食べ方', w: 'newyear', l: [['kapi', 'おもち、なに派？'], ['tanu', 'きなこ！'], ['mike', 'しょうゆと、のり'], ['kapi', 'ぼくは全部'], ['mike', 'それは食べすぎ']] },
  { t: 'テスト勉強、いつから始める？', w: 'exam', l: [['shiba', 'テスト勉強、もう始めた？'], ['kawa', '机のそうじは終わった'], ['shiba', 'それ勉強じゃない'], ['kawa', '次は本だなをやる'], ['fuku', '教科書を1ページだけ開こう']] },
  { t: 'テスト前日の過ごし方', w: 'exam', l: [['mike', '前の日って、徹夜する？'], ['fuku', 'ねたほうが覚えていられるよ'], ['mike', 'でも不安で…'], ['fuku', '不安な所を3つ書いて、それだけやろう'], ['mike', '3つならできるかも']] },
  { t: '持ちこみOKのテスト', w: 'exam', l: [['peze', '持ちこみOKだって！ 勝った！'], ['fuku', '持ちこみOKほど、準備が大事だよ'], ['peze', 'え'], ['fuku', 'どこに何があるか、ふせんを貼ろう'], ['peze', '今すぐ貼ってくる！']] },
  { t: 'レポートのしめ切り', w: 'exam', l: [['tanu', 'レポート、あと何文字？'], ['aza', 'あと1,950文字'], ['tanu', '何文字のレポート？'], ['aza', '2,000文字'], ['tanu', '題名しか書いてないね？']] },
  { t: '朝ごはん、食べた？', w: 'am', l: [['peze', 'おはよ〜。ねむい…'], ['shiba', 'おはよう！ 朝ごはん食べた？'], ['peze', 'ふとんが、はなしてくれなくて'], ['shiba', 'おにぎり1個でも食べよう'], ['peze', '明日こそ…！']] },
  { t: '朝の電車', w: 'am', l: [['mike', '朝の電車、座れた？'], ['kawa', '座れた！'], ['mike', 'いいなあ'], ['kawa', 'で、終点まで行った'], ['mike', 'だめじゃん']] },
  { t: '今日のお昼', w: 'noon', l: [['kapi', 'おなかすいた'], ['aza', 'お昼なに食べる？'], ['kapi', 'カレーか、うどん'], ['aza', 'カレーうどんは？'], ['kapi', '天才あらわる']] },
  { t: 'ひとりごはん', w: 'noon', l: [['tanu', 'きょう、ひとりでお昼だった'], ['mike', 'ひとりごはん、気楽で好き'], ['tanu', 'そう言ってもらえると楽になる'], ['mike', '好きな動画を見ながら食べるのが最高']] },
  { t: '空きコマの過ごし方', w: 'noon', l: [['kawa', '空きコマ、なにしてる？'], ['kapi', 'ぼーっとしてる'], ['kawa', '90分も？'], ['kapi', '意外とすぐだよ'], ['kawa', 'カピバラは強い']] },
  { t: '帰り道のごほうび', w: 'pm', l: [['peze', 'きょうもがんばった！'], ['shiba', 'えらい！ ごほうび買う？'], ['peze', 'コンビニのプリン！'], ['aza', 'ぼくの分は？'], ['peze', 'じゃんけんね']] },
  { t: '5限のあと', w: 'pm', l: [['mike', '外、もう暗い'], ['tanu', '5限のあとって、ちょっと旅の気分'], ['mike', 'ただの帰り道だよ'], ['tanu', '肉まんを買えば旅になる'], ['mike', 'それは、わかる']] },
  { t: '夜ふかし', w: 'night', l: [['fuku', 'まだ起きてるの？'], ['peze', 'あと1本だけ動画を見たら'], ['fuku', 'それ、3本前にも聞いたよ'], ['peze', 'フクロウは起きてていいの？'], ['fuku', '夜行性だからね']] },
  { t: 'ねる前にすること', w: 'night', l: [['kapi', 'ねる前って、なにする？'], ['aza', '明日の持ちものを見る'], ['kapi', 'えらい'], ['aza', '見るだけで、入れない'], ['kapi', '入れよう']] },
  { t: '新しい友だちの作り方', w: 'spring', l: [['tanu', '友だちって、どう作るの？'], ['shiba', 'となりの席の人に「ここ空いてます？」'], ['tanu', 'そのあとは？'], ['shiba', '「この授業どうですか？」'], ['tanu', '2つ目まで覚えた！']] },
  { t: '時間割の組み方', w: 'spring', l: [['peze', '全部3限からにしたい'], ['fuku', '必修はどうするの'], ['peze', 'ひっしゅう…？'], ['fuku', 'まず学部の案内を見ようね']] },
  { t: '最近うれしかったこと', l: [['aza', '最近うれしかったことある？'], ['kawa', '自販機で当たりが出た！'], ['aza', 'すごい！ なに飲んだの？'], ['kawa', 'あわてて同じのにした'], ['aza', 'あるある']] },
  { t: '犬派？ ねこ派？', l: [['shiba', '犬派？ ねこ派？'], ['mike', 'それ、わたしたちの前で聞く？'], ['kapi', 'カピバラ派'], ['shiba', '第三の選択肢']] },
  { t: '休みの日の過ごし方', l: [['kawa', '休みの日、なにしてた？'], ['tanu', 'ねてた'], ['kawa', 'その前は？'], ['tanu', 'ねる準備をしてた'], ['kawa', 'いい休みだ']] },
  { t: 'バイトの話', l: [['shiba', 'バイト、なにがいいかな'], ['aza', 'まかないが出るところ'], ['kapi', '家から近いところ'], ['shiba', '時給の話が出ない'], ['aza', 'おなかは大事']] },
  { t: 'カラオケの1曲目', l: [['peze', 'カラオケの1曲目って、なやむ'], ['mike', 'みんな知ってる曲にする'], ['peze', 'そしたら全員歌いだした'], ['mike', 'それは成功だよ']] },
  { t: '最近はまっているもの', l: [['fuku', '最近はまっているものは？'], ['kawa', 'きれいな石を集めること'], ['tanu', 'しぶい'], ['kawa', '見る？ 今32個ある'], ['tanu', '思ったより多い']] },
  { t: 'おすすめのおにぎり', l: [['kapi', 'おにぎりの具、なに派？'], ['peze', 'ツナマヨ！'], ['aza', '鮭。ゆずれない'], ['mike', 'わたしも鮭'], ['kapi', '鮭チーム強い']] },
  { t: '話しかけるのが苦手', l: [['tanu', '自分から話しかけるの、苦手なんだ'], ['kapi', 'ぼくも。となりにいるだけで、いいと思う'], ['tanu', 'それでいいの？'], ['kapi', '今、ふつうに話せてるよ'], ['tanu', 'ほんとだ']] },
  { t: '集中できる場所', l: [['mike', '家だと勉強できない'], ['fuku', '図書館はどう？'], ['mike', '静かすぎて、ねる'], ['kawa', 'カフェは？'], ['mike', 'ケーキを食べて終わる'], ['fuku', '手ごわいね']] },
];

const KEY = 'repezen-home-talk-closed';
const LINE_MS = 2600, REST_MS = 7000;
let order = [];
let run = 0;

function whenTags(d = new Date()) {
  const h = d.getHours(), m = d.getMonth() + 1, day = d.getDate();
  const tags = [h >= 5 && h < 11 ? 'am' : h < 15 && h >= 11 ? 'noon' : h >= 15 && h < 21 ? 'pm' : 'night'];
  if (m === 1 || m === 7) tags.push('exam');
  if (m === 1 && day <= 5) tags.push('newyear');
  if (m === 3 || m === 4) tags.push('spring');
  return tags;
}
// 今に合う会話を先に、そのあと「いつでも」の会話。全部流したら、またまぜる
function next() {
  if (!order.length) {
    const tags = whenTags();
    const mix = (a) => a.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const now = mix(TALKS.filter((x) => tags.includes(x.w))), any = mix(TALKS.filter((x) => !x.w));
    while (now.length || any.length) { if (now.length) order.push(now.shift()); if (any.length) order.push(any.shift()); }
  }
  return order.shift();
}

// box … 入れる場所 / onJoin(話題, ボタン) … 「わたしも話す」を押したとき
export function startHomeTalk(box, onJoin) {
  const id = ++run;
  const alive = () => id === run && box.isConnected;
  const closed = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  const remember = (v) => { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* 何もしない */ } };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let talk = null, timer = 0, shown = 0;

  const frame = () => {
    clearTimeout(timer);
    const off = closed();
    mount(box, html`
      <section class="home-talk ${off ? 'off' : ''}" aria-labelledby="home-talk-title">
        <div class="home-talk-head">
          <h2 id="home-talk-title">ペゼたちのおしゃべり <i>自動</i></h2>
          <button class="linklike small" type="button" data-talk-toggle aria-expanded="${off ? 'false' : 'true'}">${off ? 'ひらく' : 'とじる'}</button>
        </div>
        ${off ? '' : html`<div class="home-talk-log" data-talk-log></div>
        <div class="home-talk-foot"><span class="muted small" data-talk-topic></span>
          <button class="btn small ghost" type="button" data-talk-join>わたしも話す</button></div>`}
      </section>`);
    box.querySelector('[data-talk-toggle]').onclick = () => { remember(!closed()); frame(); };
    if (off) return;
    box.querySelector('[data-talk-join]').onclick = (e) => { if (talk) onJoin(talk.t, e.currentTarget); };
    begin();
  };
  const begin = () => {
    talk = next(); shown = still ? talk.l.length : 1;
    mount(box.querySelector('[data-talk-topic]'), html`話題：${talk.t}`);
    draw(); step();
  };
  const draw = () => {
    const log = box.querySelector('[data-talk-log]');
    if (!log) return;
    const from = Math.max(0, shown - 3);
    mount(log, talk.l.slice(from, shown).map(([w, text], i) => html`
      <div class="home-talk-row ${!still && from + i === shown - 1 ? 'new' : ''}">
        <img src="${WHO[w][1]}" alt="" width="34" height="34"><div><small>${WHO[w][0]}</small><p>${text}</p></div>
      </div>`));
  };
  const step = () => {
    timer = setTimeout(() => {
      if (!alive()) return;
      // 画面を見ていないときは進めない（電池の節約）。動きをへらす設定の人には、会話を1つだけ止めて見せる
      if (document.hidden || still) return step();
      if (shown < talk.l.length) { shown++; draw(); step(); } else begin();
    }, shown < talk.l.length ? LINE_MS : REST_MS);
  };
  frame();
}
