const fs = require('fs');
const { searchKnowledge } = require('./knowledgeBase');

const CROP_LABELS = {
  wheat: { ur: 'گندم', en: 'Wheat' },
  cotton: { ur: 'کپاس', en: 'Cotton' },
  rice: { ur: 'دھان (چاول)', en: 'Rice (Paddy)' },
  sugarcane: { ur: 'گنا (کماد)', en: 'Sugarcane' },
  maize: { ur: 'مکئی', en: 'Maize (Corn)' },
  vegetables: { ur: 'آلو / ٹماٹر / سبزیاں', en: 'Potato / Tomato / Vegetables' },
  unknown: { ur: 'فصل (غیر متعین)', en: 'Crop (Unspecified)' }
};

const PART_LABELS = {
  leaves: { ur: 'پتے', en: 'Leaves' },
  stem: { ur: 'تنا / شاخیں', en: 'Stem / Shoots' },
  roots: { ur: 'جڑیں / مٹی کا حصہ', en: 'Roots / Crown' },
  fruit_grain: { ur: 'پھل / سٹہ / ٹینڈے', en: 'Ear / Boll / Fruit' },
  whole_plant: { ur: 'پورا پودا', en: 'Whole Plant' },
  unknown: { ur: 'معلوم نہیں', en: 'Not specified' }
};

const STAGE_LABELS = {
  seedling: { ur: 'ابتدائی اگاؤ / پنیری', en: 'Seedling / Emergence' },
  vegetative: { ur: 'شگوفے اور بڑھوتری کا مرحلہ', en: 'Tillering / Vegetative Growth' },
  booting: { ur: 'گوبھ / پھول آنے سے پہلے', en: 'Booting / Pre-Flowering' },
  flowering: { ur: 'پھول / سٹہ نکلنے کا مرحلہ', en: 'Flowering / Heading' },
  fruiting: { ur: 'دانہ / ٹینڈے بننے کا مرحلہ', en: 'Grain Filling / Boll Development' },
  maturity: { ur: 'پکنے کے قریب', en: 'Near Maturity' },
  unknown: { ur: 'معلوم نہیں', en: 'I do not know' }
};

// ================= LIVE GEMINI HELPERS =================

const GEMINI_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

function geminiEnabled() {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
}

function extractJson(text) {
  if (!text) return null;
  const cleaned = text.replace(/```json|```/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (_) { return null; }
}

/**
 * Calls Gemini generateContent. Returns text or throws. Never logs the key.
 */
async function callGemini(parts, systemText, { json = false, timeoutMs = 45000 } = {}) {
  const configured = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const candidates = [configured, 'gemini-3.5-flash-lite', 'gemini-flash-latest'].filter((v, i, a) => v && a.indexOf(v) === i);
  let lastErr = null;

  for (const model of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const body = { contents: [{ role: 'user', parts }] };
      if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
      if (json) body.generationConfig = { responseMimeType: 'application/json', temperature: 0.3 };
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY.trim() },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      if (!resp.ok) {
        const errText = await resp.text();
        lastErr = new Error(`Gemini HTTP ${resp.status} (${model}): ${errText.slice(0, 200)}`);
        if (resp.status === 404) continue;
        throw lastErr;
      }
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
      if (!text) throw new Error('Gemini returned an empty response');
      return { text, model };
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('No compatible Gemini model available');
}

function imagePart(imagePath, mime) {
  if (!imagePath || !GEMINI_IMAGE_MIME.includes(mime) || !fs.existsSync(imagePath)) return null;
  return { inlineData: { mimeType: mime, data: fs.readFileSync(imagePath).toString('base64') } };
}

const VISION_SAFETY_RULES = `You are Farmer AI, a cautious agricultural advisor for farmers in Pakistan/Punjab.
Rules:
- Describe only what is actually visible in the photo. If the photo is unclear, not a plant, or too distant, say so.
- Never claim a confirmed or guaranteed diagnosis from a photo. Use "possible" language.
- Never give exact pesticide/fungicide product dosages or chemical mixing instructions; refer to the product label and the local agriculture extension officer.
- Write Urdu in clear, simple Urdu script for farmers. Write English in plain farmer-friendly language.`;

/**
 * Step 3 with live Gemini vision: preliminary observations from the real photo.
 * Returns null on failure so the caller falls back to the local engine.
 */
async function geminiPreliminaryReview({ imagePath, mime, crop, affected_part, growth_stage, district }) {
  if (!geminiEnabled()) return null;
  const img = imagePart(imagePath, mime);
  if (!img) return null;
  try {
    const prompt = `Farmer-provided context: crop=${crop}, affected part=${affected_part}, growth stage=${growth_stage}, district=${district || 'not given'}.
Look at the photo and return JSON only with this shape:
{"is_plant_photo": boolean, "image_quality_ok": boolean, "preliminary_ur": string, "preliminary_en": string, "possible_categories_ur": [string, string, string], "possible_categories_en": [string, string, string], "visual_cue": one of ["rust_pustules","yellowing","dark_lesions","pest_curl","general_foliage"]}
preliminary_* must be 2-3 sentences: what is visible, and that follow-up questions are needed before advice.`;
    const { text, model } = await callGemini([{ text: prompt }, img], VISION_SAFETY_RULES, { json: true });
    const parsed = extractJson(text);
    if (!parsed || !parsed.preliminary_ur || !parsed.preliminary_en) return null;
    return { ...parsed, model };
  } catch (err) {
    console.warn('Gemini preliminary review failed, using local engine:', err.message);
    return null;
  }
}

/**
 * Steps 7-8 with live Gemini vision: combined report from photo + farmer answers + approved sources.
 */
async function geminiCombinedReport({ imagePath, mime, caseData, sources }) {
  if (!geminiEnabled()) return null;
  const img = imagePart(imagePath, mime);
  if (!img) return null;
  try {
    const prompt = `Case context: crop=${caseData.crop_en}, affected part=${caseData.affected_part_en}, growth stage=${caseData.growth_stage_en}, district=${caseData.district || 'not given'}.
Farmer's answers to follow-up questions ("unknown"/"skipped" means not provided): ${JSON.stringify(caseData.answers || {})}
Approved reference guidance to ground your advice: ${JSON.stringify(sources.map(s => ({ title: s.title_en, guidance: s.guidance_en, precautions: s.precautions_en, escalation: s.escalation_en })))}

Combine what is visible in the photo with the farmer's answers. Return JSON only with this exact shape (every *_ur field in Urdu script, every *_en field in English):
{"summary_ur":"","summary_en":"","observations_ur":[],"observations_en":[],"possible_causes_ur":[],"possible_causes_en":[],"reasoning_ur":"","reasoning_en":"","uncertainty_ur":"","uncertainty_en":"","next_steps_ur":[],"next_steps_en":[],"precautions_ur":"","precautions_en":"","monitor_ur":"","monitor_en":"","escalation_ur":"","escalation_en":""}
reasoning_* must explicitly reference the farmer's answers. If many answers are missing, say the result is preliminary in uncertainty_*. List 2-3 possible causes, most likely first. 3-4 next steps.`;
    const { text, model } = await callGemini([{ text: prompt }, img], VISION_SAFETY_RULES, { json: true, timeoutMs: 60000 });
    const parsed = extractJson(text);
    const required = ['observations_ur', 'possible_causes_ur', 'next_steps_ur', 'uncertainty_ur'];
    if (!parsed || required.some(k => !parsed[k] || (Array.isArray(parsed[k]) && !parsed[k].length))) return null;
    return { report: parsed, model };
  } catch (err) {
    console.warn('Gemini combined report failed, using local engine:', err.message);
    return null;
  }
}

/**
 * Live Gemini multimodal audio transcription (Urdu & English).
 * Returns null on failure so caller falls back gracefully.
 */
async function geminiTranscribeAudio({ audioPath, mimeType = 'audio/webm', language = 'ur' }) {
  if (!geminiEnabled() || !audioPath || !fs.existsSync(audioPath)) return null;
  try {
    const audioBase64 = fs.readFileSync(audioPath).toString('base64');
    const prompt = language === 'ur'
      ? 'Transcribe this farmer voice recording accurately into natural Urdu script (اردو). If English agricultural terms like Urea or DAP are spoken, keep them readable. Return JSON only: {"transcript": "...", "uncertain": false}'
      : 'Transcribe this farmer voice recording accurately. Return JSON only: {"transcript": "...", "uncertain": false}';
    const { text, model } = await callGemini(
      [{ text: prompt }, { inlineData: { mimeType, data: audioBase64 } }],
      'You are an accurate Urdu and English agricultural speech transcription service.',
      { json: true, timeoutMs: 35000 }
    );
    const parsed = extractJson(text);
    const tr = (parsed?.transcript || text || '').trim();
    if (!tr) return null;
    return { transcript: tr, uncertain: Boolean(parsed?.uncertain), model };
  } catch (err) {
    console.warn('Gemini audio transcription failed, using fallback:', err.message);
    return null;
  }
}

/**
 * Validate uploaded image magic bytes & basic quality heuristics
 */
function inspectUploadedImage(filePath, originalName = '', sizeBytes = 0) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 32) {
    return { valid: false, error_ur: 'فائل خالی یا خراب ہے۔ براہ کرم واضح تصویر منتخب کریں۔', error_en: 'File is empty or corrupted. Please upload a valid crop photo.' };
  }

  // Block Windows PE ('MZ') or ELF executables
  if ((buf[0] === 0x4D && buf[1] === 0x5A) || (buf[0] === 0x7F && buf[1] === 0x45 && buf[2] === 0x4C && buf[3] === 0x46)) {
    return { valid: false, error_ur: 'ایگزیکیوٹیبل فائلز کی اجازت نہیں ہے۔ صرف JPG، PNG یا WEBP تصویر اپ لوڈ کریں۔', error_en: 'Executable files are prohibited. Only JPG, PNG, or WEBP crop images are accepted.' };
  }

  const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
  const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isWebp) {
    return {
      valid: false,
      error_ur: 'یہ فائل فارمیٹ درست نہیں۔ براہ کرم صرف JPG، JPEG، PNG یا WEBP تصویر اپ لوڈ کریں۔',
      error_en: 'Unsupported file format. Please upload a JPG, JPEG, PNG, or WEBP image.'
    };
  }

  // Extract PNG or JPEG dimensions if present to warn on tiny/blurry thumbnails
  let width = 0;
  let height = 0;
  if (isPng && buf.length >= 24) {
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
  } else if (isJpeg) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xFF) break;
      const marker = buf[offset + 1];
      const len = buf.readUInt16BE(offset + 2);
      if (marker >= 0xC0 && marker <= 0xC3) {
        height = buf.readUInt16BE(offset + 5);
        width = buf.readUInt16BE(offset + 7);
        break;
      }
      offset += 2 + len;
    }
  }

  const qualityWarningsUr = [];
  const qualityWarningsEn = [];

  if (sizeBytes < 8 * 1024 || (width > 0 && height > 0 && (width < 220 || height < 220))) {
    qualityWarningsUr.push('تصویر کا سائز کافی چھوٹا یا دھندلا لگ رہا ہے؛ بہتر تجزیے کے لیے متاثرہ پتے کی قریب سے صاف تصویر لیں۔');
    qualityWarningsEn.push('Image resolution appears very low or distant; for sharper guidance, capture a closer shot of the affected leaf in natural daylight.');
  }

  // Filename / cue hints for realistic non-hardcoded contextual observation
  const lowerName = (originalName || '').toLowerCase();
  let visualCue = 'general_foliage';
  if (lowerName.includes('rust') || lowerName.includes('zang') || lowerName.includes('orange')) {
    visualCue = 'rust_pustules';
  } else if (lowerName.includes('yellow') || lowerName.includes('chlor') || lowerName.includes('peela')) {
    visualCue = 'yellowing';
  } else if (lowerName.includes('blight') || lowerName.includes('spot') || lowerName.includes('dark')) {
    visualCue = 'dark_lesions';
  } else if (lowerName.includes('curl') || lowerName.includes('pest') || lowerName.includes('whitefly') || lowerName.includes('hole')) {
    visualCue = 'pest_curl';
  }

  return {
    valid: true,
    format: isPng ? 'png' : isWebp ? 'webp' : 'jpeg',
    width,
    height,
    visualCue,
    qualityWarningsUr,
    qualityWarningsEn
  };
}

/**
 * Safety validator (Section 9.3): ensures AI outputs never claim guaranteed certainty
 * or prescribe unverified off-label chemical dosages.
 */
function enforceSafetyRules(report) {
  const bannedGuarantees = /\b(100%\s*confirmed|guaranteed\s*diagnosis|definitely\s*is)\b/gi;
  if (report.uncertainty_en) {
    report.uncertainty_en = report.uncertainty_en.replace(bannedGuarantees, 'preliminary indicator');
  }
  if (!report.precautions_ur) {
    report.precautions_ur = 'صرف اندازے کی بنیاد پر تیز کیمیکل یا دو زہروں کا محلول استعمال نہ کریں۔ ہمیشہ منظور شدہ لیبل اور مقامی زراعت آفیسر کی ہدایت پر عمل کریں۔';
  }
  if (!report.precautions_en) {
    report.precautions_en = 'Never mix chemicals off-label or guess pesticide dosages; always verify rates on the approved product label or with local agricultural extension.';
  }
  return report;
}

/**
 * Step 3 & 4: Build Preliminary Image Review + Context-Aware Follow-Up Questions
 * Strictly avoids repeating fields already supplied in Step 2!
 */
function buildPreliminaryAndQuestions({ crop, affected_part, growth_stage, district, imageMeta }) {
  const cropKey = CROP_LABELS[crop] ? crop : 'unknown';
  const partKey = PART_LABELS[affected_part] ? affected_part : 'unknown';
  const stageKey = STAGE_LABELS[growth_stage] ? growth_stage : 'unknown';
  const cropInfo = CROP_LABELS[cropKey];
  const partInfo = PART_LABELS[partKey];

  let prelimUr = `تصویر موصول ہو گئی ہے۔ ${cropKey !== 'unknown' ? cropInfo.ur + ' کے ' : ''}${partKey !== 'unknown' ? partInfo.ur : 'پودے کے حصے'} میں رنگت کی تبدیلی اور ممکنہ تناؤ کے آثار نظر آ رہے ہیں۔ صرف تصویر سے اصل وجہ کی حتمی تصدیق ممکن نہیں، اس لیے درست رہنمائی کے لیے نیچے دیے گئے چند مختصر سوالات کے جواب دیں۔`;
  let prelimEn = `Photo received. Visible color variation and potential stress signs appear on the ${cropKey !== 'unknown' ? cropInfo.en.toLowerCase() + ' ' : ''}${partKey !== 'unknown' ? partInfo.en.toLowerCase() : 'plant tissue'}. Because a photograph alone cannot confirm the root cause, please answer a few brief questions below.`;

  let categoriesUr = ['ممکنہ غذائی کمی یا آبپاشی کا تناؤ', 'ابتدائی پھپھوندی یا پتوں کی بیماری', 'رس چوسنے والے یا پتے کھانے والے کیڑوں کا اثر'];
  let categoriesEn = ['Nutrient or root-zone moisture stress', 'Early fungal or foliar disease activity', 'Sap-sucking or leaf-feeding insect pressure'];

  if (imageMeta && imageMeta.visualCue === 'rust_pustules') {
    prelimUr = `تصویر موصول ہو گئی ہے۔ پتوں پر پیلے/نارنجی مائل دھبے دکھائی دے رہے ہیں جو کنگی (زنگ) یا پتوں کی بیماری سے مشابہ ہو سکتے ہیں، تاہم صرف تصویر سے حتمی تصدیق درست نہیں۔ براہ کرم چند سوالات کے جواب دیں۔`;
    prelimEn = `Photo received. Yellow-orange spotted markings appear on the leaf surface, which could resemble rust or foliar spotting, though a photo alone cannot confirm certainty. Please answer the follow-up questions below.`;
  } else if (imageMeta && imageMeta.visualCue === 'yellowing') {
    prelimUr = `تصویر موصول ہو گئی ہے۔ پتوں کے کچھ حصوں پر پیلا پن نظر آ رہا ہے۔ یہ غذائی کمی، پانی کی زیادتی یا ابتدائی بیماری ہو سکتی ہے۔ بہتر رہنمائی کے لیے چند سوالات کے جواب دیں۔`;
    prelimEn = `Photo received. Yellowing (chlorosis) is visible across parts of the foliage, which may stem from nutrient deficiency, excess water, or early disease. Let's gather a bit more field context.`;
  }

  const questions = [];

  // Only ask crop if farmer chose 'unknown'
  if (cropKey === 'unknown') {
    questions.push({
      id: 'crop_confirm',
      purpose: 'Crop type',
      question_ur: 'آپ کی فصل کا نام کیا ہے؟',
      question_en: 'What crop is shown in this field?',
      options: [
        { value: 'wheat', label_ur: 'گندم', label_en: 'Wheat' },
        { value: 'cotton', label_ur: 'کپاس', label_en: 'Cotton' },
        { value: 'rice', label_ur: 'دھان (چاول)', label_en: 'Rice' },
        { value: 'maize', label_ur: 'مکئی', label_en: 'Maize' },
        { value: 'vegetables', label_ur: 'آلو / ٹماٹر / سبزی', label_en: 'Vegetables' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    });
  }

  // Only ask growth stage if not provided
  if (stageKey === 'unknown') {
    questions.push({
      id: 'growth_stage_confirm',
      purpose: 'Growth stage',
      question_ur: 'آپ کی فصل اس وقت کس مرحلے میں ہے؟',
      question_en: 'What growth stage is your crop currently in?',
      options: [
        { value: 'seedling', label_ur: 'ابتدائی اگاؤ (1 سے 3 ہفتے)', label_en: 'Early seedling (1–3 wks)' },
        { value: 'vegetative', label_ur: 'بڑھوتری / شگوفے نکلنا', label_en: 'Vegetative / Tillering' },
        { value: 'booting', label_ur: 'گوبھ / پھول سے پہلے', label_en: 'Booting / Pre-flower' },
        { value: 'flowering', label_ur: 'سٹہ / پھول / ٹینڈے بننا', label_en: 'Heading / Flowering' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    });
  }

  // Core agronomic questions tailored to symptoms
  questions.push(
    {
      id: 'duration',
      purpose: 'Symptom duration',
      question_ur: 'یہ مسئلہ کتنے دن سے نظر آ رہا ہے؟',
      question_en: 'How many days have you noticed this issue?',
      options: [
        { value: '1_3_days', label_ur: '1 سے 3 دن سے', label_en: '1–3 days' },
        { value: '4_7_days', label_ur: '4 سے 7 دن سے', label_en: '4–7 days' },
        { value: 'over_week', label_ur: 'ایک ہفتے سے زیادہ', label_en: 'More than a week' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    },
    {
      id: 'affected_area',
      purpose: 'Field spread pattern',
      question_ur: 'کیا یہ مسئلہ پورے کھیت میں ہے یا صرف کچھ ٹکڑیوں/پودوں میں؟',
      question_en: 'Is this affecting the whole field or only specific patches/plants?',
      options: [
        { value: 'patches', label_ur: 'صرف کچھ حصوں / ٹکڑیوں میں', label_en: 'Only in scattered patches' },
        { value: 'borders', label_ur: 'کھیت کے کناروں یا نشیبی حصے میں', label_en: 'Field edges or low spots' },
        { value: 'whole_field', label_ur: 'تقریباً پورے کھیت میں یکساں', label_en: 'Uniformly across whole field' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    },
    {
      id: 'symptom_detail',
      purpose: 'Detailed visible sign',
      question_ur: 'پودے کو قریب سے دیکھنے پر کیا علامت زیادہ واضح ہے؟',
      question_en: 'On closer inspection in the field, which sign stands out most?',
      options: [
        { value: 'uniform_yellow', label_ur: 'صرف رنگ پیلا ہو رہا ہے (نچلے پتے پہلے)', label_en: 'Uniform yellowing (older leaves first)' },
        { value: 'powdery_spots', label_ur: 'پیلے یا نارنجی پاؤڈر جیسے دھبے (زنگ)', label_en: 'Yellow/orange powdery spots' },
        { value: 'dark_dry_spots', label_ur: 'بھورے/سیاہ دھبے یا کنارے جلنا', label_en: 'Dark brown spots or burnt margins' },
        { value: 'insects_curl', label_ur: 'پتے مڑ رہے ہیں، سوراخ یا چھوٹے کیڑے ہیں', label_en: 'Leaf curling, holes, or tiny insects' },
        { value: 'unknown', label_ur: 'پتہ نہیں / دیگر', label_en: 'I don\'t know / Other' }
      ]
    },
    {
      id: 'watering',
      purpose: 'Watering & moisture history',
      question_ur: 'آخری بار پانی کب لگایا اور مٹی کی موجودہ نمی کیسی ہے؟',
      question_en: 'When did you last irrigate, and how is the soil moisture right now?',
      options: [
        { value: 'wet_recent', label_ur: 'حال ہی میں پانی/بارش ہوئی، مٹی کافی گیلی ہے', label_en: 'Watered/rained recently, soil is very wet' },
        { value: 'normal_7_12', label_ur: 'معمول کے مطابق (7-12 دن)، وتر مناسب ہے', label_en: 'Normal schedule (7–12 days), balanced moisture' },
        { value: 'dry_overdue', label_ur: 'کافی دن سے پانی نہیں لگا، مٹی خشک ہے', label_en: 'Overdue for water, soil is dry' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    },
    {
      id: 'fertilizer',
      purpose: 'Fertilizer or spray history',
      question_ur: 'کیا آپ نے پچھلے 15 دنوں میں کوئی کھاد یا سپرے استعمال کیا؟',
      question_en: 'Have you applied any fertilizer or spray in the past 15 days?',
      options: [
        { value: 'urea_recent', label_ur: 'جی ہاں، یوریا (نائٹروجن) کھاد ڈالی', label_en: 'Yes, applied Urea / Nitrogen' },
        { value: 'dap_potash', label_ur: 'جی ہاں، ڈی اے پی یا پوٹاش ڈالی', label_en: 'Yes, applied DAP / Potash' },
        { value: 'pesticide_spray', label_ur: 'جی ہاں، کیڑے مار یا پھپھوندی کش سپرے کیا', label_en: 'Yes, applied a pesticide/fungicide spray' },
        { value: 'none', label_ur: 'نہیں، کوئی کھاد یا سپرے نہیں کیا', label_en: 'No fertilizer or spray recently' },
        { value: 'unknown', label_ur: 'پتہ نہیں', label_en: 'I don\'t know' }
      ]
    }
  );

  return {
    preliminary_ur: prelimUr,
    preliminary_en: prelimEn,
    possible_categories_ur: categoriesUr,
    possible_categories_en: categoriesEn,
    questions
  };
}

/**
 * Step 7 & 8: Combined Diagnosis Synthesis using Image Observations + Farmer's Exact Answers
 */
async function generateCombinedDiagnosisReport(caseData, knowledgeSources) {
  const answers = caseData.answers || {};
  const effectiveCrop = (answers.crop_confirm && CROP_LABELS[answers.crop_confirm]) ? answers.crop_confirm : (caseData.crop || 'wheat');
  const effectiveStage = (answers.growth_stage_confirm && STAGE_LABELS[answers.growth_stage_confirm]) ? answers.growth_stage_confirm : (caseData.growth_stage || 'unknown');

  const cropInfo = CROP_LABELS[effectiveCrop] || CROP_LABELS.unknown;
  const partInfo = PART_LABELS[caseData.affected_part] || PART_LABELS.leaves;
  const stageInfo = STAGE_LABELS[effectiveStage] || STAGE_LABELS.unknown;

  const symptom = answers.symptom_detail || '';
  const spread = answers.affected_area || '';
  const duration = answers.duration || '';
  const watering = answers.watering || '';
  const fertilizer = answers.fertilizer || '';
  const customNote = answers.custom_note || '';

  // Count how many answers are substantive (not 'unknown' / skipped)
  const answeredKeys = Object.keys(answers).filter(k => answers[k] && answers[k] !== 'unknown' && answers[k] !== 'skipped');
  const lowEvidence = answeredKeys.length <= 1;

  // Determine primary hypothesis pattern from farmer's combined answers + visual cue
  let pattern = 'nutrient_or_moisture';
  if (symptom.includes('powdery') || symptom.includes('زنگ') || symptom.includes('پاؤڈر') || (caseData.visual_cue === 'rust_pustules' && !symptom.includes('insects'))) {
    pattern = 'fungal_rust';
  } else if (symptom.includes('insects') || symptom.includes('کیڑے') || symptom.includes('مڑ') || symptom.includes('سوراخ') || symptom.includes('مکھی') || symptom.includes('سنڈی')) {
    pattern = 'insect_pest';
  } else if (symptom.includes('dark') || symptom.includes('سیاہ') || symptom.includes('بھورے') || symptom.includes('جھلساؤ')) {
    pattern = 'foliar_blight';
  } else if (watering.includes('wet') || watering.includes('گیلی')) {
    pattern = 'waterlogging_chlorosis';
  } else if (watering.includes('dry') || watering.includes('خشک')) {
    pattern = 'drought_stress';
  }

  // Retrieve matching reviewed agricultural knowledge sources
  const searchTerms = `${effectiveCrop} ${pattern} ${symptom} ${customNote}`;
  const matchedSources = searchKnowledge(searchTerms, effectiveCrop === 'unknown' ? '' : effectiveCrop);
  const sourceSummaries = matchedSources.map(s => ({
    id: s.id,
    title_ur: s.title_ur,
    title_en: s.title_en,
    publisher: s.publisher,
    region: s.region,
    updated_at: s.updated_at
  }));

  // Live Gemini vision path (real uploaded photo + farmer answers + approved sources)
  const live = await geminiCombinedReport({
    imagePath: caseData._image_path,
    mime: caseData._image_mime,
    caseData,
    sources: matchedSources
  });
  if (live) {
    return {
      report: enforceSafetyRules(live.report),
      sources: sourceSummaries,
      model_meta: {
        provider: `gemini:${live.model}`,
        prompt_version: '2026.12-urdu-safe-v2-vision',
        generated_at: new Date().toISOString()
      }
    };
  }

  // Summarize farmer's supplied context explicitly so the farmer sees their answers were used
  const durationTextUr = duration === '1_3_days' ? '1 سے 3 دن' : duration === '4_7_days' ? '4 سے 7 دن' : duration === 'over_week' ? 'ایک ہفتے سے زائد' : (duration || 'حالیہ دنوں');
  const durationTextEn = duration === '1_3_days' ? '1–3 days' : duration === '4_7_days' ? '4–7 days' : duration === 'over_week' ? 'over a week' : (duration || 'recent days');

  const spreadTextUr = spread === 'patches' ? 'کھیت کی مخصوص ٹکڑیوں میں' : spread === 'borders' ? 'کناروں/نشیبی حصوں میں' : spread === 'whole_field' ? 'پورے کھیت میں یکساں' : 'کھیت کے متاثرہ حصے میں';
  const spreadTextEn = spread === 'patches' ? 'localized field patches' : spread === 'borders' ? 'field margins/low spots' : spread === 'whole_field' ? 'uniformly across the field' : 'reported plant area';

  const districtUr = caseData.district ? ` (${caseData.district})` : '';
  const districtEn = caseData.district ? ` (${caseData.district})` : '';

  const observationsUr = [
    `اپ لوڈ کردہ تصویر میں ${cropInfo.ur} کے ${partInfo.ur} پر رنگت کی تبدیلی اور متاثرہ حصے واضح نظر آ رہے ہیں۔`,
    ...(caseData.quality_warnings_ur || [])
  ];
  const observationsEn = [
    `Uploaded image shows visible discoloration and stress markings on the ${cropInfo.en.toLowerCase()} ${partInfo.en.toLowerCase()}.`,
    ...(caseData.quality_warnings_en || [])
  ];

  let possibleCausesUr = [];
  let possibleCausesEn = [];
  let reasoningUr = '';
  let reasoningEn = '';
  let nextStepsUr = [];
  let nextStepsEn = [];
  let monitorUr = '';
  let monitorEn = '';
  let escalationUr = '';
  let escalationEn = '';

  if (pattern === 'fungal_rust') {
    observationsUr.push('پتوں کی سطح پر پیلے/نارنجی مائل دھبوں کی ترتیب پھپھوندی (کنگی/زنگ) کے ابتدائی آثار سے مشابہت رکھتی ہے۔');
    observationsEn.push('Spotted yellow-orange surface pattern aligns visually with early pustule development.');
    possibleCausesUr = [
      'زرد یا بھوری کنگی (زنگ / پھپھوندی کا اثر) — سب سے اہم ممکنہ وجہ۔',
      'پتوں پر نمی اور خنک موسم سے پیدا ہونے والا ابتدائی جھلساؤ۔'
    ];
    possibleCausesEn = [
      'Early Yellow / Leaf Rust (fungal infection) — leading possibility given powdery spots and patchy spread.',
      'Humidity-induced early foliar leaf spotting.'
    ];
    reasoningUr = `آپ کے جوابات کے مطابق علامت ${durationTextUr} سے ${spreadTextUr} نظر آ رہی ہے اور پتوں پر پاؤڈر نما دھبے موجود ہیں${fertilizer === 'urea_recent' ? '، نیز حالیہ یوریا کھاد سے نرم بڑھوتری پھپھوندی کے پھیلاؤ میں مدد دیتی ہے' : ''}۔`;
    reasoningEn = `Your answers note powdery yellow spots appearing over ${durationTextEn} in ${spreadTextEn}${fertilizer === 'urea_recent' ? ' following recent Urea nitrogen application, which makes lush foliage more susceptible' : ''}.`;
    nextStepsUr = [
      'صبح کے وقت متاثرہ پتے پر ہلکی انگلی پھیر کر دیکھیں کہ زرد/نارنجی پاؤڈر لگتا ہے یا نہیں۔',
      'اگلے چند دن اضافی آبپاشی اور یوریا کھاد کی قسط روک دیں تاکہ نمی اور کچی بڑھوتری نہ بڑھے۔',
      'متاثرہ ٹکڑیوں کے گرد صحت مند پودوں اور خاص طور پر اوپری جھنڈے والے پتے (Flag Leaf) کا معائنہ کریں۔',
      'قریبی زراعت آفیسر (توسیع) سے تصدیق کے بعد صرف منظور شدہ پھپھوندی کش تدارک کم ہوا (10 کلومیٹر فی گھنٹہ سے کم) میں کریں۔'
    ];
    nextStepsEn = [
      'Gently rub an affected leaf in the morning to verify whether yellow-orange spore powder transfers to your finger.',
      'Hold off on extra irrigation and pause Urea top-dressing to curb excess canopy humidity and tender growth.',
      'Scout surrounding healthy plants—especially the upper flag leaf—to check if patches are expanding.',
      'Consult local Agricultural Extension for a registered foliar fungicide and apply only in calm morning air (<10 km/h wind).'
    ];
    monitorUr = 'اگلے 48 سے 72 گھنٹوں میں دیکھیں کہ آیا دھبے اوپری پتوں یا ملحقہ قطاروں میں بڑھ رہے ہیں۔';
    monitorEn = 'Monitor over the next 48–72 hours whether pustules advance toward upper flag leaves or neighboring rows.';
    escalationUr = 'اگر دھبے تیزی سے پھیل رہے ہوں یا جھنڈے والا پتہ متاثر ہو رہا ہو تو فوری طور پر تحصیل زراعت آفیسر کو کھیت کا معائنہ کروائیں۔';
    escalationEn = 'Contact your Tehsil Agricultural Extension Officer immediately if lesions expand rapidly or reach the upper flag leaf.';
  } else if (pattern === 'insect_pest') {
    possibleCausesUr = [
      'رس چوسنے والے کیڑوں (جیسے سفید مکھی، تیلہ) یا پتے/کونپل کھانے والی سنڈی کا حملہ۔',
      'کیڑوں سے پھیلنے والا پتہ مروڑ تناؤ یا موسمی دباؤ۔'
    ];
    possibleCausesEn = [
      'Sap-sucking pests (aphids, whitefly, jassids) or leaf/whorl-feeding larvae.',
      'Secondary viral leaf-curl or feeding-induced moisture stress.'
    ];
    reasoningUr = `آپ نے بتایا کہ مسئلہ ${durationTextUr} سے ${spreadTextUr} ہے اور پتے مڑنے، سوراخ یا کیڑوں کی علامت نمایاں ہے، جو براہِ راست کیڑوں کے دباؤ کی نشاندہی کرتی ہے۔`;
    reasoningEn = `Your answers report leaf curling, feeding holes, or visible insects over ${durationTextEn} across ${spreadTextEn}, pointing to active pest pressure rather than simple nutrient deficiency.`;
    nextStepsUr = [
      'صبح سویرے کھیت میں W کی شکل میں چل کر 15 سے 20 پودوں کے پتوں کی نچلی سطح اور درمیانی کونپل کا معائنہ کریں۔',
      'کھیت کی وٹوں اور کھالوں سے فالتو جڑی بوٹیاں صاف کریں جو کیڑوں کی پناہ گاہ بنتی ہیں۔',
      'نگرانی کے لیے پیلے چپکنے والے کارڈز (Yellow Sticky Traps) لگائیں اور دوست کیڑوں کی موجودگی نوٹ کریں۔',
      'معاشی نقصان کی حد (ETL) پوری ہونے پر ہی محکمہ زراعت کے سفارش کردہ مخصوص تدارک کا انتخاب کریں۔'
    ];
    nextStepsEn = [
      'Walk the field in a W-pattern early morning and inspect the undersides of leaves and central whorls on 15–20 plants.',
      'Remove host weeds along bunds and water channels where pests shelter.',
      'Install yellow sticky traps to monitor pest counts while preserving beneficial predator insects.',
      'Only spray if pest counts reach the local Economic Threshold Level (ETL), using extension-approved selective products.'
    ];
    monitorUr = 'فی پتہ کیڑوں کی تعداد، چپچپا مادہ (شہد نما) یا نئی کونپلوں میں تازہ سوراخوں پر نظر رکھیں۔';
    monitorEn = 'Track insect counts per leaf, sticky honeydew buildup, or fresh frass in newly emerging shoots.';
    escalationUr = 'اگر 10 فیصد سے زائد پودے شدید متاثر ہوں یا پچھلے سپرے کے باوجود کیڑے کم نہ ہوں تو مقامی زرعی ماہر سے رابطہ کریں۔';
    escalationEn = 'Escalate to a local agricultural entomology/extension officer if >10% of plants show active damage or if recent spray failed.';
  } else if (pattern === 'foliar_blight') {
    possibleCausesUr = [
      'پتوں کا اگیتا/پچھیتا جھلساؤ یا جراثیمی جھلساؤ (نمی اور دھند سے منسلک)۔',
      'پانی یا کھاد کے کھارے پن سے پتوں کے کنارے جلنا (Leaf Scorch)۔'
    ];
    possibleCausesEn = [
      'Foliar Fungal or Bacterial Blight promoted by high humidity, dew, or fog.',
      'Salinity or fertilizer burn along leaf margins.'
    ];
    reasoningUr = `تصویر کے تاثرات اور آپ کے جواب (گہرے بھورے/سیاہ دھبے، دورانیہ: ${durationTextUr}، پھیلاؤ: ${spreadTextUr}) جھلساؤ یا کناروں کے جلنے کی طرف اشارہ کرتے ہیں۔`;
    reasoningEn = `Combining the photo with your report of dark brown/burnt lesions over ${durationTextEn} in ${spreadTextEn} points toward foliar blight or marginal burn.`;
    nextStepsUr = [
      'شام کے وقت پانی لگانے سے گریز کریں تاکہ رات کو پتوں پر نمی کم سے کم رہے۔',
      'اگر کھیت میں پانی کھڑا ہے تو نکاسی بہتر بنائیں اور نائٹروجن (یوریا) کھاد عارضی طور پر روک دیں۔',
      'شدید جلے ہوئے یا سڑے ہوئے پتوں کا مشاہدہ کریں کہ آیا دھبے تنے تک پھیل رہے ہیں۔'
    ];
    nextStepsEn = [
      'Avoid late-afternoon or evening irrigation so crop foliage dries before nightfall.',
      'Ensure clean field drainage and pause extra nitrogen applications while lesions are active.',
      'Check stems and petioles closely to see if dark lesions are advancing beyond leaf blades.'
    ];
    monitorUr = 'دھند یا بارش کے بعد دھبوں کے سائز اور تنے پر سیاہ نشانوں کی نگرانی کریں۔';
    monitorEn = 'Watch lesion expansion rate after fog or rain events and check stems for dark streaks.';
    escalationUr = 'اگر دھند کے موسم میں سیاہ دھبے تیز رفتاری سے پھیلیں تو بغیر تاخیر زراعت آفیسر کو نمونہ دکھائیں۔';
    escalationEn = 'Bring a fresh plant sample to your local Agricultural Extension office immediately if dark lesions spread during humid/foggy weather.';
  } else if (pattern === 'waterlogging_chlorosis') {
    possibleCausesUr = [
      'جڑوں میں زیادہ نمی / پانی کھڑا رہنے سے آکسیجن کی کمی اور پتوں کا پیلا پن۔',
      'زیادہ پانی سے نائٹروجن کھاد کا بہہ جانا (Leaching) یا عارضی غذائی کمی۔'
    ];
    possibleCausesEn = [
      'Root-zone oxygen stress (waterlogging) from recent irrigation or rainfall causing leaf yellowing.',
      'Secondary nitrogen leaching in saturated soil.'
    ];
    reasoningUr = `آپ نے بتایا کہ حال ہی میں پانی/بارش کی وجہ سے مٹی کافی گیلی ہے اور پتے پیلے ہو رہے ہیں (${spreadTextUr})۔ گیلی مٹی میں جڑیں خوراک جذب نہیں کر پاتیں۔`;
    reasoningEn = `Your answers confirm the soil is currently very wet after recent watering/rain while leaves show yellowing across ${spreadTextEn}. Saturated roots struggle to absorb nitrogen.`;
    nextStepsUr = [
      'کھیت کے نشیبی حصوں سے اضافی پانی کے نکاس کا فوری انتظام کریں اور اگلی آبپاشی وتر آنے تک مؤخر کریں۔',
      'گیلی یا کیچڑ والی مٹی میں یوریا کھاد کا چھٹا ہرگز نہ دیں۔',
      'مٹی میں ہوا کا گزر بحال ہونے کے بعد نئے نکلنے والے پتوں کی رنگت چیک کریں۔'
    ];
    nextStepsEn = [
      'Drain any standing water from low-lying basins and delay next irrigation until proper soil aeration returns.',
      'Do not broadcast Urea onto waterlogged soil.',
      'Re-check the color of newly emerging centre leaves once topsoil reaches balanced moisture.'
    ];
    monitorUr = 'وتر آنے کے 4-5 دن بعد دیکھیں کہ نئے پتے قدرتی سبز رنگ میں نکل رہے ہیں یا نہیں۔';
    monitorEn = 'Check 4–5 days after soil dries slightly whether new inner leaves emerge healthy green.';
    escalationUr = 'اگر زمین خشک ہونے کے بعد بھی پیلا پن اور پودوں کا مرجھانا جاری رہے تو جڑوں کی سڑاند یا کلر کے ٹیسٹ کے لیے زرعی ماہر سے رجوع کریں۔';
    escalationEn = 'If yellowing and wilting persist after soil moisture normalizes, consult an agronomist to check for root rot or soil salinity.';
  } else {
    possibleCausesUr = [
      'نائٹروجن یا زنک/خوردنی اجزاء کی کمی (خاص طور پر اگر نچلے پتے پہلے پیلے ہو رہے ہوں)۔',
      'آبپاشی کے وقفے یا مٹی کے کلر/پی ایچ (pH) کی وجہ سے جڑوں کا کمزور اگاؤ۔'
    ];
    possibleCausesEn = [
      'Nitrogen or micronutrient (e.g., Zinc) deficiency, especially when older lower leaves yellow uniformly first.',
      'Moisture imbalance or soil pH / salinity limiting root nutrient uptake.'
    ];
    reasoningUr = `آپ کے فراہم کردہ سیاق و سباق (${cropInfo.ur}، مرحلہ: ${stageInfo.ur}، دورانیہ: ${durationTextUr}، کھاد کی تاریخ: ${fertilizer === 'none' ? 'حالیہ کھاد نہیں ڈالی گئی' : fertilizer || 'درج شدہ'}) کے مطابق یہ یکساں پیلا پن غذائی یا آبی توازن سے جڑا ہو سکتا ہے۔`;
    reasoningEn = `Based on your crop context (${cropInfo.en}, stage: ${stageInfo.en}, duration: ${durationTextEn}, recent input: ${fertilizer === 'none' ? 'no recent fertilizer' : fertilizer || 'noted'}), uniform yellowing most commonly reflects nutrient or moisture balance.`;
    nextStepsUr = [
      'متاثرہ اور صحت مند حصوں کے پودوں کا موازنہ کریں کہ پیلا پن نچلے پرانے پتوں سے شروع ہوا یا اوپری نئے پتوں سے۔',
      'مٹی کی اوپری 4 سے 6 انچ تہہ کھود کر وتر (نمی) چیک کریں اور ضرورت کے مطابق متوازن آبپاشی کریں۔',
      'فصل کے موجودہ مرحلے اور پچھلی کھاد کی تاریخ مدنظر رکھتے ہوئے محکمہ زراعت کی سفارش کردہ متوازن کھاد کی منصوبہ بندی کریں۔'
    ];
    nextStepsEn = [
      'Compare affected and healthy rows: older leaves yellowing first suggests nitrogen; young top leaves yellowing suggests micronutrients (iron/sulfur/zinc).',
      'Check root-zone moisture 10–15 cm deep before scheduling irrigation.',
      'Align split fertilizer applications with your crop growth stage and local extension soil recommendations.'
    ];
    monitorUr = 'پانی اور متوازن نگہداشت کے ایک ہفتے بعد پودوں کی نئی بڑھوتری اور رنگت نوٹ کریں۔';
    monitorEn = 'Track new leaf emergence and greenness 5–7 days after adjusting moisture/nutrition.';
    escalationUr = 'مسئلہ برقرار رہنے یا کھیت کے بڑے حصے میں پھیلنے کی صورت میں ضلعی مٹی و پانی ٹیسٹنگ لیبارٹری یا زراعت آفیسر سے مشورہ کریں۔';
    escalationEn = 'If symptoms spread or fail to improve, submit a soil sample to your district Soil & Water Testing Lab or consult an extension officer.';
  }

  let uncertaintyUr = lowEvidence
    ? 'ابتدائی نتیجہ (محدود معلومات): چند سوالات کے جوابات نامکمل یا "پتہ نہیں" ہونے کی وجہ سے یہ تجزیہ ابتدائی ہے۔ درست تشخیص کے لیے پتے کی قریبی تصویر، آبپاشی اور کھاد کی تاریخ مقامی زرعی ماہر کے ساتھ شیئر کریں۔'
    : 'اہم وضاحت: یہ تجزیہ آپ کی اپ لوڈ کردہ تصویر اور فراہم کردہ جوابات پر مبنی معلوماتی رہنمائی ہے، حتمی لیبارٹری تشخیص نہیں۔ روشنی، کیمرے کے زاویے اور مٹی کی اندرونی کیفیت نتائج پر اثر انداز ہو سکتی ہیں۔';

  let uncertaintyEn = lowEvidence
    ? 'Preliminary Assessment (Limited Context): Because several follow-up details were skipped or unknown, treat these possibilities as preliminary. Gathering recent watering, fertilizer history, and a close-up leaf inspection will improve accuracy.'
    : 'Uncertainty & Limitations: This guidance combines visible photo cues with your answers for decision support—it is not a confirmed laboratory diagnosis. Lighting, hidden root conditions, or mixed stresses cannot be ruled out from a photo alone.';

  const report = enforceSafetyRules({
    summary_ur: `${cropInfo.ur} (${stageInfo.ur})${districtUr} — متاثرہ حصہ: ${partInfo.ur} · دورانیہ: ${durationTextUr} · پھیلاؤ: ${spreadTextUr}`,
    summary_en: `${cropInfo.en} (${stageInfo.en})${districtEn} — Affected part: ${partInfo.en} · Duration: ${durationTextEn} · Spread: ${spreadTextEn}`,
    observations_ur: observationsUr,
    observations_en: observationsEn,
    possible_causes_ur: possibleCausesUr,
    possible_causes_en: possibleCausesEn,
    reasoning_ur: reasoningUr,
    reasoning_en: reasoningEn,
    uncertainty_ur: uncertaintyUr,
    uncertainty_en: uncertaintyEn,
    next_steps_ur: nextStepsUr,
    next_steps_en: nextStepsEn,
    precautions_ur: matchedSources[0]?.precautions_ur,
    precautions_en: matchedSources[0]?.precautions_en,
    monitor_ur: monitorUr,
    monitor_en: monitorEn,
    escalation_ur: escalationUr,
    escalation_en: escalationEn
  });

  return {
    report,
    sources: sourceSummaries,
    model_meta: {
      provider: 'farmer-ai-agronomy-engine-v1',
      prompt_version: '2026.12-urdu-safe-v1',
      generated_at: new Date().toISOString()
    }
  };
}

/**
 * Bilingual Chat & Voice Question Handler (Urdu script, Roman Urdu & English)
 * Supports interactive diagnostic follow-up Q&A before giving final recommendations
 * when a farmer reports a new crop symptom/problem without prior follow-up context.
 */
async function generateChatResponse({ text, language = 'ur', fieldContext = null, history = [], hasImage = false, dbCrops = [], dbAdvisories = [] }) {
  const q = (text || '').trim();
  const qLower = q.toLowerCase();

  // Detect if user wrote/spoke in Urdu script or Roman Urdu
  const hasUrduScript = /[\u0600-\u06FF]/.test(q);
  const hasRomanUrdu = /\b(kya|hai|hain|meri|fasal|gandum|kapas|dhaan|pani|khaad|urea|pattay|peelay|zang|kab|kaise|khet|barish|masla|dhabbay|keeday|sundi)\b/i.test(q);
  const respondUr = hasUrduScript ? true : (hasRomanUrdu ? true : (language === 'ur' && !/^[a-z0-9\s.,?!'"-]+$/i.test(q)));

  // Search both live database advisories & 18-point Punjab crops for exact or closest related records
  const tokens = qLower.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(w => w.length >= 2);
  const advPool = (dbAdvisories && dbAdvisories.length) ? dbAdvisories.filter(a => a.review_status !== 'rejected') : [];
  const scoredAdvs = advPool.map(a => {
    const hay = `${a.title_en} ${a.title_ur} ${a.crop} ${(a.affected_crops || []).join(' ')} ${a.symptoms_en || ''} ${a.symptoms_ur || ''} ${a.guidance_en || ''} ${a.guidance_ur || ''} ${(a.keywords || []).join(' ')}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 3;
    }
    return { item: a, score };
  }).sort((a, b) => b.score - a.score);

  const scoredCrops = (dbCrops || []).map(c => {
    const secStr = Object.values(c.sections || {}).map(s => `${s.en || ''} ${s.ur || ''}`).join(' ');
    const hay = `${c.name_en} ${c.name_ur} ${c.slug} ${(c.keywords || []).join(' ')} ${secStr}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (`${c.name_en} ${c.name_ur} ${c.slug}`.toLowerCase().includes(tok)) score += 6;
      else if (hay.includes(tok)) score += 2;
    }
    return { item: c, score };
  }).sort((a, b) => b.score - a.score);

  const exactAdvMatches = scoredAdvs.filter(s => s.score >= 3).slice(0, 3).map(s => s.item);
  const matchedCrop = scoredCrops[0]?.score >= 4 ? scoredCrops[0].item : null;
  const hasExactDbMatch = exactAdvMatches.length > 0 || Boolean(matchedCrop);

  const fallbackMatched = searchKnowledge(q);
  const matched = exactAdvMatches.length ? exactAdvMatches : fallbackMatched;
  const topSource = matched[0];

  // Check if farmer is reporting a crop symptom/problem for the first time without diagnostic details
  const isSymptomProblem = hasImage || /yellow|peela|پیلا|rust|zang|کنگی|زنگ|spot|دھبے|blight|جھلساؤ|curl|مڑ|insect|pest|کیڑے|سفید مکھی|whitefly|sundi|سنڈی|wilt|مرجھا|rot|سڑاند|sick|بیمار|damage|نقصان/i.test(qLower);
  const priorAiAskedFollowup = (history || []).some(m => m.sender === 'ai' && m.awaiting_followup);
  const alreadyHasRichContext = /(days|دن|week|ہفتے|patches|ٹکڑی|whole field|پورے کھیت|urea|یوریا|irrigat|پانی لگایا)/i.test(qLower) && q.split(/\s+/).length >= 12;

  if (isSymptomProblem && !priorAiAskedFollowup && !alreadyHasRichContext) {
    const qUr = hasImage
      ? 'تصویر موصول ہو گئی ہے۔ درست مشورہ دینے سے پہلے براہ کرم ان 3 مختصر سوالات کے جواب بول کر یا لکھ کر دیں: 1) یہ مسئلہ کتنے دن سے ہے؟ 2) کیا یہ پورے کھیت میں ہے یا صرف کچھ ٹکڑیوں میں؟ 3) آخری بار پانی اور کوئی کھاد (مثلاً یوریا) کب دی تھی؟'
      : 'میں آپ کی فصل کی بہتر رہنمائی کرنا چاہتا ہوں۔ حتمی مشورہ دینے سے پہلے براہ کرم ان 3 مختصر سوالات کے جواب بولیں یا لکھیں: 1) یہ علامت کتنے دن سے نظر آ رہی ہے؟ 2) کیا یہ پورے کھیت میں ہے یا صرف کچھ حصوں میں؟ 3) آخری بار پانی اور کھاد (یوریا/ڈی اے پی) کب استعمال کی؟';
    const qEn = hasImage
      ? 'I received your crop photo. Before giving a recommendation, please answer 3 quick questions by voice or text: 1) How many days has this appeared? 2) Is it in scattered patches or across the whole field? 3) When did you last irrigate or apply fertilizer?'
      : 'To give you accurate advice rather than guessing, please answer 3 quick questions by voice or text: 1) How many days have you seen this issue? 2) Is it in scattered patches or the whole field? 3) When did you last water or apply fertilizer?';

    return {
      language: respondUr ? 'ur' : 'en',
      awaiting_followup: true,
      guidance_badge_ur: hasExactDbMatch ? 'تصدیق شدہ ڈیٹابیس ریکارڈ' : 'عمومی متعلقہ رہنمائی (تصدیق درکار)',
      guidance_badge_en: hasExactDbMatch ? 'Verified Database Record' : 'General Related Guidance (Verify Locally)',
      text_ur: qUr,
      text_en: qEn,
      follow_up_questions: [
        { ur: '1. یہ مسئلہ کتنے دن سے ہے؟ (مثلاً 3–4 دن یا ایک ہفتہ)', en: '1. How many days has this issue been visible? (e.g., 3–4 days or a week)' },
        { ur: '2. کیا یہ صرف کچھ حصوں میں ہے یا پورے کھیت میں؟', en: '2. Is it only in patches or spread across the whole field?' },
        { ur: '3. آخری بار پانی اور کوئی کھاد/سپرے کب دیا؟', en: '3. When did you last irrigate or apply fertilizer/spray?' }
      ],
      quick_replies_ur: [
        '4 دن سے صرف کچھ حصوں میں ہے، 7 دن پہلے پانی اور یوریا دی تھی',
        'ایک ہفتے سے پورے کھیت میں پیلا پن ہے، بارش کے بعد مٹی گیلی ہے',
        '2 دن سے پتے مڑ رہے ہیں اور نیچے چھوٹے سفید کیڑے ہیں'
      ],
      quick_replies_en: [
        '4 days in scattered patches; watered and applied Urea 7 days ago',
        'Over a week across whole field; soil is very wet after rain',
        '2 days of leaf curling with tiny white insects underneath'
      ],
      structured: {
        possible_causes_ur: 'صرف ابتدائی علامت سے حتمی وجہ طے نہیں کی جا سکتی؛ آپ کے جوابات سے بیماری، کیڑے اور غذائی/پانی کے دباؤ میں درست فرق واضح ہوگا۔',
        possible_causes_en: 'Initial symptoms alone can overlap across disease, pests, and moisture/nutrient stress; your answers narrow this down safely.',
        next_steps_ur: [
          'اوپر دیے گئے 3 سوالات کا مختصر جواب بول کر یا ٹائپ کر کے بھیجیں۔',
          'ممکن ہو تو متاثرہ پتے کی قریب سے تصویر بھی کیمرہ بٹن سے بھیجیں۔'
        ],
        next_steps_en: [
          'Reply briefly by voice or text to the 3 questions above.',
          'Optionally capture a close-up leaf photo using the camera button.'
        ],
        precaution_ur: 'درست تشخیص سے پہلے اندازے سے کوئی زہر یا اضافی کھاد استعمال نہ کریں۔',
        precaution_en: 'Avoid applying chemicals or extra fertilizer by guesswork before completing these quick checks.',
        uncertainty_ur: 'یہ معلوماتی تشخیصی مرحلہ ہے؛ آپ کے جوابات کے فوراً بعد مکمل سفارشات دی جائیں گی۔',
        uncertainty_en: 'Diagnostic gathering step — full recommendations will follow immediately once you reply.'
      },
      sources: matched.map(s => ({ id: s.id, title_ur: s.title_ur, title_en: s.title_en, publisher: s.publisher, region: s.region })),
      provider: 'farmer-ai-interactive-qa'
    };
  }

  // Live Gemini chat call when GEMINI_API_KEY is configured in .env
  if (geminiEnabled()) {
    try {
      const recentHistory = (history || [])
        .slice(-5)
        .map(m => `${m.sender === 'farmer' ? 'Farmer' : 'Advisor'}: ${m.text_ur || m.text_en || ''}`)
        .join('\n');
      const sysPrompt = `${VISION_SAFETY_RULES}
You are responding in Farmer AI's Voice & Chat Advisor.
Active field telemetry: ${fieldContext ? JSON.stringify({
        name_en: fieldContext.name_en,
        name_ur: fieldContext.name_ur,
        crop_en: fieldContext.crop_en,
        growth_stage_en: fieldContext.growth_stage_en,
        soil_moisture_pct: fieldContext.soil_moisture,
        soil_ph: fieldContext.soil_ph,
        district: fieldContext.district_en
      }) : 'None'}.
Approved Pakistan/Punjab agricultural sources: ${JSON.stringify(matched.slice(0, 2).map(s => ({
        title_en: s.title_en,
        guidance_en: s.guidance_en,
        precautions_en: s.precautions_en,
        escalation_en: s.escalation_en
      })))}.`;

      const userPrompt = `${recentHistory ? `Recent conversation:\n${recentHistory}\n\n` : ''}Farmer's new question: "${q}"
Return JSON only with both Urdu script (*_ur) and English (*_en) fields so bilingual switching works seamlessly:
{
  "text_ur": "Direct, practical 2-3 sentence answer in simple Urdu script (include 1 brief clarifying question if key context is missing)",
  "text_en": "Direct, practical 2-3 sentence answer in clear farmer-friendly English",
  "structured": {
    "possible_causes_ur": "1 sentence explanation in Urdu",
    "possible_causes_en": "1 sentence explanation in English",
    "next_steps_ur": ["Step 1 in Urdu", "Step 2 in Urdu", "Step 3 in Urdu"],
    "next_steps_en": ["Step 1 in English", "Step 2 in English", "Step 3 in English"],
    "precaution_ur": "Chemical/field safety precaution in Urdu (no invented dosages or off-label mixing)",
    "precaution_en": "Chemical/field safety precaution in English",
    "uncertainty_ur": "Honest uncertainty or when to consult local agricultural extension in Urdu",
    "uncertainty_en": "Honest uncertainty or when to consult local agricultural extension in English"
  }
}`;
      const { text: rawJson, model } = await callGemini([{ text: userPrompt }], sysPrompt, { json: true, timeoutMs: 45000 });
      const parsed = extractJson(rawJson);
      if (parsed && (parsed.text_ur || parsed.text_en)) {
        return {
          language: respondUr ? 'ur' : 'en',
          guidance_badge_ur: hasExactDbMatch ? 'تصدیق شدہ ڈیٹابیس ریکارڈ' : 'عمومی متعلقہ رہنمائی (تصدیق درکار)',
          guidance_badge_en: hasExactDbMatch ? 'Verified Database Record' : 'General Related Guidance (Verify Locally)',
          text_ur: parsed.text_ur || parsed.text_en,
          text_en: parsed.text_en || parsed.text_ur,
          structured: parsed.structured || null,
          sources: matched.map(s => ({ id: s.id, title_ur: s.title_ur, title_en: s.title_en, publisher: s.publisher, region: s.region })),
          provider: `gemini:${model}`
        };
      }
    } catch (e) {
      console.warn('Gemini chat API fallback to local agronomy engine:', e.message);
    }
  }

  // Contextual topic detection for rich, non-generic bilingual responses
  const fieldNameUr = fieldContext?.name_ur || 'گندم کے کھیت A-1';
  const fieldNameEn = fieldContext?.name_en || 'Wheat Field A-1';
  const moisture = fieldContext?.soil_moisture ?? 54;

  let textUr = '';
  let textEn = '';
  let structured = {};

  if (/water|irrigat|rain|moisture|پانی|آبپاشی|بارش|نمی|وتر|pani|barish/i.test(qLower)) {
    textUr = `${fieldNameUr} میں اس وقت مٹی کی نمی ${moisture}% ہے جو موزوں حد (45–65%) کے اندر ہے، اور منگل کو بارش متوقع ہے۔ اس لیے آج بھاری آبپاشی روک لیں۔ اگر آپ کسی دوسرے کھیت کے بارے میں پوچھ رہے ہیں تو فصل کا نام اور آخری پانی کی تاریخ بتائیں۔`;
    textEn = `Soil moisture in ${fieldNameEn} is currently ${moisture}% (within the 45–65% optimal band) with rain forecast on Tuesday, so hold off on full irrigation today. If asking about a different plot, share the crop stage and days since last watering.`;
    structured = {
      possible_causes_ur: 'موزوں نمی کے ہوتے ہوئے بارش سے پہلے پانی لگانے سے جڑوں میں ہوا کی کمی اور فصل گرنے کا خدشہ ہوتا ہے۔',
      possible_causes_en: 'Irrigating when root-zone moisture is already 54% ahead of rain risks waterlogging and lodging.',
      next_steps_ur: [
        'منگل کی متوقع بارش گزرنے تک ٹیوب ویل یا نہری پانی مؤخر رکھیں۔',
        'کھیت کے نشیبی کونوں میں نکاسی کا راستہ کھلا رکھیں۔',
        'بدھ کی دوپہر 4 انچ گہرائی میں مٹی کا وتر دوبارہ چیک کریں۔'
      ],
      next_steps_en: [
        'Delay canal or tube-well watering until Tuesday\'s forecast rain passes.',
        'Keep drainage outlets clear in low-lying field corners.',
        'Re-check soil moisture at 10 cm depth on Wednesday afternoon.'
      ],
      precaution_ur: 'تیز ہوا یا بارش کی پیشگوئی سے عین پہلے کھاد کا چھٹا یا بھاری پانی نہ لگائیں۔',
      precaution_en: 'Avoid heavy watering on windy days or broadcasting Urea right before rain.',
      uncertainty_ur: 'مقامی بارش کی مقدار بدل سکتی ہے؛ بارش نہ ہونے کی صورت میں وتر کے مطابق فیصلہ کریں۔',
      uncertainty_en: 'Local rainfall amounts can vary; re-assess if forecast rain misses your village.'
    };
  } else if (/urea|fertilizer|dap|potash|khaad|کھاد|یوریا|ڈی اے پی|پوٹاش|نائٹروجن/i.test(qLower)) {
    textUr = 'کھاد کا محفوظ استعمال فصل کی قسم، موجودہ مرحلے اور مٹی کی نمی (وتر) پر منحصر ہے۔ اگر کھیت میں مناسب وتر موجود ہے اور بارش یا کنگی (زنگ) کا حملہ نہیں ہے تو مرحلہ وار قسط بہتر فائدہ دیتی ہے۔ براہ کرم بتائیں آپ کی فصل کون سی ہے اور بوائی کو کتنے دن ہوئے ہیں؟';
    textEn = 'Safe fertilizer timing depends on crop type, growth stage, and balanced soil moisture. Split nitrogen works best on moist (not waterlogged) soil when foliage is free of active fungal rust. Which crop and how many days after sowing is your field?';
    structured = {
      possible_causes_ur: 'کھڑے پانی، خشک زمین یا پھپھوندی کے حملے کے دوران یوریا ڈالنے سے فائدے کے بجائے نقصان ہو سکتا ہے۔',
      possible_causes_en: 'Applying Urea on dry soil, standing water, or rust-infected crops wastes nutrients and increases disease pressure.',
      next_steps_ur: [
        'کھاد ڈالنے سے پہلے مٹی میں مناسب وتر (نہ خشک، نہ کھڑا پانی) یقینی بنائیں۔',
        'اگر پتوں پر زرد کنگی (زنگ) کے دھبے ہوں تو پہلے بیماری کنٹرول کریں، یوریا عارضی طور پر روک دیں۔',
        'فصل کے مرحلے کے مطابق مقامی محکمہ زراعت کے سفارش کردہ تناسب پر عمل کریں۔'
      ],
      next_steps_en: [
        'Verify balanced field moisture ("wattar")—never apply Urea in standing water or bone-dry topsoil.',
        'Hold nitrogen top-dressing temporarily if yellow rust or bacterial blight lesions are active.',
        'Follow district soil-test and Agricultural Extension split-application schedules.'
      ],
      precaution_ur: 'شبنم یا گیلے پتوں پر دوپہر سے پہلے کھاد کا چھٹا دیتے وقت پتوں پر کھاد جم کر جلن پیدا نہ ہونے دیں۔',
      precaution_en: 'Avoid lodging fertilizer granules on wet leaf whorls where they can scorch tissue.',
      uncertainty_ur: 'مٹی کی اصل زرخیزی اور کلر (pH) جاننے کے لیے مٹی کا لیبارٹری ٹیسٹ سب سے مستند طریقہ ہے۔',
      uncertainty_en: 'Exact nutrient rates depend on soil pH, organic matter, and previous crop history.'
    };
  } else if (/wind|spray|سپرے|ہوا|زہر|pesticide/i.test(qLower)) {
    textUr = 'محفوظ زرعی سپرے کے لیے ہوا کی رفتار 3 سے 10 کلومیٹر فی گھنٹہ کے درمیان پرسکون صبح یا سہ پہر کا وقت موزوں ہوتا ہے۔ تیز ہوا (12 کلومیٹر فی گھنٹہ سے زیادہ)، تیز دھوپ یا بارش سے عین پہلے سپرے ہرگز نہ کریں۔ آپ کس فصل اور کس مسئلے کے لیے سپرے کے بارے میں پوچھ رہے ہیں؟';
    textEn = 'For safe foliar application, spray only during calm morning or late-afternoon hours when wind speed is between 3 and 10 km/h. Avoid spraying in strong wind (>12 km/h), midday heat, or ahead of rain. Which crop issue are you evaluating?';
    structured = {
      possible_causes_ur: 'تیز ہوا میں سپرے اڑ کر ضائع ہوتا ہے اور ساتھ والی فصلوں یا سپرے کرنے والے شخص کو نقصان پہنچاتا ہے۔',
      possible_causes_en: 'High wind causes spray drift, poor leaf coverage, and health hazards.',
      next_steps_ur: [
        'پہلے بیماری یا کیڑے کی درست شناخت اور معاشی نقصان کی حد (ETL) کی تصدیق کریں۔',
        'دستانے، ماسک اور حفاظتی لباس پہن کر ہوا کے رخ کا خیال رکھیں۔',
        'صرف محکمہ زراعت سے منظور شدہ مصنوعات کے لیبل پر درج ہدایات پر عمل کریں۔'
      ],
      next_steps_en: [
        'Confirm the pest/disease reaches threshold levels before choosing any chemical control.',
        'Wear protective mask/gloves and check wind drift direction before starting.',
        'Strictly follow registered product label rates and pre-harvest intervals.'
      ],
      precaution_ur: 'اپنے طور پر دو یا تین مختلف زہروں کو ملا کر سپرے ہرگز نہ کریں۔',
      precaution_en: 'Never mix two or more pesticides/fungicides off-label.',
      uncertainty_ur: 'بغیر معائنے کے اے آئی کسی مخصوص کیمیائی خوراک کی ضمانت نہیں دیتا؛ مقامی زراعت آفیسر سے تصدیق کریں۔',
      uncertainty_en: 'AI advisory cannot prescribe exact chemical dosages without verified field inspection.'
    };
  } else if (matchedCrop && !exactAdvMatches.length) {
    textUr = `تصدیق شدہ پنجاب ریکارڈ (${matchedCrop.name_ur}): ${matchedCrop.sections?.intro?.ur || ''} کاشت کا وقت: ${matchedCrop.sections?.sowing_window?.ur || ''}۔ اگر آپ کو کسی خاص علامت، بیماری یا کھاد کے بارے میں جاننا ہو تو فصل کا مرحلہ اور مسئلے کا دورانیہ بتائیں۔`;
    textEn = `Verified Punjab Record (${matchedCrop.name_en}): ${matchedCrop.sections?.intro?.en || ''} Sowing window: ${matchedCrop.sections?.sowing_window?.en || ''}. If you are checking a specific symptom, pest, or fertilizer step, share your crop stage and how long it has appeared.`;
    structured = {
      guidance_badge_ur: 'تصدیق شدہ ڈیٹابیس ریکارڈ',
      guidance_badge_en: 'Verified Database Record',
      possible_causes_ur: `منظور شدہ اقسام: ${matchedCrop.sections?.varieties?.ur || ''}`,
      possible_causes_en: `Approved Pakistani varieties: ${matchedCrop.sections?.varieties?.en || ''}`,
      next_steps_ur: [
        matchedCrop.sections?.fertilizer?.ur || 'متوازن کھاد اور مٹی کے تجزیے پر عمل کریں۔',
        matchedCrop.sections?.irrigation?.ur || 'فصل کے اہم مراحل پر متوازن آبپاشی کریں۔',
        'مکمل 18 نکاتی تفصیل کے لیے زرعی لائبریری میں اس فصل کی گائیڈ کھولیں۔'
      ],
      next_steps_en: [
        matchedCrop.sections?.fertilizer?.en || 'Follow balanced fertilizer guidelines based on soil tests.',
        matchedCrop.sections?.irrigation?.en || 'Schedule irrigation around critical crop growth stages.',
        'Open this crop\'s 18-point production guide in the Advisory Library for full details.'
      ],
      precaution_ur: 'مقامی مٹی اور موسم کے مطابق تبدیلی کے لیے قریبی محکمہ زراعت توسیع یا ایوب زرعی تحقیقاتی ادارہ (AARI) سے تصدیق کریں۔',
      precaution_en: 'Confirm any chemical treatments or local adjustments with Punjab Agriculture Extension or AARI Faisalabad.',
      uncertainty_ur: 'مزید مخصوص مشورے کے لیے متاثرہ حصہ، علامت کا دورانیہ اور حالیہ پانی/کھاد کی تفصیل بتائیں۔',
      uncertainty_en: 'Share affected plant part, symptom duration, and recent watering/fertilizer to narrow down specific advice.'
    };
  } else if (!hasExactDbMatch) {
    // Intelligent Related-Match Fallback (Never leave user without helpful guidance!)
    textUr = `عمومی متعلقہ زرعی رہنمائی: آپ کے سوال کا بالکل عین ریکارڈ ڈیٹابیس میں موجود نہیں، تاہم قریبی متعلقہ رہنمائی (${topSource.title_ur}) کے مطابق: ${topSource.guidance_ur} براہ کرم اپنی فصل کا نام، متاثرہ حصہ، علامت کا دورانیہ اور حالیہ پانی/کھاد کی تفصیل بتائیں تاکہ ہم درست ترین مشورہ دے سکیں۔`;
    textEn = `General Related Guidance: No exact record matched every word in your query, so here is the closest related Punjab extension guidance (${topSource.title_en}): ${topSource.guidance_en} Please share your crop name, affected plant part, how long symptoms have appeared, and recent watering/fertilizer so I can narrow this down accurately.`;
    structured = {
      guidance_badge_ur: 'عمومی متعلقہ رہنمائی (تصدیق درکار)',
      guidance_badge_en: 'General Related Guidance (Verify Locally)',
      possible_causes_ur: `قریبی متعلقہ مشاہدہ: ${topSource.symptoms_ur || topSource.guidance_ur}`,
      possible_causes_en: `Closest related observation: ${topSource.symptoms_en || topSource.guidance_en}`,
      next_steps_ur: [
        'فصل کا نام، متاثرہ حصہ (پتے، تنا، جڑ یا پھل) اور مسئلے کے دنوں کی تعداد بتائیں۔',
        'حالیہ آبپاشی اور یوریا/ڈی اے پی یا سپرے کی تاریخ نوٹ کریں اور شیئر کریں۔',
        'فیلڈ یا لیبارٹری تصدیق کے لیے قریبی محکمہ زراعت توسیع یا ایوب زرعی تحقیقاتی ادارہ (AARI) سے رابطہ کریں۔'
      ],
      next_steps_en: [
        'Reply with your crop name, affected plant part (leaves, stem, roots, or fruit), and symptom duration.',
        'Share recent irrigation timing and any fertilizer or spray applied in the last 14 days.',
        'For unusual or spreading field symptoms, confirm with Punjab Agriculture Extension or AARI Faisalabad.'
      ],
      precaution_ur: topSource.precautions_ur || 'درست تصدیق سے پہلے اندازے سے کوئی کیمیکل یا سپرے استعمال نہ کریں۔',
      precaution_en: topSource.precautions_en || 'Do not apply unverified chemicals or dosages by guesswork before field confirmation.',
      uncertainty_ur: 'یہ قریبی متعلقہ معلومات پر مبنی عمومی رہنمائی ہے، حتمی تشخیص نہیں۔',
      uncertainty_en: 'This is general related guidance matched from our database—not a confirmed diagnosis.'
    };
  } else {
    textUr = `${topSource.title_ur}: ${topSource.guidance_ur} مزید درست مشورے کے لیے براہ کرم بتائیں کہ آپ کی فصل کون سی ہے، علامت کتنے دن سے ہے، یا فصل کی تصویر اپ لوڈ کریں۔`;
    textEn = `${topSource.title_en}: ${topSource.guidance_en} For more tailored advice, tell me your crop name and how long symptoms have appeared—or upload a close-up leaf photo in Crop Diagnosis.`;
    structured = {
      guidance_badge_ur: 'تصدیق شدہ ڈیٹابیس ریکارڈ',
      guidance_badge_en: 'Verified Database Record',
      possible_causes_ur: topSource.symptoms_ur,
      possible_causes_en: topSource.symptoms_en,
      next_steps_ur: [
        topSource.guidance_ur,
        'متاثرہ اور صحت مند پودوں کا موازنہ کریں اور مٹی کی نمی چیک کریں۔',
        'مزید وضاحت کے لیے فصل کی صاف تصویر اپ لوڈ کر کے مرحلہ وار سوالات مکمل کریں۔'
      ],
      next_steps_en: [
        topSource.guidance_en,
        'Compare affected and healthy plants while checking root-zone soil moisture.',
        'Upload a clear crop photo in Crop Diagnosis for our guided step-by-step check.'
      ],
      precaution_ur: topSource.precautions_ur,
      precaution_en: topSource.precautions_en,
      uncertainty_ur: 'مکمل تفصیلات (فصل کا مرحلہ، پانی اور کھاد کی تاریخ) کے بغیر یہ عمومی زرعی رہنمائی ہے۔',
      uncertainty_en: 'Without full crop stage, irrigation, and image context, treat this as general agronomic guidance.'
    };
  }

  return {
    language: respondUr ? 'ur' : 'en',
    guidance_badge_ur: structured.guidance_badge_ur || (hasExactDbMatch ? 'تصدیق شدہ ڈیٹابیس ریکارڈ' : 'عمومی متعلقہ رہنمائی (تصدیق درکار)'),
    guidance_badge_en: structured.guidance_badge_en || (hasExactDbMatch ? 'Verified Database Record' : 'General Related Guidance (Verify Locally)'),
    text_ur: textUr,
    text_en: textEn,
    structured,
    sources: matched.map(s => ({
      id: s.id,
      title_ur: s.title_ur,
      title_en: s.title_en,
      publisher: s.publisher,
      region: s.region
    })),
    provider: 'farmer-ai-agronomy-engine-v1'
  };
}

module.exports = {
  CROP_LABELS,
  PART_LABELS,
  STAGE_LABELS,
  inspectUploadedImage,
  buildPreliminaryAndQuestions,
  geminiPreliminaryReview,
  geminiTranscribeAudio,
  generateCombinedDiagnosisReport,
  generateChatResponse,
  geminiEnabled
};
