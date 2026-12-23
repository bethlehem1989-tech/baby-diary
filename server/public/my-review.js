
(() => {
  const root = document.getElementById('myReview');
  if (!root) return;
  let data = null, busy = false, open = null, dirty = false;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthCN = m => Number(String(m).slice(5)) + ' 月';
  const dayCN = d => Number(d.slice(5, 7)) + ' 月 ' + Number(d.slice(8)) + ' 号';
  const PHASE = { self: '待自评', sent: '待你核对', disputed: '已反馈疑问', confirmed: '已确认', paid: '已发放' };
  async function api(path, body) {
    const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || '没有保存成功，请稍后再试'); e.status = r.status; throw e; }
    return j;
  }
  async function load() {
    try { data = await api('/api/payroll/mine'); }
    catch (e) { data = null; root.hidden = true; banner(); return; }
    root.hidden = !data.cycles.length;
    const first = data.cycles.find(c => needsAction(c)) || data.cycles[0];
    if (open === null && first) open = first.month;
    render(); banner();
  }
  const needsAction = c => (c.phase === 'self' && !c.self) || c.phase === 'sent';

  function banner() {
    let el = document.getElementById('myReviewBanner');
    const c = data && data.cycles.find(needsAction);
    if (!c) { el?.remove(); return; }
    if (!el) {
      el = document.createElement('button');
      el.id = 'myReviewBanner'; el.type = 'button'; el.className = 'mr-banner';
      el.onclick = () => { open = c.month; render(); document.querySelector('#tabbar [data-tab=mine]')?.click(); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      document.getElementById('dailyCare')?.before(el);
    }
    el.innerHTML = c.phase === 'self' ? `📝 ${monthCN(c.month)}绩效自评，${dayCN(c.timeline.selfDeadline)}前完成 <span>去填 ›</span>` : `📋 ${monthCN(c.month)}绩效结果已出，请核对 <span>去看 ›</span>`;
  }
  function bucketRows(buckets, self) {
    return '<div class="mr-buckets">' + buckets.map(b => `<div><span>${esc(b.name)}${b.shared ? '<i>两人共有</i>' : ''}</span><b>${b.final}<small>/${b.weight}</small></b>${self ? `<em>自评 ${self.scores[b.id] ?? '—'}</em>` : ''}</div>`).join('') + '</div>';
  }
  function itemRows(items) {
    return '<details class="mr-items"><summary>看每一项和依据</summary>' + items.map(it => `<div class="mr-item"><div><strong>${esc(it.name)}</strong><small>${esc(it.basis || it.desc)}</small></div><b>${it.final}/${it.max}</b></div>`).join('') + '</details>';
  }
  function selfForm(c) {
    const s = c.self, init = c.initial;
    return '<form class="mr-self" data-month="' + c.month + '"><h4>我的自评</h4><p class="mr-hint">每一项给自己打个分，再说说这个月最得意的事。' + dayCN(c.timeline.selfDeadline) + '前可以随时改。</p>' +
      data.buckets.map(b => {
        const v = s ? s.scores[b.id] : (init ? init.buckets.find(x => x.id === b.id).final : Math.round(b.weight * 0.85));
        return `<label class="mr-range"><span>${esc(b.name)}<small>${esc(b.desc)}</small></span><input type="range" min="0" max="${b.weight}" value="${v}" data-bucket="${b.id}" aria-label="${esc(b.name)}自评"><b><output>${v}</output>/${b.weight}</b></label>`;
      }).join('') +
      `<label class="mr-label">这个月最得意的 1–3 件事</label><textarea class="care-input" name="highlights" maxlength="1000" placeholder="比如：带大宝坚持把拼图拼完了…">${esc(s?.highlights)}</textarea>` +
      `<label class="mr-label">下个月想做得更好的一件事（选填）</label><textarea class="care-input" name="improve" maxlength="1000">${esc(s?.improve)}</textarea>` +
      `<label class="mr-label">想跟家长说的（选填）</label><textarea class="care-input" name="note" maxlength="1000">${esc(s?.note)}</textarea>` +
      `<button type="submit" class="mr-primary">${s ? '更新自评' : '提交自评'}</button>${s ? '<p class="mr-hint">已提交 ✓ 自评总分 ' + s.total + '</p>' : ''}</form>`;
  }
  function slipBlock(c) {
    const sl = c.slip;
    let html = `<div class="mr-score"><div><small>总分</small><b>${sl.total}</b></div><div><small>等级</small><b class="mr-g-${esc(sl.grade)}">${esc(sl.grade)}</b><em>${esc(sl.gradeLabel)}</em></div><div><small>系数</small><b>${Number(sl.coef).toFixed(1)}</b></div></div>` +
      bucketRows(sl.buckets, c.self) + itemRows(sl.items) +
      (sl.toStaff ? `<div class="mr-msg"><small>爸爸想跟你说</small>${esc(sl.toStaff)}</div>` : '');
    if (c.paid) return html + '<p class="mr-done">本月已发放 ✓</p>';
    if (c.confirm?.status === 'confirmed') return html + '<p class="mr-done">你已确认无误 ✓</p>';
    if (c.confirm?.status === 'disputed') html += `<p class="mr-hint">你已反馈：${esc(c.confirm.note)}<br>爸爸看过后会回复你；如果调整了，会重新发给你核对。</p>`;
    return html + `<div class="mr-actions" data-month="${c.month}"><button type="button" class="mr-primary" data-act="confirm">确认无误</button><button type="button" data-act="ask">有疑问</button></div>` +
      `<div class="mr-ask" hidden data-month="${c.month}"><textarea class="care-input" maxlength="1000" placeholder="哪一项有疑问？写一句给家长"></textarea><button type="button" class="mr-primary" data-act="dispute">发给家长</button></div>`;
  }
  function render() {
    if (!data) return;
    root.innerHTML = '<div class="h-block"><span class="h-bar" style="background:#397361"></span><h2>月度绩效</h2><span class="h-side">' + esc(data.name) + ' · ' + esc(data.dutyName) + '</span></div>' +
      '<p class="mr-hint mr-intro">创造性健康成长 40 · ' + esc(data.buckets[1].name) + ' 20 · 和睦关系 30 · 配合度 10。每月 1 号出系统初评，5 号前自评，9 号发结果核对。</p>' +
      data.cycles.map(c => `<details class="mr-cycle" data-month="${c.month}"${open === c.month ? ' open' : ''}><summary><strong>${monthCN(c.month)}</strong><span class="mr-phase mr-${c.phase}">${PHASE[c.phase]}</span></summary>` +
        (c.slip ? slipBlock(c) : (c.initial ? '<h4>系统初评 ' + c.initial.total + ' 分</h4>' + bucketRows(c.initial.buckets) + itemRows(c.initial.items) : '') + selfForm(c)) +
        '</details>').join('') + '<div id="mrNotice" class="care-notice" role="status" hidden></div>';
    bind();
  }
  function notice(msg, error) { const n = root.querySelector('#mrNotice'); if (!n) return; n.textContent = msg; n.hidden = !msg; n.classList.toggle('error', !!error); }
  function bind() {
    root.querySelectorAll('.mr-self, .mr-ask').forEach(f => f.addEventListener('input', () => { dirty = true; }));
    root.querySelectorAll('.mr-cycle').forEach(d => d.addEventListener('toggle', () => { if (d.open) open = d.dataset.month; }));
    root.querySelectorAll('.mr-range input').forEach(inp => inp.addEventListener('input', () => { inp.parentElement.querySelector('output').textContent = inp.value; }));
    root.querySelectorAll('.mr-self').forEach(f => f.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      const scores = {}; f.querySelectorAll('[data-bucket]').forEach(i => { scores[i.dataset.bucket] = Number(i.value); });
      await act(() => api('/api/payroll/self', { month: f.dataset.month, scores, highlights: f.highlights.value, improve: f.improve.value, note: f.note.value }), '自评已提交 ✓');
    }));
    root.querySelectorAll('.mr-actions button').forEach(b => b.addEventListener('click', async () => {
      const month = b.parentElement.dataset.month;
      if (b.dataset.act === 'ask') { const box = root.querySelector('.mr-ask[data-month="' + month + '"]'); box.hidden = false; box.querySelector('textarea').focus(); return; }
      await act(() => api('/api/payroll/confirm', { month, action: 'confirm' }), '已确认，谢谢 ✓');
    }));
    root.querySelectorAll('.mr-ask button').forEach(b => b.addEventListener('click', async () => {
      const box = b.parentElement, note = box.querySelector('textarea').value.trim();
      if (!note) return notice('请写一句哪里有疑问', true);
      await act(() => api('/api/payroll/confirm', { month: box.dataset.month, action: 'dispute', note }), '已发给家长 ✓');
    }));
  }
  async function act(fn, ok) {
    busy = true; root.querySelectorAll('button').forEach(b => b.disabled = true);
    try { data = await fn(); dirty = false; render(); banner(); notice(ok); }
    catch (e) { notice(e.message, true); root.querySelectorAll('button').forEach(b => b.disabled = false); }
    finally { busy = false; }
  }
  load();
  if (new URLSearchParams(location.search).has('review')) setTimeout(() => { document.querySelector('#tabbar [data-tab=mine]')?.click(); root.scrollIntoView({ block: 'start' }); }, 400);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy && !dirty) load(); });
})();
