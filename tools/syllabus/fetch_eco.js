// 経済学部（公式シラバス検索）から1年度分を取り出して repezen_eco_<年度>.txt を保存する
// 使い方: Chrome で https://ecolink.eco.nihon-u.ac.jp/lcu-web/SC_06001B00_21/init を開き、
//   ① 詳細検索で「タイトル=その年度」「開講学期=前期」にして検索 → F12 → Console に貼り付けて Enter（前期分を覚える）
//   ② 「開講学期=後期」にして検索 → もう一度貼り付けて Enter（後期分を足してファイルを保存）
//   ※ 1回の検索は2000件までなので、前期・後期に分けている。表示される「取得件数」の合計と保存件数が同じか確かめる
(() => {
  const YEAR = '2026';
  const strip = (h) => { const e = document.createElement('div'); e.innerHTML = h; return e.innerText.replace(/[\t\r\n]+/g, ' ').trim(); };
  const t = [...document.querySelectorAll('table')].find((x) => /曜日・時限/.test(x.innerText));
  const rows = jQuery(t).DataTable().rows().data().toArray().map((r) => r.slice(0, 9).map(strip));
  const key = 'repezen_eco_' + YEAR;
  const saved = JSON.parse(sessionStorage.getItem(key) || '[]');
  const sem = new Set(rows.map((r) => r[7]));
  if (!saved.length) { sessionStorage.setItem(key, JSON.stringify(rows)); console.log('1回目を覚えました', rows.length, '件', [...sem]); return; }
  const all = saved.concat(rows); sessionStorage.removeItem(key);
  const txt = `# source=https://ecolink.eco.nihon-u.ac.jp/lcu-web/SC_06001B00_21/init ; cols=title,category,code,name,teacher,grade,class,term,slot ; fetched=${new Date().toISOString()}\n` + all.map((r) => r.join('\t')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `repezen_eco_${YEAR}.txt`; document.body.appendChild(a); a.click();
  console.log('保存しました', all.length, '件');
})();
