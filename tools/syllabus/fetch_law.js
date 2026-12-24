// 法学部（公式シラバス検索）から1年度分を取り出して repezen_law_<年度>.txt を保存する
// 使い方: Chrome で https://syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4 を開き、F12 → Console に貼り付けて Enter（検索ボタンは押さなくてよい）
// ※ 令和2年度以降の入学者用のシラバスが対象。第一部・第二部の両方を自動で検索する
// ※ 一覧に曜日・時限・教室・配当年次が載っていない（取り込むと「時限未確認」になる）
(async () => {
  const YEAR = '2026';
  const URL_ = 'https://syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4';
  const c = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const page = async (opt) => { const r = await fetch(URL_, opt); if (!r.ok) throw new Error('ページを開けませんでした: ' + r.status); return new DOMParser().parseFromString(await r.text(), 'text/html'); };
  const first = await page();
  const reiwa = '令和' + (Number(YEAR) - 2018) + '年度';
  if (!first.body.textContent.normalize('NFKC').includes(reiwa)) { console.error('中止: このページは ' + reiwa + ' のシラバスではありません'); return; }
  const seen = new Map();
  for (const part of ['1', '2']) {
    const fd = new URLSearchParams(new FormData(first.forms[0]));
    fd.set('radioButtonList_Part', part); fd.set('button_Search', '検索開始');
    const d = await page({ method: 'POST', body: fd });
    const trs = [...d.querySelectorAll('#gridView_List tr')];
    const head = [...(trs[0]?.children || [])].map((x) => c(x.textContent)).join();
    if (head !== '科目名,教員名,部別,期間,単位,学科・領域') { console.error('中止: 一覧の形が変わっています', head); return; }
    let n = 0;
    for (const tr of trs.slice(1)) {
      const id = (tr.querySelector('a')?.getAttribute('href') || '').match(/[?&]id=(\d+)/)?.[1]; if (!id) continue;
      seen.set(id, [id, ...[...tr.children].map((x) => c(x.textContent))]); n++;
    }
    console.log('第' + (part === '1' ? '一' : '二') + '部', n, '件');
  }
  const items = [...seen.values()];
  const txt = `# source=${URL_} (${YEAR}) ; cols=id,name,teacher,part,term,credits,dept ; fetched=${new Date().toISOString()}\n` + items.map((r) => r.join('\t')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `repezen_law_${YEAR}.txt`; document.body.appendChild(a); a.click();
  console.log('保存しました', items.length, '件（両方の部で開かれる授業は1件に数える）');
})();
