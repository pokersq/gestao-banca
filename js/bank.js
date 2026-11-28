/* =========================================================
   bank.js — regras de gestão de banca e estatísticas
   ========================================================= */
const Bank = (() => {
  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const monthKey = (date) => date.slice(0, 7); // 'YYYY-MM'

  const STATUS_LABEL = {
    won: 'Ganha', lost: 'Perdida', void: 'Nula',
    half_won: '½ Ganha', half_lost: '½ Perdida', pending: 'Pendente'
  };

  /** Lucro de uma aposta a partir da entrada, odd e estado. */
  function calcProfit(stake, odd, status) {
    switch (status) {
      case 'won': return round2(stake * (odd - 1));
      case 'half_won': return round2(stake * (odd - 1) / 2);
      case 'half_lost': return round2(-stake / 2);
      case 'lost': return round2(-stake);
      default: return 0; // void / pending
    }
  }

  const isResolved = (b) => b.status !== 'pending';
  const isWin = (b) => b.status === 'won' || b.status === 'half_won';
  const isLoss = (b) => b.status === 'lost' || b.status === 'half_lost';

  /** Ordena cronologicamente (data, depois ordem de inserção). */
  const sortChrono = (bets) => [...bets].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  function nextMonth(key) {
    let [y, m] = key.split('-').map(Number);
    m++; if (m > 12) { m = 1; y++; }
    return `${y}-${String(m).padStart(2, '0')}`;
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  /**
   * Resumo mês a mês: banca inicial, stake (pct% da banca inicial),
   * lucro, volume, ROI e banca final. Inclui o mês atual mesmo sem apostas.
   */
  function monthly(bets, settings) {
    const byMonth = {};
    bets.forEach((b) => { (byMonth[monthKey(b.date)] ||= []).push(b); });

    const keys = Object.keys(byMonth).sort();
    const now = todayKey();
    const first = keys[0] || now;
    const last = [keys[keys.length - 1] || now, now].sort()[1];

    const rows = [];
    const frozen = settings.frozenStakes || {};
    let bank = settings.initialBank;
    for (let k = first; k <= last; k = nextMonth(k)) {
      const list = byMonth[k] || [];
      const computed = round2(bank * settings.stakePct / 100);
      const resolved = list.filter(isResolved);
      const profit = round2(resolved.reduce((s, b) => s + b.profit, 0));
      const staked = round2(resolved.reduce((s, b) => s + b.stake, 0));
      const wins = resolved.filter(isWin).length;
      const losses = resolved.filter(isLoss).length;
      const row = {
        key: k,
        startBank: round2(bank),
        // Stake fixada no 1.º dia do mês (não muda se resolveres pendentes do mês anterior depois)
        stake: frozen[k] ?? computed,
        frozen: frozen[k] != null,
        n: list.length,
        resolved: resolved.length,
        pending: list.length - resolved.length,
        wins, losses,
        voids: resolved.length - wins - losses,
        profit, staked,
        roi: staked ? profit / staked : 0,
        hitRate: wins + losses ? wins / (wins + losses) : 0,
        endBank: round2(bank + profit)
      };
      rows.push(row);
      bank += profit;
    }
    return rows;
  }

  /** Lucro em unidades: cada aposta dividida pela stake (1u) do seu mês. */
  function unitsProfit(bets, rows) {
    const unit = Object.fromEntries(rows.map((r) => [r.key, r.stake]));
    return bets.filter(isResolved).reduce((s, b) => s + (unit[monthKey(b.date)] ? b.profit / unit[monthKey(b.date)] : 0), 0);
  }

  /** Queda da banca desde o ponto mais alto: máxima de sempre e atual. */
  function drawdown(bets, settings) {
    let bank = settings.initialBank, peak = bank, max = 0, maxPct = 0;
    sortChrono(bets).filter(isResolved).forEach((b) => {
      bank += b.profit;
      peak = Math.max(peak, bank);
      if (peak - bank > max) { max = peak - bank; maxPct = (peak - bank) / peak; }
    });
    return { max: round2(max), maxPct, cur: round2(peak - bank), curPct: peak ? (peak - bank) / peak : 0, peak: round2(peak) };
  }

  /** Stake de referência (1u) para a data indicada. */
  function stakeFor(date, bets, settings) {
    const key = monthKey(date);
    const rows = monthly(bets, settings);
    const row = rows.find((r) => r.key === key);
    if (row) return row.stake;
    // Mês fora do intervalo calculado: usa banca atual (futuro) ou inicial (passado)
    if (rows.length && key > rows[rows.length - 1].key) {
      return round2(rows[rows.length - 1].endBank * settings.stakePct / 100);
    }
    return round2(settings.initialBank * settings.stakePct / 100);
  }

  /** Indicadores globais de um conjunto de apostas. */
  function summary(bets) {
    const resolved = bets.filter(isResolved);
    const wins = resolved.filter(isWin).length;
    const losses = resolved.filter(isLoss).length;
    const profit = round2(resolved.reduce((s, b) => s + b.profit, 0));
    const staked = round2(resolved.reduce((s, b) => s + b.stake, 0));
    const avgOdd = resolved.length ? resolved.reduce((s, b) => s + b.odd, 0) / resolved.length : 0;
    const pending = bets.filter((b) => !isResolved(b));
    return {
      n: bets.length,
      resolved: resolved.length,
      wins, losses,
      voids: resolved.length - wins - losses,
      profit, staked,
      roi: staked ? profit / staked : 0,
      hitRate: wins + losses ? wins / (wins + losses) : 0,
      avgOdd,
      pendingCount: pending.length,
      pendingStake: round2(pending.reduce((s, b) => s + b.stake, 0))
    };
  }

  /** Série da banca aposta a aposta (para o gráfico). */
  function bankSeries(bets, settings) {
    let bank = settings.initialBank;
    const pts = [{ date: null, value: round2(bank) }];
    sortChrono(bets).filter(isResolved).forEach((b) => {
      bank += b.profit;
      pts.push({ date: b.date, value: round2(bank), bet: b });
    });
    return pts;
  }

  /** Sequências: maior série de vitórias / derrotas e série atual. */
  function streaks(bets) {
    let bestW = 0, bestL = 0, cur = 0, curType = null;
    sortChrono(bets).filter((b) => isWin(b) || isLoss(b)).forEach((b) => {
      const t = isWin(b) ? 'W' : 'L';
      if (t === curType) cur++; else { cur = 1; curType = t; }
      if (t === 'W') bestW = Math.max(bestW, cur); else bestL = Math.max(bestL, cur);
    });
    return { bestW, bestL, cur, curType };
  }

  /** Lado da aposta, deduzido do texto do mercado. */
  function sideOf(market) {
    const m = market.toLowerCase();
    if (/\bcasa\b/.test(m)) return 'Casa';
    if (/\bfora\b/.test(m)) return 'Fora';
    return 'Golos / outros';
  }

  /** Estatísticas agrupadas. keyFn pode devolver uma string ou array de chaves. */
  function groupStats(bets, keyFn) {
    const groups = {};
    bets.forEach((b) => {
      const keys = [].concat(keyFn(b));
      keys.forEach((k) => { (groups[k] ||= []).push(b); });
    });
    return Object.entries(groups).map(([name, list]) => ({ name, ...summary(list) }));
  }

  const ODD_BUCKETS = [
    { label: '< 1.50', min: 0, max: 1.5 },
    { label: '1.50–1.69', min: 1.5, max: 1.7 },
    { label: '1.70–1.89', min: 1.7, max: 1.9 },
    { label: '1.90–2.09', min: 1.9, max: 2.1 },
    { label: '≥ 2.10', min: 2.1, max: Infinity }
  ];

  function oddsStats(bets) {
    return ODD_BUCKETS.map((bk) => ({
      label: bk.label,
      ...summary(bets.filter((b) => b.odd >= bk.min && b.odd < bk.max))
    }));
  }

  return {
    round2, monthKey, STATUS_LABEL, calcProfit, isResolved, isWin, isLoss,
    sortChrono, monthly, stakeFor, summary, unitsProfit, drawdown, bankSeries, streaks, sideOf,
    groupStats, oddsStats
  };
})();
