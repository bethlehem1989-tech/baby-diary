'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const WEEK = '日一二三四五六';
  const LEVEL = {normal: '✓ 正常', elevated: '稍高一点', high: '▲ 偏高', low: '▼ 偏低', urgent: '‼ 很高'};
  let pendingId = null, oldest = '', babyLoaded = false;

  async function api(path, opts = {}) {
    const r = await fetch('/api/elder/' + path, {cache: 'no-store', credentials: 'same-origin', ...opts});
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== 'login') { showLogin(); throw Error('请重新登录'); }
    if (!r.ok) throw Error(data.error || '网络不好，请再试一次');
    return data;
  }
  const post = (path, body) => api(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const busy = (on, text) => { $('#busy').hidden = !on; if (text) $('#busy-text').textContent = text; };
  const dayLabel = dk => { const d = new Date(dk + 'T12:00:00+08:00'); return `${d.getMonth() + 1} 月 ${d.getDate()} 日 星期${WEEK[d.getDay()]}`; };

  function showLogin() { window.speechSynthesis?.cancel(); babyLoaded = false; oldest = ''; $('#days').innerHTML = ''; $('#daily-text').textContent = '先记下今天的情况，再点下面的按钮。'; $('#advice-consent').checked = false; $('#app').hidden = true; $('#login').hidden = false; setTimeout(() => $('#code').focus(), 50); }
  function showApp() { $('#login').hidden = true; $('#app').hidden = false; loadMe(); }

  $('#login-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    $('#login-err').textContent = '';
    try { await post('login', {code: $('#code').value.trim()}); $('#code').value = ''; showApp(); }
    catch (e) { $('#login-err').textContent = e.message; }
  });
  $('#logout').addEventListener('click', async () => {
    if (!confirm('退出后要重新输入登录码，确定退出吗？')) return;
    await post('logout', {}).catch(() => {}); showLogin();
  });


  function showResult(text, img, canReply) {
    $('#result').hidden = false;
    $('#result-text').textContent = text;
    const im = $('#result-img');
    if (img) { im.src = img; im.hidden = false; } else if (img === null) { im.hidden = true; im.removeAttribute('src'); }
    $('#reply').hidden = !canReply;
    $('#result').scrollIntoView({behavior: 'smooth', block: 'start'});
  }
  const isSoon = (slot, now) => { const m = s => +s.slice(0, 2) * 60 + +s.slice(3); return m(slot) - m(now) <= 30; };

  async function loadMe() {
    let d;
    try { d = await api('me'); } catch (e) { $('#today').textContent = e.message; return; }
    const now = new Date(), hhmm = now.toLocaleTimeString('en-GB', {timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit'});
    const h = +hhmm.slice(0, 2);
    $('#hello').textContent = (h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好') + '，' + d.name;
    $('#today').textContent = dayLabel(d.date);
    $('#meds-card').hidden = !d.meds.length;
    $('#meds').innerHTML = d.meds.map(m => `<div class="med"><div class="name">${m.slot ? m.slot + ' ' : ''}${esc(m.name)}<small>${esc(m.dose || '')}${m.slot ? '' : ' · ' + esc(m.schedule || '')}</small></div>${
      m.taken ? '<span class="done">✓ 吃过了</span>'
        : m.slot && m.slot > hhmm && !isSoon(m.slot, hhmm) ? '<span class="later">还没到点</span>'
        : `<button data-med="${esc(m.medicationId)}" data-slot="${esc(m.slot)}">吃了</button>`}</div>`).join('');
    $('#kcal').textContent = d.kcal;
    $('#kcal-target').textContent = d.kcalTarget ? `/ ${d.kcalTarget} 千卡` : '千卡';
    $('.meter').hidden = !d.kcalTarget;
    $('#kcal-bar').style.width = (d.kcalTarget ? Math.min(100, d.kcal / d.kcalTarget * 100) : 0) + '%';
    $('.meter').classList.toggle('over', !!d.kcalTarget && d.kcal > d.kcalTarget);
    $('#meals').innerHTML = d.meals.length ? d.meals.map(m => `<div class="meal">${m.photo ? `<img src="${esc(m.photo)}" alt="" loading="lazy">` : '<span class="noimg">🍚</span>'}
      <div>${esc(m.description)}<small>${m.time} ${esc(m.mealType || '')}${m.kcal != null ? ' · ' + m.kcal + ' 千卡' : ''}${m.salt ? `<span class="salt ${esc(m.salt)}">${esc(m.salt)}盐</span>` : ''}</small></div></div>`).join('')
      : '<p class="empty">今天还没记。吃饭前拍一张就行～</p>';
    $('#bp').innerHTML = d.bp.length ? d.bp.slice(0, 5).map(b => `<div class="bp"><div><b>${b.systolic} / ${b.diastolic}</b><small>${+b.date.slice(5, 7)}月${+b.date.slice(8)}日 ${b.time}${b.pulse ? ' · 心率 ' + b.pulse : ''}</small></div><span class="tag ${b.level}">${LEVEL[b.level] || ''}</span></div>`).join('')
      : '<p class="empty">还没有记录。点上面的「记血压」。</p>';
    $('#weight-card').hidden = !d.weight;
    if (d.weight) {
      const diff = +(d.weight.latest - d.weight.first).toFixed(1);
      $('#weight').innerHTML = `<b>${d.weight.latest}</b> 公斤<p>${diff < 0 ? `比开始轻了 ${-diff} 公斤` : diff > 0 ? `比开始重了 ${diff} 公斤` : '和开始一样'}${d.weight.target ? `<br>目标 ${d.weight.target} 公斤` : ''}</p>`;
    }
  }

  async function shrink(file) {
    try {
      const bmp = await createImageBitmap(file, {imageOrientation: 'from-image'});
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const cv = Object.assign(document.createElement('canvas'), {width: Math.round(bmp.width * k), height: Math.round(bmp.height * k)});
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      return await new Promise(res => cv.toBlob(b => res(b || file), 'image/jpeg', 0.85));
    } catch { return file; }
  }
  async function mealStep(run, img) {
    busy(true, '小管家正在看饭菜…\n大约 10–30 秒');
    try {
      const r = await run();
      pendingId = r.pendingId || null;
      showResult(r.reply, img, !!pendingId);
      loadMe();
    } catch (e) { showResult(e.message, img, false); }
    finally { busy(false); }
  }
  document.querySelector('input[data-kind=meal]').addEventListener('change', async ev => {
    const file = ev.target.files[0]; ev.target.value = '';
    if (!file) return;
    if (!confirm('将这张饭菜照片发送给 AI 服务商估算热量并记录，是否继续？')) return;
    const blob = await shrink(file);
    await mealStep(() => api('meal-photo', {method: 'POST', body: blob, headers: {'Content-Type': blob.type || 'image/jpeg'}}), URL.createObjectURL(blob));
  });
  $('#reply').addEventListener('submit', async ev => {
    ev.preventDefault();
    const text = $('#reply-text').value.trim();
    if (!text || !pendingId) return;
    $('#reply-text').value = '';
    await mealStep(() => post('meal-reply', {pendingId, text}), undefined);
  });
  $('#result-close').addEventListener('click', () => { $('#result').hidden = true; window.scrollTo({top: 0, behavior: 'smooth'}); });

  $('#bp-btn').addEventListener('click', () => { $('#bp-form').reset(); $('#bp-dialog').showModal(); });
  $('#bp-cancel').addEventListener('click', () => $('#bp-dialog').close());
  $('#bp-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(ev.target).entries());
    try {
      const r = await post('bp', body);
      $('#bp-dialog').close();
      showResult(`记好了：${body.systolic} / ${body.diastolic}\n${r.message}`, null, false);
      loadMe();
    } catch (e) { alert(e.message); }
  });
  $('#meds').addEventListener('click', async ev => {
    const b = ev.target.closest('button[data-med]'); if (!b) return;
    b.disabled = true; b.textContent = '记下了';
    try { await post('dose', {medicationId: b.dataset.med, slot: b.dataset.slot}); } catch (e) { alert(e.message); }
    loadMe();
  });


  function goalsHtml(g) {
    const one = (x, who) => x ? `<div class="goal"><h3>${who}${x.title ? ' · ' + esc(x.title) : ''}的目标</h3><ul>${x.items.map(i => `<li>${esc(i.text)}</li>`).join('')}</ul></div>` : '';
    return one(g.big, '大宝') + one(g.small, '二宝');
  }
  function dayHtml(d) {
    const media = d.records.map((r, i) => `<button type="button" class="${r.kind === 'video' ? 'vid' : ''}" data-media="${esc(r.media)}" data-kind="${r.kind}" data-cap="${esc([r.time, r.note].filter(Boolean).join(' '))}">${r.thumb || r.kind === 'photo' ? `<img src="${esc(r.thumb || r.media)}" alt="" loading="lazy">` : ''}</button>`).join('');
    const s = d.summary, c = d.coach;
    return `<section class="card day"><h2>${dayLabel(d.dateKey)}<small>${d.records.length ? d.records.length + ' 个照片视频' : ''}</small></h2>
      ${media ? `<div class="grid">${media}</div>` : ''}
      ${s && s.prose ? `<p class="prose clip">${esc(s.prose)}</p><button class="expand" type="button">展开全文</button>` : ''}
      ${c && (c.praise || c.tips.length) ? `<div class="coach">${c.praise ? `<p>👍 ${esc(c.praise)}</p>` : ''}${c.tips.map(t => `<p>· ${esc(t)}</p>`).join('')}</div>` : ''}
    </section>`;
  }
  async function loadBaby(more) {
    try {
      const r = await api('baby' + (more && oldest ? '?before=' + oldest : ''));
      if (!more) {
        $('#days').innerHTML = '';
        $('#goals').hidden = !(r.goals && (r.goals.big || r.goals.small));
        if (r.goals) $('#goals').innerHTML = goalsHtml(r.goals);
      }
      $('#days').insertAdjacentHTML('beforeend', r.days.map(dayHtml).join(''));
      if (r.days.length) oldest = r.days.at(-1).dateKey;
      $('#more').hidden = r.days.length < 5;
      $('#baby-empty').hidden = !!$('#days').children.length;
      babyLoaded = true;
    } catch (e) { $('#days').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
  }
  $('#more').addEventListener('click', () => loadBaby(true));
  $('#days').addEventListener('click', ev => {
    const ex = ev.target.closest('.expand');
    if (ex) { const p = ex.previousElementSibling; p.classList.toggle('clip'); ex.textContent = p.classList.contains('clip') ? '展开全文' : '收起'; return; }
    const b = ev.target.closest('button[data-media]'); if (!b) return;
    $('#viewer-body').innerHTML = b.dataset.kind === 'video'
      ? `<video src="${esc(b.dataset.media)}" controls autoplay playsinline></video><p>${esc(b.dataset.cap)}</p>`
      : `<img src="${esc(b.dataset.media)}" alt=""><p>${esc(b.dataset.cap)}</p>`;
    $('#viewer').showModal();
  });
  $('#viewer').addEventListener('close', () => { $('#viewer-body').innerHTML = ''; });

  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    $('#tab-health').hidden = t !== 'health'; $('#tab-baby').hidden = t !== 'baby';
    if (t === 'baby' && !babyLoaded) loadBaby(false);
    window.scrollTo({top: 0});
  }));


  document.querySelectorAll('[data-speak]').forEach(button => button.addEventListener('click', () => {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) { $('#speech-status').textContent = '这个浏览器暂不支持朗读，请家人帮忙换一个支持中文语音的浏览器。'; return; }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance($('#' + button.dataset.speak).textContent);
    utterance.lang = 'zh-CN'; utterance.rate = 0.85;
    const voice = synth.getVoices().find(v => /^zh[-_]CN/i.test(v.lang)) || synth.getVoices().find(v => /^zh/i.test(v.lang));
    if (voice) utterance.voice = voice;
    utterance.onend = () => { $('#speech-stop').hidden = true; $('#speech-status').textContent = ''; };
    utterance.onerror = e => { $('#speech-stop').hidden = true; if (!['interrupted', 'canceled'].includes(e.error)) $('#speech-status').textContent = '朗读没有成功，请检查手机音量和中文语音设置。'; };
    $('#speech-status').textContent = '正在朗读'; $('#speech-stop').hidden = false; synth.speak(utterance);
  }));
  $('#speech-stop').addEventListener('click', () => { window.speechSynthesis?.cancel(); $('#speech-stop').hidden = true; $('#speech-status').textContent = ''; });
  $('#daily-btn').addEventListener('click', async () => {
    if (!$('#advice-consent').checked) { $('#daily-text').textContent = '请先勾选同意，再生成建议。'; return; }
    $('#daily-btn').disabled = true; $('#daily-text').textContent = '正在整理今天的记录，请稍等…';
    try { const r = await post('daily-advice', { consent: true }); $('#daily-text').textContent = r.text; }
    catch (e) { $('#daily-text').textContent = e.message; }
    finally { $('#daily-btn').disabled = false; }
  });
  let installPrompt;
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#install-help').hidden = installed();
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('#install-btn').hidden = false; });
  $('#install-btn').addEventListener('click', async () => { if (!installPrompt) return; await installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; $('#install-btn').hidden = true; });
  window.addEventListener('appinstalled', () => { $('#install-help').hidden = true; });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) loadMe(); });
  api('session').then(s => s.authed ? showApp() : showLogin()).catch(showLogin);
})();
