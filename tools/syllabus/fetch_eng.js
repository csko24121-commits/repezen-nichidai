// 工学部：公開シラバス照会（一般の方用）から授業の一覧を保存する
// 1. https://www.ce.nihon-u.ac.jp/education/syllabus/ の「一般の方はこちらから」を開く
// 2. F12 → Console にこのファイルの中身を貼り付けて Enter（1〜2分かかる。画面はさわらない）
// 3. repezen_eng_<年度>.txt がダウンロードされる
// ふつうの検索ボタンとページ送りを、間をあけて押すだけ。先生の連絡先は集めない。
(async () => {
  const YEAR = '2026';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const idle = async () => { await wait(900); for (let i = 0; i < 60 && !PrimeFaces.ajax.Queue.isEmpty(); i++) await wait(400); await wait(500); };
  const current = () => document.querySelector('#funcForm .ui-paginator-current')?.innerText || '';
  const year = document.querySelector('#funcForm input[id*="kaikoNendo"]');
  if (year && !year.value.includes(YEAR)) { alert('画面の「開講年度」を ' + YEAR + ' にしてから、もう一度実行してください'); return; }
  const grades = () => [...document.querySelectorAll('#funcForm input[name="funcForm:gakunenList"]')];
  const search = async (grade) => {
    PF('widget_funcForm_kaikoGakki').selectValue(''); await wait(300);
    grades().forEach((c) => { if (c.checked !== (c.value === grade)) c.closest('.ui-chkbox').querySelector('.ui-chkbox-box').click(); });
    document.getElementById('funcForm:search').click(); await idle();
    const m = current().match(/(\d+)件.*?(\d+) \/ (\d+)/); const out = [];
    for (let p = 1; m && p <= Number(m[3]); p++) {
      if (p > 1) { document.querySelector('#funcForm .ui-paginator-next').click(); await idle(); }
      if (!current().includes('(' + p + ' /')) throw new Error('ページ送りに失敗: ' + current());
      out.push(...[...document.querySelectorAll('#funcForm\\:table tbody tr')].map((r) => [...r.cells].map((c) => c.innerText.replace(/[\s\u3000]+/g, ' ').trim())));
    }
    return out.filter((r) => r.length > 2 && /^G/.test(r[1]));   // G=学部（D・M は大学院）
  };
  const code = (r) => r[1].split(' ')[0];
  const all = await search(null); const g = {};
  for (const n of ['1', '2', '3', '4']) (await search(n)).forEach((r) => (g[code(r)] ??= []).push(n));
  const rows = all.map((r) => [code(r), r[1].slice(code(r).length + 1), r[2], r[0], r[3], r[4], r[5], (g[code(r)] || []).join(',')].join('\t'));
  const text = '# source=https://portal.uprx.ce.nihon-u.ac.jp/ (一般公開のシラバス照会) ; cols=code,name,teacher,slot,kubun,term,credits,grades ; fetched='
    + new Date().toISOString() + '\n' + rows.join('\n') + '\n';
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = 'repezen_eng_' + YEAR + '.txt'; a.click(); console.log(rows.length + '件を保存しました');
})();
