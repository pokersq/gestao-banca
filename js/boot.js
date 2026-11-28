/* =========================================================
   boot.js — arranque
   - Local (com js/data.js): abre logo.
   - Publicado (sem data.js): pede a palavra-passe e decifra data.enc.json.
   ========================================================= */
const Boot = (() => {
  const KEY_STORE = 'gestaoBanca.key';
  const DATA_KEY = 'gestaoBanca.v1';
  const $ = (s) => document.querySelector(s);

  function start(data) {
    if (data) {
      window.SEED_VERSION = data.version;
      window.SEED_BETS = data.bets;
      window.SEED_SETTINGS = data.settings;
      window.PUBLISHED = true;
    }
    document.body.classList.remove('locked');
    $('#lock').hidden = true;
    startApp();
  }

  function forget() {
    localStorage.removeItem(KEY_STORE);
    localStorage.removeItem(DATA_KEY);
  }

  function showError(msg) {
    const err = $('#lockError');
    err.textContent = msg;
    err.hidden = false;
  }

  async function run() {
    if (typeof SEED_BETS !== 'undefined') { start(null); return; }

    document.body.classList.add('locked');
    $('#lock').hidden = false;

    let payload;
    try {
      const r = await fetch('data.enc.json', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      payload = await r.json();
    } catch (e) {
      showError('Não foi possível carregar os dados (data.enc.json).');
      $('#lockForm').hidden = true;
      return;
    }

    const saved = localStorage.getItem(KEY_STORE);
    if (saved) {
      try { start(await Vault.decryptWithKey(payload, saved)); return; }
      catch { localStorage.removeItem(KEY_STORE); } // dados republicados com outra palavra-passe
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
        start(data);
      } catch {
        showError('Palavra-passe incorreta.');
        $('#lockPass').select();
      } finally { btn.disabled = false; btn.textContent = 'Desbloquear'; }
    });
  }

  document.addEventListener('DOMContentLoaded', run);
  return { forget };
})();
