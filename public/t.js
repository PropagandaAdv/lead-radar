/*! visitor-hub tracker. Nessuna richiesta e nessuna scrittura locale prima di visitorHub.consent(true). */
(function () {
  try {
    var d = document, w = window, s = d.currentScript;
    if (!s || w.visitorHub) return;
    var site = s.getAttribute('data-site');
    if (!site) return;
    var ep = new URL(s.src).origin + '/api/collect';
    var KEY = 'vh_vid', bound = 0, on = false, vid = '', pid = '', path = '', active = 0, tick = 0, hb = 0, sent = 0;

    function rid() {
      var a = new Uint8Array(12);
      (w.crypto || w.msCrypto).getRandomValues(a);
      return Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
    }
    function utm() {
      var o = {}, p = new URLSearchParams(location.search), n = 0;
      ['source', 'medium', 'campaign', 'term', 'content'].forEach(function (k) {
        var v = p.get('utm_' + k);
        if (v) { o['utm_' + k] = v.slice(0, 200); n++; }
      });
      return n ? o : undefined;
    }
    function send(e) {
      try {
        var body = JSON.stringify({
          s: site, v: vid, p: pid, e: e, u: location.pathname, t: d.title.slice(0, 300),
          r: e === 'pv' && d.referrer ? d.referrer : undefined, a: active, m: e === 'pv' ? utm() : undefined
        });
        if (e !== 'pv' && navigator.sendBeacon) { navigator.sendBeacon(ep, new Blob([body], { type: 'text/plain' })); return; }
        fetch(ep, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'omit' }).catch(function () {});
      } catch (x) {}
    }
    function page() {
      if (pid && sent) send('end');
      pid = rid(); active = 0; path = location.pathname; sent = 1; send('pv');
    }
    function loop() {
      if (d.visibilityState === 'visible') active++;
      if (active && active - hb >= 15) { hb = active; send('hb'); }
    }
    function hide() { if (on && pid && d.visibilityState === 'hidden') send('end'); }
    function route() { if (on && location.pathname !== path) { hb = 0; page(); } }
    function patch(m) {
      var o = history[m];
      history[m] = function () { var r = o.apply(this, arguments); setTimeout(route, 0); return r; };
    }

    function start() {
      if (on) return;
      on = true;
      try { vid = sessionStorage.getItem(KEY) || ''; if (!vid) { vid = rid(); sessionStorage.setItem(KEY, vid); } } catch (x) { vid = rid(); }
      page();
      tick = setInterval(loop, 1000);
      if (bound) return;
      bound = 1;
      d.addEventListener('visibilitychange', hide);
      w.addEventListener('pagehide', function () { if (on) send('end'); });
      w.addEventListener('popstate', route);
      patch('pushState'); patch('replaceState');
    }
    function stop() {
      if (!on) return;
      on = false; clearInterval(tick);
      try { sessionStorage.removeItem(KEY); } catch (x) {}
    }

    w.visitorHub = { consent: function (ok) { if (ok === true) start(); else stop(); } };
  } catch (e) {}
})();
