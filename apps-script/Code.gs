/**
 * Apps Script gắn với Google Sheet "Tổng hợp kết quả bấm giờ - Hội thi PCMT 2026".
 * Nhận kết quả từ web bấm giờ và ghi vào các tab: Tổng hợp, Chi tiết, Đội thi, Cấu hình thời gian, Nhật ký.
 *
 * Cài đặt: dán mã này vào Tiện ích mở rộng → Apps Script, thay MA_BAO_MAT, chạy hàm caiDat một lần,
 * rồi Triển khai → Ứng dụng web (Thực thi: Tôi · Quyền truy cập: Bất kỳ ai).
 */
var MA_BAO_MAT = 'hpu2-bcSTPDBZBSJHmhHJ97knhndX'; // phải trùng với DEFAULT_CONN.key trong js/app.js
var TZ = 'Asia/Ho_Chi_Minh';
var TEN_HOI_THI = 'HỘI THI TÌM HIỂU PHÁP LUẬT VỀ PHÒNG, CHỐNG MA TÚY DÀNH CHO HSSV KHU VỰC MIỀN BẮC NĂM 2026';
var SH = { sum: 'Tổng hợp', det: 'Chi tiết', team: 'Danh sách trường', cfg: 'Cấu hình thời gian', log: 'Nhật ký' };
var TEAM_HEAD = ['STT', 'Tên trường dự thi (nhập vào cột này, mỗi dòng một trường)'];
var DET_HEAD = ['Thời điểm ghi (máy chủ)', 'Ngày thi', 'Phần thi', 'STT', 'Trường dự thi', 'Đơn vị', 'Kiểu đếm', 'Thời gian quy định',
  'Bắt đầu', 'Kết thúc', 'Thời gian thực hiện', 'Vượt giờ', 'Kết luận', 'Số lần tạm dừng', 'Tổng tạm dừng', 'Ghi chú',
  'Thiết bị', 'Trạng thái', 'Thực hiện (giây)', 'Vượt giờ (giây)', 'Mã bản ghi', 'Mã phần thi'];
var COL_STATUS = 18, COL_ID = 21, COL_ROUND_ID = 22;
var CFG_HEAD = ['Phần thi', 'Thời gian quy định', 'Kiểu đếm', 'Cảnh báo khi còn', 'Cách tính', 'Mã phần thi'];
var MODE_WHOLE = 'Một mốc cho toàn bộ bài thi';
var NAVY = '#003284', RED = '#CA0024';

function ss_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SSID'));
  return ss;
}
function sheet_(name) { var ss = ss_(); return ss.getSheetByName(name) || ss.insertSheet(name); }

/** Chạy một lần: tạo các tab và tiêu đề */
function caiDat() {
  var ss = ss_();
  PropertiesService.getScriptProperties().setProperty('SSID', ss.getId());
  ss.setSpreadsheetTimeZone(TZ);
  [SH.sum, SH.det, SH.team, SH.cfg, SH.log].forEach(function (n) { if (!ss.getSheetByName(n)) ss.insertSheet(n); });
  ss.getSheets().forEach(function (s) {
    var n = s.getName();
    if ([SH.sum, SH.det, SH.team, SH.cfg, SH.log].indexOf(n) < 0 && s.getLastRow() === 0) ss.deleteSheet(s);
  });
  header_(sheet_(SH.det), DET_HEAD);
  var oldTeam = ss.getSheetByName('Đội thi');
  if (oldTeam && !ss.getSheetByName(SH.team)) oldTeam.setName(SH.team); else if (oldTeam) ss.deleteSheet(oldTeam);
  var team = sheet_(SH.team);
  header_(team, TEAM_HEAD);
  team.setColumnWidth(1, 60); team.setColumnWidth(2, 520);
  team.getRange(1, 2).setNote('Nhập tên các trường dự thi vào cột B (từ dòng 2). Web bấm giờ tự lấy danh sách này về; sửa trên web cũng được ghi ngược lại đây.');
  sheet_(SH.det).hideColumns(6); // cột Đơn vị không dùng (mỗi trường một đội)
  sheet_(SH.det).hideColumns(COL_ROUND_ID);
  header_(sheet_(SH.cfg), CFG_HEAD);
  header_(sheet_(SH.log), ['Thời điểm ghi', 'Thiết bị', 'Mã bản ghi', 'Trường dự thi', 'Phần thi', 'Diễn biến']);
  ss.setActiveSheet(sheet_(SH.sum)); ss.moveActiveSheet(1);
  ss.setActiveSheet(sheet_(SH.team)); ss.moveActiveSheet(2);
  ss.setActiveSheet(sheet_(SH.sum));
  rebuildSummary_({});
  return 'Đã cài đặt xong: ' + ss.getName();
}

function header_(sh, cols) {
  if (sh.getLastRow() === 0) sh.appendRow(cols);
  sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground(NAVY).setFontColor('#ffffff').setWrap(true);
  sh.setFrozenRows(1);
}

/** Mốc lần xóa kết quả gần nhất (xoaToanBoKetQua): máy bấm giờ nhận mốc này và tự bỏ kết quả chạy thử cũ. */
function resetAt_() { return Number(PropertiesService.getScriptProperties().getProperty('RESET_AT') || 0); }
/** Đổi tên trường trong tab Chi tiết và Nhật ký, để Tổng hợp không tách thành 2 dòng khi sửa tên (VD sửa chính tả). */
function renameTeams_(list) {
  if (!list || !list.length) return;
  [[sheet_(SH.det), 5], [sheet_(SH.log), 4]].forEach(function (x) {
    var sh = x[0], col = x[1], n = sh.getLastRow() - 1;
    if (n < 1) return;
    var rg = sh.getRange(2, col, n, 1), v = rg.getValues(), changed = false;
    v.forEach(function (row) {
      list.forEach(function (rn) { if (rn && rn.from && rn.to && String(row[0]).trim() === String(rn.from).trim()) { row[0] = String(rn.to); changed = true; } });
    });
    if (changed) rg.setValues(v);
  });
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doGet() { return out_({ ok: true, msg: 'Máy chủ bấm giờ HPU2 đang hoạt động' }); }

function doPost(e) {
  var data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Dữ liệu không hợp lệ' }); }
  if (!data || data.key !== MA_BAO_MAT) return out_({ ok: false, error: 'Sai mã bảo mật' });
  if (data.action === 'ping') return out_({ ok: true, sheet: ss_().getName() });
  if (data.action === 'getTeams') return out_({ ok: true, teams: readTeams_(), config: readConfig_(), resetAt: resetAt_() });
  if (data.action === 'setTeams') {
    var lk = LockService.getScriptLock(); lk.tryLock(20000);
    try { writeTeams_(data.teams || []); rebuildSummary_({}); return out_({ ok: true, teams: readTeams_(), resetAt: resetAt_() }); }
    finally { lk.releaseLock(); }
  }
  if (data.action !== 'sync') return out_({ ok: false, error: 'Lệnh không hợp lệ' });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return out_({ ok: false, error: 'Máy chủ bận, thử lại sau' });
  try {
    if (data.renames) renameTeams_(data.renames);
    // Máy chưa biết lần làm sạch mới nhất: bỏ qua kết quả chạy thử lưu trước mốc xóa (vẫn báo "đã nhận" để máy thôi gửi lại)
    var ra = resetAt_(), seen = Number(data.resetSeen || 0), skipped = [];
    var incoming = (data.results || []).filter(function (r) {
      if (ra && seen < ra && r && r.id && !r.deleted && Number(r.savedAt || 0) < ra) { skipped.push(r.id); return false; }
      return true;
    });
    var saved = saveResults_(incoming, data.device || '').concat(skipped);
    if (data.config && data.pushConfig) saveConfig_(data.config);   // chỉ ghi khi cấu hình vừa được sửa trên web
    rebuildSummary_(data.config || {});
    return out_({ ok: true, saved: saved, resetAt: resetAt_(), renamed: (data.renames || []).length });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function pad_(n) { return (n < 10 ? '0' : '') + n; }
function fmt_(ms, tenths) {
  ms = Math.max(0, Number(ms) || 0);
  var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  var o = (h > 0 ? h + ':' + pad_(m) : pad_(m)) + ':' + pad_(s);
  if (tenths) o += '.' + Math.floor((ms % 1000) / 100);
  return o;
}
/** Quy tắc làm tròn duy nhất (trùng với web): cắt xuống đến 0,1 giây; vượt giờ tính từ số đã cắt. */
function tenths_(ms) { return Math.floor(Math.max(0, Number(ms) || 0) / 100); }
function overTenths_(r) { var lim = Number(r.limitMs) || 0; return lim > 0 ? Math.max(0, tenths_(r.elapsedMs) - Math.ceil(lim / 100)) : 0; }
function time_(ms) { return ms ? Utilities.formatDate(new Date(Number(ms)), TZ, 'HH:mm:ss') : ''; }

function saveResults_(results, device) {
  if (!results.length) return [];
  var det = sheet_(SH.det), log = sheet_(SH.log);
  if (det.getLastRow() === 0) header_(det, DET_HEAD);
  var n = det.getLastRow() - 1, ids = {};
  if (n > 0) det.getRange(2, COL_ID, n, 1).getValues().forEach(function (r, i) { ids[r[0]] = i + 2; });
  var now = Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss');
  var rows = [], logs = [], saved = [];
  results.forEach(function (r) {
    if (!r || !r.id) return;
    if (r.deleted) {
      if (ids[r.id]) det.getRange(ids[r.id], COL_STATUS).setValue('Đã hủy');
      saved.push(r.id); return;
    }
    if (!ids[r.id]) {
      var elT = tenths_(r.elapsedMs), ovT = overTenths_(r);
      rows.push([now, r.date || '', r.roundName || '', r.stt || '', r.teamName || '', r.teamUnit || '',
        r.type === 'up' ? 'Đếm xuôi' : 'Đếm ngược', r.limitMs ? fmt_(r.limitMs) : 'Không giới hạn',
        time_(r.startAt), time_(r.endAt), fmt_(elT * 100, true), ovT ? '+' + fmt_(ovT * 100, true) : '',
        ovT ? 'Vượt giờ' : 'Đúng giờ', r.pauses || 0, fmt_(tenths_(r.pauseMs) * 100, true), r.note || '', r.device || device,
        'Hợp lệ', elT / 10, ovT / 10, r.id, r.roundId || '']);
      logs.push([now, r.device || device, r.id, r.teamName || '', r.roundName || '',
        (r.events || []).map(function (ev) { return time_(ev.at) + ' ' + ev.ev + ' (' + fmt_(ev.el, true) + ')'; }).join(' → ')]);
      ids[r.id] = -1;
    }
    saved.push(r.id);
  });
  if (rows.length) {
    var start = det.getLastRow() + 1;
    det.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
    rows.forEach(function (row, i) { if (row[11]) det.getRange(start + i, 11, 1, 3).setFontColor(RED).setFontWeight('bold'); });
    log.getRange(log.getLastRow() + 1, 1, logs.length, logs[0].length).setValues(logs);
  }
  return saved;
}

function saveConfig_(cfg) {
  var c = sheet_(SH.cfg);
  c.clear(); header_(c, CFG_HEAD);
  var r = (cfg.rounds || []).map(function (x) {
    return [x.name, x.limit ? fmt_(x.limit * 1000) : 'Không giới hạn', x.type === 'up' ? 'Đếm xuôi' : 'Đếm ngược',
      x.warn ? fmt_(x.warn * 1000) : '', cfg.mode === 'whole' ? MODE_WHOLE : 'Theo từng phần thi', x.id || ''];
  });
  if (r.length) c.getRange(2, 1, r.length, CFG_HEAD.length).setNumberFormat('@').setValues(r);   // giữ "15:00" là chữ (phút:giây), không để Sheet đổi thành giờ
  c.autoResizeColumns(1, CFG_HEAD.length);
}

/** "15:00" → 900 giây (phút:giây); "1:00:00" → giờ:phút:giây; "15" → 15 phút; trống / "Không giới hạn" → 0. Sai định dạng → -1. */
function parseDur_(s) {
  s = String(s == null ? '' : s).trim();
  if (!s || /không/i.test(s)) return 0;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(s)) return -1;
  var p = s.split(':').map(Number);
  if (p.length === 1) return p[0] * 60;
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0] * 3600 + p[1] * 60 + p[2];
}

/** Đọc tab "Cấu hình thời gian" (BTC có thể sửa trực tiếp trên Sheet): web bấm giờ lấy về.
 *  Dòng thiếu "Mã phần thi" được cấp mã mới và ghi lại vào Sheet để các máy dùng chung một mã. */
function readConfig_() {
  var c = sheet_(SH.cfg), n = c.getLastRow() - 1;
  if (n < 1) return null;
  var rg = c.getRange(2, 1, n, CFG_HEAD.length), v = rg.getDisplayValues(), raw = rg.getValues(), whole = false, out = [], seen = {}, fix = [];
  // Gõ "15:00" vào ô định dạng tự động, Sheet hiểu là 15 giờ và có thể hiện "15:00:00": vẫn hiểu là 15 phút
  v.forEach(function (r, i) { [1, 3].forEach(function (k) { if (raw[i][k] instanceof Date && /^\d+:\d{2}:00$/.test(r[k])) r[k] = r[k].slice(0, -3); }); });
  v.forEach(function (r, i) { if (String(r[0]).trim() && String(r[4]) === MODE_WHOLE) whole = true; });
  v.forEach(function (r, i) {
    var name = String(r[0]).replace(/\s+/g, ' ').trim();
    if (!name) return;
    var limit = parseDur_(r[1]), warn = parseDur_(r[3]);
    if (limit < 0 || limit > 86400) return;            // thời gian không đọc được: bỏ dòng này
    if (warn < 0) warn = 0;
    var id = String(r[5] || '').trim();
    if (whole) id = 'whole';
    if (!id || seen[id]) { id = 'r' + (Date.now() + i).toString(36); fix.push([i, id]); }
    seen[id] = 1;
    out.push({ id: id, name: name, limit: limit, type: (limit && !/xuôi/i.test(r[2])) ? 'down' : 'up', warn: limit ? Math.min(warn, limit) : 0 });
  });
  fix.forEach(function (f) { c.getRange(2 + f[0], 6).setValue(f[1]); });
  if (!out.length) return v.some(function (r) { return String(r[0]).trim(); }) ? { invalid: true } : null;   // có dòng nhưng sai định dạng: máy giữ cấu hình cũ
  if (whole) out = out.slice(0, 1);
  return { mode: whole ? 'whole' : 'rounds', rounds: out };
}

/** Dựng lại tab Tổng hợp: mỗi đội 1 dòng, mỗi phần thi 1 cột (lấy lần bấm giờ gần nhất).
 *  Gom theo MÃ phần thi (cột ẩn "Mã phần thi"): đổi tên phần thi không bị tách cột, hai phần trùng tên không bị gộp.
 *  Chỉ tính kết quả của cách tính đang dùng (không cộng lẫn "Toàn bộ bài thi" với các phần thi). */
function rebuildSummary_(cfg) {
  var det = sheet_(SH.det), sum = sheet_(SH.sum);
  var roundNames = [], roundKeys = [], idToKey = {}, teamKeys = [], teamInfo = {}, modeWhole = false;
  var cfgSheet = sheet_(SH.cfg);
  var addRound = function (key, name) { if (roundKeys.indexOf(key) < 0) { roundKeys.push(key); roundNames.push(name); } };
  if (cfgSheet.getLastRow() > 1) cfgSheet.getRange(2, 1, cfgSheet.getLastRow() - 1, CFG_HEAD.length).getValues().forEach(function (r) {
    if (!r[0]) return;
    if (String(r[4]) === MODE_WHOLE) modeWhole = true;
    var id = String(r[5] || ''), key = id ? 'id:' + id : 'name:' + String(r[0]);
    if (id) idToKey[id] = key;
    addRound(key, String(r[0]));
  });
  var hasIds = Object.keys(idToKey).length > 0;
  readTeams_().forEach(function (name, i) { if (teamInfo[name]) return; teamKeys.push(name); teamInfo[name] = { stt: i + 1, name: name }; });
  var latest = {};
  if (det.getLastRow() > 1) {
    det.getRange(2, 1, det.getLastRow() - 1, DET_HEAD.length).getValues().forEach(function (r, i) {
      if (r[COL_STATUS - 1] === 'Đã hủy') return;
      var rid = String(r[COL_ROUND_ID - 1] || ''), k = String(r[4]).trim();
      if (rid && hasIds && ((rid === 'whole') !== modeWhole)) return;   // kết quả của cách tính khác
      var round;
      if (rid && idToKey[rid]) round = idToKey[rid];
      else {
        var byName = 'name:' + String(r[2]);   // dòng cũ chưa có mã, hoặc phần thi đã xóa: gom theo tên
        for (var q = 0; q < roundKeys.length; q++) if (roundNames[q] === String(r[2])) { byName = roundKeys[q]; break; }
        round = rid && roundKeys.indexOf(byName) < 0 ? 'id:' + rid : byName;
        addRound(round, String(r[2]));
      }
      if (!teamInfo[k]) { teamKeys.push(k); teamInfo[k] = { stt: r[3], name: r[4] }; }
      latest[k + '||' + round] = { el: Math.round((Number(r[18]) || 0) * 10), over: Math.round((Number(r[19]) || 0) * 10), order: i };   // phần mười giây, số nguyên
    });
  }
  var head = ['STT', 'Trường dự thi'].concat(roundNames).concat(['Tổng thời gian', 'Tổng vượt giờ', 'Số phần vượt giờ']);
  var rows = [], overCells = [];
  teamKeys.forEach(function (k, ri) {
    var info = teamInfo[k], row = [info.stt, info.name], tot = 0, over = 0, nOver = 0;
    roundKeys.forEach(function (rn, ci) {
      var x = latest[k + '||' + rn];
      if (!x) { row.push(''); return; }
      tot += x.el; over += x.over;
      if (x.over > 0) { nOver++; overCells.push([ri, 2 + ci]); }
      row.push(fmt_(x.el * 100, true) + (x.over > 0 ? ' (+' + fmt_(x.over * 100, true) + ')' : ''));
    });
    row.push(tot ? fmt_(tot * 100, true) : '', over ? fmt_(over * 100, true) : '', nOver || '');
    rows.push(row);
  });

  sum.clear();
  sum.getRange(1, 1).setValue('TỔNG HỢP KẾT QUẢ BẤM GIỜ – ' + TEN_HOI_THI).setFontWeight('bold').setFontSize(13).setFontColor(RED);
  sum.getRange(2, 1).setValue('Trường Đại học Sư phạm Hà Nội 2 · Cập nhật lúc ' + Utilities.formatDate(new Date(), TZ, 'HH:mm:ss dd/MM/yyyy') +
    ' · Mỗi ô là lần bấm giờ gần nhất của đội ở phần thi đó (xem đủ các lần ở tab Chi tiết).').setFontColor('#555555');
  sum.getRange(4, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground(NAVY).setFontColor('#ffffff').setWrap(true).setVerticalAlignment('middle');
  if (rows.length) {
    sum.getRange(5, 1, rows.length, head.length).setValues(rows).setVerticalAlignment('middle');
    sum.getRange(5, head.length - 2, rows.length, 1).setFontWeight('bold');
    overCells.forEach(function (c) { sum.getRange(5 + c[0], 1 + c[1]).setFontColor(RED).setFontWeight('bold').setBackground('#fde5e9'); });
    sum.getRange(4, 1, rows.length + 1, head.length).setBorder(true, true, true, true, true, true, '#c9d6e3', SpreadsheetApp.BorderStyle.SOLID);
  } else {
    sum.getRange(5, 1).setValue('Chưa có kết quả.').setFontColor('#888888');
  }
  sum.setFrozenRows(4);
  sum.setColumnWidth(1, 50); sum.setColumnWidth(2, 340);
  for (var c = 3; c <= head.length; c++) sum.setColumnWidth(c, 150);
}

/** Xóa toàn bộ kết quả (dùng để làm sạch dữ liệu chạy thử trước khi thi). Không xóa danh sách đội, cấu hình. */
function xoaToanBoKetQua() {
  [SH.det, SH.log].forEach(function (n) {
    var sh = sheet_(n);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clear();
  });
  PropertiesService.getScriptProperties().setProperty('RESET_AT', String(Date.now()));   // các máy sẽ tự xóa kết quả chạy thử cũ
  rebuildSummary_({});
  return 'Đã xóa toàn bộ kết quả';
}

/** Danh sách trường (cột B tab "Danh sách trường", bỏ dòng trống, bỏ trùng) */
function readTeams_() {
  var sh = sheet_(SH.team), n = sh.getLastRow() - 1, out = [], seen = {};
  if (n < 1) return out;
  sh.getRange(2, 2, n, 1).getValues().forEach(function (r) {
    var name = String(r[0] == null ? '' : r[0]).replace(/\s+/g, ' ').trim();
    if (name && !seen[name.toLowerCase()]) { seen[name.toLowerCase()] = 1; out.push(name); }
  });
  return out;
}
/** Ghi danh sách trường từ web (thay toàn bộ cột A:B từ dòng 2) */
function writeTeams_(names) {
  var sh = sheet_(SH.team);
  if (sh.getLastRow() === 0) header_(sh, TEAM_HEAD);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  var rows = names.map(function (n, i) { return [i + 1, String(n)]; });
  if (rows.length) sh.getRange(2, 1, rows.length, 2).setValues(rows);
}
