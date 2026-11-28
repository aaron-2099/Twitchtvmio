// Se sirve en lugar de /config.js de la web, así que se ejecuta antes que ella.
// Inicio de sesión con código (el sistema oficial de Twitch para teles):
// el mismo identificador público y método que la app de tele del autor (webos/).
window.TU_CONFIG = { twitchClientId: '1e68ku2ehgzy5cy0di3xvfy82sxpf6' };
(function () {
  var CLIENT = window.TU_CONFIG.twitchClientId;
  var SCOPES = 'user:read:follows chat:read chat:edit';
  var SAVE = 'tu_app_session';     // { refresh, expires }
  var box = null, attempt = 0;

  function read() { try { return JSON.parse(localStorage.getItem(SAVE) || 'null'); } catch (_) { return null; } }
  function forget() { try { localStorage.removeItem(SAVE); } catch (_) {} }
  function keep(d) {
    localStorage.setItem('twitch_token', d.access_token);
    localStorage.setItem(SAVE, JSON.stringify({
      refresh: d.refresh_token, expires: Date.now() + (d.expires_in || 3600) * 1000 }));
    // La web lo pone al cerrar sesión; aquí sirve para saber si la cerraste tú.
    localStorage.removeItem('tu_force_verify');
  }
  // La petición la hace la app (síncrona): { status, data }. status 0 = sin red.
  function post(path, params) {
    try {
      var r = JSON.parse(TVBridge.twitch(path, new URLSearchParams(params).toString()));
      return { status: r.status, data: JSON.parse(r.body || '{}') };
    } catch (_) { return { status: 0, data: {} }; }
  }

  /** Renueva la sesión (el permiso de Twitch caduca a las pocas horas).
   *  true si la web había perdido la sesión y se ha recuperado. */
  function renew() {
    var s = read();
    if (!s || !s.refresh) return false;
    var has = Boolean(localStorage.getItem('twitch_token'));
    if (!has && localStorage.getItem('tu_force_verify') === '1') { forget(); return false; }
    if (has && s.expires - Date.now() > 30 * 60 * 1000) return false;
    var r = post('token', { client_id: CLIENT, grant_type: 'refresh_token', refresh_token: s.refresh });
    if (r.data.access_token) {
      if (!r.data.refresh_token) r.data.refresh_token = s.refresh;
      keep(r.data);
      return !has;
    }
    if (r.status === 400 || r.status === 401) forget();
    return false;
  }

  function line(text, css) {
    var p = document.createElement('div');
    p.textContent = text;
    p.style.cssText = 'margin:18px;' + css;
    box.appendChild(p);
  }
  function paint(code, address) {
    box.textContent = '';
    if (code) {
      line('En el móvil, entra en', 'font-size:36px');
      line(address, 'font-size:56px;font-weight:700;color:#bf94ff');
      line('y escribe este código', 'font-size:36px');
      line(code, 'font-size:110px;font-weight:800;letter-spacing:10px');
    } else if (address) line(address, 'font-size:40px');
    line('Pulsa Atrás para salir', 'font-size:26px;opacity:.7');
  }
  function close() {
    if (!box) return false;
    attempt++;
    box.remove();
    box = null;
    return true;
  }

  window.__tvLoginClose = close;
  window.__tvLogin = function () {
    if (box) return;
    var mine = ++attempt;
    box = document.createElement('div');
    box.id = 'tv-login';
    box.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;' +
      'background:#0e0e10;color:#fff;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;text-align:center;font-family:sans-serif;';
    document.body.appendChild(box);
    paint(null, 'Cargando…');
    setTimeout(function () {
      if (mine !== attempt) return;
      var r = post('device', { client_id: CLIENT, scopes: SCOPES });
      var d = r.data;
      if (!d.device_code || !d.user_code) {
        paint(null, 'No se ha podido pedir el código (' + (d.message || r.status) + ')');
        return;
      }
      var uri = String(d.verification_uri || 'https://www.twitch.tv/activate')
        .replace(/^https?:\/\/(www\.)?/, '').replace(/\?.*$/, '');
      paint(d.user_code, uri);
      var wait = Math.max(1, d.interval || 5);
      var end = Date.now() + (d.expires_in || 1800) * 1000;
      (function poll() {
        setTimeout(function () {
          if (mine !== attempt) return;
          if (Date.now() > end) { paint(null, 'El código ha caducado. Sal y vuelve a entrar.'); return; }
          var t = post('token', { client_id: CLIENT, scopes: SCOPES, device_code: d.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
          if (t.data.access_token) { keep(t.data); location.reload(); return; }
          var msg = String(t.data.message || '').toLowerCase();
          if (msg.indexOf('slow_down') >= 0) wait += 5;
          else if (msg && msg.indexOf('authorization_pending') < 0) {
            paint(null, 'Twitch no ha aceptado el código (' + msg + ')');
            return;
          }
          poll();
        }, wait * 1000);
      })();
    }, 50);
  };

  // Con la pantalla del código abierta, las teclas no llegan a la web de detrás.
  // (Se registra antes que la web, por eso puede pararlas.)
  window.addEventListener('keydown', function (e) {
    if (!box) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') close();
  }, true);

  renew();
  setInterval(function () {
    var watch = document.getElementById('watch');
    // Si se recupera una sesión perdida, se recarga (nunca durante un vídeo).
    if (renew() && (!watch || watch.hidden)) location.reload();
  }, 5 * 60 * 1000);
})();
