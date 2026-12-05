/**
 * GOOGLE APPS SCRIPT — TỰ ĐỘNG ĐỒNG BỘ GIỜ HỌC, TASK & CHẤM BÀI DỊCH AI
 * -------------------------------------------------------------------------
 * Cách cài đặt (chỉ làm 1 lần duy nhất):
 * 1. Tạo 1 file Google Sheet mới trên Google Drive của bạn.
 * 2. Vào menu: Tiện ích mở rộng (Extensions) -> Apps Script.
 * 3. Xóa hết code mẫu, dán toàn bộ code trong file này vào -> nhấn Lưu (Ctrl+S).
 * 4. (Để bật AI chấm bài dịch cuối Task):
 *    Vào Cài đặt dự án (Project Settings -> biểu tượng bánh răng) -> Thuộc tính tập lệnh (Script Properties)
 *    -> Thêm thuộc tính: Property = GEMINI_API_KEY , Value = <API Key Google AI Studio của bạn>.
 *    (KHÔNG dán API key trực tiếp vào code public trên GitHub!)
 * 5. Nhấn Triển khai (Deploy) -> Tùy chọn triển khai mới (New deployment):
 *    - Loại (Type): Ứng dụng web (Web app)
 *    - Thực thi dưới dạng (Execute as): Tôi (Me)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 6. Copy đường link Web App URL (dạng https://script.google.com/macros/s/.../exec)
 *    và dán vào biến window.APP_SYNC_URL trong file data/accounts.js!
 */

var SHEET_NAME = 'BangGioHoc';
var TRANS_SHEET_NAME = 'BangBaiDich';
var WRITING_SHEET_NAME = 'BangBaiWriting';
var SPEAKING_SHEET_NAME = 'BangBaiSpeaking';
var GRADING_DETAIL_SHEET_NAME = 'BangChiTietChamAI';

function getOrCreateSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow([
      'ID',
      'Họ tên học viên',
      'Hôm nay (phút)',
      'Tuần này (phút)',
      'Tháng này (phút)',
      'Đã thuộc (từ)',
      'Chuỗi ngày',
      'Cập nhật lúc',
      'Dữ liệu đồng bộ (JSON)'
    ]);
    sheet.setFrozenRows(1);
    sheet.getRange('1:1').setFontWeight('bold');
  }
  return sheet;
}

function getOrCreateTransSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(TRANS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(TRANS_SHEET_NAME);
    sheet.appendRow([
      'Thời gian',
      'ID',
      'Họ tên',
      'Task',
      'Điểm (/10)',
      'Kết quả',
      'Bản dịch học viên',
      'Tóm tắt ý chính',
      'Nhận xét AI'
    ]);
    sheet.setFrozenRows(1);
    sheet.getRange('1:1').setFontWeight('bold');
  }
  return sheet;
}

function getOrCreateWritingSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(WRITING_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(WRITING_SHEET_NAME);
    sheet.appendRow([
      'UID',
      'Thời gian nộp',
      'ID',
      'Họ tên',
      'Mã đề',
      'Tên đề',
      'Loại',
      'Chế độ',
      'Số từ',
      'Band',
      'TA/TR',
      'CC',
      'LR',
      'GRA',
      'Engine',
      'Bài viết 1 (Task 1 / Single)',
      'Bài viết 2 (Full Test)'
    ]);
    sheet.setFrozenRows(1);
    sheet.getRange('1:1').setFontWeight('bold');
  }
  return sheet;
}

function getOrCreateSpeakingSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SPEAKING_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SPEAKING_SHEET_NAME);
    sheet.appendRow([
      'UID',
      'Thời gian nộp',
      'ID',
      'Họ tên',
      'Mã đề',
      'Chủ đề / Câu hỏi',
      'Part',
      'Band',
      'FC',
      'LR',
      'GRA',
      'PR',
      'WPM',
      'Thời lượng (s)',
      'Transcript đầy đủ'
    ]);
    sheet.setFrozenRows(1);
    sheet.getRange('1:1').setFontWeight('bold');
  }
  return sheet;
}

function getOrCreateGradingDetailSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(GRADING_DETAIL_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(GRADING_DETAIL_SHEET_NAME);
    sheet.appendRow([
      'UID',
      'Thời gian chấm',
      'Lớp',
      'ID',
      'Họ tên',
      'Kỹ năng',
      'Chế độ',
      'Đề bài / Task',
      'Số từ',
      'Overall',
      'TA/TR/FC',
      'CC',
      'LR',
      'GRA',
      'PR',
      'Engine (Chấm điểm)',
      'Coach Engine (Sửa/Nâng cấp)',
      'Fallback / Latency (ms)',
      'Bài làm gốc (Full Essay / Transcript)',
      'Nhận xét, Đối chiếu neo & 4 tiêu chí + Chỉ số phụ',
      'Danh sách Sửa lỗi (Stage 1 — errors[])',
      'Danh sách Nâng cấp (Stage 2 — upgrades[]) & Điểm sáng',
      'Raw JSON (Audit)'
    ]);
    sheet.setFrozenRows(1);
    sheet.getRange('1:1').setFontWeight('bold');
  }
  return sheet;
}

function logGradingDetail_(payload) {
  var tz = Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh';
  var sheet = getOrCreateGradingDetailSheet_();
  var seen = getExistingUids_(sheet);

  var studentId = String(payload.id || 'guest').trim().toLowerCase() || 'guest';
  var studentName = String(payload.name || studentId).trim();
  var classId = String(payload.classId || '').trim();
  var skill = String(payload.skill || 'writing').trim().toLowerCase();
  var mode = String(payload.mode || (skill === 'speaking' ? 'speaking' : 'essay')).trim();
  var promptText = String(payload.prompt || payload.taskTitle || '').trim();
  var essayText = String(payload.text || '').trim();
  var atMs = Number(payload.gradedAt || Date.now());
  var uid = String(payload.uid || '').trim()
    || ('g_' + studentId + '_' + skill + '_' + mode + '_' + atMs + '_' + makeSimpleHash_(essayText.slice(0, 140) + '|' + promptText.slice(0, 80)));

  if (seen[uid]) {
    return { ok: true, duplicate: true, uid: uid };
  }

  var cr = (payload.criteria && typeof payload.criteria === 'object') ? payload.criteria : {};
  var c1 = skill === 'speaking'
    ? (cr.fc != null ? Number(cr.fc) : '')
    : (cr.tr != null ? Number(cr.tr) : (cr.ta != null ? Number(cr.ta) : ''));
  var cCC = skill === 'speaking' ? '' : (cr.cc != null ? Number(cr.cc) : '');
  var cLR = cr.lr != null ? Number(cr.lr) : '';
  var cGRA = cr.gra != null ? Number(cr.gra) : '';
  var cPR = skill === 'speaking' ? (cr.pr != null ? Number(cr.pr) : '') : '';

  var fallbackInfo = [
    payload.fallbackReason ? ('Fallback: ' + String(payload.fallbackReason)) : '',
    payload.latencyMs ? (Number(payload.latencyMs) + 'ms') : '',
    payload.keyPool ? ('pool=' + String(payload.keyPool)) : '',
    payload.isRevisionV2 ? 'V2-Revision' : ''
  ].filter(Boolean).join(' · ');

  var row = [
    uid,
    formatMs_(atMs, tz),
    classId,
    studentId,
    studentName,
    skill === 'speaking' ? 'Speaking' : 'Writing',
    mode,
    promptText.slice(0, 1000),
    Number(payload.wordCount || 0),
    payload.overall != null ? Number(payload.overall) : '',
    c1,
    cCC,
    cLR,
    cGRA,
    cPR,
    String(payload.engine || '').slice(0, 120),
    String(payload.coachEngine || '').slice(0, 120),
    fallbackInfo.slice(0, 400),
    essayText.slice(0, 12000),
    String(payload.criteriaSummaryText || '').slice(0, 15000),
    String(payload.errorsText || '').slice(0, 15000),
    String(payload.upgradesText || '').slice(0, 15000),
    String(payload.rawJson || '').slice(0, 28000)
  ];

  sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row]);

  // Also backfill BangBaiWriting / BangBaiSpeaking so Writing Task (body) & Practice attempts NEVER go missing!
  try {
    if (skill === 'writing' && essayText) {
      appendWritingTrainingRows_(studentId, studentName, [{
        promptId: String(payload.promptId || mode || 'writing'),
        title: String(payload.taskTitle || promptText.slice(0, 120)),
        type: String(payload.essayType || mode || ''),
        mode: mode,
        wordCount: Number(payload.wordCount || 0),
        band: payload.overall != null ? Number(payload.overall) : null,
        criteria: { tr: c1, cc: cCC, lr: cLR, gra: cGRA },
        engine: String(payload.engine || ''),
        essay: essayText,
        completedAt: atMs
      }], tz);
    } else if (skill === 'speaking' && essayText) {
      appendSpeakingTrainingRows_(studentId, studentName, [{
        cueId: String(payload.promptId || ('part_' + (payload.part || 2))),
        cueTitle: String(payload.taskTitle || promptText.slice(0, 120)),
        part: payload.part != null ? Number(payload.part) : null,
        band: payload.overall != null ? Number(payload.overall) : null,
        criteria: { fc: c1, lr: cLR, gra: cGRA, pr: cPR },
        wpm: payload.wpm != null ? Number(payload.wpm) : null,
        durationSec: payload.durationSec != null ? Number(payload.durationSec) : null,
        transcript: essayText,
        at: atMs
      }], tz);
    }
  } catch (_) {}

  return { ok: true, uid: uid, sheet: GRADING_DETAIL_SHEET_NAME };
}

function formatMs_(ms, tz) {
  var n = Number(ms || 0);
  if (!n || n <= 0) return '';
  try {
    return Utilities.formatDate(new Date(n), tz || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
  } catch (_) {
    return String(n);
  }
}

function makeSimpleHash_(str) {
  var s = String(str || '');
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
  }
  return ('00000000' + h.toString(16)).slice(-8);
}

function getExistingUids_(sheet) {
  var map = {};
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return map;
  var col = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < col.length; i++) {
    var k = String(col[i][0] || '').trim();
    if (k) map[k] = true;
  }
  return map;
}

function appendWritingTrainingRows_(studentId, studentName, writingHist, tz) {
  if (!Array.isArray(writingHist) || !writingHist.length) return 0;
  var sheet = getOrCreateWritingSheet_();
  var seen = getExistingUids_(sheet);
  var rowsToAdd = [];

  for (var i = 0; i < writingHist.length; i++) {
    var h = writingHist[i];
    if (!h || typeof h !== 'object') continue;
    var essay1 = String(h.essay1 || h.essay || '').trim();
    var essay2 = String(h.essay2 || '').trim();
    if (!essay1 && !essay2) continue;
    var atMs = Number(h.completedAt || h.at || 0);
    var pid = String(h.promptId || '');
    var uid = 'w_' + studentId + '_' + pid + '_' + atMs + '_' + makeSimpleHash_(essay1.slice(0, 120) + '|' + essay2.slice(0, 80));
    if (seen[uid]) continue;
    seen[uid] = true;

    var cr = (h.criteria && typeof h.criteria === 'object') ? h.criteria : {};
    rowsToAdd.push([
      uid,
      formatMs_(atMs, tz),
      studentId,
      String(studentName || studentId),
      pid,
      String(h.title || ''),
      String(h.type || ''),
      String(h.mode || ''),
      Number(h.wordCount || 0),
      h.band != null ? Number(h.band) : '',
      cr.tr != null ? Number(cr.tr) : (cr.ta != null ? Number(cr.ta) : ''),
      cr.cc != null ? Number(cr.cc) : '',
      cr.lr != null ? Number(cr.lr) : '',
      cr.gra != null ? Number(cr.gra) : '',
      String(h.engine || ''),
      essay1.slice(0, 12000),
      essay2.slice(0, 12000)
    ]);
  }

  if (rowsToAdd.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, rowsToAdd[0].length).setValues(rowsToAdd);
  }
  return rowsToAdd.length;
}

function appendSpeakingTrainingRows_(studentId, studentName, speakingHist, tz) {
  if (!Array.isArray(speakingHist) || !speakingHist.length) return 0;
  var sheet = getOrCreateSpeakingSheet_();
  var seen = getExistingUids_(sheet);
  var rowsToAdd = [];

  for (var i = 0; i < speakingHist.length; i++) {
    var h = speakingHist[i];
    if (!h || typeof h !== 'object') continue;
    var atMs = Number(h.at || h.completedAt || h.ts || 0);
    var cid = String(h.cueId || h.promptId || h.id || '');
    var trText = String(h.transcript || '').trim();
    var uid = 's_' + studentId + '_' + cid + '_' + atMs + '_' + makeSimpleHash_(trText.slice(0, 120));
    if (seen[uid]) continue;
    seen[uid] = true;

    var cr = (h.criteria && typeof h.criteria === 'object') ? h.criteria : {};
    rowsToAdd.push([
      uid,
      formatMs_(atMs, tz),
      studentId,
      String(studentName || studentId),
      cid,
      String(h.cueTitle || h.title || ''),
      h.part != null ? Number(h.part) : '',
      h.band != null ? Number(h.band) : '',
      cr.fc != null ? Number(cr.fc) : '',
      cr.lr != null ? Number(cr.lr) : '',
      cr.gra != null ? Number(cr.gra) : '',
      cr.pr != null ? Number(cr.pr) : '',
      h.wpm != null ? Number(h.wpm) : '',
      h.durationSec != null ? Number(h.durationSec) : '',
      trText.slice(0, 8000)
    ]);
  }

  if (rowsToAdd.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, rowsToAdd[0].length).setValues(rowsToAdd);
  }
  return rowsToAdd.length;
}

function readSheetAsObjects_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  var headers = values[0];
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!row[0]) continue;
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      obj[String(headers[j])] = row[j];
    }
    out.push(obj);
  }
  return out;
}

/**
 * Chạy thủ công 1 lần trong Apps Script (nút Run) để nạp toàn bộ bài Writing & Speaking
 * đã có sẵn trong BangGioHoc vào 2 tab BangBaiWriting và BangBaiSpeaking ngay lập tức.
 */
function backfillTrainingSheetsFromBangGioHoc() {
  var tz = Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh';
  var sheet = getOrCreateSheet_();
  var values = sheet.getDataRange().getValues();
  var addedW = 0;
  var addedS = 0;
  for (var i = 1; i < values.length; i++) {
    var id = String(values[i][0] || '').trim().toLowerCase();
    var name = String(values[i][1] || id);
    if (!id || !values[i][8]) continue;
    var sd = parseSyncJsonSafe_(values[i][8]);
    if (Array.isArray(sd.writingPracticeHistory)) {
      addedW += appendWritingTrainingRows_(id, name, sd.writingPracticeHistory, tz);
    }
    if (Array.isArray(sd.speakingPracticeHistory)) {
      addedS += appendSpeakingTrainingRows_(id, name, sd.speakingPracticeHistory, tz);
    }
  }
  Logger.log('Backfill done: +' + addedW + ' Writing rows, +' + addedS + ' Speaking rows');
  return { addedWriting: addedW, addedSpeaking: addedS };
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function gradeTranslationWithGemini_(payload) {
  var apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    return {
      ok: false,
      error: 'Chưa cấu hình GEMINI_API_KEY trong Script Properties của Apps Script.'
    };
  }

  var passage = String(payload.passage || '').trim();
  var translation = String(payload.translation || '').trim();
  var summary = String(payload.summary || '').trim();
  var anchorWords = (payload.anchorWords || []).join(', ');
  var signalClues = (payload.signalClues || []).join(', ');
  var taskLabel = String(payload.taskLabel || 'Task');

  var systemPrompt = [
    'Bạn là Giám khảo IELTS Reading. Học sinh KHÔNG CẦN dịch từng từ (word-by-word); học sinh chỉ cần đọc hiểu các đoạn (A–D) và diễn đạt ngắn gọn lại ý chính của từng đoạn bằng tiếng Việt theo cách hiểu tự nhiên của mình kèm 1–2 câu tóm tắt tổng quát.',
    'Hãy chấm NGHIÊM TÚC, CÔNG BẰNG VÀ CHÍNH XÁC mức độ hiểu bài của học sinh dựa trên ĐÚNG BÀI ĐỌC GỐC.',
    '',
    'QUY TẮC BẮT BUỘC:',
    '1. NẾU BÀI LÀM LÀ KÝ TỰ VÔ NGHĨA (GIBBERISH), GÕ PHÍM NGẪU NHIÊN, SPAM, HOẶC CHƯA PHẢI TIẾNG VIỆT HỢP LỆ:',
    '   - Cho điểm từ 1.0 đến 2.0 / 10, passed: false.',
    '   - overallComment: Nêu rõ bài làm chứa ký tự vô nghĩa/chưa làm nghiêm túc, yêu cầu đọc hiểu và ghi lại ý chính.',
    '   - TUYỆT ĐỐI KHÔNG khen ngợi hay cho điểm đỗ bài làm vô nghĩa!',
    '',
    '2. NẾU BÀI LÀM SAO CHÉP LẠI TIẾNG ANH:',
    '   - Cho điểm 1.5 - 2.0 / 10, passed: false.',
    '   - overallComment: Nêu rõ học sinh đang sao chép lại tiếng Anh thay vì diễn đạt ý hiểu bằng tiếng Việt.',
    '',
    '3. NẾU NỘI DUNG QUÁ NGẮN (< 20 từ) HOẶC CHỈ GHI 1 ĐOẠN MÀ BỎ SÓT ĐA SỐ CÁC ĐOẠN A–D:',
    '   - Cho điểm từ 2.5 đến 4.5 / 10, passed: false.',
    '   - overallComment: Nêu rõ học sinh chưa bao quát đủ ý chính của các đoạn A–D.',
    '',
    '4. ĐÁNH GIÁ THEO Ý HIỂU (KHÔNG BẮT DỊCH SÁT TỪNG TỪ):',
    '   - KHÔNG trừ điểm vì diễn đạt ngắn gọn hoặc paraphrase theo ý hiểu tiếng Việt.',
    '   - Chấm xem học sinh có nắm đúng ý lõi từng đoạn A–D, hiểu đúng ngữ nghĩa từ khóa trọng tâm (' + (anchorWords || '') + ') và bắt đúng mạch chuyển ý từ nối (' + (signalClues || 'However, While, Therefore...') + ') hay bịa sai ý.',
    '   - Kiểm tra tóm tắt tổng quát 1–2 câu có gộp được mạch luận điểm cả bài không.',
    '',
    'Trả về DUY NHẤT JSON hợp lệ theo schema sau (không kèm markdown fence):',
    '{',
    '  "score": <số thực 0.0..10.0>,',
    '  "passed": <boolean, true nếu score >= 6.0>,',
    '  "criteria": {',
    '    "accuracy": <số 0..10, nắm đúng ý chính từng đoạn A-D>,',
    '    "signalWords": <số 0..10, giữ đúng mạch logic từ nối>,',
    '    "contextInference": <số 0..10, hiểu đúng nghĩa từ khóa ngữ cảnh>,',
    '    "summary": <số 0..10, tóm tắt tổng quát súc tích>',
    '  },',
    '  "overallComment": "<nhận xét tổng quan sâu sắc 3-5 câu chỉ rõ điểm mạnh & chỗ hiểu nhầm/sót ý>",',
    '  "lineFeedback": [',
    '    { "issue": "<ý/câu trong đoạn cần chú ý>", "student": "<ý học sinh viết>", "advice": "<phân tích ngữ cảnh & từ nối để hiểu đúng>", "suggested": "<gợi ý diễn đạt ý chính chuẩn>" }',
    '  ],',
    '  "modelTranslation": "<bản diễn giải / dịch chuẩn tham khảo toàn bộ đoạn văn>"',
    '}'
  ].join('\n');

  var userMsg = [
    '=== ĐOẠN VĂN TIẾNG ANH (' + taskLabel + ') ===',
    passage,
    '',
    '=== Ý CHÍNH TỪNG ĐOẠN THEO Ý HIỂU CỦA HỌC SINH ===',
    translation,
    '',
    '=== TÓM TẮT TỔNG QUÁT CỦA HỌC SINH ===',
    summary || '(Học sinh bỏ trống phần tóm tắt)'
  ].join('\n');

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(apiKey);
  var resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: systemPrompt + '\n\n' + userMsg }] }],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json'
      }
    })
  });

  var code = resp.getResponseCode();
  var bodyText = resp.getContentText();
  if (code < 200 || code >= 300) {
    return { ok: false, error: 'Gemini HTTP ' + code + ': ' + bodyText.slice(0, 300) };
  }

  var parsedResp = JSON.parse(bodyText);
  var rawModelText = '';
  try {
    rawModelText = parsedResp.candidates[0].content.parts[0].text;
  } catch (e) {
    return { ok: false, error: 'Gemini không trả nội dung hợp lệ.' };
  }

  var cleanJson = String(rawModelText || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  var grade = JSON.parse(cleanJson);
  grade.score = Number(grade.score || 0);
  grade.passed = grade.score >= 6.0;

  // Ghi nhận vào sheet BangBaiDich cho giáo viên theo dõi
  try {
    var tSheet = getOrCreateTransSheet_();
    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
    tSheet.appendRow([
      nowStr,
      String(payload.studentId || ''),
      String(payload.studentName || ''),
      taskLabel,
      grade.score,
      grade.passed ? 'Đạt' : 'Cần làm lại',
      translation.slice(0, 4000),
      summary.slice(0, 1500),
      String(grade.overallComment || '').slice(0, 3000)
    ]);
  } catch (_) {}

  return { ok: true, grade: grade };
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).trim().toLowerCase() : '';
    if (action === 'dataset') {
      var wSheet = getOrCreateWritingSheet_();
      var sSheet = getOrCreateSpeakingSheet_();
      var dSheet = getOrCreateGradingDetailSheet_();
      return jsonOut_({
        ok: true,
        gasVersion: 6,
        writing: readSheetAsObjects_(wSheet),
        speaking: readSheetAsObjects_(sSheet),
        gradingDetail: readSheetAsObjects_(dSheet),
        serverTime: new Date().toISOString()
      });
    }
    if (action === 'grading_detail') {
      var detailSheet = getOrCreateGradingDetailSheet_();
      var allDetail = readSheetAsObjects_(detailSheet);
      var filterId = (e && e.parameter && e.parameter.id) ? String(e.parameter.id).trim().toLowerCase() : '';
      var limit = Math.max(1, Math.min(200, Number((e && e.parameter && e.parameter.limit) || 50)));
      if (filterId) {
        allDetail = allDetail.filter(function(r) {
          return String(r['ID'] || '').trim().toLowerCase() === filterId;
        });
      }
      var sliced = allDetail.slice(-limit).reverse();
      return jsonOut_({
        ok: true,
        gasVersion: 6,
        total: allDetail.length,
        rows: sliced,
        serverTime: new Date().toISOString()
      });
    }
    var sheet = getOrCreateSheet_();
    var values = sheet.getDataRange().getValues();
    var students = [];
    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      var id = String(row[0] || '').trim().toLowerCase();
      if (!id) continue;
      var syncData = null;
      if (row[8]) {
        try {
          syncData = JSON.parse(String(row[8]));
        } catch (_) {}
      }
      students.push({
        id: id,
        name: String(row[1] || ''),
        todayMins: Number(row[2] || 0),
        weekMins: Number(row[3] || 0),
        monthMins: Number(row[4] || 0),
        mastered: Number(row[5] || 0),
        streak: Number(row[6] || 0),
        updatedAt: String(row[7] || ''),
        syncData: syncData
      });
    }
    return jsonOut_({ ok: true, gasVersion: 6, students: students, serverTime: new Date().toISOString() });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

var MAX_SYNC_CELL_CHARS = 46000;
var LOCK_WINDOW_MS = 30 * 60 * 1000;

function mergePracticeHistoryArray_(curArr, incArr, keyFn, limit) {
  var map = {};
  var maxItems = limit || 15;
  var add = function(arr) {
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var item = arr[i];
      if (!item || typeof item !== 'object') continue;
      var k = keyFn(item);
      if (!k) continue;
      var prev = map[k];
      if (!prev) {
        map[k] = item;
      } else {
        var prevTs = Number(prev.completedAt || prev.submittedAt || prev.at || prev.ts || 0);
        var curTs = Number(item.completedAt || item.submittedAt || item.at || item.ts || 0);
        if (curTs >= prevTs) map[k] = item;
      }
    }
  };
  add(curArr);
  add(incArr);
  var out = Object.keys(map).map(function(k) { return map[k]; });
  out.sort(function(a, b) {
    return Number(b.completedAt || b.submittedAt || b.at || b.ts || 0) - Number(a.completedAt || a.submittedAt || a.at || a.ts || 0);
  });
  return out.slice(0, maxItems);
}

function trimMapOldest_(mapObj, slim, maxChars) {
  if (!mapObj || typeof mapObj !== 'object') return;
  var keys = Object.keys(mapObj).sort();
  while (keys.length > 0 && JSON.stringify(slim).length > maxChars) {
    delete mapObj[keys.shift()];
  }
}

function slimCheckpointsForCell_(cpMap) {
  var out = {};
  if (!cpMap || typeof cpMap !== 'object') return out;
  Object.keys(cpMap).forEach(function(k) {
    var rec = cpMap[k];
    if (!rec || typeof rec !== 'object') return;
    var copy = {};
    Object.keys(rec).forEach(function(rk) {
      if (rk === 'orderIds' && Array.isArray(rec[rk]) && rec[rk].length > 80) {
        return; // Drop huge 28KB shuffled ID arrays; keep progress metadata cleanly!
      }
      copy[rk] = rec[rk];
    });
    out[k] = copy;
  });
  return out;
}

function slimPracticeHistoryForCell_(arr, maxItems, textKeys, maxTextLen) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, maxItems).map(function(item) {
    if (!item || typeof item !== 'object') return item;
    var copy = {};
    Object.keys(item).forEach(function(k) {
      if (textKeys.indexOf(k) >= 0 && typeof item[k] === 'string' && item[k].length > maxTextLen) {
        copy[k] = item[k].slice(0, maxTextLen);
      } else {
        copy[k] = item[k];
      }
    });
    return copy;
  });
}

function compactSyncData_(sd, maxChars) {
  if (!sd || typeof sd !== 'object') return '';
  var limit = maxChars || MAX_SYNC_CELL_CHARS;

  // Step 0: Always strip oversized listFinalCheckpoints.orderIds (>80 items) first so 28KB checkpoints
  // NEVER evict srsData or assessments! Full essays remain archived in BangBaiWriting / BangBaiSpeaking.
  var slim = {
    resetEpoch: Number(sd.resetEpoch || 0),
    skillNamespaceVersion: Number(sd.skillNamespaceVersion || 2),
    activeSkillId: String(sd.activeSkillId || 'reading'),
    teacherUnlockedAt: Number(sd.teacherUnlockedAt || 0),
    teacherTaskUnlocks: (sd.teacherTaskUnlocks && typeof sd.teacherTaskUnlocks === 'object') ? sd.teacherTaskUnlocks : {},
    teacherTaskDeadlines: (sd.teacherTaskDeadlines && typeof sd.teacherTaskDeadlines === 'object') ? sd.teacherTaskDeadlines : undefined,
    taskLocks: (sd.taskLocks && typeof sd.taskLocks === 'object') ? sd.taskLocks : {},
    taskProgress: (sd.taskProgress && typeof sd.taskProgress === 'object') ? sd.taskProgress : {},
    listeningTaskProgress: (sd.listeningTaskProgress && typeof sd.listeningTaskProgress === 'object') ? sd.listeningTaskProgress : {},
    writingTaskProgress: (sd.writingTaskProgress && typeof sd.writingTaskProgress === 'object') ? sd.writingTaskProgress : {},
    speakingTaskProgress: (sd.speakingTaskProgress && typeof sd.speakingTaskProgress === 'object') ? sd.speakingTaskProgress : {},
    grammarProgress: (sd.grammarProgress && typeof sd.grammarProgress === 'object') ? sd.grammarProgress : undefined,
    writingMastery: (sd.writingMastery && typeof sd.writingMastery === 'object') ? sd.writingMastery : {},
    speakingMastery: (sd.speakingMastery && typeof sd.speakingMastery === 'object') ? sd.speakingMastery : {},
    writingPracticeHistory: slimPracticeHistoryForCell_(sd.writingPracticeHistory, 12, ['essay', 'essay1', 'essay2'], 280),
    speakingPracticeHistory: slimPracticeHistoryForCell_(sd.speakingPracticeHistory, 15, ['transcript'], 280),
    readingPracticeHistory: Array.isArray(sd.readingPracticeHistory) ? sd.readingPracticeHistory.slice(0, 20) : [],
    listeningPracticeHistory: Array.isArray(sd.listeningPracticeHistory) ? sd.listeningPracticeHistory.slice(0, 20) : [],
    listFinalCheckpoints: slimCheckpointsForCell_(sd.listFinalCheckpoints),
    listMasteryCerts: (sd.listMasteryCerts && typeof sd.listMasteryCerts === 'object') ? sd.listMasteryCerts : {},
    timerByDay: (sd.timerByDay && typeof sd.timerByDay === 'object') ? sd.timerByDay : {},
    wordsByDay: (sd.wordsByDay && typeof sd.wordsByDay === 'object') ? sd.wordsByDay : {},
    streakDays: Array.isArray(sd.streakDays) ? sd.streakDays.slice() : [],
    currentScopeKey: String(sd.currentScopeKey || 'paraphrase'),
    scopePositions: (sd.scopePositions && typeof sd.scopePositions === 'object') ? sd.scopePositions : {},
    assessments: (sd.assessments && typeof sd.assessments === 'object') ? sd.assessments : {},
    srsData: (sd.srsData && typeof sd.srsData === 'object') ? sd.srsData : {}
  };
  if (!slim.teacherTaskDeadlines) delete slim.teacherTaskDeadlines;
  if (!slim.grammarProgress) delete slim.grammarProgress;

  var initialJson = JSON.stringify(slim);
  if (initialJson.length <= limit) return initialJson;

  var assessSrc = slim.assessments;
  var srsSrc = slim.srsData;

  // Step 1: Keep 100% of assessments + writingMastery + speakingMastery, binary-search top-priority srsData
  slim.srsData = {};
  if (JSON.stringify(slim).length <= limit) {
    var srsKeys = Object.keys(srsSrc).sort(function(a, b) {
      var la = assessSrc[a] || 0;
      var lb = assessSrc[b] || 0;
      var pa = (la === 2) ? 2 : (la === 1 ? 1 : 0);
      var pb = (lb === 2) ? 2 : (lb === 1 ? 1 : 0);
      if (pb !== pa) return pb - pa;
      var ta = (srsSrc[a] && srsSrc[a].lastAt) ? Number(srsSrc[a].lastAt) : 0;
      var tb = (srsSrc[b] && srsSrc[b].lastAt) ? Number(srsSrc[b].lastAt) : 0;
      return tb - ta;
    });
    var lo = 0, hi = srsKeys.length, best = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var sub = {};
      for (var i = 0; i < mid; i++) sub[srsKeys[i]] = srsSrc[srsKeys[i]];
      slim.srsData = sub;
      if (JSON.stringify(slim).length <= limit) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    var finalSrs = {};
    for (var j = 0; j < best; j++) finalSrs[srsKeys[j]] = srsSrc[srsKeys[j]];
    slim.srsData = finalSrs;
    return JSON.stringify(slim);
  }

  // Step 2: Drop srsData and ensure metadata alone fits before fitting assessments
  slim.srsData = {};
  slim.assessments = {};
  if (JSON.stringify(slim).length > limit) {
    slim.scopePositions = {};
  }
  if (JSON.stringify(slim).length > limit) {
    trimMapOldest_(slim.timerByDay, slim, limit);
    trimMapOldest_(slim.wordsByDay, slim, limit);
    while (slim.streakDays.length > 0 && JSON.stringify(slim).length > limit) {
      slim.streakDays.shift();
    }
  }

  // Step 3: Binary-search top-priority assessments entries (level 1/2 first, then most recent)
  var assessKeys = Object.keys(assessSrc).sort(function(a, b) {
    var la = assessSrc[a] || 0;
    var lb = assessSrc[b] || 0;
    var pa = (la === 1 || la === 2) ? 1 : 0;
    var pb = (lb === 1 || lb === 2) ? 1 : 0;
    if (pb !== pa) return pb - pa;
    var ta = (srsSrc[a] && srsSrc[a].lastAt) ? Number(srsSrc[a].lastAt) : 0;
    var tb = (srsSrc[b] && srsSrc[b].lastAt) ? Number(srsSrc[b].lastAt) : 0;
    return tb - ta;
  });
  var alo = 0, ahi = assessKeys.length, abest = 0;
  while (alo <= ahi) {
    var amid = (alo + ahi) >> 1;
    var asub = {};
    for (var k = 0; k < amid; k++) asub[assessKeys[k]] = assessSrc[assessKeys[k]];
    slim.assessments = asub;
    if (JSON.stringify(slim).length <= limit) {
      abest = amid;
      alo = amid + 1;
    } else {
      ahi = amid - 1;
    }
  }
  var finalAssess = {};
  for (var m = 0; m < abest; m++) finalAssess[assessKeys[m]] = assessSrc[assessKeys[m]];
  slim.assessments = finalAssess;
  return JSON.stringify(slim);
}

function parseSyncJsonSafe_(rawCell) {
  if (!rawCell) return {};
  try {
    var parsed = JSON.parse(String(rawCell));
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) {
    return {};
  }
}

function mergeNumericMaxMap_(curMap, incMap) {
  var out = {};
  if (curMap && typeof curMap === 'object') {
    Object.keys(curMap).forEach(function(k) {
      var v = Number(curMap[k] || 0);
      if (v > 0) out[k] = v;
    });
  }
  if (incMap && typeof incMap === 'object') {
    Object.keys(incMap).forEach(function(k) {
      var v = Number(incMap[k] || 0);
      if (v > Number(out[k] || 0)) out[k] = v;
    });
  }
  return out;
}

function mergeStringArrayUnion_(curArr, incArr) {
  var seen = {};
  var pushAll = function(arr) {
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var s = String(arr[i] || '').trim();
      if (s) seen[s] = true;
    }
  };
  pushAll(curArr);
  pushAll(incArr);
  return Object.keys(seen).sort();
}

function mergeAssessmentsAndSrs_(curAssess, curSrs, incAssess, incSrs) {
  var cA = (curAssess && typeof curAssess === 'object') ? curAssess : {};
  var cS = (curSrs && typeof curSrs === 'object') ? curSrs : {};
  var iA = (incAssess && typeof incAssess === 'object') ? incAssess : {};
  var iS = (incSrs && typeof incSrs === 'object') ? incSrs : {};

  var mA = {};
  var mS = {};

  Object.keys(cA).forEach(function(wid) {
    var lv = Number(cA[wid] || 0);
    if (lv === 1 || lv === 2 || lv === 3) mA[wid] = lv;
  });
  Object.keys(cS).forEach(function(wid) {
    if (cS[wid] && typeof cS[wid] === 'object') mS[wid] = cS[wid];
  });

  // Merge SRS first by newest lastAt
  Object.keys(iS).forEach(function(wid) {
    var rec = iS[wid];
    if (!rec || typeof rec !== 'object') return;
    var prev = mS[wid];
    if (!prev || Number(rec.lastAt || 0) >= Number(prev.lastAt || 0)) {
      mS[wid] = rec;
    }
  });

  // Merge assessments: never drop existing words; when both present, newer lastAt wins, tie -> higher level
  Object.keys(iA).forEach(function(wid) {
    var incLv = Number(iA[wid] || 0);
    if (incLv !== 1 && incLv !== 2 && incLv !== 3) return;
    var curLv = Number(mA[wid] || 0);
    if (!curLv) {
      mA[wid] = incLv;
      return;
    }
    if (curLv === incLv) return;
    var curLast = Number((cS[wid] && cS[wid].lastAt) || 0);
    var incLast = Number((iS[wid] && iS[wid].lastAt) || 0);
    if (incLast > curLast) {
      mA[wid] = incLv;
    } else if (curLast > incLast) {
      mA[wid] = curLv;
    } else {
      mA[wid] = Math.max(curLv, incLv);
    }
  });

  return { assessments: mA, srsData: mS };
}

function mergeTaskProgressMap_(curMap, incMap) {
  var out = {};
  if (curMap && typeof curMap === 'object') {
    Object.keys(curMap).forEach(function(tid) {
      if (curMap[tid] && typeof curMap[tid] === 'object') out[tid] = curMap[tid];
    });
  }
  if (incMap && typeof incMap === 'object') {
    Object.keys(incMap).forEach(function(tid) {
      var rec = incMap[tid];
      if (!rec || typeof rec !== 'object') return;
      var prev = out[tid];
      if (!prev) {
        out[tid] = rec;
        return;
      }
      var prevDone = Boolean(prev.completed || prev.passed || prev.status === 'completed');
      var recDone = Boolean(rec.completed || rec.passed || rec.status === 'completed');
      if (recDone && !prevDone) {
        out[tid] = rec;
      } else if (prevDone && !recDone) {
        // Never downgrade a completed task back to incomplete
        return;
      } else {
        var prevTs = Number(prev.updatedAt || prev.completedAt || 0);
        var recTs = Number(rec.updatedAt || rec.completedAt || 0);
        if (recTs >= prevTs) out[tid] = rec;
      }
    });
  }
  return out;
}

function mergeCertsMap_(curMap, incMap) {
  var out = {};
  if (curMap && typeof curMap === 'object') {
    Object.keys(curMap).forEach(function(k) {
      if (curMap[k] && typeof curMap[k] === 'object') out[k] = curMap[k];
    });
  }
  if (incMap && typeof incMap === 'object') {
    Object.keys(incMap).forEach(function(k) {
      var rec = incMap[k];
      if (!rec || typeof rec !== 'object') return;
      var prev = out[k];
      if (!prev) {
        out[k] = rec;
        return;
      }
      var prevPass = Boolean(prev.passed);
      var recPass = Boolean(rec.passed);
      if (recPass && !prevPass) {
        out[k] = rec;
      } else if (prevPass && !recPass) {
        return;
      } else {
        var prevTs = Number(prev.completedAt || prev.updatedAt || 0);
        var recTs = Number(rec.completedAt || rec.updatedAt || 0);
        if (recTs >= prevTs) out[k] = rec;
      }
    });
  }
  return out;
}

function mergeDeadlinesMap_(curMap, incMap) {
  var out = {};
  if (curMap && typeof curMap === 'object') {
    Object.keys(curMap).forEach(function(k) {
      if (curMap[k] && typeof curMap[k] === 'object') out[k] = curMap[k];
    });
  }
  if (incMap && typeof incMap === 'object') {
    Object.keys(incMap).forEach(function(k) {
      var rec = incMap[k];
      if (!rec || typeof rec !== 'object') return;
      var prev = out[k];
      if (!prev || Number(rec.issuedAt || 0) >= Number(prev.issuedAt || 0)) {
        out[k] = rec;
      }
    });
  }
  return out;
}

function mergeScopePositions_(curMap, incMap) {
  var out = {};
  if (curMap && typeof curMap === 'object') {
    Object.keys(curMap).forEach(function(k) {
      if (curMap[k]) out[k] = curMap[k];
    });
  }
  if (incMap && typeof incMap === 'object') {
    Object.keys(incMap).forEach(function(k) {
      if (incMap[k]) out[k] = incMap[k];
    });
  }
  return out;
}

function mergeCompactLevelMap_(curMap, incMap) {
  var out = {};
  var apply = function(src) {
    if (!src || typeof src !== 'object') return;
    Object.keys(src).forEach(function(k) {
      var raw = src[k];
      var lv = (raw && typeof raw === 'object') ? Number(raw.level || 0) : Number(raw || 0);
      if (lv !== 1 && lv !== 2 && lv !== 3) return;
      var prev = Number(out[k] || 0);
      if (lv > prev) out[k] = lv;
    });
  };
  apply(curMap);
  apply(incMap);
  return out;
}

function countLevel3CompactMap_(m) {
  if (!m || typeof m !== 'object') return 0;
  var cnt = 0;
  Object.keys(m).forEach(function(k) {
    var raw = m[k];
    var lv = (raw && typeof raw === 'object') ? Number(raw.level || 0) : Number(raw || 0);
    if (lv === 3) cnt++;
  });
  return cnt;
}

function countLevel3Assessments_(assessObj) {
  if (!assessObj || typeof assessObj !== 'object') return 0;
  var cnt = 0;
  Object.keys(assessObj).forEach(function(k) {
    if (String(k).indexOf('mv_w_') === 0) return;
    if (Number(assessObj[k] || 0) === 3) cnt++;
  });
  return cnt;
}

function countTotalMasteredAllSkills_(sd) {
  if (!sd || typeof sd !== 'object') return 0;
  return countLevel3Assessments_(sd.assessments)
    + countLevel3CompactMap_(sd.writingMastery)
    + countLevel3CompactMap_(sd.speakingMastery);
}

function formatDayKeyYmd_(y, m, d) {
  return y + '-' + (m < 10 ? '0' + m : String(m)) + '-' + (d < 10 ? '0' + d : String(d));
}

function computeServerMetricsFromSync_(sd, tz) {
  var zone = tz || 'Asia/Ho_Chi_Minh';
  var now = new Date();
  var todayStr = Utilities.formatDate(now, zone, 'yyyy-MM-dd');
  var parts = todayStr.split('-');
  var y = Number(parts[0]);
  var m = Number(parts[1]); // 1..12
  var d = Number(parts[2]);

  var tMap = (sd && sd.timerByDay && typeof sd.timerByDay === 'object') ? sd.timerByDay : {};
  var todaySecs = Number(tMap[todayStr] || 0);

  // Use UTC-noon calendar math so DST/timezone offsets never shift dates
  var todayNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  var todayIdx = (todayNoon.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  var mondayMs = todayNoon.getTime() - todayIdx * 86400000;
  var weekSecs = 0;
  for (var i = 0; i < 7; i++) {
    var wd = new Date(mondayMs + i * 86400000);
    var wkKey = formatDayKeyYmd_(wd.getUTCFullYear(), wd.getUTCMonth() + 1, wd.getUTCDate());
    weekSecs += Number(tMap[wkKey] || 0);
  }

  var daysInMonth = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
  var monthSecs = 0;
  for (var day = 1; day <= daysInMonth; day++) {
    var moKey = formatDayKeyYmd_(y, m, day);
    monthSecs += Number(tMap[moKey] || 0);
  }

  // Consecutive streak up to today (or yesterday if today not studied yet)
  var completed = {};
  if (sd && Array.isArray(sd.streakDays)) {
    for (var s = 0; s < sd.streakDays.length; s++) {
      var ds = String(sd.streakDays[s] || '').trim();
      if (ds) completed[ds] = true;
    }
  }
  Object.keys(tMap).forEach(function(dk) {
    if (Number(tMap[dk] || 0) > 0) completed[dk] = true;
  });

  var streak = 0;
  var cursorMs = todayNoon.getTime();
  if (!completed[todayStr]) cursorMs -= 86400000;
  while (streak < 1000) {
    var cd = new Date(cursorMs);
    var cKey = formatDayKeyYmd_(cd.getUTCFullYear(), cd.getUTCMonth() + 1, cd.getUTCDate());
    if (!completed[cKey]) break;
    streak++;
    cursorMs -= 86400000;
  }

  return {
    todayMins: Math.floor(todaySecs / 60),
    weekMins: Math.floor(weekSecs / 60),
    monthMins: Math.floor(monthSecs / 60),
    streak: streak
  };
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(raw);

    if (payload.action === 'grade_translation') {
      lock.releaseLock();
      return jsonOut_(gradeTranslationWithGemini_(payload));
    }

    if (payload.action === 'log_grading_detail') {
      var detailRes = logGradingDetail_(payload);
      return jsonOut_(detailRes);
    }

    var id = String(payload.id || '').trim().toLowerCase();
    if (!id) {
      return jsonOut_({ ok: false, error: 'Missing id' });
    }

    var sheet = getOrCreateSheet_();
    var values = sheet.getDataRange().getValues();
    var targetRow = -1;
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0] || '').trim().toLowerCase() === id) {
        targetRow = i + 1;
        break;
      }
    }

    var nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');

    if (payload.action === 'unlock_student') {
      var existingRow = targetRow > 0 ? values[targetRow - 1] : null;
      var existingSync = existingRow ? parseSyncJsonSafe_(existingRow[8]) : {};
      var oldLocks = (existingSync.taskLocks && typeof existingSync.taskLocks === 'object') ? existingSync.taskLocks : {};
      var targetTaskId = String(payload.taskId || '').trim();
      var perUnlocks = (existingSync.teacherTaskUnlocks && typeof existingSync.teacherTaskUnlocks === 'object') ? existingSync.teacherTaskUnlocks : {};
      var maxLockOrigin = 0;
      if (targetTaskId) {
        var uOne = Number(oldLocks[targetTaskId] || 0);
        if (uOne > 0) maxLockOrigin = uOne - LOCK_WINDOW_MS;
      } else {
        Object.keys(oldLocks).forEach(function(tid) {
          var origin = Number(oldLocks[tid] || 0) - LOCK_WINDOW_MS;
          if (origin > maxLockOrigin) maxLockOrigin = origin;
        });
      }
      var effectiveUnlock = Math.max(
        Number(payload.unlockedAtTs || 0),
        Date.now(),
        targetTaskId ? Number(perUnlocks[targetTaskId] || 0) : Number(existingSync.teacherUnlockedAt || 0),
        maxLockOrigin > 0 ? (maxLockOrigin + 1) : 0
      );
      if (targetTaskId) {
        delete oldLocks[targetTaskId];
        perUnlocks[targetTaskId] = effectiveUnlock;
        existingSync.taskLocks = oldLocks;
        existingSync.teacherTaskUnlocks = perUnlocks;
      } else {
        existingSync.taskLocks = {};
        existingSync.teacherUnlockedAt = effectiveUnlock;
      }
      var unlockSyncJson = compactSyncData_(existingSync, MAX_SYNC_CELL_CHARS);

      if (targetRow > 0) {
        var preservedRow = [
          id,
          String(existingRow[1] || payload.name || id),
          Number(existingRow[2] || 0),
          Number(existingRow[3] || 0),
          Number(existingRow[4] || 0),
          Number(existingRow[5] || 0),
          Number(existingRow[6] || 0),
          nowStr,
          unlockSyncJson
        ];
        sheet.getRange(targetRow, 1, 1, preservedRow.length).setValues([preservedRow]);
      } else {
        sheet.appendRow([
          id,
          String(payload.name || id),
          0, 0, 0, 0, 0,
          nowStr,
          unlockSyncJson
        ]);
      }
      return jsonOut_({
        ok: true,
        action: 'unlock_student',
        id: id,
        teacherUnlockedAt: effectiveUnlock,
        updatedAt: nowStr
      });
    }

    // Default sync_user path (monotonic union merge prevents blank/stale devices from wiping history!)
    var tz = Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh';
    var incomingSync = (payload.syncData && typeof payload.syncData === 'object') ? payload.syncData : null;
    var existingRowForSync = targetRow > 0 ? values[targetRow - 1] : null;
    var finalTodayMins = Number(payload.todayMins || 0);
    var finalWeekMins = Number(payload.weekMins || 0);
    var finalMonthMins = Number(payload.monthMins || 0);
    var finalMastered = Number(payload.mastered || 0);
    var finalStreak = Number(payload.streak || 0);

    if (targetRow > 0 && incomingSync) {
      var curSync = parseSyncJsonSafe_(existingRowForSync[8]);
      var existingEpoch = Number(curSync.resetEpoch || 0);
      var incomingEpoch = Number(incomingSync.resetEpoch || 0);

      // Guard 1: reject stale pre-reset tabs trying to downgrade resetEpoch
      if (existingEpoch > 0 && incomingEpoch < existingEpoch) {
        return jsonOut_({
          ok: false,
          error: 'stale_reset_epoch',
          existingResetEpoch: existingEpoch
        });
      }

      // Guard 2: monotonic union merge when in the same resetEpoch (NEVER lose historical progress!)
      if (incomingEpoch === existingEpoch) {
        var curTotalAll = countTotalMasteredAllSkills_(curSync);
        var rawIncTotalAll = countTotalMasteredAllSkills_(incomingSync);

        incomingSync.timerByDay = mergeNumericMaxMap_(curSync.timerByDay, incomingSync.timerByDay);
        incomingSync.wordsByDay = mergeNumericMaxMap_(curSync.wordsByDay, incomingSync.wordsByDay);
        incomingSync.streakDays = mergeStringArrayUnion_(curSync.streakDays, incomingSync.streakDays);

        var mergedVocab = mergeAssessmentsAndSrs_(curSync.assessments, curSync.srsData, incomingSync.assessments, incomingSync.srsData);
        incomingSync.assessments = mergedVocab.assessments;
        incomingSync.srsData = mergedVocab.srsData;
        incomingSync.writingMastery = mergeCompactLevelMap_(curSync.writingMastery, incomingSync.writingMastery);
        incomingSync.speakingMastery = mergeCompactLevelMap_(curSync.speakingMastery, incomingSync.speakingMastery);

        incomingSync.taskProgress = mergeTaskProgressMap_(curSync.taskProgress, incomingSync.taskProgress);
        incomingSync.listeningTaskProgress = mergeTaskProgressMap_(curSync.listeningTaskProgress, incomingSync.listeningTaskProgress);
        incomingSync.writingTaskProgress = mergeTaskProgressMap_(curSync.writingTaskProgress, incomingSync.writingTaskProgress);
        incomingSync.speakingTaskProgress = mergeTaskProgressMap_(curSync.speakingTaskProgress, incomingSync.speakingTaskProgress);
        incomingSync.writingPracticeHistory = mergePracticeHistoryArray_(
          curSync.writingPracticeHistory,
          incomingSync.writingPracticeHistory,
          function(x) { return String(x.promptId || '') + '|' + String(x.completedAt || x.at || '') + '|' + String(x.wordCount || 0); },
          15
        );
        incomingSync.speakingPracticeHistory = mergePracticeHistoryArray_(
          curSync.speakingPracticeHistory,
          incomingSync.speakingPracticeHistory,
          function(x) { return String(x.cueId || x.promptId || '') + '|' + String(x.at || x.completedAt || ''); },
          15
        );
        incomingSync.readingPracticeHistory = mergePracticeHistoryArray_(
          curSync.readingPracticeHistory,
          incomingSync.readingPracticeHistory,
          function(x) { return String(x.itemId || x.passageId || '') + '|' + String(x.completedAt || x.submittedAt || ''); },
          25
        );
        incomingSync.listeningPracticeHistory = mergePracticeHistoryArray_(
          curSync.listeningPracticeHistory,
          incomingSync.listeningPracticeHistory,
          function(x) { return String(x.itemId || x.testId || '') + '|' + String(x.submittedAt || x.completedAt || ''); },
          25
        );
        incomingSync.listFinalCheckpoints = mergeCertsMap_(curSync.listFinalCheckpoints, incomingSync.listFinalCheckpoints);
        incomingSync.listMasteryCerts = mergeCertsMap_(curSync.listMasteryCerts, incomingSync.listMasteryCerts);
        incomingSync.scopePositions = mergeScopePositions_(curSync.scopePositions, incomingSync.scopePositions);

        if (curSync.teacherTaskDeadlines || incomingSync.teacherTaskDeadlines) {
          incomingSync.teacherTaskDeadlines = mergeDeadlinesMap_(curSync.teacherTaskDeadlines, incomingSync.teacherTaskDeadlines);
        }

        // Preserve newer teacherUnlockedAt + teacherTaskUnlocks & strip superseded taskLocks
        var existingUnlockAt = Number(curSync.teacherUnlockedAt || 0);
        var incomingUnlockAt = Number(incomingSync.teacherUnlockedAt || 0);
        var mergedUnlockAt = Math.max(existingUnlockAt, incomingUnlockAt);
        incomingSync.teacherUnlockedAt = mergedUnlockAt;

        var existingPer = (curSync.teacherTaskUnlocks && typeof curSync.teacherTaskUnlocks === 'object') ? curSync.teacherTaskUnlocks : {};
        var incomingPer = (incomingSync.teacherTaskUnlocks && typeof incomingSync.teacherTaskUnlocks === 'object') ? incomingSync.teacherTaskUnlocks : {};
        var mergedPer = {};
        Object.keys(existingPer).forEach(function(k) { mergedPer[k] = Number(existingPer[k] || 0); });
        Object.keys(incomingPer).forEach(function(k) {
          var v = Number(incomingPer[k] || 0);
          if (v > Number(mergedPer[k] || 0)) mergedPer[k] = v;
        });
        incomingSync.teacherTaskUnlocks = mergedPer;

        // Union active taskLocks from both curSync and incomingSync, then strip any superseded by unlock
        var combinedLocks = mergeNumericMaxMap_(curSync.taskLocks, incomingSync.taskLocks);
        var cleanLocks = {};
        Object.keys(combinedLocks).forEach(function(tid) {
          var untilMs = Number(combinedLocks[tid] || 0);
          var origin = untilMs - LOCK_WINDOW_MS;
          var perAt = Number(mergedPer[tid] || 0);
          if (untilMs > 0 && (mergedUnlockAt <= 0 || origin > mergedUnlockAt) && (perAt <= 0 || origin > perAt)) {
            cleanLocks[tid] = untilMs;
          }
        });
        incomingSync.taskLocks = cleanLocks;

        // Recompute summary metrics from mergedSync so a blank client pushing 0 can NEVER zero out Sheet columns!
        var srvMetrics = computeServerMetricsFromSync_(incomingSync, tz);
        finalTodayMins = Math.max(srvMetrics.todayMins, finalTodayMins);
        finalWeekMins = Math.max(srvMetrics.weekMins, finalWeekMins);
        finalMonthMins = Math.max(srvMetrics.monthMins, finalMonthMins);
        finalStreak = Math.max(srvMetrics.streak, finalStreak);

        var existingMastered = Number(existingRowForSync[5] || 0);
        var mergedTotalAll = countTotalMasteredAllSkills_(incomingSync);
        var addedMasteredDelta = Math.max(0, mergedTotalAll - curTotalAll);
        if (rawIncTotalAll < mergedTotalAll || (finalMastered === 0 && existingMastered > 0 && mergedTotalAll > 0)) {
          finalMastered = Math.max(existingMastered + addedMasteredDelta, finalMastered);
        } else if (curTotalAll < existingMastered && finalMastered <= existingMastered && addedMasteredDelta > 0) {
          // Recover smoothly for rows whose legacy assessments were previously truncated below existingMastered
          finalMastered = Math.max(finalMastered, existingMastered + addedMasteredDelta);
        } else {
          finalMastered = Math.max(existingMastered, finalMastered);
        }
      }
    }

    var syncJson = incomingSync ? compactSyncData_(incomingSync, MAX_SYNC_CELL_CHARS) : '';
    var rowData = [
      id,
      String(payload.name || (existingRowForSync ? existingRowForSync[1] : '') || id),
      finalTodayMins,
      finalWeekMins,
      finalMonthMins,
      finalMastered,
      finalStreak,
      nowStr,
      syncJson
    ];

    if (targetRow > 0) {
      sheet.getRange(targetRow, 1, 1, rowData.length).setValues([rowData]);
    } else {
      sheet.appendRow(rowData);
    }

    // Tự động ghi nối dài (không trùng lặp) vào 2 tab Training AI: BangBaiWriting & BangBaiSpeaking cho TẤT CẢ học viên!
    var loggedWriting = 0;
    var loggedSpeaking = 0;
    try {
      if (incomingSync && Array.isArray(incomingSync.writingPracticeHistory) && incomingSync.writingPracticeHistory.length) {
        loggedWriting = appendWritingTrainingRows_(id, rowData[1], incomingSync.writingPracticeHistory, tz);
      }
      if (incomingSync && Array.isArray(incomingSync.speakingPracticeHistory) && incomingSync.speakingPracticeHistory.length) {
        loggedSpeaking = appendSpeakingTrainingRows_(id, rowData[1], incomingSync.speakingPracticeHistory, tz);
      }
    } catch (_) {}

    return jsonOut_({
      ok: true,
      gasVersion: 6,
      id: id,
      updatedAt: nowStr,
      todayMins: finalTodayMins,
      weekMins: finalWeekMins,
      monthMins: finalMonthMins,
      mastered: finalMastered,
      streak: finalStreak,
      loggedWriting: loggedWriting,
      loggedSpeaking: loggedSpeaking,
      teacherUnlockedAt: incomingSync ? Number(incomingSync.teacherUnlockedAt || 0) : 0,
      teacherTaskUnlocks: (incomingSync && incomingSync.teacherTaskUnlocks) ? incomingSync.teacherTaskUnlocks : {},
      taskLocks: (incomingSync && incomingSync.taskLocks) ? incomingSync.taskLocks : {}
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}
