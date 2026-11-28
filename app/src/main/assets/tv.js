// Puntero con el mando (para las páginas de Twitch y como reserva en la web).
(function () {
  if (window.__tvPointer) return;
  window.__tvPointer = true;

  // =====================================================================
  //  Puntero (modo ratón) dibujado y manejado por la propia página
  // =====================================================================
  var cur = { x: innerWidth / 2, y: innerHeight / 2, on: false, el: null, hideT: null, last: null };

  function host() {
    return document.body;
  }

  function ensureCur() {
    if (!cur.el) {
      var d = document.createElement('div');
      d.id = 'tv-cursor';
      d.style.cssText = 'position:fixed;left:0;top:0;width:24px;height:24px;margin:-12px 0 0 -12px;' +
        'border-radius:50%;background:#fff;border:3px solid #9146ff;box-sizing:border-box;' +
        'z-index:2147483647;pointer-events:none;display:none;transition:opacity .25s;';
      cur.el = d;
    }
    var h = host();
    if (cur.el.parentNode !== h) h.appendChild(cur.el);
    return cur.el;
  }

  function showCur() {
    var e = ensureCur();
    e.style.display = 'block';
    e.style.opacity = '1';
    e.style.left = cur.x + 'px';
    e.style.top = cur.y + 'px';
    clearTimeout(cur.hideT);
    cur.hideT = setTimeout(function () { if (cur.el) cur.el.style.opacity = '0'; }, 3000);
  }

  function fire(el, type, extra) {
    var o = { bubbles: true, cancelable: true, view: window, clientX: cur.x, clientY: cur.y,
              screenX: cur.x, screenY: cur.y, button: 0, buttons: 0,
              pointerId: 1, pointerType: 'mouse', isPrimary: true };
    if (extra) for (var k in extra) o[k] = extra[k];
    var ev;
    try {
      ev = type.indexOf('pointer') === 0 ? new PointerEvent(type, o) : new MouseEvent(type, o);
    } catch (_) {
      ev = new MouseEvent(type, o);
    }
    el_dispatch(el, ev);
  }
  function el_dispatch(el, ev) { try { el.dispatchEvent(ev); } catch (_) {} }

  function hoverUpdate() {
    var t = document.elementFromPoint(cur.x, cur.y);
    if (!t) return null;
    if (t !== cur.last) {
      if (cur.last) {
        fire(cur.last, 'pointerout', { relatedTarget: t });
        fire(cur.last, 'mouseout', { relatedTarget: t });
        fire(cur.last, 'mouseleave', { bubbles: false, relatedTarget: t });
      }
      fire(t, 'pointerover', { relatedTarget: cur.last });
      fire(t, 'mouseover', { relatedTarget: cur.last });
      fire(t, 'mouseenter', { bubbles: false, relatedTarget: cur.last });
      cur.last = t;
    }
    fire(t, 'pointermove');
    fire(t, 'mousemove');
    return t;
  }

  function scrollAt(sign) {
    var t = document.elementFromPoint(cur.x, cur.y);
    var amt = sign * Math.max(120, innerHeight * 0.25);
    while (t && t !== document.body && t !== document.documentElement) {
      var cs = getComputedStyle(t);
      if (/(auto|scroll)/.test(cs.overflowY) && t.scrollHeight > t.clientHeight + 2) {
        var before = t.scrollTop;
        t.scrollTop += amt;
        if (t.scrollTop !== before) return;
      }
      t = t.parentElement;
    }
    window.scrollBy(0, amt);
  }

  window.__tvCur = function (dir, rep) {
    if (!cur.on) return;
    var step = Math.max(10, innerWidth * 0.012) * (1 + Math.min(rep || 0, 20) * 0.25);
    var oy = cur.y;
    if (dir === 'left') cur.x -= step;
    else if (dir === 'right') cur.x += step;
    else if (dir === 'up') cur.y -= step;
    else if (dir === 'down') cur.y += step;
    cur.x = Math.max(0, Math.min(cur.x, innerWidth - 1));
    cur.y = Math.max(0, Math.min(cur.y, innerHeight - 1));
    if ((dir === 'up' || dir === 'down') && cur.y === oy) scrollAt(dir === 'up' ? -1 : 1);
    showCur();
    hoverUpdate();
    try { TVBridge.hover(cur.x / innerWidth, cur.y / innerHeight); } catch (_) {}
  };

  window.__tvCurClick = function () {
    if (!cur.on) return;
    showCur();
    var t = hoverUpdate();
    if (!t) return;
    fire(t, 'pointerdown', { buttons: 1 });
    fire(t, 'mousedown', { buttons: 1 });
    try {
      var f = t.closest ? t.closest('input,textarea,select,button,a,[tabindex]') : null;
      (f || t).focus();
      var box = t.closest ? t.closest('input,textarea') : null;
      if (box && !/^(button|submit|checkbox|radio)$/.test(box.type)) TVBridge.keyboard();
    } catch (_) {}
    fire(t, 'pointerup');
    fire(t, 'mouseup');
    fire(t, 'click');
  };

  window.__tvCursorMode = function (on) {
    cur.on = !!on;
    if (cur.on) {
      showCur();
    } else {
      clearTimeout(cur.hideT);
      if (cur.el) cur.el.style.display = 'none';
    }
  };

  // =====================================================================
  //  Pantalla completa dentro de la página (solo en la web). La ventana ya
  //  ocupa toda la tele: el reproductor se estira hasta llenarla.
  // =====================================================================
  if (location.hostname !== 'twitchunblock-web.pages.dev' && location.hostname !== 'localhost') return;

  // La web da su aspecto de pantalla completa con ":fullscreen", que aquí no se
  // activa: se copian esas reglas para la clase ".tv-fs".
  var copied = false;
  function copyFsRules() {
    if (copied) return;
    var out = [];
    function walk(rules, wrap) {
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.selectorText) {
          if (/:fullscreen|:-webkit-full-screen/.test(r.selectorText)) {
            var css = r.selectorText.replace(/:-webkit-full-screen|:fullscreen/g, '.tv-fs') +
              '{' + r.style.cssText + '}';
            out.push(wrap(css));
          }
        } else if (r.media && r.cssRules) {
          walk(r.cssRules, (function (m, w) {
            return function (c) { return w('@media ' + m + '{' + c + '}'); };
          })(r.media.mediaText, wrap));
        }
      }
    }
    for (var i = 0; i < document.styleSheets.length; i++) {
      try { walk(document.styleSheets[i].cssRules, function (c) { return c; }); } catch (_) {}
    }
    if (!out.length) return;
    var st = document.createElement('style');
    st.textContent = out.join('\n');
    document.head.appendChild(st);
    copied = true;
  }

  var fs = { el: null, saved: [], htmlOverflow: null };
  var RESET = { 'transform': 'none', 'filter': 'none', 'perspective': 'none', 'contain': 'none',
                'will-change': 'auto', 'backdrop-filter': 'none', 'clip-path': 'none' };
  var FSSTYLE = { 'position': 'fixed', 'left': '0', 'top': '0', 'right': '0', 'bottom': '0',
                  'width': '100vw', 'height': '100vh', 'max-width': 'none', 'max-height': 'none',
                  'margin': '0', 'z-index': '2147483646', 'background': '#000', 'transform': 'none' };

  function fsFire(el) {
    ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (n) {
      try { (el || document).dispatchEvent(new Event(n, { bubbles: true })); } catch (_) {}
    });
  }

  function fsNotify() {
    if (cur.on) showCur();
  }

  function fsEnter(el) {
    if (fs.el === el) return;
    copyFsRules();
    if (fs.el) fsExit();
    fs.el = el;
    fs.saved = [];
    var n = el;
    while (n && n !== document.body && n !== document.documentElement) {
      fs.saved.push([n, n.getAttribute('style')]);
      if (n !== el) {
        for (var k in RESET) n.style.setProperty(k, RESET[k], 'important');
      }
      n = n.parentElement;
    }
    for (var s in FSSTYLE) el.style.setProperty(s, FSSTYLE[s], 'important');
    el.classList.add('tv-fs');
    fs.htmlOverflow = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    fsFire(el);
    fsNotify();
  }

  function fsExit() {
    var el = fs.el;
    if (!el) return Promise.resolve();
    fs.el = null;
    fs.saved.forEach(function (pair) {
      if (pair[1] === null) pair[0].removeAttribute('style');
      else pair[0].setAttribute('style', pair[1]);
    });
    fs.saved = [];
    el.classList.remove('tv-fs');
    if (fs.htmlOverflow === null) document.documentElement.removeAttribute('style');
    else document.documentElement.setAttribute('style', fs.htmlOverflow);
    fsFire(el);
    fsNotify();
    return Promise.resolve();
  }

  function defGetter(obj, name, fn) {
    try { Object.defineProperty(obj, name, { get: fn, configurable: true }); } catch (_) {}
  }
  var ep = Element.prototype, dp = Document.prototype;
  ep.requestFullscreen = ep.webkitRequestFullscreen = function () { fsEnter(this); return Promise.resolve(); };
  defGetter(dp, 'fullscreenElement', function () { return fs.el; });
  defGetter(dp, 'webkitFullscreenElement', function () { return fs.el; });
  defGetter(dp, 'webkitCurrentFullScreenElement', function () { return fs.el; });
  defGetter(dp, 'fullscreenEnabled', function () { return true; });
  defGetter(dp, 'webkitFullscreenEnabled', function () { return true; });
  defGetter(dp, 'webkitIsFullScreen', function () { return !!fs.el; });
  dp.exitFullscreen = dp.webkitExitFullscreen = dp.webkitCancelFullScreen = function () { return fsExit(); };
  window.__tvExitFs = function () { if (fs.el) { fsExit(); return true; } return false; };
})();
