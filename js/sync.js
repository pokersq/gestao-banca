/* =========================================================
   sync.js — gravação automática (cifrada) no repositório GitHub
   Cada alteração → data.enc.json é cifrado no dispositivo e gravado
   no repositório através da API do GitHub (token só deste repositório).
   ========================================================= */
const Sync = (() => {
  const CFG_KEY = 'gestaoBanca.gh';
  const DIRTY_KEY = 'gestaoBanca.dirty';
  const FILE = 'data.enc.json';
  const DEBOUNCE_MS = 3000;

  let vault = null;          // { keyB64, salt, iter } da sessão desbloqueada
  let timer = null, busy = false, again = false;
  let status = { state: 'off', at: null, msg: '' };
  const listeners = [];

  /* ---------- Configuração ---------- */
  function config() {
    try { const c = JSON.parse(localStorage.getItem(CFG_KEY)); return c && c.token ? c : null; }
    catch { return null; }
  }
  const setConfig = (c) => localStorage.setItem(CFG_KEY, JSON.stringify(c));
  const clearConfig = () => { localStorage.removeItem(CFG_KEY); setStatus('off'); };
  const isDirty = () => localStorage.getItem(DIRTY_KEY) === '1';
  const setKey = (keyB64, salt, iter) => { vault = { keyB64, salt, iter }; };
  const hasKey = () => !!vault;
  const enabled = () => !!(config() && vault);

  function setStatus(state, msg = '', stamp = true) {
    status = { state, msg, at: state === 'ok' && stamp ? new Date() : status.at };
    listeners.forEach((fn) => fn(status));
  }
  const onStatus = (fn) => { listeners.push(fn); fn(status); };
  const getStatus = () => status;

  /* ---------- API GitHub ---------- */
  function api(cfg, path, opts = {}) {
    const base = cfg.api || 'https://api.github.com'; // cfg.api só é usado em testes
    return fetch(`${base}/repos/${cfg.owner}/${cfg.repo}${path}`, {
      cache: 'no-store',
      ...opts,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.headers || {})
      }
    });
  }

  function apiError(r) {
    if (r.status === 401) return 'Token inválido ou expirado';
    if (r.status === 403) return 'Sem permissão (o token precisa de "Contents: Read and write")';
    if (r.status === 404) return 'Repositório não encontrado (ou o token não lhe tem acesso)';
    return `Erro do GitHub (${r.status})`;
  }

  /** Testa o acesso antes de guardar a configuração. */
  async function test(cfg) {
    const r = await api(cfg, '');
    if (!r.ok) throw new Error(apiError(r));
    const repo = await r.json();
    if (repo.permissions && !repo.permissions.push) throw new Error('O token só tem leitura — precisa de "Contents: Read and write"');
    return repo.default_branch;
  }

  /** Versão mais recente do ficheiro cifrado, diretamente do repositório (sem cache do Pages). */
  async function fetchRemote() {
    const cfg = config();
    if (!cfg) throw new Error('sem configuração');
    const r = await api(cfg, `/contents/${FILE}?ref=${encodeURIComponent(cfg.branch)}`, {
      headers: { Accept: 'application/vnd.github.raw+json' }
    });
    if (!r.ok) throw new Error(apiError(r));
    return r.json();
  }

  /** Versão do GitHub em que este dispositivo se baseou (updatedAt). */
  const BASE_KEY = 'gestaoBanca.base';
  const getBase = () => +(localStorage.getItem(BASE_KEY) || 0);
  const setBase = (t) => localStorage.setItem(BASE_KEY, String(t || 0));

  /** sha atual do ficheiro e a data (updatedAt) da versão que lá está. */
  async function currentRemote(cfg) {
    const r = await api(cfg, `/contents/${FILE}?ref=${encodeURIComponent(cfg.branch)}`);
    if (r.status === 404) return { sha: null, updatedAt: 0 };
    if (!r.ok) throw new Error(apiError(r));
    const j = await r.json();
    let updatedAt = 0;
    try {
      const payload = JSON.parse(atob((j.content || '').replace(/\s/g, '')));
      const data = await Vault.decryptWithKey(payload, vault.keyB64);
      updatedAt = data.format === 2 ? data.updatedAt || 0 : 0;
    } catch { /* ficheiro grande (sem content) ou cifrado com outra palavra-passe */ }
    return { sha: j.sha, updatedAt };
  }

  class ConflictError extends Error {}

  /** Cifra o estado atual e grava-o no repositório. */
  async function push() {
    const cfg = config();
    if (!cfg || !vault) return;
    const st = Store.get();
    const body = {
      format: 2,
      updatedAt: st.updatedAt || Date.now(),
      state: { settings: st.settings, bets: st.bets, nextId: st.nextId, moves: st.moves || [] }
    };
    const payload = await Vault.encryptWithKey(body, vault.keyB64, vault.salt, vault.iter);
    const content = btoa(JSON.stringify(payload)); // payload só tem ASCII
    const when = new Date().toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });

    for (let attempt = 0; attempt < 2; attempt++) {
      const remote = await currentRemote(cfg);
      // Outro dispositivo gravou uma versão mais recente desde que esta foi carregada: não escrever por cima
      if (remote.updatedAt > getBase() && remote.updatedAt !== body.updatedAt) throw new ConflictError();
      const sha = remote.sha;
      const r = await api(cfg, `/contents/${FILE}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: `Atualizar apostas (${when})`, content, branch: cfg.branch, ...(sha ? { sha } : {}) })
      });
      if (r.ok) { setBase(body.updatedAt); return; }
      if ((r.status === 409 || r.status === 422) && attempt === 0) continue; // sha mudou entretanto
      throw new Error(apiError(r));
    }
  }

  async function run() {
    clearTimeout(timer); timer = null;
    if (!enabled()) return;
    if (busy) { again = true; return; }
    busy = true;
    setStatus('saving');
    try {
      await push();
      localStorage.removeItem(DIRTY_KEY);
      setStatus('ok');
    } catch (e) {
      console.warn('Sincronização falhou:', e);
      const offline = !navigator.onLine || e instanceof TypeError; // TypeError = pedido não chegou ao GitHub
      setStatus('error', e instanceof ConflictError
        ? 'o GitHub tem uma versão mais recente, gravada noutro dispositivo. Fecha e volta a abrir a app para escolheres qual manter'
        : offline ? 'sem ligação — grava sozinho quando voltares a ter rede' : e.message);
    } finally {
      busy = false;
      if (again) { again = false; run(); }
    }
  }

  /** Chamado a cada alteração: marca como pendente e grava daqui a uns segundos. */
  function schedule() {
    localStorage.setItem(DIRTY_KEY, '1');
    if (!enabled()) return;
    setStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(run, DEBOUNCE_MS);
  }

  /** Estado inicial ao abrir a app. */
  function refreshStatus() {
    setStatus(!enabled() ? 'off' : isDirty() ? 'pending' : 'ok', '', false);
  }

  const flush = () => { if (enabled() && (timer || isDirty())) run(); };

  // Ao sair da app ou voltar a ter rede, grava o que estiver pendente
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('online', flush);

  return { getBase, setBase, refreshStatus, config, setConfig, clearConfig, setKey, hasKey, enabled, isDirty, test, fetchRemote, schedule, flush, run, onStatus, getStatus };
})();
