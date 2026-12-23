
(() => {
  const states = new WeakMap();
  const colors = ['#248768','#4263d7','#cb7b16','#aa4dab','#d15055','#168eac','#7560c0','#71882d','#9c6347','#d26997','#527987','#767676'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = cents => '¥' + (Number(cents || 0) / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const color = (data, category) => colors[Math.max(0, data.categories.indexOf(category)) % colors.length];
  const empty = text => `<div class="wa-empty">${esc(text)}</div>`;
  function overview(wallet) {
    return `<div class="wa-balances">${(wallet.wallets || []).map(w => `<div class="wa-balance"><span>${esc(w.walletName)} · 余额</span><strong>${money(w.balanceCents)}</strong>${w.low ? '<small>余额低于提醒线</small>' : ''}</div>`).join('')}<div class="wa-balance wa-total"><span>本月全家总支出</span><strong>${money(wallet.spentThisMonthCents)}</strong><small>截至当前 · ${esc(wallet.analytics?.currentMonth || '')}</small></div></div>`;
  }
  function lineChart(rows, series, title) {
    if (!series.length) return empty('这段时间暂无支出记录');
    const width = Math.max(560, rows.length * 66 + 78), height = 250;
    const left = 68, top = 22, bottom = 204, right = width - 22;
    const max = Math.max(100, ...rows.flatMap(row => series.map(s => s.value(row))));
    const step = Math.pow(10, Math.floor(Math.log10(max)) - 1);
    const ceiling = Math.ceil(max / step) * step;
    const x = i => rows.length === 1 ? (left + right) / 2 : left + i * (right - left) / (rows.length - 1);
    const y = value => bottom - value / ceiling * (bottom - top);
    let svg = `<svg viewBox="0 0 ${width} ${height}" style="min-width:${width}px" role="img" aria-label="${esc(title)}，横轴月份，纵轴支出金额（元）。下方可展开查看数据。"><text x="8" y="13" class="wa-axis">金额（元）</text>`;
    let axis = '<text x="8" y="13" class="wa-axis">金额（元）</text>';
    for (let i = 0; i <= 4; i++) {
      const value = ceiling * i / 4, yy = y(value);
      axis += `<text x="${left - 9}" y="${yy + 4}" text-anchor="end" class="wa-axis">${(value / 100).toLocaleString('zh-CN', {maximumFractionDigits: 2})}</text>`;
      svg += `<line x1="${left}" y1="${yy}" x2="${right}" y2="${yy}" stroke="#e7ece9"/><text x="${left - 9}" y="${yy + 4}" text-anchor="end" class="wa-axis">${(value / 100).toLocaleString('zh-CN', {maximumFractionDigits: 2})}</text>`;
    }
    svg += rows.map((row, i) => `<text x="${x(i)}" y="229" text-anchor="middle" class="wa-axis">${esc(row.month)}</text>`).join('');
    for (const s of series) {
      svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" points="${rows.map((r, i) => `${x(i)},${y(s.value(r))}`).join(' ')}"/>`;
      svg += rows.map((row, i) => `<circle cx="${x(i)}" cy="${y(s.value(row))}" r="4" fill="${s.color}" tabindex="0"><title>${esc(row.month)} · ${esc(s.name)}：${money(s.value(row))}</title></circle>`).join('');
    }
    return `<div class="wa-chart-shell"><div class="wa-scroll wa-chart" tabindex="0" aria-label="${esc(title)}，可左右滑动">${svg}</svg></div><svg class="wa-yaxis" viewBox="0 0 ${left} ${height}" aria-hidden="true">${axis}</svg></div><details class="wa-data"><summary>查看每月金额</summary><div class="wa-scroll"><table><caption>${esc(title)}数据（元）</caption><thead><tr><th>月份</th>${series.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr><th>${esc(row.month)}</th>${series.map(s => `<td>${money(s.value(row))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  }
  function pie(data, row) {
    const parts = data.categories.map(category => ({category, cents: row.categories[category] || 0})).filter(p => p.cents > 0).sort((a,b) => b.cents - a.cents);
    if (!row.totalCents) return empty('这个月暂无支出记录');
    let angle = -Math.PI / 2;
    const slices = parts.map(p => {
      const next = angle + p.cents / row.totalCents * Math.PI * 2;
      const x1 = 100 + Math.cos(angle)*90, y1 = 100 + Math.sin(angle)*90;
      const x2 = 100 + Math.cos(next)*90, y2 = 100 + Math.sin(next)*90;
      const tip = `<title>${esc(p.category)}：${money(p.cents)}，${(p.cents / row.totalCents * 100).toFixed(1)}%</title>`;
      const shape = parts.length === 1 ? `<circle cx="100" cy="100" r="90" fill="${color(data,p.category)}">${tip}</circle>` : `<path d="M 100 100 L ${x1} ${y1} A 90 90 0 ${next-angle>Math.PI?1:0} 1 ${x2} ${y2} Z" fill="${color(data,p.category)}" stroke="white" stroke-width="2">${tip}</path>`;
      angle = next; return shape;
    }).join('');
    return `<p class="wa-month-total">${esc(row.month)} 合计 <strong>${money(row.totalCents)}</strong></p><div class="wa-pie-layout"><svg class="wa-pie" viewBox="0 0 200 200" role="img" aria-label="${esc(row.month)}支出分类饼图">${slices}</svg><ul class="wa-breakdown">${parts.map(p => `<li><span><i style="background:${color(data,p.category)}"></i>${esc(p.category)}</span><b>${money(p.cents)}</b><small>${(p.cents/row.totalCents*100).toFixed(1)}%</small></li>`).join('')}</ul></div>`;
  }
  function mount(root, wallet) {
    if (!root || !wallet?.analytics) return;
    const data = wallet.analytics;
    const state = states.get(root) || { range: '12', month: data.currentMonth, hidden: new Set() };
    const showLatest = () => root.querySelectorAll('.wa-chart').forEach(chart => {
      chart.scrollLeft = chart.scrollWidth;
      const svg = chart.querySelector('svg'), axis = chart.parentElement.querySelector('.wa-yaxis');
      const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      axis.style.width = (68 * scale) + 'px';
      axis.style.height = (250 * scale) + 'px';
    });
    if (!states.has(root) && window.ResizeObserver) {
      state.observer = new ResizeObserver(showLatest);
      state.observer.observe(root);
    }
    states.set(root, state);
    function render() {
      const rows = state.range === 'all' ? data.months : data.months.slice(-Number(state.range));
      const selected = data.months.find(m => m.month === state.month) || data.months.at(-1);
      const active = data.categories.filter(c => rows.some(row => row.categories[c] > 0));
      const series = active.filter(c => !state.hidden.has(c)).map(c => ({ name: c, color: color(data,c), value: row => row.categories[c] || 0 }));
      root.classList.add('wa');
      root.innerHTML = `${overview(wallet)}<div class="wa-note">全家共同查看 · 按支付日期统计支出，充值和退款不计入；退款另列在明细中，余额包含退款。本月尚未结束。</div>
        <section class="wa-panel"><div class="wa-heading"><h3>每月总支出</h3><label>趋势范围 <select data-wa-range aria-label="趋势范围"><option value="6">近 6 个月</option><option value="12">近 12 个月</option><option value="all">全部月份</option></select></label></div><p class="wa-hint">横轴为月份，纵轴为金额；没有支出的月份显示为 0。左右滑动查看。</p>${lineChart(rows,[{name:'总支出', color:'#248768', value:row=>row.totalCents}],'每月总支出')}</section>
        <section class="wa-panel"><div class="wa-heading"><h3>支出分类构成</h3><label>月份 <select data-wa-month aria-label="支出构成月份">${[...data.months].reverse().map(row => `<option value="${esc(row.month)}">${esc(row.month)}</option>`).join('')}</select></label></div>${pie(data,selected)}</section>
        <section class="wa-panel"><div class="wa-heading"><h3>各分类每月趋势</h3><span class="wa-hint">与总支出使用同一时间范围</span></div><p class="wa-hint">每种颜色代表一个分类，点击分类可显示或隐藏。</p><div class="wa-legend">${active.map(c => `<button type="button" data-wa-category="${esc(c)}" aria-pressed="${!state.hidden.has(c)}"><i style="background:${color(data,c)}"></i>${esc(c)}</button>`).join('')}</div>${series.length ? lineChart(rows,series,'各分类每月支出') : empty(active.length ? '请选择至少一个分类查看趋势' : '这段时间暂无分类支出')}</section>`;
      requestAnimationFrame(showLatest);
      const range = root.querySelector('[data-wa-range]'); range.value = state.range;
      range.onchange = () => { state.range = range.value; render(); };
      const month = root.querySelector('[data-wa-month]'); month.value = selected.month;
      month.onchange = () => { state.month = month.value; render(); };
      root.querySelectorAll('[data-wa-category]').forEach(button => button.onclick = () => {
        const c = button.dataset.waCategory;
        if (state.hidden.has(c)) state.hidden.delete(c); else state.hidden.add(c);
        render();
      });
    }
    render();
  }
  window.WalletCharts = { mount, overview };
})();
