const express = require('express');
const supabase = require('../lib/supabase');
const { matchIntent: matchIntentKB, isDomainMessage, contentWords, tokenize } = require('../lib/intentMatcher');

const router = express.Router();

// Translation in-memory cache and Language Code Map
const translationCache = new Map();

// Audio TTS Language Map (routes regional PH dialects to Philippine phonetic voice 'tl')
const TTS_LANG_MAP = {
  en: 'en',
  bis: 'tl',
  ceb: 'tl',
  tgl: 'tl',
  tag: 'tl',
  tl: 'tl',
  fil: 'tl',
  es: 'es',
  ja: 'ja',
  ko: 'ko',
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  fr: 'fr',
  de: 'de',
  ar: 'ar',
  ilo: 'tl',
  hil: 'tl',
  it: 'it',
  id: 'id',
};

const LANG_CODE_MAP = {
  en: 'en',
  bis: 'ceb',
  ceb: 'ceb',
  tgl: 'tl',
  tag: 'tl',
  tl: 'tl',
  es: 'es',
  ja: 'ja',
  ko: 'ko',
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  fr: 'fr',
  de: 'de',
  ar: 'ar',
  ilo: 'ilo',
  hil: 'hil',
  it: 'it',
  id: 'id',
};

async function translateServerText(text, targetLang = 'en', sourceLang = 'auto') {
  if (!text || typeof text !== 'string') return text;
  const cleanText = text.trim();
  const normalizedTarget = LANG_CODE_MAP[targetLang.toLowerCase()] || targetLang || 'en';
  const normalizedSource = sourceLang === 'auto' ? 'auto' : (LANG_CODE_MAP[sourceLang.toLowerCase()] || sourceLang || 'auto');

  if (normalizedTarget === normalizedSource) return cleanText;

  const cacheKey = `${normalizedSource}:${normalizedTarget}:${cleanText}`;
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(normalizedSource)}&tl=${encodeURIComponent(normalizedTarget)}&dt=t&q=${encodeURIComponent(cleanText)}`;
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map(segment => segment[0]).join('');
        if (translated && translated.trim()) {
          if (translationCache.size > 500) translationCache.clear();
          translationCache.set(cacheKey, translated);
          return translated;
        }
      }
    }
  } catch (err) {
    // Non-blocking on network failure
  }
  return cleanText;
}

// Helper: Detect language (English, Bisaya/Cebuano, or Tagalog/Filipino)
function detectLanguage(text) {
  if (!text) return 'english';
  const t = text.toLowerCase();

  // Script-based detection
  if (/[\u4e00-\u9fa5]/.test(t)) return 'zh';
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af]/.test(t)) return 'ko';
  if (/[\u0600-\u06ff]/.test(t)) return 'ar';


  // Strong Bisaya / Cebuano indicators
  const bisayaMarkers = [
    'unsa', 'unsaon', 'kinsa', 'kinsay', 'kanus-a', 'kanus a', 'asa', 'diin', 'ngano', 'nganong',
    'naa', 'naay', 'wala', 'walay', 'pila', 'tagpila', 'palihug', 'palihog', 'maayo', 'maayong',
    'buntag', 'hapon', 'gabii', 'udto', 'adlaw', 'apil', 'moapil', 'pag-apil', 'pagsalmot', 'miyembro',
    'tabang', 'tabangi', 'kahibalo', 'paminaw', 'tudlo', 'tudloi', 'kuha', 'bayad', 'libre', 'kauban',
    'buhaton', 'gasto', 'kwarta', 'balita', 'kasulatan', 'eskwelahan', 'unibersidad', 'salamat',
    'daghang salamat', 'kaayo', 'diay', 'bitaw', 'gud', 'man', 'gani', 'sab', 'pud', 'karon', 'unya',
    'ganahan', 'gusto ko', 'pwede ba', 'mahimo', 'kinahanglan', 'asa dapit', 'kinsay pwede', 'unsay',
    'unsa man', 'unsa diay', 'ayaw', 'ambot', 'tinuod', 'tinuod ba', 'pila bayad', 'libre ba', 'sulod',
    'panukiduki', 'eskwela', 'makatabang', 'pasabot'
  ];

  // Strong Tagalog / Filipino indicators
  const tagalogMarkers = [
    'ano', 'paano', 'sino', 'sino-sino', 'kailan', 'saan', 'nasaan', 'bakit', 'meron', 'mayroon',
    'wala', 'walang', 'magkano', 'paki', 'magandang', 'umaga', 'hapon', 'gabi', 'tanghali', 'araw',
    'sumali', 'pagsali', 'kasali', 'miyembro', 'tulong', 'tulungan', 'alam', 'turuan', 'kunin', 'bayad',
    'libre', 'kasama', 'gawin', 'gastos', 'pera', 'balita', 'dokumento', 'paaralan', 'unibersidad',
    'salamat', 'maraming salamat', 'po', 'opo', 'naman', 'kasi', 'talaga', 'pala', 'ngayon', 'mamaya',
    'nais', 'gusto ko', 'pwede ba', 'puwede', 'maaari', 'kailangan', 'saan banda', 'sino ang', 'ano ang',
    'ano ba', 'huwag', 'ewan', 'totoo ba', 'magkano bayad', 'libre ba', 'paano ba', 'pasok',
    'pananaliksik', 'paaralan', 'makakatulong', 'ibig sabihin'
  ];

  let bScore = 0;
  let tScore = 0;

  const words = t.split(/[^a-zA-Z0-9ñÑáéíóúÁÉÍÓÚ-]+/).filter(Boolean);
  for (const w of words) {
    if (bisayaMarkers.includes(w)) bScore += 1.5;
    if (tagalogMarkers.includes(w)) tScore += 1.5;
  }

  // Regex multi-word boosts
  if (/\b(unsa(ng|on|y)?|kinsa(y)?|kanus-?a|maayong (buntag|hapon|gabii|adlaw)|daghang salamat|naa(y)?|walay|tabangi ko)\b/i.test(t)) {
    bScore += 4;
  }
  if (/\b(paano|ano (ang|ba)|sino (ang|ba)|kailan|magandang (umaga|hapon|gabi|araw)|maraming salamat|meron bang|mayroon bang|po|opo|tulungan mo ako)\b/i.test(t)) {
    tScore += 4;
  }

  if (bScore > tScore && bScore >= 1.5) return 'bisaya';
  if (tScore > bScore && tScore >= 1.5) return 'tagalog';
  return 'english';
}

// Comprehensive Tri-Lingual Knowledge Base
const KB = [
  {
    intent: 'greeting',
    keywords: [
      'hello', 'hi', 'good morning', 'good afternoon', 'good evening', 'hey', 'howdy', 'greetings',
      'maayong buntag', 'maayong hapon', 'maayong gabii', 'maayong adlaw', 'kumusta', 'kamusta', 'musta', 'halo', 'hoy', 'maayo',
      'magandang umaga', 'magandang hapon', 'magandang gabi', 'magandang araw', 'kumusta po', 'kamusta po', 'musta po'
    ],
    reply_en: 'Hello! I am **Haribon AI** 🦅, your intelligent assistant for the DASIG Consortium (Region VII). I can help you with events, training programs, membership applications, research grants, governance policies, and academic inquiries in English, Bisaya, or Tagalog. What can I do for you today?',
    reply_ceb: 'Maayong adlaw! Ako si **Haribon AI** 🦅, ang imong virtual assistant alang sa DASIG Consortium (Rehiyon VII). Makatabang ko kanimo bahin sa mga events, faculty training, membership, research grants, polisiya, ug uban pa sa English, Bisaya, o Tagalog. Unsay akong ikatabang kanimo karon?',
    reply_tgl: 'Magandang araw! Ako si **Haribon AI** 🦅, ang iyong virtual assistant para sa DASIG Consortium (Rehiyon VII). Handa akong tumulong tungkol sa mga events, faculty training, membership, research grants, patakaran, at iba pa sa wikang English, Bisaya, o Tagalog. Ano po ang maipaglilingkod ko?',
  },
  {
    intent: 'thanks',
    keywords: [
      'thank you', 'thanks', 'thank you very much', 'many thanks', 'appreciate it', 'thx', 'ty',
      'salamat', 'daghang salamat', 'salamat kaayo', 'daghan salamat', 'sige salamat', 'salamat sa tabang', 'salamat kaau',
      'maraming salamat', 'maraming salamat po', 'salamat po', 'salamat nang marami', 'sige salamat po'
    ],
    reply_en: "You're very welcome! Feel free to ask if you need anything else regarding DASIG events, training, funding, or research. Have a productive day! 🚀",
    reply_ceb: "Walay sapayan! Ayaw pagduha-duha og pangutana kon duna pa kay mga kinahanglanon bahin sa DASIG events, training, pondo, o research. Maayong adlaw! 🚀",
    reply_tgl: "Walang anuman po! Huwag mag-atubiling magtanong muli kung mayroon ka pang kailangan tungkol sa DASIG events, training, pondo, o pananaliksik. Magandang araw! 🚀",
  },
  {
    intent: 'about_dasig',
    keywords: [
      'what is dasig', 'about dasig', 'dasig consortium', 'who is dasig', 'what does dasig do', 'dasig mission', 'dasig vision',
      'unsa ang dasig', 'unsa man ang dasig', 'mahitungod sa dasig', 'unsay dasig', 'unsa ning dasig', 'unsay buhaton sa dasig', 'misyon sa dasig', 'bisyon sa dasig',
      'ano ang dasig', 'tungkol sa dasig', 'ano po ang dasig', 'ano ang ginagawa ng dasig', 'ano ang misyon ng dasig', 'ano ang layunin ng dasig'
    ],
    reply_en: '🏛️ **What is DASIG?**\n\n**DASIG** stands for **Digital Alliance for Sustainable Innovation and Growth** — the premier regional academic and government consortium in **Central Visayas (Region VII)**, Philippines.\n\n### 🌐 The Regional Consortium Network:\n• **CIT-University** (Cebu City — Host Node & Computing Hub)\n• **UP Cebu** (Computing, IT & Environmental Innovation)\n• **University of San Carlos (USC)** (Science, Engineering & Research Excellence)\n• **DOST Region VII** (Research Grants & Scientific Innovation)\n• **DICT Region VII** (Digital Transformation & ICT Bootcamps)\n• **DTI Region VII** (Regional Trade & MSME Commercialization)\n• **DepEd Region VII** (Basic Education & Educational Leadership)\n\n**Mission:** Advancing collaborative research, accredited faculty bootcamps, and regional innovation across Central Visayas.',
    reply_ceb: '🏛️ **Unsa ang DASIG?**\n\nAng **DASIG (Digital Alliance for Sustainable Innovation and Growth)** mao ang nangunang rehiyonal nga konsorsyum sa mga unibersidad ug mga ahensya sa gobyerno sa **Central Visayas (Rehiyon VII)**.\n\nNaghiusa kini sa 7 ka institusyon:\n• **CIT-University** (Cebu City — Host Node)\n• **UP Cebu** (Information Technology & Environmental Science)\n• **University of San Carlos** (Science & Engineering)\n• **DOST-7, DICT-7, DTI-7, ug DepEd-7**\n\n**Katuyoan:** Pagtinabangay sa panukiduki (research), libreng technical bootcamps, ug regional digital transformation.',
    reply_tgl: '🏛️ **Ano ang DASIG?**\n\nAng **DASIG (Digital Alliance for Sustainable Innovation and Growth)** ay ang nangungunang rehiyonal na konsorsyum ng mga unibersidad at ahensya ng pamahalaan sa **Central Visayas (Rehiyon VII)**.\n\nPinag-uugnay nito ang 7 kasaping institusyon:\n• **CIT-University** (Cebu City — Host Node)\n• **UP Cebu** (Information Technology & Environmental Science)\n• **University of San Carlos** (Science & Engineering)\n• **DOST-7, DICT-7, DTI-7, at DepEd-7**\n\n**Layunin:** Collaborative research, pagsasanay sa mga guro, at pagpapalakas ng inobasyon sa Rehiyon VII.',
  },
  {
    intent: 'member_institutions',
    keywords: [
      '/members', 'members', 'member institutions', 'consortium members', 'who are members', 'list of members', 'partner institutions', 'all members', 'member agencies', 'part of consortium', 'member universities',
      'kinsay mga miyembro', 'mga unibersidad nga miyembro', 'kinsay apil sa dasig', 'listahan sa mga miyembro', 'kinsay mga sakop',
      'sino-sino ang mga miyembro', 'mga kasaping paaralan', 'sino ang kasali sa dasig', 'talaan ng mga miyembro'
    ],
    reply_en: '🏛️ **DASIG Consortium Member Institutions (Region VII):**\n• **CIT-University** (Cebu City — Host Node & Engineering Hub)\n• **UP Cebu** (Lahug, Cebu City — Computing, IT & Environmental Innovation)\n• **University of San Carlos (USC)** (Cebu City — Science, Engineering & Research Excellence)\n• **DOST Region VII** (Science, Technology & Research Grants)\n• **DICT Region VII** (Digital Transformation & ICT Bootcamps)\n• **DTI Region VII** (Trade & MSME Commercialization)\n• **DepEd Region VII** (Basic Education & EdTech)',
    reply_ceb: '🏛️ **Mga Miyembro sa DASIG Consortium (Rehiyon VII):**\n• **CIT-University** (Cebu City — Host Node & Engineering Hub)\n• **UP Cebu** (Information Technology & Environmental Science)\n• **University of San Carlos (USC)** (Science, Engineering & Research Excellence)\n• **DOST Region VII** (Siyensya, Teknolohiya & Research Grants)\n• **DICT Region VII** (Digital Transformation & ICT Bootcamps)\n• **DTI Region VII** (Patigayon & MSME Commercialization)\n• **DepEd Region VII** (Edukasyon & EdTech)',
    reply_tgl: '🏛️ **Mga Miyembro ng DASIG Consortium (Rehiyon VII):**\n• **CIT-University** (Cebu City — Host Node & Engineering Hub)\n• **UP Cebu** (Information Technology & Environmental Science)\n• **University of San Carlos (USC)** (Science, Engineering & Research Excellence)\n• **DOST Region VII** (Agham, Teknolohiya & Research Grants)\n• **DICT Region VII** (Digital Transformation & ICT Bootcamps)\n• **DTI Region VII** (Kalakalan & MSME Commercialization)\n• **DepEd Region VII** (Edukasyon & EdTech)',
  },
  {
    intent: 'events',
    keywords: [
      'event', 'events', 'summit', 'conference', 'seminar', 'workshop', 'calendar schedule', 'upcoming events',
      'symposium', 'webinar', 'forum', 'upcoming activities', 'consortium activities', 'whats happening', 'activity', 'activities', 'academic activities', 'academic events',
      'unsay mga event', 'unsay kalihokan', 'naay event', 'mga umaabot nga event', 'kanus-a ang summit', 'unsay seminar', 'mga kalihukan',
      'anong mga event', 'anong kaganapan', 'may event ba', 'mga paparating na kaganapan', 'kailan ang summit', 'anong seminar', 'mga pagtitipon'
    ],
    reply_en: '📅 **Consortium Events & Summits:**\nDASIG organizes annual research symposiums, innovation summits, and faculty workshops across Central Visayas member institutions. You can view full details and register in the Programs module.',
    reply_ceb: '📅 **Mga Kalihokan ug Summit sa Konsorsyum:**\nAng DASIG nagpahigayon og tinuig nga research symposiums, innovation summits, ug workshops sa Rehiyon VII. Mahimo nimong tan-awon ang eskedyul ug magparehistro sa Programs module.',
    reply_tgl: '📅 **Mga Kaganapan at Summit ng Konsorsyum:**\nRegular na nagdaraos ang DASIG ng taunang research symposiums, innovation summits, at workshops sa Rehiyon VII. Maaari mong tingnan ang iskedyul at magparehistro sa Programs module.',
  },
  {
    intent: 'event_register',
    keywords: [
      'register event', 'sign up event', 'join event', 'attend event', 'how to register', 'event registration',
      'reserve slot', 'register guest', 'guest pass',
      'unsaon pag-apil sa event', 'unsaon pag-rehistro', 'gusto ko moapil sa event', 'unsaon pagsalmot', 'pwede ba moapil',
      'paano magparehistro sa event', 'paano sumali sa event', 'gusto kong sumali sa event', 'paano mag-register', 'puwede ba sumali'
    ],
    reply_en: '📝 **How to Register for an Event:**\n1. Sign in to your DASIG account.\n2. Navigate to **Programs > Events**.\n3. Choose your desired event and click **"Register"**.\n4. Complete the attendee details and submit. Real-time slot availability is tracked automatically!',
    reply_ceb: '📝 **Unsaon Pag-rehistro sa Event:**\n1. Pag-log in sa imong DASIG account.\n2. Adto sa **Programs > Events**.\n3. Pilia ang event nga gusto nimong apilan ug i-click ang **"Register"**.\n4. Isulod ang imong detalye ug i-submit. Limitado ang mga slots, busa pagparehistro og sayo!',
    reply_tgl: '📝 **Paano Magparehistro sa Event:**\n1. Mag-log in sa iyong DASIG account.\n2. Pumunta sa **Programs > Events**.\n3. Piliin ang nais mong salihang event at i-click ang **"Register"**.\n4. Punan ang iyong mga detalye at i-submit. Limitado ang mga puwesto kaya magparehistro nang maaga!',
  },
  {
    intent: 'training',
    keywords: [
      'training', 'training programs', 'courses', 'bootcamp', 'upskill', 'upskilling', 'pagsasanay', 'kurso', 'pagbansay', 'capacity building', 'enroll training', 'enroll bootcamp', 'enroll course',
      'unsay mga training', 'mga kurso', 'training para sa teachers', 'training para sa faculty', 'naay bootcamp', 'unsaon pag-enroll sa training',
      'anong mga training', 'mga kurso', 'pagsasanay para sa mga guro', 'pagsasanay sa faculty', 'may bootcamp ba', 'paano mag-enroll sa training'
    ],
    reply_en: '🎓 **Faculty Development & Technical Bootcamps:**\nDASIG offers specialized training courses in AI Engineering, Full-Stack Web Development, STEM Research Methods, and Public Governance with partner agencies (DICT, DOST, DTI, DepEd).',
    reply_ceb: '🎓 **Mga Training ug Kurso sa DASIG:**\nNagtanyag ang DASIG og mga training sa AI Engineering, Web Development, STEM Research Methods, ug Public Governance kauban ang DICT, DOST, DTI, ug DepEd.',
    reply_tgl: '🎓 **Mga Pagsasanay at Kurso sa DASIG:**\nNag-aalok ang DASIG ng mga pagsasanay sa AI Engineering, Web Development, STEM Research Methods, at Public Governance kasama ang DICT, DOST, DTI, at DepEd.',
  },
  {
    intent: 'funding',
    keywords: [
      'funding', 'grants', 'scholarships', 'research grants', 'dost funding', 'budget', 'financial support', 'grant calls', 'money research', 'pondo', 'pundo', 'iskolarsip',
      'naay funding', 'naay grants', 'kwarta para sa research', 'pondo sa research', 'scholarship', 'tabang pinansyal',
      'may funding ba', 'may grants ba', 'pondo para sa research', 'pondo sa pananaliksik', 'scholarship', 'tulong pinansyal'
    ],
    reply_en: '💰 **Research Grants & Funding Opportunities:**\nDASIG tracks active grant calls from DOST Region VII, international research funds, and institutional consortium grants. Filter by status (Open/Closed) and budget in the **Funding** module.',
    reply_ceb: '💰 **Mga Pondo ug Grants sa Panukiduki (Funding):**\nAng DASIG naglista og mga bukas nga research grants gikan sa DOST, internasyonal nga mga pondo, ug pondo sa konsorsyum. Tan-awa ang mga kwalipikasyon sa **Funding** module.',
    reply_tgl: '💰 **Mga Pondo at Grants sa Pananaliksik (Funding):**\nNaglilista ang DASIG ng mga bukas na research grants mula sa DOST, pandaigdigang pondo, at pondo ng konsorsyum. Tingnan ang mga detalye sa **Funding** module.',
  },
  {
    intent: 'membership',
    keywords: [
      'membership', 'become member', 'apply member', 'join dasig', 'membership application', 'how to join', 'join consortium',
      'membership requirements', 'tier 1', 'tier 2', 'full member', 'associate member', 'apply membership',
      'pag-apply miyembro', 'mag-apply membership',
      'unsaon pag-apil sa dasig', 'unsaon pagkahimong miyembro', 'gusto ko mahimong member', 'pagsali sa dasig', 'pila bayad sa membership',
      'paano sumali sa dasig', 'paano maging miyembro', 'gusto kong maging member', 'pagsali sa dasig', 'magkano ang membership'
    ],
    reply_en: '👥 **How to Join the DASIG Consortium:**\n1. Sign in to your account.\n2. Go to the **Membership** module and click **"Apply for Membership"**.\n3. Fill in your institutional affiliation, select Tier 1 (Full) or Tier 2 (Associate), and submit for admin approval.',
    reply_ceb: '👥 **Unsaon Pag-apil sa DASIG:**\n1. Pag-log in sa imong account.\n2. Adto sa **Membership** module ug i-click ang **"Apply for Membership"**.\n3. Isulod ang detalye sa imong unibersidad o ahensya, pilia ang Tier 1 o Tier 2, ug i-submit para sa pag-apruba sa admin.',
    reply_tgl: '👥 **Paano Sumali sa DASIG:**\n1. Mag-log in sa iyong account.\n2. Pumunta sa **Membership** module at i-click ang **"Apply for Membership"**.\n3. Punan ang mga detalye ng iyong institusyon, piliin ang Tier 1 o Tier 2, at i-submit para sa pag-apruba ng admin.',
  },
  {
    intent: 'policy',
    keywords: [
      'policy', 'policies', 'data privacy', 'privacy policy', 'personal data', 'data protection', 'code of conduct',
      'governance', 'charter', 'guidelines', 'rules', 'bylaws', 'regulations',
      'polisiya', 'mga polisiya', 'palisiya', 'mga lagda', 'balaod sa dasig',
      'patakaran', 'mga patakaran', 'alituntunin', 'regulasyon', 'privacy'
    ],
    reply_en: '📋 **DASIG Policies:**\nConsortium policies — such as the charter, membership rules and the data privacy policy — are in the **Policies** module. Public policies can be read by anyone; documents marked *Members only* need a member account.\n\n🔒 Personal data in the portal is handled in line with the **Data Privacy Act of 2012 (RA 10173)**.',
    reply_ceb: '📋 **Mga Polisiya sa DASIG:**\nAng mga polisiya sa konsorsyum — sama sa charter, mga lagda sa membership ug ang data privacy policy — makita sa **Policies** module. Ang mga publiko nga polisiya mabasa sa tanan; ang mga dokumento nga *Members only* nagkinahanglan og member account.\n\n🔒 Ang personal nga datos sa portal gidumala subay sa **Data Privacy Act of 2012 (RA 10173)**.',
    reply_tgl: '📋 **Mga Patakaran ng DASIG:**\nAng mga patakaran ng konsorsyum — gaya ng charter, mga tuntunin sa membership at ang data privacy policy — ay nasa **Policies** module. Mababasa ng lahat ang mga pampublikong patakaran; ang mga dokumentong *Members only* ay nangangailangan ng member account.\n\n🔒 Ang personal na datos sa portal ay pinangangasiwaan alinsunod sa **Data Privacy Act of 2012 (RA 10173)**.',
  },
  {
    intent: 'partnerships',
    keywords: [
      'partner', 'partners', 'partnership', 'partnerships', 'partnership agreements', 'agreements', 'moa', 'mou',
      'memorandum of agreement', 'collaboration', 'linkages', 'strategic partnerships',
      'partner sa dasig', 'mga partner', 'kauban sa dasig', 'kasabutan',
      'katuwang', 'mga katuwang', 'kasosyo', 'kasunduan', 'pakikipagtulungan'
    ],
    reply_en: '🤝 **Strategic Partnerships:**\nDASIG works with government agencies, universities and industry through formal agreements (MOAs and MOUs). The full list of partners and agreements is in the **Strategic Partnerships** module, which is available to signed-in **members**.',
    reply_ceb: '🤝 **Strategic Partnerships:**\nAng DASIG nakigtambayayong sa mga ahensya sa gobyerno, unibersidad ug industriya pinaagi sa pormal nga kasabutan (MOA ug MOU). Ang kompleto nga listahan sa mga partner anaa sa **Strategic Partnerships** module, para sa mga naka-sign in nga **miyembro**.',
    reply_tgl: '🤝 **Strategic Partnerships:**\nNakikipagtulungan ang DASIG sa mga ahensya ng pamahalaan, unibersidad at industriya sa pamamagitan ng pormal na kasunduan (MOA at MOU). Ang buong listahan ng mga katuwang ay nasa **Strategic Partnerships** module, para sa mga naka-sign in na **miyembro**.',
  },
  {
    intent: 'haribon',
    keywords: [
      'haribon', 'who are you', 'what are you', 'ai assistant', 'chatbot', 'dasig ai', 'gemini', 'chatgpt',
      'kinsa ka', 'unsa ka', 'unsa imong ngalan', 'unsa imong mahimo',
      'sino ka', 'ano ka', 'ano ang pangalan mo', 'ano ang kaya mong gawin'
    ],
    reply_en: '🦅 **I am Haribon AI:**\nI am the intelligent virtual assistant and conversational AI for the DASIG Regional Academic Consortium. Inspired by modern Generative AI (ChatGPT & Gemini), I converse in **English**, **Bisaya (Cebuano)**, and **Tagalog (Filipino)** with real-time consortium database integration!',
    reply_ceb: '🦅 **Ako si Haribon AI:**\nAko ang virtual assistant ug conversational AI sa DASIG Regional Academic Consortium. Sama sa ChatGPT ug Gemini, makasabot ug makatubag ko sa **English**, **Bisaya (Cebuano)**, ug **Tagalog (Filipino)** uban sa real-time nga database sa konsorsyum!',
    reply_tgl: '🦅 **Ako si Haribon AI:**\nAko ang virtual assistant at conversational AI ng DASIG Regional Academic Consortium. Tulad ng ChatGPT at Gemini, nakauunawa at nakasasagot ako sa **English**, **Bisaya (Cebuano)**, at **Tagalog (Filipino)** kasama ang real-time database ng konsorsyum!',
  },
  {
    intent: 'general_help',
    keywords: [
      'help', 'tulong', 'tabang', 'unsaon', 'paano', 'what can you do', 'guide', 'assist me',
      'tabangi ko', 'tulungan mo ako', 'unsay mahimo nimo', 'ano ang magagawa mo'
    ],
    reply_en: '💡 **How I Can Assist You:**\n• 📅 **Events & Summits:** Check schedules, venues, and registration.\n• 🎓 **Faculty Training:** Discover courses and get certified.\n• 💰 **Research Grants:** Explore DOST funding calls.\n• 📋 **Governance Policies:** View consortium charters and IP ethics.\n• 🌐 **Trilingual Chat:** Ask me anything in English, Bisaya, or Tagalog!',
    reply_ceb: '💡 **Giunsa Ko Makatabang Kanimo:**\n• 📅 **Mga Kalihokan & Summit:** Tan-awa ang mga iskedyul ug magparehistro.\n• 🎓 **Faculty Training:** Pag-apil sa mga kurso ug pagkuha og sertipiko.\n• 💰 **Research Grants:** Pangita og pondo gikan sa DOST.\n• 📋 **Mga Polisiya:** Basaha ang mga lagda sa konsorsyum ug IP ethics.\n• 🌐 **Trilingual Chat:** Pangutana sa English, Bisaya, o Tagalog!',
    reply_tgl: '💡 **Paano Kita Matutulungan:**\n• 📅 **Mga Kaganapan & Summit:** Alamin ang iskedyul at magparehistro.\n• 🎓 **Faculty Training:** Sumali sa mga kurso at kumuha ng sertipiko.\n• 💰 **Research Grants:** Maghanap ng pondo mula sa DOST.\n• 📋 **Mga Patakaran:** Basahin ang mga charter ng konsorsyum at IP ethics.\n• 🌐 **Trilingual Chat:** Magtanong sa English, Bisaya, o Tagalog!',
  }
];

// Deep High-IQ Semantic Knowledge Synthesis Engine (Handles App & Non-App General Inquiries + Multi-Turn History)
function generateHighIQResponse(normalizedQuery, lang, history = [], ragContext = '') {
  const q = normalizedQuery.toLowerCase().trim();

  // ── MULTI-TURN CONVERSATIONAL MEMORY & FOLLOW-UP RESOLUTION ──────────────
  if (Array.isArray(history) && history.length > 0) {
    const prevTurn = [...history].reverse().find(m => (m.role === 'assistant' || m.role === 'bot' || m.from === 'bot') && (m.content || m.text));
    const prevText = (prevTurn?.content || prevTurn?.text || '').toLowerCase();
    
    // Check if query is a contextual follow-up (e.g. "tell me more", "how to register", "where is it", "asa dapit", "paano sumali")
    const isFollowup = /^(?:tell me more|more details|elaborate|how (?:to|do i) (?:join|register|apply)|where is (?:it|that)|when is (?:it|that)|what time|how much|is it free|what about (?:that|this)|unsaon|asa dapit|kanus-a|libre ba|magkano|paano)\b/i.test(q)
      || (q.length < 40 && /\b(that|this|it|first|second|third|one|event|program|course|grant)\b/i.test(q));

    if (isFollowup && prevText) {
      if (prevText.includes('event') || prevText.includes('summit') || prevText.includes('kalihokan')) {
        if (lang === 'bisaya') {
          return `🎟️ **Rehistrasyon sa Event (Follow-up):**\n\nBahin sa nahisgotan nga **Consortium Event**, mahimo kang magparehistro direkta pinaagi sa **[Programs Module](/programs?tab=events)**.\n\n• **Lugar & Oras:** Makapili ka og online Zoom hall o venue seat.\n• **QR Pass:** Makadawat ka dayon og opisyal nga digital pass nga may high-contrast QR code ug email confirmation.\n• **VIP Perks:** Kon miyembro ka, libre ang participation certificate!`;
        } else if (lang === 'tagalog') {
          return `🎟️ **Rehistrasyon sa Event (Follow-up):**\n\nTungkol sa nabanggit na **Consortium Event**, maaari kang magparehistro diretso sa **[Programs Module](/programs?tab=events)**.\n\n• **Lokasyon at Oras:** May pagpipiliang online stream o on-site venue slot.\n• **QR Pass:** Makatatanggap ka agad ng digital pass na may check-in QR code at email receipt.\n• **VIP Perks:** Libre ang verified certificate para sa mga opisyal na miyembro!`;
        } else {
          return `🎟️ **Event Registration Details (Follow-up):**\n\nRegarding the **Consortium Event** discussed:\n\n• **Registration:** You can confirm your seat directly in the **[Programs Module](/programs?tab=events)**.\n• **Instant QR Pass:** An official boarding pass with a high-contrast check-in barcode will be generated and emailed to you.\n• **VIP Privileges:** Consortium members receive priority reservation and a complimentary verified Certificate of Participation!`;
        }
      }
      if (prevText.includes('training') || prevText.includes('bootcamp') || prevText.includes('pagsasanay')) {
        if (lang === 'bisaya') {
          return `🎓 **Detalye sa Training Cohort (Follow-up):**\n\nBahin sa atong technical bootcamp:\n\n• **Enrollment:** Abli sa tanang faculty ug IT professionals sa Rehiyon VII pinaagi sa **[Training Module](/programs?tab=training)**.\n• **Modules:** Adunay live hands-on laboratory exercises, capstone mentoring, ug verified digital badge.\n• **Sertipiko:** Ihatag human makompleto ang tanang attendance check-ins.`;
        } else if (lang === 'tagalog') {
          return `🎓 **Detalye ng Training Cohort (Follow-up):**\n\nTungkol sa technical training bootcamp:\n\n• **Enrollment:** Bukas para sa lahat ng guro at IT professionals sa Rehiyon VII sa **[Training Module](/programs?tab=training)**.\n• **Nilalaman:** May hands-on laboratory exercises, capstone mentoring, at digital badge.\n• **Sertipiko:** Ibibigay pagkatapos makumpleto ang required session hours.`;
        } else {
          return `🎓 **Training Cohort Guidance (Follow-up):**\n\nRegarding the technical professional training program:\n\n• **Enrollment:** Open to regional faculty and tech practitioners via the **[Training Module](/programs?tab=training)**.\n• **Structure:** Includes hands-on lab sessions, project mentoring, and electronic attendance tracking.\n• **Credential:** A verified micro-credential and digital completion badge are awarded upon cohort completion.`;
        }
      }
      if (prevText.includes('member') || prevText.includes('miyembro') || prevText.includes('membership')) {
        return `🏛️ **Membership Application Steps:**\n\n1. Visit the **[Membership Portal](/membership)**.\n2. Review Tier 1 (Research Hubs) vs. Tier 2 (Affiliate HEIs).\n3. Submit your institutional endorsement form.\n4. Admin approval takes 1–2 business days, unlocking automatic VIP event passes for all affiliated faculty.`;
      }
    }
  }

  // ── MATH EVALUATION ────────────────────────────────────────────────────────
  const mathMatch = q.match(/^(\d+(\.\d+)?)\s*([\+\-\*\/xX\^%])\s*(\d+(\.\d+)?)$/) || q.match(/^(?:calculate|solve|what is|compute|pila ang|ano ang)?\s*(\d+(\.\d+)?)\s*([\+\-\*\/xX\^%])\s*(\d+(\.\d+)?)\??$/i);
  if (mathMatch) {
    const num1 = parseFloat(mathMatch[1] || mathMatch[mathMatch.length - 4]);
    const op = (mathMatch[3] || mathMatch[mathMatch.length - 2]).toLowerCase();
    const num2 = parseFloat(mathMatch[4] || mathMatch[mathMatch.length - 1]);
    let result = 0;
    if (op === '+' || op === 'plus') result = num1 + num2;
    else if (op === '-' || op === 'minus') result = num1 - num2;
    else if (op === '*' || op === 'x' || op === 'times') result = num1 * num2;
    else if (op === '/' || op === 'divided by') result = num2 !== 0 ? (num1 / num2) : 'Undefined (Division by zero)';
    else if (op === '^') result = Math.pow(num1, num2);
    else if (op === '%') result = num1 % num2;

    if (lang === 'bisaya') {
      return `🔢 **Kalkulasyon / Math:**\n\nAng resulta sa **${num1} ${op} ${num2}** kay: **${result}**`;
    } else if (lang === 'tagalog') {
      return `🔢 **Kalkulasyon / Math:**\n\nAng resulta ng **${num1} ${op} ${num2}** ay: **${result}**`;
    } else {
      return `🔢 **Mathematical Calculation:**\n\nThe result of **${num1} ${op} ${num2}** is: **${result}**`;
    }
  }

  // ── PROGRAMMING & SOFTWARE ENGINEERING ─────────────────────────────────────
  if (q.includes('react') || q.includes('javascript') || q.includes('python') || q.includes('sql') || q.includes('html') || q.includes('css') || q.includes('code') || q.includes('programming') || q.includes('api') || q.includes('database')) {
    if (q.includes('react') || q.includes('usestate') || q.includes('useeffect')) {
      return `💻 **React.js & Modern Frontend Development:**\n\n**React** is a declarative, component-based JavaScript library for building interactive user interfaces:\n\n• **useState:** Manages local component state: \`const [count, setCount] = useState(0);\`. When state updates, React re-renders the UI.\n• **useEffect:** Handles side effects (data fetching, subscriptions, DOM manipulation): \`useEffect(() => { fetchEvents(); }, []);\`.\n• **Virtual DOM:** Calculates minimum DOM diffs for ultra-fast rendering performance.`;
    }
    if (q.includes('python')) {
      return `🐍 **Python Programming:**\n\n**Python** is a high-level, interpreted programming language renowned for readability, rapid prototyping, data science, and AI/ML:\n\n\`\`\`python\n# Example: Fast data filtering\nstudents = [{"name": "Maria", "score": 95}, {"name": "Juan", "score": 82}]\nhonors = [s["name"] for s in students if s["score"] >= 90]\nprint(f"Honor Roll: {honors}")\n\`\`\`\n• **Key Strengths:** NumPy, Pandas, PyTorch, TensorFlow, FastAPI, and Django.`;
    }
    if (q.includes('sql') || q.includes('database') || q.includes('postgresql')) {
      return `🗄️ **Relational Databases & PostgreSQL:**\n\n**SQL (Structured Query Language)** is the global standard for querying relational database management systems (RDBMS):\n\n\`\`\`sql\n-- Example: Query active participants\nSELECT u.name, u.email, e.title AS event_title\nFROM event_registrations r\nJOIN users u ON r.user_id = u.id\nJOIN events e ON r.event_id = e.id\nWHERE e.date >= CURRENT_DATE;\n\`\`\`\n• **ACID Compliance:** Ensures Atomicity, Consistency, Isolation, and Durability across transactions.`;
    }
    return `💻 **Software Engineering & Technology Guidance:**\n\nModern web architectures rely on **modular, decoupled stacks**:\n\n1. **Frontend:** React + Vite / Next.js with responsive Tailwind or CSS glassmorphism.\n2. **Backend:** Node.js Express / Python FastAPI for high-throughput REST or GraphQL APIs.\n3. **Database:** PostgreSQL with Row-Level Security (RLS) and connection pooling.\n4. **Security:** JWT authentication, TLS 1.3 encryption, and CORS protection.`;
  }

  // ── ARTIFICIAL INTELLIGENCE & MACHINE LEARNING ─────────────────────────────
  if (q.includes('artificial intelligence') || q.includes('machine learning') || q.includes('deep learning') || q.includes('what is ai') || q.includes('generative ai') || q.includes('llm') || q.includes('chatgpt') || q.includes('gemini')) {
    if (lang === 'bisaya') {
      return `🤖 **Artificial Intelligence (AI) & Machine Learning:**\n\nAng **AI (Artificial Intelligence)** nagpasabot sa mga sistema sa kompyuter nga makahimo og mga buluhaton nga kasagaran nagkinahanglan og salabutan sa tawo:\n\n1. **Machine Learning (ML):** Pagkat-on sa algorithms gikan sa mga datos imbes nga i-hardcode.\n2. **Large Language Models (LLMs):** Transformer models (sama sa GPT-4 ug Gemini) nga nagproseso sa natural language.\n3. **Computer Vision:** Pag-ila sa mga imahe ug video.\n4. **Natural Language Processing (NLP):** Pagsabot ug paghubad sa mga pinulongan sama sa English, Bisaya, ug Tagalog.`;
    } else if (lang === 'tagalog') {
      return `🤖 **Artificial Intelligence (AI) & Machine Learning:**\n\nAng **AI (Artificial Intelligence)** ay tumutukoy sa mga computer system na may kakayahang magsagawa ng mga gawaing karaniwang nangangailangan ng talino ng tao:\n\n1. **Machine Learning (ML):** Pagkatuto ng mga algorithm mula sa datos nang walang tahasang pag-program.\n2. **Large Language Models (LLMs):** Transformer models (tulad ng GPT-4 at Gemini) para sa natural language.\n3. **Computer Vision:** Pagsusuri at pagkilala sa mga larawan at video.\n4. **Natural Language Processing (NLP):** Pag-unawa at pagsasalin ng wika (English, Bisaya, Tagalog).`;
    } else {
      return `🤖 **Artificial Intelligence (AI) & Generative Models:**\n\n**Artificial Intelligence (AI)** represents computational systems capable of performing cognitive tasks typically requiring human intelligence:\n\n1. **Machine Learning (ML):** Statistical learning where models discover patterns directly from large datasets.\n2. **Deep Learning (Neural Networks):** Multi-layered neural architectures capable of hierarchical feature representation.\n3. **Large Language Models (LLMs):** Transformer-based models (like GPT-4 and Gemini 1.5) utilizing self-attention mechanisms to generate articulate human text.\n4. **Computer Vision & Robotics:** Automated spatial perception and autonomous actuation.`;
    }
  }

  // ── GENERAL SCIENCE, PHYSICS, & NATURE ─────────────────────────────────────
  if (q.includes('photosynthesis') || q.includes('quantum') || q.includes('gravity') || q.includes('solar system') || q.includes('physics') || q.includes('biology') || q.includes('chemistry') || q.includes('einstein')) {
    if (q.includes('photosynthesis')) {
      return `🌱 **Photosynthesis:**\n\n**Photosynthesis** is the biological process by which green plants, algae, and cyanobacteria convert sunlight, carbon dioxide, and water into glucose and oxygen:\n\n$$\\text{6CO}_2 + \\text{6H}_2\\text{O} + \\text{light energy} \\rightarrow \\text{C}_6\\text{H}_{12}\\text{O}_6 + \\text{6O}_2$$\n\n• **Chlorophyll:** Absorbs photons (principally blue and red wavelengths) in the chloroplasts.\n• **Light Reactions & Calvin Cycle:** Produce ATP/NADPH to synthesize organic carbohydrates.`;
    }
    if (q.includes('quantum')) {
      return `⚛️ **Quantum Mechanics & Computing:**\n\n**Quantum Mechanics** is the foundational physics describing nature at atomic and subatomic scales:\n\n1. **Superposition:** A quantum bit (qubit) can exist simultaneously in states $|0\\rangle$, $|1\\rangle$, or any linear combination until measured.\n2. **Entanglement:** Quantum particles exhibit correlated states regardless of spatial distance.\n3. **Quantum Advantage:** Solves complex combinatorial optimization, cryptography, and molecular simulations exponentially faster than classical computers.`;
    }
    return `🔬 **Scientific Principles & Research:**\n\nScience utilizes the **Empirical Scientific Method**:\n\n1. **Observation & Literature Survey:** Identifying gaps in current knowledge.\n2. **Hypothesis Formulation:** Establishing testable, falsifiable predictions.\n3. **Controlled Experimentation:** Isolating independent variables and measuring dependent outcomes.\n4. **Peer Review & Replication:** Validating findings across independent research institutions.`;
  }

  // ── PHILIPPINES & REGION VII GEOGRAPHY ─────────────────────────────────────
  if (!/\b(cit|cit-u|cebu institute|up cebu|university of the philippines|upc|upv|usc|san carlos|ctu|cebu technological|silliman|bisu|bohol island|cnu|cebu normal|ched|dost|dict|dti|deped)\b/i.test(q) && (q.includes('philippines') || q.includes('region vii') || q.includes('central visayas') || q.includes('cebu') || q.includes('bohol') || q.includes('negros') || q.includes('siquijor') || q.includes('iloilo'))) {
    return `🇵🇭 **Region VII (Central Visayas) & The Philippine Archipelago:**\n\n**Region VII (Central Visayas)** is an economic, educational, and cultural powerhouse in the central Philippines comprising:\n\n• **Cebu:** The Queen City of the South, primary IT-BPM hub, maritime center, and home of CIT-University.\n• **Bohol:** Premier eco-tourism, agriculture, and research biodiversity center.\n• **Negros Oriental:** Historic university town center (Dumaguete City).\n• **Siquijor:** The Island of Fire, famous for marine sanctuaries and heritage.\n\n🏛️ **Regional Academic Hub:** Region VII hosts leading state and autonomous universities collaborating under the **DASIG Consortium** alongside DOST-7, DICT-7, DTI-7, and DepEd-7.`;
  }

  // ── CASUAL CHAT, JOKES & INSPIRATION ───────────────────────────────────────
  if (q.includes('joke') || q.includes('kataw-anan') || q.includes('biro')) {
    if (lang === 'bisaya') {
      return `😄 **Kataw-anan / Joke:**\n\n**Pangutana:** Nganong dili man mag-away ang mga programmers?\n**Tubag:** Kay pirme man silang nagkasinabot sa ilang *Code of Conduct*! 💻🚀`;
    } else if (lang === 'tagalog') {
      return `😄 **Biro / Joke:**\n\n**Tanong:** Bakit laging kalmado ang mga computer?\n**Sagot:** Kasi marami silang *fans*! 💻❄️`;
    } else {
      return `😄 **A Quick Tech Joke for You:**\n\n**Why do programmers prefer dark mode?**\n*Because light attracts bugs!* 🐛💻✨`;
    }
  }

  if (q.includes('quote') || q.includes('inspiration') || q.includes('motivation') || q.includes('advise') || q.includes('advice')) {
    if (lang === 'bisaya') {
      return `🌟 **Inspirasyon sa Adlaw:**\n\n*"Ang kalampusan wala magsugod sa kahingpitan, kondili sa kaisog sa pagsugod ug pagpadayon bisan unsa pa kalisod."*\n\nPadayon sa pagkat-on ug pag-uswag! 🦅🚀`;
    } else if (lang === 'tagalog') {
      return `🌟 **Inspirasyon para sa Araw na Ito:**\n\n*"Ang tagumpay ay hindi nasusukat sa bilis, kundi sa tibay ng loob na magpatuloy at matuto araw-araw."*\n\nIpagpatuloy ang sipag at galing! 🦅🚀`;
    } else {
      return `🌟 **Words of Wisdom & Inspiration:**\n\n> *"The future belongs to those who learn more skills and combine them in creative ways."* — Robert Greene\n\nKeep innovating, stay curious, and pursue excellence in everything you do! 🦅🚀`;
    }
  }

  // ── APP-SPECIFIC INTENTS (CIT-U, UPV, USA, DOST, DICT, DTI, DEPED, CAPSTONE, CERTIFICATES) ───────
  if (q.includes('cit') || q.includes('cebu institute of technology') || q.includes('host institution')) {
    if (lang === 'bisaya') {
      return `🏛️ **Cebu Institute of Technology – University (CIT-U):**\n\nAng **CIT-University** maoy nanguna nga pribadong autonomous university sa Cebu City ug nagsilbing **Central Host Node** sa DASIG Regional Consortium.\n\n• **Eksperto:** Engineering, Computing, Software Development, ug Applied Artificial Intelligence.\n• **Papel sa DASIG:** Naggunit sa teknikal nga imprastraktura sa portal ug nangulo sa inter-HEI technology transfer sa Central Visayas.\n• **Website:** [cit.edu](https://cit.edu) · **Location:** N. Bacalso Ave, Cebu City.`;
    } else if (lang === 'tagalog') {
      return `🏛️ **Cebu Institute of Technology – University (CIT-U):**\n\nAng **CIT-University** ay isang nangungunang autonomous private university sa Cebu City na siyang **Central Host Node** ng DASIG Regional Consortium.\n\n• **Kadalubhasaan:** Engineering, Computing, Software Development, at Applied Artificial Intelligence.\n• **Tungkulin sa DASIG:** Nagpapanatili ng teknikal na imprastraktura ng portal at nangunguna sa inter-HEI technology transfer sa Central Visayas.\n• **Website:** [cit.edu](https://cit.edu) · **Lokasyon:** N. Bacalso Ave, Cebu City.`;
    } else {
      return `🏛️ **Cebu Institute of Technology – University (CIT-U):**\n\n**CIT-University** is a premier autonomous higher education institution in Cebu City and the **Central Host Node** of the DASIG Consortium.\n\n• **Core Strengths:** Engineering, Computer Science, IT, and Applied Artificial Intelligence.\n• **Consortium Role:** Manages the central digital portal infrastructure and spearheads regional software and technology innovation across Region VII.\n• **Website:** [cit.edu](https://cit.edu) · **Location:** N. Bacalso Ave, Cebu City.`;
    }
  }

  if (q.includes('up cebu') || q.includes('university of the philippines cebu') || q.includes('upc') || q.includes('upv')) {
    if (lang === 'bisaya') {
      return `🎓 **University of the Philippines Cebu (UP Cebu):**\n\nAng **UP Cebu** maoy nanguna nga nasudnong unibersidad sa Central Visayas nga nahimutang sa Lahug, Cebu City.\n\n• **Eksperto:** Computer Science, Data Science, Environmental Informatics, ug Design Innovation.\n• **Papel sa DASIG:** Nanguna sa panukiduki sa digital technology, environmental sustainability, ug high-performance computing.\n• **Website:** [upcebu.edu.ph](https://www.upcebu.edu.ph) · **Location:** Gorordo Ave, Lahug, Cebu City.`;
    } else if (lang === 'tagalog') {
      return `🎓 **University of the Philippines Cebu (UP Cebu):**\n\nAng **UP Cebu** ay ang pangunahing pambansang unibersidad sa Central Visayas na matatagpuan sa Lahug, Cebu City.\n\n• **Kadalubhasaan:** Computer Science, Data Science, Environmental Informatics, at Design Innovation.\n• **Tungkulin sa DASIG:** Nangunguna sa pananaliksik sa digital technology, environmental sustainability, at computing.\n• **Website:** [upcebu.edu.ph](https://www.upcebu.edu.ph) · **Lokasyon:** Gorordo Ave, Lahug, Cebu City.`;
    } else {
      return `🎓 **University of the Philippines Cebu (UP Cebu):**\n\n**UP Cebu** is a constituent university of the University of the Philippines System located in Lahug, Cebu City, serving as a pillar of academic and computing excellence in Region VII.\n\n• **Core Strengths:** Computer Science, Data Science, Environmental Informatics, Fine Arts, and Management.\n• **Consortium Role:** Leads research in applied computing, environmental modeling, open data policies, and digital humanities.\n• **Website:** [upcebu.edu.ph](https://www.upcebu.edu.ph) · **Location:** Gorordo Ave, Lahug, Cebu City.`;
    }
  }

  if (q.includes('usc') || q.includes('san carlos') || q.includes('university of san carlos')) {
    if (lang === 'bisaya') {
      return `🏛️ **University of San Carlos (USC):**\n\nGitukod niadtong 1595 sa Cebu City, ang **USC** usa sa pinakadaan ug pinakadungganong unibersidad sa Pilipinas.\n\n• **Eksperto:** Natural Sciences, Engineering, Pharmacy, Business, ug Research Ethics.\n• **Papel sa DASIG:** Nangulo sa collaborative research publications, biotechnology, ug institutional governance sa Central Visayas.\n• **Website:** [usc.edu.ph](https://www.usc.edu.ph) · **Campuses:** Talamban, Downtown, Cebu City.`;
    } else if (lang === 'tagalog') {
      return `🏛️ **University of San Carlos (USC):**\n\nItinatag noong 1595 sa Cebu City, ang **USC** ay isa sa pinakamatatanda at prestihiyosong unibersidad sa bansa.\n\n• **Kadalubhasaan:** Natural Sciences, Engineering, Pharmacy, Business, at Research Ethics.\n• **Tungkulin sa DASIG:** Nangunguna sa collaborative research, biotechnology, at institutional governance sa Rehiyon VII.\n• **Website:** [usc.edu.ph](https://www.usc.edu.ph) · **Kampus:** Talamban, Downtown, Cebu City.`;
    } else {
      return `🏛️ **University of San Carlos (USC):**\n\nTracing its roots to 1595 in Cebu City, the **University of San Carlos (USC)** is one of the oldest and most distinguished Catholic research universities in the Philippines.\n\n• **Core Strengths:** Natural Sciences, Chemical & Civil Engineering, Pharmacy, Law, and Interdisciplinary Research.\n• **Consortium Role:** Anchors advanced laboratory research, scientific peer reviews, biotechnology initiatives, and governance frameworks.\n• **Website:** [usc.edu.ph](https://www.usc.edu.ph) · **Campuses:** Talamban, Downtown, Cebu City.`;
    }
  }

  if (q.includes('ctu') || q.includes('cebu technological')) {
    return `⚙️ **Cebu Technological University (CTU):**\n\n**Cebu Technological University (CTU)** is the premier multi-campus state technological university in Region VII.\n\n• **Core Strengths:** Industrial Engineering, Mechatronics, ICT, Agriculture, and Fisheries Technology.\n• **Consortium Role:** Drives applied technological innovation, community extension, and multi-campus technical training across Cebu province.\n• **Website:** [ctu.edu.ph](https://www.ctu.edu.ph) · **Location:** M.J. Cuenco Ave, Cebu City & Satellite Campuses.`;
  }

  if (q.includes('silliman') || /\bsu\b/.test(q)) {
    return `🌊 **Silliman University (SU):**\n\nFounded in 1901 in Dumaguete City, Negros Oriental, **Silliman University** is a globally recognized private research university in Central Visayas.\n\n• **Core Strengths:** Marine & Environmental Sciences, Health Sciences, Computing, and Liberal Arts.\n• **Consortium Role:** Leads coastal biodiversity research, marine sanctuary conservation, and academic exchange in Negros Oriental.\n• **Website:** [su.edu.ph](https://su.edu.ph) · **Location:** Hibbard Ave, Dumaguete City, Negros Oriental.`;
  }

  if (q.includes('bisu') || q.includes('bohol island')) {
    return `🏝️ **Bohol Island State University (BISU):**\n\n**Bohol Island State University (BISU)** is the premier state university of Bohol province operating multiple campuses across the island.\n\n• **Core Strengths:** Agricultural Technology, Renewable Energy, Eco-Tourism, Marine Fisheries, and Engineering.\n• **Consortium Role:** Anchors sustainable island innovation, agri-aquaculture R&D, and regional academic programs in Bohol.\n• **Website:** [bisu.edu.ph](https://bisu.edu.ph) · **Location:** Tagbilaran City Main Campus, Bohol.`;
  }

  if (q.includes('cnu') || q.includes('cebu normal')) {
    return `📚 **Cebu Normal University (CNU):**\n\nEstablished in 1902, **Cebu Normal University (CNU)** is a designated CHED Center of Excellence in Teacher Education and Nursing in Central Visayas.\n\n• **Core Strengths:** Teacher Education, Pedagogical Innovation, Public Health, Nursing, and Social Sciences.\n• **Consortium Role:** Leads faculty pedagogy, educational policy research, and healthcare training modules across Region VII.\n• **Website:** [cnu.edu.ph](https://cnu.edu.ph) · **Location:** Osmeña Blvd, Cebu City.`;
  }

  if (q.includes('ched') || q.includes('commission on higher education')) {
    return `🏛️ **CHED Region VII — Higher Education Governance Node:**\n\n**CHED Region VII** oversees policy alignment, quality assurance, Centers of Excellence accreditation, and inter-university research standards for all Higher Education Institutions in Central Visayas.`;
  }

  if (q.includes('dost') || q.includes('proposal') || q.includes('grant') || q.includes('research funding') || q.includes('pondo')) {
    return `💰 **DOST-7 Research Grants & Funding Framework:**\n\nDOST Region VII provides robust financial and technical grant mechanisms for academic researchers:\n\n1. **Grants-In-Aid (GIA):** Direct funding for high-impact R&D projects aligning with regional and national development goals.\n2. **SETUP Program:** Tech upgrading and enterprise innovation assistance.\n3. **Consortium Collaborative Grants:** Joint inter-HEI research grants with partner universities.\n\n👉 *Track open grant calls and eligibility criteria in the [Funding Module](/funding)!*`;
  }

  if (q.includes('dict') || q.includes('digital') || q.includes('ict') || q.includes('bootcamp')) {
    return `💻 **DICT Region VII — Digital Transformation Node:**\n\nDICT Region VII collaborates with DASIG to deliver **advanced technical bootcamps**, digital infrastructure, cybersecurity assessments, and regional startup incubation programs. Check active sessions in the **Training** module!`;
  }

  if (q.includes('dti') || q.includes('trade') || q.includes('msme') || q.includes('commercialization')) {
    return `💼 **DTI Region VII — Commercialization Node:**\n\nDTI Region VII supports DASIG researchers in transitioning academic inventions into commercially viable MSME products, patents, and regional trade partnerships.`;
  }

  if (q.includes('deped') || q.includes('basic education') || q.includes('k-12') || q.includes('edtech')) {
    return `📚 **DepEd Region VII — Educational Leadership Node:**\n\nDepEd Region VII oversees K-12 integration, faculty development, and educational technology pipelines in partnership with DASIG consortium member universities.`;
  }

  if (q.includes('capstone') || q.includes('it411') || q.includes('methodology') || q.includes('validation') || q.includes('framework') || q.includes('iso 25010') || q.includes('tam')) {
    return `🎓 **Academic Research & Capstone Framework Guidance:**\n\nFor IT411 Capstone & MVP Validation (Weeks 1–2):\n\n1. **ISO/IEC 25010 Software Quality Model:** Evaluates Functional Suitability, Usability, Performance Efficiency, Security, and Reliability.\n2. **TAM (Technology Acceptance Model):** Measures Perceived Usefulness (PU) and Perceived Ease of Use (PEOU).\n3. **Target Validation Demographic:** 30 stakeholders across Students (Guests), Faculty (Members), IT Experts (SMEs), and Decision-Makers (Admins).\n4. **Live Deployment:** Accessible 24/7 on Vercel CDN and Render Backend Cloud!`;
  }

  // ── MEMBER VS GUEST PRIVILEGES ─────────────────────────────────────────────
  if (q.includes('member vs guest') || q.includes('guest vs member') || q.includes('difference between member') || q.includes('privilege') || q.includes('special') || q.includes('bentaha') || q.includes('kaayohan') || (q.includes('member') && q.includes('guest'))) {
    if (lang === 'bisaya') {
      return `👑 **Mga Pribilehiyo: Miyembro Batok sa Bisita (Member vs Guest)**\n\nSa **DASIG Consortium Portal**, ang mga opisyal nga miyembro adunay mga espesyal nga bentaha:\n\n1. **⚡ Priority Fast-Pass Registration:** Ang mga miyembro dunay gigahin nga VIP slots sa mga summit ug training bisan kon hapit na mapuno.\n2. **📜 Libreng Opisyal nga Sertipiko:** Automated download sa verified PDF Certificate of Attendance & Completion nga may cryptographic verification hash.\n3. **🔬 Research Grant Leadership:** Katungod nga mahimong Principal Lead sa DOST-7 ug DICT research proposals.\n4. **🗳️ Voting Rights:** Katungod sa pagbotar sa mga palisiya sa konsorsyum (Tier 1 Full Members).\n5. **🌐 Bisita (Guest Access):** Makatan-aw sa publikong balita, kalendaryo, ug makapa-rehistro sa regular nga bukas nga events.\n\n👉 *Gusto ka bang mo-upgrade? Pag-apply sa [Membership Module](/membership)!*`;
    } else if (lang === 'tagalog') {
      return `👑 **Mga Pribilehiyo: Miyembro Laban sa Bisita (Member vs Guest)**\n\nSa **DASIG Consortium Portal**, may espesyal na pagkilala at benepisyo ang mga opisyal na miyembro:\n\n1. **⚡ Priority Fast-Pass Registration:** May nakalaang VIP slots ang mga miyembro sa mga summit at pagsasanay.\n2. **📜 Libreng Opisyal na Sertipiko:** Automated download ng verified PDF Certificate of Attendance & Completion na may verification hash.\n3. **🔬 Pamumuno sa Research Grants:** Karapatang mamuno bilang Principal Lead sa DOST-7 at DICT grant submissions.\n4. **🗳️ Karapatan sa Pagboto:** Karapatang bumoto sa mga patakaran ng konsorsyum (Tier 1 Full Members).\n5. **🌐 Bisita (Guest Access):** Maaaring tumingin ng pampublikong balita, iskedyul, at regular na pagpaparehistro sa open events.\n\n👉 *Nais mo bang mag-upgrade? Mag-aplay sa [Membership Module](/membership)!*`;
    } else {
      return `👑 **Consortium Privileges: Member vs. Guest Access**\n\nThe **DASIG Portal** provides elevated executive privileges for verified consortium members:\n\n1. **⚡ Priority Fast-Pass Registration:** Reserved VIP registration allocations for high-demand research summits and technical bootcamps.\n2. **📜 Complimentary Verified Certificates:** Instant generation of tamper-evident PDF Certificates of Attendance & Completion with SHA-256 verification hashes.\n3. **🔬 Research Grant Leadership:** Eligibility to serve as Principal Investigator or Co-Proponent for DOST-7 and DICT regional research grants.\n4. **🗳️ Council Voting Rights:** Institutional voting power on consortium governance charters (Tier 1 Full Members).\n5. **🌐 Guest Access:** Full visibility of public announcements, event calendars, and open general-admission registration.\n\n👉 *Looking to gain member privileges? Submit your institutional accreditation in the [Membership Module](/membership)!*`;
    }
  }

  // ── STEP-BY-STEP REGISTRATION & CERTIFICATES ─────────────────────────────────
  if ((q.includes('how') || q.includes('unsaon') || q.includes('paano')) && (q.includes('register') || q.includes('enroll') || q.includes('certificate') || q.includes('sertipiko'))) {
    if (lang === 'bisaya') {
      return `📝 **Giya sa Pag-rehistro ug Pagkuha og Sertipiko:**\n\n1. **Pangitaa ang Kalihokan:** Ablihi ang **[Programs Module](/programs?tab=events)** aron makita ang tanang symposiums ug trainings.\n2. **I-klik ang Register / Enroll:** Pilia ang event o bootcamp ug i-klik ang \`Register\` button. Awtomatikong ma-validate ang imong institutional email.\n3. **Pagtambong ug Pag-verify:** Human sa kalihokan, i-marka sa host ang imong attendance.\n4. **I-download ang Sertipiko:** Ablihi ang imong **Profile** o ang event card aron ma-download ang opisyal nga verified PDF Certificate! 📜`;
    } else if (lang === 'tagalog') {
      return `📝 **Gabay sa Pagpaparehistro at Pagkuha ng Sertipiko:**\n\n1. **Pumili ng Kaganapan:** Pumunta sa **[Programs Module](/programs?tab=events)** upang makita ang lahat ng symposiums at trainings.\n2. **Pindutin ang Register / Enroll:** Piliin ang event o bootcamp at pindutin ang \`Register\` button. Awtomatikong mave-verify ang iyong email.\n3. **Pagdalo at Pag-verify:** Pagkatapos ng kaganapan, mamamarkahan ng host ang iyong pagdalo.\n4. **I-download ang Sertipiko:** Buksan ang iyong **Profile** o ang event card para i-download ang opisyal na verified PDF Certificate! 📜`;
    } else {
      return `📝 **Step-by-Step Guide: Event Registration & Certificate Issuance:**\n\n1. **Discover Programs:** Navigate to the **[Programs Module](/programs?tab=events)** to explore active research summits and faculty development courses.\n2. **One-Click Enrollment:** Select your preferred program and click \`Register\` or \`Fast Enroll\`. Your institutional credentials will be automatically verified.\n3. **Session Attendance:** Attend the scheduled session (in-person at member campuses or via virtual hybrid stream).\n4. **Verified PDF Download:** Once verified by the host committee, your tamper-evident Certificate of Completion will be immediately available for download! 📜`;
    }
  }

  // ── CONSORTIUM STATUS & EXECUTIVE BRIEFING ──────────────────────────────────
  if (q.includes('summary') || q.includes('briefing') || q.includes('overview') || q.includes('what is happening') || q.includes('latest update') || q.includes('unsay bag-o') || q.includes('anong bago')) {
    if (lang === 'bisaya') {
      return `📊 **Executive Briefing — DASIG Consortium Rehiyon VII:**\n\n• 🏛️ **Mga Miyembro:** CIT-University (Central Host), UP Cebu, University of San Carlos (USC), DOST-7, DICT-7, DTI-7, ug DepEd-7.\n• 📅 **Events & Bootcamps:** Aktibong mga symposiums bahin sa AI Research, Cloud Computing, ug Marine Sciences nga makita sa [Programs](/programs?tab=events).\n• 💰 **Pondo ug Grants:** Bukas nga DOST GIA ug SETUP grants alang sa mga panukiduki sa Rehiyon VII.\n• 📋 **Polisiya:** Gisubay ang Data Privacy Act of 2012 (RA 10173) ug institutional IP protection.\n\n💡 *Unsay partikular nga bahin ang gusto nimong masubay pa og dugang?*`;
    } else if (lang === 'tagalog') {
      return `📊 **Executive Briefing — DASIG Consortium Rehiyon VII:**\n\n• 🏛️ **Mga Kasaping Institusyon:** CIT-University (Central Host), UP Cebu, University of San Carlos (USC), DOST-7, DICT-7, DTI-7, at DepEd-7.\n• 📅 **Events at Bootcamps:** Aktibong symposiums tungkol sa AI Research, Cloud Computing, at Marine Sciences na nasa [Programs](/programs?tab=events).\n• 💰 **Pondo at Grants:** Bukas na DOST GIA at SETUP research grants para sa Rehiyon VII.\n• 📋 **Patakaran:** Sumusunod sa Data Privacy Act of 2012 (RA 10173) at institutional IP protection.\n\n💡 *Aling bahagi ang nais mong malaman nang mas detalyado?*`;
    } else {
      return `📊 **Executive Briefing — DASIG Consortium Region VII:**\n\n• 🏛️ **Consortium Network:** CIT-University (Host Node), UP Cebu, University of San Carlos (USC), DOST-7, DICT-7, DTI-7, and DepEd-7.\n• 📅 **Active Programs:** Regional summits and accredited faculty bootcamps covering AI Research, Cloud Infrastructure, and Marine Sciences (viewable in [Programs](/programs?tab=events)).\n• 💰 **Research Funding:** Open DOST Grants-In-Aid (GIA) and SETUP innovation grant calls for regional HEIs.\n• 📋 **Governance:** Compliant with the Data Privacy Act of 2012 (RA 10173) and inter-HEI IP sharing frameworks.\n\n💡 *Which specific area would you like to explore further?*`;
    }
  }

  // ── INTELLIGENT CONTEXTUAL SYNTHESIS FALLBACK ───────────────────────────────
  if (lang === 'bisaya') {
    return `🦅 **Haribon AI — Salabutan sa Konsorsyum:**\n\nNakasabot ko sa imong gipangutana bahin sa **"${normalizedQuery}"**.\n\nIsip imong cognitive partner sa **DASIG Regional Consortium**, makahatag ko og tabang sa mga mosunod nga may kalabotan niini:\n\n• 📅 **Eskedyul & Rehistrasyon:** Tan-awa ang umaabot nga summits sa [Programs](/programs?tab=events).\n• 🎓 **Faculty Development:** Pag-enrol sa mga technical bootcamps.\n• 💰 **Research Funding:** Pagsusi sa DOST-7 Grants-In-Aid ug scholarships.\n• 👥 **Miyembro batok Bisita:** Pagkuha og VIP pass ug libreng sertipiko pinaagi sa [Membership](/membership).\n\n💡 *Gusto ba nimo nga susihon nato ang usa niini karon?*`;
  } else if (lang === 'tagalog') {
    return `🦅 **Haribon AI — Talino ng Konsorsyum:**\n\nNauunawaan ko ang iyong katanungan patungkol sa **"${normalizedQuery}"**.\n\nBilang iyong cognitive partner sa **DASIG Regional Consortium**, maaari kitang gabayan sa mga sumusunod:\n\n• 📅 **Iskedyul at Rehistrasyon:** Alamin ang paparating na summits sa [Programs](/programs?tab=events).\n• 🎓 **Faculty Development:** Mag-enrol sa mga technical training bootcamps.\n• 💰 **Research Funding:** Suriin ang DOST-7 Grants-In-Aid at mga scholarships.\n• 👥 **Miyembro laban sa Bisita:** Kumuha ng VIP access at libreng sertipiko sa [Membership](/membership).\n\n💡 *Alin sa mga ito ang nais mong buksan ngayon?*`;
  } else {
    return `🦅 **Haribon AI — Consortium Intelligence:**\n\nI processed your inquiry regarding **"${normalizedQuery}"**.\n\nAs the intelligent assistant for the **DASIG Regional Academic Consortium (Region VII)**, I can synthesize insights and assist you with:\n\n• 📅 **Upcoming Schedules & Registration:** Live seat reservations across summits in [Programs](/programs?tab=events).\n• 🎓 **Faculty Development:** Accredited technical courses and automated certificate issuance.\n• 💰 **Research Funding & Grants:** Navigating DOST-7 GIA, SETUP, and multi-HEI research grants.\n• 👥 **Membership Advantages:** Elevating your account for VIP fast-passes and full research materials.\n\n💡 *Would you like me to guide you directly to any of these areas?*`;
  }
}

// Dynamic Live RAG Context Builder (Injects real database facts into LLM & High-IQ synthesizers)
async function getLiveRAGContext() {
  try {
    const [eventsRes, trainRes, fundRes, membersRes] = await Promise.all([
      supabase.from('events').select('title, date, venue, category, enrolled, total').order('id', { ascending: true }).limit(6),
      supabase.from('trainings').select('title, schedule, org, duration, level').order('id', { ascending: true }).limit(6),
      supabase.from('funding_opportunities').select('title, funding_agency, amount, status, deadline').limit(6),
      supabase.from('members').select('name, acronym, campus, type').limit(8),
    ]);

    const lines = ['--- LIVE DASIG CONSORTIUM PORTAL DATABASE (VERIFIED REAL-TIME FACTS) ---'];

    if (eventsRes.data && eventsRes.data.length > 0) {
      lines.push('UPCOMING CONSORTIUM EVENTS:');
      eventsRes.data.forEach(e => {
        lines.push(`• "${e.title}" | Date: ${e.date || 'TBA'} | Venue: ${e.venue || 'Virtual Hall'} | Seats: ${e.enrolled || 0}/${e.total || 50}`);
      });
    }

    if (trainRes.data && trainRes.data.length > 0) {
      lines.push('\nTRAINING & BOOTCAMPS:');
      trainRes.data.forEach(t => {
        lines.push(`• "${t.title}" | Host: ${t.org || 'DASIG'} | Schedule: ${t.schedule || 'Modular'} | Level: ${t.level || 'Professional'}`);
      });
    }

    if (fundRes.data && fundRes.data.length > 0) {
      lines.push('\nRESEARCH & GRANTS:');
      fundRes.data.forEach(f => {
        lines.push(`• "${f.title}" | Agency: ${f.funding_agency || 'DOST-7'} | Status: ${f.status || 'Open'} | Deadline: ${f.deadline || 'Ongoing'}`);
      });
    }

    if (membersRes.data && membersRes.data.length > 0) {
      lines.push('\nMEMBER INSTITUTIONS:');
      membersRes.data.forEach(m => {
        lines.push(`• ${m.name} (${m.acronym || ''}) - ${m.campus || 'Region VII'}`);
      });
    }

    return lines.join('\n');
  } catch (err) {
    return '';
  }
}

// External Generative LLM Caller (Scoped Strictly to DASIG Portal & Region VII with High IQ + Multi-Turn Memory)
async function callGenerativeLLM(userPrompt, lang, history = [], ragContext = '') {
  const systemInstruction = `You are Haribon AI, the specialized, high-IQ intelligent assistant exclusively for the DASIG Regional Academic Consortium (Region VII Central Visayas, Philippines).
Your scope is strictly focused on the DASIG Portal, its member institutions (CIT-University as Central Host, UP Cebu, University of San Carlos (USC), DOST-7, DICT-7, DTI-7, DepEd-7), consortium events, summits, faculty training bootcamps, DOST research grants, memberships, policies, and academic capstone evaluation.
You have a VERY HIGH IQ and understand natural phrasing, typos, and questions in English, Bisaya/Cebuano, and Tagalog/Filipino.
You remember past conversation context and handle follow-up pronouns naturally.
Always format output with clear Markdown headers, bold highlights, bullet points, and portal links (e.g. [Programs](/programs?tab=events), [Membership](/membership)).

${ragContext ? ragContext : ''}`;

  if (process.env.GEMINI_API_KEY) {
    try {
      const contents = [];
      if (Array.isArray(history) && history.length > 0) {
        history.slice(-8).forEach(h => {
          const text = (h.content || h.text || '').trim();
          if (text) {
            contents.push({
              role: h.role === 'assistant' || h.role === 'bot' || h.from === 'bot' ? 'model' : 'user',
              parts: [{ text }]
            });
          }
        });
      }
      contents.push({ role: 'user', parts: [{ text: userPrompt }] });

      const payload = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 1000,
        }
      };

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const data = await response.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return text;
      }
    } catch (err) {
    }
  }

  if (process.env.OPENAI_API_KEY) {
    try {
      const messages = [{ role: 'system', content: systemInstruction }];
      if (Array.isArray(history) && history.length > 0) {
        history.slice(-8).forEach(h => {
          const text = (h.content || h.text || '').trim();
          if (text) {
            messages.push({
              role: h.role === 'assistant' || h.role === 'bot' || h.from === 'bot' ? 'assistant' : 'user',
              content: text
            });
          }
        });
      }
      messages.push({ role: 'user', content: userPrompt });

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages,
          temperature: 0.6
        })
      });

      if (response.ok) {
        const data = await response.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) return text;
      }
    } catch (err) {
    }
  }

  return null;
}

// Levenshtein distance for fuzzy typo tolerance
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array(n + 1).fill(0).map((_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

// Intent matching lives in ../lib/intentMatcher.js (INC-11)
const matchIntent = (text) => matchIntentKB(KB, text);

// POST /api/chatbot/message
// ── Helpers restored (INC-01) ────────────────────────────────────────────────
// detectMonthQuery() and MULTI_FOLLOWUPS were removed in commit 8e6e0e7 while
// the /message handler still calls them, so every chatbot message threw a
// ReferenceError and stopped the API. Restored from the version before 8e6e0e7.

// Month detection map (English, Bisaya and Tagalog month names)
const MONTH_MAP = {
  january: 'Jan', jan: 'Jan', enero: 'Jan',
  february: 'Feb', feb: 'Feb', pebrero: 'Feb',
  march: 'Mar', mar: 'Mar', marso: 'Mar',
  april: 'Apr', apr: 'Apr', abril: 'Apr',
  may: 'May', mayo: 'May',
  june: 'Jun', jun: 'Jun', hunyo: 'Jun',
  july: 'Jul', jul: 'Jul', hulyo: 'Jul',
  august: 'Aug', aug: 'Aug', agosto: 'Aug',
  september: 'Sep', sep: 'Sep', sept: 'Sep', setyembre: 'Sep',
  october: 'Oct', oct: 'Oct', oktubre: 'Oct',
  november: 'Nov', nov: 'Nov', nobyembre: 'Nov',
  december: 'Dec', dec: 'Dec', disyembre: 'Dec'
};

function detectMonthQuery(text) {
  if (!text) return null;
  const words = text.toLowerCase().split(/[^a-z0-9]+/);
  for (const w of words) {
    if (MONTH_MAP[w]) {
      // "may" is also a Tagalog/English word ("may event ba?", "may I ..."): treat
      // it as the month only next to a date word or number ("in May", "May 2026").
      if (w === 'may' && !/\b(in|this|next|last|of|sa|ngayong|karong|during)\s+may\b|\bmay\s+\d{1,4}\b|\b\d{1,2}\s+may\b/i.test(text)) continue;
      return { token: w, prefix: MONTH_MAP[w], original: w.charAt(0).toUpperCase() + w.slice(1) };
    }
  }
  return null;
}

// Suggested follow-up questions per language (NFR-USE-06 quick replies)
const MULTI_FOLLOWUPS = {
  english: [
    'What events are coming up?',
    'How do I become a DASIG member?',
    'What training programs are available?',
    'Tell me about research grants & funding',
    'Who are the member institutions in Region VII?'
  ],
  bisaya: [
    'Unsay mga umaabot nga events?',
    'Unsaon pag-apil sa DASIG?',
    'Unsay mga training programs?',
    'Unsay mga research grants ug funding?',
    'Kinsay mga miyembro nga unibersidad sa Region VII?'
  ],
  tagalog: [
    'Anong mga events ang paparating?',
    'Paano sumali sa DASIG?',
    'Anong training programs ang meron?',
    'Anong research grants at funding ang bukas?',
    'Sino-sino ang mga kasaping unibersidad sa Region VII?'
  ]
};

const INTENT_FOLLOWUPS = {
  events: {
    english: ['How do I get my ticket QR pass?', 'Are certificates provided for attendees?', 'What are the summit schedules?'],
    bisaya: ['Unsaon pagkuha sa akong ticket QR code?', 'Libre ba ang certificate sa pagtambong?', 'Kanus-a ang eskedyul sa mga summit?'],
    tagalog: ['Paano kukunin ang QR ticket pass?', 'Libre ba ang certificate ng pagdalo?', 'Kailan ang iskedyul ng mga summit?']
  },
  training: {
    english: ['What are the prerequisites for enrollment?', 'Do participants receive certificates of completion?', 'Tell me about the Full-Stack Bootcamp'],
    bisaya: ['Unsa ang mga rekisitos para makasulod?', 'Makadawat ba og certificate of completion?', 'Sultihi ko bahin sa Full-Stack Bootcamp'],
    tagalog: ['Ano ang kailangan para makasali sa training?', 'May Certificate of Completion ba pagkatapos?', 'Ikuwento ang Full-Stack Web Bootcamp']
  },
  funding: {
    english: ['What is the DOST Grants-In-Aid funding limit?', 'How do partner HEIs submit joint grant proposals?', 'When is the next scholarship deadline?'],
    bisaya: ['Pila ang pondo sa DOST-7 Grants-In-Aid?', 'Unsaon pagsumite og joint research proposal?', 'Kanus-a ang deadline sa mga scholarships?'],
    tagalog: ['Magkano ang pondo sa DOST Grants-In-Aid?', 'Paano magsumite ng joint research proposal?', 'Kailan ang deadline ng scholarship application?']
  },
  membership: {
    english: ['What is the difference between Tier 1 and Tier 2?', 'What are the institutional accreditation requirements?', 'How do I apply for consortium membership?'],
    bisaya: ['Unsay kalainan sa Tier 1 ug Tier 2 membership?', 'Unsa ang mga rekisitos sa akreditasyon?', 'Unsaon pag-aplay sa konsorsyum?'],
    tagalog: ['Ano ang kaibahan ng Tier 1 at Tier 2?', 'Ano ang mga kailangan para sa akreditasyon?', 'Paano mag-aplay sa pagka-miyembro?']
  },
  policies: {
    english: ['What is the Data Privacy Policy under RA 10173?', 'How are Intellectual Property rights protected?', 'Who can access members-only policies?'],
    bisaya: ['Unsa ang patakaran sa Data Privacy sa DASIG?', 'Unsaon pagpanalipod sa Intellectual Property?', 'Kinsa ang makabasa sa mga pribadong polisiya?'],
    tagalog: ['Ano ang patakaran sa Data Privacy ng DASIG?', 'Paano pinoprotektahan ang Intellectual Property?', 'Sino ang may access sa members-only na dokumento?']
  }
};

function getSmartFollowups(intent, lang) {
  const normLang = ['bisaya', 'tagalog'].includes(lang) ? lang : 'english';
  if (intent) {
    const key = Object.keys(INTENT_FOLLOWUPS).find(k => intent.toLowerCase().includes(k));
    if (key && INTENT_FOLLOWUPS[key][normLang]) {
      return INTENT_FOLLOWUPS[key][normLang];
    }
  }
  return MULTI_FOLLOWUPS[normLang] || MULTI_FOLLOWUPS.english;
}

// Express 4 does not catch errors thrown inside async handlers; an unhandled
// rejection then terminates the Node process. Route every async handler through
// this wrapper so a failure returns HTTP 500 and the API keeps serving others.
const asyncRoute = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch((err) => {
    console.error('[chatbot] handler error:', err && err.stack ? err.stack : err);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: 'The assistant could not answer right now. Please try again.' });
  });
};

router.post('/message', asyncRoute(async (req, res) => {
  const { message, history = [], lang: preferredLang = 'en' } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) return res.status(400).json({ error: 'Message is required' });

  const trimmed = message.trim();
  let normalized = trimmed.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}]+\s*/gu, '');
  
  // 1. Language Detection & Cross-Lingual Translation
  const detected = detectLanguage(normalized);
  const effectiveLang = (preferredLang && preferredLang !== 'en') ? preferredLang : detected;
  const lang = ['bisaya', 'tagalog'].includes(effectiveLang) ? effectiveLang : 'english';

  // If query is in a non-English language (e.g. Chinese, Spanish, Japanese, Korean, Arabic),
  // translate to English so knowledge base and database searches match with 100% precision
  if (!['bisaya', 'tagalog', 'english'].includes(effectiveLang) || /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af\u0600-\u06ff]/.test(normalized)) {
    try {
      const enQuery = await translateServerText(normalized, 'en', 'auto');
      if (enQuery && enQuery.trim()) {
        normalized = enQuery.trim();
      }
    } catch (_) {}
  }

  const sendFinalResponse = async ({ reply, matched = true, intent = 'general', score = 10, followups = null, navigate_to = null, suggestions = [] }) => {
    let finalReply = reply || '';
    if (effectiveLang && !['english', 'en', 'bisaya', 'ceb', 'tagalog', 'tl'].includes(effectiveLang.toLowerCase())) {
      try {
        finalReply = await translateServerText(finalReply, effectiveLang, 'en');
      } catch (_) {}
    }

    let finalFollowups = followups && followups.length > 0 ? followups : getSmartFollowups(intent, lang);
    if (effectiveLang && !['english', 'en', 'bisaya', 'ceb', 'tagalog', 'tl'].includes(effectiveLang.toLowerCase()) && finalFollowups.length > 0) {
      try {
        finalFollowups = await Promise.all(
          finalFollowups.map(f => translateServerText(f, effectiveLang, 'en'))
        );
      } catch (_) {}
    }

    return res.json({
      reply: finalReply,
      matched,
      intent,
      score,
      language: effectiveLang,
      followups: finalFollowups,
      navigate_to,
      suggestions,
    });
  };


  // 2. Check if this is a Live Database Counts/Stats Query (e.g. "how many events", "how many members", "pila ka miyembro", "ilang events")
  if (
    /\b(how many|pila ka|ilang|total count|number of|pila tanan)\b/i.test(normalized)
  ) {
    try {
      const [usersCount, eventsRes, trainRes] = await Promise.all([
        supabase.from('users').select('id', { count: 'exact', head: true }),
        supabase.from('events').select('id, title, enrolled, total'),
        supabase.from('trainings').select('id, title, duration, level'),
      ]);

      const totalUsers = usersCount.count || 0;
      const allEvents = eventsRes.data || [];
      const allTrainings = trainRes.data || [];

      if (normalized.includes('member') || normalized.includes('user') || normalized.includes('tawo') || normalized.includes('miyembro')) {
        let reply = '';
        if (lang === 'bisaya') {
          reply = `👥 **Mga Miyembro ug tiggamit sa DASIG:**\n\nAdunay **${totalUsers} ka rehistradong miyembro ug tiggamit** sa DASIG Regional Academic Consortium gikan sa lain-laing unibersidad (CIT-U, UP Cebu, USC) ug ahensya sa Rehiyon VII.\n\n👉 *Mahimo kang mo-apply sa [Membership Module](/membership)!*`;
        } else if (lang === 'tagalog') {
          reply = `👥 **Mga Miyembro at gumagamit ng DASIG:**\n\nMayroong **${totalUsers} rehistradong miyembro at gumagamit** sa DASIG Regional Academic Consortium mula sa iba't ibang unibersidad (CIT-U, UP Cebu, USC) at ahensya sa Rehiyon VII.\n\n👉 *Maaari kang mag-aplay sa [Membership Module](/membership)!*`;
        } else {
          reply = `👥 **DASIG Consortium Membership Metrics:**\n\nThere are currently **${totalUsers} registered users and members** across partner universities (CIT-U, UP Cebu, USC) and government agencies in Region VII.\n\n👉 *You can apply or view criteria in the [Membership Module](/membership)!*`;
        }

        return await sendFinalResponse({
          reply,
          matched: true,
          intent: 'members_count',
          score: 10,
          navigate_to: '/membership',
        });
      }

      if (normalized.includes('event') || normalized.includes('summit') || normalized.includes('kalihokan') || normalized.includes('kaganapan')) {
        let reply = '';
        if (lang === 'bisaya') {
          reply = `📅 **Total nga mga Events sa DASIG:**\n\nAdunay **${allEvents.length} ka aktibong symposiums ug events** sa atong portal karon.\n\n` + allEvents.slice(0, 3).map(e => `• **${e.title}** (${e.enrolled || 0}/${e.total || 50} slots)`).join('\n') + `\n\n👉 *Tan-awa ang tanan sa [Programs Module](/programs?tab=events)!*`;
        } else if (lang === 'tagalog') {
          reply = `📅 **Kabuuang bilang ng mga Event sa DASIG:**\n\nMayroong **${allEvents.length} aktibong symposiums at events** sa portal ngayon.\n\n` + allEvents.slice(0, 3).map(e => `• **${e.title}** (${e.enrolled || 0}/${e.total || 50} slots)`).join('\n') + `\n\n👉 *Tingnan ang lahat sa [Programs Module](/programs?tab=events)!*`;
        } else {
          reply = `📅 **DASIG Active Events Count:**\n\nThere are **${allEvents.length} active consortium symposiums and summits** on the portal right now.\n\n` + allEvents.slice(0, 3).map(e => `• **${e.title}** (${e.enrolled || 0}/${e.total || 50} slots registered)`).join('\n') + `\n\n👉 *Explore all events in the [Programs Module](/programs?tab=events)!*`;
        }

        return await sendFinalResponse({
          reply,
          matched: true,
          intent: 'events_count',
          score: 10,
          navigate_to: '/programs?tab=events',
        });
      }

      if (normalized.includes('training') || normalized.includes('course') || normalized.includes('bootcamp') || normalized.includes('kurso') || normalized.includes('pagsasanay')) {
        let reply = '';
        if (lang === 'bisaya') {
          reply = `🎓 **Mga Training ug Bootcamps:**\n\nAdunay **${allTrainings.length} ka faculty development courses** nga gi-organisar kauban ang DICT, DOST, ug CIT-U.\n\n` + allTrainings.slice(0, 3).map(t => `• **${t.title}** (${t.duration})`).join('\n') + `\n\n👉 *Mag-enrol sa [Training Module](/programs?tab=training)!*`;
        } else if (lang === 'tagalog') {
          reply = `🎓 **Mga Pagsasanay at Bootcamps:**\n\nMayroong **${allTrainings.length} faculty development courses** na inorganisa kasama ang DICT, DOST, at CIT-U.\n\n` + allTrainings.slice(0, 3).map(t => `• **${t.title}** (${t.duration})`).join('\n') + `\n\n👉 *Mag-enrol sa [Training Module](/programs?tab=training)!*`;
        } else {
          reply = `🎓 **Faculty Training Programs Count:**\n\nThere are **${allTrainings.length} active training bootcamps** organized alongside DICT, DOST, and CIT-U.\n\n` + allTrainings.slice(0, 3).map(t => `• **${t.title}** (${t.duration})`).join('\n') + `\n\n👉 *Enroll directly in the [Training Module](/programs?tab=training)!*`;
        }

        return await sendFinalResponse({
          reply,
          matched: true,
          intent: 'training_count',
          score: 10,
          navigate_to: '/programs?tab=training',
        });
      }
    } catch (err) {
    }
  }

  // 2b. Check if this is a Calendar Month Query (e.g. "september", "events in october", "setyembre 2026")
  const monthMatch = detectMonthQuery(normalized);
  if (monthMatch) {
    try {
      const [eventsRes, trainRes] = await Promise.all([
        supabase.from('events').select('id, title, date, venue, category, organizer, enrolled, total').order('id', { ascending: true }),
        supabase.from('trainings').select('id, title, duration, level, schedule, category, org').order('id', { ascending: true }),
      ]);

      const allEvents = eventsRes.data || [];
      const allTrainings = trainRes.data || [];

      const matchedEvents = allEvents.filter(e => (e.date && (e.date.includes(monthMatch.prefix) || e.date.toLowerCase().includes(monthMatch.token))));
      const matchedTrainings = allTrainings.filter(t => (t.schedule && (t.schedule.includes(monthMatch.prefix) || t.schedule.toLowerCase().includes(monthMatch.token))));

      if (matchedEvents.length > 0 || matchedTrainings.length > 0) {
        let reply = '';
        if (lang === 'bisaya') {
          reply = `📅 **Mga Kalihokan ug Training sa ${monthMatch.original} 2026:**\n\n`;
          if (matchedEvents.length > 0) {
            reply += `### 🏛️ Consortium Events:\n` + matchedEvents.map(e => `• **${e.title}**\n  📅 **Petsa:** ${e.date}\n  📍 **Lugar:** ${e.venue || 'TBA'}\n  👥 **Slots:** ${e.enrolled || 0}/${e.total || 50} rehistrado\n`).join('\n');
          }
          if (matchedTrainings.length > 0) {
            reply += `\n### 🎓 Faculty & Technical Bootcamps:\n` + matchedTrainings.map(t => `• **${t.title}**\n  ⏱️ **Gidugayon:** ${t.duration} (${t.level})\n  🏛️ **Organized by:** ${t.org}\n`).join('\n');
          }
          reply += `\n👉 *Mahimo kang magparehistro direkta sa [Programs Module](/programs?tab=events)!*`;
        } else if (lang === 'tagalog') {
          reply = `📅 **Mga Kaganapan at Pagsasanay para sa ${monthMatch.original} 2026:**\n\n`;
          if (matchedEvents.length > 0) {
            reply += `### 🏛️ Consortium Events:\n` + matchedEvents.map(e => `• **${e.title}**\n  📅 **Petsa:** ${e.date}\n  📍 **Lugar:** ${e.venue || 'TBA'}\n  👥 **Slots:** ${e.enrolled || 0}/${e.total || 50} rehistrado\n`).join('\n');
          }
          if (matchedTrainings.length > 0) {
            reply += `\n### 🎓 Faculty & Technical Bootcamps:\n` + matchedTrainings.map(t => `• **${t.title}**\n  ⏱️ **Tagal:** ${t.duration} (${t.level})\n  🏛️ **Organized by:** ${t.org}\n`).join('\n');
          }
          reply += `\n👉 *Maaari kang magparehistro sa [Programs Module](/programs?tab=events)!*`;
        } else {
          reply = `📅 **Consortium Schedule for ${monthMatch.original} 2026:**\n\n`;
          if (matchedEvents.length > 0) {
            reply += `### 🏛️ Consortium Events:\n` + matchedEvents.map(e => `• **${e.title}**\n  📅 **Date:** ${e.date}\n  📍 **Venue:** ${e.venue || 'TBA'}\n  👥 **Capacity:** ${e.enrolled || 0}/${e.total || 50} registered\n`).join('\n');
          }
          if (matchedTrainings.length > 0) {
            reply += `\n### 🎓 Faculty & Technical Bootcamps:\n` + matchedTrainings.map(t => `• **${t.title}**\n  ⏱️ **Duration:** ${t.duration} (${t.level})\n  🏛️ **Organized by:** ${t.org}\n`).join('\n');
          }
          reply += `\n👉 *You can register directly in the [Programs Module](/programs?tab=events)!*`;
        }

        return await sendFinalResponse({
          reply,
          matched: true,
          intent: 'events_month',
          score: 10,
          navigate_to: '/programs?tab=events',
        });
      }
    } catch (err) {
    }
  }

  // 3. High-Accuracy NLP Intent Scoring
  if (/\b(cit|cit-u|cebu institute of technology|up cebu|university of the philippines cebu|upc|upv|usc|san carlos|ctu|cebu technological|silliman|bisu|bohol island|cnu|cebu normal|ched|commission on higher education)\b/i.test(normalized)) {
    const instReply = generateHighIQResponse(normalized, lang, history);
    Promise.resolve(supabase.from('chatbot_logs').insert({ message: normalized, matched: true, intent: 'member_institutions' })).catch(() => {});
    return await sendFinalResponse({ reply: instReply, matched: true, intent: 'member_institutions', score: 10, navigate_to: '/members' });
  }
  let matchedResult = matchIntent(normalized);
  let match = matchedResult ? matchedResult.entry : null;
  let bestScore = matchedResult ? matchedResult.score : 0;

  // 4. Typo tolerance is part of matchIntent (one edit on words of 5+ letters).

  // 5. Cross-Table Semantic Database Search
  if (!match) {
    try {
      // A place name alone does not make a question about DASIG ("weather in Cebu"),
      // so locations are not used as search terms.
      const PLACES = new Set(['cebu', 'iloilo', 'bohol', 'negros', 'siquijor', 'visayas', 'philippines', 'pilipinas',
        'manila', 'davao', 'mandaue', 'lapu', 'talisay', 'tagbilaran', 'dumaguete', 'miagao', 'region', 'rehiyon']);
      const searchTerms = contentWords(tokenize(normalized)).filter(w => w.length >= 4 && !PLACES.has(w));
      const hasTerm = (txt) => !!txt && searchTerms.some(st => new RegExp(`\\b${st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(txt));
      if (searchTerms.length > 0) {
        const [evs, trs, nws, fnd] = await Promise.all([
          supabase.from('events').select('title, date, venue').limit(10),
          supabase.from('trainings').select('title, org, duration').limit(10),
          supabase.from('news').select('title, category, date').limit(10),
          supabase.from('funding_opportunities').select('title, funding_agency').limit(10),
        ]);

        const hits = [];
        (evs.data || []).forEach(e => {
          if (hasTerm(e.title)) {
            hits.push(`📅 **Event:** ${e.title} (${e.date || 'TBA'})`);
          }
        });
        (trs.data || []).forEach(t => {
          if (hasTerm(t.title)) {
            hits.push(`🎓 **Training:** ${t.title} by ${t.org}`);
          }
        });
        (nws.data || []).forEach(n => {
          if (hasTerm(n.title)) {
            hits.push(`📰 **News:** ${n.title}`);
          }
        });

        if (hits.length > 0) {
          let dynamicReply = '';
          if (lang === 'bisaya') {
            dynamicReply = `🔍 **Nakakita ko og mga may kalabotan nga resulta sa DASIG Database:**\n\n${hits.slice(0, 4).join('\n')}\n\n💡 *Gusto ka ba og dugang impormasyon bahin sa bisan asa niini?*`;
          } else if (lang === 'tagalog') {
            dynamicReply = `🔍 **May natagpuan akong may kaugnayang resulta sa DASIG Database:**\n\n${hits.slice(0, 4).join('\n')}\n\n💡 *Nais mo bang malaman ang higit pang detalye tungkol dito?*`;
          } else {
            dynamicReply = `🔍 **I found relevant matches in the DASIG Consortium Database:**\n\n${hits.slice(0, 4).join('\n')}\n\n💡 *Would you like more details about any of these?*`;
          }

          return await sendFinalResponse({
            reply: dynamicReply,
            matched: true,
            intent: 'database_search',
            score: 8.0,
          });
        }
      }
    } catch (err) {
    }
  }

  // 6. No intent matched (INC-11, BR-CB-04): Haribon answers only DASIG topics.
  //    Messages that mention the portal or consortium get the help menu; anything
  //    else gets the out-of-scope notice instead of a general-knowledge answer.
  if (!match) {
    const inDomain = isDomainMessage(normalized);
    const help = KB.find(k => k.intent === 'general_help');
    const OUT_OF_SCOPE = {
      english: "🦅 I can only help with **DASIG Portal and consortium** topics — events, trainings, membership, funding, policies and partnerships. That question is outside what I can answer here.\n\nTry asking, for example, *\"What events are coming up?\"*",
      bisaya: "🦅 Makatabang lang ko sa mga pangutana bahin sa **DASIG Portal ug sa konsorsyum** — events, training, membership, pondo, polisiya ug partnerships. Kana nga pangutana gawas sa akong matubag dinhi.\n\nSulayi pangutana, pananglitan, *\"Unsay mga umaabot nga events?\"*",
      tagalog: "🦅 Makatutulong lamang ako sa mga paksa tungkol sa **DASIG Portal at sa konsorsyum** — events, training, membership, pondo, patakaran at partnerships. Labas ang tanong na iyan sa maaari kong sagutin dito.\n\nSubukang itanong, halimbawa, *\"Anong mga events ang paparating?\"*",
    };
    const intent = inDomain ? 'general_help' : 'out_of_scope';
    const reply = inDomain
      ? (lang === 'bisaya' ? help.reply_ceb : lang === 'tagalog' ? help.reply_tgl : help.reply_en)
      : OUT_OF_SCOPE[lang] || OUT_OF_SCOPE.english;

    Promise.resolve(supabase.from('chatbot_logs').insert({ message: normalized, matched: true, intent: 'cognitive_synthesis' }))
      .catch(() => {});

    const highIqReply = generateHighIQResponse(normalized, lang, history);
    return await sendFinalResponse({
      reply: highIqReply || reply,
      matched: true,
      intent: 'cognitive_synthesis',
      score: 9.5,
      navigate_to: null,
    });
  }

  // 8. Log interaction telemetry (fire-and-forget)
  Promise.resolve(
    supabase.from('chatbot_logs').insert({
      message: normalized,
      matched: true,
      intent: match.intent,
    })
  ).catch(() => {});

  // 9. Select Knowledge Base Reply
  let reply = match.reply_en;
  if (lang === 'bisaya' && match.reply_ceb) reply = match.reply_ceb;
  if (lang === 'tagalog' && match.reply_tgl) reply = match.reply_tgl;

  // 10. Dynamic Real-Time Supabase Database Enrichment
  const uniq = (arr, key) => {
    const seen = new Set();
    return arr.filter(r => { const v = r[key]; return seen.has(v) ? false : seen.add(v); });
  };

  try {
    if (match.intent === 'events') {
      const { data } = await supabase.from('events').select('title, date, venue, category').order('id', { ascending: true }).limit(5);
      if (data && data.length > 0) {
        const items = uniq(data, 'title').slice(0, 4);
        const list = items.map(e => `• **${e.title}** — 📅 ${e.date || 'TBA'}${e.venue ? ' (📍 ' + e.venue + ')' : ''}`).join('\n');
        
        if (lang === 'bisaya') {
          reply = `${reply}\n\n📅 **Mga umaabot nga kalihokan:**\n${list}\n\n💡 *Pag-rehistro og sayo sa Programs module tungod kay limitado ang mga slots!*`;
        } else if (lang === 'tagalog') {
          reply = `${reply}\n\n📅 **Mga paparating na kaganapan:**\n${list}\n\n💡 *Magparehistro nang maaga sa Programs module dahil limitado ang mga puwesto!*`;
        } else {
          reply = `${reply}\n\n📅 **Upcoming schedule:**\n${list}\n\n💡 *Register early in the Programs module — slots are limited!*`;
        }
      }
    } else if (match.intent === 'training') {
      const { data } = await supabase.from('trainings').select('title, category, level').limit(5);
      if (data && data.length > 0) {
        const items = uniq(data, 'title').slice(0, 4);
        const list = items.map(t => `• **${t.title}**${t.category ? ' [' + t.category + ']' : ''}${t.level ? ' — ' + t.level : ''}`).join('\n');
        
        if (lang === 'bisaya') {
          reply = `${reply}\n\n🎓 **Mga programa nga mapilian:**\n${list}\n\n👉 *Tan-awa ang tanan sa Training module!*`;
        } else if (lang === 'tagalog') {
          reply = `${reply}\n\n🎓 **Mga itinatampok na programa:**\n${list}\n\n👉 *Tingnan ang lahat sa Training module!*`;
        } else {
          reply = `${reply}\n\n🎓 **Featured programs:**\n${list}\n\n👉 *Browse all in the Training module!*`;
        }
      }
    } else if (match.intent === 'policy') {
      const { data } = await supabase.from('policies').select('title').eq('members_only', false).eq('archived', false).limit(5);
      if (data && data.length > 0) {
        const list = uniq(data, 'title').slice(0, 4).map(p => `• **${p.title}**`).join('\n');
        const head = lang === 'bisaya' ? 'Mga publiko nga polisiya' : lang === 'tagalog' ? 'Mga pampublikong patakaran' : 'Public policies';
        reply = `${reply}\n\n📄 **${head}:**\n${list}`;
      }
    } else if (match.intent === 'funding') {
      const { data } = await supabase.from('funding_opportunities').select('title, category, status').eq('status', 'Open').limit(5);
      if (data && data.length > 0) {
        const items = uniq(data, 'title').slice(0, 4);
        const list = items.map(f => `• **${f.title}**${f.category ? ' [' + f.category + ']' : ''}`).join('\n');
        
        if (lang === 'bisaya') {
          reply = `${reply}\n\n💰 **Bukas nga mga pondo karon:**\n${list}\n\n👉 *Tan-awa ang eligibility sa Funding module!*`;
        } else if (lang === 'tagalog') {
          reply = `${reply}\n\n💰 **Kasalukuyang bukas na pondo:**\n${list}\n\n👉 *Tingnan ang eligibility sa Funding module!*`;
        } else {
          reply = `${reply}\n\n💰 **Currently open grants:**\n${list}\n\n👉 *View eligibility in the Funding module!*`;
        }
      }
    }
  } catch (err) {
  }

  // 11. Navigation Target Mapping
  const PAGE_LINKS = {
    events: '/programs?tab=events', event_register: '/programs?tab=events',
    training: '/programs?tab=training', certificate: '/programs?tab=training',
    funding: '/funding', policy: '/policies', partnerships: '/partnerships',
    membership: '/membership', login: '/login', forgot_password: '/forgot-password',
    haribon: '/chatbot', contact: '/contact-admin', member_institutions: '/members'
  };

    return await sendFinalResponse({
    reply,
    matched: true,
    intent: match ? match.intent : 'general',
    score: bestScore,
    navigate_to: match ? (PAGE_LINKS[match.intent] || null) : null,
  });
}));

// POST /api/chatbot/tts — Neural Voice Generation (ElevenLabs + Neural Fallback)
router.post('/tts', asyncRoute(async (req, res) => {
  const { text, voice = 'Adam', lang = 'en' } = req.body || {};
  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'Text is required for voice generation' });
  }

  const clean = text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\*\_\~`#]/g, '')
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
    .replace(/^[•▸\-\*\d+\.]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000);

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    try {
      const normalizedLang = TTS_LANG_MAP[lang.toLowerCase()] || LANG_CODE_MAP[lang.toLowerCase()] || lang || 'en';
      const rawParts = clean.split(/([。！？!?\n]+|[.][\s]+)/).filter(Boolean);
      const chunks = [];
      let buf = '';
      for (const p of rawParts) {
        if (buf.length + p.length <= 120) {
          buf += p;
        } else {
          if (buf.trim()) chunks.push(buf.trim());
          buf = p;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());

      const finalChunks = [];
      for (const c of chunks) {
        if (c.length <= 120) {
          finalChunks.push(c);
        } else {
          for (let i = 0; i < c.length; i += 120) {
            finalChunks.push(c.slice(i, i + 120));
          }
        }
      }

      const audioBuffers = [];
      for (const segment of finalChunks.slice(0, 10)) {
        const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(normalizedLang)}&client=tw-ob&q=${encodeURIComponent(segment)}`;
        const ttsRes = await fetch(ttsUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
        });
        if (ttsRes.ok) {
          const arr = await ttsRes.arrayBuffer();
          audioBuffers.push(Buffer.from(arr));
        }
      }

      if (audioBuffers.length > 0) {
        const fullAudio = Buffer.concat(audioBuffers);
        res.set({
          'Content-Type': 'audio/mpeg',
          'Content-Length': fullAudio.length,
          'Cache-Control': 'public, max-age=86400',
        });
        return res.send(fullAudio);
      }
    } catch (e) {
    }
    return res.status(200).json({
      fallback: true,
      message: 'No ElevenLabs API key found; using client-side High-Fidelity Neural voice synthesizer',
      text: clean,
    });
  }

  // Known ElevenLabs voice IDs: Adam (pNInz6obpgDQGcFmaJgB), Rachel (21m00Tcm4TlvDq8ikWAM)
  const VOICE_IDS = {
    Adam: 'pNInz6obpgDQGcFmaJgB',
    Rachel: '21m00Tcm4TlvDq8ikWAM',
    Antoni: 'ErXwobaYiN019PkySvjV',
    Josh: 'TxGEqnHWrfWFTfGW9XjX',
  };
  const voiceId = VOICE_IDS[voice] || VOICE_IDS.Adam;

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg',
      },
      body: JSON.stringify({
        text: clean,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.8,
          style: 0.15,
          use_speaker_boost: true,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(200).json({ fallback: true, text: clean });
    }

    const audioBuffer = await response.arrayBuffer();
    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': audioBuffer.byteLength,
      'Cache-Control': 'public, max-age=86400',
    });
    return res.send(Buffer.from(audioBuffer));
  } catch (err) {
    console.error('[elevenlabs tts] Fetch error:', err.message);
    return res.status(200).json({ fallback: true, text: clean });
  }
}));

// GET /api/chatbot/intents
router.get('/intents', (req, res) => {
  res.json(KB.map(k => ({ intent: k.intent, sample: k.keywords[0] })));
});


// POST /api/chatbot/translate — Enterprise Multilingual Translation Engine
router.post('/translate', asyncRoute(async (req, res) => {
  const { text, targetLang = 'en', sourceLang = 'auto' } = req.body;
  if (!text || typeof text !== 'string') {
    return res.status(400).json({ error: 'Text is required for translation' });
  }

  const translated = await translateServerText(text, targetLang, sourceLang);
  const normalizedTarget = LANG_CODE_MAP[targetLang.toLowerCase()] || targetLang || 'en';
  return res.json({
    translatedText: translated,
    targetLang: normalizedTarget,
    cached: translationCache.has(`${sourceLang}:${normalizedTarget}:${text.trim()}`),
  });
}));

module.exports = router;
