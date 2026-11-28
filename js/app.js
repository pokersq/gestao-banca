/* =========================================================
   app.js — interface
   ========================================================= */
function startApp() {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  /* ---------- Formatação ---------- */
  const eur = (v) => (v ?? 0).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });
  const signed = (v) => (v > 0 ? '+' : '') + eur(v);
  const pct = (v, d = 1) => (v * 100).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const monthName = (key, short = false) => {
    const [y, m] = key.split('-');
    const n = MONTHS[+m - 1];
    return short ? n.slice(0, 3) + ' ' + y.slice(2) : `${n} ${y}`;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const badge = (s) => `<span class="badge ${s}">${Bank.STATUS_LABEL[s]}</span>`;

  /** Texto normalizado para pesquisa: sem acentos, sem maiúsculas (ex.: "Bodø/Glimt" → "bodo/glimt"). */
  const SPECIAL = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ı: 'i', ð: 'd', þ: 'th' };
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[øæœßłđıðþ]/g, (c) => SPECIAL[c]);
  /** Todas as palavras da pesquisa têm de aparecer no texto (por qualquer ordem). */
  const matches = (text, query) => { const t = norm(text); return norm(query).split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };

  let S = Store.load(window.REMOTE);

  /* ---------- Toast & modal ---------- */
  let toastTimer;
  /** Aviso no fundo do ecrã. action = { label, fn } acrescenta um botão (ex.: Desfazer). */
  function toast(msg, type = 'ok', action = null) {
    const t = $('#toast');
    t.textContent = msg;
    if (action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-action';
      b.textContent = action.label;
      b.onclick = () => { clearTimeout(toastTimer); t.classList.remove('show'); action.fn(); };
      t.appendChild(b);
    }
    t.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), action ? 7000 : 2600);
  }

  function confirmDialog(title, text, yesLabel = 'Confirmar') {
    return new Promise((resolve) => {
      $('#modalTitle').textContent = title;
      $('#modalText').textContent = text;
      $('#modalYes').textContent = yesLabel;
      $('#modal').hidden = false;
      const done = (v) => { $('#modal').hidden = true; $('#modalYes').onclick = $('#modalNo').onclick = null; resolve(v); };
      $('#modalYes').onclick = () => done(true);
      $('#modalNo').onclick = () => done(false);
    });
  }

  /* ---------- Navegação ---------- */
  let currentView = 'dashboard';
  function go(view) {
    currentView = view;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    if (view === 'new' && !$('#betId').value) resetForm();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    history.replaceState(null, '', `#${view}`);
  }
  $$('.nav-item').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) { if (g.dataset.goto === 'new') resetForm(); go(g.dataset.goto); }
  });

  /* ---------- Render geral ---------- */
  /** No primeiro uso de cada mês, fixa a stake desse mês (não muda com pendentes do mês anterior). */
  function freezeStake() {
    const rows = Bank.monthly(S.bets, S.settings, mv());
    const cur = rows[rows.length - 1];
    if (cur.frozen) return;
    Store.setSettings({ frozenStakes: { ...(S.settings.frozenStakes || {}), [cur.key]: cur.stake } });
  }

  /** Depósitos e levantamentos registados. */
  const mv = () => S.moves || [];

  function render() {
    freezeStake();
    const rows = Bank.monthly(S.bets, S.settings, mv());
    const cur = rows[rows.length - 1];
    const sum = Bank.summary(S.bets);
    const capital = Bank.round2(S.settings.initialBank + Bank.movesTotal(mv()).net); // dinheiro posto na banca
    const bank = Bank.round2(capital + sum.profit);

    $('#sideBank').textContent = eur(bank);
    $('#sideBank').className = bank >= capital ? 'pos' : 'neg';
    $('#sideStake').textContent = eur(cur.stake);
    const pb = $('#pendingBadge');
    pb.hidden = !sum.pendingCount;
    pb.textContent = sum.pendingCount;

    ({
      dashboard: () => renderDashboard(rows, sum, bank),
      bets: renderBets,
      new: updatePreview,
      pending: renderPending,
      stats: renderStats,
      monthly: () => renderMonthly(rows),
      settings: renderSettings
    })[currentView]();
  }

  /* ---------- Dashboard ---------- */
  function renderDashboard(rows, sum, bank) {
    const cur = rows[rows.length - 1];
    renderReportBanner(rows);
    const st = Bank.streaks(S.bets);
    const mt = Bank.movesTotal(mv());
    const capital = S.settings.initialBank + mt.net;
    const growth = capital ? sum.profit / capital : 0;
    const bankSub = mt.deposits || mt.withdrawals
      ? `Lucro ${signed(sum.profit)} · ${[mt.deposits && `+${eur(mt.deposits)} depositados`, mt.withdrawals && `−${eur(mt.withdrawals)} levantados`].filter(Boolean).join(' · ')}`
      : `${signed(sum.profit)} (${pct(growth)}) desde o início`;
    const units = Bank.unitsProfit(S.bets, rows);
    const curUnits = cur.stake ? cur.profit / cur.stake : 0;
    const dd = Bank.drawdown(S.bets, S.settings, mv());
    const seq = st.curType ? ` · seq. ${st.cur}${st.curType === 'W' ? 'G' : 'P'}` : '';
    const kpis = [
      { label: 'Banca atual', value: eur(bank), sub: bankSub, cls: 'highlight', valCls: '' },
      { label: 'Lucro total', value: signed(sum.profit), sub: `${fmtU(units)} · ${eur(sum.staked)} apostados`, valCls: cls(sum.profit), glow: sum.profit >= 0 ? 'rgba(34,197,94,.2)' : 'rgba(244,63,94,.2)' },
      { label: 'ROI / Yield', value: pct(sum.roi, 2), sub: `Odd média ${sum.avgOdd.toFixed(2)}`, valCls: cls(sum.roi) },
      { label: 'Taxa de acerto', value: pct(sum.hitRate), sub: `${sum.wins}G · ${sum.losses}P · ${sum.voids}N${seq}`, glow: 'rgba(34,211,238,.2)' },
      { label: `Stake de ${monthName(cur.key).split(' ')[0]}`, value: eur(cur.stake), sub: cur.frozen ? 'fixada no início do mês' : `${S.settings.stakePct}% de ${eur(cur.startBank)}` },
      { label: 'Mês atual', value: signed(cur.profit), sub: `${fmtU(curUnits)} · ${cur.n} apostas · ROI ${pct(cur.roi)}`, valCls: cls(cur.profit) },
      { label: 'Pendentes', value: sum.pendingCount, sub: `${eur(sum.pendingStake)} em jogo`, glow: 'rgba(245,158,11,.2)' },
      { label: 'Queda desde o pico', value: dd.cur ? `−${eur(dd.cur)}` : '0,00 €', sub: `${pct(dd.curPct)} abaixo de ${eur(dd.peak)} · máx. −${eur(dd.max)} (${pct(dd.maxPct)})`, valCls: dd.curPct >= 0.15 ? 'neg' : '', glow: 'rgba(244,63,94,.15)' }
    ];
    $('#kpis').innerHTML = kpis.map((k) => `
      <div class="kpi ${k.cls || ''}" style="${k.glow ? `--glow:${k.glow}` : ''}">
        <div class="k-label">${k.label}</div>
        <div class="k-value ${k.valCls || ''}">${k.value}</div>
        <div class="k-sub">${k.sub}</div>
      </div>`).join('');

    const series = Bank.bankSeries(S.bets, S.settings, mv());
    const vals = series.map((p) => p.value);
    $('#bankRange').textContent = `Mín ${eur(Math.min(...vals))} · Máx ${eur(Math.max(...vals))}`;
    Charts.bank(series, S.settings.initialBank);
    Charts.monthly(rows, (k) => monthName(k, true));
    Charts.results(sum);

    const recent = Bank.sortChrono(S.bets).reverse().slice(0, 8);
    $('#recentTable').innerHTML = betsTableHTML(recent, false);
  }

  /* ---------- Tabela de apostas ---------- */
  const COLS = [
    { key: 'date', label: 'Data' },
    { key: 'match', label: 'Jogo' },
    { key: 'market', label: 'Aposta' },
    { key: 'odd', label: 'Odd', num: true },
    { key: 'stake', label: 'Entrada', num: true },
    { key: 'status', label: 'Estado' },
    { key: 'profit', label: 'Resultado', num: true }
  ];

  function betsTableHTML(list, sortable = true) {
    if (!list.length) return `<tbody><tr><td><div class="empty"><div class="big">🔍</div>Sem apostas para mostrar</div></td></tr></tbody>`;
    const head = COLS.map((c) => {
      const sorted = sortable && sortState.key === c.key;
      return `<th ${sortable ? `data-sort="${c.key}"` : ''} class="${c.num ? 'num' : ''} ${sorted ? 'sorted' + (sortState.dir === 1 ? ' asc' : '') : ''}">${c.label}</th>`;
    }).join('') + '<th></th>';
    const body = list.map((b) => `
      <tr>
        <td>${fmtDate(b.date)}</td>
        <td class="match">${esc(b.home)} <span class="muted">vs</span> ${esc(b.away)}<small>${esc(b.competition)}</small></td>
        <td>${esc(b.market)}</td>
        <td class="num">${b.odd.toFixed(2)}</td>
        <td class="num">${eur(b.stake)}${b.units !== 1 ? ` <span class="muted small">${b.units}u</span>` : ''}</td>
        <td>${badge(b.status)}</td>
        <td class="num ${cls(b.profit)}"><strong>${b.status === 'pending' ? '—' : signed(b.profit)}</strong></td>
        <td class="actions">
          <button class="icon-btn" data-edit="${b.id}" title="Editar">✎</button>
          <button class="icon-btn del" data-del="${b.id}" title="Apagar">🗑</button>
        </td>
      </tr>`).join('');
    return `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  }

  const sortState = { key: 'date', dir: -1 };
  const PAGE_SIZE = 25;
  let page = 1;

  function fillSelect(sel, values, labelFn = (v) => v) {
    const cur = sel.value;
    const first = sel.options[0].outerHTML;
    sel.innerHTML = first + values.map((v) => `<option value="${esc(v)}">${esc(labelFn(v))}</option>`).join('');
    if (values.includes(cur)) sel.value = cur;
  }

  const uniq = (arr) => [...new Set(arr)].sort((a, b) => a.localeCompare(b, 'pt'));
  const months = () => [...new Set(S.bets.map((b) => Bank.monthKey(b.date)))].sort().reverse();

  function filteredBets() {
    const q = $('#fSearch').value.trim();
    const m = $('#fMonth').value, c = $('#fComp').value, mk = $('#fMarket').value, st = $('#fStatus').value;
    return S.bets.filter((b) =>
      (!m || Bank.monthKey(b.date) === m) &&
      (!c || b.competition === c) &&
      (!mk || b.market === mk) &&
      (!st || b.status === st) &&
      (!q || matches(`${b.home} ${b.away} ${b.competition} ${b.market}`, q)));
  }

  function sortBets(list) {
    const { key, dir } = sortState;
    const val = (b) => (key === 'match' ? b.home : b[key]);
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b);
      const r = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt');
      return r * dir || (b.id - a.id) * (key === 'date' ? -dir : 1);
    });
  }

  function renderBets() {
    fillSelect($('#fMonth'), months(), (k) => monthName(k));
    fillSelect($('#fComp'), uniq(S.bets.map((b) => b.competition)));
    fillSelect($('#fMarket'), uniq(S.bets.map((b) => b.market)));

    const list = sortBets(filteredBets());
    const s = Bank.summary(list);
    $('#betsCount').textContent = `${list.length} de ${S.bets.length} apostas`;
    $('#filterSummary').innerHTML = `
      <span class="pill">Apostas <strong>${s.n}</strong></span>
      <span class="pill">Apostado <strong>${eur(s.staked)}</strong></span>
      <span class="pill">Lucro <strong class="${cls(s.profit)}">${signed(s.profit)}</strong></span>
      <span class="pill">ROI <strong class="${cls(s.roi)}">${pct(s.roi)}</strong></span>
      <span class="pill">Acerto <strong>${pct(s.hitRate)}</strong></span>
      <span class="pill">Odd média <strong>${s.avgOdd.toFixed(2)}</strong></span>`;

    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    page = Math.min(page, pages);
    $('#betsTable').innerHTML = betsTableHTML(list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
    renderPager(pages);
  }

  function renderPager(pages) {
    if (pages <= 1) { $('#pager').innerHTML = ''; return; }
    const btn = (p, label = p, dis = false) => `<button data-page="${p}" class="${p === page && label === p ? 'active' : ''}" ${dis ? 'disabled' : ''}>${label}</button>`;
    let html = btn(page - 1, '‹', page === 1);
    for (let p = 1; p <= pages; p++) {
      if (p === 1 || p === pages || Math.abs(p - page) <= 1) html += btn(p);
      else if (Math.abs(p - page) === 2) html += '<span class="muted">…</span>';
    }
    html += btn(page + 1, '›', page === pages);
    $('#pager').innerHTML = html;
  }

  $('#pager').addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (b && !b.disabled) { page = +b.dataset.page; renderBets(); $('#betsTable').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });

  $('#betsTable').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const k = th.dataset.sort;
    sortState.dir = sortState.key === k ? -sortState.dir : (k === 'date' || k === 'profit' || k === 'odd' || k === 'stake' ? -1 : 1);
    sortState.key = k;
    renderBets();
  });

  ['#fSearch', '#fMonth', '#fComp', '#fMarket', '#fStatus'].forEach((id) =>
    $(id).addEventListener('input', () => { page = 1; renderBets(); }));
  $('#fClear').addEventListener('click', () => {
    ['#fSearch', '#fMonth', '#fComp', '#fMarket', '#fStatus'].forEach((id) => { $(id).value = ''; });
    page = 1; renderBets();
  });

  // Editar / apagar (em qualquer tabela ou cartão)
  document.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { editBet(+ed.dataset.edit); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const b = S.bets.find((x) => x.id === +del.dataset.del);
      if (!b) return;
      const ok = await confirmDialog('Apagar aposta?', `${b.home} vs ${b.away} — ${b.market} (${fmtDate(b.date)}). Esta ação não pode ser desfeita.`, 'Apagar');
      if (ok) { Store.deleteBet(b.id); toast('Aposta apagada'); render(); }
    }
  });

  /* ---------- Formulário ---------- */
  let formStatus = 'pending';

  function setStatus(s) {
    formStatus = s;
    $$('#statusPicker .st').forEach((b) => b.classList.toggle('active', b.dataset.s === s));
    updatePreview();
  }
  $$('#statusPicker .st').forEach((b) => b.addEventListener('click', () => setStatus(b.dataset.s)));

  function setUnits(u) {
    $('#iUnits').value = u;
    $$('.units .chip').forEach((c) => c.classList.toggle('active', +c.dataset.u === +u));
    updatePreview();
  }
  $$('.units .chip').forEach((c) => c.addEventListener('click', () => setUnits(c.dataset.u)));
  $('#iUnits').addEventListener('input', () => setUnits($('#iUnits').value));

  $('#iManual').addEventListener('change', () => {
    const on = $('#iManual').checked;
    $('#manualWrap').hidden = $('#stakeWrap').hidden = !on;
    if (on) {
      if (!$('#iStake').value) $('#iStake').value = autoStake().toFixed(2);
      if ($('#iProfit').value === '') $('#iProfit').value = Bank.calcProfit(+$('#iStake').value, +$('#iOdd').value || 1, formStatus).toFixed(2);
    }
    updatePreview();
  });
  ['#iDate', '#iOdd', '#iStake', '#iProfit'].forEach((id) => $(id).addEventListener('input', updatePreview));

  /** Bets excluindo a que está a ser editada (para não influenciar a stake do próprio mês). */
  const otherBets = () => { const id = +$('#betId').value; return id ? S.bets.filter((b) => b.id !== id) : S.bets; };
  const monthStake = () => Bank.stakeFor($('#iDate').value || todayISO(), otherBets(), S.settings, mv());
  const autoStake = () => Bank.round2(monthStake() * (+$('#iUnits').value || 0));

  function formValues() {
    const manual = $('#iManual').checked;
    const odd = +$('#iOdd').value || 0;
    const stake = manual ? (+$('#iStake').value || 0) : autoStake();
    const profit = manual && formStatus !== 'pending' ? (+$('#iProfit').value || 0) : Bank.calcProfit(stake, odd, formStatus);
    return { manual, odd, stake, profit };
  }

  function updatePreview() {
    const { odd, stake, profit } = formValues();
    $('#pvMonthStake').textContent = eur(monthStake());
    $('#pvStake').textContent = eur(stake);
    $('#pvReturn').textContent = odd ? eur(stake * odd) : '—';
    $('#pvProfit').textContent = odd ? signed(Bank.round2(stake * (odd - 1))) : '—';
    const r = $('#pvResult');
    r.textContent = formStatus === 'pending' ? 'Pendente' : signed(profit);
    r.className = formStatus === 'pending' ? 'accent' : cls(profit);
    $('#pvPct').textContent = S.settings.stakePct;
  }

  /* ---------- Seletores com sugestões (competição, equipas, mercado) ---------- */

  /**
   * Índice de valores já usados: n.º de vezes, data mais recente e (para equipas) competições.
   * Sem pesquisa, mostra primeiro os usados mais recentemente.
   */
  function usage(list) {
    const map = new Map();
    list.forEach(({ value, date, comp }) => {
      if (!value) return;
      const u = map.get(value) || { value, n: 0, last: '', comps: new Set() };
      u.n++;
      if (date > u.last) u.last = date;
      if (comp) u.comps.add(comp);
      map.set(value, u);
    });
    return [...map.values()];
  }

  const compUsage = () => usage(S.bets.map((b) => ({ value: b.competition, date: b.date })));
  const marketUsage = () => usage(S.bets.map((b) => ({ value: b.market, date: b.date })));
  const teamUsage = () => usage(S.bets.flatMap((b) => [
    { value: b.home, date: b.date, comp: b.competition },
    { value: b.away, date: b.date, comp: b.competition }
  ]));

  /** Ordena sugestões: começa por > início de palavra > contém; depois mais recentes / mais usadas. */
  function rank(items, query, boost = () => 0) {
    const q = norm(query.trim());
    return items
      .map((u) => {
        const v = norm(u.value);
        let score;
        if (!q) score = 0;
        else if (v.startsWith(q)) score = 0;
        else if (v.split(/[\s\-/.()]+/).some((w) => w.startsWith(q))) score = 1;
        else if (matches(u.value, query)) score = 2;
        else return null;
        return { ...u, score: score - boost(u) };
      })
      .filter(Boolean)
      .sort((a, b) => a.score - b.score || b.last.localeCompare(a.last) || b.n - a.n);
  }

  /** Valor já existente com a mesma grafia sem acentos (ex.: "atletico de madrid" → "Atlético de Madrid"). */
  function canonical(value, items) {
    const v = norm(value.trim());
    const hit = v && items.find((u) => norm(u.value) === v);
    return hit ? hit.value : value.trim();
  }

  function makeCombo(input, { source, hint, next, newLabel }) {
    const wrap = document.createElement('div');
    wrap.className = 'combo';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const list = document.createElement('div');
    list.className = 'combo-list';
    list.hidden = true;
    wrap.appendChild(list);
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'words');

    let items = [], active = -1;

    function open() {
      items = source(input.value).slice(0, 8);
      // Não sugerir o próprio valor quando já está escrito igual
      if (items.length === 1 && items[0].value === input.value) items = [];
      // Nome ainda nunca usado (nem com outra grafia): mostra que vai ser criado
      const typed = input.value.trim();
      if (newLabel && typed && !source('').some((u) => norm(u.value) === norm(typed))) {
        items.push({ value: typed, isNew: true });
      }
      active = -1;
      list.innerHTML = items.map((u, i) => u.isNew
        ? `<button type="button" class="combo-item combo-new" data-i="${i}" tabindex="-1">
            <span>＋ ${newLabel}: «${esc(u.value)}»</span><small>ainda não usado</small>
          </button>`
        : `<button type="button" class="combo-item" data-i="${i}" tabindex="-1">
          <span>${esc(u.value)}</span>${hint ? `<small>${esc(hint(u))}</small>` : ''}
        </button>`).join('');
      list.hidden = !items.length;
    }
    const close = () => { list.hidden = true; active = -1; };

    function choose(i) {
      input.value = items[i].value;
      close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (next) { const n = $(next); n.focus(); }
    }

    function highlight(i) {
      active = (i + items.length) % items.length;
      $$('.combo-item', list).forEach((el, k) => el.classList.toggle('active', k === active));
      $$('.combo-item', list)[active]?.scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('focus', open);
    input.addEventListener('input', (e) => { if (e.isTrusted) open(); });
    input.addEventListener('keydown', (e) => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', () => {
      setTimeout(close, 150);
      // Corrige a grafia para a já usada (acentos / maiúsculas), para as estatísticas não se dividirem
      const fixed = canonical(input.value, source(''));
      if (fixed !== input.value) input.value = fixed;
    });
    // pointerdown evita que o input perca o foco antes da escolha (importante no telemóvel)
    list.addEventListener('pointerdown', (e) => {
      const it = e.target.closest('.combo-item');
      if (!it) return;
      e.preventDefault();
      choose(+it.dataset.i);
    });
  }

  makeCombo($('#iComp'), {
    source: (q) => rank(compUsage(), q),
    hint: (u) => `${u.n} aposta${u.n === 1 ? '' : 's'}`,
    next: '#iHome',
    newLabel: 'Nova competição'
  });

  // Equipas: as da competição escolhida aparecem primeiro
  const teamSource = (exclude) => (q) => {
    const comp = $('#iComp').value.trim();
    const other = $(exclude).value.trim();
    return rank(teamUsage().filter((u) => u.value !== other), q, (u) => (comp && u.comps.has(comp) ? 0.5 : 0));
  };
  const teamHint = (u) => [...u.comps].slice(0, 2).join(' · ');
  makeCombo($('#iHome'), { source: teamSource('#iAway'), hint: teamHint, next: '#iAway', newLabel: 'Nova equipa' });
  makeCombo($('#iAway'), { source: teamSource('#iHome'), hint: teamHint, next: '#iMarket', newLabel: 'Nova equipa' });

  makeCombo($('#iMarket'), {
    source: (q) => rank(marketUsage(), q),
    hint: (u) => `${u.n}×`,
    next: '#iOdd',
    newLabel: 'Novo mercado'
  });

  function fillDatalists() { /* sugestões calculadas na hora pelos seletores */ }

  function resetForm() {
    $('#betForm').reset();
    $('#betId').value = '';
    $('#iDate').value = todayISO();
    $('#iManual').checked = false;
    $('#manualWrap').hidden = $('#stakeWrap').hidden = true;
    $('#formTitle').textContent = 'Nova aposta';
    $('#formSubmit').textContent = 'Guardar aposta';
    fillDatalists();
    setUnits(1);
    setStatus('pending');
  }

  function editBet(id) {
    const b = S.bets.find((x) => x.id === id);
    if (!b) return;
    go('new');
    fillDatalists();
    $('#betId').value = b.id;
    $('#iDate').value = b.date;
    $('#iComp').value = b.competition;
    $('#iHome').value = b.home;
    $('#iAway').value = b.away;
    $('#iMarket').value = b.market;
    $('#iOdd').value = b.odd;
    $('#iManual').checked = !!b.manual;
    $('#manualWrap').hidden = $('#stakeWrap').hidden = !b.manual;
    $('#iStake').value = b.stake;
    $('#iProfit').value = b.profit;
    $('#formTitle').textContent = 'Editar aposta';
    $('#formSubmit').textContent = 'Guardar alterações';
    setUnits(b.units);
    setStatus(b.status);
  }

  $('#formCancel').addEventListener('click', () => { resetForm(); go('bets'); });

  $('#betForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const { manual, odd, stake, profit } = formValues();
    if (odd < 1.01) { toast('Odd inválida', 'err'); return; }
    if (stake <= 0) { toast('Entrada inválida', 'err'); return; }
    const ms = monthStake();
    const bet = {
      date: $('#iDate').value,
      competition: $('#iComp').value.trim(),
      home: $('#iHome').value.trim(),
      away: $('#iAway').value.trim(),
      market: $('#iMarket').value.trim(),
      odd: Bank.round2(odd),
      units: manual ? Bank.round2(stake / ms) : +$('#iUnits').value,
      stake, profit,
      status: formStatus,
      manual
    };
    const id = +$('#betId').value;
    if (id) { Store.updateBet(id, bet); toast('Aposta atualizada ✓'); }
    else { Store.addBet(bet); toast(bet.status === 'pending' ? 'Aposta pendente registada ✓' : 'Aposta registada ✓'); }
    resetForm();
    go(bet.status === 'pending' ? 'pending' : 'bets');
  });

  /* ---------- Pendentes ---------- */
  function renderPending() {
    const list = Bank.sortChrono(S.bets.filter((b) => b.status === 'pending'));
    if (!list.length) {
      $('#pendingList').innerHTML = `<div class="card empty" style="grid-column:1/-1"><div class="big">✅</div>Não tens apostas pendentes.<br><br><button class="btn btn-primary" data-goto="new">＋ Registar aposta</button></div>`;
      return;
    }
    $('#pendingList').innerHTML = list.map((b) => `
      <div class="pending-card">
        <div class="p-top"><span>${fmtDate(b.date)} · ${esc(b.competition)}</span>${badge('pending')}</div>
        <div class="p-match">${esc(b.home)} <span class="muted">vs</span> ${esc(b.away)}</div>
        <div class="p-market">${esc(b.market)}</div>
        <div class="p-nums">
          <span>Odd <strong>${b.odd.toFixed(2)}</strong></span>
          <span>Entrada <strong>${eur(b.stake)}</strong></span>
          <span>Lucro pot. <strong class="pos">${signed(Bank.round2(b.stake * (b.odd - 1)))}</strong></span>
        </div>
        <div class="p-actions">
          <button class="btn btn-won" data-resolve="${b.id}" data-s="won">✓ Ganha</button>
          <button class="btn btn-lost" data-resolve="${b.id}" data-s="lost">✕ Perdida</button>
          <button class="btn btn-void" data-resolve="${b.id}" data-s="void">○ Nula</button>
          <button class="icon-btn" data-edit="${b.id}" title="Editar (½ ganha, ½ perdida…)">✎</button>
        </div>
      </div>`).join('');
  }

  $('#pendingList').addEventListener('click', (e) => {
    const r = e.target.closest('[data-resolve]');
    if (!r) return;
    const b = S.bets.find((x) => x.id === +r.dataset.resolve);
    const status = r.dataset.s;
    const before = { status: b.status, profit: b.profit, manual: b.manual };
    Store.updateBet(b.id, { status, profit: Bank.calcProfit(b.stake, b.odd, status) });
    toast(`${b.home} vs ${b.away}: ${Bank.STATUS_LABEL[status]} (${signed(Bank.calcProfit(b.stake, b.odd, status))})`, status === 'lost' ? 'err' : 'ok', {
      label: 'Desfazer',
      fn: () => { Store.updateBet(b.id, before); toast(`${b.home} vs ${b.away}: voltou a pendente`); render(); }
    });
    render();
  });

  /* ---------- Estatísticas ---------- */
  let statsGroup = 'market';
  const statsSort = { key: 'profit', dir: -1 };

  $$('#statsTabs .tab').forEach((t) => t.addEventListener('click', () => {
    statsGroup = t.dataset.group;
    $$('#statsTabs .tab').forEach((x) => x.classList.toggle('active', x === t));
    renderStats();
  }));
  $('#statsMonth').addEventListener('input', renderStats);
  $('#statsSearch').addEventListener('input', renderStats);
  $('#statsTable').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const k = th.dataset.sort;
    statsSort.dir = statsSort.key === k ? -statsSort.dir : (k === 'name' ? 1 : -1);
    statsSort.key = k;
    renderStats();
  });

  function renderStats() {
    fillSelect($('#statsMonth'), months(), (k) => monthName(k));
    const m = $('#statsMonth').value;
    const bets = S.bets.filter((b) => b.status !== 'pending' && (!m || Bank.monthKey(b.date) === m));

    Charts.odds(Bank.oddsStats(bets));
    Charts.markets(Bank.groupStats(bets, (b) => b.market));

    const keyFns = {
      market: (b) => b.market,
      competition: (b) => b.competition,
      team: (b) => [b.home, b.away],
      side: (b) => Bank.sideOf(b.market)
    };
    const q = $('#statsSearch').value.trim();
    let rows = Bank.groupStats(bets, keyFns[statsGroup]).filter((r) => !q || matches(r.name, q));
    const { key, dir } = statsSort;
    rows.sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name, 'pt') : a[key] - b[key]) * dir || b.n - a.n);

    const cols = [
      ['name', { market: 'Mercado', competition: 'Competição', team: 'Equipa', side: 'Lado' }[statsGroup], false],
      ['n', 'Apostas', true], ['wins', 'G', true], ['losses', 'P', true], ['voids', 'N', true],
      ['hitRate', 'Acerto', false], ['avgOdd', 'Odd média', true], ['staked', 'Apostado', true],
      ['profit', 'Lucro', true], ['roi', 'ROI', true]
    ];
    const head = cols.map(([k, l, num]) => `<th data-sort="${k}" class="${num ? 'num' : ''} ${key === k ? 'sorted' + (dir === 1 ? ' asc' : '') : ''}">${l}</th>`).join('');
    const body = rows.map((r) => `
      <tr>
        <td class="match">${esc(r.name)}</td>
        <td class="num">${r.n}</td>
        <td class="num pos">${r.wins}</td>
        <td class="num neg">${r.losses}</td>
        <td class="num muted">${r.voids}</td>
        <td><div style="display:flex;align-items:center;gap:8px"><div class="bar"><span style="width:${(r.hitRate * 100).toFixed(0)}%"></span></div>${pct(r.hitRate, 0)}</div></td>
        <td class="num">${r.avgOdd.toFixed(2)}</td>
        <td class="num">${eur(r.staked)}</td>
        <td class="num ${cls(r.profit)}"><strong>${signed(r.profit)}</strong></td>
        <td class="num ${cls(r.roi)}">${pct(r.roi)}</td>
      </tr>`).join('');
    $('#statsTable').innerHTML = rows.length
      ? `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`
      : `<tbody><tr><td><div class="empty">Sem dados</div></td></tr></tbody>`;
  }

  /* ---------- Relatório mensal ---------- */
  const SEEN_KEY = 'gestaoBanca.reportSeen';
  let reportKey = null;
  const fmtU = (v) => (v > 0 ? '+' : '') + v.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'u';
  const monthOnly = (k) => monthName(k).split(' ')[0];

  /** Último mês já terminado com apostas (é o relatório "novo" quando começa um mês). */
  function lastClosedMonth(rows) {
    const closed = rows.slice(0, -1).filter((r) => r.n);
    return closed.length ? closed[closed.length - 1].key : null;
  }

  function renderReportBanner(rows) {
    const k = lastClosedMonth(rows);
    const seen = localStorage.getItem(SEEN_KEY) || '';
    const show = k && k > seen;
    $('#reportBanner').hidden = !show;
    if (show) {
      const r = rows.find((x) => x.key === k);
      $('#reportBanner').innerHTML = `<span class="rb-ico">📋</span><span><strong>O relatório de ${monthOnly(k)} está pronto</strong><small>${signed(r.profit)} · ROI ${pct(r.roi)} · dicas para ${monthOnly(rows[rows.length - 1].key)}</small></span><span class="rb-go">Ver →</span>`;
      $('#reportBanner').dataset.key = k;
    }
  }

  $('#reportBanner').addEventListener('click', () => {
    reportKey = $('#reportBanner').dataset.key;
    go('monthly');
    $('#reportCard').scrollIntoView({ behavior: 'smooth' });
  });
  $('#reportMonth').addEventListener('input', () => { reportKey = $('#reportMonth').value; renderReport(Bank.monthly(S.bets, S.settings, mv())); });

  function renderReport(rows) {
    const keys = rows.filter((r) => r.n).map((r) => r.key).reverse();
    if (!keys.length) { $('#reportCard').hidden = true; return; }
    $('#reportCard').hidden = false;
    const curKey = rows[rows.length - 1].key;
    if (!reportKey || !keys.includes(reportKey)) reportKey = lastClosedMonth(rows) || keys[0];
    $('#reportMonth').innerHTML = keys.map((k) => `<option value="${k}" ${k === reportKey ? 'selected' : ''}>${monthName(k).replace(/^./, (c) => c.toUpperCase())}${k === curKey ? ' (em curso)' : ''}</option>`).join('');

    const R = Insights.report(S.bets, S.settings, reportKey, mv());
    if (!R) return;
    if (reportKey !== curKey && reportKey > (localStorage.getItem(SEEN_KEY) || '')) localStorage.setItem(SEEN_KEY, reportKey);

    const { row, prev } = R;
    const delta = (cur, old, fmt) => {
      if (old == null) return '';
      const d = cur - old;
      return `<span class="r-delta ${cls(d)}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${fmt(Math.abs(d))} vs ${prev ? monthOnly(prev.key).slice(0, 3) : 'média'}</span>`;
    };
    const ppTxt = (v) => (v * 100).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + ' p.p.';

    const notes = [];
    if (R.inProgress) notes.push(`O mês ainda está a decorrer: o relatório vai-se atualizando.`);
    if (R.provisional) notes.push(`Há ${row.pending} aposta${row.pending > 1 ? 's' : ''} pendente${row.pending > 1 ? 's' : ''}: os números são provisórios até as resolveres.`);

    const kpi = (label, value, sub = '', vc = '') => `<div class="r-kpi"><span>${label}</span><strong class="${vc}">${value}</strong>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const hitCls = row.hitRate >= R.breakEven ? 'pos' : 'neg';

    const groupList = (list, empty) => list.length
      ? `<ul class="r-list">${list.map((g) => `
          <li><span class="r-dim">${g.dim}</span><span class="r-name">${esc(g.name)}${g.n < Insights.MIN_TIP ? ' <em class="r-small">amostra pequena</em>' : ''}</span>
          <span class="r-num ${cls(g.profit)}">${fmtU(g.units)}</span><span class="r-meta">${g.n} ap. · ROI ${pct(g.roi, 0)}</span></li>`).join('')}</ul>`
      : `<p class="muted small">${empty}</p>`;

    const disc = [];
    const uc = R.unitsCmp;
    if (uc.b.resolved) disc.push(`Apostas acima de 1u: <strong>${uc.b.resolved}</strong>, ROI <strong class="${cls(uc.b.roi)}">${pct(uc.b.roi)}</strong> (as normais: <span class="${cls(uc.a.roi)}">${pct(uc.a.roi)}</span>)`);
    else disc.push('Todas as apostas foram de 1u ou menos.');
    const dc = R.dayCmp;
    if (dc.days) disc.push(`Dias com ${dc.limit}+ apostas: <strong>${dc.days}</strong>, ROI <strong class="${cls(dc.b.roi)}">${pct(dc.b.roi)}</strong> (restantes dias: <span class="${cls(dc.a.roi)}">${pct(dc.a.roi)}</span>)`);
    if (R.weekday) disc.push(`Melhor dia: <strong>${R.weekday.best.name}</strong> (<span class="${cls(R.weekday.best.roi)}">${pct(R.weekday.best.roi, 0)}</span>) · pior: <strong>${R.weekday.worst.name}</strong> (<span class="${cls(R.weekday.worst.roi)}">${pct(R.weekday.worst.roi, 0)}</span>)`);

    const TIP_ICO = { good: '✓', cut: '✕', warn: '!', info: 'i' };
    const nextName = R.nextKey ? monthOnly(R.nextKey) : 'o próximo mês';

    $('#reportBody').innerHTML = `
      ${notes.length ? `<div class="r-note">${notes.join(' ')}</div>` : ''}
      <div class="r-kpis">
        ${kpi('Lucro', signed(row.profit), `${fmtU(R.units)} ${delta(row.profit, prev && prev.profit, eur)}`, cls(row.profit))}
        ${kpi('ROI', pct(row.roi), delta(row.roi, prev ? prev.roi : R.avgRoi, ppTxt), cls(row.roi))}
        ${kpi('Acerto', pct(row.hitRate), `precisavas de ${pct(R.breakEven)} para não perder`, hitCls)}
        ${kpi('Banca', `${eur(row.startBank)} → ${eur(row.endBank)}`, `${row.n} apostas · ${row.wins}G ${row.losses}P ${row.voids}N${row.moves ? ` · ${signed(row.moves)} em depósitos/levant.` : ''}`)}
        ${kpi('Maior queda', R.drawdown.value ? `−${eur(R.drawdown.value)}` : '—', R.drawdown.value ? `${pct(R.drawdown.pct)} desde o pico do mês` : 'a banca nunca desceu do máximo', R.drawdown.pct >= 0.15 ? 'neg' : '')}
        ${kpi('Sequências', `${R.streaks.bestW}G · ${R.streaks.bestL}P`, 'maior série de ganhas · de perdidas')}
      </div>
      <div class="r-cols">
        <div><h4 class="r-h pos">▲ O que correu melhor</h4>${groupList(R.best, 'Nenhum grupo com lucro e pelo menos 5 apostas.')}</div>
        <div><h4 class="r-h neg">▼ O que correu pior</h4>${groupList(R.worst, 'Nenhum grupo com prejuízo e pelo menos 5 apostas.')}</div>
      </div>
      <h4 class="r-h">Disciplina</h4>
      <ul class="r-disc">${disc.map((d) => `<li>${d}</li>`).join('')}</ul>
      <h4 class="r-h accent">💡 Dicas para ${nextName}</h4>
      <ul class="r-tips">${R.tips.map((t) => `<li class="tip-${t.type}"><span class="tip-ico">${TIP_ICO[t.type]}</span><span>${esc(t.text)}</span></li>`).join('')}</ul>
      <p class="muted small">As dicas só usam grupos com pelo menos ${Insights.MIN_TIP} apostas. Com menos do que isso, os resultados são sobretudo sorte.</p>`;
  }

  /* ---------- Mensal ---------- */
  function renderMonthly(rows) {
    renderReport(rows);
    const curKey = rows[rows.length - 1].key;
    $('#monthCards').innerHTML = [...rows].reverse().map((r) => `
      <div class="month-card ${r.key === curKey ? 'current' : ''}">
        <h4>${monthName(r.key)} ${r.key === curKey ? '<span class="badge pending">Atual</span>' : ''}</h4>
        <div class="m-profit ${cls(r.profit)}">${signed(r.profit)} <small class="m-units">${r.stake ? fmtU(r.profit / r.stake) : ''}</small></div>
        <div class="m-row"><span>Banca inicial</span><strong>${eur(r.startBank)}</strong></div>
        <div class="m-row"><span>Stake (1u)</span><strong class="accent">${eur(r.stake)}</strong></div>
        <div class="m-row"><span>Apostas</span><strong>${r.n}${r.pending ? ` (${r.pending} pend.)` : ''}</strong></div>
        <div class="m-row"><span>Acerto</span><strong>${pct(r.hitRate)}</strong></div>
        <div class="m-row"><span>ROI</span><strong class="${cls(r.roi)}">${pct(r.roi)}</strong></div>
        ${r.moves ? `<div class="m-row"><span>Depósitos / levant.</span><strong class="${cls(r.moves)}">${signed(r.moves)}</strong></div>` : ''}
        <div class="m-row"><span>Banca final</span><strong>${eur(r.endBank)}</strong></div>
      </div>`).join('');
    const mt = Bank.movesTotal(mv());

    Charts.monthBank(rows, (k) => monthName(k, true));

    const tot = Bank.summary(S.bets);
    $('#monthTable').innerHTML = `
      <thead><tr>
        <th>Mês</th><th class="num">Banca inicial</th><th class="num">Stake</th><th class="num">Apostas</th>
        <th class="num">G / P / N</th><th class="num">Acerto</th><th class="num">Apostado</th>
        <th class="num">Lucro</th><th class="num">ROI</th><th class="num">Dep. / levant.</th><th class="num">Banca final</th>
      </tr></thead>
      <tbody>${rows.map((r) => `
        <tr>
          <td class="match" style="text-transform:capitalize">${monthName(r.key)}</td>
          <td class="num">${eur(r.startBank)}</td>
          <td class="num accent">${eur(r.stake)}</td>
          <td class="num">${r.n}</td>
          <td class="num"><span class="pos">${r.wins}</span> / <span class="neg">${r.losses}</span> / <span class="muted">${r.voids}</span></td>
          <td class="num">${pct(r.hitRate)}</td>
          <td class="num">${eur(r.staked)}</td>
          <td class="num ${cls(r.profit)}"><strong>${signed(r.profit)}</strong></td>
          <td class="num ${cls(r.roi)}">${pct(r.roi)}</td>
          <td class="num ${cls(r.moves)}">${r.moves ? signed(r.moves) : '—'}</td>
          <td class="num"><strong>${eur(r.endBank)}</strong></td>
        </tr>`).join('')}
      </tbody>
      <tfoot><tr>
        <td>Total</td><td class="num">${eur(S.settings.initialBank)}</td><td></td><td class="num">${tot.n}</td>
        <td class="num"><span class="pos">${tot.wins}</span> / <span class="neg">${tot.losses}</span> / <span class="muted">${tot.voids}</span></td>
        <td class="num">${pct(tot.hitRate)}</td><td class="num">${eur(tot.staked)}</td>
        <td class="num ${cls(tot.profit)}">${signed(tot.profit)}</td><td class="num ${cls(tot.roi)}">${pct(tot.roi)}</td>
        <td class="num ${cls(mt.net)}">${mt.net ? signed(mt.net) : '—'}</td>
        <td class="num">${eur(S.settings.initialBank + tot.profit + mt.net)}</td>
      </tr></tfoot>`;
  }

  /* ---------- Definições ---------- */
  function renderSettings() {
    $('#sBank').value = S.settings.initialBank;
    $('#sPct').value = S.settings.stakePct;
    renderMoves();
  }

  /* ---------- Depósitos / levantamentos ---------- */
  let moveType = 'in';
  function setMoveType(t) {
    moveType = t;
    $$('#moveType .chip').forEach((c) => c.classList.toggle('active', c.dataset.t === t));
    $('#mSubmit').textContent = t === 'in' ? 'Registar depósito' : 'Registar levantamento';
  }
  $$('#moveType .chip').forEach((c) => c.addEventListener('click', () => setMoveType(c.dataset.t)));

  function renderMoves() {
    if (!$('#mDate').value) $('#mDate').value = todayISO();
    const list = [...mv()].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    const mt = Bank.movesTotal(mv());
    $('#movesList').innerHTML = list.length
      ? `<div class="m-head"><span>Histórico</span><span>Depositado ${eur(mt.deposits)} · levantado ${eur(mt.withdrawals)}</span></div>` +
        list.map((m) => `
        <div class="move-item">
          <span class="mv-date">${fmtDate(m.date)}</span>
          <span class="mv-note">${m.amount > 0 ? 'Depósito' : 'Levantamento'}${m.note ? ` · ${esc(m.note)}` : ''}</span>
          <span class="mv-amount ${cls(m.amount)}">${m.amount > 0 ? '+' : '−'}${eur(Math.abs(m.amount))}</span>
          <button class="icon-btn" type="button" data-del-move="${m.id}" title="Apagar">🗑</button>
        </div>`).join('')
      : '<p class="muted small">Ainda não registaste depósitos nem levantamentos.</p>';
  }

  $('#moveForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = Bank.round2(+$('#mAmount').value);
    const date = $('#mDate').value;
    if (!(value > 0) || !date) { toast('Indica a data e um valor maior que zero', 'err'); return; }
    const rows = Bank.monthly(S.bets, S.settings, mv());
    const bankNow = rows[rows.length - 1].endBank;
    if (moveType === 'out' && value > bankNow) { toast(`Não podes levantar mais do que a banca (${eur(bankNow)})`, 'err'); return; }
    const amount = moveType === 'in' ? value : -value;
    Store.addMove({ date, amount, note: $('#mNote').value.trim() });
    $('#mAmount').value = ''; $('#mNote').value = '';
    toast(`${moveType === 'in' ? 'Depósito' : 'Levantamento'} de ${eur(value)} registado ✓`);
    render();
  });

  $('#movesList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-move]');
    if (!b) return;
    const m = mv().find((x) => x.id === +b.dataset.delMove);
    const ok = await confirmDialog('Apagar movimento?', `${m.amount > 0 ? 'Depósito' : 'Levantamento'} de ${eur(Math.abs(m.amount))} em ${fmtDate(m.date)}.`, 'Apagar');
    if (!ok) return;
    Store.deleteMove(m.id);
    toast('Movimento apagado');
    render();
  });

  $('#btnMoves').addEventListener('click', () => {
    go('settings');
    setTimeout(() => { $('#movesCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#mAmount').focus({ preventScroll: true }); }, 50);
  });

  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const initialBank = +$('#sBank').value, stakePct = +$('#sPct').value;
    if (!(initialBank > 0) || !(stakePct > 0)) { toast('Valores inválidos', 'err'); return; }
    // Novos parâmetros: a stake do mês atual volta a ser calculada (e fixada) com eles
    Store.setSettings({ initialBank, stakePct, frozenStakes: {} });
    toast('Definições guardadas ✓');
    render();
  });

  $('#btnExport').addEventListener('click', () => { Store.exportJSON(); toast('Backup exportado ✓'); });

  $('#fileImport').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const ok = await confirmDialog('Importar backup?', `Os dados atuais serão substituídos pelo conteúdo de "${f.name}".`, 'Importar');
    if (!ok) return;
    try { S = await Store.importJSON(f); toast(`Importadas ${S.bets.length} apostas ✓`); render(); }
    catch (err) { toast('Erro: ficheiro inválido', 'err'); }
  });

  $('#btnReset').addEventListener('click', async () => {
    const ok = await confirmDialog('Repor dados originais?', 'Todas as apostas e definições atuais serão substituídas pelas apostas de agosto a novembro. Exporta um backup antes se quiseres guardar as alterações.', 'Repor');
    if (!ok) return;
    S = Store.reset();
    toast('Dados repostos ✓');
    render();
  });

  /* ---------- Publicar (dados cifrados) ---------- */
  $('#publishForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = $('#pubPass').value, p2 = $('#pubPass2').value;
    if (p1.length < 8) { toast('A palavra-passe precisa de pelo menos 8 caracteres', 'err'); return; }
    if (p1 !== p2) { toast('As palavras-passe não coincidem', 'err'); return; }
    const btn = $('#pubBtn');
    btn.disabled = true; btn.textContent = 'A cifrar…';
    try {
      const bets = Store.toSeedRows();
      const version = 'p' + Date.now().toString(36);
      const payload = await Vault.encrypt({ version, settings: S.settings, bets }, p1);
      const text = JSON.stringify(payload);
      if (window.showSaveFilePicker) {
        try {
          const h = await showSaveFilePicker({ suggestedName: 'data.enc.json', types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] });
          const w = await h.createWritable(); await w.write(text); await w.close();
        } catch (err) { if (err.name === 'AbortError') return; throw err; }
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        a.download = 'data.enc.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 0);
      }
      $('#pubPass').value = $('#pubPass2').value = '';
      toast(`data.enc.json gerado com ${bets.length} apostas ✓`);
    } catch (err) {
      console.error(err); toast('Erro ao cifrar', 'err');
    } finally { btn.disabled = false; btn.textContent = '🔒 Gerar data.enc.json'; }
  });

  $('#btnLock').hidden = !window.PUBLISHED;
  $('#btnLock').addEventListener('click', async () => {
    const pending = Sync.isDirty();
    const ok = await confirmDialog('Bloquear e apagar deste dispositivo?',
      'A chave, o token do GitHub e as apostas guardadas neste browser são apagados.' +
      (pending ? ' ATENÇÃO: há alterações que ainda não foram gravadas no GitHub e vão perder-se.' : ' Tudo o que está gravado no GitHub mantém-se.'),
      'Bloquear');
    if (!ok) return;
    Boot.forget();
    location.reload();
  });

  /* ---------- Sincronização com o GitHub ---------- */
  // Online (dados cifrados) a sincronização substitui o "Publicar" e o "Repor dados originais"
  $('#syncCard').hidden = !window.PUBLISHED;
  $('#publishForm').hidden = !!window.PUBLISHED;
  $('#btnReset').hidden = !!window.PUBLISHED;

  Store.onCommit(() => Sync.schedule());

  const SYNC_TEXT = {
    off: ['off', 'Sincronização desligada — os dados ficam só neste dispositivo'],
    pending: ['pending', 'Alterações por gravar…'],
    saving: ['saving', 'A gravar no GitHub…'],
    ok: ['ok', 'Gravado no GitHub'],
    error: ['error', 'Erro ao gravar']
  };

  function renderSyncStatus(st) {
    const [cl, txt] = SYNC_TEXT[st.state];
    const time = st.state === 'ok' && st.at ? ` às ${st.at.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}` : st.state === 'ok' ? ' (sincronizado)' : '';
    const full = txt + time + (st.state === 'error' && st.msg ? `: ${st.msg}` : '');
    const pill = $('#syncPill');
    pill.hidden = !window.PUBLISHED;
    pill.className = `sync-pill ${cl}`;
    pill.title = full;
    $('#syncPillText').textContent = { off: 'Só local', pending: 'Por gravar', saving: 'A gravar…', ok: 'Gravado', error: 'Erro' }[st.state];
    $('#syncState').className = `sync-state ${cl}`;
    $('#syncState').textContent = full;
    if (st.state === 'error') toast('⚠ ' + full, 'err');
  }

  function renderSyncForm() {
    const cfg = Sync.config();
    $('#syncConnected').hidden = !cfg;
    $('#syncSetup').hidden = !!cfg;
    if (cfg) $('#syncRepo').textContent = `${cfg.owner}/${cfg.repo} (${cfg.branch})`;
  }

  $('#syncPill').addEventListener('click', () => go('settings'));

  $('#syncSetup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cfg = {
      owner: $('#ghOwner').value.trim(),
      repo: $('#ghRepo').value.trim(),
      token: $('#ghToken').value.trim()
    };
    const btn = $('#ghConnect');
    btn.disabled = true; btn.textContent = 'A ligar…';
    try {
      cfg.branch = await Sync.test(cfg);
      Sync.setConfig(cfg);
      $('#ghToken').value = '';
      renderSyncForm();
      await Sync.run(); // primeira gravação: passa a haver cópia na nuvem
      if (Sync.getStatus().state === 'ok') toast('Sincronização ligada ✓ — dados gravados no GitHub');
    } catch (err) {
      toast(err.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Ligar'; }
  });

  $('#ghSyncNow').addEventListener('click', () => Sync.run());

  $('#ghDisconnect').addEventListener('click', async () => {
    const ok = await confirmDialog('Desligar a sincronização?', 'O token é apagado deste dispositivo. As apostas passam a ficar só aqui até voltares a ligar.', 'Desligar');
    if (!ok) return;
    Sync.clearConfig();
    renderSyncForm();
  });

  if (window.PUBLISHED) {
    renderSyncForm();
    Sync.refreshStatus();
    Sync.onStatus(renderSyncStatus);
    // Alterações feitas sem rede (ou antes de ligar a sincronização) → grava agora
    if (Sync.enabled() && Sync.isDirty()) Sync.run();
  }

  /* ---------- Arranque ---------- */
  if (!Charts.available) console.warn('Chart.js não carregou (sem internet?) — gráficos desativados.');
  resetForm();
  const fromHash = () => { const h = location.hash.slice(1); return $(`#view-${h}`) ? h : 'dashboard'; };
  window.addEventListener('hashchange', () => go(fromHash()));
  go(fromHash());
  if (window.OFFLINE) toast('Sem rede: a mostrar os dados guardados neste dispositivo', 'err');
}
