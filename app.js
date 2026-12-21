/* 신대륙 출입 — 기사님 전용 앱 (sdr-visit.github.io)
 *
 * 그룹웨어(newcontinental.github.io)와 주소가 달라서, 휴대폰 브라우저가 저장공간을 완전히 따로 쓴다.
 * 그래서 이 앱은 그룹웨어 로그인 정보에 손이 닿지 않는다. 이 앱도 그룹웨어 저장공간을 찾지 않는다.
 *
 * 하는 일
 *  ① 앱 안 카메라로 사무실 QR 찍기 (휴대폰 자체 QR 읽기 기능, 없으면 이 저장소에 함께 둔 jsQR.js)
 *  ② 그룹웨어 출입 등록 화면(구글)을 앱 안에 띄우기
 *  ③ 등록된 출입증을 이 휴대폰에 기억 → 앱을 닫았다 열어도 바로 출입증과 퇴장 버튼
 *  ④ 퇴장: 기억한 출입증 확인 코드로 그룹웨어 화면에 퇴장을 요청
 *  ⑤ 위치: 그룹웨어 화면이 물으면 휴대폰 위치를 한 번 받아 그 화면에만 건넨다 (좌표는 이 앱에 저장하지 않음).
 *     입차 등록 때는 허용 창을 띄우고, 자동 퇴장 확인 때는 이미 허용한 경우에만 조용히 받는다.
 *
 * 이 휴대폰에 기억하는 것(sv_pass): 출입번호·날짜·입차 시각·이름·차량·목적·오더번호·확인 코드·QR 코드
 * 기억하지 않는 것: 휴대폰 번호, 서명. 날짜가 바뀌면 출입증은 지운다.
 * 외부 프로그램은 하나도 불러오지 않는다 (index.html 의 보안 규칙이 이 주소 파일 말고는 막는다).
 */
(function () {
  'use strict';
  var GW = 'https://script.google.com/macros/s/AKfycbylymU3YkmjSNC2EFmVckdT0D9nA3D9qH-0iy9PqVgrXzt7lT38NkfcGC-4PxlsowVpwA/exec';
  var app = document.getElementById('app'), toastEl = document.getElementById('toast');
  var S = { scr: '', frames: [], cam: null, loop: 0, exitT: 0, checkAt: 0, inst: null, liveT: 0 };

  /* ---------- 작은 도구 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ls(k, v) {
    try {
      if (v === undefined) return JSON.parse(localStorage.getItem('sv_' + k) || 'null');
      if (v === null) localStorage.removeItem('sv_' + k); else localStorage.setItem('sv_' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  function kst() { var d = new Date(Date.now() + 9 * 3600000); return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
  var tT = 0;
  function toast(t) { toastEl.textContent = t; toastEl.hidden = false; clearTimeout(tT); tT = setTimeout(function () { toastEl.hidden = true; }, 3500); }
  function str(v, n) { return typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : ''; }
  function validK(k) { return /^[A-Za-z0-9]{6,80}$/.test(k || ''); }
  function standalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }

  /* QR 안 글자에서 출입 코드(k) 꺼내기. 우리 회사 출입 주소만 받는다. */
  function kFrom(text) {
    var s = String(text || '').trim(), u;
    try { u = new URL(s); } catch (e) { return ''; }
    var ok = u.protocol === 'https:' && (u.hostname === 'sdr-visit.github.io' ||
      (u.hostname === 'newcontinental.github.io' && /^\/visit\b/.test(u.pathname)) ||
      (u.hostname === 'script.google.com' && u.pathname.indexOf('/macros/s/') === 0));
    if (!ok) return '';
    var m = (u.hash + '&' + u.search).match(/[#?&]k=([A-Za-z0-9]{6,80})/);
    return m ? m[1] : '';
  }

  /* 오늘 출입증 (날짜가 지나면 지움) */
  function curPass() { var p = ls('pass'); if (!p) return null; if (p.date !== kst().date) { ls('pass', null); return null; } return p; }
  function stay(p) { var a = String(p.at || '').split(':'), m = kst().min - (Number(a[0]) * 60 + Number(a[1])); if (!isFinite(m) || m < 0) return ''; return m < 60 ? m + '분째' : Math.floor(m / 60) + '시간 ' + (m % 60) + '분째'; }
  function refSplit(v) { var s = String(v || ''); if (s.indexOf('·') < 0) return null; var a = s.split('·').map(function (x) { return x.trim(); }); return a.length === 2 ? a : null; }
  function purposeHtml(p) {
    var ps = String(p.purpose || '').split(' · '), rs = ps.length === 2 ? refSplit(p.ref) : null;
    if (rs) return ps.map(function (x, i) { return '<b>' + (i ? '' : '목적') + '</b><span>' + esc(x) + (rs[i] ? ' <em>' + esc(rs[i]) + '</em>' : '') + '</span>'; }).join('');
    return '<b>목적</b><span>' + esc(p.purpose) + '</span>' + (p.ref ? '<b>오더</b><span>' + esc(p.ref) + '</span>' : '');
  }

  /* ---------- 화면 ---------- */
  function set(scr, html) { stopCam(); clearInterval(S.liveT); S.scr = scr; app.innerHTML = html; }

  function home(note) {
    var p = curPass(), prof = ls('prof') || {};
    if (p) {
      set('home', '<div class="top"><small>신대륙물류(주)</small><b>입차 중입니다</b></div><div class="scroll fade">' +
        (note ? '<div class="note">' + esc(note) + '</div>' : '') +
        '<div class="pass"><div class="h">오늘 출입번호</div><div class="no">' + esc(String(p.no).padStart(2, '0')) + '</div>' +
        '<div class="live"><span class="dot"></span><span id="stay">' + esc(p.at) + ' 입차 · ' + esc(stay(p)) + '</span></div>' +
        '<div class="kv">' + (p.car ? '<b>차량</b><span>' + esc(p.car) + '</span>' : '') + purposeHtml(p) + '</div></div>' +
        '<div class="note" id="gchk" hidden></div></div>' +
        '<div class="bar"><button class="big" id="exit">나갈 때 · 퇴장</button></div>');
      document.getElementById('exit').onclick = exitAsk;
      S.liveT = setInterval(function () { var e = document.getElementById('stay'); if (e) e.textContent = p.at + ' 입차 · ' + stay(p); if (!document.hidden) check(); }, 30000);
      check();
      return;
    }
    var showInst = !standalone() && !ls('instNo');
    set('home', '<div class="top"><small>신대륙물류(주)</small><b>출입 등록</b></div><div class="scroll fade">' +
      (note ? '<div class="note">' + esc(note) + '</div>' : '') +
      '<div class="card center"><div class="ic">📷</div><b style="font-size:18px;display:block;margin:10px 0 6px">사무실 QR을 찍어 주세요</b>' +
      '<div class="mu sm">사무실 태블릿에 나오는 QR을<br>아래 [QR 찍기]로 찍으면 등록이 시작됩니다.</div></div>' +
      (prof.name || prof.car ? '<div class="card sm mu">' + esc(prof.name ? prof.name + ' 님' : '') + (prof.name && prof.car ? ' · ' : '') + esc(prof.car || '') + '<br>지난 방문 정보가 자동으로 채워집니다.</div>' : '') +
      (showInst ? instHtml() : '') +
      '</div><div class="bar"><button class="big" id="scan">QR 찍기</button></div>');
    document.getElementById('scan').onclick = scan;
    bindInst();
  }

  function instHtml() {
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    return '<div class="card"><div class="inst"><img src="icon-192.png" alt=""><div><b>앱으로 설치</b><div class="mu sm">' +
      (ios ? '아래 공유 버튼 → 「홈 화면에 추가」를 누르면 아이콘이 생깁니다.' : '홈 화면에 「신대륙 출입」 아이콘이 생깁니다.') + '</div></div>' +
      (!ios && S.inst ? '<button id="instGo">설치</button>' : '') + '</div>' +
      '<div style="text-align:right"><button class="x" id="instNo">다시 보지 않기</button></div></div>';
  }
  function bindInst() {
    var g = document.getElementById('instGo'), n = document.getElementById('instNo');
    if (g) g.onclick = function () { var e = S.inst; S.inst = null; if (e) { e.prompt(); e.userChoice.then(function () { home(); }); } };
    if (n) n.onclick = function () { ls('instNo', Date.now()); home(); };
  }

  /* ---------- 카메라로 QR 찍기 ---------- */
  function stopCam() {
    cancelAnimationFrame(S.loop); S.loop = 0;
    if (S.cam) { try { S.cam.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} S.cam = null; }
  }
  var detector = null, jsqrP = null;
  function getDecoder() {
    if (detector) return Promise.resolve(detector);
    var bd = window.BarcodeDetector;
    var tryNative = bd && bd.getSupportedFormats ? bd.getSupportedFormats().then(function (f) { return f.indexOf('qr_code') >= 0; }).catch(function () { return false; }) : Promise.resolve(false);
    return tryNative.then(function (ok) {
      if (ok) { var d = new bd({ formats: ['qr_code'] }); detector = { run: function (src) { return d.detect(src).then(function (r) { return r && r[0] ? r[0].rawValue : ''; }); } }; return detector; }
      if (!jsqrP) jsqrP = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'jsQR.js?v=1.4.0'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      return jsqrP.then(function () {
        var cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
        detector = { run: function (v) {
          var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return Promise.resolve('');
          var sc = Math.min(1, 720 / Math.max(w, h)); cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
          cx.drawImage(v, 0, 0, cv.width, cv.height);
          var img = cx.getImageData(0, 0, cv.width, cv.height), r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          return Promise.resolve(r ? r.data : '');
        } };
        return detector;
      });
    });
  }
  function scan() {
    set('scan', '<div class="cam"><video id="v" playsinline muted autoplay></video><div class="vf" id="vf"><i></i><i></i><i></i><i></i><div class="ln"></div></div><div class="okb" id="okb">✓</div>' +
      '<div class="camtop"><button id="cx" aria-label="닫기">✕</button><span>QR 찍기</span><button id="torch" aria-label="손전등" hidden>💡</button></div>' +
      '<div class="camtxt" id="ct">사무실 태블릿의 QR을<br>네모 안에 맞춰 주세요</div></div>');
    document.getElementById('cx').onclick = function () { home(); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return nocam('이 휴대폰 브라우저에서는 앱 안 카메라를 쓸 수 없습니다.');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (st) {
      if (S.scr !== 'scan') { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      S.cam = st; var v = document.getElementById('v'); v.srcObject = st; v.play().catch(function () {});
      var tr = st.getVideoTracks()[0], caps = tr && tr.getCapabilities ? tr.getCapabilities() : {}, tb = document.getElementById('torch'), on = false;
      if (caps && caps.torch) { tb.hidden = false; tb.onclick = function () { on = !on; tr.applyConstraints({ advanced: [{ torch: on }] }).catch(function () {}); }; }
      return getDecoder().then(function (dec) {
        var last = 0, busy = false, warned = 0;
        var tick = function (t) {
          if (S.scr !== 'scan' || !S.cam) return;
          S.loop = requestAnimationFrame(tick);
          if (busy || t - last < 160 || v.readyState < 2) return; last = t; busy = true;
          dec.run(v).then(function (txt) {
            busy = false; if (!txt || S.scr !== 'scan') return;
            var k = kFrom(txt);
            if (!k) { if (Date.now() - warned > 3000) { warned = Date.now(); toast('신대륙 출입 QR이 아닙니다. 사무실 태블릿의 QR을 찍어 주세요.'); } return; }
            found(k);
          }).catch(function () { busy = false; });
        };
        S.loop = requestAnimationFrame(tick);
      });
    }).catch(function (e) {
      nocam(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? '' : '카메라를 열지 못했습니다. 다른 앱이 카메라를 쓰고 있으면 닫고 다시 해 주세요.');
    });
  }
  function found(k) {
    cancelAnimationFrame(S.loop); S.loop = 0;
    var vf = document.getElementById('vf'), ok = document.getElementById('okb'), ct = document.getElementById('ct');
    if (vf) vf.classList.add('ok'); if (ok) ok.classList.add('on'); if (ct) ct.innerHTML = '<b>사무실 QR 확인됨</b><br>등록 화면으로 넘어갑니다';
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
    setTimeout(function () { var p = curPass(); frame(k, 'app', p ? p.id + '.' + p.sec : ''); }, 700);
  }
  function nocam(msg) {
    set('nocam', '<div class="top"><small>신대륙물류(주)</small><b>카메라를 쓸 수 없습니다</b></div><div class="scroll fade">' +
      '<div class="card sm">' + (msg ? esc(msg) : 'QR을 찍으려면 카메라 허용이 필요합니다.<br><br><b>설정 → 애플리케이션 → 신대륙 출입(또는 Chrome) → 권한 → 카메라 → 허용</b>') + '</div>' +
      '<div class="card sm mu">카메라를 허용하기 싫으면, 휴대폰 기본 카메라로 사무실 QR을 찍어도 같은 등록 화면이 열립니다.</div></div>' +
      '<div class="bar"><button class="big" id="again">다시 해 보기</button></div>');
    document.getElementById('again').onclick = scan;
  }

  /* ---------- 그룹웨어 출입 화면 (구글) ---------- */
  function gwUrl(k, mode, c) { return GW + '?v=visit&k=' + encodeURIComponent(k) + (c && /^[0-9a-f]{6,20}\.[0-9a-f]{16,40}$/.test(c) ? '&c=' + c : '') + '&m=' + mode; }
  function mkFrame(src) { var f = document.createElement('iframe'); f.src = src; f.title = '출입 등록'; f.setAttribute('referrerpolicy', 'no-referrer'); S.frames.push(f); return f; }
  function frame(k, mode, c) {
    if (!validK(k)) return home('QR을 다시 찍어 주세요.');
    S.k = k;
    set('frame', '<div class="frw"><div class="frbar"><button id="back">‹ 처음 화면</button><span style="flex:1;text-align:center;margin-right:64px">' + (mode === 'x' ? '퇴장' : '출입 등록') + '</span></div><div style="position:relative;flex:1;display:flex"><div class="wait" id="wait"><div class="spin"></div><span id="wtx">' + (mode === 'x' ? '퇴장 처리 중입니다...' : '불러오는 중...') + '</span></div></div></div>');
    var box = document.getElementById('wait').parentNode, f = mkFrame(gwUrl(k, mode, c));
    f.style.cssText = 'flex:1;width:100%;border:0;';
    S.stepX = '';
    f.onload = function () { var w = document.getElementById('wait'); if (w) w.remove(); };
    box.appendChild(f);
    document.getElementById('back').onclick = function () { home(); };
    if (mode === 'x') { clearTimeout(S.exitT); S.exitT = setTimeout(function () { if (S.scr === 'frame') home('연결이 느립니다 (멈춘 단계: ' + (STEP[S.stepX] || STEP['']) + '). 잠시 뒤 다시 [퇴장]을 눌러 주세요.'); }, 60000); }
  }
  var STEP = { '': '구글 화면 여는 중', load: '서버 연결 중', exit: '퇴장 요청 중' };
  /* 서버(그룹웨어)에 바로 요청 — 숨은 화면 없이. 서버가 답한 오류는 e.server = true */
  function api(a, d, ms) {
    var ac = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ac) ac.abort(); }, ms || 20000);
    var body = JSON.stringify({ a: a, id: d.id, sec: d.sec, geo: d.geo || null });
    return fetch(GW, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', cache: 'no-store', redirect: 'follow', referrerPolicy: 'no-referrer', signal: ac ? ac.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(t); if (!j || typeof j !== 'object') throw new Error('응답을 읽지 못했습니다.'); if (!j.ok) { var e = new Error(str(j.error, 200) || '처리하지 못했습니다.'); e.server = true; throw e; } return j.data || {}; },
        function (e) { clearTimeout(t); throw e; });
  }
  /* 퇴장: 먼저 서버에 바로, 안 되면 구글 화면을 열어서 */
  function exitRun(p) {
    set('exiting', '<div class="top"><small>신대륙물류(주)</small><b>퇴장</b></div><div style="position:relative;flex:1;display:flex"><div class="wait"><div class="spin"></div><span>퇴장 처리 중입니다...</span></div></div>');
    api('exit', p, 20000).then(function (x) { ls('pass', null); done(str(x.outAt, 5)); }, function (e) {
      if (S.scr !== 'exiting') return;
      if (e && e.server) return home(str(e.message, 120));
      frame(p.k, 'x', p.id + '.' + p.sec);
    });
  }
  function exitAsk() {
    var p = curPass(); if (!p) return home();
    var d = document.createElement('div');
    d.innerHTML = '<div class="dim" id="dm"></div><div class="sheet"><b style="font-size:19px">퇴장할까요?</b><div class="mu sm" style="margin:6px 0 16px">' + esc(p.car || '') + ' · ' + esc(p.at) + ' 입차<br>퇴장하면 사무실 현황판에서 빠집니다.</div>' +
      '<button class="big" id="yes">퇴장하기</button><button class="big ln" id="no">아직 안 나갑니다</button></div>';
    app.appendChild(d);
    var close = function () { d.remove(); };
    document.getElementById('dm').onclick = close; document.getElementById('no').onclick = close;
    document.getElementById('yes').onclick = function () { close(); exitRun(p); };
  }
  /* 출입증이 이미 퇴장됐는지 + 반경 밖이면 자동 퇴장 — 앱을 열거나 다시 띄우면 바로, 켜 둔 동안은 1분에 한 번.
   * 위치를 먼저 잡고 서버에는 한 번만 묻는다 (반경 자동 퇴장이 꺼져 있으면 서버가 skip → 상태만 다시 묻는다).
   * 회사에서 반경 자동 퇴장을 꺼 둔 걸 알면(sv_gout = 0) 위치를 잡지 않고 상태만 묻는다. */
  var VAGUE = '위치가 정확하지 않아 자동 퇴장하지 않았습니다. 나가실 때 [퇴장]을 눌러 주세요.';
  function checkDone(x) {
    if (!x || x.gone) { gnote(''); return; }
    if (x.out) {
      ls('pass', null);
      if (S.scr === 'home') { if (x.auto) done(str(x.at, 5), Number(x.dist) || 0); else home('이미 퇴장 처리되어 있습니다' + (x.at ? ' (' + str(x.at, 5) + ')' : '') + '. 다음에 오시면 QR을 찍어 주세요.'); }
      return;
    }
    gnote(x.st === 'vague' ? VAGUE : '');
  }
  function check() {
    var p = curPass(); if (!p || S.checking || Date.now() - S.checkAt < 60000) return;
    S.checkAt = Date.now(); S.checking = 1;
    var noGeo = ls('gout') === 0;
    (noGeo ? Promise.resolve({ err: 'off' }) : geoPos(true)).then(function (g) {
      if (g.err) return api('state', p, 15000).then(function (x) {
        if (x && !x.gone) ls('gout', x.gout ? 1 : 0);
        checkDone(x);
        if (noGeo && x && x.gout && !x.out) { S.checking = 0; S.checkAt = 0; check(); }
      });
      return api('geo', { id: p.id, sec: p.sec, geo: g }, 15000).then(function (y) {
        if (y && y.skip) { ls('gout', 0); return api('state', p, 15000).then(checkDone); }
        ls('gout', 1); checkDone(y);
      });
    }).catch(function (e) { gnote(''); if (e && e.server) return; checkFrame(p); }).then(function () { S.checking = 0; });
  }
  function checkFrame(p) {
    var f = mkFrame(gwUrl(p.k, 'q', p.id + '.' + p.sec));
    f.style.cssText = 'position:fixed;left:-10px;top:-10px;width:1px;height:1px;opacity:0;pointer-events:none;border:0';
    document.body.appendChild(f);
    setTimeout(function () { dropFrame(f); gnote(''); }, 45000);
  }
  /* 출입증 화면 아래 한 줄 안내 (위치 확인 중 · 위치가 애매함) */
  function gnote(t, spin) { var e = document.getElementById('gchk'); if (!e) return; e.hidden = !t; e.innerHTML = t ? (spin ? '<span class="spn"></span>' : '') + esc(t) : ''; }
  /* 휴대폰 위치 한 번 받기. quiet = 허용 창을 띄우지 않음 (이미 허용했을 때만 받음) */
  function geoPos(quiet) {
    return new Promise(function (ok) {
      if (!navigator.geolocation) return ok({ err: 'nogeo' });
      var go = function () {
        if (quiet) gnote('위치 확인 중…', 1);
        navigator.geolocation.getCurrentPosition(function (p) { ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }); },
          function (e) { ok({ err: e && e.code === 1 ? 'denied' : 'nogeo' }); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: quiet ? 10000 : 0 });
      };
      if (!quiet) return go();
      if (!navigator.permissions || !navigator.permissions.query) return ok({ err: 'skip' });
      navigator.permissions.query({ name: 'geolocation' }).then(function (r) { if (r.state === 'granted') go(); else ok({ err: 'skip' }); }, function () { ok({ err: 'skip' }); });
    });
  }
  function dropFrame(f) { var i = S.frames.indexOf(f); if (i >= 0) S.frames.splice(i, 1); if (f.parentNode) f.parentNode.removeChild(f); }
  function km(m) { m = Math.round(Number(m) || 0); return m >= 1000 ? (Math.round(m / 100) / 10) + 'km' : m + 'm'; }
  function done(at, dist) {
    clearTimeout(S.exitT);
    var auto = dist > 0;
    set('done', '<div class="done fade"><div class="ring"><svg viewBox="0 0 64 64"><path d="M16 33 l11 11 l22 -24"/></svg></div>' +
      (auto ? '<b style="font-size:22px;margin-top:20px">자동으로 퇴장 처리했습니다</b><div class="mu" style="margin-top:8px;font-size:15px;line-height:1.6;text-align:center">회사에서 약 ' + esc(km(dist)) + ' 떨어져 있어<br>' + (at ? esc(at) + ' 퇴장으로 기록했습니다 · ' : '') + '안전 운전하세요</div>'
        : '<b style="font-size:23px;margin-top:20px">퇴장 처리되었습니다</b><div class="mu" style="margin-top:8px;font-size:15px">' + (at ? esc(at) + ' 퇴장 · ' : '') + '안전 운전하세요</div>') +
      '<div class="card sm mu" style="margin-top:28px">다음에 오시면 앱을 열고 QR만 찍으면 됩니다.</div></div>' +
      '<div class="bar"><button class="big ln" id="h">처음 화면</button></div>');
    document.getElementById('h').onclick = function () { home(); };
  }

  /* ---------- 그룹웨어 화면이 보내는 신호 ----------
   * 보낸 곳이 구글 출입 화면이고, 이 앱이 띄운 창 안에서 온 것만 받는다. 받은 값은 형식을 확인한 뒤 글자로만 쓴다. */
  function fromOurFrame(w) {
    try { for (var i = 0; i < 6 && w; i++) { for (var j = 0; j < S.frames.length; j++) if (w === S.frames[j].contentWindow) return S.frames[j]; if (w === w.parent) return null; w = w.parent; } } catch (e) {}
    return null;
  }
  window.addEventListener('message', function (e) {
    if (!/^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/.test(e.origin)) return;
    var fr = fromOurFrame(e.source), d = e.data; if (!fr || !d || typeof d !== 'object') return;
    var t = d.sdrVisit;
    if (t === 'pass' && d.p && typeof d.p === 'object') {
      var p = d.p, o = { id: str(p.id, 20), sec: str(p.sec, 40), no: Number(p.no) || 0, date: str(p.date, 10), at: str(p.at, 5), name: str(p.name, 30), car: str(p.car, 20), purpose: str(p.purpose, 63), ref: str(p.ref, 60), k: validK(p.k) ? p.k : (S.k || '') };
      if (!/^[0-9a-f]{6,20}$/.test(o.id) || !/^[0-9a-f]{16,40}$/.test(o.sec) || !/^\d{4}-\d{2}-\d{2}$/.test(o.date) || !/^\d{2}:\d{2}$/.test(o.at) || !validK(o.k)) return;
      ls('pass', o); ls('prof', { name: o.name, car: o.car });
    } else if (t === 'out') {
      ls('pass', null); dropFrame(fr);
      if (S.scr === 'frame' || S.scr === 'home') done(str(d.at, 5), d.auto ? Number(d.dist) || 0 : 0);
    } else if (t === 'state') {
      dropFrame(fr); gnote(d.vague ? VAGUE : '');
      if (d.out && !d.unknown) { ls('pass', null); if (S.scr === 'home') home('이미 퇴장 처리되어 있습니다' + (d.at ? ' (' + str(d.at, 5) + ')' : '') + '. 다음에 오시면 QR을 찍어 주세요.'); }
    } else if (t === 'step') {
      S.stepX = d.s === 'load' || d.s === 'exit' ? d.s : S.stepX;
      var w = document.getElementById('wtx'); if (w && S.scr === 'frame') w.textContent = STEP[S.stepX] + '...';
    } else if (t === 'geo?') {
      var src = e.source, org = e.origin;
      geoPos(!!d.quiet).then(function (g) { try { src.postMessage({ sdrVisit: 'geo', g: g }, org); } catch (x) {} if (g.err) gnote(''); });
    } else if (t === 'err') {
      if (S.scr === 'frame') { clearTimeout(S.exitT); home(str(d.msg, 120) || '퇴장을 처리하지 못했습니다. 사무실에 말씀해 주세요.'); }
    }
  });

  /* ---------- 시작 ---------- */
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); S.inst = e; if (S.scr === 'home' && !curPass()) home(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.scr === 'home') { S.checkAt = 0; home(); } });
  if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });

  /* 휴대폰 기본 카메라로 QR을 찍어 들어온 경우: 주소 끝 #k=... 로 바로 등록 화면 */
  var h = (location.hash || '').match(/k=([A-Za-z0-9]{6,80})/);
  if (h) { try { history.replaceState(null, '', location.pathname); } catch (e) {} var p0 = curPass(); frame(h[1], 'app', p0 ? p0.id + '.' + p0.sec : ''); }
  else home();
})();
