// The «phone» page of the demo: the app is shown inside a phone frame at the real size of a phone, so its phone layout is what visitors see.
// The page and the app share one address, so the demo account is signed in by writing the same keys the sign-in page writes.
(function () {
  var frame = document.getElementById('frame');
  var phone = document.getElementById('phone');
  var stage = document.getElementById('stage');
  var loading = document.getElementById('loading');
  var W = 390, H = 844; // the screen of the phone (what the app sees)
  var PAD = 14;

  function fit() {
    var availH = window.innerHeight - 36;
    var availW = window.innerWidth - 36 - (window.innerWidth > 900 ? 420 : 0);
    var totalW = W + PAD * 2, totalH = H + PAD * 2;
    var k = Math.min(1, availH / totalH, availW / totalW);
    phone.style.width = totalW + 'px';
    phone.style.height = totalH + 'px';
    phone.style.transform = 'scale(' + k + ')';
    stage.style.width = totalW * k + 'px';
    stage.style.height = totalH * k + 'px';
  }

  function signIn() {
    return fetch('/api/demo/info', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var a = d && d.accounts && d.accounts[0];
        if (!a) throw new Error('not a demo');
        return fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: a.identifier, password: a.password }) });
      })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.token) throw new Error('no token');
        try {
          localStorage.setItem('app_token_v6', j.token);
          localStorage.setItem('admin_session_auth_v5', '1');
          localStorage.setItem('hoormand_notice_version', '9.9.9');
          sessionStorage.setItem('hoormand_funnel_intro', String(j.token).slice(-10));
        } catch (e) { /* storage unavailable */ }
      });
  }

  function load() {
    loading.style.display = 'flex';
    loading.textContent = 'در حال آماده‌سازی…';
    signIn()
      .catch(function () { /* the sign-in page of the app is shown instead */ })
      .then(function () {
        frame.onload = function () { setTimeout(function () { loading.style.display = 'none'; }, 700); };
        frame.src = '/?phone=' + Date.now();
      });
  }

  // the quick list: a button for each part of the app; it presses the same button of the phone's own bottom menu inside the frame
  var SECTIONS = ['امور اداری', 'نامه‌ها', 'وظایف', 'مشتریان', 'سپیدار', 'انبار', 'گارانتی', 'پشتیبانی', 'تماس‌ها', 'گزارشات'];
  var secBox = document.getElementById('sections');
  SECTIONS.forEach(function (name) {
    var b = document.createElement('button');
    b.textContent = name;
    b.onclick = function () {
      try {
        var d = frame.contentDocument;
        var t = [].slice.call(d.querySelectorAll('nav button[aria-label]')).filter(function (x) { return x.getAttribute('aria-label') === name; })[0];
        if (t) t.click();
        var sc = d.querySelector('[data-shell-scroll]') || d.scrollingElement;
        if (sc) sc.scrollTop = 0;
      } catch (e) { /* the app is still loading */ }
    };
    secBox.appendChild(b);
  });

  document.getElementById('restart').onclick = function () {
    try { localStorage.removeItem('app_token_v6'); } catch (e) { /* storage unavailable */ }
    load();
  };
  document.getElementById('full').onclick = function () {
    var el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen();
  };
  var sizes = document.getElementById('sizes');
  sizes.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    [].forEach.call(sizes.children, function (x) { x.classList.toggle('on', x === b); });
    W = Number(b.dataset.w);
    H = Number(b.dataset.h);
    fit();
  });
  window.addEventListener('resize', fit);
  fit();
  load();
})();
