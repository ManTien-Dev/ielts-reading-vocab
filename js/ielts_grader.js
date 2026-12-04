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
    increace: 'increase',
    decreace: 'decrease',
    significanly: 'significantly',
    dramaticaly: 'dramatically',
    approximatly: 'approximately',
    occured: 'occurred',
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
      fixFn: (h) => h.replace(/\s+of\b/i, ''),
    },
    {
      re: /\bmore\s+(smart|good|bad|big|small|fast|slow|easy|hard|rich|poor|high|low|happy|cheap|strong|weak)\b/gi,
      cat: 'GRA',
      issueVi: 'Sai dạng so sánh hơn của tính từ ngắn (ví dụ "more smart" → "smarter", "more good" → "better").',
      tip: 'Dùng dạng so sánh chuẩn (-er / better / worse).',
    },
    {
      re: /\b(?:can|could|will|would|should|must|may|might)\s+(?:to\s+[a-z]{2,}|is|are|was|were|(?!(?:need|feed|seed|weed|heed|bleed|breed|speed|succeed|exceed|proceed|shed|shred|embed|wed|sled|overfeed|outbreed|mislead|bed|red|med)\b)[a-z]{3,}ed|(?!(?:bring|sing|ring|spring|swing|cling|fling|sting|string|wring|wing|ping|ding|zing|king|thing|being)\b)[a-z]{2,}ing)\b/gi,
      cat: 'GRA',
      issueVi: 'Sau động từ khuyết thiếu (can/should/will/must...) phải dùng động từ nguyên mẫu không "to" (bare infinitive).',
      tip: 'Chuyển động từ ngay sau modal về dạng nguyên mẫu.',
      fixFn: (h) => {
        const m = h.match(/^([a-z]+)\s+(.+)$/i);
        if (!m) return '';
        const mod = m[1];
        const rest = m[2].trim();
        if (/^to\s+/i.test(rest)) return `${mod} ${rest.replace(/^to\s+/i, '')}`;
        if (/^(?:is|are|was|were)$/i.test(rest)) return `${mod} be`;
        if (/ing$/i.test(rest) && rest.length > 4) return `${mod} ${rest.replace(/ing$/i, '')}`;
        if (/ied$/i.test(rest) && rest.length > 4) return `${mod} ${rest.replace(/ied$/i, 'y')}`;
        if (/ed$/i.test(rest) && rest.length > 4) return `${mod} ${rest.replace(/ed$/i, '')}`;
        return '';
      },
    },
    {
      re: /\bthere\s+(?:have|has)\s+(?:a|an|many|much|some|several|numerous|few)\b/gi,
      cat: 'GRA',
      issueVi: 'Lỗi dịch word-by-word "there have/has" (tiếng Việt "có...") — tiếng Anh phải dùng "there is/are".',
      tip: 'Đổi "there have/has" thành "there is/are".',
    },
    {
      re: /\b(?:is|are|was|were)\s+(?:agree|disagree|depend|consist|belong|happen|occur|exist|lack|stay|go|come)\b/gi,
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
      re: /\b(?:he|she|it|this|everybody|everyone|nobody)\s+(?:are|were|have)\b/gi,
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
      re: /\b(?:many|several|numerous|a\s+lot\s+of|two|three|four|five)\s+(?:friend|book|year|day|hour|student|teacher|problem|reason|way|place|city|country|job|skill|benefit|advantage|company|opportunity)(?!\s*-|\s+(?:old|long|wide|term|period|plan|week|day|year|hour|time|life|work|market|sector|growth|policy|policies|system|systems|group|groups|organization|organizations|opportunity|opportunities|center|centre|area|areas|program|programme|course|courses|trip|trips|flight|flights|break|shift|gap|cost|costs|price|prices|level|levels|rate|rates|issue|issues|service|services|skill|skills|benefit|benefits|worker|workers|student|students|teacher|teachers|member|members|owner|owners|driver|drivers|user|users|data|report|study|survey|project|bill|law|rule|tax|fund|grant|loan|aid)\b)\b/gi,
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
      re: /\b(?:how\s+many|how\s+much)\s+(?!.*\b(?:are|is|were|was|been|be|keep|start|stop|enjoy|avoid|finish|continue|spend)\b)[a-z]+(?:\s+[a-z]+){0,1}\s+(?!(?:bring|during|something|everything|nothing|anything|morning|evening|building|housing|funding|training|spending|living|working)\b)[a-z]{3,}ing\b/gi,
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
    {
      re: /\b\d[\d.,]*\s+(?:millions|billions|thousands|hundreds)\b/gi,
      cat: 'GRA',
      issueVi: 'Đơn vị triệu/nghìn/trăm đi ngay sau số đếm cụ thể KHÔNG thêm -s (ví dụ "15 millions" → "15 million").',
      tip: 'Bỏ đuôi -s sau số đếm cụ thể (15 million, 2 thousand...).',
      fixFn: (h) => h.replace(/s$/i, ''),
    },
    {
      re: /\b(?:as\s+)?a\s+same\b/gi,
      cat: 'GRA',
      issueVi: 'Tính từ "same" luôn đi với mạo từ xác định "the" ("the same"), không dùng "a same".',
      tip: 'Đổi thành "the same" (ví dụ: "at the same level / with the same figure").',
      fixFn: (h) => h.replace(/\ba\s+same\b/i, 'the same'),
    },
    {
      re: /\b(?:two|three|four|five|six|several|many|various)\s+(?:different\s+)?(?:kind|type|sort|way|sector|reason)\s+of\b/gi,
      cat: 'GRA',
      issueVi: 'Sau từ chỉ số lượng nhiều (two/three/four/many/different), danh từ đứng sau phải chia số nhiều (-s).',
      tip: 'Thêm -s vào danh từ (ví dụ: "four different kinds of", "many types of").',
    },
    {
      re: /\bhugh\s+(?:gap|number|amount|increase|decrease|rise|drop|difference|impact|role|problem|change|part|share)\b/gi,
      cat: 'LR',
      issueVi: 'Lỗi chính tả "hugh" (tên riêng) thay vì tính từ "huge" (rất lớn).',
      tip: 'Đổi "hugh" thành "huge" (hoặc "substantial / considerable" trong văn học thuật).',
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
    /\b(although|though|even though|whereas|while|unless|provided that|whether|despite|in spite of|however)\b/i,
    /\b(which|who|whom|whose|whereby|in which|that\s+(?:is|are|was|were|can|could|will|would|may|might|has|have|had|leads?|causes?|creates?|allows?|enables?))\b/i,
    /\b(when|whenever|since|because|before|after|until|once|as soon as|so that|as\s+(?:it|they|he|she|we|the|this|that)\s+[a-z]{3,})\b/i,
    /\b(if\s+[^,.]{4,60},\s*(?:they|we|it|people|governments?|companies|students|workers|this|that|there|he|she|i)\s+(?:will|would|could|may|might|can))\b/i,
    /,\s*(?:thereby\s+)?[a-z]{4,}ing\b/i, // participial clause ", leading to..." / ", thereby reducing..."
    /\b(not only\b.+\bbut also|the more\b.+\bthe more|had\s+\w+\s+\w+ed|were\s+\w+\s+to)\b/i,
    /\b(?:twice|three times|four times|more|less|higher|lower|bigger|smaller)\s+(?:as\s+\w+\s+as|than)\b/i,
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
      .split(/(?<=[.!?]["')\]”’]*)\s+(?=[A-Z"'(])/)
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
          const cleanHit = hit.trim();
          const sampleFix = typeof rule.fixFn === 'function' ? String(rule.fixFn(cleanHit) || '').trim() : '';
          issues.push({
            original: cleanHit,
            category: rule.cat,
            issueVi: rule.issueVi,
            hintVi: rule.tip,
            ruleLines: [rule.issueVi, rule.tip].filter(Boolean),
            fix: sampleFix,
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

      // Comma splice check: ", however," or ", however " without semicolon/period
      const spliceMatches = String(text || '').match(/[a-z0-9]{2,},\s*(?:however|therefore|moreover|furthermore|consequently)\b(?:\s*,)?/gi) || [];
      spliceMatches.slice(0, 2).forEach((hit) => {
        const cleanHit = hit.trim();
        const fixedHit = cleanHit.replace(',', ';').replace(/(however|therefore|moreover|furthermore|consequently)(?!\s*,)/i, '$1,');
        issues.push({
          original: cleanHit,
          category: 'GRA',
          titleVi: 'Dấu câu (Comma splice)',
          questionLines: [
            `Cụm \`${cleanHit}\` đang dùng dấu phẩy (,) để nối 2 mệnh đề độc lập.`,
            'Trước từ nối như `however / therefore` ở giữa 2 mệnh đề cần đổi thành dấu gì?',
          ],
          ruleLines: [
            'Các trạng từ nối (`however, therefore, moreover, consequently`) không thể nối 2 câu chỉ bằng dấu phẩy.',
            'VD: `...in 1960; however, these declined...` hoặc `...in 1960. However, these declined...`',
            '→ Dùng dấu chấm (.) hoặc dấu chấm phẩy (;) trước từ nối, rồi thêm dấu phẩy (,) ngay sau nó.',
          ],
          formula: 'Clause 1; however, Clause 2  |  Clause 1. However, Clause 2',
          issueVi: 'Lỗi dấu câu (comma splice): trước "however / therefore / consequently..." nối 2 mệnh đề độc lập cần dấu chấm (.) hoặc chấm phẩy (;).',
          fix: fixedHit,
          isMechanics: true,
        });
      });

      // Semicolon right after sentence-opening linking adverb (e.g. "Moreover; Healthcare...")
      const semiLinkerRe = /(?:^|[.!?]\s+|\n\s*\n+)(However|Moreover|Furthermore|Therefore|Nevertheless|Consequently)\s*;/g;
      let semiHits = 0;
      let sm;
      while ((sm = semiLinkerRe.exec(String(text || ''))) !== null && semiHits < 2) {
        const orig = `${sm[1]};`;
        const key = `SEMI_LNK:${orig.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          semiHits++;
          issues.push({
            original: orig,
            category: 'GRA',
            titleVi: 'Dấu câu sau từ nối',
            questionLines: [
              `Ngay sau từ nối đầu câu \`${sm[1]}\` trong \`${orig}\` đang dùng dấu chấm phẩy (;).`,
              'Sau từ nối mở đầu câu cần đổi thành dấu câu nào?',
            ],
            ruleLines: [
              'Dấu chấm phẩy (`;`) chỉ dùng để nối 2 mệnh đề độc lập hoàn chỉnh, không đặt ngay sau 1 từ nối đứng đầu câu.',
              `VD: \`${sm[1]}, healthcare was...\``,
              '→ Luôn dùng dấu phẩy (,) ngay sau `Moreover / However / Furthermore / Therefore` ở đầu câu.',
            ],
            formula: `${sm[1]}, + S + V`,
            issueVi: `Dùng sai dấu chấm phẩy (;) ngay sau từ nối đầu câu "${sm[1]}" — cần đổi thành dấu phẩy (,).`,
            fix: `${sm[1]},`,
            isMechanics: true,
          });
        }
      }

      const srcTxt = String(text || '').replace(/\r\n?/g, '\n');

      // 2b. Lowercase paragraph start (e.g. "to pure clean water...")
      const paraStarts = srcTxt.split(/\n\s*\n+/);
      let lcParaHits = 0;
      paraStarts.forEach((p) => {
        if (lcParaHits >= 2) return;
        const m = p.trim().match(/^([a-z][a-z']*(?:\s+[a-zA-Z']+){0,3})/);
        if (m && m[1]) {
          const orig = m[1].trim();
          const fixed = orig.charAt(0).toUpperCase() + orig.slice(1);
          const key = `CAP_PARA:${orig.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            lcParaHits++;
            issues.push({
              original: orig,
              category: 'GRA',
              titleVi: 'Viết hoa đầu câu',
              questionLines: [
                `Đầu đoạn đang viết thường \`${orig}\` (và kiểm tra xem có bị sót chủ ngữ trước \`${orig.split(' ')[0]}\` không?).`,
                'Chữ cái đầu tiên của câu/đoạn cần sửa lại thế nào?',
              ],
              ruleLines: [
                'Mọi câu và đoạn văn trong IELTS Writing bắt buộc viết hoa chữ cái đầu tiên.',
                'VD: `Access to clean water...` (không viết `to pure clean water...`).',
                '→ Kiểm tra kỹ chữ đầu đoạn để tránh mất điểm lỗi cơ bản ở tiêu chí GRA.',
              ],
              formula: 'Đầu câu / Đầu đoạn → Viết hoa chữ cái đầu (A–Z)',
              issueVi: `Chữ đầu câu/đoạn "${orig}" chưa viết hoa.`,
              fix: fixed,
              isMechanics: true,
            });
          }
        }
      });

      // 2c. Lowercase word right after a period (broken fragment / missing capitalization: "...clean. can result")
      const afterDotRe = /\b([a-z]{2,})\.\s+([a-z][a-z']*(?:\s+[a-zA-Z']+){0,2})/g;
      const ABBREV_OK = new Set(['etc', 'eg', 'ie', 'vs', 'dr', 'mr', 'mrs', 'ms', 'st', 'no', 'fig', 'approx']);
      let afterDotHits = 0;
      let dm;
      while ((dm = afterDotRe.exec(srcTxt)) !== null && afterDotHits < 2) {
        if (ABBREV_OK.has(dm[1].toLowerCase())) continue;
        const orig = dm[0].trim();
        const capNext = dm[2].charAt(0).toUpperCase() + dm[2].slice(1);
        const key = `CAP_DOT:${orig.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          afterDotHits++;
          issues.push({
            original: orig,
            category: 'GRA',
            titleVi: 'Dấu câu & Viết hoa',
            questionLines: [
              `Ngay sau dấu chấm trong \`${orig}\` đang viết thường \`${dm[2].split(' ')[0]}\`.`,
              'Đây là câu mới (cần viết hoa) hay vế nối tiếp bị chấm đứt giữa chừng (cần đổi dấu chấm thành dấu phẩy / mệnh đề quan hệ)?',
            ],
            ruleLines: [
              'Sau dấu chấm (.) bắt buộc bắt đầu một câu hoàn chỉnh (có S + V) và viết hoa chữ cái đầu.',
              'Nếu vế sau thiếu chủ ngữ (VD: `. can result...`), đừng ngắt bằng dấu chấm — hãy nối trực tiếp bằng mệnh đề quan hệ (`which can...`) hoặc dấu phẩy.',
              '→ Chấm ngắt giữa chừng + không viết hoa sẽ tạo câu cụt (fragment), kéo tụt GRA.',
            ],
            formula: '...clean, which can...  |  ...clean. This can...',
            issueVi: `Lỗi dấu câu / không viết hoa sau dấu chấm ("${orig}").`,
            fix: `${dm[1]}. ${capNext}`,
            isMechanics: true,
          });
        }
      }

      // 2d. Missing comma after sentence-opening linking adverb (e.g. "However all this debate")
      const openLinkerRe = /(?:^|[.!?]\s+|\n\s*\n+)(However|Moreover|Furthermore|Therefore|Nevertheless|Consequently|In addition|For example|For instance|On the other hand|In contrast|Overall|First of all|Secondly|Finally)\s+([a-zA-Z][a-z']*(?:\s+[a-zA-Z']+){0,2})/g;
      let linkerHits = 0;
      let lm;
      while ((lm = openLinkerRe.exec(srcTxt)) !== null && linkerHits < 2) {
        const orig = `${lm[1]} ${lm[2]}`.trim();
        const key = `COMMA_LNK:${orig.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          linkerHits++;
          issues.push({
            original: orig,
            category: 'GRA',
            titleVi: 'Dấu câu — Thiếu dấu phẩy',
            questionLines: [
              `Sau từ nối mở đầu câu \`${lm[1]}\` trong \`${orig}\` đang thiếu dấu gì?`,
              'Thêm dấu câu ở vị trí nào để tách rõ trạng từ nối với mệnh đề chính?',
            ],
            ruleLines: [
              'Khi các từ nối (`However, Therefore, Moreover, Overall, In addition...`) đứng đầu câu, bắt buộc có dấu phẩy (,) ngay phía sau.',
              `VD: \`${lm[1]}, ${lm[2]}...\``,
              '→ Thói quen đặt dấu phẩy chuẩn sau từ nối giúp bài đọc mạch lạc và giữ điểm GRA.',
            ],
            formula: `${lm[1]}, + S + V`,
            issueVi: `Thiếu dấu phẩy (,) ngay sau từ nối đầu câu "${lm[1]}".`,
            fix: `${lm[1]}, ${lm[2]}`,
            isMechanics: true,
          });
        }
      }

      // 2e. Accidental consecutive word duplication (e.g. "is is", "the the")
      const dupWordRe = /\b(is|are|was|were|the|a|an|to|of|in|on|for|and|that|it|they|we|he|she)\s+\1\b/gi;
      let dupHits = 0;
      let wm;
      while ((wm = dupWordRe.exec(srcTxt)) !== null && dupHits < 2) {
        const orig = wm[0];
        const key = `DUP_W:${orig.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          dupHits++;
          issues.push({
            original: orig,
            category: 'GRA',
            titleVi: 'Lặp từ đánh máy',
            questionLines: [
              `Cụm \`${orig}\` đang bị gõ lặp 2 lần liên tiếp.`,
              'Sửa lại thành cụm đúng nào (kiểm tra xem có phải gõ nhầm từ \`it is\` không)?',
            ],
            ruleLines: [
              'Lỗi gõ lặp từ liên tiếp (`is is`, `the the`) thường xảy ra khi viết nhanh dưới áp lực thời gian.',
              '→ Luôn rà lại 2 phút cuối bài để xóa từ gõ lặp hoặc sửa `is is` → `it is`.',
            ],
            formula: orig.toLowerCase() === 'is is' ? 'it is + ...' : `Xóa 1 từ \`${wm[1]}\` bị lặp`,
            issueVi: `Gõ lặp từ liên tiếp ("${orig}").`,
            fix: orig.toLowerCase() === 'is is' ? 'it is' : wm[1],
            isMechanics: true,
          });
        }
      }

      // 2f. Direct question ending with period "." instead of "?" (e.g. "; what will happen if ... lives.")
      const qDotRe = /(?:^|[.!?;]\s+)((?:what|why|how|who|where|when)\s+(?:will|would|can|could|should|do|does|did|is|are|was|were)\b[^.!?\n]{8,240})\./gi;
      const qm = qDotRe.exec(srcTxt);
      if (qm && qm[1]) {
        const fullQ = `${qm[1].trim()}.`;
        const shortSnippet = fullQ.length > 90 ? fullQ.slice(-52).replace(/^\S*\s+/, '') : fullQ;
        const targetText = fullQ.length <= 120 ? fullQ : shortSnippet;
        const key = `QMARK:${targetText.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          issues.push({
            original: targetText,
            category: 'GRA',
            titleVi: 'Dấu câu — Thiếu dấu ?',
            questionLines: [
              'Đây là một câu hỏi trực tiếp nhưng cuối câu lại đang kết thúc bằng dấu chấm (.).',
              'Cuối câu hỏi trực tiếp cần đổi dấu chấm thành dấu gì?',
            ],
            ruleLines: [
              'Câu hỏi trực tiếp (bắt đầu bằng `what will / why do / how can / who are...`) phải kết thúc bằng dấu chấm hỏi `?`.',
              'VD: `What will happen if someone forces us to pay for the air we breathe?`',
              '→ Nếu đứng sau dấu `;`, viết thành câu riêng bắt đầu viết hoa và kết thúc bằng `?`.',
            ],
            formula: 'Wh-word + aux + S + V ... ?',
            issueVi: 'Câu hỏi trực tiếp kết thúc bằng dấu chấm (.) thay vì dấu chấm hỏi (?).',
            fix: targetText.replace(/\.$/, '?'),
            isMechanics: true,
          });
        }
      }
    }

    return issues;
  }

  /* =========================================================================
     1. OBJECTIVE TELEMETRY EXTRACTORS (CODE COUNTS EVERYTHING — NEVER LLM)
     ========================================================================= */

  function normalizeSoftLineWraps(text) {
    const src = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!src || !src.includes('\n')) return src;
    const blocks = src.split(/\n[ \t]*\n+/);
    const outBlocks = blocks.map((blk) => {
      const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length <= 1) return lines[0] || '';
      const midBreaks = lines.slice(0, -1).filter((l) => !/[.!?]["')\]”’]*$/.test(l)).length;
      const isHardWrapped = midBreaks >= 1 && (midBreaks / (lines.length - 1)) >= 0.35;
      const avgLen = lines.reduce((s, l) => s + l.length, 0) / lines.length;
      const merged = [lines[0]];
      for (let i = 1; i < lines.length; i++) {
        const prev = lines[i - 1];
        const curr = lines[i];
        const prevEndsSent = /[.!?]["')\]”’]*$/.test(prev);
        const currStartsCap = /^[A-Z]/.test(curr);
        const isTrueParaBreak = prevEndsSent && currStartsCap && (!isHardWrapped || prev.length < avgLen * 0.78);
        if (isTrueParaBreak) {
          merged.push('\n\n' + curr);
        } else {
          merged[merged.length - 1] += ' ' + curr;
        }
      }
      return merged.join('');
    });
    return outBlocks.filter(Boolean).join('\n\n');
  }

  function analyzeWritingTelemetry(text, promptText, opts = {}) {
    const raw = normalizeSoftLineWraps(text);
    const low = raw.toLowerCase();
    const words = tokenizeWords(raw);
    const wordCount = opts.mode === 'task1'
      ? (raw ? raw.split(/\s+/).filter(Boolean).length : 0)
      : words.length;
    const paragraphs = raw.split(/\n\s*\n+/).map((p) => p.trim()).filter((p) => tokenizeWords(p).length >= 5);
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
      originalText: String(text || '').replace(/\r\n?/g, '\n').trim().slice(0, 5000),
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
      const hasExplicitOverviewMarker = /(?:^|\n)\s*(?:overall|in\s+general|in\s+summary|to\s+sum\s+up|to\s+summari[sz]e|it\s+is\s+(?:clear|evident)\s+that)\b[^.\n]{35,}/i.test(tel.rawText || '');
      if (!hasExplicitOverviewMarker) {
        tr = capCrit('TA', tr, 6, 'TA ≤ 6.0: Chưa có đoạn Overview rõ ràng (ví dụ "Overall, ...") nên chưa thể đạt Band 7.0+ ở tiêu chí TA (vẫn giữ mức 6.0 nếu mô tả xu hướng & so sánh tốt).');
      }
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
      } else if (tel.wordCount < 90) {
        tr = capCrit('TA', tr, 4, `TA ≤ 4.0: Thiếu độ dài nghiêm trọng (${tel.wordCount}/150 từ).`, true);
        cc = Math.min(cc, 5); lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 110) {
        tr = capCrit('TA', tr, 5, `TA ≤ 5.0: Bài viết quá ngắn (${tel.wordCount}/150 từ) — thiếu dữ liệu minh họa.`, true);
        cc = Math.min(cc, 6); lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 130) {
        tr = capCrit('TA', tr, 6, `TA ≤ 6.0: Bài viết hơi ngắn (${tel.wordCount}/150 từ) — hạn chế chiều sâu so sánh để đạt Band 7+.`);
      }
    } else {
      if (tel.wordCount < 80) {
        tr = capCrit('TR', tr, 3, `TR ≤ 3.0: Bài Essay quá ngắn (${tel.wordCount}/250 từ) — không đủ bằng chứng chấm.`, true);
        cc = Math.min(cc, 4); lr = Math.min(lr, 4); gra = Math.min(gra, 4);
      } else if (tel.wordCount < 140) {
        tr = capCrit('TR', tr, 4, `TR ≤ 4.0: Thiếu độ dài nghiêm trọng (${tel.wordCount}/250 từ).`, true);
        cc = Math.min(cc, 5); lr = Math.min(lr, 5); gra = Math.min(gra, 5);
      } else if (tel.wordCount < 185) {
        tr = capCrit('TR', tr, 5, `TR ≤ 5.0: Chưa đủ độ dài phát triển ý (${tel.wordCount}/250 từ).`, true);
        cc = Math.min(cc, 6); lr = Math.min(lr, 6); gra = Math.min(gra, 6);
      } else if (tel.wordCount < 220) {
        tr = capCrit('TR', tr, 6, `TR ≤ 6.0: Bài viết hơi ngắn (${tel.wordCount}/250 từ) — hạn chế chiều sâu phát triển luận điểm để đạt Band 7+.`);
      }
    }

    // 4. Paragraphing & Cohesion ceilings (May 2023: Task 1 Band 7 CC does NOT mandate 3+ paragraphs; Task 2 does!)
    if (!isBody) {
      if (isTask1) {
        if (tel.wordCount >= 110 && tel.paragraphCount < 2) {
          cc = capCrit('CC', cc, 6, 'CC ≤ 6.0: Bài Task 1 viết thành 1 khối duy nhất — nên tách đoạn (Intro / Overview / Body) để đạt Band 7–8.');
        }
      } else {
        if (tel.wordCount >= 120 && tel.paragraphCount < 2) {
          cc = capCrit('CC', cc, 5, 'CC ≤ 5.0: Bài Task 2 viết thành 1 khối duy nhất, chưa chia đoạn (Intro / Body / Conclusion).', true);
        } else if (tel.wordCount >= 180 && tel.paragraphCount < 3) {
          cc = capCrit('CC', cc, 6, `CC ≤ 6.0: Mới có ${tel.paragraphCount} đoạn — bài IELTS Task 2 chuẩn Band 7+ cần chia đoạn hợp lý (3–5 đoạn).`, true);
        }
      }
    }

    if (ck.logicGapsFound === true && tr > 6) {
      tr = capCrit('TR', tr, 6, 'TR ≤ 6.0: Phát hiện bước nhảy logic hoặc luận điểm chưa giải thích cơ chế A → B → C.');
    }

    // 5. Template / Thesaurus stuffing & Informal register ceilings (May 2023 Band 7 LR allows minor style inappropriacies)
    if (ck.templateStuffingDetected === true || tel.clicheHits.length >= 2) {
      cc = capCrit('CC', cc, 6, 'CC ≤ 6.0: Dùng cụm khuôn mẫu/template sáo rỗng gượng ép.');
      lr = capCrit('LR', lr, 6, 'LR ≤ 6.0: Cụm từ học thuộc kém tự nhiên.');
    }
    if (tel.informalCount >= 4) {
      lr = capCrit('LR', lr, 6, `LR ≤ 6.0: Dùng nhiều từ văn nói/viết tắt (${tel.informalCount} chỗ) chưa phù hợp văn phong học thuật.`);
    } else if (ck.informalToneDetected === true || tel.informalCount >= 2) {
      lr = capCrit('LR', lr, 7, 'LR ≤ 7.0: Còn vài cụm văn phong hơi thân mật (May 2023 Band 7 vẫn chấp nhận vài lỗi nhỏ, chỉ chặn Band 8+).');
    }
    // May 2023 LR spelling ceilings: Band 8 allows 1 occasional typo, Band 7 allows 1-2 minor typos, Band 6 allows 3-4 typos without impeding communication
    if (tel.spellingTypos.length >= 5) {
      lr = capCrit('LR', lr, 5, `LR ≤ 5.0: Nhiều lỗi chính tả lặp lại (${tel.spellingTypos.slice(0, 4).join(', ')}) gây cản trở đọc hiểu theo May 2023.`);
    } else if (tel.spellingTypos.length >= 3) {
      lr = capCrit('LR', lr, 6, `LR ≤ 6.0: Còn khá nhiều lỗi chính tả (${tel.spellingTypos.slice(0, 3).join(', ')}) nên chưa đạt chuẩn Band 7.`);
    } else if (tel.spellingTypos.length >= 2) {
      lr = capCrit('LR', lr, 7, `LR ≤ 7.0: Còn vài lỗi chính tả nhỏ (${tel.spellingTypos.join(', ')}).`);
    }

    // 6. Grammatical Range & Accuracy ratio ceilings (strictly aligned with May 2023 ratio-based accuracy + Best-Fit punctuation tiers)
    const isMechErr = (e) => Boolean(e?.isMechanics) || /dấu câu|viết hoa|lặp từ|punctuation|capital/i.test(String(e?.titleVi || ''));
    const aiGraErrs = Array.isArray(grade.errors)
      ? grade.errors.filter((e) => String(e?.category || '').toUpperCase() === 'GRA' && !isMechErr(e)).length
      : 0;
    const aiLrErrs = Array.isArray(grade.errors)
      ? grade.errors.filter((e) => String(e?.category || '').toUpperCase() === 'LR').length
      : 0;
    const codeGraErrs = (tel.grammarIssues || []).filter((i) => i.category === 'GRA' && !i.isMechanics).length;
    const totalGraErrs = Math.max(codeGraErrs, aiGraErrs);
    const derivedEfFromErrs = tel.sentenceCount > 0
      ? Math.max(0, (tel.sentenceCount - Math.min(tel.sentenceCount, totalGraErrs)) / tel.sentenceCount)
      : 0;
    const serverAuditEfr = Number.isFinite(Number(ck.computedErrorFreeRatio))
      ? Number(ck.computedErrorFreeRatio)
      : (Number.isFinite(Number(ck.errorFreeSentenceRatio)) ? Number(ck.errorFreeSentenceRatio) : null);
    // V2.12: Trust sentence-level serverAuditEfr directly when available (prevents exhaustive Stage 1 multi-error-per-sentence forensic lists from double-counting as defective sentences!)
    const efRatio = serverAuditEfr !== null
      ? serverAuditEfr
      : derivedEfFromErrs;

    // May 2023 GRA ceilings: ratio-driven (fair for both 10-sentence & 20-sentence scripts) + Best-Fit punctuation tiers
    const aiMechErrs = Array.isArray(grade.errors) ? grade.errors.filter((e) => isMechErr(e)).length : 0;
    const codeMechErrs = (tel.grammarIssues || []).filter((i) => i.isMechanics).length;
    const totalMechErrs = Math.max(codeMechErrs, aiMechErrs);
    const mechDensity = tel.sentenceCount > 0 ? (totalMechErrs / tel.sentenceCount) : 0;

    if (efRatio < 0.30) {
      gra = capCrit('GRA', gra, 5, `GRA ≤ 5.0: Tỷ lệ câu sạch lỗi thấp (${Math.round(efRatio * 100)}% — dưới 30% theo chuẩn May 2023 Band 5).`);
    } else if (totalMechErrs >= 6 || (tel.sentenceCount >= 5 && mechDensity >= 0.45)) {
      gra = capCrit('GRA', gra, 5, `GRA ≤ 5.0: Lỗi dấu câu & viết hoa dày đặc (${totalMechErrs} lỗi / ${tel.sentenceCount} câu — gây khó đọc theo May 2023 Band 5).`);
    } else if (efRatio < 0.50) {
      gra = capCrit('GRA', gra, 6, `GRA ≤ 6.0: Tỷ lệ câu sạch lỗi chưa đạt mức "frequent error-free sentences" của Band 7 (${Math.round(efRatio * 100)}%).`);
    } else if (totalMechErrs >= 4) {
      gra = capCrit('GRA', gra, 6, `GRA ≤ 6.0: Còn nhiều lỗi dấu câu & viết hoa (${totalMechErrs} lỗi — chưa đạt "good control of punctuation" ở Band 7).`);
    } else if (efRatio < 0.72) {
      gra = capCrit('GRA', gra, 7, `GRA ≤ 7.0: Còn lỗi ngữ pháp tồn đọng (${Math.round(efRatio * 100)}% câu sạch lỗi — Band 8 cần đa số câu sạch lỗi).`);
    }
    // V2.12: Decouple exhaustive Stage 1 forensic coaching from LR Band 7 deflation (only cap LR <= 6 when dense lexical breakdown >= 8 on Band 7+, or >= 5/6 on already-<=6 scripts)
    const lrErrCapThresh = lr >= 7 ? 8 : (tel.wordCount >= 300 ? 6 : 5);
    if (aiLrErrs >= lrErrCapThresh || (tel.grammarIssues || []).filter((i) => i.category === 'LR').length >= lrErrCapThresh) {
      lr = capCrit('LR', lr, 6, `LR ≤ 6.0: Còn nhiều lỗi chọn từ / chính tả / collocation (≥ ${lrErrCapThresh} lỗi LR).`);
    }
    if (tel.complexSentenceCount === 0 && tel.sentenceCount >= 5) {
      gra = capCrit('GRA', gra, 6, 'GRA ≤ 6.0: Ít cấu trúc câu phức / mệnh đề phụ.');
    }
    if (isTask1 && ck.task1DataAccurate === false) {
      tr = capCrit('TA', tr, 6, 'TA ≤ 6.0: Có chi tiết mô tả xu hướng / số liệu chưa hoàn toàn chính xác so với biểu đồ.', true);
    }

    // Merge code-detected high-confidence errors that AI might have missed
    const mergedErrors = [...(grade.errors || [])];
    (tel.grammarIssues || []).forEach((gi) => {
      const giKey = String(gi?.original || '').toLowerCase().slice(0, 12);
      const dup = giKey && mergedErrors.some((e) => String(e?.original || e?.quote || '').toLowerCase().includes(giKey));
      if (!dup && mergedErrors.length < 14) mergedErrors.push(gi);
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

    // 3. Off-topic check (May 2023: Cue Card "You should say" bullets are optional prompts, NOT mandatory ceilings; only off-topic caps FC!)
    if (ck.offTopicSeverity === 'full' || (tel.topicOverlapRatio < 0.08 && tel.wordCount >= 40 && ck.offTopicSeverity !== 'none')) {
      fc = capCrit(fc, 4, `FC ≤ 4.0: Nội dung nói bị lạc đề so với ${spPart === 2 ? 'Cue Card' : `câu hỏi Part ${spPart}`}.`);
    } else if (ck.offTopicSeverity === 'partial') {
      fc = capCrit(fc, 5, `FC ≤ 5.0: Nội dung nói mới bám một phần yêu cầu ${spPart === 2 ? 'Cue Card' : `Part ${spPart}`}.`);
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
    const spLongSpeech = tel.wordCount >= 140;
    const allowMinorSlipsForBand8 = efRatio >= 0.78 && famCount >= 3 && tel.detectedIssueCount <= (spLongSpeech ? 2 : 1);
    if (efRatio < 0.35 || tel.detectedIssueCount >= (spLongSpeech ? 8 : 6)) {
      gra = capCrit(gra, 5, 'GRA ≤ 5.0: Nhiều lỗi ngữ pháp văn nói (chia thì / S-V / thiếu "to be" / thiếu số nhiều).');
    } else if (efRatio < 0.55 || tel.detectedIssueCount >= (spLongSpeech ? 5 : 4) || ck.narrativeTenseConsistent === false) {
      gra = capCrit(gra, 6, 'GRA ≤ 6.0: Còn lỗi chia thì hoặc cấu trúc câu phức chưa chắc chắn.');
    } else if (!allowMinorSlipsForBand8 && efRatio < 0.75) {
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
      if (!dup && mergedErrors.length < 12) mergedErrors.push(gi);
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
      else if (tel.wordCount >= 135 && hasDataFigures) tr = 6;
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
    const timer = setTimeout(() => controller.abort(), 90000);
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

  /* =========================================================================
     4B. AUTOMATIC DETAILED GRADING AUDIT LOGGER -> GOOGLE SHEET (`BangChiTietChamAI`)
     Fires non-blocking after EVERY Writing (Task 1/2/Body/Revision) & Speaking grade
     so full essays, 4 criteria + subScores, engines, Stage 1 errors[] & Stage 2 upgrades[]
     are ALWAYS preserved on Google Sheet (even if the student closes the tab immediately).
     ========================================================================= */

  function getActiveUserIdentityForLog() {
    let id = '';
    let name = '';
    let classId = '';
    try {
      const u = global.__VOCAB_BRIDGE__?.getCurrentUser?.();
      if (u && typeof u === 'object') {
        id = String(u.id || '').trim().toLowerCase();
        name = String(u.name || u.id || '').trim();
        classId = String(u.classId || '').trim().toLowerCase();
      }
    } catch (_) {}
    if (!id) {
      try {
        const raw = global.localStorage?.getItem?.('ielts_current_user_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          id = String(parsed?.id || '').trim().toLowerCase();
          name = String(parsed?.name || parsed?.id || '').trim();
          classId = classId || String(parsed?.classId || '').trim().toLowerCase();
        }
      } catch (_) {}
    }
    if (!classId) {
      try {
        classId = String(global.AccessPolicy?.getClassId?.() || '').trim().toLowerCase();
      } catch (_) {}
    }
    return { id: id || 'guest', name: name || id || 'guest', classId: classId || 'lop_thay_man' };
  }

  function formatGradingDetailForSheet(report, payload = {}) {
    const rep = report || {};
    const skill = rep.skill === 'speaking' ? 'speaking' : 'writing';
    const c = rep.criteria || {};
    const tel = rep.telemetry || {};
    const user = getActiveUserIdentityForLog();
    const text = String(tel.rawText || payload.text || '').trim();
    const prompt = String(payload.prompt || payload.cueTitle || payload.taskTitle || '').trim();
    const baseMode = skill === 'speaking'
      ? `part${payload.part || tel.part || 2}`
      : (rep.mode || payload.mode || 'essay');
    const mode = rep.isRevisionV2 ? `${baseMode}_v2` : baseMode;

    // 1. Human-readable 4-criterion breakdown + subScores + overall + calibrationCheck + caps
    const critLines = [];
    if (rep.overallCommentVi) critLines.push(`Tổng quan: ${rep.overallCommentVi}`);
    if (rep.nextBandBlockerVi) critLines.push(`Điểm nghẽn #1: ${rep.nextBandBlockerVi}`);
    if (Array.isArray(rep.capsApplied) && rep.capsApplied.length) {
      critLines.push(`Trần điểm áp dụng: ${rep.capsApplied.join(' | ')}`);
    }
    if (rep.calibrationCheck) critLines.push(`Đối chiếu neo: ${rep.calibrationCheck}`);
    const critKeys = skill === 'speaking'
      ? [['fc', 'FC'], ['lr', 'LR'], ['gra', 'GRA'], ['pr', 'PR']]
      : [['tr', baseMode === 'task1' ? 'TA' : 'TR'], ['cc', 'CC'], ['lr', 'LR'], ['gra', 'GRA']];
    critKeys.forEach(([k, lbl]) => {
      const item = c[k];
      if (!item) return;
      const subs = Array.isArray(item.subScores) && item.subScores.length
        ? ` [${item.subScores.map((s) => `${s.label}: ${s.score}`).join(', ')}]`
        : '';
      const good = Array.isArray(item.goodVi) && item.goodVi.length ? ` | Tốt: ${item.goodVi.join('; ')}` : '';
      const fix = Array.isArray(item.fixVi) && item.fixVi.length ? ` | Sửa: ${item.fixVi.join('; ')}` : '';
      critLines.push(`${lbl} ${item.band ?? ''}${subs}: ${item.commentVi || ''}${good}${fix}`);
    });

    // 2. Human-readable Stage 1 errors[]
    const errors = Array.isArray(rep.errors) ? rep.errors : [];
    const errLines = errors.map((e, i) => {
      const tag = `[${e.category || 'GRA'}${e.kind === 'flow' ? '/flow' : ''}${e.severity ? '/' + e.severity : ''}]`;
      const title = e.titleVi ? ` ${e.titleVi}:` : '';
      const q = Array.isArray(e.questionLines) && e.questionLines.length ? ` | Hỏi: ${e.questionLines.join(' ')}` : '';
      const r = Array.isArray(e.ruleLines) && e.ruleLines.length ? ` | Quy tắc: ${e.ruleLines.join(' ')}` : '';
      const p = Array.isArray(e.pairs) && e.pairs.length ? ` | Phân biệt: ${e.pairs.map((x) => `${x[0]} -> ${x[1]}`).join(', ')}` : '';
      const f = e.formula ? ` | Công thức: ${e.formula}` : '';
      const flow = e.kind === 'flow' && Array.isArray(e.hintSteps) && e.hintSteps.length
        ? ` | Domino: ${e.hintSteps.join(' -> ')}`
        : '';
      const fixStr = e.fix ? ` -> "${e.fix}"` : '';
      return `#${i + 1} ${tag}${title} "${e.original || ''}"${fixStr}${q}${r}${p}${f}${flow}`;
    });

    // 3. Human-readable Stage 2 upgrades[] + strengths[]
    const upgrades = Array.isArray(rep.upgrades) ? rep.upgrades : [];
    const upgLines = upgrades.map((u, i) => {
      const tag = `[${u.category || 'LR'}]`;
      const title = u.titleVi ? ` ${u.titleVi}:` : '';
      const note = u.noteVi ? ` | Lý do: ${u.noteVi}` : '';
      const rule = Array.isArray(u.ruleLines) && u.ruleLines.length ? ` | Gợi ý: ${u.ruleLines.join(' ')}` : '';
      const steps = Array.isArray(u.steps) && u.steps.length ? ` | Bước: ${u.steps.join(' -> ')}` : '';
      const pairs = Array.isArray(u.pairs) && u.pairs.length ? ` | Từ: ${u.pairs.map((x) => `${x[0]} -> ${x[1]}`).join(', ')}` : '';
      const form = u.formula ? ` | Khung: ${u.formula}` : '';
      return `#${i + 1} ${tag}${title} "${u.original || ''}" -> "${u.upgraded || ''}"${note}${rule}${steps}${pairs}${form}`;
    });
    const strengths = Array.isArray(rep.strengths) ? rep.strengths : [];
    if (strengths.length) {
      upgLines.push('--- ĐIỂM SÁNG ---');
      strengths.forEach((st, i) => {
        upgLines.push(`★${i + 1} [${st.titleVi || 'Hay'}] "${st.original || ''}" — ${st.noteVi || ''}`);
      });
    }

    const compactAuditObj = {
      overall: rep.overall,
      criteria: Object.fromEntries(critKeys.map(([k]) => [k, {
        band: c[k]?.band ?? null,
        subScores: c[k]?.subScores || [],
        commentVi: c[k]?.commentVi || '',
      }])),
      checklist: rep.checklist || {},
      capsApplied: rep.capsApplied || [],
      errors: errors.map((e) => ({
        original: e.original, category: e.category, kind: e.kind, severity: e.severity,
        titleVi: e.titleVi, questionLines: e.questionLines, ruleLines: e.ruleLines,
        pairs: e.pairs, formula: e.formula, summarySteps: e.summarySteps, hintSteps: e.hintSteps, fix: e.fix,
      })),
      upgrades: upgrades.map((u) => ({
        original: u.original, category: u.category, titleVi: u.titleVi,
        ruleLines: u.ruleLines, steps: u.steps, pairs: u.pairs, formula: u.formula,
        upgraded: u.upgraded, noteVi: u.noteVi,
      })),
      strengths,
    };

    const criteriaBands = skill === 'speaking'
      ? { fc: c.fc?.band ?? null, lr: c.lr?.band ?? null, gra: c.gra?.band ?? null, pr: c.pr?.band ?? null }
      : { tr: c.tr?.band ?? null, cc: c.cc?.band ?? null, lr: c.lr?.band ?? null, gra: c.gra?.band ?? null };

    return {
      action: 'log_grading_detail',
      id: user.id,
      name: user.name,
      classId: user.classId,
      skill,
      mode,
      part: skill === 'speaking' ? (payload.part || tel.part || 2) : null,
      promptId: String(payload.promptId || payload.cueId || payload.modId || '').trim(),
      taskTitle: String(payload.taskTitle || payload.cueTitle || '').trim(),
      essayType: String(payload.essayType || '').trim(),
      prompt,
      text,
      wordCount: Number(tel.wordCount || 0),
      wpm: skill === 'speaking' ? (tel.wpm ?? null) : null,
      durationSec: skill === 'speaking' ? (tel.durationSec ?? null) : null,
      overall: rep.overall != null ? Number(rep.overall) : null,
      criteria: criteriaBands,
      engine: String(rep.engine || ''),
      coachEngine: String(rep.coachEngine || ''),
      fallbackReason: String(rep.fallbackReason || ''),
      keyPool: String(rep.keyPool || ''),
      latencyMs: Number(rep.latencyMs || 0),
      isRevisionV2: Boolean(rep.isRevisionV2),
      gradedAt: Date.now(),
      criteriaSummaryText: critLines.join('\n'),
      errorsText: errLines.length ? errLines.join('\n') : '(0 lỗi)',
      upgradesText: upgLines.length ? upgLines.join('\n') : '(0 nâng cấp)',
      rawJson: JSON.stringify(compactAuditObj).slice(0, 26000),
    };
  }

  function logGradingDetailToSheet(report, payload = {}) {
    if (!report || payload.skipSheetLog === true || payload.offlineOnly === true) return;
    if (typeof fetch !== 'function') return;
    const syncUrl = String(global.APP_SYNC_URL || '').trim();
    if (!syncUrl) return;
    try {
      const bodyObj = formatGradingDetailForSheet(report, payload);
      const bodyStr = JSON.stringify(bodyObj);
      const safeKeepalive = bodyStr.length < 60000;
      const sendOnce = () => fetch(syncUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: bodyStr,
        keepalive: safeKeepalive,
      });
      sendOnce().catch(() => {
        setTimeout(() => { sendOnce().catch(() => {}); }, 1500);
      });
    } catch (_) {}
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
          revisionContext: payload.revisionContext || null,
          text: tel.rawText || payload.text || '',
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
        finalReport.coachEngine = apiRes.coachEngine || '';
        finalReport.fallbackReason = apiRes.fallbackReason || '';
        finalReport.dualJudge = Boolean(apiRes.dualJudge);
        finalReport.adjudicated = Boolean(apiRes.adjudicated);
        finalReport.vision = Boolean(apiRes.vision);
        finalReport.languageTool = apiRes.languageTool || null;
        finalReport.keyPool = apiRes.keyPool || '';
        finalReport.latencyMs = apiRes.latencyMs || 0;
        finalReport.revisionAudit = Array.isArray(apiRes.grade.revisionAudit) ? apiRes.grade.revisionAudit : [];
        finalReport.isRevisionV2 = Boolean(apiRes.grade.isRevisionV2);
        finalReport.revisionFloorApplied = Boolean(apiRes.grade.revisionFloorApplied);
        finalReport._regradeContext = {
          skill: 'writing',
          mode: payload.mode || finalReport.mode || 'essay',
          prompt: payload.prompt || '',
          imageUrl: payload.imageUrl || '',
          taskTitle: payload.taskTitle || '',
          curriculumContext: payload.curriculumContext || '',
        };
        logGradingDetailToSheet(finalReport, payload);
        return finalReport;
      } catch (err) {
        console.warn('[IeltsGrader] Writing AI API fallback to calibrated local engine:', err?.message || err);
      }
    }

    const localReport = gradeWritingLocal(payload, tel);
    logGradingDetailToSheet(localReport, payload);
    return localReport;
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
          revisionContext: payload.revisionContext || null,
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
        finalReport.coachEngine = apiRes.coachEngine || '';
        finalReport.fallbackReason = apiRes.fallbackReason || '';
        finalReport.nativeAudio = Boolean(apiRes.nativeAudio);
        finalReport.deepPronunciation = apiRes.deepPronunciation || null;
        finalReport.keyPool = apiRes.keyPool || '';
        finalReport.latencyMs = apiRes.latencyMs || 0;
        finalReport.revisionAudit = Array.isArray(apiRes.grade.revisionAudit) ? apiRes.grade.revisionAudit : [];
        finalReport.isRevisionV2 = Boolean(apiRes.grade.isRevisionV2);
        finalReport.revisionFloorApplied = Boolean(apiRes.grade.revisionFloorApplied);
        finalReport._regradeContext = {
          skill: 'speaking',
          part: spPart,
          cueTitle: payload.cueTitle || '',
          cueBullets: payload.cueBullets || [],
          curriculumContext: payload.curriculumContext || '',
        };
        logGradingDetailToSheet(finalReport, payload);
        return finalReport;
      } catch (err) {
        console.warn('[IeltsGrader] Speaking AI API fallback to calibrated local engine:', err?.message || err);
      }
    }

    const localSpReport = gradeSpeakingLocal(payload, tel);
    logGradingDetailToSheet(localSpReport, payload);
    return localSpReport;
  }

  /* =========================================================================
     5. DELEGATION BRIDGE -> DEDICATED COACH UI (`js/ielts_coach_ui.js`)
     ========================================================================= */

  function renderLoadingHtml(label) {
    if (global.IeltsCoachUI && typeof global.IeltsCoachUI.renderLoadingHtml === 'function') {
      return global.IeltsCoachUI.renderLoadingHtml(label);
    }
    return `<div style="padding:14px 16px;border-radius:12px;border:1px dashed #386140;font-size:14px;font-weight:600;color:#386140;">${esc(label || 'Đang chấm 4 tiêu chí & tạo hướng dẫn tự sửa...')}</div>`;
  }

  function renderExaminerReportHtml(report, opts = {}) {
    if (global.IeltsCoachUI && typeof global.IeltsCoachUI.render === 'function') {
      return global.IeltsCoachUI.render(report, opts);
    }
    if (!report) return '';
    const band = Number(report.overall ?? report.overallBand ?? 5.0).toFixed(1);
    return `<div class="ig-report" style="padding:18px;border-radius:14px;border:1px solid rgba(30,29,26,.14);"><strong>Band ${esc(band)}</strong><p>${esc(report.overallCommentVi || '')}</p></div>`;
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
    formatGradingDetailForSheet,
    logGradingDetailToSheet,
    renderLoadingHtml,
    renderExaminerReportHtml,
    get _ui() {
      return global.IeltsCoachUI?._ui || null;
    },
  };

  global.IeltsGrader = API;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  }
})(typeof window !== 'undefined' ? window : globalThis);
