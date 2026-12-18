// 文理学部（公式シラバス）から1年度分を取り出して repezen_chs_<年度>.txt を保存する
// 使い方: Chrome で https://syllabus.chs.nihon-u.ac.jp/bunri.html（その年度の文理学部ページ）を開き、F12 → Console に貼り付けて Enter
// ※ 文理学部の公開シラバスには曜日・時限・教室が載っていない（取り込んでも「時限未確認」になる）
(async () => {
  const YEAR = '2026';
  const lists = [...document.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent.trim()]).filter(([h]) => /^op\/list/.test(h || ''));
  const seen = new Map();
  for (const [href, cat] of lists) {
    const d = new DOMParser().parseFromString(await (await fetch(href)).text(), 'text/html');
    for (const tr of d.querySelectorAll('tr')) {
      const a = tr.querySelector('a[href*="syllabus"]'); if (!a) continue;
      const td = [...tr.querySelectorAll('td')].map((x) => x.innerText.replace(/\s+/g, ' ').trim());
      const url = new URL(a.getAttribute('href'), new URL(href, location.href)).href;
      if (!seen.has(url)) seen.set(url, { url, name: td[0], teacher: td[1], credits: td[2], term: td[3], cats: [] });
      seen.get(url).cats.push(cat);
    }
  }
  const items = [...seen.values()]; const q = items.slice(); let done = 0;
  const worker = async () => { while (q.length) { const it = q.shift(); try {
    const d = new DOMParser().parseFromString(await (await fetch(it.url)).text(), 'text/html');
    const c = [...d.querySelectorAll('th,td')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()); const g = (k) => { const i = c.indexOf(k); return i >= 0 ? c[i + 1] : ''; };
    Object.assign(it, { grade: g('配当年次'), group: g('科目群'), kubun: g('開講区分'), form: g('授業形態'), req: g('履修区分') }); done++;
    if (done % 200 === 0) console.log(done, '/', items.length);
  } catch (e) { console.warn(it.url, e); } } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const c = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const txt = `# source=${location.href} (${YEAR}) ; cols=url,name,teacher,credits,term,grade,group,kubun,form,req,cats ; fetched=${new Date().toISOString()}\n` +
    items.map((r) => [r.url, r.name, r.teacher, r.credits, r.term, r.grade, r.group, r.kubun, r.form, r.req, r.cats.join('|')].map(c).join('\t')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' })); a.download = `repezen_chs_${YEAR}.txt`; document.body.appendChild(a); a.click();
  console.log('保存しました', items.length, '件');
})();
