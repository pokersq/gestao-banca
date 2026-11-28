/* =========================================================
   boot.js — arranque
   - Local (com js/data.js): abre logo.
   - Publicado (sem data.js): pede a palavra-passe e decifra data.enc.json.
     Com a sincronização ligada, lê a versão mais recente diretamente do
     repositório GitHub (o GitHub Pages pode demorar a atualizar).
   ========================================================= */
const Boot = (() => {
  const KEY_STORE = 'gestaoBanca.key';
  const DATA_KEY = 'gestaoBanca.v1';
  const $ = (s) => document.querySelector(s);

  /** Pergunta com dois botões, usando o modal da app. */
  function ask(title, text, yes, no) {
    return new Promise((resolve) => {
      $('#modalTitle').textContent = title;
      $('#modalText').textContent = text;
      $('#modalYes').textContent = yes;
      $('#modalNo').textContent = no;
      $('#modalYes').className = 'btn btn-primary';
      $('#modal').hidden = false;
      const done = (v) => {
        $('#modal').hidden = true;
        $('#modalYes').onclick = $('#modalNo').onclick = null;
        $('#modalYes').className = 'btn btn-danger';
        $('#modalNo').textContent = 'Cancelar';
        resolve(v);
      };
      $('#modalYes').onclick = () => done(true);
      $('#modalNo').onclick = () => done(false);
    });
  }

  /**
   * Há alterações neste dispositivo por gravar E o GitHub tem uma versão mais recente
   * (gravada noutro dispositivo)? Então pergunta qual manter, em vez de perder uma delas sem aviso.
   */
  async function resolveConflict(data) {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(DATA_KEY)); } catch { /* sem dados locais */ }
    const dirty = localStorage.getItem('gestaoBanca.dirty') === '1';
    const base = Sync.getBase() || (local && local.updatedAt) || 0;
    const remote = { updatedAt: data.updatedAt, state: data.state };
    if (!local || !dirty || !((data.updatedAt || 0) > base)) return remote;

    const when = new Date(data.updatedAt).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
    const keepLocal = await ask('Há duas versões diferentes',
      `Este dispositivo tem alterações que ainda não foram gravadas no GitHub, mas entretanto foi gravada lá uma versão mais recente (${when}), noutro dispositivo. ` +
      `Neste dispositivo: ${local.bets.length} apostas · no GitHub: ${data.state.bets.length} apostas. ` +
      'A versão que não escolheres fica guardada no histórico do GitHub ou numa cópia neste dispositivo.',
      'Manter a deste dispositivo', 'Usar a do GitHub');
    if (keepLocal) return { updatedAt: 0, state: data.state }; // a local ganha e vai ser gravada no GitHub
    localStorage.setItem('gestaoBanca.discarded', JSON.stringify(local)); // cópia de segurança
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem('gestaoBanca.dirty');
    return remote;
  }

  async function start(data, payload, keyB64) {
    $('#lock').hidden = true; // o modal de escolha (se houver) aparece por cima da app
    if (data) {
      window.PUBLISHED = true;
      Sync.setKey(keyB64, payload.salt, payload.iter);
      if (data.format === 2) {
        // Formato sincronizado: estado completo
        window.REMOTE = await resolveConflict(data);
        Sync.setBase(data.updatedAt);
      } else {
        // Formato publicado a partir do PC (linhas como em data.js)
        window.SEED_VERSION = data.version;
        window.SEED_BETS = data.bets;
        window.SEED_SETTINGS = data.settings;
      }
    }
    document.body.classList.remove('locked');
    $('#lock').hidden = true;
    startApp();
  }

  function forget() {
    localStorage.removeItem(KEY_STORE);
    localStorage.removeItem(DATA_KEY);
    localStorage.removeItem('gestaoBanca.dirty');
    localStorage.removeItem(PAYLOAD_KEY);
    localStorage.removeItem('gestaoBanca.base');
    localStorage.removeItem('gestaoBanca.discarded');
    Sync.clearConfig();
  }

  function showError(msg) {
    const err = $('#lockError');
    err.textContent = msg;
    err.hidden = false;
  }

  /** Última versão cifrada que este dispositivo conseguiu ler (para abrir sem rede). */
  const PAYLOAD_KEY = 'gestaoBanca.payload';

  async function fetchOnline() {
    if (Sync.config()) {
      try { return await Sync.fetchRemote(); }
      catch (e) { console.warn('GitHub indisponível, a usar a cópia do site:', e); }
    }
    const r = await fetch('data.enc.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }

  async function fetchPayload() {
    try {
      const p = await fetchOnline();
      try { localStorage.setItem(PAYLOAD_KEY, JSON.stringify(p)); } catch { /* sem espaço: não é grave */ }
      return p;
    } catch (e) {
      // Sem rede: usa a última cópia cifrada guardada neste dispositivo
      const saved = localStorage.getItem(PAYLOAD_KEY);
      if (saved) { window.OFFLINE = true; return JSON.parse(saved); }
      throw e;
    }
  }

  async function run() {
    if (typeof SEED_BETS !== 'undefined') { start(null); return; }

    document.body.classList.add('locked');
    $('#lock').hidden = false;

    let payload;
    try { payload = await fetchPayload(); }
    catch (e) {
      showError('Não foi possível carregar os dados (data.enc.json).');
      $('#lockForm').hidden = true;
      return;
    }

    const saved = localStorage.getItem(KEY_STORE);
    if (saved) {
      let data = null;
      try { data = await Vault.decryptWithKey(payload, saved); }
      catch { localStorage.removeItem(KEY_STORE); }
      if (data) { await start(data, payload, saved); return; } // dados republicados com outra palavra-passe
    }

    $('#lockPass').focus();
    $('#lockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#lockBtn');
      btn.disabled = true; btn.textContent = 'A desbloquear…';
      $('#lockError').hidden = true;
      try {
        const { data, keyB64 } = await Vault.decrypt(payload, $('#lockPass').value);
        if ($('#lockRemember').checked) localStorage.setItem(KEY_STORE, keyB64);
        $('#lockPass').value = '';
        await start(data, payload, keyB64);
      } catch {
        showError('Palavra-passe incorreta.');
        $('#lockPass').select();
      } finally { btn.disabled = false; btn.textContent = 'Desbloquear'; }
    });
  }

  document.addEventListener('DOMContentLoaded', run);
  return { forget };
})();
