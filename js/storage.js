/* =========================================================
   storage.js — persistência em localStorage + backup JSON
   ========================================================= */
const Store = (() => {
  const KEY = 'gestaoBanca.v1';
  const DEFAULT_SETTINGS = { initialBank: 100, stakePct: 2 };

  let state = null;

  /** Converte as apostas dos blocos de notas (data.js) para o modelo da app. */
  function buildSeed(settings) {
    const bets = SEED_BETS.map(([date, competition, home, away, market, odd, stake, profit, status], i) => {
      const pending = profit === null;
      return {
        id: i + 1,
        date, competition, home, away, market,
        odd, stake,
        profit: pending ? 0 : profit,
        units: 1,
        // 9.º campo opcional (dados publicados): estado exato, ex. ½ ganha
        status: status || (pending ? 'pending' : profit > 0 ? 'won' : profit < 0 ? 'lost' : 'void'),
        manual: !pending, // valores históricos mantidos tal como registados; pendentes calculam pela odd
        seed: true
      };
    });
    // Unidades = entrada ÷ stake de referência do mês
    const rows = Bank.monthly(bets, settings);
    const stakeByMonth = Object.fromEntries(rows.map((r) => [r.key, r.stake]));
    bets.forEach((b) => {
      const ref = stakeByMonth[Bank.monthKey(b.date)];
      b.units = ref ? Bank.round2(b.stake / ref) : 1;
    });
    return bets;
  }

  function freshState() {
    const settings = { ...DEFAULT_SETTINGS, ...(window.SEED_SETTINGS || {}) };
    const bets = buildSeed(settings);
    return { version: 1, seedVersion: SEED_VERSION, settings, bets, nextId: bets.length + 1, moves: [] };
  }

  const betKey = (b) => `${b.date}|${b.home}|${b.away}|${b.market}`.toLowerCase();

  /**
   * Os blocos de notas foram atualizados (data.js mudou): substitui as apostas
   * importadas pelas novas, mantendo:
   *  - as apostas registadas no site (que não vieram dos blocos de notas);
   *  - resultados marcados no site para apostas que nos blocos ainda estão pendentes.
   * Apostas do site que agora também existem nos blocos de notas não são duplicadas.
   */
  function syncSeed(old) {
    const legacy = !old.seedVersion; // versão inicial: não havia marca "seed"
    const isOldSeed = (b) => b.seed || (legacy && b.manual === true && b.id <= 578);
    const oldByKey = new Map(old.bets.map((b) => [betKey(b), b]));

    const seed = buildSeed(old.settings);
    const seedKeys = new Set(seed.map(betKey));

    seed.forEach((b) => {
      const prev = oldByKey.get(betKey(b));
      if (b.status === 'pending' && prev && prev.status !== 'pending') {
        Object.assign(b, { status: prev.status, profit: prev.profit, manual: prev.manual });
      }
    });

    const own = old.bets.filter((b) => !isOldSeed(b) && !seedKeys.has(betKey(b)));
    const bets = [...seed, ...own.map((b, i) => ({ ...b, id: seed.length + i + 1, seed: false }))];
    return { ...old, seedVersion: SEED_VERSION, bets, nextId: bets.length + 1 };
  }

  function readLocal() {
    try {
      const parsed = JSON.parse(localStorage.getItem(KEY));
      return validate(parsed) ? parsed : null;
    } catch { return null; }
  }

  /**
   * Carrega os dados.
   * remote = { updatedAt, state } quando os dados vêm sincronizados do GitHub:
   * fica a versão mais recente (a do dispositivo, se tiver alterações por gravar).
   */
  function load(remote) {
    if (remote) {
      const local = readLocal();
      if (!local || (remote.updatedAt || 0) > (local.updatedAt || 0)) {
        const bets = remote.state.bets || [];
        state = {
          version: 1,
          seedVersion: local ? local.seedVersion : null,
          settings: remote.state.settings,
          bets,
          nextId: Math.max(remote.state.nextId || 0, ...bets.map((b) => b.id + 1), 1),
          moves: remote.state.moves || [],
          updatedAt: remote.updatedAt
        };
        save();
      } else {
        state = local;
      }
      state.moves ||= [];
      return state;
    }

    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (validate(parsed)) {
          state = parsed.seedVersion === SEED_VERSION ? parsed : syncSeed(parsed);
          if (state !== parsed) save();
          state.moves ||= [];
          return state;
        }
      }
    } catch (e) { console.warn('Erro a ler dados guardados:', e); }
    state = freshState();
    save();
    return state;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { console.error('Erro a guardar:', e); }
  }

  function validate(obj) {
    return obj && Array.isArray(obj.bets) && obj.settings &&
      typeof obj.settings.initialBank === 'number' && typeof obj.settings.stakePct === 'number';
  }

  const get = () => state;

  /* Alterações feitas pelo utilizador: marcam a hora e avisam quem está à escuta (sincronização). */
  const listeners = [];
  const onCommit = (fn) => listeners.push(fn);
  function commit() {
    state.updatedAt = Date.now();
    save();
    listeners.forEach((fn) => fn(state));
  }

  function addBet(bet) {
    bet.id = state.nextId++;
    state.bets.push(bet);
    commit();
    return bet;
  }

  function updateBet(id, patch) {
    const b = state.bets.find((x) => x.id === id);
    if (b) { Object.assign(b, patch); commit(); }
    return b;
  }

  function deleteBet(id) {
    state.bets = state.bets.filter((x) => x.id !== id);
    commit();
  }

  /** Depósito (valor positivo) ou levantamento (valor negativo) da banca. */
  function addMove(move) {
    state.moves ||= [];
    move.id = Math.max(0, ...state.moves.map((m) => m.id)) + 1;
    state.moves.push(move);
    commit();
    return move;
  }

  function deleteMove(id) {
    state.moves = (state.moves || []).filter((m) => m.id !== id);
    commit();
  }

  function setSettings(s) {
    state.settings = { ...state.settings, ...s };
    commit();
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = `gestao-banca-${d}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function importJSON(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const obj = JSON.parse(reader.result);
          if (!validate(obj)) throw new Error('Ficheiro inválido');
          obj.nextId = Math.max(0, ...obj.bets.map((b) => b.id)) + 1;
          obj.moves ||= [];
          state = obj;
          commit();
          resolve(state);
        } catch (e) { reject(e); }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  function reset() {
    state = freshState();
    commit();
    return state;
  }

  /** Apostas atuais no formato de data.js (para publicar cifrado). */
  function toSeedRows() {
    return Bank.sortChrono(state.bets).map((b) => [
      b.date, b.competition, b.home, b.away, b.market, b.odd, b.stake,
      b.status === 'pending' ? null : b.profit, b.status
    ]);
  }

  /** Apaga os dados guardados neste browser. */
  function clearLocal() { localStorage.removeItem(KEY); state = null; }

  return { load, save, get, onCommit, toSeedRows, clearLocal, addBet, updateBet, deleteBet, addMove, deleteMove, setSettings, exportJSON, importJSON, reset };
})();
