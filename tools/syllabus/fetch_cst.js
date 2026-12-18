// 理工学部（公式 WEB時間割表）から1年度分を取り出して repezen_cst_<年度>.txt を保存する
// 使い方: Chrome で https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App を開き、F12 → Console に貼り付けて Enter
// 先頭の YEAR を取り込みたい年度に変える
(async () => {
  const YEAR = '2026';
  const post = async (b) => (await fetch('/timetable/App/KamokuData', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
  const g = await (await fetch('/timetable/App/GakubuData')).json();
  const combos = g.courseDataList.filter((d) => d.nendo === YEAR && d.gakubuKbn === '1');
  if (!combos.length) { alert(YEAR + '年度のデータがまだ公開されていません'); return; }
  const all = new Map(); const dc = {};
  for (const c of combos) {
    const j = await post({ nendo: YEAR, gakubuKbn: '1', gakkaCD: c.gakkaCD, courseCD: c.courseCD, kousya: [], risyukiKbn: [], gakunen: [], jigen: [], kamokuMei: '', jikanwariCD: '', kyousituMei: '', kyouinMei: '', renzokujigen: true });
    for (const r of (j.kamokuDataList || [])) { all.set([r.jikanwariCD, r.youbi, r.jigen, r.risyukiKbn].join('|'), r); (dc[c.gakkaCD] = dc[c.gakkaCD] || new Set()).add(r.jikanwariCD); }
  }
  const pid = {};
  for (const code of Object.keys(dc)) {
    try { const j = await (await fetch(`/syllabus/View/Index?setiNendo=${YEAR}&gakubu=1&gakka=${code}`)).json(); for (const s of (j?.gakkaData?.syllabusData || [])) for (const cd of (s.jikanwariCD || [])) pid[cd] = s.page.pageID; } catch (e) { /* シラバス未公開の学科 */ }
  }
  const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const lines = [...all.values()].map((r) => ['R', r.jikanwariCD, clean(r.kamokuMei), clean(r.bikou), r.gakkaCD, clean(r.gakkaMei), r.risyukiKbn, clean(r.risyukiMei), r.gakunen, r.youbi - 1, r.jigen, (r.renji || []).length || 1, r.kousyaCD, clean((r.KyousituData || []).map((k) => k.kyousituMei).join('・')), clean((r.KyouinData || []).map((k) => k.kyouinMei).join('・')), clean(r.setiKbnMei), clean(r.kamokuKbnMei), clean(r.tokkiJikou).slice(0, 160), pid[r.jikanwariCD] ?? ''].join('\t'));
  const d = Object.entries(dc).map(([k, s]) => ['D', k, [...s].join(',')].join('\t'));
  const txt = `# source=https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App (KamokuData) + /syllabus/View/Index ; nendo=${YEAR} ; fetched=${new Date().toISOString()}\n` + lines.concat(d).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `repezen_cst_${YEAR}.txt`; document.body.appendChild(a); a.click();
  console.log('保存しました', lines.length, '件');
})();
