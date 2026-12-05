/* ==========================================================================
   TOTORO IELTS MASTER — DICTATION STUDIO DATA v3 (data/dictation_data.js)
   --------------------------------------------------------------------------
   Kho bài luyện nghe chuẩn AIO 4 chế độ (Dictation · Shadowing · Quiz · Subtitles):
   - 14 bài tuyển chọn trải đều 6 kênh (BBC Learning English, TED-Ed, Kurzgesagt,
     TED, English with Lucy, Totoro IELTS Audio Part 1–4) & 8 chủ đề cốt lõi IELTS.
   - sourceType: 'youtube' (videoId) | 'audio' (audioUrl) | 'tts' (đọc mẫu UK/US)
   - cefrGroup:  'A1–A2' | 'B1–B2' | 'C1–C2'
   - segments:   { idx, start, end, text, vi, keywords[], properNouns?[] }
   - quiz:       { q, options[], answer, segIdx, explain }
   ========================================================================== */
(function () {
  'use strict';

  const LESSONS = [
    {
      id: 'dict-yt-bbc-snack',
      title: "What's Your Favourite Snack? · 6 Minute English",
      titleVi: 'Món ăn vặt yêu thích của bạn là gì?',
      channel: 'BBC Learning English',
      topic: 'Everyday Dialogue',
      level: '6.5+',
      cefr: 'B1',
      cefrGroup: 'B1–B2',
      accent: 'UK',
      duration: '06:15',
      featured: true,
      sourceType: 'youtube',
      videoId: 'vE5d8gP6n3w',
      desc: 'Hội thoại 6 Minute English chuẩn giọng Anh-Anh tự nhiên — luyện bắt nối âm, từ vựng ẩm thực và sắc thái giao tiếp.',
      segments: [
        {
          idx: 1, start: 8.0, end: 13.0,
          text: 'Hello, this is 6 Minute English from BBC Learning English.',
          vi: 'Xin chào, đây là chương trình 6 Minute English từ BBC Learning English.',
          keywords: ['Minute', 'English', 'Learning'],
          properNouns: ['6 Minute English', 'BBC Learning English']
        },
        {
          idx: 2, start: 13.0, end: 20.0,
          text: 'Today we are talking about snacks and why people reach for sweet or savoury treats between meals.',
          vi: 'Hôm nay chúng ta sẽ nói về đồ ăn vặt và lý do mọi người hay tìm món ngọt hay mặn giữa các bữa ăn.',
          keywords: ['snacks', 'reach', 'savoury', 'meals']
        },
        {
          idx: 3, start: 20.0, end: 28.0,
          text: 'Nutritionists estimated that nearly half of busy office workers snack at least twice every afternoon.',
          vi: 'Các chuyên gia dinh dưỡng ước tính rằng gần một nửa nhân viên văn phòng bận rộn ăn vặt ít nhất hai lần mỗi buổi chiều.',
          keywords: ['Nutritionists', 'estimated', 'workers', 'afternoon']
        },
        {
          idx: 4, start: 28.0, end: 36.0,
          text: 'Although crisps and biscuits offer quick energy, fresh fruit and roasted nuts keep you full for much longer.',
          vi: 'Dù khoai tây chiên và bánh quy cung cấp năng lượng nhanh, trái cây tươi và hạt rang giúp bạn no lâu hơn nhiều.',
          keywords: ['biscuits', 'energy', 'roasted', 'longer']
        },
        {
          idx: 5, start: 36.0, end: 44.0,
          text: 'Choosing healthier snacks depends less on willpower and more on keeping good options within easy reach.',
          vi: 'Việc chọn đồ ăn vặt lành mạnh ít phụ thuộc vào ý chí mà chủ yếu ở việc để sẵn lựa chọn tốt trong tầm tay.',
          keywords: ['healthier', 'willpower', 'options', 'reach']
        }
      ],
      quiz: [
        {
          q: 'According to nutritionists in the talk, how often do nearly half of busy office workers snack?',
          options: ['Once a week on Fridays', 'At least twice every afternoon', 'Only before breakfast', 'Never during working hours'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3 nêu rõ: "nearly half of busy office workers snack at least twice every afternoon."'
        },
        {
          q: 'What advantage do fresh fruit and roasted nuts have over crisps and biscuits?',
          options: ['They are always cheaper to buy', 'They keep you full for much longer', 'They contain more refined sugar', 'They require no storage at all'],
          answer: 1, segIdx: 3,
          explain: 'Đoạn 4 đối chiếu: crisps & biscuits cho năng lượng nhanh, còn fresh fruit & roasted nuts giúp no lâu hơn nhiều.'
        },
        {
          q: 'What matters most when trying to choose healthier snacks?',
          options: ['Strict willpower alone', 'Skipping lunch completely', 'Keeping good options within easy reach', 'Counting every single calorie'],
          answer: 2, segIdx: 4,
          explain: 'Đoạn 5 kết luận: "depends less on willpower and more on keeping good options within easy reach."'
        }
      ]
    },
    {
      id: 'dict-yt-bbc-complain',
      title: 'How to Complain Politely · English In A Minute',
      titleVi: 'Cách phàn nàn lịch sự trong giao tiếp tiếng Anh',
      channel: 'BBC Learning English',
      topic: 'Everyday Dialogue',
      level: '5.5',
      cefr: 'B1',
      cefrGroup: 'B1–B2',
      accent: 'UK',
      duration: '01:03',
      isNew: true,
      featured: true,
      sourceType: 'youtube',
      videoId: 'qP07OYFTRoQ',
      desc: 'Cụm từ mềm mỏng giúp phản hồi lịch sự trong đời sống, nhà hàng và Speaking Part 1–2 chuẩn giọng Anh-Anh.',
      segments: [
        {
          idx: 1, start: 0.0, end: 4.5,
          text: 'Sometimes we need to complain when a service does not meet our expectations.',
          vi: 'Đôi khi chúng ta cần phàn nàn khi một dịch vụ không đáp ứng được kỳ vọng.',
          keywords: ['complain', 'service', 'expectations']
        },
        {
          idx: 2, start: 4.5, end: 11.0,
          text: 'Starting with a polite phrase such as "I am sorry to bother you" immediately softens your tone.',
          vi: 'Mở đầu bằng cụm lịch sự như "Tôi xin lỗi vì đã làm phiền bạn" sẽ ngay lập tức làm dịu giọng điệu.',
          keywords: ['polite', 'bother', 'immediately', 'softens']
        },
        {
          idx: 3, start: 11.0, end: 18.0,
          text: 'Instead of blaming the staff directly, describe the specific problem calmly and clearly.',
          vi: 'Thay vì đổ lỗi trực tiếp cho nhân viên, hãy mô tả vấn đề cụ thể một cách bình tĩnh và rõ ràng.',
          keywords: ['blaming', 'directly', 'specific', 'calmly']
        },
        {
          idx: 4, start: 18.0, end: 25.0,
          text: 'You can also ask a constructive question like "Could you possibly look into this for me?"',
          vi: 'Bạn cũng có thể đặt một câu hỏi mang tính xây dựng như "Bạn có thể xem giúp tôi việc này không?"',
          keywords: ['constructive', 'possibly', 'question']
        },
        {
          idx: 5, start: 25.0, end: 32.0,
          text: 'People are far more willing to offer a quick solution when they feel respected during the conversation.',
          vi: 'Mọi người sẵn lòng đưa ra giải pháp nhanh hơn nhiều khi họ cảm thấy được tôn trọng trong cuộc trò chuyện.',
          keywords: ['willing', 'solution', 'respected', 'conversation']
        }
      ],
      quiz: [
        {
          q: 'What is the benefit of starting a complaint with "I am sorry to bother you"?',
          options: ['It makes the complaint longer', 'It immediately softens your tone', 'It guarantees a free refund', 'It avoids mentioning the problem'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2 nêu rõ cụm mở đầu lịch sự giúp làm dịu giọng điệu ngay lập tức ("immediately softens your tone").'
        },
        {
          q: 'What should you do instead of blaming the staff directly?',
          options: ['Leave without saying anything', 'Raise your voice to get attention', 'Describe the specific problem calmly and clearly', 'Ask to speak only via email'],
          answer: 2, segIdx: 2,
          explain: 'Đoạn 3 khuyên mô tả rõ vấn đề một cách bình tĩnh thay vì đổ lỗi trực tiếp.'
        },
        {
          q: 'Why are people more willing to provide a quick solution?',
          options: ['When they feel respected during the conversation', 'When the customer threatens a bad review', 'When the problem is very small', 'When no manager is nearby'],
          answer: 0, segIdx: 4,
          explain: 'Đoạn 5 khẳng định mọi người sẵn sàng giải quyết nhanh hơn khi cảm thấy được tôn trọng.'
        }
      ]
    },
    {
      id: 'dict-yt-sleep-memory',
      title: 'Why Sleep Matters for Memory & Learning',
      titleVi: 'Vì sao giấc ngủ quyết định trí nhớ và hiệu quả học tập?',
      channel: 'TED-Ed',
      topic: 'Science & Health',
      level: '6.5+',
      cefr: 'B2',
      cefrGroup: 'B1–B2',
      accent: 'US',
      duration: '04:45',
      featured: true,
      sourceType: 'youtube',
      videoId: 'gedoSfZvBgE',
      desc: 'Video TED-Ed giải thích cơ chế não bộ củng cố trí nhớ khi ngủ — luyện bắt âm đuôi -s/-ed và thuật ngữ học thuật Part 4.',
      segments: [
        {
          idx: 1, start: 14.0, end: 20.5,
          text: 'Sleep plays a vital role in consolidating new memories and strengthening neural connections.',
          vi: 'Giấc ngủ đóng vai trò thiết yếu trong việc củng cố ký ức mới và tăng cường các kết nối thần kinh.',
          keywords: ['vital', 'consolidating', 'memories', 'connections']
        },
        {
          idx: 2, start: 20.5, end: 27.5,
          text: 'When students stay awake all night before an exam, their ability to recall facts drops sharply.',
          vi: 'Khi học sinh thức trắng đêm trước kỳ thi, khả năng nhớ lại kiến thức giảm mạnh.',
          keywords: ['awake', 'ability', 'recall', 'sharply']
        },
        {
          idx: 3, start: 27.5, end: 35.0,
          text: 'During deep sleep, the brain transfers fragile information from short-term storage to long-term memory.',
          vi: 'Trong giấc ngủ sâu, não bộ chuyển thông tin mong manh từ kho ngắn hạn sang trí nhớ dài hạn.',
          keywords: ['transfers', 'fragile', 'storage', 'memory']
        },
        {
          idx: 4, start: 35.0, end: 43.0,
          text: 'Therefore, maintaining a consistent sleep schedule is one of the most effective study habits.',
          vi: 'Vì vậy, duy trì lịch ngủ đều đặn là một trong những thói quen học tập hiệu quả nhất.',
          keywords: ['maintaining', 'consistent', 'schedule', 'effective']
        },
        {
          idx: 5, start: 43.0, end: 51.0,
          text: 'Even a brief afternoon nap can restore mental alertness and improve creative problem solving.',
          vi: 'Ngay cả một giấc ngủ trưa ngắn cũng có thể phục hồi sự tỉnh táo tinh thần và cải thiện khả năng giải quyết vấn đề sáng tạo.',
          keywords: ['brief', 'restore', 'alertness', 'creative']
        }
      ],
      quiz: [
        {
          q: 'What happens when students stay awake all night before an exam?',
          options: ['Their neural connections become stronger', 'Their ability to recall facts drops sharply', 'They memorize twice as many dates', 'Their deep sleep cycle doubles'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2 khẳng định khả năng nhớ lại thông tin (recall facts) giảm mạnh khi thức trắng đêm.'
        },
        {
          q: 'What does the brain do during deep sleep?',
          options: ['Deletes all long-term memories', 'Stops processing sensory signals', 'Transfers fragile information to long-term memory', 'Increases caffeine sensitivity'],
          answer: 2, segIdx: 2,
          explain: 'Đoạn 3: "transfers fragile information from short-term storage to long-term memory."'
        },
        {
          q: 'What benefit can a brief afternoon nap provide?',
          options: ['It replaces night sleep completely', 'It restores mental alertness and creative problem solving', 'It prevents dreaming at night', 'It lowers reading speed'],
          answer: 1, segIdx: 4,
          explain: 'Đoạn 5 nêu giấc ngủ trưa ngắn giúp phục hồi sự tỉnh táo và khả năng giải quyết vấn đề sáng tạo.'
        }
      ]
    },
    {
      id: 'dict-yt-urban-trees',
      title: 'How Urban Trees Cool Down Modern Cities',
      titleVi: 'Cây xanh đô thị làm mát thành phố hiện đại như thế nào?',
      channel: 'TED-Ed',
      topic: 'Environment & Cities',
      level: '7.5+',
      cefr: 'C1',
      cefrGroup: 'C1–C2',
      accent: 'UK',
      duration: '04:50',
      sourceType: 'youtube',
      videoId: 'zarll9bx6FI',
      desc: 'Chủ đề đô thị hóa & cây xanh rất hay ra trong Listening Part 4 và Writing Task 2 — luyện bắt cụm danh từ và giới từ.',
      segments: [
        {
          idx: 1, start: 10.0, end: 17.5,
          text: 'Dense concrete buildings absorb solar radiation and trap heat inside crowded city centres.',
          vi: 'Các tòa nhà bê tông dày đặc hấp thụ bức xạ mặt trời và giữ nhiệt trong trung tâm thành phố đông đúc.',
          keywords: ['concrete', 'absorb', 'radiation', 'centres']
        },
        {
          idx: 2, start: 17.5, end: 25.0,
          text: 'Planting native trees along major roads can lower street temperatures by several degrees.',
          vi: 'Trồng cây bản địa dọc các tuyến đường lớn có thể giảm nhiệt độ đường phố xuống vài độ.',
          keywords: ['native', 'major', 'temperatures', 'degrees']
        },
        {
          idx: 3, start: 25.0, end: 33.0,
          text: 'Beyond providing shade, green corridors filter airborne pollutants and absorb heavy rainwater.',
          vi: 'Ngoài việc tạo bóng mát, các hành lang xanh còn lọc bụi bẩn trong không khí và thấm nước mưa lớn.',
          keywords: ['corridors', 'filter', 'pollutants', 'rainwater']
        },
        {
          idx: 4, start: 33.0, end: 41.5,
          text: 'Urban planners now treat street canopies as essential public infrastructure rather than decoration.',
          vi: 'Các nhà quy hoạch đô thị nay coi tán cây đường phố là hạ tầng công cộng thiết yếu chứ không chỉ để trang trí.',
          keywords: ['planners', 'canopies', 'infrastructure', 'decoration']
        }
      ],
      quiz: [
        {
          q: 'Why do crowded city centres become unusually hot?',
          options: ['Native trees block natural wind flow', 'Dense concrete buildings absorb solar radiation and trap heat', 'Heavy rainwater warms up street surfaces', 'Public parks reflect too much sunlight'],
          answer: 1, segIdx: 0,
          explain: 'Đoạn 1 nêu rõ nguyên nhân đảo nhiệt đô thị là do bê tông hấp thụ bức xạ và giữ nhiệt.'
        },
        {
          q: 'Besides shade, what else do green corridors accomplish?',
          options: ['They replace underground subways', 'They filter airborne pollutants and absorb heavy rainwater', 'They increase concrete density', 'They dry out nearby rivers'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "filter airborne pollutants and absorb heavy rainwater."'
        },
        {
          q: 'How do urban planners currently view street canopies?',
          options: ['Purely decorative elements', 'An expensive luxury for suburbs', 'Essential public infrastructure', 'A barrier to road expansion'],
          answer: 2, segIdx: 3,
          explain: 'Đoạn 4: "treat street canopies as essential public infrastructure rather than decoration."'
        }
      ]
    },
    {
      id: 'dict-yt-procrastinate',
      title: 'Why Do We Procrastinate Even When It Hurts Us?',
      titleVi: 'Tại sao chúng ta vẫn trì hoãn dù biết sẽ tự làm hại mình?',
      channel: 'TED-Ed',
      topic: 'Psychology & Study',
      level: '6.5+',
      cefr: 'B2',
      cefrGroup: 'B1–B2',
      accent: 'US',
      duration: '05:10',
      sourceType: 'youtube',
      videoId: 'FWTNMzK9vG4',
      desc: 'Tâm lý học về sự trì hoãn — luyện nghe cấu trúc nguyên nhân - hệ quả và từ vựng chủ đề Education & Work.',
      segments: [
        {
          idx: 1, start: 12.0, end: 19.0,
          text: 'Procrastination is rarely about laziness; instead, it is a way of coping with uncomfortable emotions.',
          vi: 'Sự trì hoãn hiếm khi bắt nguồn từ lười biếng; thay vào đó, nó là cách né tránh những cảm xúc khó chịu.',
          keywords: ['Procrastination', 'laziness', 'coping', 'emotions']
        },
        {
          idx: 2, start: 19.0, end: 26.5,
          text: 'When a task feels overwhelming or boring, the brain treats it as a threat and looks for immediate relief.',
          vi: 'Khi một nhiệm vụ tạo cảm giác quá tải hay nhàm chán, não bộ xem nó là mối đe dọa và tìm cách giải tỏa tức thì.',
          keywords: ['overwhelming', 'treats', 'threat', 'relief']
        },
        {
          idx: 3, start: 26.5, end: 34.5,
          text: 'Breaking a large assignment into tiny five-minute steps lowers anxiety and makes starting much easier.',
          vi: 'Chia nhỏ một bài tập lớn thành những bước năm phút giúp giảm lo âu và khiến việc bắt đầu dễ hơn nhiều.',
          keywords: ['assignment', 'steps', 'anxiety', 'easier']
        },
        {
          idx: 4, start: 34.5, end: 42.0,
          text: 'Practising self-compassion after a delay also helps learners recover faster rather than feeling trapped by guilt.',
          vi: 'Thực hành lòng trắc ẩn với bản thân sau khi trì hoãn cũng giúp người học phục hồi nhanh hơn thay vì mắc kẹt trong tội lỗi.',
          keywords: ['compassion', 'recover', 'trapped', 'guilt']
        }
      ],
      quiz: [
        {
          q: 'According to the talk, what is procrastination really about?',
          options: ['Poor calendar software', 'Simple laziness and lack of talent', 'Coping with uncomfortable emotions', 'Sleeping too many hours'],
          answer: 2, segIdx: 0,
          explain: 'Đoạn 1: "Procrastination is rarely about laziness; instead, it is a way of coping with uncomfortable emotions."'
        },
        {
          q: 'Which practical strategy makes starting a large assignment easier?',
          options: ['Waiting for sudden inspiration', 'Breaking it into tiny five-minute steps', 'Punishing yourself for every delay', 'Switching to a completely different subject'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3 gợi ý chia bài tập lớn thành các bước nhỏ 5 phút để hạ mức lo âu.'
        }
      ]
    },
    {
      id: 'dict-yt-kurz-loneliness',
      title: 'Loneliness · Why Social Connection Matters',
      titleVi: 'Sự cô đơn và tác động của kết nối xã hội lên sức khỏe',
      channel: 'Kurzgesagt – In a Nutshell',
      topic: 'Psychology & Study',
      level: '7.5+',
      cefr: 'C1',
      cefrGroup: 'C1–C2',
      accent: 'UK',
      duration: '12:30',
      isNew: true,
      featured: true,
      sourceType: 'youtube',
      videoId: 'n3Xv_g3g-mA',
      desc: 'Phong cách thuyết minh tốc độ vừa phải, rõ âm cuối của Kurzgesagt — giàu collocation C1 cho Writing Task 2 chủ đề Society.',
      segments: [
        {
          idx: 1, start: 18.0, end: 25.0,
          text: 'Loneliness is not simply being alone; it is the painful gap between desired and actual connection.',
          vi: 'Sự cô đơn không đơn thuần là ở một mình; đó là khoảng cách đau đớn giữa kết nối mong muốn và thực tế.',
          keywords: ['Loneliness', 'painful', 'desired', 'connection']
        },
        {
          idx: 2, start: 25.0, end: 33.0,
          text: 'For our ancient ancestors, being separated from the tribe meant facing immediate physical danger.',
          vi: 'Với tổ tiên xa xưa của chúng ta, bị tách khỏi bộ lạc đồng nghĩa với việc đối mặt nguy hiểm thể chất tức thì.',
          keywords: ['ancestors', 'separated', 'tribe', 'danger']
        },
        {
          idx: 3, start: 33.0, end: 41.0,
          text: 'Chronic social isolation triggers stress hormones that gradually weaken the immune system.',
          vi: 'Sự cô lập xã hội kéo dài kích hoạt hormone căng thẳng làm suy yếu dần hệ miễn dịch.',
          keywords: ['Chronic', 'isolation', 'triggers', 'immune']
        },
        {
          idx: 4, start: 41.0, end: 49.0,
          text: 'Rebuilding meaningful relationships often starts with small, consistent efforts to reach out to others.',
          vi: 'Xây dựng lại những mối quan hệ ý nghĩa thường bắt đầu bằng những nỗ lực nhỏ nhưng đều đặn để chủ động kết nối.',
          keywords: ['meaningful', 'relationships', 'consistent', 'efforts']
        }
      ],
      quiz: [
        {
          q: 'How does the speaker define loneliness?',
          options: ['Spending one evening at home', 'The gap between desired and actual social connection', 'Working remotely in another city', 'Having fewer than ten online followers'],
          answer: 1, segIdx: 0,
          explain: 'Đoạn 1 định nghĩa sự cô đơn là khoảng cách giữa mức độ kết nối mong muốn và thực tế.'
        },
        {
          q: 'What physical impact does chronic social isolation have?',
          options: ['It boosts memory instantly', 'It triggers stress hormones that weaken the immune system', 'It doubles lung capacity', 'It eliminates the need for sleep'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "triggers stress hormones that gradually weaken the immune system."'
        }
      ]
    },
    {
      id: 'dict-yt-kurz-ai',
      title: 'Will Automation & AI Transform Modern Jobs?',
      titleVi: 'Tự động hóa và AI sẽ thay đổi công việc hiện đại ra sao?',
      channel: 'Kurzgesagt – In a Nutshell',
      topic: 'Technology & AI',
      level: '7.5+',
      cefr: 'C1',
      cefrGroup: 'C1–C2',
      accent: 'UK',
      duration: '10:40',
      isNew: true,
      sourceType: 'youtube',
      videoId: 'WSKi8HfcxEk',
      desc: 'Từ vựng cốt lõi cho Subtopic 03 Technology & Automation (IELTS Writing Task 2) — luyện nghe tốc độ học thuật C1.',
      segments: [
        {
          idx: 1, start: 15.0, end: 23.0,
          text: 'Artificial intelligence is no longer limited to factory robots; software now performs complex cognitive tasks.',
          vi: 'Trí tuệ nhân tạo không còn giới hạn ở robot nhà máy; phần mềm nay đã thực hiện được các tác vụ nhận thức phức tạp.',
          keywords: ['Artificial', 'limited', 'performs', 'cognitive']
        },
        {
          idx: 2, start: 23.0, end: 31.0,
          text: 'While automation boosts economic productivity, it also displaces workers whose roles rely on repetitive routines.',
          vi: 'Dù tự động hóa thúc đẩy năng suất kinh tế, nó cũng thay thế những lao động làm công việc lặp đi lặp lại.',
          keywords: ['automation', 'productivity', 'displaces', 'repetitive']
        },
        {
          idx: 3, start: 31.0, end: 39.5,
          text: 'Governments and universities must invest heavily in lifelong retraining so citizens can adapt to emerging industries.',
          vi: 'Chính phủ và các trường đại học cần đầu tư mạnh vào đào tạo lại suốt đời để người dân thích nghi với ngành nghề mới.',
          keywords: ['invest', 'lifelong', 'retraining', 'emerging']
        },
        {
          idx: 4, start: 39.5, end: 48.0,
          text: 'Skills rooted in empathy, ethical judgement, and original creativity remain difficult for algorithms to replicate.',
          vi: 'Những kỹ năng bắt nguồn từ sự đồng cảm, phán đoán đạo đức và sáng tạo nguyên bản vẫn rất khó để thuật toán sao chép.',
          keywords: ['empathy', 'ethical', 'creativity', 'replicate']
        }
      ],
      quiz: [
        {
          q: 'Which types of workers are most vulnerable to displacement by automation?',
          options: ['Those whose roles rely on repetitive routines', 'Those working in ethical counselling', 'University professors only', 'Artists creating original sculptures'],
          answer: 0, segIdx: 1,
          explain: 'Đoạn 2 chỉ rõ lao động làm công việc lặp đi lặp lại (repetitive routines) dễ bị thay thế nhất.'
        },
        {
          q: 'What should governments and universities invest in?',
          options: ['Banning all office software', 'Lifelong retraining programs', 'Closing technical colleges', 'Reducing internet speeds'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "invest heavily in lifelong retraining so citizens can adapt to emerging industries."'
        }
      ]
    },
    {
      id: 'dict-yt-ted-habits',
      title: 'How Tiny Daily Habits Shape Long-Term Success',
      titleVi: 'Những thói quen nhỏ hằng ngày định hình thành công dài hạn',
      channel: 'TED',
      topic: 'Work & Economy',
      level: '6.5+',
      cefr: 'B2',
      cefrGroup: 'B1–B2',
      accent: 'US',
      duration: '08:20',
      sourceType: 'youtube',
      videoId: 'PZ7lDrwYdZc',
      desc: 'Diễn thuyết truyền cảm hứng kiểu TED — luyện nghe ngữ điệu nhấn nhá, từ nối mạch lạc và cách lấy ví dụ thuyết phục.',
      segments: [
        {
          idx: 1, start: 10.0, end: 18.0,
          text: 'Most people overestimate what they can achieve in a single week and underestimate small daily improvements.',
          vi: 'Hầu hết mọi người đánh giá quá cao những gì có thể làm trong một tuần và đánh giá thấp những cải thiện nhỏ mỗi ngày.',
          keywords: ['overestimate', 'achieve', 'underestimate', 'improvements']
        },
        {
          idx: 2, start: 18.0, end: 26.0,
          text: 'Improving by just one percent every day compounds into remarkable progress over the course of a year.',
          vi: 'Cải thiện chỉ một phần trăm mỗi ngày sẽ cộng dồn thành bước tiến đáng kinh ngạc trong suốt một năm.',
          keywords: ['percent', 'compounds', 'remarkable', 'progress']
        },
        {
          idx: 3, start: 26.0, end: 34.0,
          text: 'Instead of relying on bursts of motivation, design your physical environment to make good habits obvious.',
          vi: 'Thay vì dựa vào những đợt hứng khởi nhất thời, hãy thiết kế môi trường xung quanh sao cho thói quen tốt thật dễ thấy.',
          keywords: ['relying', 'motivation', 'environment', 'obvious']
        },
        {
          idx: 4, start: 34.0, end: 42.0,
          text: 'Tracking your streak on a simple calendar creates instant visual feedback that keeps momentum alive.',
          vi: 'Theo dõi chuỗi ngày trên một cuốn lịch đơn giản tạo phản hồi trực quan tức thì giúp duy trì đà tiến.',
          keywords: ['Tracking', 'calendar', 'feedback', 'momentum']
        }
      ],
      quiz: [
        {
          q: 'What mistake do most people make regarding progress?',
          options: ['They work too slowly every morning', 'They overestimate short-term results and underestimate daily improvements', 'They never use calendars', 'They read too many books'],
          answer: 1, segIdx: 0,
          explain: 'Đoạn 1: đánh giá quá cao kết quả 1 tuần và xem nhẹ cải thiện nhỏ hằng ngày.'
        },
        {
          q: 'What does the speaker recommend instead of relying only on motivation?',
          options: ['Designing your environment to make good habits obvious', 'Changing goals every Monday', 'Working without taking breaks', 'Studying only late at night'],
          answer: 0, segIdx: 2,
          explain: 'Đoạn 3 khuyên thiết kế môi trường xung quanh để thói quen tốt trở nên rõ ràng, dễ thực hiện.'
        }
      ]
    },
    {
      id: 'dict-yt-lucy-pronunciation',
      title: '10 Everyday British Phrases Native Speakers Love',
      titleVi: '10 cụm từ giao tiếp tự nhiên người Anh dùng mỗi ngày',
      channel: 'English with Lucy',
      topic: 'Culture & Travel',
      level: '5.5',
      cefr: 'A2',
      cefrGroup: 'A1–A2',
      accent: 'UK',
      duration: '09:15',
      isNew: true,
      sourceType: 'youtube',
      videoId: 'f4c9J6b9b4E',
      desc: 'Phát âm Anh-Anh (RP) cực kỳ tròn vành rõ chữ — rất phù hợp cho người mới bắt đầu tập chép chính tả và nói đuổi Shadowing.',
      segments: [
        {
          idx: 1, start: 8.0, end: 14.5,
          text: 'Welcome back to my channel! Today we are exploring natural British phrases for everyday conversations.',
          vi: 'Chào mừng quay lại kênh của mình! Hôm nay chúng ta cùng khám phá các cụm tiếng Anh-Anh tự nhiên cho hội thoại hằng ngày.',
          keywords: ['Welcome', 'exploring', 'British', 'conversations'],
          properNouns: ['British']
        },
        {
          idx: 2, start: 14.5, end: 21.5,
          text: 'When British friends say "Fancy a cup of tea?", they are warmly inviting you to share a drink.',
          vi: 'Khi người bạn Anh nói "Fancy a cup of tea?", họ đang thân mật mời bạn cùng uống một tách trà.',
          keywords: ['Fancy', 'warmly', 'inviting', 'drink'],
          properNouns: ['British']
        },
        {
          idx: 3, start: 21.5, end: 29.0,
          text: 'If someone tells you "No worries at all", it is a friendly way of saying "You are welcome".',
          vi: 'Nếu ai đó nói "No worries at all", đó là cách nói thân thiện thay cho "Không có gì đâu".',
          keywords: ['worries', 'friendly', 'welcome']
        },
        {
          idx: 4, start: 29.0, end: 36.5,
          text: 'Practising these short expressions out loud every morning builds confidence and natural rhythm.',
          vi: 'Luyện đọc to những cụm ngắn này mỗi sáng giúp xây dựng sự tự tin và nhịp điệu tự nhiên.',
          keywords: ['Practising', 'expressions', 'confidence', 'rhythm']
        }
      ],
      quiz: [
        {
          q: 'What does "Fancy a cup of tea?" mean in British English?',
          options: ['Asking how much tea costs', 'Warmly inviting someone to have a drink', 'Complaining that tea is cold', 'Ordering coffee at a restaurant'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2 giải thích đây là lời mời thân mật cùng thưởng thức đồ uống.'
        },
        {
          q: 'How can learners build confidence and natural rhythm?',
          options: ['By memorising grammar charts silently', 'By practising short expressions out loud every morning', 'By avoiding native podcasts', 'By speaking as fast as possible'],
          answer: 1, segIdx: 3,
          explain: 'Đoạn 4 khuyên luyện đọc to các cụm ngắn mỗi sáng.'
        }
      ]
    },
    {
      id: 'dict-ielts-p1-library',
      title: 'IELTS Part 1 · City Library Membership Registration',
      titleVi: 'IELTS Part 1 · Đăng ký thẻ Thư viện Thành phố',
      channel: 'Totoro IELTS Audio',
      topic: 'Everyday Dialogue',
      level: '5.5',
      cefr: 'A2',
      cefrGroup: 'A1–A2',
      accent: 'UK',
      duration: '00:55',
      sourceType: 'tts',
      desc: 'Hội thoại chuẩn Part 1 với số liệu, ngày tháng, mạo từ a/an/the và danh từ số nhiều — chạy trực tiếp 100% offline.',
      segments: [
        {
          idx: 1, start: 0, end: 6,
          text: 'Good morning, I would like to register for a new library membership card today.',
          vi: 'Chào buổi sáng, tôi muốn đăng ký một thẻ thành viên thư viện mới hôm nay.',
          keywords: ['register', 'library', 'membership', 'card']
        },
        {
          idx: 2, start: 6, end: 13,
          text: 'Certainly, you just need to bring a photo ID and a recent utility bill showing your address.',
          vi: 'Chắc chắn rồi, bạn chỉ cần mang giấy tờ có ảnh và hóa đơn tiện ích gần đây ghi rõ địa chỉ.',
          keywords: ['bring', 'recent', 'utility', 'address'],
          properNouns: ['ID']
        },
        {
          idx: 3, start: 13, end: 20,
          text: 'Standard members can borrow up to twelve books for three weeks without paying any deposit.',
          vi: 'Thành viên tiêu chuẩn có thể mượn tối đa mười hai cuốn sách trong ba tuần mà không cần đặt cọc.',
          keywords: ['borrow', 'twelve', 'weeks', 'deposit']
        },
        {
          idx: 4, start: 20, end: 27,
          text: 'Please remember that overdue items incur a small daily charge of fifty pence per book.',
          vi: 'Xin lưu ý rằng sách quá hạn sẽ chịu một khoản phí nhỏ hàng ngày là năm mươi xu mỗi cuốn.',
          keywords: ['overdue', 'incur', 'charge', 'fifty']
        },
        {
          idx: 5, start: 27, end: 34,
          text: 'You can also renew your loans online at any time before the due date expires.',
          vi: 'Bạn cũng có thể gia hạn sách trực tuyến bất cứ lúc nào trước khi hết hạn trả.',
          keywords: ['renew', 'loans', 'online', 'expires']
        }
      ],
      quiz: [
        {
          q: 'How many books can standard members borrow at once?',
          options: ['Up to six books', 'Up to twelve books', 'Up to twenty books', 'Only three books'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "borrow up to twelve books for three weeks without paying any deposit."'
        },
        {
          q: 'What is the daily fine for an overdue book?',
          options: ['Fifteen pence', 'Fifty pence', 'Two pounds', 'No charge at all'],
          answer: 1, segIdx: 3,
          explain: 'Đoạn 4: "a small daily charge of fifty pence per book."'
        },
        {
          q: 'How can members extend their book loans?',
          options: ['By calling only on Sundays', 'By renewing them online before the due date', 'By paying a large deposit', 'Extensions are not permitted'],
          answer: 1, segIdx: 4,
          explain: 'Đoạn 5: "renew your loans online at any time before the due date expires."'
        }
      ]
    },
    {
      id: 'dict-ielts-p2-museum',
      title: 'IELTS Part 2 · Guided Tour of the Maritime Museum',
      titleVi: 'IELTS Part 2 · Hướng dẫn tham quan Bảo tàng Hàng hải',
      channel: 'Totoro IELTS Audio',
      topic: 'Culture & Travel',
      level: '6.5+',
      cefr: 'B2',
      cefrGroup: 'B1–B2',
      accent: 'UK',
      duration: '01:05',
      isNew: true,
      sourceType: 'tts',
      desc: 'Độc thoại hướng dẫn viên chuẩn IELTS Listening Part 2 — giàu giới từ chỉ phương hướng, bản đồ và bẫy distractors.',
      segments: [
        {
          idx: 1, start: 0, end: 7,
          text: 'Welcome everyone to the National Maritime Museum, which first opened its doors in nineteen thirty-seven.',
          vi: 'Chào mừng mọi người đến Bảo tàng Hàng hải Quốc gia, nơi mở cửa lần đầu vào năm 1937.',
          keywords: ['Maritime', 'Museum', 'opened', 'thirty-seven'],
          properNouns: ['National Maritime Museum']
        },
        {
          idx: 2, start: 7, end: 15,
          text: 'Before we enter the main exhibition hall, please leave large backpacks in the free lockers beside the reception desk.',
          vi: 'Trước khi vào phòng trưng bày chính, vui lòng gửi ba lô lớn tại tủ khóa miễn phí bên cạnh quầy lễ tân.',
          keywords: ['exhibition', 'backpacks', 'lockers', 'reception']
        },
        {
          idx: 3, start: 15, end: 23,
          text: 'Our newest gallery on the upper floor displays original navigation instruments and hand-drawn sea charts.',
          vi: 'Phòng trưng bày mới nhất trên tầng trên trưng bày dụng cụ hàng hải nguyên bản và hải đồ vẽ tay.',
          keywords: ['gallery', 'displays', 'navigation', 'instruments']
        },
        {
          idx: 4, start: 23, end: 31,
          text: 'The rooftop cafe was scheduled to close for repairs this week, yet it remains open until four thirty every afternoon.',
          vi: 'Quán cà phê sân thượng từng dự kiến đóng cửa sửa chữa tuần này, nhưng vẫn mở đến 4 giờ 30 mỗi chiều.',
          keywords: ['scheduled', 'repairs', 'remains', 'afternoon']
        }
      ],
      quiz: [
        {
          q: 'Where should visitors leave large backpacks?',
          options: ['Inside the rooftop cafe', 'In the free lockers beside the reception desk', 'On the upper gallery floor', 'Outside the front gate'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2: "leave large backpacks in the free lockers beside the reception desk."'
        },
        {
          q: 'What is the current status of the rooftop cafe this week?',
          options: ['It is closed all week for repairs', 'It remains open until four thirty every afternoon', 'It only serves museum staff', 'It has moved to the basement'],
          answer: 1, segIdx: 3,
          explain: 'Đoạn 4 có bẫy distractor "was scheduled to close... yet it remains open until four thirty".'
        }
      ]
    },
    {
      id: 'dict-ielts-p3-research',
      title: 'IELTS Part 3 · Seminar Discussion on Renewable Microgrids',
      titleVi: 'IELTS Part 3 · Thảo luận học thuật về Lưới điện vi mô tái tạo',
      channel: 'Totoro IELTS Audio',
      topic: 'Technology & AI',
      level: '7.5+',
      cefr: 'C1',
      cefrGroup: 'C1–C2',
      accent: 'UK',
      duration: '01:12',
      sourceType: 'tts',
      desc: 'Thảo luận nghiên cứu sinh viên chuẩn Part 3 — luyện bắt thái độ đồng tình/phản biện và từ vựng kỹ thuật năng lượng.',
      segments: [
        {
          idx: 1, start: 0, end: 8,
          text: 'Have you finished reviewing the case studies on rural solar microgrids for our Friday presentation?',
          vi: 'Bạn đã xem xong các nghiên cứu điển hình về lưới điện mặt trời nông thôn cho bài thuyết trình thứ Sáu chưa?',
          keywords: ['reviewing', 'studies', 'microgrids', 'presentation'],
          properNouns: ['Friday']
        },
        {
          idx: 2, start: 8, end: 16,
          text: 'Mostly, although I think our current draft focuses too narrowly on installation costs rather than long-term maintenance.',
          vi: 'Gần xong rồi, dù mình thấy bản nháp hiện tại tập trung quá hẹp vào chi phí lắp đặt thay vì bảo trì dài hạn.',
          keywords: ['narrowly', 'installation', 'rather', 'maintenance']
        },
        {
          idx: 3, start: 16, end: 24,
          text: 'That is a fair point; local technicians need proper training so remote villages do not depend on outside contractors.',
          vi: 'Nhận xét đó rất xác đáng; kỹ thuật viên địa phương cần được đào tạo bài bản để các làng xa không phụ thuộc nhà thầu ngoài.',
          keywords: ['technicians', 'training', 'villages', 'contractors']
        },
        {
          idx: 4, start: 24, end: 32,
          text: 'Let us shorten the historical background and dedicate two extra slides to community ownership models.',
          vi: 'Hãy rút ngắn phần bối cảnh lịch sử và dành thêm hai slide cho mô hình sở hữu cộng đồng.',
          keywords: ['shorten', 'background', 'dedicate', 'ownership']
        }
      ],
      quiz: [
        {
          q: 'What weakness does the second speaker identify in their current draft?',
          options: ['It has too many slides', 'It focuses too narrowly on installation costs instead of maintenance', 'It ignores solar energy completely', 'It lacks a title page'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2 chỉ ra bản nháp tập trung quá hẹp vào chi phí lắp đặt thay vì bảo trì dài hạn.'
        },
        {
          q: 'What change do the students agree to make to their slides?',
          options: ['Add five historical charts', 'Shorten the historical background and add slides on community ownership', 'Cancel the Friday presentation', 'Remove all case studies'],
          answer: 1, segIdx: 3,
          explain: 'Đoạn 4: "shorten the historical background and dedicate two extra slides to community ownership models."'
        }
      ]
    },
    {
      id: 'dict-ielts-p4-plastic',
      title: 'IELTS Part 4 · Biodegradable Seaweed Plastics',
      titleVi: 'IELTS Part 4 · Nhựa sinh học từ rong biển trong đại dương',
      channel: 'Totoro IELTS Audio',
      topic: 'Academic Lecture',
      level: '7.5+',
      cefr: 'C1',
      cefrGroup: 'C1–C2',
      accent: 'UK',
      duration: '01:10',
      sourceType: 'tts',
      desc: 'Bài giảng học thuật Part 4 mật độ động từ -ed, số nhiều -s và từ nối logic cao — lý tưởng cho chế độ Chép nguyên câu & Shadowing.',
      segments: [
        {
          idx: 1, start: 0, end: 7,
          text: 'Marine biologists have warned that conventional plastics persist in ocean ecosystems for centuries.',
          vi: 'Các nhà sinh học biển cảnh báo rằng nhựa thông thường tồn tại trong hệ sinh thái đại dương hàng thế kỷ.',
          keywords: ['biologists', 'conventional', 'persist', 'ecosystems']
        },
        {
          idx: 2, start: 7, end: 14,
          text: 'In response, several laboratories developed biodegradable polymers derived from seaweed extracts.',
          vi: 'Để ứng phó, nhiều phòng thí nghiệm đã phát triển polymer phân hủy sinh học chiết xuất từ rong biển.',
          keywords: ['laboratories', 'biodegradable', 'derived', 'extracts']
        },
        {
          idx: 3, start: 14, end: 21,
          text: 'Although early prototypes dissolved too quickly in humid conditions, recent versions proved remarkably durable.',
          vi: 'Dù các mẫu thử ban đầu tan quá nhanh trong điều kiện ẩm, các phiên bản gần đây tỏ ra bền bỉ đáng kinh ngạc.',
          keywords: ['prototypes', 'dissolved', 'humid', 'durable']
        },
        {
          idx: 4, start: 21, end: 29,
          text: 'Scaling up industrial production remains costly, yet falling material prices suggest wider adoption soon.',
          vi: 'Mở rộng sản xuất công nghiệp vẫn còn tốn kém, nhưng giá nguyên liệu giảm cho thấy sẽ sớm được áp dụng rộng rãi.',
          keywords: ['industrial', 'costly', 'material', 'adoption']
        }
      ],
      quiz: [
        {
          q: 'What problem did early seaweed-based prototypes face?',
          options: ['They sank to the ocean floor immediately', 'They dissolved too quickly in humid conditions', 'They released toxic smoke when recycled', 'They could not hold dry products'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "early prototypes dissolved too quickly in humid conditions."'
        },
        {
          q: 'Why does the speaker expect wider adoption soon?',
          options: ['Governments banned all glass bottles', 'Seaweed grows without sunlight', 'Material prices are falling', 'Industrial scaling is already free'],
          answer: 2, segIdx: 3,
          explain: 'Đoạn 4: "yet falling material prices suggest wider adoption soon."'
        }
      ]
    },
    {
      id: 'dict-ielts-p4-remote-work',
      title: 'IELTS Part 4 · The Economics of Hybrid Workplaces',
      titleVi: 'IELTS Part 4 · Kinh tế học của mô hình làm việc kết hợp',
      channel: 'Totoro IELTS Audio',
      topic: 'Work & Economy',
      level: '6.5+',
      cefr: 'B2',
      cefrGroup: 'B1–B2',
      accent: 'US',
      duration: '01:08',
      isNew: true,
      sourceType: 'tts',
      desc: 'Bài giảng Part 4 liên thông trực tiếp với Subtopic 01–02 IELTS Writing — luyện bắt từ vựng kinh tế, năng suất và cân bằng cuộc sống.',
      segments: [
        {
          idx: 1, start: 0, end: 7,
          text: 'Over the past decade, flexible hybrid schedules have reshaped how major corporations manage office space.',
          vi: 'Trong thập kỷ qua, lịch làm việc kết hợp linh hoạt đã định hình lại cách các tập đoàn lớn quản lý không gian văn phòng.',
          keywords: ['decade', 'flexible', 'reshaped', 'corporations']
        },
        {
          idx: 2, start: 7, end: 15,
          text: 'Employees who commute only two days a week report lower transport expenses and reduced daily fatigue.',
          vi: 'Nhân viên chỉ đi làm hai ngày mỗi tuần ghi nhận chi phí đi lại thấp hơn và giảm mệt mỏi hằng ngày.',
          keywords: ['commute', 'expenses', 'reduced', 'fatigue']
        },
        {
          idx: 3, start: 15, end: 23,
          text: 'However, managers observe that mentoring junior recruits requires deliberate face-to-face collaboration.',
          vi: 'Tuy nhiên, các nhà quản lý nhận thấy việc kèm cặp nhân sự mới đòi hỏi sự phối hợp trực tiếp có chủ đích.',
          keywords: ['mentoring', 'recruits', 'deliberate', 'collaboration']
        },
        {
          idx: 4, start: 23, end: 31,
          text: 'Consequently, the most resilient firms combine quiet remote focus days with structured in-person team workshops.',
          vi: 'Do đó, những doanh nghiệp bền bỉ nhất kết hợp ngày làm việc từ xa tập trung với các buổi hội thảo nhóm trực tiếp bài bản.',
          keywords: ['resilient', 'combine', 'structured', 'workshops']
        }
      ],
      quiz: [
        {
          q: 'What two benefits do employees report when commuting only two days a week?',
          options: ['Longer holidays and free lunches', 'Lower transport expenses and reduced daily fatigue', 'Guaranteed promotions and higher bonuses', 'Shorter contracts and fewer emails'],
          answer: 1, segIdx: 1,
          explain: 'Đoạn 2: "lower transport expenses and reduced daily fatigue."'
        },
        {
          q: 'Which task still requires deliberate face-to-face collaboration according to managers?',
          options: ['Paying utility bills', 'Mentoring junior recruits', 'Archiving old spreadsheets', 'Sending automated newsletters'],
          answer: 1, segIdx: 2,
          explain: 'Đoạn 3: "mentoring junior recruits requires deliberate face-to-face collaboration."'
        }
      ]
    }
  ];

  window.DICTATION_STUDIO_DATA = {
    LESSONS
  };
})();
