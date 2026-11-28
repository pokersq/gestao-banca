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
  function monthly(bets, settings, moves = []) {
    const byMonth = {};
    bets.forEach((b) => { (byMonth[monthKey(b.date)] ||= []).push(b); });
    const movesByMonth = {};
    moves.forEach((m) => { (movesByMonth[monthKey(m.date)] ||= []).push(m); });

    const keys = [...new Set([...Object.keys(byMonth), ...Object.keys(movesByMonth)])].sort();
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
      const mv = movesByMonth[k] || [];
      const deposits = round2(mv.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0));
      const withdrawals = round2(-mv.filter((m) => m.amount < 0).reduce((s, m) => s + m.amount, 0));
      const net = round2(deposits - withdrawals);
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
        // Depósitos / levantamentos do mês: entram na banca final (e na stake do mês seguinte)
        deposits, withdrawals, moves: net,
        endBank: round2(bank + profit + net)
      };
      rows.push(row);
      bank += profit + net;
    }
    return rows;
  }

  /** Apostas resolvidas e movimentos por ordem de data (no mesmo dia, os movimentos primeiro). */
  function timeline(bets, moves) {
    const ev = [
      ...moves.map((m) => ({ date: m.date, order: 0, id: m.id, move: m, delta: m.amount })),
      ...bets.filter(isResolved).map((b) => ({ date: b.date, order: 1, id: b.id, bet: b, delta: b.profit }))
    ];
    return ev.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.id - b.id);
  }

  /** Totais de depósitos e levantamentos. */
  function movesTotal(moves = []) {
    const deposits = round2(moves.filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0));
    const withdrawals = round2(-moves.filter((m) => m.amount < 0).reduce((s, m) => s + m.amount, 0));
    return { deposits, withdrawals, net: round2(deposits - withdrawals) };
  }

  /** Lucro em unidades: cada aposta dividida pela stake (1u) do seu mês. */
  function unitsProfit(bets, rows) {
    const unit = Object.fromEntries(rows.map((r) => [r.key, r.stake]));
    return bets.filter(isResolved).reduce((s, b) => s + (unit[monthKey(b.date)] ? b.profit / unit[monthKey(b.date)] : 0), 0);
  }

  /** Queda da banca desde o ponto mais alto: máxima de sempre e atual. */
  function drawdown(bets, settings, moves = []) {
    let bank = settings.initialBank, peak = bank, max = 0, maxPct = 0;
    timeline(bets, moves).forEach((e) => {
      bank += e.delta;
      // Depositar ou levantar não é ganhar nem perder: desloca o pico pelo mesmo valor
      if (e.move) { peak += e.delta; return; }
      peak = Math.max(peak, bank);
      if (peak - bank > max) { max = peak - bank; maxPct = (peak - bank) / peak; }
    });
    return { max: round2(max), maxPct, cur: round2(peak - bank), curPct: peak ? (peak - bank) / peak : 0, peak: round2(peak) };
  }

  /** Stake de referência (1u) para a data indicada. */
  function stakeFor(date, bets, settings, moves = []) {
    const key = monthKey(date);
    const rows = monthly(bets, settings, moves);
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
  function bankSeries(bets, settings, moves = []) {
    let bank = settings.initialBank, capital = settings.initialBank;
    const pts = [{ date: null, value: round2(bank), capital: round2(capital) }];
    timeline(bets, moves).forEach((e) => {
      bank += e.delta;
      if (e.move) capital += e.delta;
      pts.push({ date: e.date, value: round2(bank), capital: round2(capital), bet: e.bet, move: e.move });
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
    sortChrono, monthly, stakeFor, summary, unitsProfit, drawdown, movesTotal, bankSeries, streaks, sideOf,
    groupStats, oddsStats
  };
})();
