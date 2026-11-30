/**
 * Totoro IELTS Master — Calibrated IELTS Writing & Speaking Grading Engine
 *
 * Implements the 10 International Anti-Bias AI Grading Rules + Cambridge 11-19 Calibration:
 *   1. Code-Computed Objective Telemetry (Writing + Speaking Whisper Acoustic Metrics)
 *   2. Server AI Examiner (`POST /api/grade-ielts`: Groq Llama 3.3 70B -> CF AI -> Gemini)
 *      + Optional Direct Local Gemini Key Fallback (`ielts_gemini_local_key_v1`)
 *      + Strict Calibrated Offline Examiner Engine (100% functional without network)
 *   3. Deterministic Code-Enforced Ceiling Gates (`applyWritingExaminerCaps` / `applySpeakingExaminerCaps`)
 *      so AI leniency NEVER violates official May 2023 IELTS band ceilings
 *   4. Official IELTS Band Rounding (.25 -> .5, .75 -> next whole)
 *   5. Rich Totoro Soft-Editorial Examiner Report UI Renderer
 */
(function (global) {
  'use strict';

  const LOCAL_GEMINI_KEY = 'ielts_gemini_local_key_v1';
  const PROD_API_ORIGIN = 'https://totoro-ieltsmaster.pages.dev';

  const STOP_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with',
    'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do',
    'does', 'did', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
    'that', 'this', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'us', 'our',
    'you', 'your', 'i', 'me', 'my', 'he', 'him', 'his', 'she', 'her', 'who', 'which', 'what',
    'where', 'when', 'why', 'how', 'so', 'than', 'then', 'there', 'here', 'not', 'no', 'yes',
    'very', 'more', 'most', 'some', 'any', 'many', 'much', 'all', 'also', 'just', 'only', 'about',
    'into', 'over', 'after', 'before', 'between', 'under', 'through', 'during', 'without', 'within',
    'people', 'thing', 'things', 'way', 'ways', 'time', 'make', 'get', 'give', 'take', 'say', 'think',
    'know', 'want', 'need', 'use', 'become', 'seem', 'often', 'always', 'never', 'really', 'now',
    'today', 'nowadays', 'essay', 'discuss', 'both', 'views', 'opinion', 'agree', 'disagree',
    'extent', 'reasons', 'answer', 'examples', 'knowledge', 'experience', 'write', 'least', 'words',
    'describe', 'explain', 'should', 'talk', 'tell', 'something', 'someone', 'person', 'positive', 'negative',
    'every', 'everyone', 'everything', 'case', 'hours', 'spend', 'spending', 'development', 'developing',
    'important', 'different', 'problem', 'problems', 'world', 'country', 'countries', 'society', 'modern',
    'life', 'lives', 'good', 'better', 'best', 'high', 'higher', 'large', 'small', 'great', 'new', 'old',
    'young', 'long', 'longer', 'short', 'first', 'second', 'third', 'part', 'parts', 'side', 'sides',
    'point', 'points', 'fact', 'number', 'amount', 'level', 'levels', 'effect', 'effects', 'result',
    'results', 'advantage', 'advantages', 'disadvantage', 'disadvantages', 'benefit', 'benefits',
    'issue', 'issues', 'idea', 'ideas', 'trend', 'past', 'future', 'kind', 'type', 'sort', 'become',
  ]);

  const COMMON_TYPOS = {
    enviroment: 'environment',
    enviromental: 'environmental',
    goverment: 'government',
    govement: 'government',
    tecnology: 'technology',
    technolgy: 'technology',
    developement: 'development',
    beleive: 'believe',
    recieve: 'receive',
    achive: 'achieve',
    seperate: 'separate',
    occured: 'occurred',
    untill: 'until',
    tommorow: 'tomorrow',
    definately: 'definitely',
    neccessary: 'necessary',
    accomodate: 'accommodate',
    benifit: 'benefit',
    benifits: 'benefits',
    importent: 'important',
    diffrent: 'different',
    knowlege: 'knowledge',
    experiance: 'experience',
    responsiblity: 'responsibility',
    oportunity: 'opportunity',
    communcation: 'communication',
    studing: 'studying',
    writting: 'writing',
    begining: 'beginning',
    succesful: 'successful',
    unfortunatly: 'unfortunately',
    immediatly: 'immediately',
    conclution: 'conclusion',
    sociaty: 'society',
    childrens: 'children',
    peoples: 'people',
    informations: 'information',
    advices: 'advice',
    knowledges: 'knowledge',
    equipments: 'equipment',
    homeworks: 'homework',
  };

  const WRITING_CLICHES = [
    'every coin has two sides',
    'two sides of the same coin',
    'double-edged sword',
    'in a nutshell',
    'last but not least',
    'since the dawn of time',
    'from time immemorial',
    'with the rapid development of society',
    'with the development of science and technology',
    'it is an undeniable fact that',
    'it is universally acknowledged that',
    'in this day and age',
    'hotly debated topic',
  ];

  const INFORMAL_WRITING_REGEX = [
    { re: /\b(gonna|wanna|gotta|kinda|sorta|dunno|ain't)\b/gi, msg: 'Từ lóng/văn nói (không dùng trong Academic Writing)' },
    { re: /\b(kids|guys|stuff|things like that|tons of|a bunch of)\b/gi, msg: 'Từ vựng quá thông tục (nên đổi sang children, individuals, items, numerous)' },
    { re: /\b(can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|haven't|hasn't|shouldn't|wouldn't|couldn't|it's|that's|there's)\b/gi, msg: 'Dạng viết tắt (Academic Writing nên viết đầy đủ cannot, do not, it is...)' },
    { re: /!+/g, msg: 'Dấu chấm than (không dùng trong bài luận học thuật IELTS)' },
  ];

  // Vietnamese-learner high-frequency grammar error detectors
  const SHARED_GRAMMAR_PATTERNS = [
    {
      re: /\b(?:because|since|as)\b[^.!?;]{4,95},\s*\bso\b\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi kép "because/since ... , so ..." (ảnh hưởng tiếng Việt "vì... nên...") — tiếng Anh chỉ dùng 1 trong 2 từ nối.',
      tip: 'Bỏ "so" (giữ "because") hoặc bỏ "because" (giữ "so").',
    },
    {
      re: /\b(?:although|though|even though)\b[^.!?;]{4,95},\s*\bbut\b\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi kép "although/though ... , but ..." (ảnh hưởng tiếng Việt "mặc dù... nhưng...") — chỉ dùng 1 từ nối.',
      tip: 'Bỏ "but" sau dấu phẩy.',
    },
    {
      re: /\bdespite\s+of\b/gi,
      cat: 'GRA',
      issueVi: 'Sai cấu trúc "despite of" — dùng "despite + N/V-ing" hoặc "in spite of + N/V-ing".',
      tip: 'Đổi thành "despite" hoặc "in spite of".',
    },
    {
      re: /\bmore\s+(smart|good|bad|big|small|fast|slow|easy|hard|rich|poor|high|low|happy|cheap|strong|weak)\b/gi,
      cat: 'GRA',
      issueVi: 'Sai dạng so sánh hơn của tính từ ngắn (ví dụ "more smart" → "smarter", "more good" → "better").',
      tip: 'Dùng dạng so sánh chuẩn (-er / better / worse).',
    },
    {
      re: /\b(?:can|could|will|would|should|must|may|might)\s+(?:to\s+\w+|is|are|was|were|\w+ed|\w+ing)\b/gi,
      cat: 'GRA',
      issueVi: 'Sau động từ khuyết thiếu (can/should/will/must...) phải dùng động từ nguyên mẫu không "to" (bare infinitive).',
      tip: 'Chuyển động từ ngay sau modal về dạng nguyên mẫu.',
    },
    {
      re: /\bthere\s+(?:have|has)\s+(?:a|an|many|much|some|several|numerous|few)\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi dịch word-by-word "there have/has" (tiếng Việt "có...") — tiếng Anh phải dùng "there is/are".',
      tip: 'Đổi "there have/has" thành "there is/are".',
    },
    {
      re: /\b(?:is|are|was|were)\s+(?:agree|disagree|depend|consist|belong|happen|occur|exist|lack|stay|go|come|work|study|help)\b/gi,
      cat: 'GRA',
      issueVi: 'Dư trợ động từ "be" trước động từ thường chủ động (ví dụ "I am agree" → "I agree", "was stay" → "stayed").',
      tip: 'Bỏ "be" hoặc chia đúng dạng chủ động/tiếp diễn.',
    },
    {
      re: /\b(?:a|an)\s+(?:good\s+|bad\s+|useful\s+|important\s+)?(?:information|advice|news|equipment|homework|furniture|research|knowledge|evidence|progress)\b/gi,
      cat: 'LR',
      issueVi: 'Danh từ không đếm được (information/advice/news/research...) không dùng mạo từ "a/an" trực tiếp.',
      tip: 'Bỏ "a/an" hoặc dùng "a piece of ...".',
    },
    {
      re: /\b(?:my\s+parents|people|children|students|workers|employees|they|we)\s+(?:is|was|has)\b/gi,
      cat: 'GRA',
      issueVi: 'Sai hòa hợp chủ ngữ số nhiều – động từ số ít (ví dụ "parents was" → "parents were", "people is" → "people are").',
      tip: 'Đổi động từ sang dạng số nhiều (are / were / have).',
    },
    {
      re: /\b(?:he|she|it|this|everybody|everyone|nobody|government|society)\s+(?:are|were|have)\b/gi,
      cat: 'GRA',
      issueVi: 'Sai hòa hợp chủ ngữ số ít – động từ số nhiều.',
      tip: 'Đổi động từ sang dạng số ít (is / was / has).',
    },
    {
      re: /\b(?:i|he|she|we|they|people|students|children)\s+(?:am|is|are|was|were|feel|felt)\s+(?:very\s+|really\s+|so\s+)?(?:exciting|boring|interesting|tiring|confusing|surprising|disappointing)\b/gi,
      cat: 'LR',
      issueVi: 'Nhầm tính từ đuôi -ing (chỉ tính chất sự vật) với -ed (chỉ cảm xúc con người: excited, bored, interested, tired...).',
      tip: 'Đổi sang tính từ đuôi -ed khi mô tả cảm xúc con người.',
    },
    {
      re: /\bmake\s+(?:people|students|workers|children|us|them|him|her|me)\s+to\s+[a-z]+\b/gi,
      cat: 'GRA',
      issueVi: 'Cấu trúc "make + O + V (nguyên mẫu không to)", không dùng "make O to V".',
      tip: 'Bỏ "to" sau tân ngữ của "make".',
    },
    {
      re: /\bdiscuss\s+about\b|\bmention\s+about\b|\bemphasize\s+on\b|\bemphasise\s+on\b|\bapproach\s+to\s+(?:the|this|a)\s+\w+\s+problem/gi,
      cat: 'LR',
      issueVi: 'Dư giới từ sau ngoại động từ (discuss / mention / emphasize không đi kèm about/on).',
      tip: 'Bỏ giới từ thừa ngay sau động từ.',
    },
    {
      re: /\bvery\s+(?:unique|essential|vital|crucial|huge|enormous|perfect|impossible)\b/gi,
      cat: 'LR',
      issueVi: 'Sai kết hợp từ (collocation): không dùng "very" trước tính từ cực hạn (extreme adjectives).',
      tip: 'Bỏ "very" hoặc thay bằng "truly / utterly / genuinely".',
    },
    {
      re: /\b(?:i|it|this|that|he|she|we|they|my\s+(?:city|hometown|school|job|family|house))\s+(?:very|really|so|quite)\s+(?:good|bad|happy|busy|crowded|convenient|important|useful|expensive|cheap|interesting|difficult|easy|popular|nice|tired)\b/gi,
      cat: 'GRA',
      issueVi: 'Thiếu động từ "to be" trước tính từ (ảnh hưởng tiếng Việt "nó rất tiện" → "it is very convenient").',
      tip: 'Thêm động từ "is / am / are / was / were" ngay trước tính từ.',
    },
    {
      re: /\b(?:go|went|come|came|return|returned|get|got)\s+to\s+home\b/gi,
      cat: 'LR',
      issueVi: 'Dư giới từ "to" trước "home" — dùng trực tiếp "go home / get home / come home".',
      tip: 'Bỏ "to" trước "home".',
    },
    {
      re: /\blisten(?:ing|ed)?\s+(?:music|radio|podcasts?|songs?|english)\b/gi,
      cat: 'LR',
      issueVi: 'Thiếu giới từ "to" sau động từ "listen" ("listen to music / podcasts").',
      tip: 'Thêm "to" ngay sau "listen".',
    },
    {
      re: /\bmarried\s+with\s+(?:a|an|my|his|her|someone)\b/gi,
      cat: 'LR',
      issueVi: 'Sai giới từ: dùng "married to someone" (không dùng "married with").',
      tip: 'Đổi "married with" thành "married to".',
    },
    {
      re: /\bin\s+my\s+opinion,\s*i\s+think\b/gi,
      cat: 'LR',
      issueVi: 'Lặp nghĩa "In my opinion, I think..." — chỉ dùng 1 trong 2 cụm mở đầu quan điểm.',
      tip: 'Chọn 1 cụm tự nhiên: "Personally, I think..." hoặc "From my perspective, ...".',
    },
    {
      re: /\bone\s+of\s+the\s+(?:most\s+\w+\s+|best\s+|biggest\s+|main\s+|greatest\s+)?(?:person|place|thing|reason|problem|way|friend|book|movie|city|country|student|job|skill|factor|benefit|advantage|issue)\b/gi,
      cat: 'GRA',
      issueVi: 'Sau cấu trúc "one of the + (so sánh nhất) + N" danh từ bắt buộc ở dạng SỐ NHIỀU.',
      tip: 'Thêm đuôi số nhiều (-s/-es) cho danh từ (ví dụ: "one of the best places").',
    },
    {
      re: /\b(?:many|several|numerous|a\s+lot\s+of|two|three|four|five)\s+(?:friend|book|year|day|hour|student|teacher|problem|reason|way|place|city|country|job|skill|benefit|advantage|company|opportunity)\b/gi,
      cat: 'GRA',
      issueVi: 'Thiếu đuôi số nhiều (-s/-es) sau từ chỉ số lượng nhiều (many / several / a lot of / two...).',
      tip: 'Chuyển danh từ sang dạng số nhiều (friends, years, reasons...).',
    },
    {
      re: /\bin\s+my\s+(?:city|country|hometown|school|company)\s+have\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi dịch thẳng tiếng Việt "ở thành phố tôi có..." ("In my city have...") — phải dùng "In my city, there are..." hoặc "My city has...".',
      tip: 'Đổi thành "In my city, there are..." hoặc "My city has...".',
    },
    {
      re: /\b(?:yesterday|last\s+(?:year|month|week|summer)|when\s+i\s+was\s+(?:young|a\s+child|little))\s*,?\s*i\s+(?:go|visit|meet|buy|eat|see|take|make|do|have|get|live|study|work)\b/gi,
      cat: 'GRA',
      issueVi: 'Rơi thì hiện tại trong bối cảnh quá khứ rõ ràng (yesterday / last year / when I was young → cần chia Past Simple).',
      tip: 'Chia động từ chính về thì quá khứ đơn (went, visited, lived, met...).',
    },
    // Real Vietnamese-learner IELTS Writing Task 1 & Academic patterns (calibrated from live student scripts)
    {
      re: /\bregarding\s+to\b/gi,
      cat: 'LR',
      issueVi: 'Sai giới từ "regarding to" — "regarding" không đi kèm "to" (chỉ dùng "Regarding X" hoặc "With regard to X").',
      tip: 'Đổi thành "Regarding ..." hoặc "With regard to ...".',
    },
    {
      re: /\bparticipat(?:e|es|ed|ing)\s+on\b/gi,
      cat: 'LR',
      issueVi: 'Sai giới từ "participate on" — động từ "participate" luôn đi với giới từ "in" ("participate in").',
      tip: 'Đổi "participate on" thành "participate in".',
    },
    {
      re: /\b(?:before|after)\s+(?:diverged|converged|increased|decreased|rose|fell|dropped|declined|grew|reached|peaked|plummeted|surged|remained|stayed|climbed|fluctuated|exceeded|surpassed)\b/gi,
      cat: 'GRA',
      issueVi: 'Sau giới từ "before / after" (khi không có chủ ngữ mới) phải dùng V-ing (ví dụ "before diverging"), không dùng trực tiếp V-ed.',
      tip: 'Chuyển động từ sau "before / after" sang dạng V-ing hoặc thêm chủ ngữ ("before it diverged").',
    },
    {
      re: /\bwith\s+(?:that|those|the\s+(?:figure|number|rate|proportion|percentage|share|amount)s?)\s+(?:for\s+[\w\s-]{2,28})?(?:witnessed|experienced|saw|showed|reached|rose|fell|dropped|increased|decreased|grew|declined|peaked)\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi mệnh đề "with + N + V-ed" (động từ chia thì sai bên trong cụm giới từ "with") — phải dùng V-ing ("with X witnessing...") hoặc tách bằng "while X witnessed...".',
      tip: 'Đổi sang "with ... witnessing/rising..." hoặc ", while ... witnessed...".',
    },
    {
      re: /\b(?:numbers|figures|rates|percentages|proportions|amounts)\s+of\s+[^.!?;,]{2,65}\s+(?:was|is|has)\b/gi,
      cat: 'GRA',
      issueVi: 'Sai hòa hợp chủ ngữ số nhiều – động từ số ít ("numbers/figures/rates of ... was/is" → phải dùng "were/are/have").',
      tip: 'Chia động từ ở dạng số nhiều (were / are / have) khớp với danh từ chính số nhiều.',
    },
    {
      re: /\b(?:how\s+many|how\s+much)\s+[a-z]+(?:\s+[a-z]+){0,2}\s+[a-z]{3,}ing\b/gi,
      cat: 'GRA',
      issueVi: 'Mệnh đề danh ngữ sau "how many / how much" thiếu động từ chia thì (ví dụ "how many people joining" → "how many people joined").',
      tip: 'Thay V-ing bằng động từ chia thì phù hợp (joined / participated / spent...).',
    },
    {
      re: /\band\s+(?:recorded|registered|measured|estimated|reported)\s+at\b/gi,
      cat: 'GRA',
      issueVi: 'Thiếu trợ động từ bị động trước "recorded at" (chủ ngữ là số liệu phải dùng "were/was recorded at" hoặc chủ động "stood at").',
      tip: 'Đổi thành "and were recorded at ..." hoặc "and stood at ...".',
    },
    {
      re: /\b(?:remained|stayed|was|were)\s+(?:unchanged|stable|constant|steady|flat)[^.!?;]{0,45}\band\s+(?:[a-z]+ly\s+)?(?:rising|falling|increasing|decreasing|growing|declining|dropping|climbing)\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi mất song song động từ ("remained unchanged ... and rising" — V-ed nối với V-ing bằng "and").',
      tip: 'Chia đồng dạng quá khứ đơn ("and rose modestly") hoặc đổi "and" thành "before rising modestly".',
    },
    {
      re: /\bjoin(?:s|ed|ing)?\s+in\s+(?:different\s+|various\s+|several\s+)?(?:activities|clubs|sports|classes|events|courses)\b/gi,
      cat: 'LR',
      issueVi: 'Cách diễn đạt "join in activities" kém học thuật — trong IELTS Task 1 nên dùng "participate in / take part in / attend".',
      tip: 'Đổi thành "participate in" hoặc "take part in".',
    },
  ];

  const SPEAKING_CLICHES = [
    'every coin has two sides',
    'two sides of the same coin',
    'double-edged sword',
    'over the moon',
    'once in a blue moon',
    'raining cats and dogs',
    'cup of tea',
    'it goes without saying',
    'in this day and age',
    'since the dawn of time',
    'hotly debated topic',
    'at the end of the day',
  ];

  const GRAMMAR_FAMILY_DETECTORS = [
    { key: 'subordination', label: 'Mệnh đề phụ (although/while/because)', re: /\b(although|though|even though|whereas|while|unless|provided that|whenever|since|because|so that)\s+[a-z]+\s+[a-z]+/i },
    { key: 'relative', label: 'Mệnh đề quan hệ (which/who/where)', re: /\b(which|who|whom|whose|whereby|in which|that\s+(?:is|are|was|were|can|could|will|would|may|might|has|have|had|helps?|makes?|allows?|leads?|means?|gives?))\b/i },
    { key: 'conditional', label: 'Câu điều kiện / Giả định (if/would)', re: /\b(if\s+[^,.!?]{3,65}(?:would|could|might|will|can)|would\s+(?:rather|probably|definitely|love\s+to|be\s+able\s+to))\b/i },
    { key: 'participial', label: 'Cụm phân từ / Danh động từ', re: /(?:,\s*(?:thereby\s+)?[a-z]{4,}ing\b|\b(?:rather\s+than|instead\s+of|without|by|after|before)\s+[a-z]{4,}ing\b)/i },
    { key: 'passive_modal', label: 'Bị động / Khuyết thiếu nâng cao', re: /\b(?:is|are|was|were|be|been|being|get|gets|got)\s+[a-z]{3,}(?:ed|en|wn|ht|lt)\b|\b(?:should|could|might|must|would)\s+have\s+[a-z]+/i },
    { key: 'hedging_compare', label: 'So sánh / Rào đón học thuật (tend to/arguably)', re: /\b(tend\s+to|arguably|far\s+more|much\s+(?:more|less|better|easier|harder)|compared\s+(?:to|with)|as\s+[a-z]+\s+as|not\s+only\b.+\bbut\s+also)\b/i },
  ];

  const COMPLEX_MARKERS = [
    /\b(although|though|even though|whereas|while|unless|provided that|whether|despite|in spite of)\b/i,
    /\b(which|who|whom|whose|whereby|in which|that\s+(?:is|are|was|were|can|could|will|would|may|might|has|have|had|leads?|causes?|creates?|allows?|enables?))\b/i,
    /\b(when|whenever|since|because|before|after|until|once|as soon as|so that)\s+[a-z]+\s+[a-z]+/i,
    /\b(if\s+[^,.]{4,60},\s*(?:they|we|it|people|governments?|companies|students|workers|this|that|there|he|she|i)\s+(?:will|would|could|may|might|can))\b/i,
    /,\s*(?:thereby\s+)?[a-z]{4,}ing\b/i, // participial clause ", leading to..." / ", thereby reducing..."
    /\b(not only\b.+\bbut also|the more\b.+\bthe more|had\s+\w+\s+\w+ed|were\s+\w+\s+to)\b/i,
  ];

  const ACADEMIC_LINKERS = [
    'however', 'nevertheless', 'nonetheless', 'consequently', 'therefore', 'thus', 'hence', 'thereby',
    'furthermore', 'moreover', 'additionally', 'in contrast', 'conversely', 'on the contrary',
    'for instance', 'for example', 'specifically', 'in particular', 'as a result', 'as a consequence',
    'subsequently', 'ultimately', 'meanwhile', 'similarly', 'likewise', 'admittedly', 'granted',
    'primarily', 'finally', 'in turn', 'whereas', 'although', 'while',
    'this approach', 'such developments', 'the former', 'the latter', 'this trend', 'these measures',
  ];

  const MECHANICAL_LINKERS = [
    'firstly', 'secondly', 'thirdly', 'lastly', 'in addition', 'moreover', 'furthermore',
    'on the one hand', 'on the other hand', 'in conclusion', 'to sum up', 'to conclude',
    'all in all', 'first of all',
  ];

  const SPOKEN_NATURAL_MARKERS = [
    'actually', 'honestly', 'frankly', 'looking back', 'to be honest', 'basically', 'well',
    'on top of that', 'what really stood out', 'at first', 'eventually', 'in the end',
    'as a matter of fact', 'believe it or not', 'the thing is', 'instead', 'meanwhile',
    'for instance', 'especially', 'overall', 'all in all', 'so anyway', 'you know', 'i mean',
  ];

  /* ================= HELPERS ================= */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Official IELTS Band Rounding:
   *   .25 -> .5 (round UP), .75 -> next whole (round UP)
   *   .125 -> .0 (down), .375 -> .5 (up), .625 -> .5 (down), .875 -> +1.0 (up)
   */
  function roundIeltsBand(rawAvg) {
    const n = Number(rawAvg);
    if (!Number.isFinite(n)) return 5.0;
    const clamped = Math.max(1.0, Math.min(9.0, n));
    // Add tiny epsilon so exact .25 and .75 always round UP to nearest 0.5
    return Math.min(9.0, Math.max(1.0, Math.round((clamped + 1e-9) * 2) / 2));
  }

  function clampIntBand(n, min = 1, max = 9) {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return 5;
    return Math.max(min, Math.min(max, v));
  }

  function tokenizeWords(text) {
    return (String(text || '').toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []);
  }

  function extractContentTokens(text) {
    return tokenizeWords(text).filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  }

  function splitSentences(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => tokenizeWords(s).length >= 3);
  }

  function detectSpamOrGibberish(text) {
    const words = tokenizeWords(text);
    if (words.length < 12) return { isSpam: true, reason: 'Bài làm quá ngắn (< 12 từ).' };
    // Repeated single word spam (e.g. "good good good good...")
    const freq = {};
    words.forEach((w) => { freq[w] = (freq[w] || 0) + 1; });
    const topWord = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
    if (topWord && topWord[1] / words.length > 0.34 && words.length >= 15) {
      return { isSpam: true, reason: `Phát hiện lặp từ bất thường ("${topWord[0]}" lặp ${topWord[1]} lần).` };
    }
    // Consecutive 3-word spam loop
    if (/\b(\w+(?:\s+\w+){0,3})(?:\s+\1){3,}\b/i.test(text)) {
      return { isSpam: true, reason: 'Phát hiện lặp đi lặp lại cùng một cụm từ (spam).' };
    }
    // Vowel-less keyboard mash check
    const gibberishWords = words.filter((w) => w.length >= 5 && !/[aeiouy]/i.test(w));
    if (gibberishWords.length >= Math.max(3, Math.ceil(words.length * 0.12))) {
      return { isSpam: true, reason: 'Phát hiện nhiều chuỗi ký tự vô nghĩa (gõ phím ngẫu nhiên).' };
    }
    // Very low lexical uniqueness on longer texts
    const uniqRatio = new Set(words).size / words.length;
    if (words.length >= 40 && uniqRatio < 0.22) {
      return { isSpam: true, reason: 'Mật độ lặp từ quá cao — thiếu nội dung diễn đạt thực tế.' };
    }
    return { isSpam: false, reason: '' };
  }

  function computeNgramOverlap(studentText, refText) {
    const sToks = tokenizeWords(studentText);
    const rToks = tokenizeWords(refText);
    if (sToks.length < 6 || rToks.length < 6) return 0;
    const ref4 = new Set();
    for (let i = 0; i <= rToks.length - 4; i++) {
      ref4.add(rToks.slice(i, i + 4).join(' '));
    }
    let copied = 0;
    const total = Math.max(1, sToks.length - 3);
    for (let i = 0; i <= sToks.length - 4; i++) {
      if (ref4.has(sToks.slice(i, i + 4).join(' '))) copied++;
    }
    return +(copied / total).toFixed(3);
  }

  function detectPromptParts(promptText, essayType) {
    const p = String(promptText || '').toLowerCase();
    const t = String(essayType || '').toLowerCase();
    const qMarks = (p.match(/\?/g) || []).length;
    if (t.includes('two-part') || t.includes('two part') || qMarks >= 2) {
      return { type: 'two-part', requiredParts: 2, label: 'Đề 2 câu hỏi (phải trả lời đủ cả 2 vế)' };
    }
    if (t.includes('discuss') || p.includes('discuss both')) {
      return { type: 'discuss-both', requiredParts: 3, label: 'Discuss both views + Opinion (2 quan điểm + ý kiến cá nhân)' };
    }
    if (t.includes('cause') || t.includes('problem') || (p.includes('causes') && p.includes('solutions')) || (p.includes('reasons') && p.includes('solutions'))) {
      return { type: 'problem-solution', requiredParts: 2, label: 'Nguyên nhân/Vấn đề + Giải pháp (phải đủ 2 vế)' };
    }
    if (t.includes('advantage') || p.includes('outweigh') || (p.includes('advantages') && p.includes('disadvantages'))) {
      return { type: 'advantage-disadvantage', requiredParts: 2, label: 'Ưu điểm & Nhược điểm (cần cân nhắc cả 2 mặt)' };
    }
    return { type: 'opinion', requiredParts: 1, label: 'Opinion / Agree-Disagree (cần lập trường nhất quán xuyên suốt)' };
  }

  function detectGrammarAndTypos(text, isSpoken) {
    const issues = [];
    const seen = new Set();

    // 1. High-confidence grammar & collocation patterns
    SHARED_GRAMMAR_PATTERNS.forEach((rule) => {
      const m = String(text || '').match(rule.re);
      if (m) {
        m.slice(0, 2).forEach((hit) => {
          const key = `${rule.cat}:${hit.toLowerCase().trim()}`;
          if (seen.has(key)) return;
          seen.add(key);
          issues.push({
            original: hit.trim(),
            category: rule.cat,
            issueVi: rule.issueVi,
            fix: rule.tip,
          });
        });
      }
    });

    // 2. Writing-only rules (spelling typos, informal tone, comma splices, lowercase sentence start)
    if (!isSpoken) {
      const words = tokenizeWords(text);
      const typoSeen = new Set();
      words.forEach((w) => {
        if (COMMON_TYPOS[w] && !typoSeen.has(w)) {
          typoSeen.add(w);
          issues.push({
            original: w,
            category: 'LR',
            issueVi: `Lỗi chính tả tiếng Anh ("${w}").`,
            fix: COMMON_TYPOS[w],
          });
        }
      });

      INFORMAL_WRITING_REGEX.forEach((rule) => {
        const m = String(text || '').match(rule.re);
        if (m) {
          const hit = m[0];
          const key = `INF:${hit.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            issues.push({
              original: hit,
              category: 'LR',
              issueVi: rule.msg,
              fix: 'Chuyển sang văn phong học thuật trang trọng hơn.',
            });
          }
        }
      });

      // Comma splice check: ", however," or ", therefore," without semicolon/period
      const spliceMatches = String(text || '').match(/[a-z]{3,},\s*(?:however|therefore|moreover|furthermore|consequently)\s*,/gi) || [];
      spliceMatches.slice(0, 2).forEach((hit) => {
        issues.push({
          original: hit.trim(),
          category: 'GRA',
          issueVi: 'Lỗi dấu câu (comma splice): trước "however / therefore / consequently..." nối 2 mệnh đề độc lập cần dấu chấm (.) hoặc chấm phẩy (;).',
          fix: hit.replace(',', ';'),
        });
      });
    }

    return issues;
  }

  /* =========================================================================
     1. OBJECTIVE TELEMETRY EXTRACTORS (CODE COUNTS EVERYTHING — NEVER LLM)
     ========================================================================= */

  function analyzeWritingTelemetry(text, promptText, opts = {}) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    const words = tokenizeWords(raw);
    const wordCount = opts.mode === 'task1'
      ? (raw ? raw.split(/\s+/).filter(Boolean).length : 0)
      : words.length;
    const paragraphs = raw.split(/\n\s*\n+|\r?\n/).map((p) => p.trim()).filter((p) => tokenizeWords(p).length >= 5);
    const paragraphCount = Math.max(wordCount > 0 ? 1 : 0, paragraphs.length);
    const sentences = splitSentences(raw);
    const sentenceCount = Math.max(wordCount > 0 ? 1 : 0, sentences.length);
    const avgSentenceLen = +(wordCount / sentenceCount).toFixed(1);

    const uniqueWords = new Set(words).size;
    // Root-TTR (Guiraud's index) is much more length-stable than plain TTR
    const ttr = wordCount ? +(uniqueWords / wordCount).toFixed(3) : 0;
    const guiraud = wordCount ? +(uniqueWords / Math.sqrt(wordCount)).toFixed(2) : 0;

    // Advanced/academic word density (words >= 7 chars not in stopwords)
    const longContentWords = words.filter((w) => w.length >= 7 && !STOP_WORDS.has(w));
    const uniqueLongWords = new Set(longContentWords).size;
    const longWordRatio = wordCount ? +(uniqueLongWords / Math.max(1, Math.sqrt(wordCount) * 4)).toFixed(2) : 0;

    // Topic relevance against prompt + optional curriculum keywords
    const promptContent = new Set(extractContentTokens(`${promptText || ''} ${opts.curriculumKeywords || ''}`));
    const studentContent = new Set(extractContentTokens(raw));
    let topicHits = 0;
    promptContent.forEach((tok) => {
      const stem = tok.slice(0, Math.max(4, tok.length - 2));
      for (const st of studentContent) {
        if (st === tok || st.startsWith(stem) || tok.startsWith(st.slice(0, Math.max(4, st.length - 2)))) {
          topicHits++;
          break;
        }
      }
    });
    const topicOverlapRatio = promptContent.size ? +(topicHits / Math.min(12, promptContent.size)).toFixed(2) : 1;

    const promptCopyRatio = computeNgramOverlap(raw, promptText || '');
    const clicheHits = WRITING_CLICHES.filter((c) => low.includes(c));
    const academicLinkerHits = ACADEMIC_LINKERS.filter((l) => low.includes(l));
    const mechanicalLinkerHits = MECHANICAL_LINKERS.filter((l) => low.includes(l));

    let complexSentenceCount = 0;
    sentences.forEach((s) => {
      if (COMPLEX_MARKERS.some((re) => re.test(s))) complexSentenceCount++;
    });
    const complexSentenceRatio = sentenceCount ? +(complexSentenceCount / sentenceCount).toFixed(2) : 0;

    const grammarIssues = detectGrammarAndTypos(raw, false);
    const spellingTypos = grammarIssues.filter((i) => i.issueVi.includes('chính tả')).map((i) => i.original);
    const informalCount = grammarIssues.filter((i) => i.issueVi.includes('thông tục') || i.issueVi.includes('văn nói') || i.issueVi.includes('viết tắt') || i.issueVi.includes('chấm than')).length;

    // Estimate error-free sentence ratio
    const errSentences = Math.min(sentenceCount, grammarIssues.length);
    const estimatedErrorFreeRatio = sentenceCount ? +Math.max(0, (sentenceCount - errSentences) / sentenceCount).toFixed(2) : 0;

    const spam = detectSpamOrGibberish(raw);
    const promptSpec = detectPromptParts(promptText, opts.essayType);

    // Optional curriculum vocab & grammar checks for Task Test 3
    const vocabHits = Array.isArray(opts.targetVocab)
      ? opts.targetVocab.filter((ph) => low.includes(String(ph || '').toLowerCase())).length
      : null;
    const grammarHits = Array.isArray(opts.targetGrammar)
      ? opts.targetGrammar.filter((g) => low.includes(String(g || '').toLowerCase())).length
      : null;

    return {
      mode: opts.mode === 'body' ? 'body' : (opts.mode === 'task1' ? 'task1' : 'essay'),
      rawText: raw.slice(0, 5000),
      wordCount,
      paragraphCount,
      sentenceCount,
      avgSentenceLen,
      uniqueWords,
      ttr,
      guiraud,
      uniqueLongWords,
      longWordRatio,
      topicHits,
      topicOverlapRatio,
      promptCopyRatio,
      clicheHits,
      academicLinkerCount: academicLinkerHits.length,
      mechanicalLinkerCount: mechanicalLinkerHits.length,
      complexSentenceCount,
      complexSentenceRatio,
      spellingTypos,
      informalCount,
      detectedIssueCount: grammarIssues.length,
      grammarIssues,
      estimatedErrorFreeRatio,
      isSpam: spam.isSpam,
      spamReason: spam.reason,
      promptSpec,
      vocabHits,
      grammarHits,
    };
  }

  function analyzeSpeakingTelemetry(text, acoustic = {}, cueCard = {}) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    const words = tokenizeWords(raw);
    const wordCount = words.length;
    const hasAudio = Boolean(acoustic && (acoustic.hasAudio || acoustic.audioUrl || (Array.isArray(acoustic.words) && acoustic.words.length > 0)));
    const durationSec = Math.max(
      1,
      Math.round(Number(acoustic?.durationSec) || Math.max(12, wordCount / 2.2))
    );
    const wpm = Math.round((wordCount / durationSec) * 60);

    // Whisper word-level acoustic pause & articulation analysis (ETS SpeechRater / Cambridge ALTA features)
    const wordStamps = Array.isArray(acoustic?.words) ? acoustic.words : [];
    const segments = Array.isArray(acoustic?.segments) ? acoustic.segments : [];
    const FUNCTION_WORDS = new Set([
      'the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about',
      'is', 'am', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'do', 'does', 'did',
      'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'that', 'which', 'who',
      'because', 'although', 'if', 'when', 'while', 'very', 'really', 'more', 'most', 'my', 'our', 'their', 'his', 'her', 'and', 'but', 'or', 'so',
    ]);
    let silentPausesOver1_2s = 0;
    let shortHesitationPauses = 0;
    let midClausePauses = 0;
    let functionWordPauses = 0;
    let longestPauseSec = 0;
    let totalPauseSec = 0;
    let runLengths = [];
    let curRunWords = wordStamps.length > 0 ? 1 : 0;

    if (wordStamps.length >= 2) {
      for (let i = 1; i < wordStamps.length; i++) {
        const prev = wordStamps[i - 1];
        const curr = wordStamps[i];
        const gap = Number(curr.s) - Number(prev.e);
        if (gap > 0.35) totalPauseSec += gap;
        if (gap > longestPauseSec) longestPauseSec = gap;
        if (gap >= 0.5) {
          if (curRunWords > 0) runLengths.push(curRunWords);
          curRunWords = 1;
        } else {
          curRunWords++;
        }
        const prevWordRaw = String(prev.w || '').trim();
        const prevWordClean = prevWordRaw.replace(/[^a-z']/gi, '').toLowerCase();
        if (gap >= 0.55 && gap < 1.2) {
          shortHesitationPauses++;
          if (FUNCTION_WORDS.has(prevWordClean) && !/[.!?]$/.test(prevWordRaw)) functionWordPauses++;
        } else if (gap >= 1.2) {
          silentPausesOver1_2s++;
          if (!/[.!?]$/.test(prevWordRaw)) {
            midClausePauses++;
            if (FUNCTION_WORDS.has(prevWordClean)) functionWordPauses++;
          }
        }
      }
      if (curRunWords > 0) runLengths.push(curRunWords);
    }

    let rateStabilityScore = null;
    if (wordStamps.length >= 20) {
      const startT = Number(wordStamps[0].s) || 0;
      const endT = Number(wordStamps[wordStamps.length - 1].e) || durationSec;
      if (endT - startT >= 24) {
        const winWpms = [];
        for (let t = startT; t + 12 <= endT; t += 12) {
          const cnt = wordStamps.filter((w) => Number(w.s) >= t && Number(w.s) < t + 12).length;
          winWpms.push((cnt / 12) * 60);
        }
        if (winWpms.length >= 2) {
          const avgW = winWpms.reduce((a, b) => a + b, 0) / winWpms.length;
          const stdW = Math.sqrt(winWpms.reduce((a, b) => a + (b - avgW) * (b - avgW), 0) / winWpms.length);
          const cv = avgW > 5 ? stdW / avgW : 1;
          rateStabilityScore = Math.max(0, Math.min(100, Math.round(100 * (1 - Math.min(1, cv)))));
        }
      }
    }

    // ETS SpeechRater / Cambridge ALTA gold-standard fluency metric: Mean Length of Run (words/run)
    const meanLengthOfRun = runLengths.length > 0
      ? +(runLengths.reduce((a, b) => a + b, 0) / runLengths.length).toFixed(1)
      : null;

    const phonationSec = Math.max(1, durationSec - totalPauseSec);
    const articulationRateWpm = wordStamps.length >= 2 ? Math.round((wordCount / phonationSec) * 60) : wpm;
    const pausesPerMin = +((silentPausesOver1_2s / Math.max(15, durationSec)) * 60).toFixed(1);

    // Whisper segment acoustic confidence (`avgLogprob` / `avg_logprob` + low-confidence segment ratio)
    let whisperAvgLogprob = null;
    let whisperPronEstBand = null;
    let lowConfSegmentRatio = null;
    if (segments.length > 0) {
      const getLp = (s) => {
        const v = s?.avgLogprob != null ? s.avgLogprob : s?.avg_logprob;
        return Number.isFinite(Number(v)) ? Number(v) : NaN;
      };
      const validSegs = segments.filter((s) => Number.isFinite(getLp(s)) && getLp(s) < 0);
      if (validSegs.length > 0) {
        const meanLp = validSegs.reduce((acc, s) => acc + getLp(s), 0) / validSegs.length;
        const lowSegs = validSegs.filter((s) => getLp(s) < -0.58).length;
        lowConfSegmentRatio = +(lowSegs / validSegs.length).toFixed(2);
        whisperAvgLogprob = +meanLp.toFixed(3);
        // Conservative Whisper clarity floor (never inflates PR to 7-8 from Whisper alone without Native Audio/DSP!)
        if (meanLp >= -0.36 && lowConfSegmentRatio <= 0.18) whisperPronEstBand = 6;
        else if (meanLp >= -0.62) whisperPronEstBand = 5;
        else whisperPronEstBand = 4;
      }
    } else if (hasAudio) {
      whisperPronEstBand = wpm >= 105 && wpm <= 185 ? 6 : 5;
    }

    // Hesitation fillers (true filled pauses vs conversational markers)
    const filledPauses = (raw.match(/\b(um+|uh+m*|er+m*|hmm+|ah+)\b/gi) || []).length;
    const softFillers = (raw.match(/\b(like|you know|actually|basically)\b/gi) || []).length;
    const fillerCount = filledPauses + softFillers;
    const filledPausePct = wordCount ? +((filledPauses / wordCount) * 100).toFixed(1) : 0;
    const totalFillerPct = wordCount ? +((fillerCount / wordCount) * 100).toFixed(1) : 0;

    // Spoken repetition / stuttering & self-correction false starts
    const stutterCount = (raw.match(/\b([a-z]{1,10})\s+\1\b/gi) || []).length;
    const falseStartMatches = raw.match(/\b(i|we|they|he|she|it)\s+[a-z']+\s+\1\s+[a-z']+\b/gi) || [];
    const falseStartCount = stutterCount + falseStartMatches.length;
    const fluencyBreakdownIndex = wordCount >= 15
      ? Number((((midClausePauses * 2 + functionWordPauses + filledPauses + falseStartCount * 1.5) / wordCount) * 100).toFixed(1))
      : 0;

    const spokenMarkerHits = SPOKEN_NATURAL_MARKERS.filter((m) => low.includes(m));
    const uniqueWords = new Set(words).size;
    const ttr = wordCount ? +(uniqueWords / wordCount).toFixed(3) : 0;
    const guiraud = wordCount ? +(uniqueWords / Math.sqrt(wordCount)).toFixed(2) : 0;

    const sentences = splitSentences(raw);
    const sentenceCount = Math.max(1, sentences.length);
    let complexClauseCount = 0;
    sentences.forEach((s) => {
      if (COMPLEX_MARKERS.some((re) => re.test(s))) complexClauseCount++;
    });

    // Count DISTINCT complex grammar structure families (May 2023 GRA range requirement!)
    const matchedFamilies = GRAMMAR_FAMILY_DETECTORS.filter((f) => f.re.test(raw));
    const distinctGrammarFamilies = matchedFamilies.length;
    const grammarFamilyLabels = matchedFamilies.map((f) => f.label);

    // Detect memorized spoken clichés & overly personal Part 3 framing
    const speakingClicheHits = SPEAKING_CLICHES.filter((c) => low.includes(c));
    const personalPronouns = (raw.match(/\b(i|me|my|mine|myself)\b/gi) || []).length;
    const personalPronounRatio = wordCount ? +(personalPronouns / wordCount).toFixed(3) : 0;

    // Spoken-appropriate grammar check ONLY (no spelling/punctuation/contraction penalty)
    const grammarIssues = detectGrammarAndTypos(raw, true);

    // Cue Card / Part 1 & 3 question topic + bullet coverage
    const spPart = [1, 2, 3].includes(Number(cueCard?.part)) ? Number(cueCard.part) : 2;
    const qaList = Array.isArray(cueCard?.qaTurns)
      ? cueCard.qaTurns
      : (Array.isArray(cueCard?.qaPairs) ? cueCard.qaPairs : []);
    const qaQuestionsText = qaList.map((t) => String(t?.q || t?.question || '')).join(' ');
    const bullets = Array.isArray(cueCard?.bullets) ? cueCard.bullets : [];
    const studentContent = new Set(extractContentTokens(raw));
    const cueAllContent = new Set(extractContentTokens(`${cueCard?.title || ''} ${bullets.join(' ')} ${qaQuestionsText} ${cueCard?.curriculumKeywords || ''}`));
    let topicHits = 0;
    cueAllContent.forEach((tok) => {
      const stem = tok.slice(0, Math.max(4, tok.length - 2));
      for (const st of studentContent) {
        if (st === tok || st.startsWith(stem)) {
          topicHits++;
          break;
        }
      }
    });
    const topicOverlapRatio = cueAllContent.size ? +(topicHits / Math.min(10, cueAllContent.size)).toFixed(2) : 1;

    // Heuristic bullet check (for offline fallback & pre-check)
    const missedBullets = [];
    let coveredBullets = 0;
    bullets.forEach((b) => {
      const bLow = String(b || '').toLowerCase();
      const bToks = extractContentTokens(bLow);
      let ok = bToks.some((t) => low.includes(t.slice(0, Math.max(4, t.length - 2))));
      if (!ok && /\bwho\b/.test(bLow)) ok = /\b(grandfather|grandmother|teacher|friend|person|parent|mother|father|mentor|man|woman|he|she|retired|neighbour|neighbor)\b/.test(low);
      if (!ok && /\bhow you know|how long|met|relationship\b/.test(bLow)) ok = /\b(grandfather|grandmother|family|parents|neighbour|neighbor|friend|school|classmate|met|know|knew|years|grew up|younger|childhood|next door|every afternoon)\b/.test(low);
      if (!ok && /\bwhat kind|personality|qualities|traits|look like|character\b/.test(bLow)) ok = /\b(calm|patient|kind|warm|gentle|silver|smile|wise|strict|funny|friendly|helpful|generous|humble|empathetic|honest|hardworking|character|nature|personality|retired|teacher)\b/.test(low);
      if (!ok && /\bwhat\b/.test(bLow)) ok = /\b(taught|told|helped|explained|invited|whispered|advised|learned|happened|mistake|skill|news|problem|steps|studied|worked|missed|hospital|maths|lesson|advice)\b/.test(low);
      if (!ok && /\bwhen|where\b/.test(bLow)) ok = /\b(ago|year|years|month|grade|school|back in|when i was|last|home|house|weekend|afternoon|childhood|secondary)\b/.test(low);
      if (!ok && /\bfeel|felt|explain|why|admire|respect|learn|useful|important\b/.test(bLow)) ok = /\b(because|since|feel|felt|admire|respect|taught|learned|lesson|grateful|proud|helped|useful|important|looking back|role model|example)\b/.test(low);
      if (ok) coveredBullets++;
      else missedBullets.push(b);
    });

    const spam = detectSpamOrGibberish(raw);
    const qaCount = qaList.length;
    const answeredTurnsCount = qaList.filter((t) => tokenizeWords(t?.a || t?.answer || t?.text || '').length >= 4).length;
    const avgWordsPerAnsweredTurn = answeredTurnsCount > 0 ? Math.round(wordCount / answeredTurnsCount) : wordCount;

    return {
      part: spPart,
      qaCount,
      answeredTurnsCount,
      avgWordsPerAnsweredTurn,
      rawText: raw.slice(0, 5000),
      wordStamps: wordStamps.slice(0, 450),
      lowConfSegments: segments
        .filter((s) => Number.isFinite(Number(s?.avgLogprob ?? s?.avg_logprob)) && Number(s?.avgLogprob ?? s?.avg_logprob) < -0.62)
        .map((s) => ({ start: Number(s.start || 0), end: Number(s.end || 0) })),
      wordCount,
      durationSec,
      hasAudio,
      wpm,
      articulationRateWpm,
      meanLengthOfRun,
      silentPausesOver1_2s,
      shortHesitationPauses,
      midClausePauses,
      functionWordPauses,
      pausesPerMin,
      rateStabilityScore,
      longestPauseSec: +longestPauseSec.toFixed(2),
      whisperAvgLogprob,
      lowConfSegmentRatio,
      whisperPronEstBand,
      pitchVarianceSemitones: acoustic?.dsp?.pitchVarianceSemitones ?? null,
      pitchRangeSemitones: acoustic?.dsp?.pitchRangeSemitones ?? null,
      medianF0Hz: acoustic?.dsp?.medianF0Hz ?? null,
      acousticSpeechRatio: acoustic?.dsp?.acousticSpeechRatio ?? null,
      trueAcousticPausesOver0_4s: acoustic?.dsp?.trueAcousticPausesOver0_4s ?? null,
      trueAcousticPausesOver1_2s: acoustic?.dsp?.trueAcousticPausesOver1_2s ?? null,
      acousticPausesPerMin: acoustic?.dsp?.acousticPausesPerMin ?? null,
      longestAcousticPauseSec: acoustic?.dsp?.longestAcousticPauseSec ?? null,
      energyStressContrastDb: acoustic?.dsp?.energyStressContrastDb ?? null,
      rhythmContrastScore: acoustic?.dsp?.rhythmContrastScore ?? null,
      responseLatencySec: Number.isFinite(Number(acoustic?.responseLatencySec)) ? Number(acoustic.responseLatencySec) : null,
      filledPauses,
      fillerCount,
      filledPausePct,
      totalFillerPct,
      stutterCount,
      falseStartCount,
      fluencyBreakdownIndex,
      spokenMarkerCount: spokenMarkerHits.length,
      speakingClicheHits,
      personalPronounRatio,
      uniqueWords,
      ttr,
      guiraud,
      sentenceCount,
      complexClauseCount,
      distinctGrammarFamilies,
      grammarFamilyLabels,
      detectedIssueCount: grammarIssues.length,
      grammarIssues,
      topicHits,
      topicOverlapRatio,
      cueBulletsTotal: bullets.length,
      cueBulletsCoveredHeuristic: coveredBullets,
      missedBullets,
      isSpam: spam.isSpam,
      spamReason: spam.reason,
    };
  }

  /* =========================================================================
     2. DETERMINISTIC CODE-ENFORCED EXAMINER CEILING GATES (ANTI-INFLATION)
     ========================================================================= */

  function applyWritingExaminerCaps(grade, tel, opts = {}) {
    const modeVal = opts.mode || tel.mode || 'essay';
    const isBody = modeVal === 'body';
    const isTask1 = modeVal === 'task1';
    const c = grade.criteria;
    const ck = grade.checklist || {};
    let tr = clampIntBand(c.tr?.band);
    let cc = clampIntBand(c.cc?.band);
    let lr = clampIntBand(c.lr?.band);
    let gra = clampIntBand(c.gra?.band);
    const caps = [];

    const capCrit = (name, val, limit, reason, alwaysLog) => {
      if (val > limit || (alwaysLog && val >= limit)) {
        if (!caps.includes(reason)) caps.push(reason);
        return Math.min(val, limit);
      }
      return val;
    };

    // 1. Spam / Gibberish / Copied prompt
    if (tel.isSpam) {
      tr = Math.min(tr, 2); cc = Math.min(cc, 2); lr = Math.min(lr, 2); gra = Math.min(gra, 2);
      caps.push(`Khóa trần ≤ 2.0: ${tel.spamReason}`);
    } else if (tel.promptCopyRatio >= 0.42 && tel.wordCount < (isTask1 ? 95 : 140)) {
      tr = capCrit('TR', tr, 2, `${isTask1 ? 'TA' : 'TR'} ≤ 2.0: Sao chép nguyên văn đề bài quá nhiều.`, true);
      lr = Math.min(lr, 3);
      gra = Math.min(gra, 3);
    }

    // 2. Off-topic / Missing prompt parts (May 2023 TR/TA ceiling rules)
    if (ck.offTopicSeverity === 'full' || (tel.topicOverlapRatio < 0.08 && tel.wordCount >= 35 && ck.offTopicSeverity !== 'none')) {
      tr = capCrit('TR', tr, 2, `${isTask1 ? 'TA' : 'TR'} ≤ 2.0: Bài viết lạc đề hoàn toàn so với đề bài.`, true);
      cc = Math.min(cc, 5);
    } else if (ck.offTopicSeverity === 'partial') {
      tr = capCrit('TR', tr, 5, `${isTask1 ? 'TA' : 'TR'} ≤ 5.0: Bài viết mới chạm một phần nội dung đề bài.`, true);
    }

    if (!isBody && !isTask1 && ck.answersAllPromptParts === false) {
      tr = capCrit('TR', tr, 5, `TR ≤ 5.0: Chưa trả lời đủ mọi vế đề (${tel.promptSpec?.label || 'thiếu ý bắt buộc'}).`, true);
    }
    if (!isBody && !isTask1 && ck.clearPositionThroughout === false) {
      tr = capCrit('TR', tr, 6, 'TR ≤ 6.0: Quan điểm (position) chưa rõ ràng xuyên suốt bài.');
    }
    if (isTask1 && tel.wordCount >= 90 && ck.hasTask1Overview === false) {
      tr = capCrit('TA', tr, 5, 'TA ≤ 5.0: Task 1 Academic bắt buộc có câu/đoạn Overview khái quát xu hướng nổi bật (ví dụ "Overall, ...").', true);
    }

    // 3. Length evidence ceilings (May 2023: insufficient evidence caps TA/TR/LR/GRA)
    if (isBody) {
      if (tel.wordCount < 45) {
        tr = capCrit('TR', tr, 4, `TR ≤ 4.0: Đoạn Body quá ngắn (${tel.wordCount} từ, cần ≥ 85 từ).`, true);
        lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 75) {
        tr = capCrit('TR', tr, 5, `TR ≤ 5.0: Đoạn Body chưa đủ độ sâu (${tel.wordCount} từ, mục tiêu 90–140 từ).`, true);
        lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 85) {
        tr = capCrit('TR', tr, 6, `TR ≤ 6.0: Đoạn Body hơi ngắn (${tel.wordCount}/85+ từ).`, true);
      }
    } else if (isTask1) {
      if (tel.wordCount < 60) {
        tr = capCrit('TA', tr, 3, `TA ≤ 3.0: Bài Task 1 quá ngắn (${tel.wordCount}/150 từ) — không đủ dữ liệu mô tả.`, true);
        cc = Math.min(cc, 4); lr = Math.min(lr, 4); gra = Math.min(gra, 4);
      } else if (tel.wordCount < 105) {
        tr = capCrit('TA', tr, 4, `TA ≤ 4.0: Thiếu độ dài nghiêm trọng (${tel.wordCount}/150 từ).`, true);
        cc = Math.min(cc, 5); lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 135) {
        tr = capCrit('TA', tr, 5, `TA ≤ 5.0: Chưa đạt mốc 150 từ Task 1 (${tel.wordCount} từ).`, true);
        cc = Math.min(cc, 6); lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 148) {
        tr = capCrit('TA', tr, 6, `TA ≤ 6.0: Hơi thiếu ngưỡng 150 từ (${tel.wordCount} từ).`, true);
      }
    } else {
      if (tel.wordCount < 80) {
        tr = capCrit('TR', tr, 3, `TR ≤ 3.0: Bài Essay quá ngắn (${tel.wordCount}/250 từ) — không đủ bằng chứng chấm.`, true);
        cc = Math.min(cc, 4); lr = Math.min(lr, 4); gra = Math.min(gra, 4);
      } else if (tel.wordCount < 150) {
        tr = capCrit('TR', tr, 4, `TR ≤ 4.0: Thiếu độ dài nghiêm trọng (${tel.wordCount}/250 từ).`, true);
        cc = Math.min(cc, 5); lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 215) {
        tr = capCrit('TR', tr, 5, `TR ≤ 5.0: Chưa đạt 250 từ (${tel.wordCount} từ) — giới hạn khả năng phát triển ý.`, true);
        cc = Math.min(cc, 6); lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 245) {
        tr = capCrit('TR', tr, 6, `TR ≤ 6.0: Hơi thiếu ngưỡng 250 từ (${tel.wordCount} từ).`, true);
      }
    }

    // 4. Paragraphing & Cohesion ceilings (Full Essay / Task 1 Report)
    if (!isBody && tel.wordCount >= (isTask1 ? 90 : 120) && tel.paragraphCount < 2) {
      cc = capCrit('CC', cc, 5, `CC ≤ 5.0: Viết thành 1 khối duy nhất, chưa chia đoạn (${isTask1 ? 'Intro / Overview / Body' : 'Intro / Body / Conclusion'}).`, true);
    } else if (!isBody && tel.wordCount >= (isTask1 ? 130 : 180) && tel.paragraphCount < 3) {
      cc = capCrit('CC', cc, 6, `CC ≤ 6.0: Mới có ${tel.paragraphCount} đoạn — bài ${isTask1 ? 'Task 1 chuẩn nên chia 3–4 đoạn (Intro / Overview / Body 1–2)' : 'IELTS Task 2 chuẩn cần 4–5 đoạn rõ ràng'}.`, true);
    }

    if (ck.logicGapsFound === true && tr > 6) {
      tr = capCrit('TR', tr, 6, 'TR ≤ 6.0: Phát hiện bước nhảy logic hoặc luận điểm chưa giải thích cơ chế A → B → C.');
    }

    // 5. Template / Thesaurus stuffing & Informal register ceilings
    if (ck.templateStuffingDetected === true || tel.clicheHits.length >= 2) {
      cc = capCrit('CC', cc, 6, 'CC ≤ 6.0: Dùng cụm khuôn mẫu/template sáo rỗng gượng ép.');
      lr = capCrit('LR', lr, 6, 'LR ≤ 6.0: Cụm từ học thuộc kém tự nhiên.');
    }
    if (ck.informalToneDetected === true || tel.informalCount >= 2) {
      lr = capCrit('LR', lr, 6, 'LR ≤ 6.0: Còn dùng từ văn nói/viết tắt không hợp văn phong học thuật.');
    }
    if (tel.spellingTypos.length >= 3) {
      lr = capCrit('LR', lr, 5, `LR ≤ 5.0: Nhiều lỗi chính tả (${tel.spellingTypos.slice(0, 3).join(', ')}).`);
    } else if (tel.spellingTypos.length >= 1) {
      lr = capCrit('LR', lr, 7, `LR ≤ 7.0: Còn lỗi chính tả (${tel.spellingTypos.join(', ')}).`);
    }

    // 6. Grammatical Range & Accuracy ratio ceilings (combines BOTH code-detected AND AI-detected errors!)
    const aiGraErrs = Array.isArray(grade.errors)
      ? grade.errors.filter((e) => String(e?.category || '').toUpperCase() === 'GRA').length
      : 0;
    const aiLrErrs = Array.isArray(grade.errors)
      ? grade.errors.filter((e) => String(e?.category || '').toUpperCase() === 'LR').length
      : 0;
    const codeGraErrs = (tel.grammarIssues || []).filter((i) => i.category === 'GRA').length;
    const totalGraErrs = Math.max(codeGraErrs, aiGraErrs);
    const totalAllErrs = Math.max(tel.detectedIssueCount, Array.isArray(grade.errors) ? grade.errors.length : 0);
    const derivedEfFromErrs = tel.sentenceCount > 0
      ? Math.max(0, (tel.sentenceCount - Math.min(tel.sentenceCount, totalGraErrs)) / tel.sentenceCount)
      : 0;
    const serverAuditEfr = Number.isFinite(Number(ck.computedErrorFreeRatio))
      ? Number(ck.computedErrorFreeRatio)
      : (Number.isFinite(Number(ck.errorFreeSentenceRatio)) ? Number(ck.errorFreeSentenceRatio) : null);
    const efRatio = serverAuditEfr !== null
      ? Math.min(serverAuditEfr, derivedEfFromErrs + 0.08)
      : derivedEfFromErrs;

    // V2.1 Cambridge-calibrated GRA ceilings (aligned with benchmarked real Cambridge Band 6.5-7.5 scripts)
    if (efRatio < 0.25 || totalGraErrs >= 6 || totalAllErrs >= 9) {
      gra = capCrit('GRA', gra, 5, `GRA ≤ 5.0: Mật độ lỗi ngữ pháp dày (${totalGraErrs} lỗi GRA / ${tel.sentenceCount} câu — dưới 25% câu sạch lỗi).`);
    } else if (efRatio < 0.40 || totalGraErrs >= 4) {
      gra = capCrit('GRA', gra, 6, `GRA ≤ 6.0: Tỷ lệ câu sạch lỗi chưa đạt chuẩn Band 7 (${totalGraErrs} lỗi GRA / ${tel.sentenceCount} câu).`);
    } else if (efRatio < 0.65 || totalGraErrs >= 2) {
      gra = capCrit('GRA', gra, 7, 'GRA ≤ 7.0: Còn lỗi ngữ pháp tồn đọng nên chưa lên được Band 8.');
    }
    if (aiLrErrs >= 3 || (tel.grammarIssues || []).filter((i) => i.category === 'LR').length >= 3) {
      lr = capCrit('LR', lr, 6, 'LR ≤ 6.0: Còn nhiều lỗi chọn từ / giới từ / collocation (≥ 3 lỗi LR).');
    }
    if (tel.complexSentenceCount === 0 && tel.sentenceCount >= 3) {
      gra = capCrit('GRA', gra, 5, 'GRA ≤ 5.0: Toàn bộ là câu đơn, thiếu cấu trúc câu phức.');
    }
    if (isTask1 && ck.task1DataAccurate === false) {
      tr = capCrit('TA', tr, 6, 'TA ≤ 6.0: Có chi tiết mô tả xu hướng / số liệu chưa hoàn toàn chính xác so với biểu đồ.', true);
    }

    // Merge code-detected high-confidence errors that AI might have missed
    const mergedErrors = [...(grade.errors || [])];
    (tel.grammarIssues || []).forEach((gi) => {
      const giKey = String(gi?.original || '').toLowerCase().slice(0, 12);
      const dup = giKey && mergedErrors.some((e) => String(e?.original || e?.quote || '').toLowerCase().includes(giKey));
      if (!dup && mergedErrors.length < 8) mergedErrors.push(gi);
    });

    const overall = roundIeltsBand((tr + cc + lr + gra) / 4);
    const keepCrit = (rawC, label, short, band) => ({
      label,
      short,
      band,
      commentVi: rawC?.commentVi || '',
      blockerVi: rawC?.blockerVi || '',
      goodVi: Array.isArray(rawC?.goodVi) ? rawC.goodVi : [],
      fixVi: Array.isArray(rawC?.fixVi) ? rawC.fixVi : [],
      nextStepVi: rawC?.nextStepVi || '',
      subScores: Array.isArray(rawC?.subScores) ? rawC.subScores : [],
    });

    const critArr = [
      { k: isTask1 ? 'TA' : 'TR', b: tr, bl: c.tr?.blockerVi },
      { k: 'CC', b: cc, bl: c.cc?.blockerVi },
      { k: 'LR', b: lr, bl: c.lr?.blockerVi },
      { k: 'GRA', b: gra, bl: c.gra?.blockerVi },
    ].sort((a, b) => a.b - b.b);
    const nextBandBlockerVi = String(grade.nextBandBlockerVi || '').trim()
      || (caps[0] ? caps[0] : '')
      || (critArr[0]?.bl ? `${critArr[0].k}: ${critArr[0].bl}` : '');

    return {
      skill: 'writing',
      mode: isBody ? 'body' : (isTask1 ? 'task1' : 'essay'),
      overall,
      criteria: {
        tr: keepCrit(c.tr, isTask1 ? 'Task Achievement' : 'Task Response', isTask1 ? 'TA' : 'TR', tr),
        cc: keepCrit(c.cc, 'Coherence & Cohesion', 'CC', cc),
        lr: keepCrit(c.lr, 'Lexical Resource', 'LR', lr),
        gra: keepCrit(c.gra, 'Grammar Range & Accuracy', 'GRA', gra),
      },
      capsApplied: caps,
      errors: mergedErrors,
      upgrades: Array.isArray(grade.upgrades) ? grade.upgrades : [],
      strengths: Array.isArray(grade.strengths) ? grade.strengths : [],
      nextBandBlockerVi,
      topUpgradesVi: grade.topUpgradesVi || [],
      overallCommentVi: grade.overallCommentVi || '',
      calibrationCheck: grade.calibrationCheck || '',
      telemetry: tel,
      checklist: ck,
      evidence: grade.evidence || {},
    };
  }

  function applySpeakingExaminerCaps(grade, tel) {
    const c = grade.criteria;
    const ck = grade.checklist || {};
    let fc = clampIntBand(c.fc?.band);
    let lr = clampIntBand(c.lr?.band);
    let gra = clampIntBand(c.gra?.band);
    let pr = tel.hasAudio
      ? (c.pr?.band != null ? clampIntBand(c.pr.band) : (tel.whisperPronEstBand || 6))
      : null;
    const caps = [];

    const capCrit = (val, limit, reason) => {
      if (val > limit) {
        caps.push(reason);
        return limit;
      }
      return val;
    };

    // 1. Spam / gibberish
    if (tel.isSpam) {
      fc = Math.min(fc, 2); lr = Math.min(lr, 2); gra = Math.min(gra, 2);
      if (pr != null) pr = Math.min(pr, 3);
      caps.push(`Khóa trần ≤ 2.0: ${tel.spamReason}`);
    }

    // 2. Part-specific development & per-question depth ceilings (May 2023 Full-Fit rules)
    const spPart = [1, 2, 3].includes(Number(tel.part)) ? Number(tel.part) : 2;
    const avgPerTurn = Number(tel.avgWordsPerAnsweredTurn || tel.wordCount || 0);
    if (spPart === 1) {
      if (avgPerTurn < 12 || tel.wordCount < 28 || (tel.hasAudio && tel.durationSec < 16)) {
        fc = capCrit(fc, 4, `FC ≤ 4.0: Câu trả lời Part 1 quá ngắn (TB ${avgPerTurn} từ/câu — cần mở rộng 2–3 câu theo khung A.R.E.).`);
        lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (avgPerTurn < 20 || tel.wordCount < 55) {
        fc = capCrit(fc, 5, `FC ≤ 5.0: Câu trả lời Part 1 còn hơi cụt (TB ${avgPerTurn} từ/câu — mục tiêu 25–45 từ/câu).`);
        lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (avgPerTurn < 28) {
        fc = capCrit(fc, 6, `FC ≤ 6.0: Độ mở rộng ý Part 1 ở mức vừa (TB ${avgPerTurn} từ/câu — thêm lý do/ví dụ ngắn để đạt Band 7+).`);
      }
      if (tel.qaCount >= 3 && tel.answeredTurnsCount > 0 && tel.answeredTurnsCount < Math.ceil(tel.qaCount * 0.5)) {
        fc = capCrit(fc, 6, `FC ≤ 6.0: Mới trả lời ${tel.answeredTurnsCount}/${tel.qaCount} câu hỏi — chưa đủ dữ liệu đánh giá Band 7+.`);
      }
    } else if (spPart === 3) {
      if (avgPerTurn < 18 || tel.wordCount < 55 || (tel.hasAudio && tel.durationSec < 30)) {
        fc = capCrit(fc, 4, `FC ≤ 4.0: Bài thảo luận Part 3 quá ngắn (TB ${avgPerTurn} từ/câu — cần phân tích sâu 45–80 từ/câu).`);
        lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (avgPerTurn < 32 || tel.wordCount < 100) {
        fc = capCrit(fc, 5, `FC ≤ 5.0: Bài nói Part 3 chưa đủ chiều sâu phân tích (TB ${avgPerTurn} từ/câu — hãy dùng khung P.E.E.C.).`);
        lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (avgPerTurn < 48 || (tel.hasAudio && tel.durationSec < 85)) {
        fc = capCrit(fc, 6, `FC ≤ 6.0: Part 3 cần mở rộng thêm ví dụ xã hội & góc nhìn tương phản (TB ${avgPerTurn} từ/câu).`);
      }
      // Part 3 official Cambridge rule: purely personal anecdotes instead of abstract societal discussion cap at Band 6
      if (ck.part3AbstractDepth === 'too_personal' || (tel.personalPronounRatio > 0.115 && tel.wordCount >= 60)) {
        const p3Reason = 'FC ≤ 6.0: Part 3 còn thiên về kể chuyện cá nhân ("I/my...") — chuẩn Band 7+ cần phân tích khái quát góc nhìn xã hội.';
        if (fc > 6) fc = capCrit(fc, 6, p3Reason);
        else caps.push(p3Reason);
      }
    } else {
      if (tel.wordCount < 55 || (tel.hasAudio && tel.durationSec < 32)) {
        fc = capCrit(fc, 4, `FC ≤ 4.0: Bài nói Part 2 quá ngắn (${tel.wordCount} từ / ${tel.durationSec}s, mục tiêu 90–120s).`);
        lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 90 || (tel.hasAudio && tel.durationSec < 52)) {
        fc = capCrit(fc, 5, `FC ≤ 5.0: Thời lượng nói chưa đủ dài (${tel.wordCount} từ / ${tel.durationSec}s — Part 2 cần tối thiểu ~1 phút+).`);
        lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 130 || (tel.hasAudio && tel.durationSec < 72)) {
        fc = capCrit(fc, 6, `FC ≤ 6.0: Bài nói hơi ngắn so với chuẩn Part 2 1.5–2 phút (${tel.wordCount} từ / ${tel.durationSec}s).`);
      }
    }

    // 3. Off-topic / Missing Cue Card bullets (Cue Card bullet penalty applies strictly to Part 2)
    if (ck.offTopicSeverity === 'full' || (tel.topicOverlapRatio < 0.08 && tel.wordCount >= 40 && ck.offTopicSeverity !== 'none')) {
      fc = capCrit(fc, 4, `FC ≤ 4.0: Nội dung nói bị lạc đề so với ${spPart === 2 ? 'Cue Card' : `câu hỏi Part ${spPart}`}.`);
    } else if (ck.offTopicSeverity === 'partial') {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Nội dung nói mới bám một phần yêu cầu ${spPart === 2 ? 'Cue Card' : `Part ${spPart}`}.`);
    }
    const bulletsTotal = Number(ck.cueBulletsTotal || tel.cueBulletsTotal || 0);
    const bulletsCov = Number.isFinite(Number(ck.cueBulletsCoveredCount))
      ? Number(ck.cueBulletsCoveredCount)
      : tel.cueBulletsCoveredHeuristic;
    if (spPart === 2 && bulletsTotal >= 3 && bulletsTotal - bulletsCov >= 2) {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Bỏ sót ${bulletsTotal - bulletsCov}/${bulletsTotal} gạch đầu dòng trên Cue Card.`);
    }

    // 4. ETS SpeechRater & May 2023 Fluency Ceilings (MLR + Mid-clause language-search vs content hesitation)
    if (tel.hasAudio && tel.meanLengthOfRun != null) {
      if (tel.meanLengthOfRun < 5.0) {
        fc = capCrit(fc, 5, `FC ≤ 5.0: Chuỗi nói liền mạch ngắn (MLR ${tel.meanLengthOfRun} từ/nhịp) — ngắt quãng thường xuyên.`);
      } else if (tel.meanLengthOfRun < 7.8) {
        fc = capCrit(fc, 6, `FC ≤ 6.0: Nhịp nói liền mạch ở mức trung bình (MLR ${tel.meanLengthOfRun} từ/nhịp; Band 7+ cần ≥ 8–10 từ/nhịp).`);
      }
    }
    if (tel.hasAudio && (tel.pausesPerMin > 6 || tel.midClausePauses >= 5 || tel.functionWordPauses >= 6)) {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Dừng ngập ngừng tìm từ giữa câu quá dày (${tel.midClausePauses} lần >1.2s, ${tel.functionWordPauses || 0} lần khựng sau từ chức năng).`);
    } else if (tel.hasAudio && (tel.pausesPerMin > 3.5 || tel.midClausePauses >= 3 || tel.functionWordPauses >= 3)) {
      fc = capCrit(fc, 6, `FC ≤ 6.0: Còn nhiều khoảng dừng tìm từ giữa câu (${tel.midClausePauses} lần >1.2s, ${tel.functionWordPauses || 0} lần khựng sau từ nối/giới từ).`);
    }
    if (ck.hesitationType === 'frequent_breakdown' || tel.filledPausePct > 8 || tel.totalFillerPct > 12 || ck.heavyHesitationOrRepetition === true) {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Tần suất từ đệm/ngập ngừng tìm ngôn ngữ quá dày (${tel.fillerCount} lần).`);
    } else if (ck.hesitationType === 'language_search') {
      fc = capCrit(fc, 7, 'FC ≤ 7.0: Còn ngập ngừng tìm từ/ngữ pháp (Band 8+ chỉ cho phép dừng tìm ý tưởng).');
    }
    if (tel.hasAudio && (tel.wpm < 80 || tel.wpm > 210)) {
      fc = capCrit(fc, 6, `FC ≤ 6.0: Tốc độ nói chưa tự nhiên (${tel.wpm} WPM; chuẩn tự nhiên ~115–165 WPM).`);
    }

    // 5. NEW — May 2023 Lexical Resource (LR) Deterministic Ceilings (Paraphrase + Collocation + Diversity + Anti-Cliché)
    if (tel.wordCount >= 35 && tel.guiraud < 5.3) {
      lr = capCrit(lr, 5, `LR ≤ 5.0: Vốn từ lặp cao và cơ bản (chỉ số đa dạng Guiraud ${tel.guiraud} < 5.3).`);
    } else if (tel.wordCount >= 50 && tel.guiraud < 6.4) {
      lr = capCrit(lr, 6, `LR ≤ 6.0: Độ đa dạng từ vựng ở mức đủ dùng (Guiraud ${tel.guiraud}; Band 7+ cần từ vựng ít phổ biến & paraphrase linh hoạt).`);
    }
    if (ck.paraphraseSuccess === 'limited') {
      lr = capCrit(lr, 5, 'LR ≤ 5.0: Khả năng diễn đạt lại (paraphrase) còn hạn chế theo tiêu chí Band 5.');
    } else if (ck.paraphraseSuccess === 'mixed') {
      lr = capCrit(lr, 6, 'LR ≤ 6.0: Khả năng paraphrase chưa thật mượt ở mọi ý (chuẩn Band 6).');
    }
    if (ck.collocationPrecision === 'basic_or_forced') {
      lr = capCrit(lr, 6, 'LR ≤ 6.0: Từ vựng còn cơ bản hoặc dùng cụm collocation gượng ép.');
    } else if (ck.collocationPrecision === 'adequate_minor_slips') {
      lr = capCrit(lr, 7, 'LR ≤ 7.0: Có dùng từ ít phổ biến nhưng vẫn còn lỗi chọn từ/collocation nhỏ (chưa đạt Band 8).');
    }
    if (ck.memorizedTemplateDetected === true || (tel.speakingClicheHits && tel.speakingClicheHits.length >= 2)) {
      const clicheLrReason = `LR ≤ 6.0: Nhồi nhét thành ngữ/khuôn mẫu học thuộc thiếu tự nhiên${tel.speakingClicheHits?.length ? ` (${tel.speakingClicheHits.slice(0, 3).join(', ')})` : ''}.`;
      const clicheFcReason = 'FC ≤ 6.0: Có dấu hiệu học thuộc lòng khuôn mẫu.';
      if (lr > 6) lr = capCrit(lr, 6, clicheLrReason);
      else caps.push(clicheLrReason);
      if (fc > 6) fc = capCrit(fc, 6, clicheFcReason);
      else caps.push(clicheFcReason);
    }

    // 6. May 2023 Spoken Grammar Range & Accuracy (GRA) Ceilings (Distinct Families + Calibrated Error Ratio)
    const famCount = Number(tel.distinctGrammarFamilies || 0);
    if (tel.wordCount >= 40 && famCount === 0) {
      gra = capCrit(gra, 5, 'GRA ≤ 5.0: Hầu hết là câu đơn cơ bản, chưa có cấu trúc câu phức nào.');
    } else if (tel.wordCount >= 60 && famCount === 1) {
      gra = capCrit(gra, 6, `GRA ≤ 6.0: Độ đa dạng cấu trúc câu phức còn hẹp (chỉ 1 nhóm cấu trúc; Band 7+ cần ≥ 2–3 nhóm linh hoạt).`);
    } else if (tel.wordCount >= 80 && famCount < 3) {
      gra = capCrit(gra, 7, `GRA ≤ 7.0: Mới dùng ${famCount} nhóm cấu trúc phức (Band 8+ cần độ linh hoạt cấu trúc rộng hơn).`);
    }

    const efRatio = Number.isFinite(Number(ck.errorFreeUtteranceRatio))
      ? Number(ck.errorFreeUtteranceRatio)
      : Math.max(0.2, 1 - tel.detectedIssueCount / Math.max(3, tel.sentenceCount));
    const allowSingleMinorSlipForBand8 = tel.wordCount >= 140 && tel.detectedIssueCount <= 1 && efRatio >= 0.82 && famCount >= 3;
    if (efRatio < 0.35 || tel.detectedIssueCount >= 5) {
      gra = capCrit(gra, 5, 'GRA ≤ 5.0: Nhiều lỗi ngữ pháp văn nói (chia thì / S-V / thiếu "to be" / thiếu số nhiều).');
    } else if (efRatio < 0.58 || tel.detectedIssueCount >= 3 || ck.narrativeTenseConsistent === false) {
      gra = capCrit(gra, 6, 'GRA ≤ 6.0: Còn lỗi chia thì hoặc cấu trúc câu phức chưa chắc chắn.');
    } else if (!allowSingleMinorSlipForBand8 && (efRatio < 0.78 || tel.detectedIssueCount >= 1)) {
      gra = capCrit(gra, 7, 'GRA ≤ 7.0: Còn lỗi ngữ pháp nhỏ khi nói nên chưa đạt tỷ lệ đa số câu sạch lỗi của Band 8.');
    }

    // 6b. Empirical Web Audio DSP gates (calibrated on 16 feedback-trimmed real IELTS Speaking WAV recordings)
    if (tel.hasAudio && tel.acousticPausesPerMin != null && tel.acousticPausesPerMin >= 5.5) {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Sóng âm thực tế có quá nhiều khoảng lặng >1.2s (${tel.acousticPausesPerMin} lần/phút).`);
    } else if (tel.hasAudio && tel.acousticSpeechRatio != null && tel.acousticSpeechRatio > 0 && tel.acousticSpeechRatio < 0.48) {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Tỷ lệ thời gian phát âm liên tục thấp (${Math.round(tel.acousticSpeechRatio * 100)}%).`);
    }
    if (tel.hasAudio && pr != null && tel.pitchVarianceSemitones != null && tel.pitchVarianceSemitones > 0 && tel.pitchVarianceSemitones < 1.35) {
      pr = capCrit(pr, 6, `PR ≤ 6.0: Ngữ điệu đơn điệu/ngang (biến thiên cao độ ${tel.pitchVarianceSemitones} semitones < 1.35).`);
    }

    // 7. Honest Pronunciation bounding:
    //    - When Gemini Native Audio listened directly: use Whisper ONLY as low-intelligibility floor (never pull down fluent Band 7-8!)
    //    - When text-only Whisper (no Native Audio): cap conservatively so Whisper auto-correct never inflates PR to 8.
    const nativeAudioEvaluated = Boolean(ck.nativeAudioEvaluated);
    if (tel.hasAudio && pr != null) {
      if (nativeAudioEvaluated) {
        if (tel.lowConfSegmentRatio != null && tel.lowConfSegmentRatio > 0.35) {
          pr = capCrit(pr, 5, `PR ≤ 5.0: Tỷ lệ đoạn phát âm mờ cao (${Math.round(tel.lowConfSegmentRatio * 100)}%).`);
        } else if (tel.lowConfSegmentRatio != null && tel.lowConfSegmentRatio > 0.22) {
          pr = capCrit(pr, 6, `PR ≤ 6.0: Còn nhiều đoạn phát âm chưa rõ (${Math.round(tel.lowConfSegmentRatio * 100)}%).`);
        }
      } else if (tel.whisperPronEstBand != null) {
        let maxAllowedPr = Math.min(7, tel.whisperPronEstBand + 1);
        if (tel.lowConfSegmentRatio != null && tel.lowConfSegmentRatio > 0.35) maxAllowedPr = Math.min(maxAllowedPr, 5);
        else if (tel.lowConfSegmentRatio != null && tel.lowConfSegmentRatio > 0.18) maxAllowedPr = Math.min(maxAllowedPr, 6);
        const minAllowedPr = Math.max(4, tel.whisperPronEstBand - 1);
        if (pr > maxAllowedPr) {
          caps.push(`PR ≤ ${maxAllowedPr}.0: Chưa gửi audio gốc trực tiếp; độ rõ âm học Whisper (logprob ${tel.whisperAvgLogprob ?? 'N/A'}) giới hạn trần PR.`);
          pr = maxAllowedPr;
        } else if (pr < minAllowedPr) {
          pr = minAllowedPr;
        }
      }
    }

    const mergedErrors = [...(grade.errors || [])];
    (tel.grammarIssues || []).forEach((gi) => {
      const dup = mergedErrors.some((e) => e.original.toLowerCase().includes(gi.original.toLowerCase().slice(0, 12)));
      if (!dup && mergedErrors.length < 8) mergedErrors.push(gi);
    });

    const scoredVals = pr != null ? [fc, lr, gra, pr] : [fc, lr, gra];
    const overall = roundIeltsBand(scoredVals.reduce((a, b) => a + b, 0) / scoredVals.length);

    // Build razor-sharp #1 blocker to next Band if AI didn't supply one
    let nextBandBlockerVi = String(grade.nextBandBlockerVi || '').trim();
    if (!nextBandBlockerVi) {
      const pairs = [
        { k: 'FC', v: fc, msg: 'Mở rộng câu trả lời sâu hơn, giảm dừng tìm từ giữa câu và dùng cụm chuyển ý văn nói tự nhiên.' },
        { k: 'LR', v: lr, msg: 'Tăng cường collocation tự nhiên & kỹ năng paraphrase thay vì lặp lại từ phổ thông.' },
        { k: 'GRA', v: gra, msg: 'Đa dạng hóa câu phức (mệnh đề quan hệ, câu điều kiện, nhượng bộ) và sửa dứt điểm lỗi chia thì/số nhiều.' },
      ];
      if (pr != null) pairs.push({ k: 'PR', v: pr, msg: 'Luyện phát âm rõ phụ âm cuối, nối âm và giữ nhịp nói đều 120–155 WPM.' });
      pairs.sort((a, b) => a.v - b.v);
      nextBandBlockerVi = `Tiêu chí kéo điểm nhất là ${pairs[0].k} (${pairs[0].v}.0): ${pairs[0].msg}`;
    }

    return {
      skill: 'speaking',
      overall,
      criteria: {
        fc: { label: 'Fluency & Coherence', short: 'FC', band: fc, commentVi: c.fc?.commentVi || '', blockerVi: c.fc?.blockerVi || '', goodVi: Array.isArray(c.fc?.goodVi) ? c.fc.goodVi : [], fixVi: Array.isArray(c.fc?.fixVi) ? c.fc.fixVi : [], nextStepVi: c.fc?.nextStepVi || '', subScores: Array.isArray(c.fc?.subScores) ? c.fc.subScores : [] },
        lr: { label: 'Lexical Resource', short: 'LR', band: lr, commentVi: c.lr?.commentVi || '', blockerVi: c.lr?.blockerVi || '', goodVi: Array.isArray(c.lr?.goodVi) ? c.lr.goodVi : [], fixVi: Array.isArray(c.lr?.fixVi) ? c.lr.fixVi : [], nextStepVi: c.lr?.nextStepVi || '', subScores: Array.isArray(c.lr?.subScores) ? c.lr.subScores : [] },
        gra: { label: 'Grammar Range & Accuracy', short: 'GRA', band: gra, commentVi: c.gra?.commentVi || '', blockerVi: c.gra?.blockerVi || '', goodVi: Array.isArray(c.gra?.goodVi) ? c.gra.goodVi : [], fixVi: Array.isArray(c.gra?.fixVi) ? c.gra.fixVi : [], nextStepVi: c.gra?.nextStepVi || '', subScores: Array.isArray(c.gra?.subScores) ? c.gra.subScores : [] },
        pr: {
          label: tel.hasAudio ? 'Pronunciation (Acoustic)' : 'Pronunciation (Chưa ghi âm)',
          short: 'PR',
          band: pr,
          commentVi: c.pr?.commentVi || (tel.hasAudio
            ? 'Ước lượng độ rõ phát âm dựa trên độ tin cậy âm học Whisper & nhịp nói (không trừ điểm giọng địa phương nếu rõ ràng).'
            : 'Bạn dùng chế độ Gõ chữ nên hệ thống không chấm khống Pronunciation — hãy dùng Mic ghi âm để chấm đủ 4 tiêu chí.'),
          blockerVi: c.pr?.blockerVi || '',
          goodVi: Array.isArray(c.pr?.goodVi) ? c.pr.goodVi : [],
          fixVi: Array.isArray(c.pr?.fixVi) ? c.pr.fixVi : [],
          nextStepVi: c.pr?.nextStepVi || '',
          subScores: Array.isArray(c.pr?.subScores) ? c.pr.subScores : [],
        },
      },
      capsApplied: caps,
      errors: mergedErrors,
      upgrades: Array.isArray(grade.upgrades) ? grade.upgrades : [],
      strengths: Array.isArray(grade.strengths) ? grade.strengths : [],
      nextBandBlockerVi,
      topUpgradesVi: grade.topUpgradesVi || [],
      overallCommentVi: grade.overallCommentVi || '',
      calibrationCheck: grade.calibrationCheck || '',
      telemetry: tel,
      checklist: ck,
      evidence: grade.evidence || {},
    };
  }

  /* =========================================================================
     3. CALIBRATED OFFLINE FALLBACK ENGINE (STRICT CAMBRIDGE SCALE)
     ========================================================================= */

  function gradeWritingLocal(payload, tel) {
    const isBody = tel.mode === 'body';
    const isTask1 = tel.mode === 'task1';
    const rawLower = String(payload?.text || '').toLowerCase();
    const hasTask1Overview = /\b(overall|in general|generally speaking|in summary|to summarise|to summarize|it is clear that|it can be seen that|notably|broadly speaking)\b/.test(rawLower);
    const hasDataFigures = /\d+(?:\.\d+)?\s*%|\$\s*\d|\b\d{4}\b|\b(?:two|three|four|five|six|third|quarter|half|double|triple)\b/.test(rawLower);

    // Base Task Response / Task Achievement
    let tr = 6;
    if (tel.isSpam) tr = 2;
    else if (tel.topicOverlapRatio < 0.08) tr = 2;
    else if (isBody) {
      if (tel.wordCount >= 105 && tel.topicOverlapRatio >= 0.25 && tel.complexSentenceCount >= 2) tr = 7;
      else if (tel.wordCount >= 85 && tel.topicOverlapRatio >= 0.2) tr = 6;
      else tr = 5;
      if (tel.vocabHits != null && tel.vocabHits >= 3 && tel.grammarHits >= 2 && tel.wordCount >= 100 && tel.detectedIssueCount === 0) tr = Math.min(8, tr + 1);
    } else if (isTask1) {
      if (tel.wordCount >= 150 && tel.paragraphCount >= 3 && hasTask1Overview && hasDataFigures && tel.topicOverlapRatio >= 0.28) tr = 7;
      else if (tel.wordCount >= 135 && tel.paragraphCount >= 3 && hasTask1Overview) tr = 6;
      else if (tel.wordCount >= 105) tr = 5;
      else tr = 4;
    } else {
      if (tel.wordCount >= 250 && tel.paragraphCount >= 4 && tel.topicOverlapRatio >= 0.4 && tel.sentenceCount >= 10) tr = 7;
      else if (tel.wordCount >= 220 && tel.paragraphCount >= 3 && tel.topicOverlapRatio >= 0.25) tr = 6;
      else if (tel.wordCount >= 160) tr = 5;
      else tr = 4;
    }

    // Base Coherence & Cohesion
    let cc = 6;
    if (tel.isSpam) cc = 2;
    else if (!isBody && tel.paragraphCount < 2) cc = 5;
    else if (tel.academicLinkerCount >= 3 && tel.mechanicalLinkerCount <= 2 && (isBody || tel.paragraphCount >= (isTask1 ? 3 : 4))) cc = 7;
    else if (tel.academicLinkerCount >= 1 && (isBody || tel.paragraphCount >= 3)) cc = 6;
    else cc = 5;

    // Base Lexical Resource
    let lr = 6;
    if (tel.isSpam) lr = 2;
    else if (tel.guiraud >= 9.0 && tel.uniqueLongWords >= (isBody ? 10 : (isTask1 ? 14 : 24)) && tel.spellingTypos.length === 0 && tel.informalCount === 0 && tel.clicheHits.length === 0) lr = 8;
    else if (tel.guiraud >= 7.6 && tel.uniqueLongWords >= (isBody ? 7 : (isTask1 ? 10 : 16)) && tel.spellingTypos.length <= 1 && tel.informalCount === 0) lr = 7;
    else if (tel.guiraud >= 6.2 && tel.uniqueLongWords >= (isBody ? 4 : 7)) lr = 6;
    else lr = 5;

    // Base Grammar Range & Accuracy
    let gra = 6;
    if (tel.isSpam) gra = 2;
    else if (tel.complexSentenceRatio >= 0.5 && tel.detectedIssueCount === 0 && tel.avgSentenceLen >= 16) gra = 8;
    else if (tel.complexSentenceRatio >= 0.35 && tel.detectedIssueCount <= 1 && tel.avgSentenceLen >= 13) gra = 7;
    else if (tel.complexSentenceCount >= 1 && tel.detectedIssueCount <= 3) gra = 6;
    else gra = 5;

    const upgrades = [];
    if (isTask1 && !hasTask1Overview) upgrades.push('Bổ sung đoạn Overview (bắt đầu bằng "Overall, ...") khái quát 2 xu hướng/đặc điểm nổi bật nhất mà không đưa số liệu chi tiết.');
    if (isTask1 && tel.wordCount < 150) upgrades.push(`Bổ sung thêm câu so sánh số liệu nổi bật để đạt tối thiểu 150 từ Task 1 (hiện tại ${tel.wordCount} từ).`);
    if (!isBody && !isTask1 && tel.wordCount < 250) upgrades.push(`Mở rộng thêm ý giải thích nhân quả A → B → C để đạt tối thiểu 250 từ (hiện tại ${tel.wordCount} từ).`);
    if (!isBody && !isTask1 && tel.paragraphCount < 4) upgrades.push('Chia bố cục rõ 4 đoạn (Introduction – Body 1 – Body 2 – Conclusion), mỗi đoạn Body chỉ tập trung 1 luận điểm trung tâm.');
    if (isTask1 && tel.paragraphCount < 3) upgrades.push('Chia bài Task 1 thành 4 đoạn chuẩn Cambridge: Introduction (paraphrase đề) – Overview – Body 1 – Body 2.');
    if (tel.detectedIssueCount > 0) upgrades.push(`Rà sửa ${tel.detectedIssueCount} lỗi ngữ pháp/chính tả đã đánh dấu phía dưới để tăng tỷ lệ câu không lỗi lên mức Band 7+.`);
    if (tel.complexSentenceRatio < 0.35) upgrades.push('Tăng cường câu phức (mệnh đề quan hệ which/who, cụm phân từ V-ing/V-ed, câu so sánh whereas/while).');
    if (tel.clicheHits.length > 0) upgrades.push('Loại bỏ các cụm template sáo rỗng và thay bằng cụm học thuật gắn trực tiếp với đề bài.');
    if (upgrades.length < 2) upgrades.push(isTask1 ? 'Bổ sung các cấu trúc so sánh trực tiếp (whereas, in contrast, by a wide margin) để đẩy TA & LR lên Band 7.5–8.0.' : 'Kiểm tra lại độ sắc nét của collocation và bổ sung 1 câu phản biện nhẹ (concession) để đẩy TR & LR lên Band 7.5–8.0.');

    const rawGrade = {
      checklist: {
        offTopicSeverity: tel.topicOverlapRatio < 0.12 ? 'full' : (tel.topicOverlapRatio < 0.22 ? 'partial' : 'none'),
        answersAllPromptParts: tel.topicOverlapRatio >= 0.25 && (isBody || tel.paragraphCount >= 3),
        clearPositionThroughout: tel.wordCount >= (isBody ? 70 : (isTask1 ? 120 : 180)),
        hasTask1Overview,
        eachParagraphClearTopic: isBody || tel.paragraphCount >= (isTask1 ? 3 : 4),
        logicGapsFound: !isTask1 && tel.academicLinkerCount < 2 && tel.wordCount >= 100,
        templateStuffingDetected: tel.clicheHits.length >= 2,
        mechanicalLinkersHeavy: tel.mechanicalLinkerCount >= 4,
        informalToneDetected: tel.informalCount >= 1,
        errorFreeSentenceRatio: tel.estimatedErrorFreeRatio,
      },
      criteria: {
        tr: {
          band: tr,
          commentVi: `Bài viết đạt ${tel.wordCount} từ, độ bám từ khóa chủ đề ${Math.round(tel.topicOverlapRatio * 100)}%. ${tel.wordCount < (isBody ? 85 : (isTask1 ? 150 : 250)) ? `Độ dài chưa đạt mốc chuẩn (${isBody ? '85' : (isTask1 ? '150' : '250')} từ) để mở rộng ý theo chuẩn Band 7.` : (isTask1 ? 'Đạt chuẩn độ dài 150+ từ và có bố cục báo cáo; cần đảm bảo Overview & số liệu chính xác tuyệt đối với biểu đồ.' : 'Có triển khai nội dung bám đề; hãy đào sâu thêm cơ chế nguyên nhân – hệ quả để bứt Band.')}`,
        },
        cc: {
          band: cc,
          commentVi: isBody
            ? `Đoạn văn có ${tel.sentenceCount} câu (trung bình ${tel.avgSentenceLen} từ/câu), sử dụng ${tel.academicLinkerCount} dấu hiệu liên kết học thuật.`
            : `Bài chia thành ${tel.paragraphCount} đoạn (${tel.sentenceCount} câu), dùng ${tel.academicLinkerCount} từ nối/quy chiếu học thuật${tel.mechanicalLinkerCount >= 3 ? ' (lưu ý tránh lạm dụng từ nối máy móc)' : ''}.`,
        },
        lr: {
          band: lr,
          commentVi: `Ghi nhận ${tel.uniqueWords} từ khác nhau (${tel.uniqueLongWords} từ học thuật dài ≥7 ký tự)${tel.spellingTypos.length ? `, phát hiện ${tel.spellingTypos.length} lỗi chính tả` : ', chưa phát hiện lỗi chính tả phổ biến'}.`,
        },
        gra: {
          band: gra,
          commentVi: `Có ${tel.complexSentenceCount}/${tel.sentenceCount} câu mang cấu trúc phức (${Math.round(tel.complexSentenceRatio * 100)}%), phát hiện ${tel.detectedIssueCount} điểm lỗi ngữ pháp/dấu câu cần sửa.`,
        },
      },
      errors: tel.grammarIssues.slice(0, 6),
      topUpgradesVi: upgrades.slice(0, 3),
      overallCommentVi: 'Đang chấm bằng Bộ kiểm định IELTS cục bộ (chuẩn Cambridge + khóa trần tự động). Nộp bài khi có kết nối AI server để nhận phân tích sâu ý tưởng từng câu.',
    };

    const capped = applyWritingExaminerCaps(rawGrade, tel, payload);
    capped.engine = 'local-ielts-calibrated';
    return capped;
  }

  function gradeSpeakingLocal(payload, tel) {
    const spPart = [1, 2, 3].includes(Number(tel.part)) ? Number(tel.part) : 2;
    const avgPerTurn = Number(tel.avgWordsPerAnsweredTurn || tel.wordCount || 0);
    const famCount = Number(tel.distinctGrammarFamilies || 0);

    let fc = 6;
    if (tel.isSpam) fc = 2;
    else if (spPart === 1) {
      if (avgPerTurn >= 42 && tel.wordCount >= 145 && tel.pausesPerMin <= 1.5 && tel.totalFillerPct <= 4 && tel.spokenMarkerCount >= 3 && (!tel.hasAudio || tel.meanLengthOfRun == null || tel.meanLengthOfRun >= 9.5)) fc = 8;
      else if (avgPerTurn >= 28 && tel.wordCount >= 105 && tel.pausesPerMin <= 2.5 && tel.totalFillerPct <= 6 && tel.spokenMarkerCount >= 2) fc = 7;
      else if (avgPerTurn >= 20 && tel.wordCount >= 65 && tel.totalFillerPct <= 9) fc = 6;
      else if (tel.wordCount >= 35) fc = 5;
      else fc = 4;
    } else if (spPart === 3) {
      if (avgPerTurn >= 68 && tel.wordCount >= 220 && tel.pausesPerMin <= 1.5 && tel.totalFillerPct <= 4 && tel.spokenMarkerCount >= 3 && famCount >= 3 && tel.personalPronounRatio <= 0.11) fc = 8;
      else if (avgPerTurn >= 48 && tel.wordCount >= 170 && tel.pausesPerMin <= 2.5 && tel.totalFillerPct <= 6 && tel.spokenMarkerCount >= 2 && famCount >= 2) fc = 7;
      else if (avgPerTurn >= 32 && tel.wordCount >= 105 && tel.totalFillerPct <= 9) fc = 6;
      else if (tel.wordCount >= 60) fc = 5;
      else fc = 4;
    } else {
      if (tel.wordCount >= 210 && (!tel.hasAudio || tel.durationSec >= 95) && tel.pausesPerMin <= 1.5 && tel.totalFillerPct <= 4 && tel.spokenMarkerCount >= 3 && (!tel.hasAudio || tel.meanLengthOfRun == null || tel.meanLengthOfRun >= 10)) fc = 8;
      else if (tel.wordCount >= 155 && (!tel.hasAudio || tel.durationSec >= 80) && tel.pausesPerMin <= 2.5 && tel.totalFillerPct <= 6 && tel.spokenMarkerCount >= 2) fc = 7;
      else if (tel.wordCount >= 105 && (!tel.hasAudio || tel.durationSec >= 60) && tel.totalFillerPct <= 9) fc = 6;
      else if (tel.wordCount >= 60) fc = 5;
      else fc = 4;
    }

    let lr = 6;
    if (tel.isSpam) lr = 2;
    else if (tel.guiraud >= (spPart === 1 ? 8.3 : 8.8) && tel.spokenMarkerCount >= 3 && (tel.speakingClicheHits || []).length === 0 && tel.detectedIssueCount <= 1) lr = 8;
    else if (tel.guiraud >= (spPart === 1 ? 7.2 : 7.6) && tel.spokenMarkerCount >= 2 && (tel.speakingClicheHits || []).length <= 1) lr = 7;
    else if (tel.guiraud >= 5.8) lr = 6;
    else lr = 5;

    let gra = 6;
    if (tel.isSpam) gra = 2;
    else if (famCount >= 3 && tel.complexClauseCount >= (spPart === 1 ? 4 : 5) && (tel.detectedIssueCount === 0 || (tel.wordCount >= 140 && tel.detectedIssueCount === 1))) gra = 8;
    else if (famCount >= 2 && tel.complexClauseCount >= (spPart === 1 ? 3 : 4) && tel.detectedIssueCount <= 1) gra = 7;
    else if (famCount >= 1 && tel.detectedIssueCount <= 3) gra = 6;
    else gra = 5;

    const pr = tel.hasAudio ? (tel.whisperPronEstBand || 6) : null;

    const upgrades = [];
    if (spPart === 1 && avgPerTurn < 28) upgrades.push(`Mở rộng mỗi câu Part 1 lên 2–3 câu tự nhiên (20–35s/câu) theo khung A.R.E.: Trả lời trực tiếp → Lý do → Ví dụ ngắn (hiện TB ${avgPerTurn} từ/câu).`);
    if (spPart === 3 && avgPerTurn < 48) upgrades.push(`Phát triển câu trả lời Part 3 sâu hơn (40–65s/câu) theo khung P.E.E.C.: Luận điểm → Giải thích → Ví dụ xã hội → Góc nhìn tương phản (hiện TB ${avgPerTurn} từ/câu).`);
    if (spPart === 3 && tel.personalPronounRatio > 0.115) upgrades.push('Giảm góc nhìn cá nhân ("I / my") trong Part 3 — chuyển sang thảo luận khái quát xã hội ("many young professionals", "from a broader perspective").');
    if (spPart === 2 && (tel.wordCount < 140 || tel.durationSec < 85)) upgrades.push(`Kéo dài bài nói Part 2 lên 1 phút 30 – 2 phút (~160–240 từ) bằng cách kể rõ diễn biến & cảm xúc (hiện tại ${tel.wordCount} từ / ${tel.durationSec}s).`);
    if (spPart === 2 && tel.missedBullets.length > 0) upgrades.push(`Chú ý trả lời đủ các ý trên Cue Card còn thiếu: "${tel.missedBullets[0]}".`);
    if (tel.silentPausesOver1_2s >= 3 || tel.fillerCount >= 5) upgrades.push('Giảm ngập ngừng/từ đệm bằng cách dùng cụm chuyển ý văn nói tự nhiên (To be honest, Having said that, What stands out is...).');
    if ((tel.speakingClicheHits || []).length >= 2) upgrades.push('Tránh lạm dụng thành ngữ học thuộc sáo rỗng; hãy dùng collocation tự nhiên sát ngữ cảnh.');
    if (tel.detectedIssueCount > 0) upgrades.push(spPart === 3 ? 'Tăng cường câu điều kiện, câu nhượng bộ (While / Whereas) và kiểm tra hòa hợp chủ-vị khi phân tích.' : 'Chú ý chia thì nhất quán, động từ "to be" trước tính từ và tránh lỗi kép "because ... so ...".');
    if (!tel.hasAudio) upgrades.push('Lần sau hãy dùng Micro ghi âm thật để hệ thống đo khoảng dừng, chuỗi nói (MLR) và chấm đủ tiêu chí Pronunciation.');

    const hesitationType = (tel.filledPausePct > 8 || tel.midClausePauses >= 5 || tel.stutterCount >= 4)
      ? 'frequent_breakdown'
      : (tel.midClausePauses >= 2 || tel.totalFillerPct > 6)
        ? 'language_search'
        : 'content_related';
    const paraphraseSuccess = tel.guiraud >= 7.6 ? 'effective' : (tel.guiraud >= 6.0 ? 'mixed' : 'limited');
    const collocationPrecision = ((tel.speakingClicheHits || []).length >= 2 || tel.guiraud < 6.2)
      ? 'basic_or_forced'
      : (tel.guiraud >= 8.3 && tel.detectedIssueCount <= 1 ? 'natural_idiomatic' : 'adequate_minor_slips');
    const part3AbstractDepth = spPart !== 3
      ? 'not_applicable'
      : (tel.personalPronounRatio > 0.115 ? 'too_personal' : (avgPerTurn >= 48 && famCount >= 2 ? 'abstract_societal' : 'mixed'));

    const rawGrade = {
      checklist: {
        offTopicSeverity: tel.topicOverlapRatio < 0.08 ? 'full' : (tel.topicOverlapRatio < 0.16 ? 'partial' : 'none'),
        cueBulletsCoveredCount: tel.cueBulletsCoveredHeuristic,
        cueBulletsTotal: spPart === 2 ? tel.cueBulletsTotal : 0,
        sustainsLongTurn: spPart === 1 ? avgPerTurn >= 25 : (spPart === 3 ? avgPerTurn >= 45 : (tel.wordCount >= 130 && tel.durationSec >= 75)),
        hesitationType,
        heavyHesitationOrRepetition: tel.filledPausePct > 8 || tel.stutterCount >= 4,
        usesNaturalSpokenMarkers: tel.spokenMarkerCount >= 2,
        usesIdiomaticOrLessCommonLexis: tel.guiraud >= 7.2,
        paraphraseSuccess,
        collocationPrecision,
        memorizedTemplateDetected: (tel.speakingClicheHits || []).length >= 2,
        part3AbstractDepth,
        narrativeTenseConsistent: tel.detectedIssueCount <= 2,
        errorFreeUtteranceRatio: +Math.max(0.2, 1 - tel.detectedIssueCount / Math.max(3, tel.sentenceCount)).toFixed(2),
      },
      criteria: {
        fc: {
          band: fc,
          commentVi: spPart === 2
            ? `Thời lượng ${tel.durationSec}s (${tel.wordCount} từ, tốc độ ${tel.wpm} WPM${tel.meanLengthOfRun != null ? `, MLR ${tel.meanLengthOfRun} từ/nhịp` : ''}), ${tel.fillerCount} từ đệm${tel.hasAudio && tel.silentPausesOver1_2s ? `, ${tel.silentPausesOver1_2s} khoảng dừng >1.2s` : ''}. Phủ ước tính ${tel.cueBulletsCoveredHeuristic}/${tel.cueBulletsTotal || 4} ý Cue Card.`
            : `Tổng thời lượng Part ${spPart} đạt ${tel.durationSec}s (${tel.wordCount} từ, TB ${avgPerTurn} từ/câu qua ${tel.answeredTurnsCount || tel.qaCount || 4} câu hỏi, tốc độ ${tel.wpm} WPM), ${tel.fillerCount} từ đệm.`,
        },
        lr: {
          band: lr,
          commentVi: `Độ đa dạng từ vựng Guiraud ${tel.guiraud} (${tel.uniqueWords} từ khác nhau), dùng ${tel.spokenMarkerCount} cụm dẫn chuyện văn nói tự nhiên${(tel.speakingClicheHits || []).length ? `, phát hiện ${tel.speakingClicheHits.length} cụm sáo rỗng` : ''}.`,
        },
        gra: {
          band: gra,
          commentVi: `Ghi nhận ${famCount}/6 nhóm cấu trúc phức (${tel.complexClauseCount} câu có mệnh đề phức); phát hiện ${tel.detectedIssueCount} lỗi ngữ pháp văn nói cần chú ý.`,
        },
        pr: {
          band: pr,
          commentVi: tel.hasAudio
            ? `Độ rõ nhận diện âm học Whisper ${tel.whisperAvgLogprob != null ? `(logprob ${tel.whisperAvgLogprob})` : 'ổn định'}, tốc độ phát âm ~${tel.articulationRateWpm} WPM.`
            : 'Chế độ Gõ chữ dự phòng — chưa có file ghi âm nên không chấm khống Pronunciation.',
        },
      },
      errors: tel.grammarIssues.slice(0, 6),
      topUpgradesVi: upgrades.slice(0, 3),
      overallCommentVi: `Kết quả ước lượng từ Bộ chấm Speaking Part ${spPart} cục bộ chuẩn Cambridge May 2023 (kèm khóa trần 4 tiêu chí & phân tích nhịp nói ETS).`,
    };

    const capped = applySpeakingExaminerCaps(rawGrade, tel);
    capped.engine = 'local-ielts-calibrated';
    return capped;
  }

  /* =========================================================================
     4. NETWORK ORCHESTRATION (/api/grade-ielts -> Local Gemini -> Offline)
     ========================================================================= */

  function getGradeApiUrl() {
    if (global.SpeechSTT?.getApiUrl) return global.SpeechSTT.getApiUrl('/api/grade-ielts');
    try {
      const host = String(global.location?.hostname || '');
      if (host.includes('pages.dev')) return '/api/grade-ielts';
      if (host === 'localhost' || host === '127.0.0.1') return `${PROD_API_ORIGIN}/api/grade-ielts`;
    } catch (_) {}
    return `${PROD_API_ORIGIN}/api/grade-ielts`;
  }

  function getActiveClassId() {
    try {
      const cid = global.AccessPolicy?.getClassId?.()
        || global.AccessPolicy?.getActivePolicy?.()?.classId
        || global.__VOCAB_BRIDGE__?.getCurrentUser?.()?.classId
        || document.documentElement?.getAttribute?.('data-class-id')
        || '';
      return String(cid).trim().toLowerCase();
    } catch (_) {
      return '';
    }
  }

  async function callServerGradeApi(body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 34000);
    const enrichedBody = { ...(body || {}), classId: body?.classId || getActiveClassId() };
    try {
      const res = await fetch(getGradeApiUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enrichedBody),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.grade) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function gradeWriting(payload = {}) {
    const tel = analyzeWritingTelemetry(payload.text || '', payload.prompt || '', {
      mode: payload.mode || 'essay',
      essayType: payload.essayType || '',
      curriculumKeywords: payload.curriculumKeywords || '',
      targetVocab: payload.targetVocab || null,
      targetGrammar: payload.targetGrammar || null,
    });

    // Instant anti-spam / under-20-words guard (no wasted API call)
    if (tel.isSpam || tel.wordCount < 20) {
      return gradeWritingLocal(payload, tel);
    }

    if (!payload.offlineOnly) {
      try {
        const apiRes = await callServerGradeApi({
          skill: 'writing',
          mode: tel.mode,
          essayType: payload.essayType || '',
          bodyFocusVi: payload.bodyFocusVi || '',
          prompt: payload.prompt || '',
          imageUrl: payload.imageUrl || '',
          imageBase64: payload.imageBase64 || '',
          imageMime: payload.imageMime || '',
          curriculumContext: payload.curriculumContext || '',
          text: payload.text || '',
          telemetry: {
            wordCount: tel.wordCount,
            paragraphCount: tel.paragraphCount,
            sentenceCount: tel.sentenceCount,
            avgSentenceLen: tel.avgSentenceLen,
            ttr: tel.ttr,
            guiraud: tel.guiraud,
            promptCopyRatio: tel.promptCopyRatio,
            topicOverlapRatio: tel.topicOverlapRatio,
            clicheHits: tel.clicheHits,
            spellingTypos: tel.spellingTypos,
            complexSentenceRatio: tel.complexSentenceRatio,
            detectedIssueCount: tel.detectedIssueCount,
            promptSpec: tel.promptSpec,
          },
        });
        const finalReport = applyWritingExaminerCaps(apiRes.grade, tel, payload);
        finalReport.engine = apiRes.engine || 'ai-examiner';
        finalReport.dualJudge = Boolean(apiRes.dualJudge);
        finalReport.adjudicated = Boolean(apiRes.adjudicated);
        finalReport.vision = Boolean(apiRes.vision);
        finalReport.languageTool = apiRes.languageTool || null;
        finalReport.keyPool = apiRes.keyPool || '';
        finalReport.latencyMs = apiRes.latencyMs || 0;
        finalReport._regradeContext = {
          skill: 'writing',
          mode: payload.mode || finalReport.mode || 'essay',
          prompt: payload.prompt || '',
          imageUrl: payload.imageUrl || '',
          taskTitle: payload.taskTitle || '',
          curriculumContext: payload.curriculumContext || '',
        };
        return finalReport;
      } catch (err) {
        console.warn('[IeltsGrader] Writing AI API fallback to calibrated local engine:', err?.message || err);
      }
    }

    return gradeWritingLocal(payload, tel);
  }

  async function gradeSpeaking(payload = {}) {
    const spPart = [1, 2, 3].includes(Number(payload.part)) ? Number(payload.part) : 2;
    const audioSource = payload.audioBlob || payload.audioUrl || payload.acoustic?.audioUrl || null;
    let dspMetrics = payload.acoustic?.dsp || null;
    let encodedAudio = null;

    if (audioSource && global.SpeakingProsodyDSP) {
      if (typeof global.SpeakingProsodyDSP.analyzeAndEncodeForExaminer === 'function') {
        const res = await global.SpeakingProsodyDSP.analyzeAndEncodeForExaminer(audioSource, {
          encodeAudio: !payload.offlineOnly,
        });
        dspMetrics = dspMetrics || res.dsp || null;
        encodedAudio = res.encoded || null;
      } else {
        const [dspRes, encRes] = await Promise.all([
          dspMetrics ? Promise.resolve(dspMetrics) : global.SpeakingProsodyDSP.analyzeAudioProsody(audioSource),
          !payload.offlineOnly ? global.SpeakingProsodyDSP.encodeAudioForGemini(audioSource) : Promise.resolve(null),
        ]);
        dspMetrics = dspRes || null;
        encodedAudio = encRes || null;
      }
    }

    const enrichedAcoustic = {
      ...(payload.acoustic || {}),
      hasAudio: Boolean(payload.acoustic?.hasAudio || audioSource),
      dsp: dspMetrics,
      responseLatencySec: payload.responseLatencySec ?? payload.acoustic?.responseLatencySec ?? null,
    };

    const tel = analyzeSpeakingTelemetry(
      payload.text || '',
      enrichedAcoustic,
      {
        part: spPart,
        qaTurns: payload.qaTurns || [],
        title: payload.cueTitle || '',
        bullets: payload.cueBullets || [],
        curriculumKeywords: payload.curriculumKeywords || '',
      }
    );

    if (tel.isSpam || tel.wordCount < 18) {
      return gradeSpeakingLocal(payload, tel);
    }

    if (!payload.offlineOnly) {
      try {
        const apiRes = await callServerGradeApi({
          skill: 'speaking',
          part: spPart,
          qaTurns: Array.isArray(payload.qaTurns) ? payload.qaTurns.slice(0, 6) : [],
          cueTitle: payload.cueTitle || '',
          cueBullets: payload.cueBullets || [],
          curriculumContext: payload.curriculumContext || '',
          text: payload.text || '',
          audioBase64: encodedAudio?.audioBase64 || '',
          audioMime: encodedAudio?.audioMime || '',
          enableDeepPronunciation: Boolean(payload.enableDeepPronunciation),
          telemetry: {
            part: spPart,
            qaCount: tel.qaCount,
            answeredTurnsCount: tel.answeredTurnsCount,
            avgWordsPerAnsweredTurn: tel.avgWordsPerAnsweredTurn,
            wordCount: tel.wordCount,
            durationSec: tel.durationSec,
            hasAudio: tel.hasAudio,
            wpm: tel.wpm,
            articulationRateWpm: tel.articulationRateWpm,
            meanLengthOfRun: tel.meanLengthOfRun,
            silentPausesOver1_2s: tel.silentPausesOver1_2s,
            shortHesitationPauses: tel.shortHesitationPauses,
            midClausePauses: tel.midClausePauses,
            functionWordPauses: tel.functionWordPauses,
            pausesPerMin: tel.pausesPerMin,
            rateStabilityScore: tel.rateStabilityScore,
            longestPauseSec: tel.longestPauseSec,
            whisperAvgLogprob: tel.whisperAvgLogprob,
            lowConfSegmentRatio: tel.lowConfSegmentRatio,
            whisperPronEstBand: tel.whisperPronEstBand,
            pitchVarianceSemitones: tel.pitchVarianceSemitones,
            pitchRangeSemitones: tel.pitchRangeSemitones,
            acousticSpeechRatio: tel.acousticSpeechRatio,
            trueAcousticPausesOver0_4s: tel.trueAcousticPausesOver0_4s,
            trueAcousticPausesOver1_2s: tel.trueAcousticPausesOver1_2s,
            acousticPausesPerMin: tel.acousticPausesPerMin,
            energyStressContrastDb: tel.energyStressContrastDb,
            rhythmContrastScore: tel.rhythmContrastScore,
            responseLatencySec: tel.responseLatencySec,
            filledPauses: tel.filledPauses,
            fillerCount: tel.fillerCount,
            totalFillerPct: tel.totalFillerPct,
            stutterCount: tel.stutterCount,
            falseStartCount: tel.falseStartCount,
            fluencyBreakdownIndex: tel.fluencyBreakdownIndex,
            spokenMarkerCount: tel.spokenMarkerCount,
            speakingClicheHits: tel.speakingClicheHits,
            personalPronounRatio: tel.personalPronounRatio,
            guiraud: tel.guiraud,
            complexClauseCount: tel.complexClauseCount,
            distinctGrammarFamilies: tel.distinctGrammarFamilies,
            detectedIssueCount: tel.detectedIssueCount,
            topicOverlapRatio: tel.topicOverlapRatio,
          },
        });
        const finalReport = applySpeakingExaminerCaps(apiRes.grade, tel);
        finalReport.engine = apiRes.engine || 'ai-examiner';
        finalReport.nativeAudio = Boolean(apiRes.nativeAudio);
        finalReport.deepPronunciation = apiRes.deepPronunciation || null;
        finalReport.keyPool = apiRes.keyPool || '';
        finalReport.latencyMs = apiRes.latencyMs || 0;
        finalReport._regradeContext = {
          skill: 'speaking',
          part: spPart,
          cueTitle: payload.cueTitle || '',
          cueBullets: payload.cueBullets || [],
          curriculumContext: payload.curriculumContext || '',
        };
        return finalReport;
      } catch (err) {
        console.warn('[IeltsGrader] Speaking AI API fallback to calibrated local engine:', err?.message || err);
      }
    }

    return gradeSpeakingLocal(payload, tel);
  }

  /* =========================================================================
     5. TOTORO V3 PRO — INLINE SELF-REPAIR CANVAS & 4-CRITERION RUBRIC MATRIX
     ========================================================================= */

  const _UI_STORE = Object.create(null);
  let _UI_SEQ = 0;

  const SVG_ICONS = {
    lock: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    info: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>',
    arrowDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>',
    arrowRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    close: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    target: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
  };

  function injectStyles() {
    if (typeof document === 'undefined') return;
    const prev = document.getElementById('ielts-grader-css');
    if (prev && prev.dataset && prev.dataset.ver === 'v30') return;
    if (prev && prev.remove) prev.remove();
    const style = document.createElement('style');
    style.id = 'ielts-grader-css';
    if (style.dataset) style.dataset.ver = 'v30';
    style.textContent = `
      .ig-report{--ig-ease:cubic-bezier(0.23,1,0.32,1);--ig-gra:var(--danger,#b23a2f);--ig-gra-bg:var(--danger-soft,rgba(178,58,47,.1));--ig-lr:var(--info,#594987);--ig-lr-bg:var(--info-soft,rgba(89,73,135,.1));--ig-tr:var(--streak,#995814);--ig-tr-bg:var(--streak-soft,rgba(153,88,20,.11));--ig-cc:#1c6979;--ig-cc-bg:rgba(28,105,121,.11);--ig-good:var(--ok,#2d5a3e);--ig-good-bg:var(--ok-soft,rgba(45,90,62,.12));position:relative;background:var(--surface,#fdfbf6);border:1px solid var(--border,#e5dfd2);border-radius:18px;padding:18px 20px;display:flex;flex-direction:column;gap:16px;text-align:left;color:var(--ink,#1f1e1b);box-shadow:0 1px 2px rgba(28,27,24,.04),0 10px 28px -14px rgba(28,27,24,.1);}
      html[data-theme="dark"] .ig-report{--ig-cc:#6ac2d4;--ig-cc-bg:rgba(106,194,212,.14);}
      .ig-btn{cursor:pointer;transition:transform 150ms var(--ig-ease),background-color 150ms var(--ig-ease),border-color 150ms var(--ig-ease),color 150ms var(--ig-ease);}
      .ig-btn:active{transform:scale(0.97);}
      .ig-btn:disabled{opacity:.55;cursor:not-allowed;transform:none;}
      .ig-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid var(--border,#e5dfd2);}
      .ig-head-left{display:flex;flex-direction:column;gap:5px;flex:1;min-width:220px;}
      .ig-head-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--ink-3,#736d63);}
      .ig-engine-pill{font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:6px;background:var(--surface-panel,#f6f2e9);border:1px solid var(--border,#e5dfd2);color:var(--ink-2,#4a463e);letter-spacing:.02em;}
      .ig-engine-pill.is-ai{background:var(--ig-good-bg);border-color:color-mix(in srgb,var(--ig-good) 28%,transparent);color:var(--ig-good);}
      .ig-head-title{font-size:17px;font-weight:800;letter-spacing:-.02em;color:var(--ink,#1f1e1b);margin:0;}
      .ig-head-sub{font-size:12.5px;line-height:1.55;color:var(--ink-2,#4a463e);margin:0;}
      .ig-band-badge{min-width:96px;padding:10px 14px;border-radius:14px;background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1;flex-shrink:0;}
      .ig-band-lbl{font-size:10px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--ink-3,#736d63);}
      .ig-band-num{font-size:28px;font-weight:900;font-variant-numeric:tabular-nums;color:var(--ig-good);margin-top:3px;}
      .ig-band-badge.is-mid .ig-band-num{color:var(--ig-tr);}
      .ig-band-badge.is-low .ig-band-num{color:var(--ig-gra);}
      .ig-band-delta{font-size:11px;font-weight:700;color:var(--ig-good);margin-top:3px;font-variant-numeric:tabular-nums;}
      .ig-blocker-strip{display:flex;align-items:flex-start;gap:9px;padding:10px 13px;border-radius:12px;background:var(--ig-tr-bg);border:1px solid color-mix(in srgb,var(--ig-tr) 24%,transparent);font-size:12.5px;line-height:1.52;color:var(--ink-2,#4a463e);}
      .ig-blocker-strip strong{color:var(--ink,#1f1e1b);}
      .ig-blocker-ico{color:var(--ig-tr);margin-top:2px;flex-shrink:0;}
      .ig-caps-box{background:var(--ig-gra-bg);border:1px solid color-mix(in srgb,var(--ig-gra) 28%,transparent);border-radius:12px;padding:10px 13px;font-size:12.2px;line-height:1.52;color:var(--ig-gra);}
      .ig-caps-title{font-weight:800;margin-bottom:3px;font-size:11.5px;text-transform:uppercase;letter-spacing:.03em;}
      .ig-top4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;}
      @media(max-width:760px){.ig-top4{grid-template-columns:repeat(2,minmax(0,1fr));}}
      .ig-top4-btn{background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:7px;text-align:left;width:100%;}
      .ig-top4-btn:hover{border-color:var(--border-strong,rgba(36,34,31,.24));}
      .ig-top4-row{display:flex;align-items:center;justify-content:space-between;gap:6px;}
      .ig-cat-pill{font-size:10.5px;font-weight:800;padding:2px 6px;border-radius:6px;letter-spacing:.03em;text-transform:uppercase;flex-shrink:0;}
      .ig-cat-TR,.ig-cat-TA,.ig-cat-PR{background:var(--ig-tr-bg);color:var(--ig-tr);}
      .ig-cat-CC,.ig-cat-FC{background:var(--ig-cc-bg);color:var(--ig-cc);}
      .ig-cat-LR{background:var(--ig-lr-bg);color:var(--ig-lr);}
      .ig-cat-GRA{background:var(--ig-gra-bg);color:var(--ig-gra);}
      .ig-cat-GOOD{background:var(--ig-good-bg);color:var(--ig-good);}
      .ig-top4-name{font-size:11.8px;font-weight:700;color:var(--ink,#1f1e1b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .ig-top4-val{font-size:14.5px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--ink,#1f1e1b);}
      .ig-segs{display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:3px;}
      .ig-seg{height:5px;border-radius:99px;background:var(--surface-muted,#eae4d8);}
      /* Interactive Paper Sheet */
      .ig-paper{position:relative;border:1px solid var(--border,#e5dfd2);border-radius:16px;background:var(--surface,#fff);overflow:visible;}
      .ig-stepper{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:11px 16px;border-bottom:1px solid var(--border,#e5dfd2);background:var(--surface-panel,#faf7f0);border-radius:16px 16px 0 0;}
      .ig-step-pills{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
      .ig-step-pill{display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:9px;border:1px solid var(--border,#e5dfd2);background:var(--surface,#fff);color:var(--ink-2,#4a463e);font-size:12px;font-weight:700;}
      .ig-step-pill.is-active{background:var(--accent,#2d5a3e);border-color:var(--accent,#2d5a3e);color:var(--accent-ink,#fff);}
      .ig-step-pill.is-done{background:var(--ig-good-bg);border-color:color-mix(in srgb,var(--ig-good) 32%,transparent);color:var(--ig-good);}
      .ig-step-pill.is-locked{background:var(--surface-muted,#efeae0);color:var(--ink-3,#7a746a);border-style:dashed;}
      .ig-paper-guide{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 16px;border-bottom:1px solid var(--border,#e5dfd2);font-size:12px;color:var(--ink-3,#736d63);}
      .ig-paper-notice{padding:8px 16px;background:var(--ig-tr-bg);color:var(--ig-tr);font-size:12px;font-weight:600;border-bottom:1px solid var(--border,#e5dfd2);}
      .ig-paper-body{padding:20px 22px;font-family:Georgia,"Times New Roman",Cambria,serif;font-size:16px;line-height:2.05;color:var(--ink,#1f1e1b);word-break:break-word;}
      .ig-paper-body p{margin:0 0 14px;}
      .ig-paper-body p:last-child{margin-bottom:0;}
      .ig-hl{cursor:pointer;padding:2px 4px;border-radius:5px;transition:background-color 150ms var(--ig-ease),box-shadow 150ms var(--ig-ease);box-decoration-break:clone;-webkit-box-decoration-break:clone;}
      .ig-hl-GRA,.ig-inline-err.cat-GRA{background:var(--ig-gra-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-gra) 75%,transparent);}
      .ig-hl-LR,.ig-inline-err.cat-LR{background:var(--ig-lr-bg);border-bottom:1.8px solid color-mix(in srgb,var(--ig-lr) 75%,transparent);}
      .ig-hl-TR,.ig-hl-TA,.ig-hl-PR,.ig-inline-err.cat-TR,.ig-inline-err.cat-TA{background:var(--ig-tr-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-tr) 80%,transparent);}
      .ig-hl-CC,.ig-hl-FC,.ig-inline-err.cat-CC{background:var(--ig-cc-bg);border-bottom:1.8px dashed color-mix(in srgb,var(--ig-cc) 80%,transparent);}
      .ig-hl-GOOD{background:var(--ig-good-bg);border-bottom:1.5px solid color-mix(in srgb,var(--ig-good) 55%,transparent);}
      .ig-hl.is-repaired{background:var(--ig-good-bg);border-bottom:1.8px solid var(--ig-good);}
      .ig-hl.is-open{box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#2d5a3e) 55%,transparent);}
      .ig-hl-num{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:10px;font-weight:800;vertical-align:super;margin-left:2px;font-variant-numeric:tabular-nums;}
      .ig-diff-old{text-decoration:line-through;color:var(--ink-3,#736d63);opacity:.78;margin-right:4px;}
      .ig-diff-new{color:var(--ig-good);font-weight:600;}
      .ig-pause{color:var(--ig-tr);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-weight:700;font-size:13px;letter-spacing:.08em;margin:0 2px;cursor:help;}
      .ig-pause.is-long{color:var(--ig-gra);}
      .ig-filler{color:var(--ink-3,#736d63);font-style:italic;cursor:help;}
      .ig-stutter{color:var(--ig-lr);text-decoration:underline dotted color-mix(in srgb,var(--ig-lr) 65%,transparent);text-underline-offset:3px;cursor:help;}
      .ig-pron-err{background:var(--ig-tr-bg);border-bottom:1.8px dotted var(--ig-tr);padding:1px 3px;border-radius:4px;cursor:pointer;}
      .ig-pron-low{border-bottom:1.2px dotted color-mix(in srgb,var(--ig-tr) 48%,transparent);cursor:help;}
      .ig-paper-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:11px 16px;border-top:1px solid var(--border,#e5dfd2);background:var(--surface-panel,#faf7f0);border-radius:0 0 16px 16px;font-size:12px;}
      .ig-legend{display:flex;align-items:center;gap:12px;flex-wrap:wrap;color:var(--ink-2,#4a463e);}
      .ig-leg-swatch{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:4px;vertical-align:middle;}
      .ig-cta{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:10px;border:1px solid var(--accent,#2d5a3e);background:var(--accent,#2d5a3e);color:var(--accent-ink,#fff);font-size:12px;font-weight:700;}
      .ig-cta-ghost{display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border-radius:9px;border:1px solid var(--border-strong,rgba(36,34,31,.22));background:var(--surface,#fff);color:var(--ink,#1f1e1b);font-size:12px;font-weight:700;}
      /* Compare 2-Column View */
      .ig-cmp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;padding:18px 20px;}
      @media(max-width:720px){.ig-cmp-grid{grid-template-columns:1fr;}}
      .ig-cmp-col{border:1px solid var(--border,#e5dfd2);border-radius:12px;padding:14px 16px;background:var(--surface-panel,#faf7f0);}
      .ig-cmp-col.is-new{background:var(--ig-good-bg);border-color:color-mix(in srgb,var(--ig-good) 30%,transparent);}
      .ig-cmp-lbl{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-3,#736d63);margin-bottom:8px;}
      .ig-cmp-col.is-new .ig-cmp-lbl{color:var(--ig-good);}
      .ig-cmp-txt{font-family:Georgia,"Times New Roman",Cambria,serif;font-size:15px;line-height:1.9;color:var(--ink,#1f1e1b);}
      .ig-v2-banner{margin:0 16px 14px;padding:12px 14px;border-radius:12px;background:var(--ig-good-bg);border:1px solid color-mix(in srgb,var(--ig-good) 32%,transparent);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12.5px;color:var(--ink,#1f1e1b);}
      /* Anchored Inline Floating Popover */
      .ig-pop{position:absolute;z-index:50;width:min(420px,calc(100% - 24px));background:var(--surface,#fff);border:1px solid var(--border-strong,rgba(36,34,31,.24));border-radius:15px;box-shadow:0 6px 18px rgba(28,27,24,.1),0 22px 44px -14px rgba(28,27,24,.26);padding:14px 15px;display:flex;flex-direction:column;gap:10px;}
      @media(max-width:640px){.ig-pop{position:fixed;left:12px!important;right:12px!important;top:auto!important;bottom:12px!important;width:auto!important;max-height:74vh;overflow-y:auto;}}
      .ig-pop-top{display:flex;align-items:center;justify-content:space-between;gap:8px;}
      .ig-pop-title{font-size:12.5px;font-weight:800;color:var(--ink,#1f1e1b);}
      .ig-pop-nav{display:flex;align-items:center;gap:4px;}
      .ig-pop-nbtn{width:24px;height:24px;border-radius:7px;border:1px solid var(--border,#e5dfd2);background:var(--surface-panel,#faf7f0);color:var(--ink-2,#4a463e);display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;}
      .ig-pop-desc{font-size:12.4px;line-height:1.52;color:var(--ink-2,#4a463e);margin:0;}
      .ig-pop-hint{padding:8px 10px;border-radius:9px;background:var(--ig-tr-bg);color:var(--ig-tr);font-size:12px;line-height:1.48;}
      .ig-pop-ta{width:100%;padding:8px 10px;border-radius:10px;border:1px solid var(--border-strong,rgba(36,34,31,.22));background:var(--surface-panel,#faf7f0);color:var(--ink,#1f1e1b);font-size:12.8px;line-height:1.5;resize:vertical;min-height:58px;font-family:inherit;}
      .ig-pop-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
      .ig-pop-err{font-size:11.5px;color:var(--ig-gra);font-weight:600;}
      /* Details Tabs + 2x2 Rubric Matrix */
      .ig-subtabs{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
      .ig-subtab-bar{display:inline-flex;gap:4px;padding:3px;border-radius:11px;background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);}
      .ig-subtab{padding:6px 12px;border-radius:8px;border:none;background:transparent;color:var(--ink-2,#4a463e);font-size:12px;font-weight:700;}
      .ig-subtab.is-active{background:var(--accent,#2d5a3e);color:var(--accent-ink,#fff);}
      .ig-rubric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;}
      @media(max-width:760px){.ig-rubric-grid{grid-template-columns:1fr;}}
      .ig-rcard{border:1px solid var(--border,#e5dfd2);border-radius:14px;padding:15px 16px;background:var(--surface,#fff);display:flex;flex-direction:column;justify-content:space-between;gap:12px;}
      .ig-rcard-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;}
      .ig-rcard-title{font-size:13.5px;font-weight:800;color:var(--ink,#1f1e1b);margin:0;}
      .ig-rcard-sub{font-size:12px;line-height:1.48;color:var(--ink-2,#4a463e);margin:3px 0 0;}
      .ig-rcard-score{padding:4px 10px;border-radius:10px;background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);font-size:16px;font-weight:900;font-variant-numeric:tabular-nums;color:var(--ink,#1f1e1b);flex-shrink:0;}
      .ig-subs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 14px;padding:10px 12px;border-radius:11px;background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);}
      .ig-sub-row{display:flex;flex-direction:column;gap:4px;}
      .ig-sub-top{display:flex;justify-content:space-between;gap:6px;font-size:11.3px;color:var(--ink-2,#4a463e);}
      .ig-sub-top strong{font-variant-numeric:tabular-nums;color:var(--ink,#1f1e1b);}
      .ig-sub-top strong.is-weak{color:var(--ig-gra);}
      .ig-sub-track{height:4px;border-radius:99px;background:var(--surface-muted,#e6e0d4);overflow:hidden;}
      .ig-sub-fill{height:100%;border-radius:99px;}
      .ig-rcard-blocker{display:flex;align-items:flex-start;gap:7px;padding:8px 10px;border-radius:10px;background:var(--ig-tr-bg);border:1px solid color-mix(in srgb,var(--ig-tr) 22%,transparent);font-size:12px;line-height:1.48;color:var(--ink-2,#4a463e);}
      .ig-rcard-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;font-size:11.8px;line-height:1.48;color:var(--ink-2,#4a463e);}
      @media(max-width:520px){.ig-rcard-cols{grid-template-columns:1fr;}}
      .ig-rcard-clbl{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px;}
      .ig-rcard-clbl.is-good{color:var(--ig-good);}
      .ig-rcard-clbl.is-fix{color:var(--ig-tr);}
      .ig-rcard-ul{margin:0;padding-left:15px;display:flex;flex-direction:column;gap:3px;}
      .ig-rcard-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:10px;border-top:1px solid var(--border,#e5dfd2);font-size:11.8px;color:var(--ig-good);}
      /* Vocab table + telemetry */
      .ig-tel-strip{display:flex;flex-wrap:wrap;gap:6px;}
      .ig-tel-chip{font-size:11.2px;font-weight:700;padding:4px 9px;border-radius:8px;background:var(--surface-panel,#f6f2e9);border:1px solid var(--border,#e5dfd2);color:var(--ink-2,#4a463e);font-variant-numeric:tabular-nums;}
      .ig-vtable-wrap{overflow-x:auto;border:1px solid var(--border,#e5dfd2);border-radius:12px;background:var(--surface,#fff);}
      .ig-vtable{width:100%;border-collapse:collapse;font-size:12.2px;text-align:left;}
      .ig-vtable th{padding:9px 12px;background:var(--surface-panel,#faf7f0);color:var(--ink-3,#736d63);font-weight:700;border-bottom:1px solid var(--border,#e5dfd2);}
      .ig-vtable td{padding:9px 12px;border-top:1px solid var(--border,#e5dfd2);vertical-align:top;color:var(--ink-2,#4a463e);}
      .ig-vtable td strong{color:var(--ink,#1f1e1b);}
      .ig-overall{font-size:12.8px;line-height:1.58;color:var(--ink-2,#4a463e);background:var(--surface-panel,#faf7f0);border:1px solid var(--border,#e5dfd2);padding:10px 13px;border-radius:11px;}
      .ig-loading{display:flex;align-items:center;gap:10px;padding:14px 16px;border-radius:14px;background:var(--surface-panel,#f7f3eb);border:1px dashed var(--accent,#2d5a3e);font-size:13px;font-weight:700;color:var(--accent,#2d5a3e);}
      .ig-spin{width:16px;height:16px;border-radius:50%;border:2.4px solid color-mix(in srgb,var(--accent,#2d5a3e) 25%,transparent);border-top-color:var(--accent,#2d5a3e);animation:igSpin .8s linear infinite;flex-shrink:0;}
      @keyframes igSpin{to{transform:rotate(360deg);}}
      @media(prefers-reduced-motion:reduce){.ig-btn:active{transform:none;}}
    `;
    document.head.appendChild(style);
  }

  function bandToneClass(b) {
    if (b == null) return 'is-na';
    if (b >= 7.0) return '';
    if (b >= 5.5) return 'is-mid';
    return 'is-low';
  }

  function catVarColor(cat) {
    const k = String(cat || 'GRA').toUpperCase();
    if (k === 'GRA') return 'var(--ig-gra)';
    if (k === 'LR') return 'var(--ig-lr)';
    if (k === 'CC' || k === 'FC') return 'var(--ig-cc)';
    if (k === 'GOOD') return 'var(--ig-good)';
    return 'var(--ig-tr)';
  }

  function renderBandSegsHtml(band, color) {
    const filled = band == null ? 0 : Math.max(0, Math.min(9, Math.round(Number(band))));
    let out = '<div class="ig-segs" aria-hidden="true">';
    for (let i = 1; i <= 9; i++) {
      out += `<span class="ig-seg" style="${i <= filled ? `background:${color};` : ''}"></span>`;
    }
    return `${out}</div>`;
  }

  function buildFallbackSubScores(report, key, crit) {
    if (Array.isArray(crit?.subScores) && crit.subScores.length >= 2) return crit.subScores;
    const base = crit?.band != null ? Number(crit.band) : 6.0;
    const clampSub = (v) => Math.max(3.0, Math.min(9.0, Math.round(v * 2) / 2));
    const tel = report?.telemetry || {};
    const ck = report?.checklist || {};
    const isTask1 = report?.mode === 'task1';

    if (report?.skill === 'speaking') {
      if (key === 'fc') {
        const pausePen = (tel.functionWordPauses || 0) >= 3 || (tel.midClausePauses || 0) >= 3 ? -0.5 : 0;
        return [
          { label: `Tốc độ (${tel.wpm || 0} WPM)`, score: clampSub(base) },
          { label: 'Độ liền mạch', score: clampSub(base + pausePen) },
          { label: 'Kiểm soát um/uh', score: clampSub(base - ((tel.filledPausePct || 0) >= 4 ? 0.5 : 0)) },
          { label: 'Mở rộng ý nói', score: clampSub(base) },
        ];
      }
      if (key === 'lr') {
        return [
          { label: 'Tự nhiên văn nói', score: clampSub(base) },
          { label: 'Collocation / Idiom', score: clampSub(base - (ck.usesIdiomaticOrLessCommonLexis === false ? 0.5 : 0)) },
          { label: 'Paraphrase', score: clampSub(base) },
          { label: 'Độ chính xác từ', score: clampSub(base) },
        ];
      }
      if (key === 'gra') {
        return [
          { label: 'Đa dạng cấu trúc', score: clampSub(base) },
          { label: 'Câu phức nói', score: clampSub(base) },
          { label: 'Kiểm soát thì', score: clampSub(base - (ck.narrativeTenseConsistent === false ? 0.5 : 0)) },
          { label: 'Độ chính xác câu', score: clampSub(base) },
        ];
      }
      const fcs = report?.deepPronunciation?.finalConsonantScore;
      return [
        { label: fcs != null ? `Âm cuối (${fcs}/100)` : 'Âm cuối (IPA)', score: clampSub(fcs != null && fcs <= 55 ? Math.min(base, 5.0) : base) },
        { label: 'Độ rõ nguyên/phụ âm', score: clampSub(base) },
        { label: 'Trọng âm & Nhịp', score: clampSub(base) },
        { label: tel.pitchVarianceSemitones ? `Ngữ điệu (${tel.pitchVarianceSemitones} st)` : 'Ngữ điệu câu', score: clampSub(base) },
      ];
    }

    if (key === 'tr') {
      return isTask1
        ? [
            { label: 'Chất lượng Overview', score: clampSub(ck.hasTask1Overview === false ? Math.min(base, 5.0) : base + 0.5) },
            { label: 'Chính xác số liệu', score: clampSub(ck.task1DataAccurate === false ? Math.min(base, 5.5) : base) },
            { label: 'So sánh xu hướng', score: clampSub(base) },
            { label: 'Độ bao phủ ý chính', score: clampSub(base) },
          ]
        : [
            { label: 'Bám đề & Quan điểm', score: clampSub(ck.clearPositionThroughout === false ? base - 0.5 : base) },
            { label: 'Chiều sâu A → B → C', score: clampSub(ck.logicGapsFound ? base - 0.5 : base) },
            { label: 'Dẫn chứng & Ví dụ', score: clampSub(base) },
            { label: 'Kết luận hợp lý', score: clampSub(base) },
          ];
    }
    if (key === 'cc') {
      return [
        { label: 'Tổ chức đoạn văn', score: clampSub(ck.eachParagraphClearTopic === false ? base - 0.5 : base) },
        { label: 'Mạch tiến triển ý', score: clampSub(ck.logicGapsFound ? base - 0.5 : base) },
        { label: 'Từ nối & Liên kết', score: clampSub(ck.mechanicalLinkersHeavy ? base - 0.5 : base) },
        { label: 'Phép quy chiếu', score: clampSub(base) },
      ];
    }
    if (key === 'lr') {
      return [
        { label: 'Độ rộng từ vựng', score: clampSub(base) },
        { label: 'Collocation chuẩn', score: clampSub(base) },
        { label: 'Văn phong học thuật', score: clampSub(ck.informalToneDetected ? base - 0.5 : base) },
        { label: 'Chính tả & Từ loại', score: clampSub(base) },
      ];
    }
    const efr = Number(ck.computedErrorFreeRatio ?? ck.errorFreeSentenceRatio);
    const efrPct = Number.isFinite(efr) ? Math.round(efr * 100) : null;
    return [
      { label: 'Đa dạng cấu trúc', score: clampSub(base) },
      { label: 'Câu phức học thuật', score: clampSub(base) },
      { label: efrPct != null ? `Câu sạch lỗi (${efrPct}%)` : 'Tỷ lệ câu sạch lỗi', score: clampSub(efrPct != null && efrPct < 55 ? base - 0.5 : base) },
      { label: 'Dấu câu & Cú pháp', score: clampSub(base) },
    ];
  }

  function buildSequentialItems(report) {
    const rawText = String(report?.telemetry?.rawText || '').trim();
    const lowText = rawText.toLowerCase();
    const items = [];
    const usedRanges = [];
    const overlaps = (s, e) => usedRanges.some((r) => !(e <= r.s || s >= r.e));

    const addMatchedItem = (spec) => {
      const needle = String(spec.original || '').trim();
      if (needle.length < 2) return;
      let start = -1;
      let end = -1;
      if (rawText) {
        const idx = lowText.indexOf(needle.toLowerCase());
        if (idx >= 0 && !overlaps(idx, idx + needle.length)) {
          start = idx;
          end = idx + needle.length;
          usedRanges.push({ s: start, e: end });
        }
      }
      items.push({
        ...spec,
        id: items.length + 1,
        start,
        end,
        matchedOriginal: start >= 0 ? rawText.slice(start, end) : needle,
      });
    };

    // STAGE 1: Sửa cho ĐÚNG (Bắt buộc trước — lỗi ngữ pháp, logic, số liệu, phát âm âm cuối)
    if (report?.skill === 'speaking') {
      (report?.deepPronunciation?.mispronouncedWords || []).forEach((w) => {
        const ipa = w.targetIpa || ((w.weakPhonemes || []).map((p) => `/${p.phoneme}/`).join(' '));
        const issue = w.issueVi || (w.heardAs ? `Audio nghe giống "${w.heardAs}" thay vì "${w.word}"` : `Cần luyện phát âm rõ từ "${w.word}"`);
        addMatchedItem({
          stage: 1,
          category: 'PR',
          original: w.word,
          issueVi: `${issue}${ipa ? ` · Chuẩn IPA: ${ipa}` : ''}`,
          hintVi: ipa ? `Tập đọc chậm tách âm cuối theo chuẩn ${ipa}, sau đó ghép lại vào cụm tự nhiên.` : `Đọc rõ âm cuối của từ "${w.word}" rồi ghi chú câu sẽ nói lại ở Bản 2.`,
          suggestedFix: ipa ? `${w.word} (${ipa})` : w.word,
          isPron: true,
        });
      });
    }

    (report?.errors || []).forEach((e) => {
      addMatchedItem({
        stage: 1,
        category: String(e?.category || 'GRA').toUpperCase(),
        original: e.original,
        issueVi: e.issueVi || 'Cần chỉnh lại cho đúng ngữ pháp / yêu cầu đề.',
        hintVi: e.hintVi || (e.fix ? `Hướng sửa: điều chỉnh lại cấu trúc/từ ngữ cho chính xác hơn (gợi ý tham khảo: ${e.fix}).` : 'Đọc kỹ lỗi được chỉ ra và tự viết lại câu hoàn chỉnh.'),
        suggestedFix: e.fix || '',
      });
    });

    // STAGE 2: Nâng cấp lên Band 7.5–8.0+ (Mở khóa SAU KHI xong Stage 1)
    (report?.upgrades || []).forEach((u) => {
      addMatchedItem({
        stage: 2,
        category: String(u?.category || 'LR').toUpperCase(),
        original: u.original,
        issueVi: u.noteVi || 'Câu này không sai nhưng diễn đạt còn cơ bản — có thể nâng lên Band 7.5–8.0+.',
        hintVi: u.hintVi || `Hướng nâng cấp: chọn collocation hoặc cấu trúc tự nhiên hơn (tham khảo hướng: ${u.upgraded}).`,
        suggestedFix: u.upgraded || '',
      });
    });

    // STRENGTHS (Điểm sáng động viên học sinh)
    (report?.strengths || []).forEach((st) => {
      addMatchedItem({
        stage: 0,
        category: 'GOOD',
        original: st.original,
        issueVi: st.noteVi || 'Cách diễn đạt tốt, ghi điểm theo tiêu chí Cambridge.',
        hintVi: '',
        suggestedFix: '',
        isGood: true,
      });
    });

    return items;
  }

  function rebuildRepairedText(st) {
    const raw = String(st.report?.telemetry?.rawText || '').trim();
    if (!raw) return '';
    const spans = st.items
      .filter((it) => !it.isGood && st.repaired[it.id] && it.start >= 0 && st.fixes[it.id])
      .sort((a, b) => a.start - b.start);
    if (!spans.length) return raw;
    let out = '';
    let cur = 0;
    for (const sp of spans) {
      if (sp.start < cur) continue;
      out += raw.slice(cur, sp.start) + String(st.fixes[sp.id]).trim();
      cur = sp.end;
    }
    if (cur < raw.length) out += raw.slice(cur);
    return out;
  }

  function renderLoadingHtml(label) {
    injectStyles();
    return `<div class="ig-loading"><span class="ig-spin" aria-hidden="true"></span><span>${esc(label || 'Giám khảo IELTS AI đang chấm 4 tiêu chí & tạo lộ trình tự sửa...')}</span></div>`;
  }

  function renderSpeakingTokensHtml(st) {
    const tel = st.report?.telemetry || {};
    const stamps = Array.isArray(tel.wordStamps) ? tel.wordStamps : [];
    const HARD_FILLER_RE = /^(um+|uh+m*|er+m*|hmm+|ah+)$/i;
    const FUNC_SET = new Set(['the','a','an','to','of','in','on','at','for','with','is','am','are','was','were','have','has','had','will','would','can','could','because','that','which','my','our','their','and','but','or','so']);

    const pronByWord = new Map();
    st.items.filter((it) => it.isPron).forEach((it) => {
      const k = String(it.original || '').replace(/[^a-z']/gi, '').toLowerCase();
      if (k && !pronByWord.has(k)) pronByWord.set(k, it);
    });
    const lowSegs = Array.isArray(tel.lowConfSegments) ? tel.lowConfSegments : [];
    const inLowConf = (tSec) => lowSegs.some((seg) => tSec >= seg.start && tSec <= seg.end);
    const seenPron = new Set();

    const tokens = [];
    for (let i = 0; i < stamps.length; i++) {
      const curr = stamps[i];
      const wRaw = String(curr.w || '').trim();
      if (!wRaw) continue;
      const wClean = wRaw.replace(/[^a-z']/gi, '').toLowerCase();

      if (i > 0) {
        const prev = stamps[i - 1];
        const gap = Number(curr.s) - Number(prev.e);
        const prevRaw = String(prev.w || '').trim();
        const prevClean = prevRaw.replace(/[^a-z']/gi, '').toLowerCase();
        const afterFunc = FUNC_SET.has(prevClean) && !/[.!?]$/.test(prevRaw);
        if (gap >= 1.2) {
          const tip = afterFunc ? `Dừng ${gap.toFixed(1)}s sau "${prevRaw}" (khựng tìm từ)` : `Dừng ngắt quãng ${gap.toFixed(1)}s`;
          tokens.push(`<span class="ig-pause is-long" title="${esc(tip)}">...</span>`);
        } else if (gap >= 0.65) {
          const tip = afterFunc ? `Ngắt nhịp ${gap.toFixed(1)}s sau "${prevRaw}"` : `Ngắt nhịp ${gap.toFixed(1)}s`;
          tokens.push(`<span class="ig-pause" title="${esc(tip)}">..</span>`);
        }
      }

      const prevClean = i > 0 ? String(stamps[i - 1].w || '').replace(/[^a-z']/gi, '').toLowerCase() : '';
      const isStutter = wClean && wClean === prevClean && wClean.length <= 10;
      const pronItem = pronByWord.get(wClean);

      if (HARD_FILLER_RE.test(wClean)) {
        tokens.push(`<span class="ig-filler" title="Từ đệm ngập ngừng (${esc(wRaw)})">${esc(wRaw)}</span>`);
      } else if (isStutter) {
        tokens.push(`<span class="ig-stutter" title="Lặp từ / nói vấp">${esc(wRaw)}</span>`);
      } else if (pronItem && !seenPron.has(wClean)) {
        seenPron.add(wClean);
        const isRep = Boolean(st.repaired[pronItem.id]);
        const isOpen = st.openId === pronItem.id;
        const inner = isRep && st.stage === 3
          ? `<span class="ig-diff-old">${esc(wRaw)}</span><span class="ig-diff-new">${esc(st.fixes[pronItem.id] || pronItem.suggestedFix)}</span>`
          : esc(wRaw);
        tokens.push(`<span id="ig-hl-${st.rid}-${pronItem.id}" class="ig-hl ig-pron-err${isRep ? ' is-repaired' : ''}${isOpen ? ' is-open' : ''}" title="${esc(pronItem.issueVi)}" onclick="window.IeltsGrader._ui.open('${st.rid}',${pronItem.id},event)">${inner}<sup class="ig-hl-num" style="color:${isRep ? 'var(--ig-good)' : 'var(--ig-tr)'};">${pronItem.id}</sup></span>`);
      } else if (inLowConf(Number(curr.s || 0))) {
        tokens.push(`<span class="ig-pron-low" title="Đoạn phát âm hơi mờ">${esc(wRaw)}</span>`);
      } else {
        tokens.push(esc(wRaw));
      }
    }
    return `<p>${tokens.join(' ')}</p>`;
  }

  function renderInteractivePaperBody(st) {
    const raw = String(st.report?.telemetry?.rawText || '').trim();
    const isSpeaking = st.report?.skill === 'speaking';
    const stamps = Array.isArray(st.report?.telemetry?.wordStamps) ? st.report.telemetry.wordStamps : [];

    // Stage 3 Compare 2-column mode
    if (st.stage === 3 && st.compareMode === 'side') {
      const v2Text = rebuildRepairedText(st) || raw;
      return `
        <div class="ig-cmp-grid">
          <div class="ig-cmp-col">
            <div class="ig-cmp-lbl">Bài gốc ban đầu (V1)</div>
            <div class="ig-cmp-txt">${esc(raw).replace(/\n/g, '<br>')}</div>
          </div>
          <div class="ig-cmp-col is-new">
            <div class="ig-cmp-lbl">Bài em tự sửa &amp; nâng cấp (V2)</div>
            <div class="ig-cmp-txt">${esc(v2Text).replace(/\n/g, '<br>')}</div>
          </div>
        </div>
      `;
    }

    // Speaking with Whisper word stamps -> preserve real .. / ... pauses & um/uh + clickable PR/errors
    if (isSpeaking && stamps.length >= 3) {
      return `<div class="ig-paper-body">${renderSpeakingTokensHtml(st)}</div>`;
    }

    if (!raw) return '';

    // Filter spans visible at current sequential stage:
    // Stage 1: ONLY Stage 1 errors + Strengths (Stage 2 locked & hidden until Stage 1 done!)
    // Stage 2: Stage 1 repaired (green) + Stage 2 upgrades (highlighted!) + Strengths
    // Stage 3: All repaired items rendered as inline before -> after diff!
    const visibleSpans = st.items
      .filter((it) => {
        if (it.start < 0) return false;
        if (it.isGood) return true;
        if (st.stage === 1) return it.stage === 1;
        return true; // Stage 2 & 3 show both Stage 1 (already repaired) and Stage 2
      })
      .sort((a, b) => a.start - b.start);

    let out = '';
    let cur = 0;
    for (const sp of visibleSpans) {
      if (sp.start < cur) continue;
      if (sp.start > cur) out += esc(raw.slice(cur, sp.start)).replace(/\n/g, '<br>');
      const origTxt = raw.slice(sp.start, sp.end);
      const isRep = Boolean(st.repaired[sp.id]);
      const isOpen = st.openId === sp.id;
      const fixTxt = String(st.fixes[sp.id] || '').trim();
      const catCls = sp.isGood ? 'ig-hl-GOOD' : `ig-hl-${esc(sp.category)} ig-inline-err cat-${esc(sp.category)}`;
      const numCol = isRep ? 'var(--ig-good)' : catVarColor(sp.category);

      let inner = esc(origTxt);
      if (isRep && fixTxt && !sp.isGood) {
        inner = `<span class="ig-diff-old">${esc(origTxt)}</span><span class="ig-diff-new">${esc(fixTxt)}</span>`;
      }
      out += `<span id="ig-hl-${st.rid}-${sp.id}" class="ig-hl ${catCls}${isRep ? ' is-repaired' : ''}${isOpen ? ' is-open' : ''}" title="${esc(sp.issueVi)}" onclick="window.IeltsGrader._ui.open('${st.rid}',${sp.id},event)">${inner}<sup class="ig-hl-num" style="color:${numCol};">${sp.id}</sup></span>`;
      cur = sp.end;
    }
    if (cur < raw.length) out += esc(raw.slice(cur)).replace(/\n/g, '<br>');

    // Wrap paragraphs neatly
    const paras = out.split(/(?:<br>\s*){2,}/).map((p) => `<p>${p}</p>`).join('');
    return `<div class="ig-paper-body">${paras}</div>`;
  }

  function renderUnmatchedStageList(st) {
    // Fallback list ONLY for items whose text could not be substring-matched inside rawText (rare edge case)
    const activeStage = st.stage === 3 ? [1, 2] : [st.stage];
    const unmatched = st.items.filter((it) => !it.isGood && it.start < 0 && activeStage.includes(it.stage));
    if (!unmatched.length) return '';
    return `
      <div style="padding:0 18px 14px;display:flex;flex-direction:column;gap:6px;">
        <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-3,#736d63);">Điểm cần tự sửa thêm (bấm để mở ô sửa)</div>
        ${unmatched.map((it) => {
          const isRep = Boolean(st.repaired[it.id]);
          return `
            <button type="button" class="ig-btn" onclick="window.IeltsGrader._ui.open('${st.rid}',${it.id},event)"
              style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;border-radius:10px;border:1px solid var(--border,#e5dfd2);background:${isRep ? 'var(--ig-good-bg)' : 'var(--surface-panel,#faf7f0)'};text-align:left;font-size:12.2px;color:var(--ink,#1f1e1b);">
              <span><span class="ig-cat-pill ig-cat-${esc(it.category)}" style="margin-right:6px;">(${it.id}) ${esc(it.category)}</span>"${esc(it.original)}"</span>
              <span style="font-weight:700;color:${isRep ? 'var(--ig-good)' : 'var(--accent,#2d5a3e)'};">${isRep ? 'Đã sửa' : 'Sửa ›'}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPopoverHtml(st) {
    if (!st.openId) return '';
    const item = st.items.find((x) => x.id === st.openId);
    if (!item) return '';
    const stageItems = st.items.filter((x) => !x.isGood && (st.stage === 3 ? true : x.stage === st.stage));
    const idxInStage = stageItems.findIndex((x) => x.id === item.id);
    const isRep = Boolean(st.repaired[item.id]);
    const hintOpen = Boolean(st.hintsOpen[item.id]);
    const curVal = st.fixes[item.id] != null ? st.fixes[item.id] : '';

    return `
      <div id="ig-pop-${st.rid}" class="ig-pop" onclick="event.stopPropagation()" style="top:${st.popTop || 120}px;left:${st.popLeft || 20}px;">
        <div class="ig-pop-top">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;">
            <span class="ig-cat-pill ig-cat-${esc(item.category)}">(${item.id}) ${esc(item.category)}</span>
            <span class="ig-pop-title">${item.isGood ? 'Điểm sáng trong bài' : (item.stage === 1 ? 'Bước 1 · Sửa cho đúng' : 'Bước 2 · Nâng cấp 7.5+')}</span>
          </div>
          <div class="ig-pop-nav">
            ${!item.isGood && stageItems.length > 1 ? `
              <button type="button" class="ig-btn ig-pop-nbtn" onclick="window.IeltsGrader._ui.step('${st.rid}',-1)" title="Điểm trước">‹</button>
              <span style="font-size:11px;font-variant-numeric:tabular-nums;color:var(--ink-3,#736d63);padding:0 2px;">${Math.max(1, idxInStage + 1)}/${stageItems.length}</span>
              <button type="button" class="ig-btn ig-pop-nbtn" onclick="window.IeltsGrader._ui.step('${st.rid}',1)" title="Điểm sau">›</button>
            ` : ''}
            <button type="button" class="ig-btn ig-pop-nbtn" onclick="window.IeltsGrader._ui.close('${st.rid}')" aria-label="Đóng">${SVG_ICONS.close}</button>
          </div>
        </div>

        <p class="ig-pop-desc">${esc(item.issueVi)}</p>

        ${!item.isGood ? `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:6px;border-top:1px solid var(--border,#e5dfd2);">
            <span style="font-size:12px;font-weight:700;color:var(--accent,#2d5a3e);">${item.stage === 1 ? 'Tự viết lại cụm/câu cho đúng:' : 'Tự viết lại theo hướng Band 7.5+:'}</span>
            <button type="button" class="ig-btn" onclick="window.IeltsGrader._ui.toggleHint('${st.rid}',${item.id})" style="border:none;background:none;font-size:11.5px;font-weight:700;color:var(--ink-3,#736d63);padding:0;">
              ${hintOpen ? 'Ẩn gợi ý' : 'Cần gợi ý?'}
            </button>
          </div>
          ${hintOpen ? `<div class="ig-pop-hint">${esc(item.hintVi)}</div>` : ''}
          <textarea id="ig-ta-${st.rid}" class="ig-pop-ta" rows="2" placeholder="Gõ câu em tự sửa tại đây..." oninput="window.IeltsGrader._ui.draft('${st.rid}',${item.id},this.value)">${esc(curVal)}</textarea>
          ${st.popErr ? `<div class="ig-pop-err">${esc(st.popErr)}</div>` : ''}
          <div class="ig-pop-foot">
            ${isRep
              ? `<button type="button" class="ig-btn" onclick="window.IeltsGrader._ui.revert('${st.rid}',${item.id})" style="border:none;background:none;font-size:11.5px;font-weight:700;color:var(--ink-3,#736d63);padding:0;">Hoàn tác</button>`
              : `<span style="font-size:11px;color:var(--ink-3,#736d63);">Sửa xong sẽ đối chiếu trực tiếp trên bài</span>`
            }
            <button type="button" class="ig-btn ig-cta" onclick="window.IeltsGrader._ui.save('${st.rid}',${item.id})">
              <span>${isRep ? 'Cập nhật & sang điểm kế' : 'Lưu & sang điểm kế'}</span>${SVG_ICONS.arrowRight}
            </button>
          </div>
        ` : `
          <div style="padding:8px 10px;border-radius:9px;background:var(--ig-good-bg);color:var(--ig-good);font-size:12px;font-weight:600;">Giữ nguyên cách diễn đạt tốt này khi hoàn thiện Bản 2.</div>
        `}
      </div>
    `;
  }

  function renderRubricMatrixHtml(st) {
    const report = st.report;
    const critOrder = report.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const v2 = st.v2Report;

    return `
      <div class="ig-rubric-grid">
        ${critOrder.map((k) => {
          const c = report.criteria?.[k] || {};
          const v2c = v2?.criteria?.[k];
          const short = c.short || k.toUpperCase();
          const band = v2c?.band != null ? v2c.band : c.band;
          const color = catVarColor(short);
          const subs = buildFallbackSubScores(report, k, c);
          const errCount = st.items.filter((it) => !it.isGood && it.category === short).length;
          const goodList = (c.goodVi && c.goodVi.length) ? c.goodVi : [];
          const fixList = (c.fixVi && c.fixVi.length) ? c.fixVi : [];

          return `
            <article id="ig-rcard-${st.rid}-${short}" class="ig-rcard">
              <div style="display:flex;flex-direction:column;gap:11px;">
                <div class="ig-rcard-head">
                  <div style="min-width:0;">
                    <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                      <span class="ig-cat-pill ig-cat-${esc(short)}">${esc(short)}</span>
                      <h4 class="ig-rcard-title">${esc(c.label || short)}</h4>
                    </div>
                    ${c.commentVi ? `<p class="ig-rcard-sub">${esc(c.commentVi)}</p>` : ''}
                  </div>
                  <div class="ig-rcard-score">
                    ${band == null ? '—' : (v2c && c.band != null && v2c.band !== c.band ? `${c.band}→${v2c.band}` : `${band}.0`)}
                  </div>
                </div>

                ${renderBandSegsHtml(band, color)}

                <div class="ig-subs">
                  ${subs.map((sub) => {
                    const pct = Math.max(10, Math.min(100, Math.round((Number(sub.score) / 9) * 100)));
                    const weak = Number(sub.score) < 6.0;
                    return `
                      <div class="ig-sub-row">
                        <div class="ig-sub-top">
                          <span>${esc(sub.label)}</span>
                          <strong class="${weak ? 'is-weak' : ''}">${Number(sub.score).toFixed(1)}</strong>
                        </div>
                        <div class="ig-sub-track">
                          <div class="ig-sub-fill" style="width:${pct}%;background:${weak ? 'var(--ig-gra)' : color};"></div>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>

                ${c.blockerVi ? `
                  <div class="ig-rcard-blocker">
                    <span style="color:var(--ig-tr);margin-top:1px;flex-shrink:0;">${SVG_ICONS.info}</span>
                    <span><strong style="color:var(--ink,#1f1e1b);">Rào cản +0.5 Band:</strong> ${esc(c.blockerVi)}</span>
                  </div>
                ` : ''}

                ${(goodList.length || fixList.length) ? `
                  <div class="ig-rcard-cols">
                    <div>
                      <div class="ig-rcard-clbl is-good">${SVG_ICONS.check}<span>Điểm làm tốt</span></div>
                      <ul class="ig-rcard-ul">${goodList.map((g) => `<li>${esc(g)}</li>`).join('') || '<li>Giữ được độ rõ ý cơ bản.</li>'}</ul>
                    </div>
                    <div>
                      <div class="ig-rcard-clbl is-fix">${SVG_ICONS.arrowDown}<span>Cần khắc phục</span></div>
                      <ul class="ig-rcard-ul">${fixList.map((f) => `<li>${esc(f)}</li>`).join('') || '<li>Rà soát thêm lỗi nhỏ để bứt band.</li>'}</ul>
                    </div>
                  </div>
                ` : ''}
              </div>

              ${(c.nextStepVi || errCount > 0) ? `
                <div class="ig-rcard-foot">
                  <span>${c.nextStepVi ? `<strong>Hướng bứt:</strong> ${esc(c.nextStepVi)}` : ''}</span>
                  ${errCount > 0 ? `<button type="button" class="ig-btn ig-cta-ghost" onclick="window.IeltsGrader._ui.jumpCat('${st.rid}','${esc(short)}')">Soi ${errCount} lỗi ↑</button>` : ''}
                </div>
              ` : ''}
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderVocabTableHtml(st) {
    const upgrades = st.report?.upgrades || [];
    if (!upgrades.length) {
      return `<div class="ig-overall">Chưa có mục từ vựng nâng cấp riêng — hãy hoàn thành Bước 1 &amp; 2 ngay trên tờ giấy bài làm.</div>`;
    }
    return `
      <div class="ig-vtable-wrap">
        <table class="ig-vtable">
          <thead>
            <tr>
              <th>Em đã dùng</th>
              <th>Gợi ý nâng cấp Band 7.5–8.0+</th>
              <th>Lý do ghi điểm</th>
            </tr>
          </thead>
          <tbody>
            ${upgrades.map((u) => `
              <tr>
                <td>"${esc(u.original)}"</td>
                <td><strong>${esc(u.upgraded)}</strong></td>
                <td>${esc(u.noteVi || '')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function buildReportInnerHtml(st) {
    const report = st.report;
    const opts = st.opts || {};
    const isAi = report.engine && !String(report.engine).startsWith('local');
    const modeTags = [];
    if (report.dualJudge) modeTags.push('Dual-Judge');
    if (report.vision) modeTags.push('Vision');
    if (report.languageTool) modeTags.push('LanguageTool');
    if (report.nativeAudio) modeTags.push('Native Audio');
    if (report.deepPronunciation?.provider === 'azure_pronunciation_f0') modeTags.push('Azure IPA');
    if (report.deepPronunciation?.provider === 'hf_wav2vec2_phoneme') modeTags.push('Wav2Vec2 IPA');
    if (report.deepPronunciation?.provider === 'gemini_native_audio_ipa') modeTags.push('Audio IPA');
    const engineLabel = isAi
      ? `AI Examiner V2 · ${modeTags.length ? modeTags.join(' + ') : String(report.engine).split(':')[0].toUpperCase()}`
      : 'Chuẩn IELTS Cục Bộ (Cambridge Caps)';

    const critOrder = report.skill === 'speaking' ? ['fc', 'lr', 'gra', 'pr'] : ['tr', 'cc', 'lr', 'gra'];
    const tel = report.telemetry || {};
    const subMeta = report.skill === 'speaking'
      ? `${tel.wordCount || 0} từ · ${tel.durationSec || 0}s · ${tel.wpm || 0} WPM${tel.hasAudio ? ' · Audio' : ' · Gõ chữ'}`
      : `${tel.wordCount || 0} từ · ${tel.paragraphCount || 0} đoạn · ${tel.sentenceCount || 0} câu`;

    const s1Items = st.items.filter((x) => !x.isGood && x.stage === 1);
    const s2Items = st.items.filter((x) => !x.isGood && x.stage === 2);
    const s1Done = s1Items.filter((x) => st.repaired[x.id]).length;
    const s2Done = s2Items.filter((x) => st.repaired[x.id]).length;
    const s1Complete = s1Items.length === 0 || s1Done >= s1Items.length;
    const s2Complete = s2Items.length === 0 || s2Done >= s2Items.length;
    const v2 = st.v2Report;
    const displayOverall = v2?.overall != null ? v2.overall : (report.overall ?? report.overallBand ?? 5.0);
    const hasRawText = Boolean(String(tel.rawText || '').trim()) || (Array.isArray(tel.wordStamps) && tel.wordStamps.length >= 3);

    return `
      <!-- 1. EXECUTIVE SUMMARY HEADER -->
      <div class="ig-head">
        <div class="ig-head-left">
          <div class="ig-head-meta">
            <span class="ig-engine-pill ${isAi ? 'is-ai' : ''}">${esc(engineLabel)}</span>
            <span>${esc(subMeta)}</span>
          </div>
          <h3 class="ig-head-title">${esc(opts.title || (report.skill === 'speaking' ? 'Báo cáo chấm IELTS Speaking' : 'Báo cáo chấm IELTS Writing'))}</h3>
          ${report.overallCommentVi ? `<p class="ig-head-sub">${esc(report.overallCommentVi)}</p>` : ''}
        </div>
        <div class="ig-band-badge ${bandToneClass(displayOverall)}">
          <span class="ig-band-lbl">${v2 ? 'Band Bản 2' : 'Band ước tính'}</span>
          <span class="ig-band-num">${Number(displayOverall).toFixed(1)}</span>
          ${v2 && report.overall != null ? `<span class="ig-band-delta">V1 ${Number(report.overall).toFixed(1)} → ${Number(v2.overall).toFixed(1)}</span>` : ''}
        </div>
      </div>

      <!-- 4 CLICKABLE SEGMENTED SUMMARY BARS -->
      <div class="ig-top4">
        ${critOrder.map((k) => {
          const c = report.criteria?.[k] || {};
          const v2c = v2?.criteria?.[k];
          const short = c.short || k.toUpperCase();
          const b = v2c?.band != null ? v2c.band : c.band;
          return `
            <button type="button" class="ig-btn ig-top4-btn" onclick="window.IeltsGrader._ui.scrollCrit('${st.rid}','${esc(short)}')">
              <div class="ig-top4-row">
                <div style="display:flex;align-items:center;gap:6px;min-width:0;">
                  <span class="ig-cat-pill ig-cat-${esc(short)}">${esc(short)}</span>
                  <span class="ig-top4-name">${esc(c.label || short)}</span>
                </div>
                <span class="ig-top4-val">${b == null ? '—' : (v2c && c.band != null && v2c.band !== c.band ? `${c.band}→${v2c.band}` : `${b}.0`)}</span>
              </div>
              ${renderBandSegsHtml(b, catVarColor(short))}
            </button>
          `;
        }).join('')}
      </div>

      ${report.nextBandBlockerVi ? `
        <div class="ig-blocker-strip">
          <span class="ig-blocker-ico">${SVG_ICONS.target}</span>
          <div><strong>Điểm nghẽn #1 để bứt Band:</strong> ${esc(report.nextBandBlockerVi)}</div>
        </div>
      ` : ''}

      ${report.capsApplied?.length ? `
        <div class="ig-caps-box">
          <div class="ig-caps-title">Quy tắc khóa trần Giám khảo đã kích hoạt (${report.capsApplied.length})</div>
          ${report.capsApplied.map((cap) => `<div>• ${esc(cap)}</div>`).join('')}
        </div>
      ` : ''}

      <!-- 2. INTERACTIVE ORIGINAL PAPER SHEET (STRICT SEQUENTIAL 2-STAGE REPAIR + DIRECT COMPARE — NO SAMPLE!) -->
      ${hasRawText ? `
        <div id="ig-paper-${st.rid}" class="ig-paper">
          <div class="ig-stepper">
            <div class="ig-step-pills">
              <button type="button" class="ig-btn ig-step-pill ${st.stage === 1 ? 'is-active' : (s1Complete ? 'is-done' : '')}" onclick="window.IeltsGrader._ui.setStage('${st.rid}',1)">
                ${s1Complete ? SVG_ICONS.check : ''}
                <span>1. Sửa cho đúng (${s1Done}/${s1Items.length})</span>
              </button>
              <button type="button" class="ig-btn ig-step-pill ${st.stage === 2 ? 'is-active' : (!s1Complete ? 'is-locked' : (s2Complete && s2Items.length ? 'is-done' : ''))}" onclick="window.IeltsGrader._ui.setStage('${st.rid}',2)">
                ${!s1Complete ? SVG_ICONS.lock : (s2Complete && s2Items.length ? SVG_ICONS.check : '')}
                <span>2. Nâng cấp 7.5+ (${s2Done}/${s2Items.length})</span>
              </button>
              <button type="button" class="ig-btn ig-step-pill ${st.stage === 3 ? 'is-active' : (!s1Complete ? 'is-locked' : '')}" onclick="window.IeltsGrader._ui.setStage('${st.rid}',3)">
                ${!s1Complete ? SVG_ICONS.lock : ''}
                <span>3. So sánh Gốc ↔ Bản sửa</span>
              </button>
            </div>

            ${st.stage === 3 ? `
              <div class="ig-subtab-bar">
                <button type="button" class="ig-btn ig-subtab ${st.compareMode === 'inline' ? 'is-active' : ''}" onclick="window.IeltsGrader._ui.setCompare('${st.rid}','inline')">Đối chiếu trên dòng</button>
                <button type="button" class="ig-btn ig-subtab ${st.compareMode === 'side' ? 'is-active' : ''}" onclick="window.IeltsGrader._ui.setCompare('${st.rid}','side')">So sánh 2 cột</button>
              </div>
            ` : `
              <button type="button" class="ig-btn" onclick="window.IeltsGrader._ui.startStage('${st.rid}')" style="border:none;background:none;font-size:12px;font-weight:700;color:var(--accent,#2d5a3e);display:inline-flex;align-items:center;gap:4px;">
                <span>Sửa lần lượt</span>${SVG_ICONS.arrowRight}
              </button>
            `}
          </div>

          <div class="ig-paper-guide">
            <span>${
              st.stage === 1
                ? 'Bước 1 (Bắt buộc): Bấm vào từng cụm đánh số trên bài để tự vá lỗi sai. Sửa xong hết mới mở Bước 2.'
                : (st.stage === 2
                    ? 'Bước 2 (Đã mở khóa): Bấm vào cụm còn cơ bản để tự nâng cấp từ vựng & cấu trúc lên Band 7.5–8.0+.'
                    : 'Bước 3: Đối chiếu trực tiếp bài gốc (V1) với bài em tự sửa (V2) và chấm lại để đo mức tăng Band.')
            }</span>
          </div>

          ${st.lockNotice ? `<div class="ig-paper-notice">${esc(st.lockNotice)}</div>` : ''}

          ${renderInteractivePaperBody(st)}
          ${renderUnmatchedStageList(st)}

          ${v2 ? `
            <div class="ig-v2-banner">
              <div><strong>Kết quả Bản 2 em tự sửa:</strong> Band ${Number(report.overall || 0).toFixed(1)} → <strong>Band ${Number(v2.overall || 0).toFixed(1)}</strong></div>
              <div style="font-size:11.8px;color:var(--ink-2,#4a463e);">${esc(v2.overallCommentVi || '')}</div>
            </div>
          ` : ''}

          <div class="ig-paper-foot">
            <div class="ig-legend">
              <span><span class="ig-leg-swatch ig-hl-GRA"></span>Ngữ pháp</span>
              <span><span class="ig-leg-swatch ig-hl-TR"></span>${report.skill === 'speaking' ? 'Âm cuối / PR' : (report.mode === 'task1' ? 'Số liệu / TA' : 'Logic / TR')}</span>
              <span><span class="ig-leg-swatch ig-hl-LR"></span>Từ vựng / Nâng cấp</span>
              <span><span class="ig-leg-swatch ig-hl-GOOD"></span>Đã sửa / Điểm sáng</span>
            </div>
            <div>
              ${s1Complete ? `
                <button type="button" class="ig-btn ig-cta" ${st.regrading ? 'disabled' : ''} onclick="window.IeltsGrader._ui.regradeV2('${st.rid}')">
                  <span>${st.regrading ? 'Đang chấm lại Bản 2...' : (v2 ? 'Chấm lại Bản 2 lần nữa' : 'Chấm lại Bản 2 & So điểm')}</span>
                </button>
              ` : `
                <span style="font-size:11.5px;color:var(--ink-3,#736d63);">Hoàn thành Bước 1 (${s1Done}/${s1Items.length}) để mở khóa Bước 2 &amp; So sánh</span>
              `}
            </div>
          </div>

          ${renderPopoverHtml(st)}
        </div>
      ` : ''}

      ${report.skill === 'speaking' ? `
        <div class="ig-tel-strip">
          <span class="ig-tel-chip">Tốc độ: ${tel.wpm || 0} WPM</span>
          ${tel.meanLengthOfRun != null ? `<span class="ig-tel-chip">Chuỗi nói liền (MLR): ${tel.meanLengthOfRun} từ/nhịp</span>` : ''}
          ${tel.functionWordPauses ? `<span class="ig-tel-chip">Khựng tìm từ: ${tel.functionWordPauses}</span>` : ''}
          ${tel.rateStabilityScore != null ? `<span class="ig-tel-chip">Độ đều nhịp: ${tel.rateStabilityScore}/100</span>` : ''}
          ${tel.pitchVarianceSemitones ? `<span class="ig-tel-chip">Ngữ điệu: ${tel.pitchVarianceSemitones} st</span>` : ''}
          ${report.deepPronunciation?.accuracyScore != null ? `<span class="ig-tel-chip">Phát âm IPA: ${report.deepPronunciation.accuracyScore}/100</span>` : ''}
          ${report.deepPronunciation?.finalConsonantScore != null ? `<span class="ig-tel-chip">Âm cuối (IPA): ${report.deepPronunciation.finalConsonantScore}/100</span>` : ''}
        </div>
      ` : ''}

      ${report.deepPronunciation?.mispronouncedWords?.length ? `
        <div class="ig-overall" style="background:var(--ig-tr-bg);border-color:color-mix(in srgb,var(--ig-tr) 24%,transparent);">
          <strong>Luyện phát âm &amp; âm cuối:</strong>
          ${report.deepPronunciation.mispronouncedWords.map((w) => {
            const phs = (w.weakPhonemes || []).map((p) => `/${p.phoneme}/`).join(' ');
            const ipa = w.targetIpa ? ` ${w.targetIpa}` : (phs ? ` ${phs}` : '');
            const detail = w.issueVi || (w.heardAs ? `nghe giống "${w.heardAs}"` : (w.accuracy != null ? `${w.accuracy}%` : w.errorType));
            return `<strong>${esc(w.word)}</strong>${esc(ipa)} (${esc(detail)})`;
          }).join(' · ')}
        </div>
      ` : ''}

      <!-- 3. VISUAL 4-CRITERION RUBRIC MATRIX + VOCAB TABLE (NO FULL SAMPLE!) -->
      <div class="ig-subtabs">
        <div class="ig-subtab-bar">
          <button type="button" class="ig-btn ig-subtab ${st.subTab === 'rubric' ? 'is-active' : ''}" onclick="window.IeltsGrader._ui.setSubTab('${st.rid}','rubric')">Chi tiết 4 tiêu chí</button>
          <button type="button" class="ig-btn ig-subtab ${st.subTab === 'vocab' ? 'is-active' : ''}" onclick="window.IeltsGrader._ui.setSubTab('${st.rid}','vocab')">Từ vựng nâng cấp (${(report.upgrades || []).length})</button>
        </div>
        ${report.calibrationCheck ? `<span style="font-size:11.5px;color:var(--ink-3,#736d63);">${esc(report.calibrationCheck)}</span>` : ''}
      </div>

      <div>
        ${st.subTab === 'vocab' ? renderVocabTableHtml(st) : renderRubricMatrixHtml(st)}
      </div>
    `;
  }

  function rerenderInstance(rid) {
    const st = _UI_STORE[rid];
    if (!st || typeof document === 'undefined') return;
    const host = document.getElementById(rid);
    if (!host) return;
    host.innerHTML = buildReportInnerHtml(st);
    if (st.openId) {
      positionInstancePopover(st);
      const ta = document.getElementById(`ig-ta-${rid}`);
      if (ta && typeof ta.focus === 'function') {
        ta.focus();
        try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (_) {}
      }
    }
  }

  function positionInstancePopover(st) {
    if (typeof document === 'undefined' || !st.openId) return;
    const pop = document.getElementById(`ig-pop-${st.rid}`);
    const paper = document.getElementById(`ig-paper-${st.rid}`);
    const hl = document.getElementById(`ig-hl-${st.rid}-${st.openId}`);
    if (!pop || !paper || !hl) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 640) return;
    const pRect = paper.getBoundingClientRect();
    const hRect = hl.getBoundingClientRect();
    const popW = pop.offsetWidth || 420;
    const top = Math.max(48, (hRect.bottom - pRect.top) + 8);
    let left = (hRect.left - pRect.left) + (hRect.width / 2) - (popW / 2);
    left = Math.max(12, Math.min(left, Math.max(12, pRect.width - popW - 12)));
    st.popTop = Math.round(top);
    st.popLeft = Math.round(left);
    pop.style.top = `${st.popTop}px`;
    pop.style.left = `${st.popLeft}px`;
  }

  const _ui = {
    getState(rid) { return _UI_STORE[rid] || null; },
    setStage(rid, targetStage) {
      const st = _UI_STORE[rid];
      if (!st) return;
      const s1Items = st.items.filter((x) => !x.isGood && x.stage === 1);
      const s1Done = s1Items.filter((x) => st.repaired[x.id]).length;
      const s1Complete = s1Items.length === 0 || s1Done >= s1Items.length;
      if (targetStage > 1 && !s1Complete) {
        st.lockNotice = `Chưa thể chuyển sang Bước ${targetStage}: em cần hoàn thành sửa hết ${s1Items.length - s1Done} lỗi ở Bước 1 (Sửa cho đúng) trước!`;
        rerenderInstance(rid);
        return false;
      }
      st.lockNotice = '';
      st.stage = targetStage;
      st.openId = null;
      rerenderInstance(rid);
      return true;
    },
    setCompare(rid, mode) {
      const st = _UI_STORE[rid];
      if (!st) return;
      st.compareMode = mode === 'side' ? 'side' : 'inline';
      st.openId = null;
      rerenderInstance(rid);
    },
    setSubTab(rid, tab) {
      const st = _UI_STORE[rid];
      if (!st) return;
      st.subTab = tab === 'vocab' ? 'vocab' : 'rubric';
      rerenderInstance(rid);
    },
    open(rid, itemId, ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      const st = _UI_STORE[rid];
      if (!st) return;
      const it = st.items.find((x) => x.id === itemId);
      if (!it) return;
      // Enforce sequential stage lock even if triggered programmatically
      if (it.stage === 2) {
        const s1Items = st.items.filter((x) => !x.isGood && x.stage === 1);
        const s1Complete = s1Items.every((x) => st.repaired[x.id]);
        if (!s1Complete) {
          st.lockNotice = 'Hoàn thành Bước 1 (Sửa cho đúng) trước khi mở Bước 2 (Nâng cấp 7.5+)!';
          rerenderInstance(rid);
          return false;
        }
      }
      st.lockNotice = '';
      st.popErr = '';
      st.openId = itemId;
      rerenderInstance(rid);
      return true;
    },
    close(rid) {
      const st = _UI_STORE[rid];
      if (!st) return;
      st.openId = null;
      st.popErr = '';
      rerenderInstance(rid);
    },
    startStage(rid) {
      const st = _UI_STORE[rid];
      if (!st) return;
      const next = st.items.find((x) => !x.isGood && x.stage === st.stage && !st.repaired[x.id])
        || st.items.find((x) => !x.isGood && x.stage === st.stage);
      if (next) _ui.open(rid, next.id);
    },
    step(rid, delta) {
      const st = _UI_STORE[rid];
      if (!st) return;
      const list = st.items.filter((x) => !x.isGood && (st.stage === 3 ? true : x.stage === st.stage));
      if (!list.length) return;
      const idx = list.findIndex((x) => x.id === st.openId);
      const next = list[(idx + delta + list.length) % list.length];
      _ui.open(rid, next.id);
    },
    draft(rid, itemId, val) {
      const st = _UI_STORE[rid];
      if (!st) return;
      st.fixes[itemId] = val;
      st.popErr = '';
    },
    toggleHint(rid, itemId) {
      const st = _UI_STORE[rid];
      if (!st) return;
      st.hintsOpen[itemId] = !st.hintsOpen[itemId];
      rerenderInstance(rid);
    },
    save(rid, itemId) {
      const st = _UI_STORE[rid];
      if (!st) return false;
      const item = st.items.find((x) => x.id === itemId);
      if (!item || item.isGood) return false;
      const val = String(st.fixes[itemId] || '').trim();
      if (val.length < 2) {
        st.popErr = 'Hãy tự gõ câu/cụm em sửa (hoặc mở "Cần gợi ý?" để xem hướng sửa) rồi bấm lưu nhé!';
        rerenderInstance(rid);
        return false;
      }
      st.popErr = '';
      st.repaired[itemId] = true;

      // Auto-advance sequentially: next item in same stage -> auto-unlock Stage 2 -> auto-open Stage 3 Compare!
      const remSame = st.items.find((x) => !x.isGood && x.stage === st.stage && !st.repaired[x.id]);
      if (remSame) {
        st.openId = remSame.id;
      } else if (st.stage === 1) {
        const s2Items = st.items.filter((x) => !x.isGood && x.stage === 2);
        if (s2Items.length > 0) {
          st.stage = 2;
          st.lockNotice = 'Tuyệt vời! Em đã sửa xong toàn bộ Bước 1 — Bước 2 (Nâng cấp 7.5+) đã tự động mở khóa.';
          st.openId = s2Items[0].id;
        } else {
          st.stage = 3;
          st.openId = null;
          st.lockNotice = 'Hoàn thành! Hãy xem đối chiếu Bài gốc ↔ Bản em tự sửa và bấm Chấm lại Bản 2.';
        }
      } else if (st.stage === 2) {
        st.stage = 3;
        st.openId = null;
        st.lockNotice = 'Hoàn thành cả 2 bước! Đối chiếu trực tiếp Bài gốc ↔ Bản em tự sửa bên dưới và bấm Chấm lại Bản 2.';
      } else {
        st.openId = null;
      }
      rerenderInstance(rid);
      return true;
    },
    revert(rid, itemId) {
      const st = _UI_STORE[rid];
      if (!st) return;
      delete st.repaired[itemId];
      // If reverting a Stage 1 item while on Stage 2/3, smoothly return to Stage 1
      const item = st.items.find((x) => x.id === itemId);
      if (item && item.stage === 1 && st.stage > 1) st.stage = 1;
      rerenderInstance(rid);
    },
    scrollCrit(rid, short) {
      const st = _UI_STORE[rid];
      if (!st || typeof document === 'undefined') return;
      if (st.subTab !== 'rubric') {
        st.subTab = 'rubric';
        rerenderInstance(rid);
      }
      const el = document.getElementById(`ig-rcard-${rid}-${short}`);
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
    jumpCat(rid, short) {
      const st = _UI_STORE[rid];
      if (!st) return;
      const target = st.items.find((x) => !x.isGood && x.category === short && x.stage === st.stage)
        || st.items.find((x) => !x.isGood && x.category === short && x.stage === 1);
      if (typeof document !== 'undefined') {
        const paper = document.getElementById(`ig-paper-${rid}`);
        if (paper && typeof paper.scrollIntoView === 'function') paper.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (target) {
        if (target.stage === 1 && st.stage !== 1) st.stage = 1;
        _ui.open(rid, target.id);
      }
    },
    async regradeV2(rid) {
      const st = _UI_STORE[rid];
      if (!st || st.regrading) return;
      const v2Text = rebuildRepairedText(st);
      if (!v2Text) return;
      st.regrading = true;
      st.stage = 3;
      st.openId = null;
      rerenderInstance(rid);
      try {
        const ctx = st.report._regradeContext || {};
        let newRep = null;
        if (st.report.skill === 'speaking') {
          newRep = await gradeSpeaking({
            part: ctx.part || st.report.telemetry?.part || 2,
            cueTitle: ctx.cueTitle || '',
            cueBullets: ctx.cueBullets || [],
            curriculumContext: ctx.curriculumContext || '',
            text: v2Text,
            acoustic: { hasAudio: false },
          });
        } else {
          newRep = await gradeWriting({
            mode: ctx.mode || st.report.mode || 'essay',
            prompt: ctx.prompt || '',
            imageUrl: ctx.imageUrl || '',
            taskTitle: ctx.taskTitle || '',
            curriculumContext: ctx.curriculumContext || '',
            text: v2Text,
          });
        }
        st.v2Report = newRep;
        st.lockNotice = '';
      } catch (err) {
        st.lockNotice = `Không chấm lại được Bản 2 lúc này: ${err?.message || 'lỗi kết nối'}`;
      } finally {
        st.regrading = false;
        rerenderInstance(rid);
      }
    },
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function' && !global.__igV3DocBound) {
    global.__igV3DocBound = true;
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && (e.target.closest('.ig-pop') || e.target.closest('.ig-hl'))) return;
      Object.keys(_UI_STORE).forEach((rid) => {
        if (_UI_STORE[rid]?.openId) _ui.close(rid);
      });
    });
  }

  function renderExaminerReportHtml(report, opts = {}) {
    injectStyles();
    if (!report) return '';
    const rid = `ig_r_${++_UI_SEQ}`;
    const items = buildSequentialItems(report);
    const hasStage1 = items.some((x) => !x.isGood && x.stage === 1);
    const hasStage2 = items.some((x) => !x.isGood && x.stage === 2);
    const initialStage = hasStage1 ? 1 : (hasStage2 ? 2 : 3);

    const st = {
      rid,
      report,
      opts,
      items,
      stage: initialStage,
      compareMode: 'inline',
      subTab: 'rubric',
      openId: null,
      fixes: Object.create(null),
      repaired: Object.create(null),
      hintsOpen: Object.create(null),
      lockNotice: '',
      popErr: '',
      popTop: 120,
      popLeft: 20,
      regrading: false,
      v2Report: null,
    };
    _UI_STORE[rid] = st;

    return `<div id="${rid}" class="ig-report">${buildReportInnerHtml(st)}</div>`;
  }

  const API = {
    roundIeltsBand,
    analyzeWritingTelemetry,
    analyzeSpeakingTelemetry,
    applyWritingExaminerCaps,
    applySpeakingExaminerCaps,
    gradeWritingLocal,
    gradeSpeakingLocal,
    gradeWriting,
    gradeSpeaking,
    renderLoadingHtml,
    renderExaminerReportHtml,
    _ui,
  };

  global.IeltsGrader = API;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  }
})(typeof window !== 'undefined' ? window : globalThis);
