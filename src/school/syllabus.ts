/**
 * Darslik mavzulari ro'yxati (Google'da eng ko'p qidiriladigan sinf-fanlar).
 * Manba — amaldagi darsliklarning mundarijasi (nashr yili `year` da); laboratoriya,
 * masala va takrorlash darslari kiritilmagan. Yangi nashr chiqsa — shu faylni yangilang.
 *
 * /maktab/{fan}/{sinf} sahifasi shu ro'yxatni ko'rsatadi, SchoolService.refill()
 * esa maqola mavzularini avvalo shundan tanlaydi.
 */
export interface SyllabusTopic {
  /** O'zi yetarli nom: AI va o'quvchi bobsiz ham tushunsin */
  t: string;
  /** Shu mavzuni yorituvchi saytdagi maqola (chop etilgan bo'lsa havola chiqadi) */
  slug?: string;
  /** AI bu mavzuda maqola yozmasin (umumiy yoki nozik mavzu) */
  skip?: boolean;
}
export interface Syllabus {
  subject: string;
  grade: number;
  /** Darslik nashr yili */
  year: number;
  /** Mundarijaning faqat bir qismi ma'lum */
  partial?: boolean;
  chapters: { title: string; topics: SyllabusTopic[] }[];
}

type Raw = string | [string, string] | { skip: string };
const ch = (title: string, ...topics: Raw[]) => ({
  title,
  topics: topics.map((x): SyllabusTopic =>
    typeof x === 'string'
      ? { t: x }
      : Array.isArray(x)
        ? { t: x[0], slug: x[1] }
        : { t: x.skip, skip: true },
  ),
});

export const SYLLABUS: Syllabus[] = [
  {
    subject: 'Tarix',
    grade: 6,
    year: 2022,
    chapters: [
      ch(
        "Eng qadimgi tuzumdan sivilizatsiya sari",
        ["Qadimgi tarix va uning manbalari", 'tarixiy-manba-nima-otmish-sirlarini-ochuvchi-birlamchi-dalillar'],
        { skip: 'Eng qadimgi odamlar' },
        "Urug'chilik jamiyati",
        'Eneolit va bronza davri',
        "O'rta Osiyoda temir asriga o'tish",
      ),
      ch(
        "Qadimgi Sharq va O'rta Osiyo",
        'Nil vodiysi va uning aholisi',
        ['Qadimgi Misr davlati', 'qadimgi-misr-sivilizatsiyasi-va-piramidalar-nil-boyidagi-buyuk-saltanat-siri'],
        { skip: 'Qadimgi Misrda din' },
        ['Misr piramidalari va daxmalar', 'giza-piramidalari-qanday-qurilgan-qadimgi-sirlar-va-fan'],
        'Qadimgi Misr madaniyati',
        ['Mesopotamiya sivilizatsiyalari', 'qadimgi-osiyo-osmonoparlari-zikkuratlar-sirri'],
        'Bobil podsholigi',
        'Old Osiyo davlatlari',
        'Ahamoniylar davlati',
        'Qadimgi Hindistondagi ilk sivilizatsiya',
        'Qadimgi Hindiston madaniyati',
        'Qadimgi Xitoy',
        ['Miloddan avvalgi III asrda Xitoy', 'buyuk-xitoy-devori-21-ming-kilometrlik-afsona-va-haqiqat'],
        "O'zbekiston hududidagi qadimiy davlatlar",
        { skip: 'Zardushtiylik va "Avesto"' },
      ),
      ch(
        'Qadimgi Yunoniston',
        'Antik tarixning boshlanishi',
        'Qadimgi yunonlarning yuksalishi',
        'Yunon koloniyalari',
        'Afinada demokratiya',
        'Yunon-fors urushlari va Makedoniyaning kuchayishi',
        'Qadimgi Yunonistonda bolalar tarbiyasi',
        'Qadimgi Yunoniston madaniyati',
        'Qadimgi Yunoniston olimlari va mutafakkirlari',
        { skip: 'Qadimgi Yunoniston afsonalari' },
      ),
      ch(
        "Miloddan avvalgi VI – milodiy III asrlarda O'rta Osiyo",
        "Ahamoniylarning O'rta Osiyoga yurishlari",
        "O'rta Osiyo aholisining bosqinchilarga qarshiligi",
        'Salavkiylar davlati va Yunon-Baqtriya',
        'Qadimgi Xorazm',
        "Qang' va Davan davlatlari",
        'Kushon davlati',
        ["Buyuk ipak yo'li", 'buyuk-ipak-yoli-tarixi-va-ahamiyati-qadimgi-savdo-tarmoqlari'],
      ),
      ch(
        'Qadimgi Rim',
        'Qadimgi Italiya va uning aholisi',
        'Rim respublikasi',
        'Rim respublikasida hayot',
        'Rimda qullar va gladiatorlar',
        'Rim respublikasining qulashi',
        "G'arbiy Rim imperiyasining halokati",
        ['Qadimgi Rim madaniyati', 'qadimgi-rim-suv-yollari-millionlik-shaharni-sugirlagan-muhandislik-mojizasi'],
      ),
    ],
  },
  {
    subject: 'Geografiya',
    grade: 7,
    year: 2022,
    chapters: [
      ch(
        'Kirish',
        { skip: 'Geografiya fani haqida tushuncha' },
        ['Geografik kashfiyotlar va hozirgi zamon geografiyasi', 'yer-yuzini-aylangan-ilk-sayohat-magellan-va-uning-jasur-dengizchilari'],
      ),
      ch('Geografik xaritalar', 'Geografik xaritalar va ularning turlari', 'Geografik koordinatalar', 'Masshtab'),
      ch(
        'Geografik qobiq',
        'Geografik qobiqning chegaralari va xususiyatlari',
        'Geografik qobiqning rivojlanish bosqichlari',
        ['Litosfera va uning harakatlari', 'litosfera-plitalari-tektonikasi-va-zilzilalar-siri'],
        'Yerning iqlim mintaqalari',
        'Landshaftlar',
        "Yer yuzi aholisi va uning tabiatga ta'siri",
      ),
      ch(
        'Dunyo okeani',
        ['Dunyo okeani va uning qismlari', 'yerda-nechta-okean-bor-javob-siz-oylagancha-oddiy-emas'],
        ['Okean tubining tuzilishi va relyefi', 'mariana-botigi-siri-sayyoramizning-eng-chuqur-nuqtasi-qarida-nimalar-bor'],
        'Okean suvining xususiyatlari',
        'Okean boyliklari va ulardan foydalanish',
      ),
      ch(
        'Afrika',
        "Afrikaning geografik o'rni va o'rganilishi",
        'Afrikaning relyefi va foydali qazilmalari',
        'Afrikaning iqlimi',
        'Afrikaning ichki suvlari',
        'Afrikaning tabiat zonalari',
        "Afrikaning tabiiy geografik o'lkalari",
        'Atlantika okeani',
        'Hind okeani',
      ),
      ch(
        'Avstraliya va Okeaniya',
        ["Avstraliyaning geografik o'rni, o'rganilishi va relyefi", 'yangi-qitaning-topilishi-gollandlar-va-britaniya-avstraliyada'],
        'Avstraliyaning iqlimi, ichki suvlari va tabiat zonalari',
        "Avstraliya aholisi va uning tabiatga ta'siri",
        'Tinch okean',
        'Okeaniya',
      ),
      ch(
        'Antarktida',
        "Antarktidaning geografik o'rni, o'rganilishi va relyefi",
        'Antarktidaning iqlimi va organik dunyosi',
      ),
      ch(
        'Janubiy Amerika',
        "Janubiy Amerikaning geografik o'rni, o'rganilishi va relyefi",
        'Janubiy Amerikaning iqlimi va ichki suvlari',
        'Janubiy Amerikaning tabiat zonalari va balandlik mintaqalari',
        "Janubiy Amerikaning tabiiy geografik o'lkalari va aholisi",
      ),
      ch(
        'Shimoliy Amerika',
        "Shimoliy Amerikaning geografik o'rni, o'rganilishi va relyefi",
        'Shimoliy Amerikaning iqlimi va ichki suvlari',
        'Shimoliy Amerikaning tabiat zonalari va balandlik mintaqalari',
        ["Shimoliy Amerikaning tabiiy geografik o'lkalari", 'amerikaning-eng-gozal-7-milliy-bogi'],
        ['Shimoliy Muz okeani', 'fridtjof-nansen-arktika-sarguzashtchisi-olim-tinchlik-elchisi'],
      ),
      ch(
        'Yevrosiyo',
        "Yevrosiyoning geografik o'rni va o'rganilishi",
        'Yevrosiyoning geologik tuzilishi, qazilmalari va relyefi',
        'Yevrosiyoning iqlimi va iqlim mintaqalari',
        'Yevrosiyoning ichki suvlari',
        'Yevrosiyoning tabiat zonalari',
        "Yevrosiyo aholisi va uning tabiatga ta'siri",
        "Yevrosiyoning tabiiy geografik o'lkalari",
      ),
    ],
  },
  {
    subject: 'Informatika',
    grade: 10,
    year: 2023,
    chapters: [
      ch(
        'Axborot va kompyuter tizimlari',
        "Ma'lumot, axborot va bilimlar bazasi",
        "Apparat va dasturiy ta'minot",
        'Kuzatish va boshqarish tizimlari',
        ['Elektron xavfsizlik va salomatlik', 'ochiq-kalitli-kriptografiya-internet-xavfsizligini-taminlovchi-korinmas-qalqon'],
        'Raqamli tengsizlik',
        'Tarmoqlardan foydalanish',
        'Ekspert tizimlar',
      ),
      ch(
        "Ma'lumotlar bilan ishlash",
        'Elektron jadvallar',
        "Ma'lumotlar bazasi va fayl tushunchasi",
        'Audio va videofaylni tahrirlash',
      ),
      ch(
        'Texnologiya va jamiyat',
        ['Yangi texnologiyalar', 'kvant-kompyuterlar-reallik-va-kelajak-sari-qadam'],
        "Axborot texnologiyalarining jamiyatdagi o'rni",
        'Kompyuter tarmoqlari',
        'Loyiha boshqaruvi',
        'Tizimdan foydalanish sikli',
      ),
      ch(
        'Grafika va veb',
        'Kompyuter grafikasini yaratish',
        'Kompyuter animatsiyasi',
        'Elektron xatlarni birlashtirish',
        'Veb uchun dasturlash',
      ),
    ],
  },
  {
    subject: 'Informatika',
    grade: 7,
    year: 2023,
    chapters: [
      ch(
        "Darslikning asosiy bo'limlari",
        'Matnli hujjatlardan maqsadli foydalanish',
        'Multimediadan maqsadli foydalanish',
        'Elektron jadvallardan maqsadli foydalanish',
        "Ma'lumotlar bazasidan maqsadli foydalanish",
      ),
    ],
  },
  {
    subject: 'Biologiya',
    grade: 7,
    year: 2022,
    partial: true,
    chapters: [
      ch(
        'Tirik organizmlarning xilma-xilligi',
        { skip: 'Biologiya – hayot haqidagi fan' },
        'Tirik organizmlarning xilma-xilligi',
        "Bakteriyalar, protoktistalar va zamburug'lar",
        "Sporali o'simliklar",
        "Urug'li o'simliklar",
        'Umurtqasiz hayvonlarning xilma-xilligi',
        'Baliqlar, amfibiyalar va reptiliyalar',
        'Qushlar va sutemizuvchilar',
      ),
      ch(
        'Tiriklikning molekula va hujayra darajasi',
        ['Hujayra – tirik organizmlarning tuzilish birligi', 'osimlik-va-hayvon-hujayrasining-tuzilishi-biologiyadan-sodda-qollanma'],
        "To'qimalar",
      ),
      ch(
        'Organ va organlar sistemasi',
        "Gulli o'simliklarning vegetativ organlari: ildiz",
        'Novda',
        "O'simliklarning generativ organlari: gul",
        'Meva',
        'Odam va hayvonlarning organlar sistemasi',
      ),
      ch(
        "Koordinatsiya va o'z-o'zini boshqarish",
        "Tirik organizmlarning o'z-o'zini boshqarishi",
        ['Nerv sistemasi', 'tafakkur-memorlari-neyronlar-qanday-qilib-fikr-va-harakatga-aylanadi'],
      ),
      ch(
        'Oziqlanish',
        ['Organizmlarning oziqlanishi va fotosintez', 'fotosintez-jarayoni-va-uning-ahamiyati-yashil-barglar-siri'],
        'Hayvonlarning oziqlanishi',
        'Odamning ovqat hazm qilish sistemasi',
      ),
      ch('Nafas olish', "O'simliklarning nafas olishi", 'Odam va hayvonlarning nafas olishi'),
    ],
  },
  {
    subject: 'Biologiya',
    grade: 8,
    year: 2019,
    chapters: [
      ch(
        "Odam organizmi haqida umumiy ma'lumot",
        { skip: 'Odam salomatligi haqida tushuncha' },
        ['Organizmning hujayraviy tuzilishi', 'osimlik-va-hayvon-hujayrasining-tuzilishi-biologiyadan-sodda-qollanma'],
        'Hujayra va organizmning hayotiy xossalari',
        "To'qimalar, organlar va organizm",
      ),
      ch(
        'Organizmning boshqarilishi va sekretsiya bezlari',
        'Organizmning gumoral va nerv boshqarilishi',
        'Qalqonsimon bez',
        'Gipofiz, ayrisimon va buyrakusti bezlari',
        'Oshqozonosti bezi',
      ),
      ch(
        'Tayanch-harakatlanish sistemasi',
        'Skeletning tuzilishi va funksiyasi',
        "Suyaklarning tuzilishi va o'sishi",
        'Suyak shikastlanganda birinchi yordam',
        'Muskullar',
        'Muskullarning rivojlanishi va qad-qomat',
      ),
      ch(
        'Qon',
        'Qonning vazifasi va tarkibi',
        'Eritrotsitlar',
        ['Leykotsitlar va immunitet', 'immun-tizimdagi-qadimiy-qurollar-milliard-yillik-himoya-mexanizmlari'],
      ),
      ch(
        'Qon aylanish sistemasi',
        'Yurakning tuzilishi',
        'Qon tomirlari va qon aylanish doiralari',
        "Qonning tomirlar bo'ylab oqishi",
        'Qon aylanish organlarining boshqarilishi',
        'Qon ketganda birinchi yordam',
      ),
      ch(
        'Nafas olish sistemasi',
        'Nafas olish organlarining tuzilishi',
        "O'pkada gazlar almashinuvi",
        'Nafas olishning boshqarilishi va kasalliklari',
      ),
      ch(
        'Ovqat hazm qilish sistemasi',
        'Ovqat hazm qilish organlarining tuzilishi va funksiyasi',
        'Ovqat hazm qilishning boshqarilishi',
        'Oshqozon-ichak kasalliklari',
      ),
      ch(
        'Moddalar va energiya almashinuvi',
        'Moddalar almashinuvining ahamiyati',
        "Oqsil, karbonsuv va yog' almashinuvi",
        'Vitaminlar',
        'Energiya sarfi',
      ),
      ch(
        'Teri va siydik ayirish sistemasi',
        'Terining tuzilishi va funksiyasi',
        'Ter bezlari va teri hosilalari',
        'Teri gigiyenasi va birinchi yordam',
        'Siydik ajratish organlari',
      ),
      ch(
        'Nerv sistemasi',
        ['Nerv sistemasining tuzilishi va funksiyasi', 'tafakkur-memorlari-neyronlar-qanday-qilib-fikr-va-harakatga-aylanadi'],
        'Orqa miya',
        ['Bosh miya', 'hissiyotlar-poydevori-limbik-tizim-inson-xatti-harakatlarini-qanday-boshqaradi'],
        'Katta yarimsharlar',
        'Nerv sistemasi kasalliklari',
      ),
      ch(
        'Oliy nerv faoliyati',
        'Shartli va shartsiz reflekslar',
        'Aql-idrok, tafakkur va nutq',
        'Hissiyot',
        ['Xotira', 'miyamizdagi-vaqt-mashinasi-inson-xotirasi-qanday-ishlaydi'],
        ['Uyqu', 'tushdagi-sirlar-miyamiz-uxlaganda-nima-bilan-band'],
        'Nerv faoliyati tiplari va gigiyenasi',
      ),
      ch(
        'Sezgi organlari',
        "Ko'rish organlari",
        'Eshitish organlari va gigiyenasi',
        "Muvozanat va tuyg'u organlari",
        "Hid bilish va ta'm bilish",
      ),
      ch("Ko'payish va rivojlanish", { skip: "Odamning ko'payishi va rivojlanishi" }, { skip: "Bolaning o'sishi va rivojlanishi" }),
    ],
  },
  {
    subject: 'Fizika',
    grade: 9,
    year: 2019,
    chapters: [
      ch(
        'Molekulyar-kinetik nazariya',
        'Modda tuzilishining molekulyar-kinetik nazariyasi',
        "Molekulalarning massasi va o'lchami",
        'Modda miqdori',
        'Ideal gaz',
        'Temperatura',
        'Gaz molekulalarining tezligi',
        'Ideal gaz holat tenglamasi',
        'Izotermik, izobarik va izoxorik jarayonlar',
      ),
      ch(
        'Ichki energiya va termodinamika',
        'Ichki energiya',
        'Termodinamik ish',
        "Issiqlik miqdori va solishtirma issiqlik sig'imi",
        "Yoqilg'ining yonish issiqligi",
        'Termodinamikaning birinchi qonuni',
        'Termodinamikaning ikkinchi qonuni',
      ),
      ch(
        'Issiqlik dvigatellari',
        'Ichki yonuv dvigatellari',
        'Issiqlik dvigatellarining ishlash prinsipi',
        'Issiqlik mashinalari va tabiatni muhofaza qilish',
      ),
      ch(
        'Suyuqlik va qattiq jismlarning xossalari',
        'Suyuqlikning xossalari va sirt taranglik',
        "Ho'llash va kapillyar hodisalar",
        'Kristall va amorf jismlar',
        'Qattiq jismlarning mexanik xossalari',
        ['Erish va qotish', 'muzning-20-dan-ortiq-turi-bor-va-olimlar-yangilarini-topishda-davom-etmoqda'],
        "Bug'lanish va kondensatsiya",
        'Atmosferadagi hodisalar va havo namligi',
      ),
      ch(
        'Optika',
        "Yorug'lik tezligi",
        "Yorug'likning qaytish va sinish qonunlari",
        "To'la ichki qaytish",
        'Linzalar va yupqa linzada tasvir yasash',
        'Optik asboblar',
        "Ko'z va ko'rish",
        'Geliotexnika: quyosh energiyasidan foydalanish',
      ),
      ch(
        'Olamning fizik manzarasi',
        'Olamning yagona fizik manzarasi',
        'Fizika va texnika taraqqiyoti',
      ),
    ],
  },
  {
    subject: 'Matematika',
    grade: 5,
    year: 2024,
    chapters: [
      ch('Natural sonlar', '10 milliongacha natural sonlar'),
      ch(
        "Sonlar ustida to'rt amal",
        "10, 100 va 1000 ga ko'paytirish va bo'lish",
        'Amallar tartibi: qavsli va qavssiz ifodalar',
        'Matnli masalalarni yechish',
      ),
      ch(
        'Oddiy kasrlar',
        "Bo'lishni kasr ko'rinishida ifodalash",
        "Oddiy kasrni o'nli kasrga aylantirish",
        "Aralash sonlarni qo'shish va ayirish",
        "Kasrlarni ko'paytirish",
      ),
      ch('Uchburchakning yuzi', 'Uchburchakning asosi va balandligi', 'Uchburchakning yuzini topish', 'Murakkab shakllarning yuzi'),
      ch('Hajm', 'Fazoviy jismlarning hajmi', 'Kub va kuboid hajmi', 'Suyuqlik hajmi'),
      ch('Nisbatlar', 'Nisbat tushunchasi', 'Teng kuchli nisbatlar', 'Nisbatga doir masalalar'),
      ch(
        "O'nli kasrlar",
        "O'nli kasrlarni 10, 100 va 1000 ga ko'paytirish va bo'lish",
        "O'lchov birliklarini almashtirish",
      ),
      ch("Me'yor", "Me'yor tushunchasi va masalalari"),
      ch(
        'Foizlar',
        'Foiz tushunchasi',
        "Oddiy kasr, o'nli kasr va foiz orasidagi bog'lanish",
        'Miqdorning foizini topish',
        'Chegirma va soliqqa doir foiz masalalari',
      ),
      ch("O'rtacha qiymat", "O'rtacha qiymatni topish"),
      ch('Burchaklar', "To'g'ri chiziqdagi va nuqta atrofidagi burchaklar", 'Vertikal burchaklar'),
      ch('Uchburchakning xossalari', 'Uchburchakning turlari', 'Uchburchak burchaklarining yig\'indisi'),
      ch('Parallelogramm, romb va trapetsiya', "Parallelogramm, romb va trapetsiyaning xossalari", "To'rtburchakning noma'lum burchaklarini topish"),
    ],
  },
];

export const topicKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’ʻʼ`']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const findSyllabus = (subject: string, grade: number | null) =>
  SYLLABUS.find((s) => s.subject === subject && s.grade === grade);

/** Mavzu nomi shu sinf-fan darsligida bo'lsa — darslikdagi aynan nomi */
export const syllabusTopicName = (
  subject: string,
  grade: number | null,
  title?: string | null,
): string | null => {
  if (!title) return null;
  const k = topicKey(title);
  return (
    findSyllabus(subject, grade)
      ?.chapters.flatMap((c) => c.topics)
      .find((x) => topicKey(x.t) === k)?.t ?? null
  );
};

/**
 * Mavzu → inglizcha Wikipedia maqolasi (2026-12-28 da hammasi borligi tekshirilgan).
 * Tartib — yozilish navbati. Shu xarita tufayli navbat AI'siz to'ladi.
 */
export const TOPIC_SOURCES: Record<string, [string, string][]> = {
  "Tarix|6": [
    ["Kushon davlati", "Kushan Empire"],
    ["Bobil podsholigi", "Babylonia"],
    ["Qadimgi Hindistondagi ilk sivilizatsiya", "Indus Valley Civilisation"],
    ["Afinada demokratiya", "Athenian democracy"],
    ["Rim respublikasi", "Roman Republic"],
    ["Eneolit va bronza davri", "Bronze Age"],
    ["Nil vodiysi va uning aholisi", "Nile"],
    ["Yunon koloniyalari", "Greek colonisation"],
    ["Yunon-fors urushlari va Makedoniyaning kuchayishi", "Greco-Persian Wars"],
    ["Qadimgi Xorazm", "Khwarazm"],
    ["Ahamoniylar davlati", "Achaemenid Empire"],
    ["Salavkiylar davlati va Yunon-Baqtriya", "Greco-Bactrian Kingdom"],
    ["G'arbiy Rim imperiyasining halokati", "Fall of the Western Roman Empire"],
    ["Qadimgi Yunoniston olimlari va mutafakkirlari", "Ancient Greek philosophy"],
  ],
  "Geografiya|7": [
    ["Yerning iqlim mintaqalari", "Climate classification"],
    ["Geografik koordinatalar", "Geographic coordinate system"],
    ["Masshtab", "Scale (map)"],
    ["Okean suvining xususiyatlari", "Seawater"],
    ["Afrikaning iqlimi", "Climate of Africa"],
    ["Afrikaning geografik o'rni va o'rganilishi", "Geography of Africa"],
    ["Antarktidaning iqlimi va organik dunyosi", "Climate of Antarctica"],
    ["Antarktidaning geografik o'rni, o'rganilishi va relyefi", "Antarctica"],
    ["Tinch okean", "Pacific Ocean"],
    ["Atlantika okeani", "Atlantic Ocean"],
    ["Hind okeani", "Indian Ocean"],
    ["Okeaniya", "Oceania"],
    ["Janubiy Amerikaning geografik o'rni, o'rganilishi va relyefi", "Geography of South America"],
    ["Shimoliy Amerikaning geografik o'rni, o'rganilishi va relyefi", "Geography of North America"],
    ["Yevrosiyoning geografik o'rni va o'rganilishi", "Eurasia"],
  ],
  "Informatika|10": [
    ["Ma'lumotlar bazasi va fayl tushunchasi", "Database"],
    ["Ekspert tizimlar", "Expert system"],
    ["Kompyuter tarmoqlari", "Computer network"],
    ["Kompyuter grafikasini yaratish", "Computer graphics"],
    ["Elektron jadvallar", "Spreadsheet"],
    ["Raqamli tengsizlik", "Digital divide"],
    ["Loyiha boshqaruvi", "Project management"],
    ["Kompyuter animatsiyasi", "Computer animation"],
    ["Veb uchun dasturlash", "Web development"],
    ["Tizimdan foydalanish sikli", "Systems development life cycle"],
    ["Audio va videofaylni tahrirlash", "Video editing"],
    ["Apparat va dasturiy ta'minot", "Computer hardware"],
  ],
  "Informatika|7": [
    ["Elektron jadvallardan maqsadli foydalanish", "Microsoft Excel"],
    ["Multimediadan maqsadli foydalanish", "Multimedia"],
    ["Matnli hujjatlardan maqsadli foydalanish", "Word processor"],
  ],
  "Biologiya|7": [
    ["Bakteriyalar, protoktistalar va zamburug'lar", "Bacteria"],
    ["To'qimalar", "Tissue (biology)"],
    ["Gulli o'simliklarning vegetativ organlari: ildiz", "Root"],
    ["Umurtqasiz hayvonlarning xilma-xilligi", "Invertebrate"],
    ["O'simliklarning generativ organlari: gul", "Flower"],
    ["Baliqlar, amfibiyalar va reptiliyalar", "Vertebrate"],
    ["Odamning ovqat hazm qilish sistemasi", "Human digestive system"],
    ["Sporali o'simliklar", "Fern"],
    ["Urug'li o'simliklar", "Seed plant"],
  ],
  "Biologiya|8": [
    ["Yurakning tuzilishi", "Heart"],
    ["Skeletning tuzilishi va funksiyasi", "Human skeleton"],
    ["Vitaminlar", "Vitamin"],
    ["Eritrotsitlar", "Red blood cell"],
    ["Shartli va shartsiz reflekslar", "Reflex"],
    ["Ko'rish organlari", "Human eye"],
    ["O'pkada gazlar almashinuvi", "Gas exchange"],
    ["Terining tuzilishi va funksiyasi", "Human skin"],
    ["Muskullar", "Muscle"],
    ["Qalqonsimon bez", "Thyroid"],
    ["Oshqozonosti bezi", "Pancreas"],
    ["Orqa miya", "Spinal cord"],
    ["Eshitish organlari va gigiyenasi", "Ear"],
    ["Siydik ajratish organlari", "Kidney"],
  ],
  "Fizika|9": [
    ["Ideal gaz", "Ideal gas"],
    ["Termodinamikaning birinchi qonuni", "First law of thermodynamics"],
    ["Ichki yonuv dvigatellari", "Internal combustion engine"],
    ["Ho'llash va kapillyar hodisalar", "Capillary action"],
    ["Yorug'likning qaytish va sinish qonunlari", "Refraction"],
    ["Modda tuzilishining molekulyar-kinetik nazariyasi", "Kinetic theory of gases"],
    ["Termodinamikaning ikkinchi qonuni", "Second law of thermodynamics"],
    ["Suyuqlikning xossalari va sirt taranglik", "Surface tension"],
    ["Kristall va amorf jismlar", "Crystal"],
    ["To'la ichki qaytish", "Total internal reflection"],
    ["Linzalar va yupqa linzada tasvir yasash", "Lens"],
    ["Yorug'lik tezligi", "Speed of light"],
    ["Temperatura", "Temperature"],
    ["Ichki energiya", "Internal energy"],
  ],
  "Matematika|5": [
    ["Foiz tushunchasi", "Percentage"],
    ["Kasrlarni ko'paytirish", "Fraction"],
    ["Uchburchakning turlari", "Triangle"],
    ["O'rtacha qiymatni topish", "Arithmetic mean"],
    ["Nisbat tushunchasi", "Ratio"],
    ["10 milliongacha natural sonlar", "Natural number"],
    ["Parallelogramm, romb va trapetsiyaning xossalari", "Parallelogram"],
    ["Amallar tartibi: qavsli va qavssiz ifodalar", "Order of operations"],
    ["Fazoviy jismlarning hajmi", "Volume"],
  ],
};

export const wikiLink = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

/** Havola va oddiy nom bitta mavzu ekanini solishtirish uchun */
export const sourceKey = (topic: string) => {
  const m = /wikipedia\.org\/wiki\/([^?#]+)/i.exec(topic);
  let t = m ? m[1] : topic;
  try {
    t = decodeURIComponent(t);
  } catch {
    /* noto'g'ri % — o'zicha qoladi */
  }
  return t.replace(/_/g, ' ').trim().toLowerCase();
};
