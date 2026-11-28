/* =========================================================
   insights.js — relatório mensal: o que correu bem/mal e dicas
   Tudo calculado no dispositivo, a partir das apostas guardadas.
   ========================================================= */
const Insights = (() => {
  const MIN_TIP = 10;   // apostas mínimas para uma dica
  const MIN_LIST = 5;   // apostas mínimas para aparecer em "melhor / pior"
  const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const r2 = (n) => Bank.round2(n);
  const monthLabel = (key) => MONTHS[+key.slice(5, 7) - 1];
  const pctTxt = (v, d = 0) => (v * 100).toLocaleString('pt-PT', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
  const uTxt = (v) => (v > 0 ? '+' : '') + v.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'u';
  const eurTxt = (v) => v.toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });

  /** Taxa de acerto necessária para não perder (média de 1/odd) nas apostas ganhas/perdidas. */
  function breakEven(bets) {
    const wl = bets.filter((b) => Bank.isWin(b) || Bank.isLoss(b));
    return wl.length ? wl.reduce((s, b) => s + 1 / b.odd, 0) / wl.length : 0;
  }

  /** Maior queda da banca dentro do mês (desde o ponto mais alto). */
  function drawdown(bets, startBank) {
    let bank = startBank, peak = startBank, max = 0, maxPct = 0;
    Bank.sortChrono(bets).filter(Bank.isResolved).forEach((b) => {
      bank += b.profit;
      peak = Math.max(peak, bank);
      if (peak - bank > max) { max = peak - bank; maxPct = (peak - bank) / peak; }
    });
    return { value: r2(max), pct: maxPct };
  }

  /** Grupos (mercado, competição, odd) com lucro em unidades. */
  function groups(resolved, unit) {
    const withU = (g, dim) => ({ ...g, dim, units: unit ? g.profit / unit : 0 });
    return [
      ...Bank.groupStats(resolved, (b) => b.market).map((g) => withU(g, 'Mercado')),
      ...Bank.groupStats(resolved, (b) => b.competition).map((g) => withU(g, 'Competição')),
      ...Bank.oddsStats(resolved).filter((g) => g.n).map((g) => withU({ ...g, name: g.label }, 'Odd'))
    ];
  }

  /** Compara dois subconjuntos (ex.: apostas a 1u vs acima de 1u). */
  function compare(a, b) {
    const sa = Bank.summary(a), sb = Bank.summary(b);
    return { a: sa, b: sb };
  }

  function report(allBets, settings, key) {
    const rows = Bank.monthly(allBets, settings);
    const idx = rows.findIndex((r) => r.key === key);
    if (idx < 0) return null;
    const row = rows[idx];
    const prev = idx > 0 ? rows[idx - 1] : null;
    const past = rows.slice(0, idx).filter((r) => r.resolved);
    const nextKey = rows[idx + 1] ? rows[idx + 1].key : null;
    const nextStake = r2(row.endBank * settings.stakePct / 100);

    const bets = allBets.filter((b) => Bank.monthKey(b.date) === key);
    const resolved = bets.filter(Bank.isResolved);
    const unit = row.stake;
    const units = unit ? row.profit / unit : 0;
    const be = breakEven(resolved);
    const dd = drawdown(bets, row.startBank);
    const st = Bank.streaks(resolved);

    /* Melhor / pior */
    const g = groups(resolved, unit).filter((x) => x.n >= MIN_LIST);
    const best = g.filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 4);
    const worst = g.filter((x) => x.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 4);

    /* Mesmos grupos no mês anterior (para tendências) */
    const prevBets = prev ? allBets.filter((b) => Bank.monthKey(b.date) === prev.key && Bank.isResolved(b)) : [];
    const prevG = new Map(groups(prevBets, prev ? prev.stake : 0).map((x) => [`${x.dim}|${x.name}`, x]));

    /* Disciplina: tamanho da aposta, dias carregados, dia da semana */
    const big = resolved.filter((b) => (b.units || 1) >= 1.25);
    const normal = resolved.filter((b) => (b.units || 1) < 1.25);
    const unitsCmp = compare(normal, big);

    const byDay = {};
    resolved.forEach((b) => { (byDay[b.date] ||= []).push(b); });
    const days = Object.values(byDay);
    const avgPerDay = days.length ? resolved.length / days.length : 0;
    const heavyLimit = Math.max(6, Math.ceil(avgPerDay * 1.5));
    const heavy = days.filter((d) => d.length >= heavyLimit).flat();
    const light = days.filter((d) => d.length < heavyLimit).flat();
    const dayCmp = { limit: heavyLimit, days: days.filter((d) => d.length >= heavyLimit).length, ...compare(light, heavy) };

    const wd = Bank.groupStats(resolved, (b) => WEEKDAYS[new Date(b.date + 'T12:00').getDay()])
      .filter((x) => x.n >= MIN_TIP).sort((a, b) => b.roi - a.roi);
    const weekday = wd.length >= 2 ? { best: wd[0], worst: wd[wd.length - 1] } : null;

    /* ---------- Dicas ---------- */
    const tips = [];
    const small = (n) => (n < MIN_TIP ? ' (amostra pequena)' : '');
    const [ky, km] = key.split('-').map(Number);
    const followKey = km === 12 ? `${ky + 1}-01` : `${ky}-${String(km + 1).padStart(2, '0')}`;
    const next = monthLabel(followKey);

    if (row.resolved >= MIN_TIP) {
      const diff = row.hitRate - be;
      if (diff <= -0.03) {
        tips.push({ type: 'warn', text: `Acertaste ${pctTxt(row.hitRate)}, mas a odd média pedia pelo menos ${pctTxt(be)} para não perder. O problema não é a stake: é escolher menos apostas e só as com mais valor.` });
      } else if (diff >= 0.03) {
        tips.push({ type: 'good', text: `Acertaste ${pctTxt(row.hitRate)}, acima dos ${pctTxt(be)} necessários para a odd média. As escolhas tiveram valor: mantém o critério.` });
      }
    }

    g.filter((x) => x.n >= MIN_TIP && x.roi <= -0.15).sort((a, b) => a.profit - b.profit).slice(0, 3).forEach((x) => {
      const p = prevG.get(`${x.dim}|${x.name}`);
      const twice = p && p.n >= MIN_LIST && p.profit < 0;
      const what = x.dim === 'Odd' ? `As odds ${x.name}` : `${x.dim} "${x.name}"`;
      tips.push({
        type: 'cut',
        text: `${what}: ${uTxt(x.units)} em ${x.n} apostas (ROI ${pctTxt(x.roi)})${twice ? ', e já tinha sido negativo no mês anterior' : ''}. Em ${next}, ${twice ? 'faz uma pausa ou aposta' : 'aposta'} só 0.5u até voltar a dar lucro.`
      });
    });

    g.filter((x) => x.n >= MIN_TIP && x.roi >= 0.10).sort((a, b) => b.profit - a.profit).slice(0, 2).forEach((x) => {
      const what = x.dim === 'Odd' ? `As odds ${x.name}` : `${x.dim} "${x.name}"`;
      tips.push({ type: 'good', text: `${what}: ${uTxt(x.units)} em ${x.n} apostas (ROI ${pctTxt(x.roi)}). É um ponto forte, mantém.` });
    });

    if (unitsCmp.b.resolved >= MIN_LIST && unitsCmp.a.resolved >= MIN_LIST) {
      const d = unitsCmp.b.roi - unitsCmp.a.roi;
      if (d <= -0.10) tips.push({ type: 'warn', text: `As apostas acima de 1u tiveram ROI ${pctTxt(unitsCmp.b.roi)} (${unitsCmp.b.resolved} apostas), pior que as normais (${pctTxt(unitsCmp.a.roi)})${small(unitsCmp.b.resolved)}. Reserva as unidades extra para casos muito claros.` });
      else if (d >= 0.10) tips.push({ type: 'good', text: `As apostas acima de 1u tiveram ROI ${pctTxt(unitsCmp.b.roi)}, melhor que as normais (${pctTxt(unitsCmp.a.roi)})${small(unitsCmp.b.resolved)}. Estás a identificar bem as apostas de mais confiança.` });
    }

    if (dayCmp.b.resolved >= MIN_TIP && dayCmp.a.resolved >= MIN_TIP && dayCmp.b.roi - dayCmp.a.roi <= -0.10) {
      tips.push({ type: 'warn', text: `Nos ${dayCmp.days} dias com ${heavyLimit}+ apostas o ROI foi ${pctTxt(dayCmp.b.roi)}, contra ${pctTxt(dayCmp.a.roi)} nos restantes. Experimenta um limite de ${heavyLimit - 1} apostas por dia.` });
    }

    if (weekday && weekday.worst.roi <= -0.20) {
      tips.push({ type: 'warn', text: `À ${weekday.worst.name} o ROI foi ${pctTxt(weekday.worst.roi)} em ${weekday.worst.n} apostas. Vale a pena ser mais seletivo nesse dia.` });
    }

    if (dd.pct >= 0.15) {
      tips.push({ type: 'warn', text: `A banca chegou a cair ${eurTxt(dd.value)} (${pctTxt(dd.pct)}) desde o ponto mais alto do mês. Regra para ${next}: se a banca cair 15% desde o pico, para um ou dois dias antes de continuar.` });
    }
    if (st.bestL >= 6) {
      tips.push({ type: 'info', text: `A pior série foi de ${st.bestL} perdidas seguidas. É normal acontecer; o importante é não aumentar a stake para recuperar.` });
    }

    tips.push({ type: 'info', text: `Em ${next}, 1u = ${eurTxt(nextStake)} (${settings.stakePct}% de ${eurTxt(row.endBank)})${row.pending ? ', valor provisório até resolveres as pendentes' : ''}.` });

    return {
      key, row, prev, units, breakEven: be, drawdown: dd, streaks: st,
      avgRoi: past.length ? past.reduce((s, r) => s + r.roi, 0) / past.length : null,
      best, worst, unitsCmp, dayCmp, weekday, tips,
      provisional: row.pending > 0, inProgress: idx === rows.length - 1 && !nextKey,
      nextKey: followKey, nextStake, minTip: MIN_TIP
    };
  }

  return { report, MIN_TIP };
})();
