/* Bấm giờ Hội thi tìm hiểu pháp luật về phòng, chống ma túy 2026 – HPU2
   Chạy hoàn toàn trên trình duyệt, lưu trên máy (localStorage), tự đồng bộ lên Google Sheet qua Apps Script. */
(function () {
  'use strict';

  var NS = 'htpcmt.';
  var VERSION = '1.8.1';

  // ---------------------------------------------------------------- lưu trữ
  function load(key, def) {
    try { var v = localStorage.getItem(NS + key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, val) {
    try { localStorage.setItem(NS + key, JSON.stringify(val)); } catch (e) { toast('Không lưu được vào bộ nhớ máy!'); }
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  var DEFAULT_SETTINGS = {
    mode: 'rounds',
    rounds: [
      { id: 'r1', name: 'Chào hỏi', limit: 300, type: 'down', warn: 60 },
      { id: 'r2', name: 'Kiến thức', limit: 600, type: 'down', warn: 60 },
      { id: 'r3', name: 'Xử lý tình huống', limit: 300, type: 'down', warn: 60 },
      { id: 'r4', name: 'Tiểu phẩm', limit: 600, type: 'down', warn: 60 }
    ],
    whole: { id: 'whole', name: 'Toàn bộ bài thi', limit: 3600, type: 'down', warn: 300 },
    sound: true,
    beep10: true,
    device: 'Màn hình hội trường',
    ctlSide: 'center'
  };

  // Kết nối Google Drive mặc định (Apps Script gắn với file "Tổng hợp kết quả bấm giờ - Hội thi PCMT 2026")
  var DEFAULT_CONN = {
    url: 'https://script.google.com/macros/s/AKfycbweEUIwIru7HTMJ50snaoqGFb8lpiAKu0iqF1CZ3l3re6uqrO6qRPinLhkGnni-7gMj/exec',
    key: 'hpu2-bcSTPDBZBSJHmhHJ97knhndX'
  };

  var S = {
    teams: load('teams', []),
    settings: load('settings', null) || JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    results: load('results', []),
    sel: load('sel', { roundId: 'r1', teamId: null }),
    conn: load('conn', null),
    configDirty: load('configDirty', true),
    teamsDirty: load('teamsDirty', false),
    run: load('run', null),
    resetSeen: load('resetSeen', 0),
    renames: load('renames', []),
    cfgSig: load('cfgSig', null),          // cấu hình thời gian lần cuối khớp với Google Sheet
    roundsDirty: load('roundsDirty', false), // cấu hình vừa sửa trên web, chưa ghi lên Sheet
    removed: {}
  };
  S.configDirty = true; // mỗi lần mở web: gửi lại danh sách trường + cấu hình thời gian lên Drive
  if (!S.conn || !S.conn.url) { S.conn = { url: DEFAULT_CONN.url, key: DEFAULT_CONN.key }; }
  if (!S.settings.layoutV) { S.settings.ctlSide = 'center'; S.settings.layoutV = 2; save('settings', S.settings); }
  if (!S.settings.whole) S.settings.whole = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.whole));
  if (!S.settings.rounds || !S.settings.rounds.length) S.settings.rounds = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.rounds));

  function saveTeams() { save('teams', S.teams); S.teamsDirty = true; save('teamsDirty', true); markConfigDirty(); setTimeout(function () { teamSync(); }, 800); }
  function cfgSig(mode, list) { return JSON.stringify([mode === 'whole' ? 'whole' : 'rounds', (list || []).map(function (r) { return [r.id, r.name, +r.limit || 0, r.type, +r.warn || 0]; })]); }
  function localCfgSig() { return cfgSig(S.settings.mode, S.settings.mode === 'whole' ? [S.settings.whole] : S.settings.rounds); }
  if (S.cfgSig == null) { S.cfgSig = localCfgSig(); save('cfgSig', S.cfgSig); }   // máy mới / bản cũ: lấy cấu hình trên Sheet làm chuẩn
  function saveSettings() {
    save('settings', S.settings);
    if (!S.roundsDirty && localCfgSig() !== S.cfgSig) { S.roundsDirty = true; save('roundsDirty', true); }
    markConfigDirty();
  }
  // Gộp với bản đang lưu (tab khác có thể vừa lưu thêm) thay vì ghi đè cả khối: không mất kết quả
  function saveResults() {
    var stored = load('results', []), mine = {};
    S.results.forEach(function (r) { mine[r.id] = 1; });
    var extra = stored.filter(function (r) { return !mine[r.id] && !S.removed[r.id]; });
    if (extra.length) S.results = extra.concat(S.results).sort(function (a, b) { return (a.savedAt || 0) - (b.savedAt || 0); });
    save('results', S.results);
  }
  function removeResult(id) { S.removed[id] = 1; }
  function saveSel() { save('sel', S.sel); }
  function saveRun() { save('run', S.run); }
  function markConfigDirty() { S.configDirty = true; save('configDirty', true); scheduleSync(1500); }

  // ---------------------------------------------------------------- tiện ích
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(ms, tenths) {
    ms = Math.max(0, ms);
    var totalSec = Math.floor(ms / 1000);
    var h = Math.floor(totalSec / 3600), m = Math.floor((totalSec % 3600) / 60), s = totalSec % 60;
    var out = (h > 0 ? h + ':' + pad(m) : pad(m)) + ':' + pad(s);
    if (tenths) out += '.' + Math.floor((ms % 1000) / 100);
    return out;
  }
  function fmtSec(sec) { return fmt(sec * 1000); }
  // Quy tắc làm tròn duy nhất: cắt xuống đến 0,1 giây. Vượt giờ tính từ số đã cắt,
  // nên màn hình, hộp kết quả, Lịch sử, Excel và Google Sheet luôn cùng một con số.
  function tenthMs(ms) { return Math.floor(Math.max(0, ms) / 100) * 100; }
  function overOf(elMs, limitMs) { return limitMs > 0 ? Math.max(0, tenthMs(elMs) - limitMs) : 0; }
  function fmtClock(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function fmtDate(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function fmtDateTime(t) { var d = new Date(t); return fmtDate(d) + ' ' + fmtClock(d); }
  var WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  function parseMMSS(str) {
    str = String(str || '').trim();
    if (!str) return null;
    var parts = str.split(':').map(function (x) { return parseInt(x, 10); });
    if (parts.some(isNaN)) return null;
    if (parts.length === 1) return parts[0] * 60;          // chỉ gõ số phút
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  var toastTimer;
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || 2600);
  }

  // ---------------------------------------------------------------- co giãn 16:9
  // Màn hình dọc (standee 1080×1920) hoặc ngang (1920×1080): giao diện là một khung cố định đúng tỉ lệ,
  // phóng to vừa màn hình và đặt chính giữa, nên không bị kéo giãn/lệch trên màn hình khác tỉ lệ.
  function fit() {
    var w = window.innerWidth, h = window.innerHeight, portrait = h > w;
    var W = portrait ? 1080 : 1920, H = portrait ? 1920 : 1080;
    var s = Math.min(w / W, h / H);
    document.body.classList.toggle('portrait', portrait);
    document.documentElement.style.fontSize = (16 * s) + 'px';
    var st = document.getElementById('stage');
    st.style.width = (W * s) + 'px'; st.style.height = (H * s) + 'px';
    st.style.left = ((w - W * s) / 2) + 'px'; st.style.top = ((h - H * s) / 2) + 'px';
    setTimeout(centerDigits, 0);
  }
  // Màn hình dọc: cụm "phần thi – tên trường – đồng hồ" đặt ngay dưới đầu trang (ở ~24% chiều cao, theo yêu cầu BTC)
  var BLOCK_TOP_REM = 21;
  function centerDigits() {
    var cb = document.querySelector('.center-block'), big = document.getElementById('big');
    if (!cb || !big) return;
    if (!document.body.classList.contains('portrait') || !document.body.classList.contains('screen-timer')) { cb.style.top = ''; return; }
    var rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    cb.style.top = Math.round(BLOCK_TOP_REM * rem) + 'px';
    var drum = document.querySelector('.drum-timer');   // tâm vòng trống đồng trùng tâm con số
    if (drum) drum.style.top = Math.round(big.offsetTop + big.offsetHeight / 2) + 'px';
  }
  // Kết quả lưu từ bản cũ (chưa cắt đến 0,1 s): chuẩn hóa một lần theo quy tắc mới.
  (function () {
    var changed = false;
    S.results.forEach(function (r) {
      var el = tenthMs(r.elapsedMs), ov = overOf(el, r.limitMs), pm = tenthMs(r.pauseMs);
      if (el !== r.elapsedMs || ov !== r.overMs || pm !== r.pauseMs) { r.elapsedMs = el; r.overMs = ov; r.pauseMs = pm; changed = true; }
    });
    if (changed) saveResults();
  })();
  function applySide() { var sd = S.settings.ctlSide; document.body.classList.toggle('ctl-left', sd === 'left'); document.body.classList.toggle('ctl-right', sd === 'right'); }
  window.addEventListener('resize', fit); fit(); applySide();

  // ---------------------------------------------------------------- phần thi & đội
  function rounds() { return S.settings.mode === 'whole' ? [S.settings.whole] : S.settings.rounds; }
  function currentRound() {
    var list = rounds();
    for (var i = 0; i < list.length; i++) if (list[i].id === S.sel.roundId) return list[i];
    return list[0];
  }
  function currentTeam() {
    for (var i = 0; i < S.teams.length; i++) if (S.teams[i].id === S.sel.teamId) return S.teams[i];
    return null;
  }
  function teamIndex(id) { for (var i = 0; i < S.teams.length; i++) if (S.teams[i].id === id) return i; return -1; }
  function hasResult(teamId, roundId) {
    for (var i = 0; i < S.results.length; i++) if (S.results[i].teamId === teamId && S.results[i].roundId === roundId && !S.results[i].deleted) return true;
    return false;
  }

  // ---------------------------------------------------------------- âm thanh
  var actx = null;
  function unlockAudio() {
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
      if (actx && actx.state === 'suspended') actx.resume();
    } catch (e) { /* bỏ qua */ }
  }
  function tone(freq, dur, vol, delay, type) {
    if (!S.settings.sound || !actx) return;
    try {
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.5, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) { /* bỏ qua */ }
  }
  function beepShort() { tone(1000, 0.15, 0.5); }
  function beepWarn() { tone(880, 0.25, 0.5); tone(880, 0.25, 0.5, 0.35); }
  function gong() { tone(660, 1.2, 0.8, 0, 'triangle'); tone(523, 1.4, 0.8, 0.45, 'triangle'); tone(392, 2.0, 0.8, 0.9, 'triangle'); }
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);

  // ---------------------------------------------------------------- giữ màn hình sáng & toàn màn hình
  var wakeLock = null;
  function requestWake() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        navigator.wakeLock.request('screen').then(function (wl) {
          wakeLock = wl; wl.addEventListener('release', function () { wakeLock = null; });
        }).catch(function () {});
      }
    } catch (e) {}
  }
  function releaseWake() { try { if (wakeLock) wakeLock.release(); } catch (e) {} wakeLock = null; }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.run && S.run.status === 'running') requestWake();
  });
  function toggleFullscreen() {
    var d = document, el = d.documentElement;
    try {
      if (!d.fullscreenElement && !d.webkitFullscreenElement) {
        (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      } else {
        (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      }
    } catch (e) { toast('Trình duyệt không hỗ trợ toàn màn hình'); }
  }

  // ---------------------------------------------------------------- lõi bấm giờ
  // Đo thời gian bằng đồng hồ đơn điệu (performance.now) trong phiên: giờ hệ thống bị chỉnh hay tự đồng bộ
  // giữa lượt cũng không làm đồng hồ thi nhảy. Giờ hệ thống (segStart, pauseStart) chỉ dùng để khôi phục khi tải lại trang.
  var SID = uid();
  var perf = (window.performance && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };
  function sinceMs(wall, mono, sid) { return Math.max(0, sid === SID ? perf() - mono : Date.now() - wall); }
  function newRun() {
    var r = currentRound();
    return {
      status: 'ready', roundId: r.id, limitMs: r.limit * 1000, type: r.type, warnMs: (r.warn || 0) * 1000,
      accMs: 0, segStart: 0, segMono: 0, startAt: 0, pauses: 0, pauseMs: 0, pauseStart: 0, pauseMono: 0, sid: SID,
      events: [], overNotified: false, warnNotified: false, lastBeep: null,
      prevStatus: null, stopAt: 0, stopElapsed: 0
    };
  }
  if (!S.run) S.run = newRun();
  // Tải lại trang giữa lượt: tính phần đã trôi bằng giờ hệ thống một lần, rồi chuyển sang đồng hồ đơn điệu của phiên mới
  if (S.run.sid !== SID) {
    var Rl = S.run, pn = perf();
    if (Rl.status === 'running') Rl.segMono = pn - Math.max(0, Date.now() - Rl.segStart);
    if (Rl.status === 'paused' || (Rl.status === 'confirm' && Rl.prevStatus === 'paused')) Rl.pauseMono = pn - Math.max(0, Date.now() - Rl.pauseStart);
    if (Rl.status === 'confirm' && Rl.prevStatus === 'running') Rl.segMono = pn - Math.max(0, Date.now() - Rl.segStart);
    Rl.sid = SID; save('run', Rl);
  }

  function elapsed() {
    var R = S.run;
    if (R.status === 'confirm') return R.stopElapsed;
    return R.accMs + (R.status === 'running' ? sinceMs(R.segStart, R.segMono, R.sid) : 0);
  }
  function logEvent(ev, now) { S.run.events.push({ ev: ev, at: now, el: Math.round(elapsed(now)) }); }

  function toggle() {
    var R = S.run, now = Date.now();
    var pn = perf(); R.sid = SID;
    if (R.status === 'ready') {
      R.status = 'running'; R.startAt = now; R.segStart = now; R.segMono = pn; R.accMs = 0;
      logEvent('Bắt đầu', now); requestWake();
    } else if (R.status === 'running') {
      R.accMs += sinceMs(R.segStart, R.segMono, SID); R.status = 'paused'; R.pauseStart = now; R.pauseMono = pn; R.pauses++;
      logEvent('Tạm dừng', now);
    } else if (R.status === 'paused') {
      R.pauseMs += sinceMs(R.pauseStart, R.pauseMono, SID); R.segStart = now; R.segMono = pn; R.status = 'running';
      logEvent('Tiếp tục', now); requestWake();
    } else return;
    saveRun(); renderAll();
  }

  function finish() {
    var R = S.run;
    if (R.status !== 'running' && R.status !== 'paused') return;
    var now = Date.now();
    R.stopElapsed = elapsed(now); R.stopAt = now; R.stopPause = R.status === 'paused' ? sinceMs(R.pauseStart, R.pauseMono, R.sid) : 0;
    R.prevStatus = R.status; R.status = 'confirm';
    logEvent('Kết thúc', now);
    saveRun(); renderAll(); showFinishConfirm();
  }

  function showFinishConfirm() {
    var R = S.run, team = currentTeam(), round = currentRound();
    var over = overOf(R.stopElapsed, R.limitMs);
    modal({
      title: 'Kết thúc lượt thi',
      noEsc: true,
      body:
        '<p><b>' + esc(team ? team.name : 'Chưa chọn trường') + '</b>' + '</p>' +
        '<p>Phần thi: <b>' + esc(round.name) + '</b> · Quy định: ' + (R.limitMs ? fmt(R.limitMs) : 'không giới hạn') + '</p>' +
        '<div class="result-big' + (over ? ' over' : '') + '">' + fmt(R.stopElapsed, true) + '</div>' +
        (over ? '<p style="color:var(--red)"><b>Vượt giờ: +' + fmt(over, true) + '</b></p>' : '<p style="color:#0a7d3b"><b>Đúng giờ</b></p>') +
        (function () { var st = nextStep(); return st.kind === 'round' ? '<p class="pb-note">Lưu xong sẽ sang <b>phần tiếp theo: ' + esc(st.round.name) + '</b> (' + (st.round.limit ? fmtSec(st.round.limit) : 'không giới hạn') + ') của trường này.</p>'
          : st.kind === 'team' ? '<p class="pb-note">Đây là phần cuối của trường này. Lưu xong sẽ sang <b>' + esc(st.team.name) + '</b>.</p>' : ''; })() +
        '<div class="field" style="margin-top:1rem">Ghi chú (không bắt buộc)<input id="mNote" type="text" placeholder="VD: đội xin thêm thời gian, sự cố âm thanh..."></div>',
      buttons: [
        { label: '◀ Bấm nhầm – tiếp tục tính giờ', cls: 'light', onClick: function () { resumeAfterConfirm(); } },
        { label: '✔ Lưu kết quả', cls: '', primary: true, onClick: function () { saveResult($('mNote').value); } }
      ]
    });
  }

  function resumeAfterConfirm() {
    var R = S.run;
    if (R.status !== 'confirm') return;
    R.status = R.prevStatus; R.events.pop();
    saveRun(); renderAll();
  }

  function saveResult(note) {
    var R = S.run;
    if (R.status !== 'confirm') return;
    var team = currentTeam(), round = currentRound();
    var pauseMs = R.pauseMs + (R.prevStatus === 'paused' ? (R.stopPause || 0) : 0);
    var over = overOf(R.stopElapsed, R.limitMs);
    var res = {
      id: uid(), savedAt: Date.now(), date: fmtDate(new Date(R.startAt)),
      roundId: round.id, roundName: round.name, type: R.type, limitMs: R.limitMs,
      teamId: team ? team.id : '', stt: team ? teamIndex(team.id) + 1 : '', teamName: team ? team.name : '(chưa chọn trường)', teamUnit: '',
      startAt: R.startAt, endAt: R.stopAt, elapsedMs: tenthMs(R.stopElapsed), overMs: over,
      pauses: R.pauses, pauseMs: tenthMs(pauseMs), events: R.events, device: S.settings.device || '', note: note || '', synced: false
    };
    S.results.push(res); saveResults();
    S.run = newRun(); saveRun(); releaseWake();
    renderAll(); showResultCard(res); syncNow();
  }

  function reset(force) {
    var R = S.run;
    var doIt = function () { S.run = newRun(); saveRun(); releaseWake(); renderAll(); };
    if (force || R.status === 'ready') return doIt();
    confirmBox('Đặt lại đồng hồ?', 'Thời gian đang tính của lượt này sẽ bị hủy và <b>không được lưu</b>.', 'Đặt lại', doIt, true);
  }

  function adjustLimit(deltaSec) {
    if (S.run.status !== 'ready') return;
    S.run.limitMs = Math.max(0, S.run.limitMs + deltaSec * 1000);
    saveRun(); renderAll();
  }

  function showResultCard(res) {
    var syncTxt = S.conn.url ? 'Đang gửi lên Google Drive…' : 'Đã lưu trên máy (chưa kết nối Drive)';
    modal({
      title: 'Đã lưu kết quả',
      body:
        '<p><b>' + esc(res.teamName) + '</b></p>' +
        '<p>Phần thi: <b>' + esc(res.roundName) + '</b></p>' +
        '<div class="result-big' + (res.overMs ? ' over' : '') + '">' + fmt(res.elapsedMs, true) + '</div>' +
        '<p>' + (res.overMs ? '<b style="color:var(--red)">Vượt giờ +' + fmt(res.overMs, true) + '</b>' : '<b style="color:#0a7d3b">Đúng giờ</b>') + '</p>' +
        '<p class="pb-note" id="resSync">' + syncTxt + '</p>',
      buttons: [
        { label: 'Đóng', cls: 'light', onClick: function () {} },
        { label: nextLabel(), primary: true, onClick: function () { nextTeam(); } }
      ]
    });
  }

  // Mỗi trường thi liền các phần theo thứ tự: xong phần này → phần tiếp theo của cùng trường;
  // xong phần cuối → trường tiếp theo (bắt đầu từ phần đầu tiên chưa thi).
  function firstUndone(teamId, skipId) {
    var list = rounds();
    for (var i = 0; i < list.length; i++) if (list[i].id !== skipId && !hasResult(teamId, list[i].id)) return list[i];
    return null;
  }
  // Bước tiếp theo sau phần đang thi. Khi đồng hồ đang chạy / chờ xác nhận, coi như phần hiện tại sắp xong.
  function nextStep() {
    var team = currentTeam(), cur = currentRound();
    if (team && (S.run.status !== 'ready' || hasResult(team.id, cur.id))) {
      var nr = firstUndone(team.id, cur.id);
      if (nr) return { kind: 'round', round: nr };
    }
    if (!S.teams.length) return { kind: 'none' };
    var start = teamIndex(S.sel.teamId), n = S.teams.length;
    for (var k = 1; k <= n; k++) {
      var t = S.teams[(start + k + n) % n], r = firstUndone(t.id);
      if (r) return { kind: 'team', team: t, round: r };
    }
    return { kind: 'done' };
  }
  function nextLabel() {
    var st = nextStep();
    return st.kind === 'round' ? 'Phần tiếp theo: ' + st.round.name + ' ▸' : 'Trường tiếp theo ▸';
  }
  function nextTeam() {
    if (S.run.status !== 'ready') { toast('Hãy kết thúc hoặc đặt lại lượt đang chạy trước'); return; }
    if (!S.teams.length) { openTeams(); return; }
    var st = nextStep();
    if (st.kind === 'round') { selectRound(st.round.id); toast('Phần tiếp theo: ' + st.round.name); return; }
    if (st.kind === 'team') { selectTeam(st.team.id); selectRound(st.round.id); return; }
    toast('Tất cả các trường đã thi đủ các phần');
  }

  function selectTeam(id) {
    if (S.run.status !== 'ready' && S.sel.teamId !== id) { toast('Đang tính giờ – kết thúc lượt trước khi đổi trường'); return false; }
    S.sel.teamId = id; saveSel(); renderAll(); return true;
  }
  function selectRound(id) {
    if (S.run.status !== 'ready') { toast('Đang tính giờ – kết thúc lượt trước khi đổi phần thi'); return false; }
    if (id === currentRound().id && S.run.roundId === id) return true;   // chọn lại đúng phần đang chọn: giữ thời gian đã chỉnh
    S.sel.roundId = id; saveSel(); S.run = newRun(); saveRun(); renderAll(); return true;
  }

  // ---------------------------------------------------------------- hiển thị
  var lastBig = '', lastClass = '';
  function tick() {
    var now = Date.now(), R = S.run;
    var el = elapsed(now), text, cls = '', barPct = 100, barCls = '';
    var countdown = R.type === 'down' && R.limitMs > 0;
    if (countdown) {
      var rem = R.limitMs - el;
      if (rem > 0) {
        text = fmt(Math.ceil(rem / 1000) * 1000);
        barPct = rem / R.limitMs * 100;
        if (R.warnMs && rem <= R.warnMs) { cls = 'warn'; barCls = 'warn'; }
      } else { text = '+' + fmt(-rem); cls = 'over'; barPct = 100; barCls = 'over'; }
    } else {
      text = fmt(el);
      if (R.limitMs > 0) {
        barPct = Math.min(100, el / R.limitMs * 100);
        if (el >= R.limitMs) { cls = 'over'; barCls = 'over'; }
        else if (R.warnMs && R.limitMs - el <= R.warnMs) { cls = 'warn'; barCls = 'warn'; }
      } else barPct = 0;
    }
    // âm báo
    if (R.status === 'running' && R.limitMs > 0) {
      var remMs = R.limitMs - el, remSec = Math.ceil(remMs / 1000);
      if (R.warnMs && !R.warnNotified && remMs <= R.warnMs && remMs > 0) { R.warnNotified = true; if (R.warnMs > 10000) beepWarn(); saveRun(); }
      if (S.settings.beep10 && remSec <= 10 && remSec >= 1 && R.lastBeep !== remSec) { R.lastBeep = remSec; beepShort(); }
      if (!R.overNotified && remMs <= 0) {
        R.overNotified = true; gong(); saveRun();
        var f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      }
    }
    var fullCls = cls + (R.status === 'paused' ? ' paused' : '') + (text.length > 6 ? ' long' : '');
    if (text !== lastBig) { $('big').textContent = text; lastBig = text; }
    if (fullCls !== lastClass) { $('big').className = 'big ' + fullCls; lastClass = fullCls; centerDigits(); }
    var bf = $('barFill'); bf.style.width = barPct.toFixed(2) + '%'; bf.className = 'bar-fill ' + barCls;
    var st = $('statusText');
    var stText = { ready: 'SẴN SÀNG', running: cls === 'over' ? 'VƯỢT GIỜ' : (cls === 'warn' ? 'SẮP HẾT GIỜ' : 'ĐANG TÍNH GIỜ'), paused: 'TẠM DỪNG', confirm: 'ĐÃ DỪNG' }[R.status];
    if (st.textContent !== stText) st.textContent = stText;
    st.className = cls;
  }

  function renderClock() {
    var d = new Date();
    $('clock').textContent = fmtClock(d);
    $('date').textContent = WEEKDAYS[d.getDay()] + ', ' + fmtDate(d);
  }
  setInterval(renderClock, 1000);

  function renderAll() {
    var R = S.run, round = currentRound(), team = currentTeam();
    var rl = rounds(), ri = rl.indexOf(round);
    $('roundName').innerHTML = esc(round.name) + (rl.length > 1 ? '<span class="round-step">Phần ' + (ri + 1) + '/' + rl.length + '</span>' : '');
    $('teamName').textContent = team ? team.name : 'Chưa chọn trường dự thi';
    var tl = team ? team.name.length : 0; $('teamName').className = 'team-name' + (tl > 34 ? ' xlong' : tl > 22 ? ' long' : '');
    $('teamUnit').textContent = '';
    $('limitText').textContent = R.limitMs > 0 ? ('Quy định: ' + fmt(R.limitMs) + (R.limitMs !== round.limit * 1000 && R.status === 'ready' ? ' (đã chỉnh)' : '')) : 'Đếm xuôi – không giới hạn';
    var bs = $('btnStart');
    bs.textContent = R.status === 'running' ? '❚❚ Tạm dừng' : (R.status === 'paused' ? '▶ Tiếp tục' : '▶ Bắt đầu');
    bs.className = 'btn btn-go' + (R.status === 'running' ? ' pause' : '');
    bs.disabled = R.status === 'confirm';
    $('btnFinish').disabled = !(R.status === 'running' || R.status === 'paused');
    $('btnReset').disabled = R.status === 'confirm';
    $('btnNext').disabled = R.status !== 'ready';
    var nl = nextLabel(); if ($('btnNext').textContent !== nl) $('btnNext').textContent = nl;
    document.body.classList.toggle('running', R.status !== 'ready');
    if (R.status !== 'running') setIdle(false);
    renderSync();
    centerDigits();
  }

  // ---------------------------------------------------------------- tự ẩn nút khi chạy
  var idleTimer;
  function setIdle(on) { document.body.classList.toggle('idle', !!on); }
  function poke() {
    setIdle(false); clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (S.run.status === 'running' && !$('overlay').classList.contains('show') && !$('modalBg').classList.contains('show') && document.body.classList.contains('screen-timer')) setIdle(true);
    }, 3500);
  }
  ['pointermove', 'pointerdown', 'touchstart', 'keydown'].forEach(function (ev) { document.addEventListener(ev, poke, { passive: true }); });

  // ---------------------------------------------------------------- màn hình
  function showScreen(name) {
    document.body.classList.remove('screen-home', 'screen-timer');
    document.body.classList.add('screen-' + name);
    var el = $(name); el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    if (name === 'timer') { renderAll(); poke(); setTimeout(centerDigits, 50); }
  }

  // ---------------------------------------------------------------- hộp thoại
  var modalOpts = null, modalGen = 0;
  function modal(opts) {
    modalOpts = opts; modalGen++;
    var html = '<h3>' + esc(opts.title) + '</h3>' + (opts.body || '') + '<div class="m-acts">';
    (opts.buttons || []).forEach(function (b, i) {
      html += '<button class="pbtn ' + (b.cls || '') + '" data-mbtn="' + i + '">' + esc(b.label) + '</button>';
    });
    $('modal').innerHTML = html + '</div>';
    $('modalBg').classList.add('show');
    var first = $('modal').querySelector('input, textarea, select');
    if (first) setTimeout(function () { first.focus(); if (first.select) first.select(); }, 50);
  }
  function closeModal() { $('modalBg').classList.remove('show'); modalOpts = null; }
  $('modal').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mbtn]'); if (!b || !modalOpts) return;
    var def = modalOpts.buttons[+b.getAttribute('data-mbtn')], g = modalGen;
    var keep = def.onClick && def.onClick() === false;
    if (!keep && g === modalGen) closeModal();
  });
  function confirmBox(title, html, okLabel, onOk, danger) {
    modal({ title: title, body: '<p>' + html + '</p>', buttons: [
      { label: 'Hủy', cls: 'light' },
      { label: okLabel, cls: danger ? 'danger' : '', primary: true, onClick: onOk }
    ] });
  }
  function modalPrimary() {
    if (!modalOpts) return;
    var bs = modalOpts.buttons || [];
    for (var i = 0; i < bs.length; i++) if (bs[i].primary) { var g = modalGen, keep = bs[i].onClick && bs[i].onClick() === false; if (!keep && g === modalGen) closeModal(); return; }
  }

  // ---------------------------------------------------------------- panel
  var panelKind = null;
  function openPanel(kind, title) {
    panelKind = kind; $('panelTitle').textContent = title; $('overlay').classList.add('show'); renderPanel();
  }
  function closePanel() { $('overlay').classList.remove('show'); panelKind = null; renderAll(); }
  function renderPanel() {
    if (panelKind === 'teams') renderTeamsPanel();
    else if (panelKind === 'settings') renderSettingsPanel();
    else if (panelKind === 'history') renderHistoryPanel();
  }
  $('overlay').addEventListener('click', function (e) { if (e.target === $('overlay')) closePanel(); });

  // ----- Menu đội thi
  function openTeams() { openPanel('teams', 'Trường dự thi'); teamSync(); }
  function renderTeamsPanel() {
    var round = currentRound();
    var h = '<div class="pb-row"><button class="pbtn" data-p="team-add">＋ Thêm trường</button>' +
      '<button class="pbtn light" data-p="team-paste">Dán danh sách từ Excel</button>' +
      '<button class="pbtn light" data-p="team-pull">⟳ Lấy từ Google Sheet</button>' +
      '<span style="flex:1"></span>' +
      (S.teams.length ? '<button class="pbtn danger" data-p="team-clear">Xóa tất cả</button>' : '') + '</div>' +
      '<div class="pb-note">Có thể nhập tên trường ngay trên Google Sheet (file tổng hợp, tab <b>Danh sách trường</b>, cột B) — web tự lấy về sau khoảng 20 giây; sửa ở đây cũng được ghi ngược lên Sheet.</div>' +
      '<div class="pb-note">Mỗi trường một đội. Chạm vào một dòng để chọn trường đang thi. Cột “Đã thi” tính theo phần thi đang chọn: <b>' + esc(round.name) + '</b>.</div>';
    if (!S.teams.length) {
      h += '<p style="font-size:1.3rem;color:var(--muted);margin-top:2rem">Chưa có trường nào. Bấm <b>＋ Thêm trường</b> hoặc <b>Dán danh sách từ Excel</b>.</p>';
    } else {
      h += '<table class="list"><tr><th style="width:5rem">STT</th><th>Trường dự thi</th><th style="width:6rem">Đã thi</th><th></th></tr>';
      S.teams.forEach(function (t, i) {
        h += '<tr class="pick' + (t.id === S.sel.teamId ? ' sel' : '') + '" data-pick="' + t.id + '">' +
          '<td class="num">' + (t.id === S.sel.teamId ? '● ' : '') + pad(i + 1) + '</td><td><b>' + esc(t.name) + '</b></td>' +
          '<td>' + (hasResult(t.id, round.id) ? '<span class="done">✓</span>' : '') + '</td>' +
          '<td class="acts"><button class="pbtn small light" data-p="team-edit" data-id="' + t.id + '">Sửa</button>' +
          '<button class="pbtn small danger" data-p="team-del" data-id="' + t.id + '">Xóa</button>' +
          '<button class="pbtn small light" data-p="team-up" data-id="' + t.id + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button class="pbtn small light" data-p="team-down" data-id="' + t.id + '"' + (i === S.teams.length - 1 ? ' disabled' : '') + '>↓</button></td></tr>';
      });
      h += '</table>';
    }
    $('panelBody').innerHTML = h;
  }
  function teamForm(t) {
    var isNew = !t;
    modal({
      title: isNew ? 'Thêm trường dự thi' : 'Sửa tên trường',
      body: '<div class="field">Tên trường (mỗi trường một đội)<input id="fName" type="text" value="' + esc(t ? t.name : '') + '" placeholder="VD: Trường Đại học Sư phạm Hà Nội 2"></div>',
      buttons: [
        { label: 'Hủy', cls: 'light' },
        { label: isNew ? 'Thêm' : 'Lưu', primary: true, onClick: function () {
          var name = $('fName').value.trim();
          if (!name) { toast('Hãy nhập tên trường'); return false; }
          if (isNew) { var nt = { id: uid(), name: name, unit: '' }; S.teams.push(nt); if (!S.sel.teamId && S.run.status === 'ready') { S.sel.teamId = nt.id; saveSel(); } }
          else { if (t.name !== name) queueRename(t.id, t.name, name); t.name = name; t.unit = ''; }
          saveTeams(); renderPanel(); renderAll(); toast(isNew ? 'Đã thêm trường' : 'Đã lưu');
        } }
      ]
    });
  }
  function pasteTeams() {
    modal({
      title: 'Dán danh sách trường từ Excel',
      body: '<p class="pb-note">Trong Excel, bôi đen cột <b>Tên trường</b> (có thể kèm cột STT ở đầu), bấm Ctrl+C rồi dán vào ô dưới. Mỗi dòng là một trường.</p>' +
        '<div class="field"><textarea id="fPaste" placeholder="Trường Đại học ...&#10;Trường Cao đẳng ..."></textarea></div>' +
        '<div class="pb-row"><label style="font-size:1.15rem"><input type="checkbox" id="fReplace"> Thay thế toàn bộ danh sách hiện có</label></div>',
      buttons: [
        { label: 'Hủy', cls: 'light' },
        { label: 'Nhập danh sách', primary: true, onClick: function () {
          var lines = $('fPaste').value.split(/\r?\n/), added = [];
          lines.forEach(function (line) {
            if (!line.trim()) return;
            var cols = line.split('\t').map(function (c) { return c.trim(); });
            if (cols.length === 1 && line.indexOf(';') > 0) cols = line.split(';').map(function (c) { return c.trim(); });
            if (cols.length > 1 && /^\d+\.?$/.test(cols[0])) cols.shift();
            cols = cols.filter(function (c) { return c; });
            var nm = cols.length ? cols[cols.length - 1] : '';   // lấy cột cuối (tên trường)
            if (!nm || /^(stt|tên trường|ten truong|đơn vị|tên đội)$/i.test(nm)) return;
            added.push({ id: uid(), name: nm, unit: '' });
          });
          if (!added.length) { toast('Không đọc được dòng nào'); return false; }
          if ($('fReplace').checked) { S.teams = added; if (S.run.status === 'ready') S.sel.teamId = added[0].id; }
          else { S.teams = S.teams.concat(added); if (!S.sel.teamId) S.sel.teamId = added[0].id; }
          saveSel(); saveTeams(); renderPanel(); renderAll(); toast('Đã nhập ' + added.length + ' trường');
        } }
      ]
    });
  }

  // ----- Cài đặt thời gian
  function renderSettingsPanel() {
    var st = S.settings, running = S.run.status !== 'ready';
    var h = '';
    if (running) h += '<p class="pb-note" style="color:var(--warn)">Đồng hồ đang chạy: thay đổi sẽ áp dụng từ lượt sau.</p>';
    h += '<div class="pb-row"><b style="font-size:1.25rem;color:var(--navy)">Cách tính thời gian:</b>' +
      '<div class="seg"><button data-p="mode-rounds" class="' + (st.mode === 'rounds' ? 'on' : '') + '">Theo từng phần thi</button>' +
      '<button data-p="mode-whole" class="' + (st.mode === 'whole' ? 'on' : '') + '">Một mốc cho toàn bộ bài thi</button></div></div>';
    if (st.mode === 'rounds') {
      h += '<table class="list"><tr><th style="width:3rem">#</th><th>Phần thi</th><th>Thời gian</th><th>Kiểu đếm</th><th>Cảnh báo khi còn</th><th></th></tr>';
      st.rounds.forEach(function (r, i) {
        h += '<tr' + (r.id === currentRound().id ? ' class="sel"' : '') + '><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td><td class="num">' + (r.limit ? fmtSec(r.limit) : 'không giới hạn') + '</td>' +
          '<td>' + (r.type === 'down' ? 'Đếm ngược' : 'Đếm xuôi') + '</td><td class="num">' + (r.warn ? fmtSec(r.warn) : '–') + '</td>' +
          '<td class="acts"><button class="pbtn small light" data-p="round-edit" data-id="' + r.id + '">Sửa</button>' +
          '<button class="pbtn small danger" data-p="round-del" data-id="' + r.id + '"' + (st.rounds.length < 2 ? ' disabled' : '') + '>Xóa</button>' +
          '<button class="pbtn small light" data-p="round-up" data-id="' + r.id + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button class="pbtn small light" data-p="round-down" data-id="' + r.id + '"' + (i === st.rounds.length - 1 ? ' disabled' : '') + '>↓</button></td></tr>';
      });
      h += '</table><div class="pb-row" style="margin-top:1rem"><button class="pbtn" data-p="round-add">＋ Thêm phần thi</button></div>';
    } else {
      var w = st.whole;
      h += '<table class="list"><tr><th>Tên</th><th>Thời gian</th><th>Kiểu đếm</th><th>Cảnh báo khi còn</th><th></th></tr>' +
        '<tr><td><b>' + esc(w.name) + '</b></td><td class="num">' + (w.limit ? fmtSec(w.limit) : 'không giới hạn') + '</td><td>' + (w.type === 'down' ? 'Đếm ngược' : 'Đếm xuôi') + '</td><td class="num">' + (w.warn ? fmtSec(w.warn) : '–') + '</td>' +
        '<td class="acts"><button class="pbtn small light" data-p="round-edit" data-id="whole">Sửa</button></td></tr></table>';
    }
    var sd = st.ctlSide || 'center';
    h += '<div class="section-title">Vị trí cụm nút điều khiển (màn hình dọc)</div><div class="pb-row">' +
      '<div class="seg"><button data-p="side-left" class="' + (sd === 'left' ? 'on' : '') + '">Mép trái</button>' +
      '<button data-p="side-center" class="' + (sd === 'center' ? 'on' : '') + '">Giữa</button>' +
      '<button data-p="side-right" class="' + (sd === 'right' ? 'on' : '') + '">Mép phải</button></div>' +
      '<span class="pb-note">Các nút tự ẩn khi đồng hồ chạy. Nếu người bấm giờ đứng sát một bên màn hình, chọn mép đó để không che khán giả.</span></div>';
    h += '<div class="section-title">Âm thanh</div><div class="pb-row">' +
      '<label style="font-size:1.2rem"><input type="checkbox" data-p="opt-sound"' + (st.sound ? ' checked' : '') + '> Bật âm báo (cảnh báo, hết giờ)</label>' +
      '<label style="font-size:1.2rem;margin-left:2rem"><input type="checkbox" data-p="opt-beep10"' + (st.beep10 ? ' checked' : '') + '> Bíp từng giây trong 10 giây cuối</label>' +
      '<button class="pbtn small light" data-p="test-sound">Thử âm thanh</button></div>';
    h += '<div class="section-title">Kết nối Google Drive</div>' +
      '<div class="pb-note">Thường chỉ cần mở “link kết nối” một lần là xong. Có thể dán tay ở đây.</div>' +
      '<div class="field">Đường link Apps Script<input id="cUrl" type="text" value="' + esc(S.conn.url) + '" placeholder="https://script.google.com/macros/s/.../exec"></div>' +
      '<div class="field">Mã bảo mật<input id="cKey" type="text" value="' + esc(S.conn.key) + '"></div>' +
      '<div class="field">Tên thiết bị (ghi vào kết quả)<input id="cDev" type="text" value="' + esc(st.device || '') + '"></div>' +
      '<div class="pb-row"><button class="pbtn" data-p="conn-save">Lưu &amp; kiểm tra kết nối</button><button class="pbtn light" data-p="sync-now">Đồng bộ ngay</button>' +
      '<span class="pb-note" id="connMsg"></span></div>' +
      '<div class="section-title">Khác</div><div class="pb-row"><button class="pbtn danger" data-p="reset-defaults">Khôi phục thời gian mặc định</button>' +
      '<span class="pb-note">Phiên bản ' + VERSION + '</span></div>';
    $('panelBody').innerHTML = h;
  }
  function findRound(id) {
    if (id === 'whole') return S.settings.whole;
    for (var i = 0; i < S.settings.rounds.length; i++) if (S.settings.rounds[i].id === id) return S.settings.rounds[i];
    return null;
  }
  function roundForm(r) {
    var isNew = !r;
    modal({
      title: isNew ? 'Thêm phần thi' : 'Sửa: ' + r.name,
      body: '<div class="field">Tên phần thi<input id="fRName" type="text" value="' + esc(r ? r.name : '') + '" placeholder="VD: Xử lý tình huống"></div>' +
        '<div class="field">Thời gian quy định (phút:giây, VD 05:00 hoặc 1:30:00; để 0 nếu không giới hạn)<input id="fRLimit" type="text" value="' + (r ? fmtSec(r.limit) : '05:00') + '"></div>' +
        '<div class="field">Kiểu đếm<select id="fRType"><option value="down"' + (!r || r.type === 'down' ? ' selected' : '') + '>Đếm ngược (hết giờ thì đếm vượt giờ)</option><option value="up"' + (r && r.type === 'up' ? ' selected' : '') + '>Đếm xuôi</option></select></div>' +
        '<div class="field">Cảnh báo khi còn (phút:giây, 0 = không cảnh báo)<input id="fRWarn" type="text" value="' + (r ? fmtSec(r.warn || 0) : '01:00') + '"></div>',
      buttons: [
        { label: 'Hủy', cls: 'light' },
        { label: isNew ? 'Thêm' : 'Lưu', primary: true, onClick: function () {
          var name = $('fRName').value.trim(), limit = parseMMSS($('fRLimit').value), warn = parseMMSS($('fRWarn').value);
          if (!name) { toast('Hãy nhập tên phần thi'); return false; }
          if (limit === null) { toast('Thời gian không hợp lệ (VD 05:00)'); return false; }
          if (warn === null) warn = 0;
          var dup = !(r && r.id === 'whole') && S.settings.rounds.some(function (x) { return x !== r && norm(x.name) === norm(name); });
          if (dup) { toast('Đã có phần thi tên “' + name + '” – hãy đặt tên khác'); return false; }
          var obj = isNew ? { id: uid() } : r, renamed = !isNew && r.name !== name;
          obj.name = name; obj.limit = limit; obj.type = $('fRType').value; obj.warn = warn;
          if (isNew) S.settings.rounds.push(obj);
          saveSettings();
          if (renamed) { S.results.forEach(function (x) { if (x.roundId === obj.id) x.roundName = name; }); saveResults(); }
          // chỉ làm mới lượt khi sửa đúng phần thi đang chọn (sửa phần khác không làm mất thời gian đã chỉnh)
          if (S.run.status === 'ready' && obj.id === S.run.roundId) { S.run = newRun(); saveRun(); }
          renderPanel(); renderAll(); toast('Đã lưu');
        } }
      ]
    });
  }

  // ----- Lịch sử
  function renderHistoryPanel() {
    var list = S.results.filter(function (r) { return !r.deleted; }).slice().reverse();
    var pending = S.results.filter(function (r) { return !r.synced; }).length;
    var h = '<div class="pb-row"><button class="pbtn" data-p="sync-now">⟳ Đồng bộ lên Drive</button>' +
      '<button class="pbtn light" data-p="csv-detail">⬇ Xuất Excel (chi tiết)</button>' +
      '<button class="pbtn light" data-p="csv-summary">⬇ Xuất Excel (tổng hợp)</button>' +
      (list.length ? '<button class="pbtn danger" data-p="res-clear-local">Xóa toàn bộ kết quả trên máy</button>' : '') +
      '<span class="pb-note">' + list.length + ' kết quả · ' + (pending ? pending + ' chưa gửi lên Drive' : 'đã gửi hết') + '</span></div>';
    if (!list.length) h += '<p style="font-size:1.3rem;color:var(--muted);margin-top:2rem">Chưa có kết quả nào.</p>';
    else {
      h += '<table class="list"><tr><th>Lúc</th><th>Phần thi</th><th>Trường</th><th>Quy định</th><th>Thực hiện</th><th>Vượt giờ</th><th>Drive</th><th></th></tr>';
      list.forEach(function (r) {
        h += '<tr><td class="num">' + fmtDateTime(r.endAt).slice(0, 16) + '</td><td>' + esc(r.roundName) + '</td><td><b>' + esc(r.teamName) + '</b>' + (r.note ? '<br><span class="pb-note">' + esc(r.note) + '</span>' : '') + '</td>' +
          '<td class="num">' + (r.limitMs ? fmt(r.limitMs) : '–') + '</td><td class="num"><b>' + fmt(r.elapsedMs, true) + '</b></td>' +
          '<td>' + (r.overMs ? '<span class="tag over">+' + fmt(r.overMs, true) + '</span>' : '<span class="tag ok">Đúng giờ</span>') + '</td>' +
          '<td>' + (r.synced ? '<span class="tag ok">Đã gửi</span>' : '<span class="tag wait">Chờ gửi</span>') + '</td>' +
          '<td class="acts"><button class="pbtn small danger" data-p="res-del" data-id="' + r.id + '">Xóa</button></td></tr>';
      });
      h += '</table><p class="pb-note" style="margin-top:1rem">Xóa ở đây chỉ xóa trên máy này; nếu đã gửi lên Drive, dòng đó sẽ được đánh dấu “Đã hủy” trong file tổng hợp.</p>';
    }
    $('panelBody').innerHTML = h;
  }

  // ----- xử lý nút trong panel
  $('panelBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-p]');
    if (!b) {
      var row = e.target.closest('[data-pick]');
      if (row && panelKind === 'teams') { if (selectTeam(row.getAttribute('data-pick'))) { closePanel(); toast('Đã chọn: ' + currentTeam().name); } }
      return;
    }
    var p = b.getAttribute('data-p'), id = b.getAttribute('data-id'), i, tmp;
    switch (p) {
      case 'team-add': teamForm(null); break;
      case 'team-paste': pasteTeams(); break;
      case 'team-pull': S.teamsDirty = false; save('teamsDirty', false); teamSync(true); break;
      case 'team-edit': teamForm(S.teams[teamIndex(id)]); break;
      case 'team-del':
        tmp = S.teams[teamIndex(id)];
        if (S.run.status !== 'ready' && S.sel.teamId === id) { toast('Trường này đang được tính giờ'); break; }
        confirmBox('Xóa trường?', 'Xóa <b>' + esc(tmp.name) + '</b> khỏi danh sách? (Kết quả đã lưu vẫn được giữ.)', 'Xóa', function () {
          S.teams.splice(teamIndex(id), 1); if (S.sel.teamId === id) { S.sel.teamId = null; saveSel(); }
          saveTeams(); renderPanel(); renderAll();
        }, true);
        break;
      case 'team-up': case 'team-down':
        i = teamIndex(id); var j = p === 'team-up' ? i - 1 : i + 1;
        if (j < 0 || j >= S.teams.length) break;
        tmp = S.teams[i]; S.teams[i] = S.teams[j]; S.teams[j] = tmp; saveTeams(); renderPanel(); break;
      case 'team-clear':
        if (S.run.status !== 'ready') { toast('Đang tính giờ'); break; }
        confirmBox('Xóa tất cả trường?', 'Toàn bộ danh sách trường sẽ bị xóa. Kết quả đã lưu vẫn được giữ.', 'Xóa tất cả', function () {
          S.teams = []; S.sel.teamId = null; saveSel(); saveTeams(); renderPanel(); renderAll();
        }, true);
        break;
      case 'mode-rounds': case 'mode-whole':
        if (S.run.status !== 'ready') { toast('Đang tính giờ – kết thúc lượt trước'); break; }
        S.settings.mode = p === 'mode-whole' ? 'whole' : 'rounds';
        S.sel.roundId = rounds()[0].id; saveSel(); saveSettings(); S.run = newRun(); saveRun(); renderPanel(); renderAll(); break;
      case 'round-add': roundForm(null); break;
      case 'round-edit': roundForm(findRound(id)); break;
      case 'round-del':
        tmp = findRound(id);
        if (S.run.status !== 'ready' && currentRound().id === id) { toast('Phần thi này đang được tính giờ'); break; }
        confirmBox('Xóa phần thi?', 'Xóa phần thi <b>' + esc(tmp.name) + '</b>?', 'Xóa', function () {
          S.settings.rounds = S.settings.rounds.filter(function (r) { return r.id !== id; });
          if (S.sel.roundId === id) { S.sel.roundId = S.settings.rounds[0].id; saveSel(); S.run = newRun(); saveRun(); }
          saveSettings(); renderPanel(); renderAll();
        }, true);
        break;
      case 'round-up': case 'round-down':
        var rs = S.settings.rounds; i = -1;
        for (var k = 0; k < rs.length; k++) if (rs[k].id === id) i = k;
        var j2 = p === 'round-up' ? i - 1 : i + 1;
        if (i < 0 || j2 < 0 || j2 >= rs.length) break;
        tmp = rs[i]; rs[i] = rs[j2]; rs[j2] = tmp; saveSettings(); renderPanel(); break;
      case 'side-left': case 'side-right': case 'side-center': S.settings.ctlSide = p.slice(5); saveSettings(); applySide(); renderPanel(); break;
      case 'opt-sound': S.settings.sound = b.checked; saveSettings(); break;
      case 'opt-beep10': S.settings.beep10 = b.checked; saveSettings(); break;
      case 'test-sound': unlockAudio(); var was = S.settings.sound; S.settings.sound = true; beepShort(); setTimeout(gong, 400); S.settings.sound = was; break;
      case 'conn-save':
        S.conn = { url: $('cUrl').value.trim(), key: $('cKey').value.trim() }; save('conn', S.conn);
        S.settings.device = $('cDev').value.trim() || 'Màn hình hội trường'; saveSettings();
        $('connMsg').textContent = 'Đang kiểm tra…';
        ping().then(function (r) { $('connMsg').textContent = r.ok ? '✓ Kết nối tốt: ' + (r.sheet || 'Google Sheet') : '✕ ' + (r.error || 'Không kết nối được'); syncNow(); });
        break;
      case 'sync-now': syncNow(true); break;
      case 'reset-defaults':
        if (S.run.status !== 'ready') { toast('Đang tính giờ'); break; }
        confirmBox('Khôi phục mặc định?', 'Danh sách phần thi và thời gian sẽ trở về mẫu ban đầu.', 'Khôi phục', function () {
          var keep = { sound: S.settings.sound, beep10: S.settings.beep10, device: S.settings.device };
          S.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
          S.settings.sound = keep.sound; S.settings.beep10 = keep.beep10; S.settings.device = keep.device;
          S.sel.roundId = 'r1'; saveSel(); saveSettings(); S.run = newRun(); saveRun(); renderPanel(); renderAll();
        }, true);
        break;
      case 'csv-detail': exportDetail(); break;
      case 'csv-summary': exportSummary(); break;
      case 'res-clear-local':
        if (S.run.status !== 'ready') { toast('Đang tính giờ'); break; }
        var unsent = S.results.filter(function (r) { return !r.synced && !r.deleted; }).length;
        confirmBox('Xóa toàn bộ kết quả trên máy?', 'Xóa <b>' + S.results.length + '</b> kết quả khỏi máy này (dùng để làm sạch dữ liệu chạy thử). Kết quả đã gửi vẫn còn trên Google Sheet' +
          (unsent ? '; <b style="color:var(--red)">' + unsent + ' kết quả chưa gửi sẽ mất</b>' : '') + '.', 'Xóa hết', function () {
          S.results.forEach(function (r) { removeResult(r.id); }); S.results = []; saveResults(); renderPanel(); renderAll(); toast('Đã xóa kết quả trên máy');
        }, true);
        break;
      case 'res-del':
        confirmBox('Xóa kết quả?', 'Xóa kết quả này khỏi máy?', 'Xóa', function () {
          for (var q = 0; q < S.results.length; q++) if (S.results[q].id === id) {
            if (S.results[q].synced) { S.results[q].deleted = true; S.results[q].synced = false; }
            else { removeResult(id); S.results.splice(q, 1); }
            break;
          }
          saveResults(); renderPanel(); syncNow();
        }, true);
        break;
    }
  });

  function pickRound() {
    if (S.settings.mode === 'whole') { openPanel('settings', 'Cài đặt thời gian'); return; }
    if (S.run.status !== 'ready') { toast('Đang tính giờ – kết thúc lượt trước khi đổi phần thi'); return; }
    var h = '<div class="pb-row" style="flex-direction:column;align-items:stretch">';
    S.settings.rounds.forEach(function (r, i) {
      h += '<button class="pbtn ' + (r.id === currentRound().id ? '' : 'light') + '" style="font-size:1.5rem;padding:1rem;text-align:left" data-mbtn-round="' + r.id + '">' +
        (i + 1) + '. ' + esc(r.name) + ' — ' + (r.limit ? fmtSec(r.limit) : 'không giới hạn') + '</button>';
    });
    modal({ title: 'Chọn phần thi', body: h + '</div>', buttons: [{ label: 'Đóng', cls: 'light' }] });
  }
  $('modal').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mbtn-round]'); if (!b) return;
    if (selectRound(b.getAttribute('data-mbtn-round'))) closeModal();
  });

  // ---------------------------------------------------------------- xuất Excel (CSV)
  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function download(name, rows) {
    var csv = '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    toast('Đã tải file ' + name);
  }
  function stamp() { var d = new Date(); return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()); }
  function exportDetail() {
    var rows = [['Ngày thi', 'Phần thi', 'STT', 'Trường dự thi', 'Kiểu đếm', 'Thời gian quy định', 'Bắt đầu', 'Kết thúc', 'Thời gian thực hiện', 'Vượt giờ', 'Kết luận', 'Số lần tạm dừng', 'Tổng tạm dừng', 'Ghi chú', 'Thiết bị', 'Mã']];
    S.results.filter(function (r) { return !r.deleted; }).forEach(function (r) {
      rows.push([r.date, r.roundName, r.stt, r.teamName, r.type === 'down' ? 'Đếm ngược' : 'Đếm xuôi', r.limitMs ? fmt(r.limitMs) : '', fmtClock(new Date(r.startAt)), fmtClock(new Date(r.endAt)),
        fmt(r.elapsedMs, true), r.overMs ? '+' + fmt(r.overMs, true) : '', r.overMs ? 'Vượt giờ' : 'Đúng giờ', r.pauses, fmt(r.pauseMs, true), r.note, r.device, r.id]);
    });
    download('ChiTiet_BamGio_' + stamp() + '.csv', rows);
  }
  // Mỗi cột là một phần thi, gom theo MÃ phần thi (đổi tên không bị tách cột, trùng tên không bị cộng đôi).
  // Chỉ tính kết quả của cách tính đang dùng (không cộng lẫn "Toàn bộ bài thi" với các phần thi).
  function sameMode(r) { return (r.roundId === 'whole') === (S.settings.mode === 'whole'); }
  function exportSummary() {
    var cols = rounds().map(function (r) { return { id: r.id, name: r.name }; }), known = {};
    cols.forEach(function (c) { known[c.id] = 1; });
    var valid = S.results.filter(function (r) { return !r.deleted && sameMode(r); });
    valid.forEach(function (r) { var id = r.roundId || r.roundName; if (!known[id]) { known[id] = 1; cols.push({ id: id, name: r.roundName }); } });
    var teamKeys = [], teamInfo = {};
    S.teams.forEach(function (t, i) { teamKeys.push(t.id); teamInfo[t.id] = { stt: i + 1, name: t.name, unit: t.unit }; });
    var latest = {};
    valid.forEach(function (r) {
      var k = r.teamId || r.teamName;
      if (!teamInfo[k]) { teamKeys.push(k); teamInfo[k] = { stt: '', name: r.teamName, unit: r.teamUnit }; }
      var key = k + '|' + (r.roundId || r.roundName);
      if (!latest[key] || latest[key].endAt < r.endAt) latest[key] = r;
    });
    var head = ['STT', 'Trường dự thi'].concat(cols.map(function (c) { return c.name; })).concat(['Tổng thời gian', 'Tổng vượt giờ', 'Số phần vượt giờ']);
    var rows = [head];
    teamKeys.forEach(function (k) {
      var info = teamInfo[k], row = [info.stt, info.name], tot = 0, over = 0, nOver = 0;
      cols.forEach(function (c) {
        var r = latest[k + '|' + c.id];
        if (r) { tot += r.elapsedMs; over += r.overMs; if (r.overMs) nOver++; row.push(fmt(r.elapsedMs, true) + (r.overMs ? ' (+' + fmt(r.overMs, true) + ')' : '')); }
        else row.push('');
      });
      row.push(tot ? fmt(tot, true) : '', over ? fmt(over, true) : '', nOver || '');
      rows.push(row);
    });
    download('TongHop_BamGio_' + stamp() + '.csv', rows);
  }

  // ---------------------------------------------------------------- đồng bộ Google Drive
  var syncing = false, syncTimer = null, lastSyncError = '';
  function scheduleSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(function () { syncNow(); }, ms || 1000); }
  function post(payload) {
    return fetch(S.conn.url, { method: 'POST', body: JSON.stringify(payload), redirect: 'follow' })
      .then(function (r) { return r.text(); })
      .then(function (t) { try { return JSON.parse(t); } catch (e) { throw new Error('Phản hồi không hợp lệ'); } });
  }
  function ping() {
    if (!S.conn.url) return Promise.resolve({ ok: false, error: 'Chưa có link Apps Script' });
    return post({ action: 'ping', key: S.conn.key }).catch(function (e) { return { ok: false, error: 'Không kết nối được (' + e.message + ')' }; });
  }
  function configPayload() {
    return {
      mode: S.settings.mode,
      teams: S.teams.map(function (t, i) { return { stt: i + 1, name: t.name, unit: '' }; }),
      rounds: rounds().map(function (r) { return { id: r.id, name: r.name, limit: r.limit, type: r.type, warn: r.warn || 0 }; })
    };
  }
  function syncNow(manual) {
    if (!S.conn.url) { renderSync(); if (manual) toast('Chưa kết nối Google Drive – mở link kết nối hoặc vào Cài đặt thời gian'); return; }
    if (syncing || tabBlocked) return;
    var pending = S.results.filter(function (r) { return !r.synced; }).slice(0, 40);
    if (!pending.length && !S.configDirty && !S.roundsDirty) { renderSync(); if (manual) toast('Đã đồng bộ hết'); return; }
    syncing = true; renderSync();
    var renames = S.renames.slice(), pushCfg = S.roundsDirty, sentSig = localCfgSig();
    var payload = { action: 'sync', key: S.conn.key, device: S.settings.device, results: pending, config: configPayload(), pushConfig: pushCfg, renames: renames, resetSeen: S.resetSeen };
    post(payload).then(function (res) {
      syncing = false;
      if (!res.ok) throw new Error(res.error || 'Lỗi máy chủ');
      applyReset(res.resetAt);
      var ok = {}; (res.saved || []).forEach(function (id) { ok[id] = 1; });
      S.results.forEach(function (r) { if (ok[r.id]) r.synced = true; });
      S.results = S.results.filter(function (r) { var gone = r.deleted && r.synced; if (gone) removeResult(r.id); return !gone; });
      if (renames.length) { S.renames = S.renames.slice(renames.length); save('renames', S.renames); }
      if (pushCfg && localCfgSig() === sentSig) { S.roundsDirty = false; save('roundsDirty', false); S.cfgSig = sentSig; save('cfgSig', sentSig); }
      saveResults(); S.configDirty = false; save('configDirty', false); lastSyncError = '';
      var rs = $('resSync'); if (rs) rs.textContent = '✓ Đã lưu lên Google Drive';
      renderSync(); if (panelKind === 'history') renderPanel();
      if (manual) toast('✓ Đã đồng bộ lên Google Drive');
      if (S.results.some(function (r) { return !r.synced; })) scheduleSync(500);
    }).catch(function (e) {
      syncing = false; lastSyncError = e.message || 'lỗi';
      var rs = $('resSync'); if (rs) rs.textContent = 'Đã lưu trên máy – sẽ tự gửi lên Drive khi có mạng';
      renderSync(); if (manual) toast('Chưa gửi được: ' + lastSyncError);
    });
  }
  function renderSync() {
    var n = S.results.filter(function (r) { return !r.synced; }).length, txt, cls;
    if (!S.conn.url) { txt = 'Drive: chưa kết nối'; cls = ''; }
    else if (syncing) { txt = 'Drive: đang gửi…'; cls = 'pending'; }
    else if (lastSyncError) { txt = 'Drive: chờ mạng' + (n ? ' (' + n + ' chưa gửi)' : ''); cls = 'pending'; }
    else if (n) { txt = 'Drive: ' + n + ' chưa gửi'; cls = 'pending'; }
    else { txt = 'Drive: đã đồng bộ ✓'; cls = 'ok'; }
    var els = document.querySelectorAll('[data-sync-label]');
    for (var i = 0; i < els.length; i++) { els[i].textContent = txt; els[i].classList.remove('ok', 'pending'); if (cls) els[i].classList.add(cls); }
  }
  window.addEventListener('online', function () { lastSyncError = ''; syncNow(); });
  setInterval(function () { syncNow(); }, 30000);

  // Đổi tên trường đã có kết quả: giữ mã trường (dấu "Đã thi" còn nguyên), sửa tên trong kết quả trên máy,
  // và báo máy chủ sửa tên ở tab Chi tiết để Tổng hợp không tách thành 2 dòng.
  function queueRename(id, from, to) {
    if (!from || !to || norm(from) === norm(to)) return;
    S.results.forEach(function (r) { if (r.teamId === id) r.teamName = to; });
    saveResults();
    S.renames.push({ from: from, to: to }); save('renames', S.renames); markConfigDirty();
  }
  // Google Sheet vừa được làm sạch (xoaToanBoKetQua): bỏ kết quả chạy thử cũ trên máy.
  // Bỏ kết quả đã gửi trước đó (đã bị xóa trên Sheet) và kết quả lưu trước mốc xóa; giữ kết quả mới.
  function applyReset(at) {
    at = Number(at) || 0;
    if (!at || at <= S.resetSeen) return;
    var drop = 0;
    S.results = S.results.filter(function (r) { var old = r.synced || (r.savedAt || 0) < at; if (old) { removeResult(r.id); drop++; } return !old; });
    S.resetSeen = at; save('resetSeen', at); saveResults();
    if (drop) { toast('Đã xóa ' + drop + ' kết quả chạy thử (Google Sheet vừa được làm sạch)', 4000); renderAll(); if (panelKind) renderPanel(); }
  }

  // ---------------------------------------------------------------- danh sách trường <-> Google Sheet
  // Nhập tên trường ở tab "Danh sách trường" trên Google Sheet: web tự lấy về. Sửa trên web: web ghi ngược lên Sheet.
  var teamSyncing = false, lastTeamSync = 0, teamSyncAgain = false;
  function norm(n) { return String(n || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function teamSync(manual) {
    if (!S.conn.url) { if (manual) toast('Chưa kết nối Google Drive'); return; }
    if (tabBlocked) return;
    if (teamSyncing) { teamSyncAgain = true; return; }   // đang bận: chạy lại ngay sau khi xong
    teamSyncing = true;
    var names = S.teams.map(function (t) { return t.name; });
    var done = function () { teamSyncing = false; lastTeamSync = Date.now(); if (teamSyncAgain) { teamSyncAgain = false; setTimeout(function () { teamSync(); }, 50); } };
    if (S.teamsDirty) {
      post({ action: 'setTeams', key: S.conn.key, teams: names }).then(function (res) {
        done();
        var same = S.teams.map(function (t) { return t.name; }).join('|') === names.join('|');
        if (res) applyReset(res.resetAt);
        if (res && res.ok && same) { S.teamsDirty = false; save('teamsDirty', false); if (manual) toast('✓ Đã ghi danh sách trường lên Google Sheet'); }
      }).catch(function () { done(); if (manual) toast('Chưa ghi được lên Google Sheet (mất mạng?)'); });
      return;
    }
    post({ action: 'getTeams', key: S.conn.key }).then(function (res) {
      done();
      if (res) applyReset(res.resetAt);
      if (!res || !res.ok || !res.teams) { if (manual) toast('Chưa lấy được danh sách (máy chủ cũ?)'); return; }
      if ('config' in res) applySheetConfig(res.config);
      if (S.teamsDirty) { setTimeout(function () { teamSync(); }, 100); return; }  // trong lúc chờ, web vừa sửa danh sách: ghi lên Sheet trước
      var sheet = res.teams;
      if (!sheet.length) {
        if (S.teams.length) { S.teamsDirty = true; save('teamsDirty', true); teamSync(manual); }   // Sheet trống: đẩy danh sách trên máy lên
        else if (manual) toast('Tab “Danh sách trường” trên Google Sheet đang trống');
        return;
      }
      if (sheet.map(norm).join('|') === S.teams.map(function (t) { return norm(t.name); }).join('|')) { if (manual) toast('Danh sách trường đã khớp với Google Sheet'); return; }
      if (S.run.status !== 'ready') return;                 // đang tính giờ: để lượt sau
      var byName = {}, inSheet = {}, sameLen = sheet.length === S.teams.length, oldTeams = S.teams;
      oldTeams.forEach(function (t) { byName[norm(t.name)] = t; });
      sheet.forEach(function (n) { inSheet[norm(n)] = 1; });
      S.teams = sheet.map(function (n, i) {
        var old = byName[norm(n)], cand = oldTeams[i];
        if (!old && sameLen && cand && !inSheet[norm(cand.name)]) { old = cand; queueRename(cand.id, cand.name, n); }   // sửa tên tại chỗ
        return { id: old ? old.id : uid(), name: n, unit: '' };
      });
      save('teams', S.teams); markConfigDirty();
      if (S.sel.teamId && teamIndex(S.sel.teamId) < 0) { S.sel.teamId = null; saveSel(); }
      if (!S.sel.teamId && S.teams.length) { S.sel.teamId = S.teams[0].id; saveSel(); }
      renderAll(); if (panelKind === 'teams') renderPanel();
      toast('✓ Đã cập nhật ' + S.teams.length + ' trường từ Google Sheet');
    }).catch(function () { done(); if (manual) toast('Chưa lấy được danh sách (mất mạng?)'); });
  }
  setInterval(function () { teamSync(); }, 20000);

  // ---------------------------------------------------------------- cấu hình thời gian <-> Google Sheet
  // Sửa tab "Cấu hình thời gian" trên Sheet: các máy tự lấy về. Sửa trên web: web ghi ngược lên Sheet.
  function applySheetConfig(cfg) {
    if (cfg && cfg.invalid) return;                                   // Sheet đang sai định dạng: giữ cấu hình cũ
    if (!cfg || !cfg.rounds || !cfg.rounds.length) {                  // tab trống: đẩy cấu hình trên máy lên
      if (!S.roundsDirty) { S.roundsDirty = true; save('roundsDirty', true); markConfigDirty(); }
      return;
    }
    if (S.roundsDirty) { scheduleSync(300); return; }                 // web vừa sửa: ghi lên Sheet trước
    var sig = cfgSig(cfg.mode, cfg.rounds);
    if (sig === localCfgSig()) { if (S.cfgSig !== sig) { S.cfgSig = sig; save('cfgSig', sig); } return; }
    if (S.run.status !== 'ready') return;                             // đang tính giờ: để lượt sau
    var before = JSON.stringify(currentRound());
    var list = cfg.rounds.map(function (r) { return { id: String(r.id), name: String(r.name), limit: +r.limit || 0, type: r.type === 'up' ? 'up' : 'down', warn: +r.warn || 0 }; });
    if (cfg.mode === 'whole') { S.settings.mode = 'whole'; list[0].id = 'whole'; S.settings.whole = list[0]; }
    else { S.settings.mode = 'rounds'; S.settings.rounds = list; }
    save('settings', S.settings);
    S.cfgSig = localCfgSig(); save('cfgSig', S.cfgSig);
    if (!rounds().some(function (r) { return r.id === S.sel.roundId; })) { S.sel.roundId = rounds()[0].id; saveSel(); }
    if (JSON.stringify(currentRound()) !== before || S.run.roundId !== S.sel.roundId) { S.run = newRun(); saveRun(); }
    renderAll(); if (panelKind) renderPanel();
    toast('✓ Đã cập nhật cấu hình thời gian từ Google Sheet');
  }

  // link kết nối: ...#ketnoi=<base64url {u,k}>
  function readSetupLink() {
    var m = /[#&]ketnoi=([A-Za-z0-9_\-]+)/.exec(location.hash || '');
    if (!m) return;
    try {
      var b64 = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (b64.length % 4) b64 += '=';
      var o = JSON.parse(atob(b64));
      if (o.u) { S.conn = { url: o.u, key: o.k || '' }; save('conn', S.conn); markConfigDirty(); setTimeout(function () { toast('✓ Đã lưu kết nối Google Drive', 3500); }, 300); }
    } catch (e) { toast('Link kết nối không hợp lệ'); }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  }

  // ---------------------------------------------------------------- nút & phím tắt
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-action]'); if (b) {
      var a = b.getAttribute('data-action');
      switch (a) {
        case 'go-timer': showScreen('timer'); location.hash = 'bamgio'; break;
        case 'go-home':
          if (S.run.status === 'running') { toast('Đồng hồ vẫn đang chạy ngầm'); }
          showScreen('home'); location.hash = ''; break;
        case 'fullscreen': toggleFullscreen(); break;
        case 'toggle': toggle(); break;
        case 'finish': finish(); break;
        case 'reset': reset(); break;
        case 'next-team': nextTeam(); break;
        case 'open-teams': if (S.run.status === 'ready') openTeams(); else toast('Đang tính giờ – kết thúc lượt trước khi đổi trường'); break;
        case 'open-settings': openPanel('settings', 'Cài đặt thời gian'); break;
        case 'open-history': openPanel('history', 'Lịch sử kết quả'); break;
        case 'close-panel': closePanel(); break;
        case 'pick-round': pickRound(); break;
        case 'set-limit':
          if (S.run.status !== 'ready') break;
          modal({ title: 'Thời gian cho lượt này', body: '<div class="field">Nhập phút:giây (VD 04:30)<input id="fLim" type="text" value="' + fmt(S.run.limitMs) + '"></div>', buttons: [
            { label: 'Hủy', cls: 'light' },
            { label: 'Áp dụng', primary: true, onClick: function () { var v = parseMMSS($('fLim').value); if (v === null) { toast('Không hợp lệ'); return false; } S.run.limitMs = v * 1000; saveRun(); renderAll(); } }
          ] });
          break;
        case 'reset-limit': if (S.run.status === 'ready') { S.run = newRun(); saveRun(); renderAll(); } break;
      }
      return;
    }
    var adj = e.target.closest('[data-adj]'); if (adj) adjustLimit(+adj.getAttribute('data-adj'));
  });

  // nút vừa bấm không giữ tiêu điểm, để phím Space/Enter chỉ dùng cho phím tắt
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (b && b.blur) setTimeout(function () { b.blur(); }, 0);
  }, true);
  document.addEventListener('keyup', function (e) {
    if ((e.key === ' ' || e.key === 'Enter') && (e.target.tagName || '').toLowerCase() === 'button') e.preventDefault();
  }, true);

  document.addEventListener('keydown', function (e) {
    if (tabBlocked) { e.preventDefault(); return; }
    if ((e.target.tagName || '').toLowerCase() === 'button' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); e.target.blur(); }
    var tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if ($('modalBg').classList.contains('show')) {
      if (e.key === 'Escape' && modalOpts && !modalOpts.noEsc) closeModal();
      else if (e.key === 'Enter' && tag !== 'textarea') { e.preventDefault(); modalPrimary(); }
      return;
    }
    if (e.key === 'Escape' && $('overlay').classList.contains('show')) { closePanel(); return; }
    if (typing || $('overlay').classList.contains('show')) return;
    var onTimer = document.body.classList.contains('screen-timer');
    if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); return; }
    if (!onTimer) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showScreen('timer'); } return; }
    if (e.key === ' ' || e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); toggle(); }
    else if (e.key === 'Enter') { e.preventDefault(); finish(); }
    else if (e.key === 'n' || e.key === 'N') nextTeam();
    else if (e.key === 'r' || e.key === 'R') reset();
  });

  // ---------------------------------------------------------------- chỉ dùng một tab
  var tabBlocked = false, bc = null;
  function blockTab(on) {
    tabBlocked = on;
    var el = $('tabBlock');
    if (on && !el) {
      el = document.createElement('div'); el.id = 'tabBlock';
      el.setAttribute('style', 'position:fixed;inset:0;z-index:9999;background:rgba(0,30,80,.94);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;font:600 22px Roboto,sans-serif;text-align:center;padding:40px');
      el.innerHTML = '<div>Web bấm giờ đang mở ở một tab hoặc cửa sổ khác.<br>Dùng hai nơi cùng lúc có thể làm mất kết quả.</div>' +
        '<button id="tabTake" style="font:700 20px Roboto,sans-serif;padding:14px 28px;border-radius:10px;border:0;background:#fff;color:#003284;cursor:pointer">Dùng tab này</button>';
      document.body.appendChild(el);
      $('tabTake').addEventListener('click', function () { if (bc) bc.postMessage({ t: 'takeover', id: SID }); location.reload(); });
    }
    if (el) el.style.display = on ? 'flex' : 'none';
  }
  try {
    if ('BroadcastChannel' in window) {
      bc = new BroadcastChannel('htpcmt');
      bc.onmessage = function (e) {
        var m = e.data || {}; if (m.id === SID) return;
        if (m.t === 'hello' && !tabBlocked) bc.postMessage({ t: 'busy', id: SID });
        else if (m.t === 'busy' || m.t === 'takeover') blockTab(true);
      };
      bc.postMessage({ t: 'hello', id: SID });
    }
  } catch (e) {}
  // Tab khác (hoặc cửa sổ khác) vừa ghi: cập nhật theo, không ghi đè ngược lại
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key.indexOf(NS) !== 0) return;
    var k = e.key.slice(NS.length);
    if (k === 'results') { S.results = load('results', []).filter(function (r) { return !S.removed[r.id]; }); }
    else if (k === 'teams' || k === 'settings' || k === 'sel') { S[k] = load(k, S[k]); }
    else return;
    renderAll(); if (panelKind) renderPanel();
  });

  // ---------------------------------------------------------------- khởi động
  readSetupLink();
  renderClock();
  if (S.run.status === 'confirm' || location.hash === '#bamgio' || S.run.status !== 'ready') {
    showScreen('timer');
    if (S.run.status === 'confirm') showFinishConfirm();
    if (S.run.status === 'running') requestWake();
  }
  renderAll();
  tick(); setInterval(tick, 100);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(centerDigits);
  setTimeout(function () { syncNow(); }, 2000);
  setTimeout(function () { teamSync(); }, 1200);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        reg.update(); setInterval(function () { reg.update(); }, 5 * 60 * 1000); // kiểm tra bản mới mỗi 5 phút
      }).catch(function () {});
    });
    // Có bản mới: tự tải lại trang (chỉ khi đồng hồ không chạy, để không làm phiền lượt thi)
    var hadController = !!navigator.serviceWorker.controller, pendingReload = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }
      pendingReload = true; tryReload();
    });
    function tryReload() {
      if (!pendingReload) return;
      if (S.run.status === 'ready' && !$('modalBg').classList.contains('show') && !$('overlay').classList.contains('show')) location.reload();
      else setTimeout(tryReload, 3000);
    }
  }
})();
