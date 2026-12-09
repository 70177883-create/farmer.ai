/**
 * Curated Agricultural Knowledge Base — Pakistan / Punjab Extension Grounding
 * Sources modeled on reviewed guidance from Ayub Agricultural Research Institute (AARI) Faisalabad,
 * Punjab Agriculture Department Extension Wing, and PARC Islamabad.
 */

const INITIAL_KNOWLEDGE_SOURCES = [
  {
    id: 'kb-wheat-rust',
    crop: 'wheat',
    category: 'disease_pest',
    title_ur: 'گندم کی زرد اور بھوری کنگی (زنگ) کی شناخت اور تدارک',
    title_en: 'Wheat Yellow & Leaf Rust Identification and Safe Management',
    publisher: 'Ayub Agricultural Research Institute (AARI), Faisalabad',
    region: 'Punjab, Pakistan',
    updated_at: '2026-10-15',
    review_status: 'approved',
    keywords: ['wheat', 'gandum', 'گندم', 'rust', 'zang', 'کنگی', 'زنگ', 'yellow', 'orange', 'spots', 'دھبے', 'پیلے'],
    symptoms_ur: 'پتوں کی اوپری سطح پر پیلے یا نارنجی رنگ کے باریک پاؤڈر جیسے دھبے یا لکیریں نمودار ہوتی ہیں جو ہاتھ لگانے پر انگلیوں کو لگ سکتی ہیں۔',
    symptoms_en: 'Small yellow-to-orange powdery pustules arranged in stripes or scattered spots on leaf blades that rub off onto fingers.',
    guidance_ur: 'متاثرہ حصوں کا روزانہ معائنہ کریں۔ نمی اور بارش کے موسم میں اضافی آبپاشی روک دیں اور یوریا کھاد کی قسط مؤخر کریں کیونکہ کچی بڑھوتری بیماری کو تیز کرتی ہے۔',
    guidance_en: 'Inspect affected patches every 2–3 days. Hold excess irrigation during humid or rainy spells and pause extra nitrogen top-dressing, as lush foliage accelerates fungal spread.',
    precautions_ur: 'صرف اندازے سے پھپھوندی کش زہر کا سپرے نہ کریں۔ سپرے کی ضرورت ہونے پر محکمہ زراعت توسیع کے منظور شدہ زہر کی بوتل پر درج مقدار اور ہوا کی کم رفتار (10 کلومیٹر فی گھنٹہ سے کم) کا خیال رکھیں۔',
    precautions_en: 'Do not apply fungicide blindly. Confirm rust pustules first, follow the registered product label rate from local agricultural extension, and never spray in windy conditions (>10 km/h) or mix incompatible chemicals.',
    escalation_ur: 'اگر زرد دھبے تیزی سے نئے پتوں یا جھنڈے والے پتے (Flag Leaf) تک پھیل رہے ہوں تو فوری طور پر قریبی زراعت آفیسر (توسیع) سے معائنہ کروائیں۔',
    escalation_en: 'Contact your local Agricultural Extension Officer promptly if pustules spread rapidly toward the upper flag leaf or across multiple field blocks.'
  },
  {
    id: 'kb-wheat-chlorosis',
    crop: 'wheat',
    category: 'fertilizer',
    title_ur: 'گندم کے پتوں کا پیلا پن: غذائی کمی یا پانی کی زیادتی',
    title_en: 'Wheat Leaf Yellowing: Nitrogen Deficiency vs. Waterlogging Stress',
    publisher: 'Punjab Agriculture Extension Department, Lahore',
    region: 'Punjab, Pakistan',
    updated_at: '2026-11-02',
    review_status: 'approved',
    keywords: ['wheat', 'gandum', 'گندم', 'yellow', 'peela', 'پیلا', 'urea', 'یوریا', 'khaad', 'کھاد', 'nitrogen', 'نمی', 'پانی'],
    symptoms_ur: 'نچلے اور پرانے پتوں کا نوک سے یکساں پیلا ہونا اکثر نائٹروجن کی کمی یا جڑوں میں زیادہ دیر پانی کھڑا رہنے کی علامت ہوتا ہے۔',
    symptoms_en: 'Uniform yellowing starting from older lower leaf tips often points to nitrogen deficiency or root oxygen stress after heavy watering/rain.',
    guidance_ur: 'پہلے کھیت کی نکاسی اور مٹی کی نمی چیک کریں۔ اگر مٹی زیادہ گیلی ہو تو خشک ہونے کا انتظار کریں۔ اگر نمی متوازن ہو اور پچھلی کھاد کو کافی وقت گزر چکا ہو تو فصل کے مرحلے کے مطابق متوازن کھاد کی منصوبہ بندی کریں۔',
    guidance_en: 'Check root-zone drainage and soil moisture first. If soil is waterlogged, allow aeration before adding nutrients. If moisture is normal and lower leaves yellow first, review split nitrogen timing for the current growth stage.',
    precautions_ur: 'کھڑے پانی یا شدید بارش کی پیشگوئی سے پہلے یوریا کھاد ہرگز نہ ڈالیں ورنہ کھاد ضائع ہو جائے گی اور جڑوں کو نقصان پہنچ سکتا ہے۔',
    precautions_en: 'Never broadcast Urea in standing water or right before heavy forecast rainfall, which causes leaching and further root stress.',
    escalation_ur: 'متوازن نمی اور کھاد کے باوجود پیلا پن برقرار رہے تو مٹی اور پانی کا لیبارٹری تجزیہ (کلر/سلینیٹی ٹیسٹ) کروائیں۔',
    escalation_en: 'If yellowing persists despite balanced moisture, submit a soil and tube-well water sample to the district Soil & Water Testing Laboratory to check salinity/pH.'
  },
  {
    id: 'kb-wheat-irrigation',
    crop: 'wheat',
    category: 'water',
    title_ur: 'گندم کے اہم مراحل پر آبپاشی اور موسمی منصوبہ بندی',
    title_en: 'Critical Wheat Irrigation Stages & Rain-Aware Scheduling',
    publisher: 'Pakistan Agricultural Research Council (PARC)',
    region: 'Punjab & Sindh, Pakistan',
    updated_at: '2026-10-28',
    review_status: 'approved',
    keywords: ['water', 'pani', 'پانی', 'آبپاشی', 'irrigation', 'rain', 'بارش', 'moisture', 'نمی', 'wheat', 'گندم'],
    symptoms_ur: 'پانی کی کمی سے پتے مڑنے لگتے ہیں جبکہ زیادتی سے پودے پیلے اور جڑیں کمزور پڑ جاتی ہیں۔',
    symptoms_en: 'Under-watering causes leaf rolling and stunted tillers, while over-irrigation causes yellowing and lodging risk.',
    guidance_ur: 'گندم کے لیے جڑ پھوٹنے (بوائی کے 20-25 دن بعد)، گوبھ (Booting) اور دانہ بننے کے مراحل پر نمی بہت اہم ہے۔ اگلے 48 گھنٹوں میں بارش کا امکان ہو یا نمی 45 سے 65 فیصد کے درمیان ہو تو نہری یا ٹیوب ویل کا پانی روک لیں۔',
    guidance_en: 'Prioritize moisture at crown-root initiation (20–25 DAS), booting, and milk/grain-filling stages. Delay irrigation when soil moisture sits in the 45–65% optimal range or rain (>10 mm) is forecast within 48 hours.',
    precautions_ur: 'تیز ہوا والے دن گوبھ یا سٹہ نکلنے کے بعد بھاری پانی نہ لگائیں تاکہ فصل گرنے (Lodging) سے محفوظ رہے۔',
    precautions_en: 'Avoid watering on windy days after heading/flowering to prevent crop lodging.',
    escalation_ur: 'ٹیوب ویل کا پانی کھارا ہونے کی صورت میں آبپاشی سے پہلے زرعی ماہر سے اصلاحی مشورہ لیں۔',
    escalation_en: 'Consult a local soil/water specialist before irrigating exclusively with brackish tube-well water.'
  },
  {
    id: 'kb-cotton-whitefly',
    crop: 'cotton',
    category: 'disease_pest',
    title_ur: 'کپاس پر سفید مکھی اور پتہ مروڑ وائرس کی روک تھام',
    title_en: 'Cotton Whitefly & Leaf Curl Stress Integrated Management',
    publisher: 'Central Cotton Research Institute (CCRI), Multan',
    region: 'South Punjab, Pakistan',
    updated_at: '2026-09-19',
    review_status: 'approved',
    keywords: ['cotton', 'kapas', 'کپاس', 'whitefly', 'سفید مکھی', 'مکھی', 'curl', 'مروڑ', 'تیلہ', 'چپچپا'],
    symptoms_ur: 'پتوں کی نچلی سطح پر چھوٹے سفید کیڑے، چپچپا مادہ (شہد جیسا) یا سیاہ پھپھوندی، اور نئے پتوں کا اوپر یا نیچے کی طرف مڑنا۔',
    symptoms_en: 'Tiny white insects on leaf undersides, sticky honeydew/sooty mold, and upward or downward curling of young leaves.',
    guidance_ur: 'کھیت کے اندر اور وٹوں سے جڑی بوٹیاں تلف کریں۔ پیلے چپکنے والے کارڈز (Yellow Sticky Traps) لگائیں اور صبح کے وقت پتوں کی نچلی سطح پر کیڑوں کی تعداد چیک کریں۔',
    guidance_en: 'Clear alternate host weeds along field borders, use yellow sticky traps for monitoring, and scout upper/middle/lower leaves early in the morning.',
    precautions_ur: 'ابتدائی مرحلے میں تیز زہروں کے بے جا سپرے سے دوست کیڑے مر جاتے ہیں اور سفید مکھی مزید بڑھ جاتی ہے۔ دو مختلف زہروں کو خود سے ملا کر سپرے نہ کریں۔',
    precautions_en: 'Avoid broad-spectrum pyrethroid overuse early in the season, which wipes out beneficial predators and triggers whitefly resurgence. Never mix pesticides off-label.',
    escalation_ur: 'اگر فی پتہ سفید مکھی معاشی نقصان کی حد (ETL) کے قریب پہنچ رہی ہو تو مقامی زراعت آفیسر سے مخصوص سفارش کردہ آئی جی آر (IGR) تدارک پوچھیں۔',
    escalation_en: 'When scouting counts approach economic threshold levels, consult your local Cotton Extension Officer for approved selective IGR rotation.'
  },
  {
    id: 'kb-rice-blight-zinc',
    crop: 'rice',
    category: 'disease_pest',
    title_ur: 'دھان کا جراثیمی جھلساؤ اور زنک کی کمی (کھیرا بیماری)',
    title_en: 'Rice Bacterial Leaf Blight vs. Zinc Deficiency Assessment',
    publisher: 'Rice Research Institute, Kala Shah Kaku',
    region: 'Central Punjab, Pakistan',
    updated_at: '2026-09-30',
    review_status: 'approved',
    keywords: ['rice', 'dhaan', 'دھان', 'چاول', 'blight', 'جھلساؤ', 'zinc', 'زنک', 'بھورے', 'خشک'],
    symptoms_ur: 'جراثیمی جھلساؤ میں پتوں کے کنارے اوپر سے زرد ہو کر خشک ہونے لگتے ہیں، جبکہ زنک کی کمی میں پنیری منتقلی کے 2 سے 4 ہفتے بعد نچلے پتوں پر سرخی مائل بھورے دھبے پڑتے ہیں۔',
    symptoms_en: 'Bacterial leaf blight shows water-soaked yellowing stripes drying from leaf margins inward; zinc deficiency causes rusty-brown blotches on lower leaves 2–4 weeks after transplanting.',
    guidance_ur: 'کھیت میں مسلسل گہرا پانی کھڑا رکھنے کے بجائے وقفے سے وتر/ہلکا پانی دیں۔ جھلساؤ کی علامات ہوں تو نائٹروجن کھاد روک دیں اور متاثرہ کھیت کا پانی صحت مند کھیت میں نہ جانے دیں۔',
    guidance_en: 'Practice alternate wetting and drying rather than deep stagnant flooding. Pause nitrogen fertilizer if blight margins appear, and avoid draining water from infected plots through healthy plots.',
    precautions_ur: 'جراثیمی جھلساؤ پر عام پھپھوندی کش سپرے اثر نہیں کرتے؛ غیر ضروری کیمیائی خرچ سے گریز کریں۔',
    precautions_en: 'Standard fungal sprays do not cure bacterial blight; avoid unverified chemical mixtures.',
    escalation_ur: 'علامات تیزی سے بڑھنے پر تحصیل زراعت دفتر سے تصدیق کروائیں تاکہ زنک کی کمی اور جھلساؤ میں فرق واضح ہو سکے۔',
    escalation_en: 'Have an extension agronomist inspect live plants if lesions expand rapidly to distinguish zinc deficiency from bacterial blight.'
  },
  {
    id: 'kb-maize-armyworm',
    crop: 'maize',
    category: 'disease_pest',
    title_ur: 'مکئی کی کونپل اور پتوں میں سوراخ: فال آرمی ورم (فوجی سنڈی)',
    title_en: 'Maize Whorl Damage & Shot-Holes: Fall Armyworm Scouting',
    publisher: 'Maize & Millets Research Institute (MMRI), Yusafwala',
    region: 'Punjab, Pakistan',
    updated_at: '2026-10-10',
    review_status: 'approved',
    keywords: ['maize', 'corn', 'makai', 'مکئی', 'sundi', 'سنڈی', 'سوراخ', 'whorl', 'کونپل', 'armyworm'],
    symptoms_ur: 'پتوں میں بے ترتیب سوراخ اور درمیانی کونپل (Whorl) کے اندر برادہ نما فضلہ نظر آنا۔',
    symptoms_en: 'Ragged window-pane feeding holes on leaves and moist sawdust-like frass inside the central whorl.',
    guidance_ur: 'کھیت میں انگریزی حرف W کی شکل میں چل کر پودوں کی کونپلوں کا معائنہ کریں۔ ابتدائی انڈوں کے گچھے اور متاثرہ پودے نوٹ کریں۔',
    guidance_en: 'Scout the field in a W-pattern inspecting central whorls early morning or dusk, noting fresh frass vs. old healed leaf holes.',
    precautions_ur: 'دوپہر کی تیز دھوپ میں سپرے نہ کریں کیونکہ سنڈی کونپل کی گہرائی میں چھپی ہوتی ہے۔ لیبل ہدایات پر عمل کریں۔',
    precautions_en: 'Avoid midday spraying when larvae hide deep inside the whorl; strictly follow protective gear and label intervals.',
    escalation_ur: 'اگر 10 فیصد سے زائد پودوں کی تازہ کونپلیں متاثر ہوں تو فوری زرعی ماہر سے منظور شدہ تدارک کی رہنمائی لیں۔',
    escalation_en: 'Seek local agricultural expert guidance immediately if more than 10% of scouted plants show active whorl feeding.'
  },
  {
    id: 'kb-potato-blight',
    crop: 'vegetables',
    category: 'disease_pest',
    title_ur: 'آلو اور ٹماٹر کا اگیتا اور پچھیتا جھلساؤ',
    title_en: 'Potato & Tomato Early/Late Blight Moisture & Canopy Care',
    publisher: 'Vegetable Research Institute, AARI Faisalabad',
    region: 'Punjab, Pakistan',
    updated_at: '2026-11-12',
    review_status: 'approved',
    keywords: ['potato', 'tomato', 'آلو', 'ٹماٹر', 'سبزی', 'blight', 'جھلساؤ', 'سیاہ دھبے', 'بھورے دھبے'],
    symptoms_ur: 'پتوں پر گہرے بھورے یا سیاہ دھبے جو دھند اور نمی والے موسم میں تیزی سے پھیلتے ہیں اور نچلی سطح پر ہلکی سفیدی نظر آ سکتی ہے۔',
    symptoms_en: 'Dark brown-to-black water-soaked lesions on leaves and stems that expand quickly in foggy, cool, humid weather.',
    guidance_ur: 'کھیت میں ہوا کی گردش بہتر رکھیں اور شام کے وقت پانی لگانے سے گریز کریں تاکہ رات بھر پتوں پر نمی کم رہے۔ متاثرہ ٹہنیوں کو کھیت سے باہر تلف کریں۔',
    guidance_en: 'Avoid late-evening irrigation so foliage dries before nightfall, keep ridges well-drained, and remove heavily blighted debris away from the field.',
    precautions_ur: 'دھند اور بارش کے دوران بغیر تشخیص کے تیز کیمیکل بار بار استعمال نہ کریں اور برداشت سے پہلے وقفے (PHI) کا خاص خیال رکھیں۔',
    precautions_en: 'Respect pre-harvest intervals (PHI) on edible vegetable crops and never apply unverified chemical dosages.',
    escalation_ur: 'دھند کے موسم میں سیاہ دھبے تنے تک پہنچیں تو فوری زرعی ماہر کو دکھائیں کیونکہ پچھیتا جھلساؤ چند دنوں میں فصل متاثر کر سکتا ہے۔',
    escalation_en: 'Escalate urgently to a local plant pathology/extension specialist if dark stem lesions appear during foggy weather.'
  }
];

function searchKnowledge(queryText = '', crop = '', category = '') {
  const q = `${queryText} ${crop} ${category}`.toLowerCase();
  const cropNorm = (crop || '').toLowerCase().trim();
  const catNorm = (category || '').toLowerCase().trim();

  const scored = INITIAL_KNOWLEDGE_SOURCES.filter(s => s.review_status === 'approved').map(item => {
    let score = 0;
    if (cropNorm && item.crop === cropNorm) score += 5;
    if (catNorm && item.category === catNorm) score += 3;
    for (const kw of (item.keywords || [])) {
      if (q.includes(kw.toLowerCase())) score += 2;
    }
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const matches = scored.filter(s => s.score > 0).slice(0, 3).map(s => s.item);
  return matches.length ? matches : INITIAL_KNOWLEDGE_SOURCES.slice(0, 2);
}

module.exports = {
  INITIAL_KNOWLEDGE_SOURCES,
  searchKnowledge
};
