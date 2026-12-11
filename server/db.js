const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { INITIAL_KNOWLEDGE_SOURCES } = require('./knowledgeBase');
const { INITIAL_CROPS, INITIAL_ADVISORIES } = require('./pakistanCropsData');

const IS_VERCEL = Boolean(process.env.VERCEL);
const BUNDLED_DATA_DIR = path.join(__dirname, '..', 'data');
const BUNDLED_DB_FILE = path.join(BUNDLED_DATA_DIR, 'farmer_ai_db.json');
const DATA_DIR = IS_VERCEL ? path.join(os.tmpdir(), 'farmer_ai_data') : BUNDLED_DATA_DIR;
const DB_FILE = path.join(DATA_DIR, 'farmer_ai_db.json');

function normalizeCategoryFromExternal(cat = '') {
  const c = String(cat).toLowerCase();
  if (c.includes('pest') || c.includes('insect')) return 'insect_pest';
  if (c.includes('nutrient') || c.includes('fert') || c.includes('soil')) return 'fertilizer';
  if (c.includes('irrig') || c.includes('water')) return 'irrigation';
  return 'disease';
}

function normalizeCropSlugFromExternal(cropEn = '') {
  const c = String(cropEn).toLowerCase();
  if (c.includes('wheat')) return 'wheat';
  if (c.includes('rice')) return 'rice';
  if (c.includes('cotton')) return 'cotton';
  if (c.includes('maize') || c.includes('corn')) return 'maize';
  if (c.includes('sugarcane')) return 'sugarcane';
  if (c.includes('tomato')) return 'tomato';
  if (c.includes('potato')) return 'potato';
  if (c.includes('onion')) return 'onion';
  if (c.includes('chili') || c.includes('chilli')) return 'chili';
  if (c.includes('mango')) return 'mango';
  if (c.includes('citrus') || c.includes('kinnow')) return 'citrus';
  if (c.includes('rose')) return 'rose';
  if (c.includes('indoor') || c.includes('ornamental')) return 'ornamental';
  return c.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'general';
}

function loadExternalDatasets() {
  const extraAdvisories = [];
  const extraReferences = [];
  try {
    if (!fs.existsSync(BUNDLED_DATA_DIR)) return { extraAdvisories, extraReferences };
    const files = fs.readdirSync(BUNDLED_DATA_DIR)
      .filter(f => f.endsWith('.json') && f !== 'farmer_ai_db.json');
    for (const file of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(BUNDLED_DATA_DIR, file), 'utf8'));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (!item || !item.id || (!item.title_en && !item.title_ur)) continue;
            const cropSlug = normalizeCropSlugFromExternal(item.crop_en || item.crop || '');
            extraAdvisories.push({
              id: String(item.id),
              category: normalizeCategoryFromExternal(item.category),
              crop: cropSlug,
              affected_crops: [cropSlug],
              title_en: item.title_en || item.title_ur,
              title_ur: item.title_ur || item.title_en,
              causes_en: item.causes_en || '',
              causes_ur: item.causes_ur || '',
              symptoms_en: item.symptoms_en || '',
              symptoms_ur: item.symptoms_ur || '',
              identification_en: item.identification_en || item.symptoms_en || '',
              identification_ur: item.identification_ur || item.symptoms_ur || '',
              prevention_en: item.prevention_en || '',
              prevention_ur: item.prevention_ur || '',
              guidance_en: item.management_en || item.guidance_en || '',
              guidance_ur: item.management_ur || item.guidance_ur || '',
              precautions_en: item.precautions_en || 'Verify any chemical treatment with Punjab Agriculture Extension and follow product label instructions.',
              precautions_ur: item.precautions_ur || 'کسی بھی کیمیکل کے استعمال سے پہلے محکمہ زراعت توسیع اور لیبل کی ہدایات کی تصدیق کریں۔',
              escalation_en: item.escalation_en || 'Consult your local Punjab Agriculture Extension office or AARI Faisalabad if symptoms spread rapidly.',
              escalation_ur: item.escalation_ur || 'علامات تیزی سے پھیلنے کی صورت میں مقامی محکمہ زراعت توسیع یا ایوب زرعی تحقیقاتی ادارہ سے رابطہ کریں۔',
              verification_status: 'Expert Verified',
              review_status: 'approved',
              source_org: `Punjab Agriculture Knowledge (${file})`,
              source_url: '',
              source_date: '2025-01-01',
              citation_status: 'Open Extension Dataset',
              is_ai_generated: false,
              keywords: [
                cropSlug,
                String(item.crop_en || '').toLowerCase(),
                String(item.crop_ur || ''),
                String(item.category || '').toLowerCase(),
                String(item.title_en || '').toLowerCase()
              ].filter(Boolean)
            });
          }
        } else if (parsed && Array.isArray(parsed.sources)) {
          for (const src of parsed.sources) {
            if (src && src.name) extraReferences.push({ ...src, file });
          }
        }
      } catch (e) {
        console.warn(`Skipped external dataset ${file}:`, e.message);
      }
    }
  } catch (err) {
    console.warn('External dataset scan notice:', err.message);
  }
  return { extraAdvisories, extraReferences };
}

function hashPassword(password, salt = 'farmer-ai-botanical-salt') {
  return crypto.pbkdf2Sync(String(password), salt, 10000, 32, 'sha256').toString('hex');
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function createSeedState() {
  const now = new Date().toISOString();
  const farmerId = 'usr_tariq_01';
  const expertId = 'usr_expert_01';
  const adminId = 'usr_admin_01';

  return {
    users: [
      {
        id: farmerId,
        name: 'Tariq Mahmood',
        name_ur: 'طارق محمود',
        phone_or_email: '0300-4128901',
        password_hash: hashPassword('farmer123'),
        role: 'farmer',
        preferred_language: 'ur',
        district: 'Faisalabad',
        district_ur: 'فیصل آباد',
        created_at: now
      },
      {
        id: expertId,
        name: 'Dr. Ayesha Siddiqui',
        name_ur: 'ڈاکٹر عائشہ صدیقی',
        phone_or_email: 'expert@farmerai.pk',
        password_hash: hashPassword('expert123'),
        role: 'expert',
        preferred_language: 'ur',
        district: 'Faisalabad (AARI)',
        district_ur: 'فیصل آباد (ایوب زرعی تحقیقاتی ادارہ)',
        created_at: now
      },
      {
        id: adminId,
        name: 'Admin Console',
        name_ur: 'ایڈمن کنسول',
        phone_or_email: 'admin@farmerai.pk',
        password_hash: hashPassword('admin123'),
        role: 'admin',
        preferred_language: 'en',
        district: 'Lahore',
        district_ur: 'لاہور',
        created_at: now
      }
    ],
    sessions: {},
    fields: [
      {
        id: 'fld_wheat_a1',
        owner_id: farmerId,
        name_en: 'Wheat Field A-1',
        name_ur: 'گندم کا کھیت A-1',
        crop: 'wheat',
        crop_en: 'Wheat',
        crop_ur: 'گندم',
        area_ha: 18,
        area_acres: 44.5,
        growth_stage_en: 'Booting / Stem Extension',
        growth_stage_ur: 'گوبھ / تنے کے پھیلاؤ کا مرحلہ',
        health_score: 92,
        leaf_moisture: 78,
        soil_moisture: 54,
        nitrogen_ppm: 42,
        phosphorus_ppm: 18,
        soil_ph: 6.8,
        ndvi: 87,
        yield_index: 84,
        temp_ok: 98,
        district_en: 'Faisalabad, Punjab',
        district_ur: 'فیصل آباد، پنجاب',
        image_url: '/assets/crop-wheat-healthy.svg'
      },
      {
        id: 'fld_cotton_b2',
        owner_id: farmerId,
        name_en: 'Cotton Block B-2',
        name_ur: 'کپاس بلاک B-2',
        crop: 'cotton',
        crop_en: 'Cotton',
        crop_ur: 'کپاس',
        area_ha: 12,
        area_acres: 29.6,
        growth_stage_en: 'Flowering & Boll Formation',
        growth_stage_ur: 'پھول اور ٹینڈے بننے کا مرحلہ',
        health_score: 85,
        leaf_moisture: 68,
        soil_moisture: 48,
        nitrogen_ppm: 36,
        phosphorus_ppm: 21,
        soil_ph: 7.4,
        ndvi: 81,
        yield_index: 77,
        temp_ok: 94,
        district_en: 'Multan, Punjab',
        district_ur: 'ملتان، پنجاب',
        image_url: '/assets/crop-seedling-irrigation.svg'
      },
      {
        id: 'fld_rice_c3',
        owner_id: farmerId,
        name_en: 'Basmati Paddy C-3',
        name_ur: 'باسمتی دھان C-3',
        crop: 'rice',
        crop_en: 'Rice (Basmati)',
        crop_ur: 'دھان (باسمتی)',
        area_ha: 9,
        area_acres: 22.2,
        growth_stage_en: 'Tillering Stage',
        growth_stage_ur: 'شگوفے نکلنے کا مرحلہ',
        health_score: 89,
        leaf_moisture: 82,
        soil_moisture: 64,
        nitrogen_ppm: 45,
        phosphorus_ppm: 19,
        soil_ph: 7.1,
        ndvi: 85,
        yield_index: 82,
        temp_ok: 95,
        district_en: 'Sheikhupura, Punjab',
        district_ur: 'شیخوپورہ، پنجاب',
        image_url: '/assets/crop-wheat-healthy.svg'
      }
    ],
    conversations: [
      {
        id: 'conv_seed_01',
        owner_id: farmerId,
        language: 'ur',
        title_ur: 'گندم کے کھیت A-1 کی آبپاشی اور منگل کی بارش',
        title_en: 'Wheat Field A-1 irrigation vs Tuesday rain',
        mode: 'voice',
        duration_label: '1m 48s',
        status: 'active',
        created_at: new Date(Date.now() - 3600 * 1000 * 5).toISOString()
      }
    ],
    messages: [
      {
        id: 'msg_seed_01',
        conversation_id: 'conv_seed_01',
        sender: 'farmer',
        input_type: 'voice',
        language: 'ur',
        text_ur: 'کیا مجھے آج گندم کے کھیت A-1 کو پانی لگانا چاہیے یا منگل کی بارش کا انتظار کروں؟',
        text_en: 'Should I irrigate Wheat Field A-1 today, or wait for Tuesday\'s rain?',
        created_at: new Date(Date.now() - 3600 * 1000 * 5).toISOString()
      },
      {
        id: 'msg_seed_02',
        conversation_id: 'conv_seed_01',
        sender: 'ai',
        input_type: 'advisory',
        language: 'ur',
        text_ur: 'آج مکمل آبپاشی روک لیں۔ گندم کے کھیت A-1 میں مٹی کی نمی 54 فیصد ہے (جو 45 سے 65 فیصد کے موزوں درجے میں ہے) اور منگل کی صبح تقریباً 14 ملی میٹر بارش متوقع ہے۔ بدھ کی دوپہر کھیت میں وتر دوبارہ چیک کریں۔',
        text_en: 'Hold off on full irrigation today. Soil moisture in Wheat Field A-1 is at 54% (within the 45–65% optimal band), and ~14 mm of rain is forecast for Tuesday morning. Re-check root-zone moisture Wednesday afternoon.',
        structured: {
          possible_causes_ur: 'مٹی میں نمی اس وقت موزوں ہے؛ بارش سے پہلے اضافی پانی لگانے سے جڑوں میں آکسیجن کی کمی اور فصل گرنے کا خدشہ بڑھ سکتا ہے۔',
          possible_causes_en: 'Current root-zone moisture is adequate; watering ahead of forecast rain risks waterlogging and fungal humidity.',
          next_steps_ur: ['منگل کی بارش تک نہری یا ٹیوب ویل کا پانی مؤخر رکھیں۔', 'کھیت کے نشیبی حصوں میں پانی کے نکاس کا راستہ صاف رکھیں۔', 'بدھ کو مٹی کی اوپری 4 انچ تہہ کی نمی چیک کریں۔'],
          next_steps_en: ['Delay canal/tube-well irrigation until Tuesday\'s rain passes.', 'Keep low-lying field drainage channels clear.', 'Check top 10 cm soil moisture Wednesday afternoon.'],
          precaution_ur: 'بارش سے عین پہلے یوریا کھاد کا چھٹا نہ دیں۔',
          precaution_en: 'Avoid broadcasting Urea immediately ahead of forecast rainfall.',
          uncertainty_ur: 'موسمی پیشگوئی مقامی طور پر بدل سکتی ہے؛ اگر منگل تک بارش نہ ہو اور پتے مڑنے لگیں تو ہلکا پانی دیں۔',
          uncertainty_en: 'Local rainfall totals can shift; re-evaluate if Tuesday remains dry and upper leaves begin rolling.'
        },
        source_refs: ['kb-wheat-irrigation'],
        created_at: new Date(Date.now() - 3600 * 1000 * 5 + 8000).toISOString()
      }
    ],
    uploads: [],
    diagnosis_cases: [
      {
        id: 'case_seed_rust_01',
        owner_id: farmerId,
        crop: 'wheat',
        crop_ur: 'گندم',
        crop_en: 'Wheat',
        affected_part: 'leaves',
        affected_part_ur: 'پتے',
        affected_part_en: 'Leaves',
        growth_stage: 'booting',
        growth_stage_ur: 'گوبھ کا مرحلہ',
        growth_stage_en: 'Booting Stage',
        district: 'Faisalabad',
        image_url: '/assets/crop-wheat-rust.svg',
        status: 'completed',
        preliminary_ur: 'تصویر میں گندم کے پتے پر پیلے اور نارنجی مائل دھبے نظر آ رہے ہیں۔ صرف تصویر سے حتمی تصدیق ممکن نہیں، اس لیے کسان کے جوابات کے ساتھ تجزیہ کیا گیا۔',
        preliminary_en: 'Yellow-orange spotted lesions are visible along the wheat leaf blade. Because a photo alone cannot confirm a pathogen, field context answers were combined below.',
        answers: {
          duration: '4 دن سے (4 days)',
          affected_area: 'کھیت کے کچھ حصوں میں (Patchy spots)',
          symptom_detail: 'پتوں پر پیلے پاؤڈر جیسے دھبے ہیں (Powdery yellow spots)',
          watering: 'ہر 12 دن بعد، پچھلے ہفتے دھند رہی (Every 12 days, foggy week)',
          fertilizer: 'ہاں، 10 دن پہلے یوریا ڈالی (Yes, Urea 10 days ago)'
        },
        created_at: new Date(Date.now() - 86400 * 1000 * 1).toISOString()
      }
    ],
    reports: [
      {
        id: 'rep_seed_01',
        case_id: 'case_seed_rust_01',
        owner_id: farmerId,
        crop: 'wheat',
        crop_ur: 'گندم (Wheat)',
        crop_en: 'Wheat',
        district: 'Faisalabad',
        image_url: '/assets/crop-wheat-rust.svg',
        status: 'saved',
        expert_status: 'reviewed',
        expert_note_ur: 'تصدیق شدہ (ڈاکٹر عائشہ صدیقی): ابتدائی زرد کنگی (Yellow Rust) کے امکانات نمایاں ہیں۔ جھنڈے والے پتے کی حفاظت کے لیے محکمہ زراعت توسیع کے منظور شدہ تدارک پر عمل کریں اور فی الحال اضافی یوریا نہ ڈالیں۔',
        expert_note_en: 'Verified (Dr. Ayesha Siddiqui, AARI): Symptoms align with early Yellow/Stripe Rust patches. Protect the flag leaf using extension-approved fungicide guidance in calm morning wind and hold further Urea.',
        report: {
          summary_ur: 'گندم (گوبھ کا مرحلہ) — فیصل آباد۔ 4 دن سے کھیت کے کچھ حصوں میں پتوں پر پیلے پاؤڈر نما دھبے۔',
          summary_en: 'Wheat (Booting Stage) — Faisalabad. Patchy yellow powdery leaf lesions observed over the past 4 days.',
          observations_ur: [
            'پتے کی سطح پر پیلے اور نارنجی مائل چھوٹے دھبے واضح طور پر نظر آ رہے ہیں۔',
            'پتے کا باقی حصہ سبز ہے اور دھبے لکیروں کی صورت میں پھیل رہے ہیں۔'
          ],
          observations_en: [
            'Distinct yellow-to-orange small pustule-like spots distributed along the green leaf blade.',
            'Surrounding leaf tissue remains green while lesions align in linear streaks.'
          ],
          possible_causes_ur: [
            'زرد یا بھوری کنگی / زنگ (پھپھوندی کا ابتدائی حملہ) — دھند، نمی اور حالیہ یوریا کھاد کی وجہ سے امکان زیادہ ہے۔',
            'ابتدائی پتوں کا جھلساؤ یا مقامی غذائی/ماحولیاتی دباؤ — کم امکان، اگر دھبوں پر پاؤڈر موجود نہ ہو۔'
          ],
          possible_causes_en: [
            'Early Yellow / Leaf Rust (fungal infection) — strongly supported by powdery spots, foggy humidity, patchy onset, and recent Urea.',
            ' physiological leaf spotting or early foliar blight — possible if spots are dry/sunken rather than powdery.'
          ],
          reasoning_ur: 'آپ کے جواب کے مطابق دھبے پاؤڈر جیسے ہیں، صرف کچھ ٹکڑیوں میں 4 دن سے شروع ہوئے ہیں، اور 10 دن قبل یوریا استعمال ہوئی۔ یہ تمام علامات زرد کنگی کے ابتدائی پھیلاؤ سے مطابقت رکھتی ہیں۔',
          reasoning_en: 'Your answers indicate powdery yellow spots appearing 4 days ago in localized patches following foggy weather and recent Urea application—classic conditions for early rust foci.',
          uncertainty_ur: 'صرف تصویر سے پھپھوندی کی حتمی قسم 100 فیصد طے نہیں ہو سکتی۔ پتے پر انگلی پھیر کر دیکھیں کہ زرد پاؤڈر لگتا ہے یا نہیں، اور قریبی زرعی ماہر سے تصدیق کروائیں۔',
          uncertainty_en: 'A photograph alone cannot laboratory-confirm the exact rust race. Gently rub a lesion to check for yellow spore powder and confirm with a local extension scout.',
          next_steps_ur: [
            'متاثرہ ٹکڑیوں کو نشان زد کریں اور آس پاس کے صحت مند پودوں کے اوپری پتوں کا معائنہ کریں۔',
            'اگلے چند دن اضافی آبپاشی اور یوریا کھاد روک دیں تاکہ نمی اور کچی بڑھوتری کم رہے۔',
            'محکمہ زراعت کے زراعت آفیسر کے مشورے کے مطابق پرسکون صبح (ہوا کی رفتار 10 کلومیٹر فی گھنٹہ سے کم) میں منظور شدہ تدارک کریں۔',
            '5 دن بعد جھنڈے والے پتے (Flag Leaf) کی نئی تصویر اپ لوڈ کر کے موازنہ کریں۔'
          ],
          next_steps_en: [
            'Mark affected field patches and inspect upper flag leaves on neighboring plants.',
            'Pause extra irrigation and hold nitrogen top-dressing until fungal spread is checked.',
            'Consult local Agricultural Extension for an approved foliar fungicide and spray only in calm morning air (<10 km/h wind) before rain.',
            'Re-inspect and upload a follow-up photo in 5 days.'
          ],
          precautions_ur: 'اندازے سے دو مختلف زہروں کو ملا کر سپرے ہرگز نہ کریں اور زہر کے ڈبے پر درج حفاظتی تدابیر اور مقدار کی پابندی کریں۔',
          precautions_en: 'Never mix multiple chemicals off-label or guess dosages; always follow protective equipment instructions and registered product labels.',
          monitor_ur: 'کیا دھبے نچلے پتوں سے اوپر والے جھنڈے کے پتے تک بڑھ رہے ہیں یا نئی ٹکڑیاں بن رہی ہیں؟',
          monitor_en: 'Watch whether pustules advance toward the upper flag leaf or appear in adjacent healthy strips within 48–72 hours.',
          escalation_ur: 'اگر بیماری تیزی سے پھیل رہی ہو یا جھنڈے والا پتہ متاثر ہو رہا ہو تو فوری طور پر تحصیل زراعت آفیسر یا ایوب زرعی تحقیقاتی ادارے کی ہیلپ لائن سے رابطہ کریں۔',
          escalation_en: 'Contact your Tehsil Agricultural Extension Officer immediately if lesions spread rapidly across blocks or reach the upper flag leaf.'
        },
        source_refs: ['kb-wheat-rust'],
        created_at: new Date(Date.now() - 86400 * 1000 * 1).toISOString()
      }
    ],
    knowledge_sources: INITIAL_KNOWLEDGE_SOURCES,
    crops: INITIAL_CROPS,
    advisories: INITIAL_ADVISORIES,
    feedback: [
      {
        id: 'fb_seed_01',
        user_id: farmerId,
        target_id: 'rep_seed_01',
        rating: 'helpful',
        comment: 'اردو سوالات بہت آسان تھے اور یوریا روکنے کا مشورہ بروقت ملا۔',
        created_at: now
      }
    ],
    expert_reviews: [
      {
        id: 'exrev_seed_01',
        report_id: 'rep_seed_01',
        case_id: 'case_seed_rust_01',
        farmer_id: farmerId,
        expert_id: expertId,
        crop_ur: 'گندم',
        crop_en: 'Wheat',
        district: 'Faisalabad',
        status: 'reviewed',
        farmer_note: 'کھیت کے مشرقی حصے میں پیلے دھبے بڑھ رہے ہیں۔',
        expert_notes_ur: 'تصدیق شدہ: ابتدائی زرد کنگی کے امکانات نمایاں ہیں۔ فوری طور پر جھنڈے والے پتے کا معائنہ کریں اور منظور شدہ پھپھوندی کش تدارک صبح کم ہوا میں کریں۔',
        expert_notes_en: 'Verified: Strong indicators of early Stripe/Yellow Rust. Scout flag leaves and follow extension-approved fungicide protocol in calm morning wind.',
        created_at: new Date(Date.now() - 86400 * 1000).toISOString(),
        reviewed_at: now
      }
    ],
    audit_logs: [
      {
        id: 'aud_01',
        actor_id: adminId,
        action: 'SYSTEM_SEED_INITIALIZED',
        detail: 'Initialized approved Punjab/Pakistan agricultural knowledge sources and safety rules.',
        created_at: now
      }
    ],
    metrics: {
      total_chat_requests: 14,
      total_voice_transcriptions: 9,
      total_diagnoses_started: 6,
      total_diagnoses_completed: 5,
      total_errors: 0
    }
  };
}

class Database {
  constructor() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (IS_VERCEL && !fs.existsSync(DB_FILE) && fs.existsSync(BUNDLED_DB_FILE)) {
        fs.copyFileSync(BUNDLED_DB_FILE, DB_FILE);
      }
    } catch (err) {
      console.warn('Data dir bootstrap notice:', err.message);
    }
    this.state = null;
    this.load();
  }

  load() {
    const sourceFile = fs.existsSync(DB_FILE) ? DB_FILE : (fs.existsSync(BUNDLED_DB_FILE) ? BUNDLED_DB_FILE : null);
    if (sourceFile) {
      try {
        const raw = fs.readFileSync(sourceFile, 'utf8');
        this.state = JSON.parse(raw);
        let migrated = false;
        if (!Array.isArray(this.state.crops) || this.state.crops.length === 0) {
          this.state.crops = JSON.parse(JSON.stringify(INITIAL_CROPS));
          migrated = true;
        }
        if (!Array.isArray(this.state.advisories) || this.state.advisories.length === 0) {
          this.state.advisories = JSON.parse(JSON.stringify(INITIAL_ADVISORIES));
          migrated = true;
        }
        // Preserve any custom user-created knowledge_sources inside advisories too
        if (Array.isArray(this.state.knowledge_sources)) {
          for (const ks of this.state.knowledge_sources) {
            if (!ks.id.startsWith('kb-') && !this.state.advisories.some(a => a.id === ks.id)) {
              this.state.advisories.unshift({
                id: ks.id,
                category: ks.category === 'disease_pest' ? 'disease' : (ks.category || 'disease'),
                crop: ks.crop || 'wheat',
                affected_crops: [ks.crop || 'wheat'],
                title_en: ks.title_en || ks.title_ur,
                title_ur: ks.title_ur || ks.title_en,
                causes_en: '',
                causes_ur: '',
                symptoms_en: ks.symptoms_en || '',
                symptoms_ur: ks.symptoms_ur || '',
                identification_en: '',
                identification_ur: '',
                prevention_en: '',
                prevention_ur: '',
                guidance_en: ks.guidance_en || ks.guidance_ur,
                guidance_ur: ks.guidance_ur || ks.guidance_en,
                precautions_en: ks.precautions_en || '',
                precautions_ur: ks.precautions_ur || '',
                escalation_en: ks.escalation_en || '',
                escalation_ur: ks.escalation_ur || '',
                verification_status: ks.review_status === 'approved' ? 'Expert Verified' : 'Unverified',
                review_status: ks.review_status || 'approved',
                source_org: ks.publisher || 'Punjab Agriculture Extension',
                source_url: '',
                source_date: ks.updated_at || new Date().toISOString().slice(0, 10),
                citation_status: 'Pending Expert Citation',
                is_ai_generated: false,
                keywords: ks.keywords || []
              });
              migrated = true;
            }
          }
        }
        // Merge external JSON datasets from data/*.json (e.g., punjab_agri_knowledge.json, open_agri_reference.json)
        const { extraAdvisories, extraReferences } = loadExternalDatasets();
        this.externalReferences = extraReferences;
        for (const ext of extraAdvisories) {
          if (!this.state.advisories.some(a => a.id === ext.id)) {
            this.state.advisories.push(ext);
            migrated = true;
          }
        }
        // Ensure exclusive admin role for alishajahangir08@gmail.com while preserving credentials
        if (Array.isArray(this.state.users)) {
          for (const u of this.state.users) {
            if (String(u.phone_or_email || '').toLowerCase() === 'alishajahangir08@gmail.com' && u.role !== 'admin') {
              u.role = 'admin';
              migrated = true;
            }
          }
          // Ensure saved farmer account alishaspam08@gmail.com exists cleanly with password "alisha" & role "farmer" (preserving existing id & history)
          const spamFarmer = this.state.users.find(u => String(u.phone_or_email || '').toLowerCase() === 'alishaspam08@gmail.com');
          const expectedSpamHash = hashPassword('alisha');
          if (!spamFarmer) {
            this.state.users.push({
              id: 'usr_alisha_farmer_01',
              name: 'Alisha',
              name_ur: 'علیشہ',
              phone_or_email: 'alishaspam08@gmail.com',
              password_hash: expectedSpamHash,
              role: 'farmer',
              preferred_language: 'en',
              district: 'Punjab',
              district_ur: 'پنجاب',
              created_at: new Date().toISOString()
            });
            migrated = true;
          } else {
            if (spamFarmer.password_hash !== expectedSpamHash || spamFarmer.role !== 'farmer') {
              spamFarmer.password_hash = expectedSpamHash;
              spamFarmer.role = 'farmer';
              migrated = true;
            }
          }
        }
        if (migrated) this.save();
      } catch (err) {
        console.error('Database file corrupted, re-seeding:', err.message);
        this.state = createSeedState();
        this.save();
      }
    } else {
      this.state = createSeedState();
      this.save();
    }
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.warn('Database write skipped (read-only/ephemeral FS):', err.message);
    }
  }
}

const db = new Database();

module.exports = {
  db,
  uid,
  hashPassword
};
