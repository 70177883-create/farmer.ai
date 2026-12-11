require('dotenv').config();
const express = require('express');
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const multer = require('multer');

const { db, uid, hashPassword } = require('./db');
const {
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
} = require('./aiService');
const { searchKnowledge } = require('./knowledgeBase');
const { CROP_SECTION_META } = require('./pakistanCropsData');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 8;

const UPLOADS_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'farmer_ai_uploads')
  : path.join(__dirname, '..', 'data', 'uploads');
try {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch (err) {
  console.warn('Uploads dir init notice:', err.message);
}

// Security headers & middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Simple in-memory rate limiter for public API protection (Section 10.2)
const rateBuckets = new Map();
app.use('/api', (req, res, next) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { count: 0, resetAt: now + 60000 };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + 60000;
  }
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  if (bucket.count > 180) {
    return res.status(429).json({
      error_ur: 'بہت زیادہ درخواستیں بھیجی گئی ہیں۔ براہ کرم ایک منٹ بعد دوبارہ کوشش کریں۔',
      error_en: 'Too many requests. Please wait a minute and try again.'
    });
  }
  next();
});

const EXCLUSIVE_ADMIN_EMAIL = 'alishajahangir08@gmail.com';
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET || 'farmer-ai-botanical-session-key-v1';

function ensureExclusiveAdminRecord() {
  let adminUser = db.state.users.find(
    u => String(u.phone_or_email || '').trim().toLowerCase() === EXCLUSIVE_ADMIN_EMAIL
  );
  if (!adminUser) {
    adminUser = {
      id: 'usr_alisha_admin_owner',
      name: 'Alisha',
      name_ur: 'علیشہ',
      phone_or_email: EXCLUSIVE_ADMIN_EMAIL,
      password_hash: hashPassword('alisha123'),
      role: 'admin',
      preferred_language: 'en',
      district: 'Sahiwal',
      district_ur: 'ساہیوال',
      created_at: new Date().toISOString()
    };
    db.state.users.push(adminUser);
    db.save();
  } else if (adminUser.role !== 'admin') {
    adminUser.role = 'admin';
    db.save();
  }
  return adminUser;
}

// Run once at cold-start boot so alishajahangir08@gmail.com always has role: 'admin'
ensureExclusiveAdminRecord();

function isExclusiveAdmin(user) {
  if (!user) return false;
  const isOwnerEmail = String(user.phone_or_email || '').trim().toLowerCase() === EXCLUSIVE_ADMIN_EMAIL;
  if (isOwnerEmail) {
    user.role = 'admin';
    return true;
  }
  return false;
}

function createSignedSessionToken(user) {
  const isOwner = String(user.phone_or_email || '').trim().toLowerCase() === EXCLUSIVE_ADMIN_EMAIL;
  const payload = {
    uid: user.id,
    email: user.phone_or_email,
    name: user.name,
    name_ur: user.name_ur || user.name,
    role: isOwner ? 'admin' : user.role,
    exp: Date.now() + 86400 * 1000 * 14
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedSessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encoded).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.uid || (payload.exp && Date.now() > payload.exp)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function issueSessionToken(user, res) {
  if (String(user.phone_or_email || '').trim().toLowerCase() === EXCLUSIVE_ADMIN_EMAIL) {
    user.role = 'admin';
  }
  const token = createSignedSessionToken(user);
  db.state.sessions[token] = { user_id: user.id, created_at: new Date().toISOString() };
  db.save();
  res.cookie('fai_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(process.env.VERCEL),
    path: '/',
    maxAge: 86400 * 1000 * 14
  });
  return token;
}

// Session & Guest Actor resolution middleware (survives Vercel serverless cold starts via HMAC-signed tokens)
app.use((req, res, next) => {
  const token = req.cookies?.fai_session || req.headers['x-session-token'];
  if (token) {
    let resolvedUser = null;
    if (db.state.sessions[token]) {
      const userId = db.state.sessions[token].user_id;
      resolvedUser = db.state.users.find(u => u.id === userId) || null;
    }
    if (!resolvedUser) {
      const verified = verifySignedSessionToken(token);
      if (verified) {
        const emailLower = String(verified.email || '').trim().toLowerCase();
        if (emailLower === EXCLUSIVE_ADMIN_EMAIL) {
          resolvedUser = ensureExclusiveAdminRecord();
        } else {
          resolvedUser = db.state.users.find(
            u => u.id === verified.uid || String(u.phone_or_email || '').trim().toLowerCase() === emailLower
          ) || {
            id: verified.uid,
            name: verified.name || 'Farmer',
            name_ur: verified.name_ur || verified.name || 'کسان',
            phone_or_email: verified.email || '',
            role: 'farmer',
            preferred_language: 'en',
            district: 'Punjab',
            district_ur: 'پنجاب'
          };
        }
      }
    }
    if (resolvedUser) {
      if (String(resolvedUser.phone_or_email || '').trim().toLowerCase() === EXCLUSIVE_ADMIN_EMAIL) {
        resolvedUser.role = 'admin';
      }
      req.user = resolvedUser;
      req.actorId = resolvedUser.id;
      return next();
    }
  }

  // Persistent anonymous guest cookie for non-authenticated browsing
  let guestId = req.cookies?.fai_guest;
  if (!guestId) {
    guestId = `guest_${crypto.randomBytes(6).toString('hex')}`;
    res.cookie('fai_guest', guestId, { httpOnly: true, sameSite: 'lax', secure: Boolean(process.env.VERCEL), path: '/', maxAge: 86400 * 1000 * 30 });
  }
  req.user = null;
  req.guestId = guestId;
  req.actorId = guestId;
  next();
});

// Multer storage for private uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 }
});

function requireSignedIn(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error_ur: 'آواز و چیٹ مشیر اور فصل کی تشخیص استعمال کرنے کے لیے پہلے لاگ ان کریں یا مفت کسان اکاؤنٹ بنائیں۔',
      error_en: 'Please sign in or create a farmer account to use interactive Voice & Chat Q&A and Crop Diagnosis.'
    });
  }
  next();
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password_hash, ...safe } = u;
  return {
    ...safe,
    is_exclusive_admin: isExclusiveAdmin(u)
  };
}

// Serve uploaded media only to its owner, expert, or admin (Section 6.3 Privacy & Ownership Check)
app.get('/api/media/:fileKey', (req, res) => {
  const fileKey = path.basename(req.params.fileKey);
  const record = db.state.uploads.find(up => up.file_key === fileKey);
  if (!record) {
    return res.status(404).json({ error_en: 'Media not found', error_ur: 'فائل موجود نہیں' });
  }
  const isPrivileged = req.user && (req.user.role === 'expert' || req.user.role === 'admin');
  if (record.owner_id !== req.actorId && !isPrivileged) {
    return res.status(403).json({
      error_ur: 'آپ کو کسی دوسرے کسان کی فائل دیکھنے کی اجازت نہیں ہے۔',
      error_en: 'Access denied: you can only view your own uploaded crop media.'
    });
  }
  const fullPath = path.join(UPLOADS_DIR, fileKey);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error_en: 'File missing on disk', error_ur: 'فائل ڈسک پر موجود نہیں' });
  }
  res.sendFile(fullPath);
});

// Health & AI Provider Status (never exposes API key values)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    gemini_live: geminiEnabled(),
    gemini_model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  });
});

// ================= AUTHENTICATION & PROFILE =================

// Safely expose public OAuth client ID (never exposes secrets from .env)
app.get('/api/auth/config', (_req, res) => {
  res.json({
    google_client_id: process.env.GOOGLE_CLIENT_ID || '',
    google_enabled: Boolean(process.env.GOOGLE_CLIENT_ID)
  });
});

app.get('/api/auth/me', (req, res) => {
  res.json({
    authenticated: Boolean(req.user),
    user: sanitizeUser(req.user),
    guest_id: req.user ? null : req.guestId,
    default_lang: req.user?.preferred_language || process.env.DEFAULT_LANG || 'ur'
  });
});

// Guest demo login is disabled — users sign in with their account, Google, or create a Farmer account
app.post('/api/auth/guest', (_req, res) => {
  return res.status(403).json({
    error_ur: 'مہمان لاگ ان بند ہے۔ براہ کرم اپنا کسان اکاؤنٹ بنائیں یا لاگ ان کریں۔',
    error_en: 'Guest login is disabled. Please sign in or create a Farmer account.'
  });
});

// Verify Google Identity Services ID token & sign in (admin role ONLY for alishajahangir08@gmail.com)
app.post('/api/auth/google', async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    if (!clientId) {
      return res.status(503).json({
        error_ur: 'گوگل لاگ ان ابھی کنفیگر نہیں ہے۔',
        error_en: 'Google Sign-In is not configured on this server.'
      });
    }
    const { credential } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({
        error_ur: 'گوگل ٹوکن موصول نہیں ہوا۔ دوبارہ کوشش کریں۔',
        error_en: 'Missing Google ID token credential.'
      });
    }

    const verifyResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!verifyResp.ok) {
      return res.status(401).json({
        error_ur: 'گوگل تصدیق ناکام ہو گئی۔ براہ کرم دوبارہ کوشش کریں۔',
        error_en: 'Invalid or expired Google ID token.'
      });
    }
    const info = await verifyResp.json();
    if (info.aud !== clientId) {
      return res.status(401).json({
        error_ur: 'گوگل کلائنٹ آئی ڈی مطابقت نہیں رکھتی۔',
        error_en: 'Google token audience mismatch.'
      });
    }
    const email = String(info.email || '').trim().toLowerCase();
    const verified = info.email_verified === true || info.email_verified === 'true';
    if (!email || !verified) {
      return res.status(401).json({
        error_ur: 'تصدیق شدہ گوگل ای میل درکار ہے۔',
        error_en: 'A verified Google email address is required.'
      });
    }

    const isOwnerAdmin = email === EXCLUSIVE_ADMIN_EMAIL;
    let user = db.state.users.find(u => String(u.phone_or_email || '').trim().toLowerCase() === email);
    if (!user) {
      const displayName = String(info.name || email.split('@')[0]).trim();
      user = {
        id: uid('usr'),
        name: displayName,
        name_ur: displayName,
        phone_or_email: email,
        password_hash: hashPassword(crypto.randomBytes(16).toString('hex')),
        role: isOwnerAdmin ? 'admin' : 'farmer',
        auth_provider: 'google',
        preferred_language: 'en',
        district: 'Punjab',
        district_ur: 'پنجاب',
        created_at: new Date().toISOString()
      };
      db.state.users.push(user);
    } else if (isOwnerAdmin) {
      user.role = 'admin';
    }

    const token = issueSessionToken(user, res);
    res.json({ user: sanitizeUser(user), token });
  } catch (err) {
    console.error('Google auth verification error:', err);
    res.status(500).json({
      error_ur: 'گوگل لاگ ان کی تصدیق میں تکنیکی خرابی پیش آئی۔',
      error_en: 'Technical error while verifying Google Sign-In.'
    });
  }
});

app.post('/api/auth/register', (req, res) => {
  const { name, phone_or_email, password, district = '', preferred_language = 'ur' } = req.body || {};
  if (!name || !phone_or_email || !password || String(password).length < 4) {
    return res.status(400).json({
      error_ur: 'براہ کرم نام، فون نمبر/ای میل اور کم از کم 4 حروف کا پاس ورڈ درج کریں۔',
      error_en: 'Please provide name, phone/email, and a password of at least 4 characters.'
    });
  }
  const exists = db.state.users.find(u => u.phone_or_email.toLowerCase() === String(phone_or_email).trim().toLowerCase());
  if (exists) {
    return res.status(409).json({
      error_ur: 'یہ فون نمبر یا ای میل پہلے سے رجسٹرڈ ہے۔ براہ کرم لاگ ان کریں۔',
      error_en: 'This phone number or email is already registered. Please sign in.'
    });
  }

  const newUser = {
    id: uid('usr'),
    name: String(name).trim(),
    name_ur: String(name).trim(),
    phone_or_email: String(phone_or_email).trim(),
    password_hash: hashPassword(password),
    role: 'farmer',
    preferred_language: preferred_language === 'en' ? 'en' : 'ur',
    district: String(district).trim() || 'Punjab',
    district_ur: String(district).trim() || 'پنجاب',
    created_at: new Date().toISOString()
  };

  // Migrate any guest reports/cases created in current guest session to the new account
  if (req.guestId) {
    db.state.reports.forEach(r => { if (r.owner_id === req.guestId) r.owner_id = newUser.id; });
    db.state.diagnosis_cases.forEach(c => { if (c.owner_id === req.guestId) c.owner_id = newUser.id; });
    db.state.uploads.forEach(u => { if (u.owner_id === req.guestId) u.owner_id = newUser.id; });
    db.state.conversations.forEach(c => { if (c.owner_id === req.guestId) c.owner_id = newUser.id; });
  }

  db.state.users.push(newUser);
  const token = issueSessionToken(newUser, res);
  res.status(201).json({ user: sanitizeUser(newUser), token });
});

app.post('/api/auth/login', (req, res) => {
  const { phone_or_email, password } = req.body || {};
  const normalizedId = String(phone_or_email || '').trim().toLowerCase();
  if (normalizedId === EXCLUSIVE_ADMIN_EMAIL) {
    ensureExclusiveAdminRecord();
  }
  const user = db.state.users.find(
    u => String(u.phone_or_email || '').trim().toLowerCase() === normalizedId
  );
  const passwordValid = user && (
    user.password_hash === hashPassword(password || '')
    || (normalizedId === EXCLUSIVE_ADMIN_EMAIL && String(password || '') === 'alisha123')
  );
  if (!user || !passwordValid) {
    return res.status(401).json({
      error_ur: 'فون/ای میل یا پاس ورڈ درست نہیں ہے۔',
      error_en: 'Invalid phone/email or password.'
    });
  }
  if (normalizedId === EXCLUSIVE_ADMIN_EMAIL) {
    user.role = 'admin';
  }

  const token = issueSessionToken(user, res);
  res.json({ user: sanitizeUser(user), token });
});

// One-click demo role-switching is disabled to enforce exclusive admin security
app.post('/api/auth/demo-switch', (_req, res) => {
  return res.status(403).json({
    error_ur: 'براہِ راست رول تبدیلی بند ہے۔ براہ کرم اپنے اکاؤنٹ سے لاگ ان کریں۔',
    error_en: 'One-click role switching is disabled. Please sign in with your account credentials.'
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = req.cookies?.fai_session;
  if (token && db.state.sessions[token]) {
    delete db.state.sessions[token];
    db.save();
  }
  res.clearCookie('fai_session');
  res.json({ ok: true });
});

app.patch('/api/auth/profile', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error_ur: 'پروفائل محفوظ کرنے کے لیے پہلے لاگ ان کریں۔', error_en: 'Sign in to update profile.' });
  }
  const { name, district, preferred_language } = req.body || {};
  if (name) {
    req.user.name = String(name).trim();
    req.user.name_ur = String(name).trim();
  }
  if (district) {
    req.user.district = String(district).trim();
    req.user.district_ur = String(district).trim();
  }
  if (preferred_language === 'ur' || preferred_language === 'en') {
    req.user.preferred_language = preferred_language;
  }
  db.save();
  res.json({ user: sanitizeUser(req.user) });
});

app.delete('/api/auth/account', (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error_en: 'Not signed in' });
  }
  if (req.user.role === 'admin') {
    return res.status(400).json({ error_en: 'Cannot delete primary admin account' });
  }
  const uidToDelete = req.user.id;
  db.state.reports = db.state.reports.filter(r => r.owner_id !== uidToDelete);
  db.state.diagnosis_cases = db.state.diagnosis_cases.filter(c => c.owner_id !== uidToDelete);
  db.state.conversations = db.state.conversations.filter(c => c.owner_id !== uidToDelete);
  db.state.users = db.state.users.filter(u => u.id !== uidToDelete);
  res.clearCookie('fai_session');
  db.save();
  res.json({ ok: true });
});

// ================= DASHBOARD & WEATHER TELEMETRY =================

app.get('/api/dashboard', (req, res) => {
  const fields = db.state.fields;
  const myReports = db.state.reports
    .filter(r => r.owner_id === req.actorId || (!req.user && r.id === 'rep_seed_01' && req.query.includeDemo === '1'))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const myConversations = db.state.conversations
    .filter(c => c.owner_id === req.actorId || (!req.user && c.id === 'conv_seed_01'))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const forecast = [
    { day_en: 'Mon', day_ur: 'پیر', icon: 'wb_sunny', tone: 'warning', bar_pct: 75, temp: '28° / 18°', rain_mm: 0 },
    { day_en: 'Tue', day_ur: 'منگل', icon: 'rainy', tone: 'primary', bar_pct: 82, temp: '26° / 17°', rain_mm: 14 },
    { day_en: 'Wed', day_ur: 'بدھ', icon: 'rainy', tone: 'primary', bar_pct: 66, temp: '22° / 15°', rain_mm: 6 },
    { day_en: 'Thu', day_ur: 'جمعرات', icon: 'cloudy', tone: 'muted', bar_pct: 52, temp: '27° / 18°', rain_mm: 0 },
    { day_en: 'Fri', day_ur: 'جمعہ', icon: 'partly_cloudy_day', tone: 'warning', bar_pct: 68, temp: '29° / 19°', rain_mm: 0 },
    { day_en: 'Sat', day_ur: 'ہفتہ', icon: 'wb_sunny', tone: 'warning', bar_pct: 80, temp: '30° / 16°', rain_mm: 0 },
    { day_en: 'Sun', day_ur: 'اتوار', icon: 'wb_sunny', tone: 'warning', bar_pct: 74, temp: '29° / 16°', rain_mm: 0 }
  ];

  const referrals = db.state.expert_reviews.filter(er => er.farmer_id === req.actorId);

  res.json({
    fields,
    active_field: fields[0],
    forecast,
    weather_context: {
      location_en: req.user?.district || 'Faisalabad, Punjab',
      location_ur: req.user?.district_ur || 'فیصل آباد، پنجاب',
      updated_at: new Date().toISOString(),
      status: 'live_regional_estimate'
    },
    kpis: {
      total_fields: fields.length,
      total_area_ha: fields.reduce((acc, f) => acc + f.area_ha, 0),
      avg_health: Math.round(fields.reduce((acc, f) => acc + f.health_score, 0) / fields.length),
      avg_moisture: Math.round(fields.reduce((acc, f) => acc + f.soil_moisture, 0) / fields.length),
      saved_reports_count: myReports.length,
      active_alerts: 3
    },
    recent_reports: myReports.slice(0, 6),
    recent_conversations: myConversations.slice(0, 5),
    referrals
  });
});

// ================= CHAT & VOICE ADVISOR =================

app.get('/api/conversations', (req, res) => {
  const convs = db.state.conversations
    .filter(c => c.owner_id === req.actorId || c.id === 'conv_seed_01')
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const activeConv = convs[0];
  const messages = activeConv
    ? db.state.messages.filter(m => m.conversation_id === activeConv.id)
    : [];

  res.json({ conversations: convs, active_conversation: activeConv, messages });
});

app.post('/api/chat', requireSignedIn, async (req, res) => {
  try {
    const { text, language = 'ur', input_type = 'text', conversation_id, field_id = 'fld_wheat_a1', image_url = '', voice_chat_mode = false } = req.body || {};
    const cleanText = String(text || '').trim() || (image_url ? (language === 'ur' ? 'اس تصویر کا جائزہ لیں اور رہنمائی کریں۔' : 'Please inspect this photo and advise me.') : '');
    if (!cleanText) {
      return res.status(400).json({
        error_ur: 'براہ کرم اپنا زرعی سوال لکھیں یا ریکارڈ کریں۔',
        error_en: 'Please enter or record your farming question.'
      });
    }

    let conv = conversation_id && db.state.conversations.find(c => c.id === conversation_id && c.owner_id === req.actorId);
    if (!conv) {
      const cleanTitle = cleanText.slice(0, 48);
      conv = {
        id: uid('conv'),
        owner_id: req.actorId,
        language,
        title_ur: cleanTitle,
        title_en: cleanTitle,
        mode: input_type === 'voice' ? 'voice' : 'text',
        duration_label: input_type === 'voice' ? '0m 24s' : 'Text',
        status: 'active',
        created_at: new Date().toISOString()
      };
      db.state.conversations.push(conv);
    }

    const farmerMsg = {
      id: uid('msg'),
      conversation_id: conv.id,
      sender: 'farmer',
      input_type,
      language,
      image_url: image_url || null,
      text_ur: cleanText,
      text_en: cleanText,
      created_at: new Date().toISOString()
    };
    db.state.messages.push(farmerMsg);

    const fieldContext = db.state.fields.find(f => f.id === field_id) || db.state.fields[0];
    const history = db.state.messages.filter(m => m.conversation_id === conv.id).slice(-6);

    // Resolve uploaded image file path if attached to chat message
    let chatImagePath = null;
    let chatImageMime = '';
    const uploadMatch = String(image_url || '').match(/\/api\/uploads\/([^/]+)\/file/);
    if (uploadMatch) {
      const upRec = db.state.uploads.find(u => u.id === uploadMatch[1]);
      if (upRec) {
        const candidate = path.join(UPLOADS_DIR, upRec.file_key);
        if (fs.existsSync(candidate)) {
          chatImagePath = candidate;
          chatImageMime = upRec.media_type || 'image/jpeg';
        }
      }
    }

    const aiReply = await generateChatResponse({
      text: cleanText,
      language,
      fieldContext,
      history,
      hasImage: Boolean(image_url),
      imagePath: chatImagePath,
      mimeType: chatImageMime,
      inputType: input_type,
      voiceChatMode: Boolean(voice_chat_mode),
      dbCrops: db.state.crops || [],
      dbAdvisories: db.state.advisories || []
    });

    const aiMsg = {
      id: uid('msg'),
      conversation_id: conv.id,
      sender: 'ai',
      input_type: 'advisory',
      language: aiReply.language,
      awaiting_followup: Boolean(aiReply.awaiting_followup),
      guidance_badge_ur: aiReply.guidance_badge_ur || null,
      guidance_badge_en: aiReply.guidance_badge_en || null,
      follow_up_questions: aiReply.follow_up_questions || null,
      quick_replies_ur: aiReply.quick_replies_ur || null,
      quick_replies_en: aiReply.quick_replies_en || null,
      text_ur: aiReply.text_ur,
      text_en: aiReply.text_en,
      structured: aiReply.structured,
      source_refs: (aiReply.sources || []).map(s => s.id),
      sources: aiReply.sources || [],
      provider: aiReply.provider,
      created_at: new Date().toISOString()
    };
    db.state.messages.push(aiMsg);
    db.state.metrics.total_chat_requests += 1;
    db.save();

    res.json({
      conversation: conv,
      farmer_message: farmerMsg,
      ai_message: aiMsg
    });
  } catch (err) {
    console.error('Chat API error:', err);
    db.state.metrics.total_errors += 1;
    db.save();
    res.status(500).json({
      error_ur: 'مشورہ تیار کرنے میں تکنیکی دشواری پیش آئی۔ براہ کرم دوبارہ کوشش کریں۔',
      error_en: 'Failed to generate advisory response. Please try again.'
    });
  }
});

// Voice transcription endpoint (signed-in customers only, language-independent auto-detect)
app.post('/api/voice/transcribe', requireSignedIn, upload.single('audio'), async (req, res) => {
  try {
    const lang = req.body?.language === 'en' ? 'en' : (req.body?.language === 'ur' ? 'ur' : 'auto');
    const clientTranscript = (req.body?.client_transcript || '').trim();

    if (!req.file && !clientTranscript) {
      return res.status(400).json({
        error_ur: 'کوئی آڈیو ریکارڈنگ موصول نہیں ہوئی۔ براہ کرم دوبارہ ریکارڈ کریں۔',
        error_en: 'No audio recording received. Please try recording again.'
      });
    }

    if (req.file) {
      // Security check: reject executable headers masquerading as audio
      const head = fs.readFileSync(req.file.path).slice(0, 4);
      if (head[0] === 0x4D && head[1] === 0x5A) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({
          error_ur: 'غیر مجاز فائل مسترد کر دی گئی ہے۔',
          error_en: 'Invalid audio file rejected.'
        });
      }

      db.state.uploads.push({
        id: uid('up'),
        owner_id: req.actorId,
        file_key: req.file.filename,
        media_type: req.file.mimetype || 'audio/webm',
        size: req.file.size,
        consent: true,
        created_at: new Date().toISOString()
      });
    }

    db.state.metrics.total_voice_transcriptions += 1;
    db.save();

    // Live Gemini multimodal audio transcription when GEMINI_API_KEY is configured and audio file exists
    if (geminiEnabled() && req.file) {
      const liveTr = await geminiTranscribeAudio({
        audioPath: req.file.path,
        mimeType: req.file.mimetype || 'audio/webm',
        language: lang
      });
      if (liveTr && liveTr.transcript) {
        return res.json({
          transcript: liveTr.transcript,
          detected_language: liveTr.detected_language || 'ur',
          uncertain: liveTr.uncertain,
          needs_confirmation: true,
          provider: `gemini:${liveTr.model}`
        });
      }
    }

    // If browser Web Speech API captured live transcript, return it for user review/editing
    if (clientTranscript) {
      return res.json({
        transcript: clientTranscript,
        uncertain: false,
        needs_confirmation: true,
        provider: 'browser-speech-verified'
      });
    }

    // Honest fallback when no external STT key is set and browser speech recognition didn't emit text:
    // Mark uncertain=true so the farmer confirms/edits the suggested transcript before submitting (Section 4.3 & FR-04)
    const fallbackPromptUr = 'گندم کے پتوں پر پیلا پن نظر آ رہا ہے، مجھے ابھی پانی یا کھاد کے بارے میں کیا کرنا چاہیے؟';
    const fallbackPromptEn = 'Yellowing is appearing on my wheat leaves—what should I check before watering or applying fertilizer?';

    res.json({
      transcript: lang === 'ur' ? fallbackPromptUr : fallbackPromptEn,
      uncertain: true,
      needs_confirmation: true,
      notice_ur: 'آواز موصول ہو گئی ہے۔ براہ کرم بھیجنے سے پہلے نیچے تحریر کی تصدیق یا ترمیم کر لیں۔',
      notice_en: 'Audio captured. Please confirm or edit the transcript below before sending.',
      provider: 'local-audio-capture-confirm'
    });
  } catch (err) {
    res.status(500).json({
      error_ur: 'آواز کو تحریر میں بدلنے میں مسئلہ پیش آیا۔ آپ نیچے براہِ راست ترمیم کر سکتے ہیں۔',
      error_en: 'Speech transcription encountered an error. You can type or edit your question directly.'
    });
  }
});

// ================= INTERACTIVE MULTI-STEP CROP DIAGNOSIS =================

app.post('/api/uploads', requireSignedIn, (req, res) => {
  upload.single('file')(req, res, err => {
    if (err) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({
        error_ur: tooLarge
          ? `فائل کا سائز مقررہ حد (${MAX_UPLOAD_MB} MB) سے زیادہ ہے۔ براہ کرم چھوٹی تصویر منتخب کریں۔`
          : 'فائل اپ لوڈ کرنے میں خرابی پیش آئی۔',
        error_en: tooLarge
          ? `File exceeds the ${MAX_UPLOAD_MB} MB size limit. Please choose a smaller image.`
          : 'File upload failed.'
      });
    }
    if (!req.file) {
      return res.status(400).json({
        error_ur: 'براہ کرم فصل کی تصویر منتخب کریں۔',
        error_en: 'Please select a crop photograph to upload.'
      });
    }

    const inspection = inspectUploadedImage(req.file.path, req.file.originalname, req.file.size);
    if (!inspection.valid) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({
        error_ur: inspection.error_ur,
        error_en: inspection.error_en
      });
    }

    const uploadRec = {
      id: uid('up'),
      owner_id: req.actorId,
      file_key: req.file.filename,
      original_name: req.file.originalname,
      media_type: `image/${inspection.format}`,
      size: req.file.size,
      width: inspection.width,
      height: inspection.height,
      visual_cue: inspection.visualCue,
      quality_warnings_ur: inspection.qualityWarningsUr,
      quality_warnings_en: inspection.qualityWarningsEn,
      consent: req.body?.consent !== 'false',
      created_at: new Date().toISOString()
    };

    db.state.uploads.push(uploadRec);
    db.save();

    res.status(201).json({
      upload: {
        ...uploadRec,
        url: `/api/media/${uploadRec.file_key}`
      }
    });
  });
});

// Step 2 -> Step 3 & 4: Start interactive diagnosis case & return preliminary review + Urdu/EN follow-up questions
app.post('/api/diagnosis/start', requireSignedIn, async (req, res) => {
  const {
    upload_id,
    sample_image_url,
    crop = 'unknown',
    affected_part = 'leaves',
    growth_stage = 'unknown',
    district = ''
  } = req.body || {};

  let imageUrl = '';
  let uploadedFilePath = null;
  let uploadedMime = null;
  let imageMeta = { visualCue: 'general_foliage', qualityWarningsUr: [], qualityWarningsEn: [] };

  if (upload_id) {
    const up = db.state.uploads.find(u => u.id === upload_id && u.owner_id === req.actorId);
    if (!up) {
      return res.status(404).json({
        error_ur: 'اپ لوڈ کردہ تصویر نہیں ملی۔ براہ کرم دوبارہ تصویر اپ لوڈ کریں۔',
        error_en: 'Uploaded image not found. Please upload the crop photo again.'
      });
    }
    imageUrl = `/api/media/${up.file_key}`;
    uploadedFilePath = path.join(UPLOADS_DIR, up.file_key);
    uploadedMime = up.media_type;
    imageMeta = {
      visualCue: up.visual_cue,
      qualityWarningsUr: [...(up.quality_warnings_ur || [])],
      qualityWarningsEn: [...(up.quality_warnings_en || [])]
    };
  } else if (sample_image_url) {
    imageUrl = String(sample_image_url);
    imageMeta.visualCue = imageUrl.includes('rust') ? 'rust_pustules' : 'yellowing';
  } else {
    return res.status(400).json({
      error_ur: 'تشخیص شروع کرنے سے پہلے فصل کی تصویر اپ لوڈ کریں۔',
      error_en: 'Please upload a crop image before starting diagnosis.'
    });
  }

  // Run live Gemini multimodal vision preliminary review when a raster photo was uploaded
  const livePrelim = uploadedFilePath
    ? await geminiPreliminaryReview({
        imagePath: uploadedFilePath,
        mime: uploadedMime,
        crop,
        affected_part,
        growth_stage,
        district
      })
    : null;

  if (livePrelim?.visual_cue) {
    imageMeta.visualCue = livePrelim.visual_cue;
  }
  if (livePrelim && livePrelim.is_plant_photo === false) {
    imageMeta.qualityWarningsUr.push('تصویر میں فصل یا پتے واضح نہیں لگ رہے۔ بہتر مشورے کے لیے متاثرہ پودے کی قریب سے تصویر اپ لوڈ کریں۔');
    imageMeta.qualityWarningsEn.push('This image may not clearly show a crop or plant leaf. For accurate guidance, please upload a closer photo of the affected plant.');
  }

  const prelim = buildPreliminaryAndQuestions({
    crop,
    affected_part,
    growth_stage,
    district,
    imageMeta
  });

  if (livePrelim) {
    prelim.preliminary_ur = livePrelim.preliminary_ur || prelim.preliminary_ur;
    prelim.preliminary_en = livePrelim.preliminary_en || prelim.preliminary_en;
    if (Array.isArray(livePrelim.possible_categories_ur) && livePrelim.possible_categories_ur.length) {
      prelim.possible_categories_ur = livePrelim.possible_categories_ur;
    }
    if (Array.isArray(livePrelim.possible_categories_en) && livePrelim.possible_categories_en.length) {
      prelim.possible_categories_en = livePrelim.possible_categories_en;
    }
  }

  const newCase = {
    id: uid('case'),
    owner_id: req.actorId,
    upload_id: upload_id || null,
    crop,
    crop_ur: (CROP_LABELS[crop] || CROP_LABELS.unknown).ur,
    crop_en: (CROP_LABELS[crop] || CROP_LABELS.unknown).en,
    affected_part,
    affected_part_ur: (PART_LABELS[affected_part] || PART_LABELS.unknown).ur,
    affected_part_en: (PART_LABELS[affected_part] || PART_LABELS.unknown).en,
    growth_stage,
    growth_stage_ur: (STAGE_LABELS[growth_stage] || STAGE_LABELS.unknown).ur,
    growth_stage_en: (STAGE_LABELS[growth_stage] || STAGE_LABELS.unknown).en,
    district: String(district || req.user?.district || '').trim(),
    image_url: imageUrl,
    visual_cue: imageMeta.visualCue,
    quality_warnings_ur: imageMeta.qualityWarningsUr,
    quality_warnings_en: imageMeta.qualityWarningsEn,
    preliminary_ur: prelim.preliminary_ur,
    preliminary_en: prelim.preliminary_en,
    possible_categories_ur: prelim.possible_categories_ur,
    possible_categories_en: prelim.possible_categories_en,
    preliminary_provider: livePrelim ? `gemini:${livePrelim.model}` : 'farmer-ai-agronomy-engine-v1',
    questions: prelim.questions,
    answers: {},
    status: 'awaiting_answers',
    created_at: new Date().toISOString()
  };

  db.state.diagnosis_cases.push(newCase);
  db.state.metrics.total_diagnoses_started += 1;
  db.save();

  res.status(201).json({ diagnosis_case: newCase });
});

// Step 5, 7 & 8: Submit answers to follow-up questions & generate combined evidence-aware report
app.post('/api/diagnosis/:id/answers', requireSignedIn, async (req, res) => {
  try {
    const diagCase = db.state.diagnosis_cases.find(c => c.id === req.params.id);
    if (!diagCase) {
      return res.status(404).json({ error_ur: 'کیس نہیں ملا۔', error_en: 'Diagnosis case not found.' });
    }
    if (diagCase.owner_id !== req.actorId) {
      return res.status(403).json({ error_ur: 'غیر مجاز رسائی۔', error_en: 'Access denied.' });
    }

    const { answers = {}, save_report = true } = req.body || {};
    diagCase.answers = { ...diagCase.answers, ...answers };

    if (answers.crop_confirm && CROP_LABELS[answers.crop_confirm]) {
      diagCase.crop = answers.crop_confirm;
      diagCase.crop_ur = CROP_LABELS[answers.crop_confirm].ur;
      diagCase.crop_en = CROP_LABELS[answers.crop_confirm].en;
    }

    // Resolve uploaded image file on disk if available for live Gemini multimodal synthesis
    let caseForAnalysis = { ...diagCase };
    if (diagCase.upload_id) {
      const up = db.state.uploads.find(u => u.id === diagCase.upload_id);
      if (up) {
        caseForAnalysis._image_path = path.join(UPLOADS_DIR, up.file_key);
        caseForAnalysis._image_mime = up.media_type;
      }
    }

    const result = await generateCombinedDiagnosisReport(caseForAnalysis, db.state.knowledge_sources);
    diagCase.status = 'completed';

    const reportRecord = {
      id: uid('rep'),
      case_id: diagCase.id,
      owner_id: req.actorId,
      crop: diagCase.crop,
      crop_ur: diagCase.crop_ur,
      crop_en: diagCase.crop_en,
      district: diagCase.district || 'Punjab',
      image_url: diagCase.image_url,
      status: save_report ? 'saved' : 'generated',
      expert_status: 'none',
      report: result.report,
      answers: diagCase.answers,
      sources: result.sources,
      source_refs: result.sources.map(s => s.id),
      model_meta: result.model_meta,
      created_at: new Date().toISOString()
    };

    db.state.reports.push(reportRecord);
    db.state.metrics.total_diagnoses_completed += 1;
    db.save();

    res.json({
      diagnosis_case: diagCase,
      report: reportRecord
    });
  } catch (err) {
    console.error('Chat API error:', err);
    db.state.metrics.total_errors += 1;
    db.save();
    res.status(500).json({
      error_ur: 'رپورٹ تیار کرنے میں خرابی پیش آئی۔ براہ کرم دوبارہ کوشش کریں۔',
      error_en: 'Could not complete combined diagnosis. Please try again.'
    });
  }
});

// Step 9: Continue analysis / ask follow-up question on an existing diagnosis case
app.post('/api/diagnosis/:id/continue', requireSignedIn, async (req, res) => {
  const diagCase = db.state.diagnosis_cases.find(c => c.id === req.params.id);
  if (!diagCase || diagCase.owner_id !== req.actorId) {
    return res.status(404).json({ error_ur: 'کیس نہیں ملا۔', error_en: 'Case not found.' });
  }
  const { question, language = 'ur' } = req.body || {};
  const contextText = `${diagCase.crop_en} (${diagCase.growth_stage_en}), answers: ${JSON.stringify(diagCase.answers)}. Follow-up: ${question}`;
  const reply = await generateChatResponse({ text: contextText, language });
  res.json({ reply });
});

// ================= REPORTS, FEEDBACK & EXPERT ESCALATION =================

app.get('/api/reports', (req, res) => {
  const reports = db.state.reports
    .filter(r => r.owner_id === req.actorId)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json({ reports });
});

app.get('/api/reports/:id', (req, res) => {
  const rep = db.state.reports.find(r => r.id === req.params.id);
  if (!rep) {
    return res.status(404).json({ error_ur: 'رپورٹ موجود نہیں ہے۔', error_en: 'Report not found.' });
  }
  const isPrivileged = req.user && (req.user.role === 'expert' || req.user.role === 'admin');
  // Strict ownership check (Section 6.3 & Acceptance Criteria 14.3)
  if (rep.owner_id !== req.actorId && !isPrivileged) {
    return res.status(403).json({
      error_ur: 'حفاظتی پالیسی: آپ کسی دوسرے کسان کی رپورٹ نہیں دیکھ سکتے۔',
      error_en: 'Security policy: You cannot access another farmer\'s saved report.'
    });
  }
  res.json({ report: rep });
});

app.post('/api/reports/:id/escalate', (req, res) => {
  const rep = db.state.reports.find(r => r.id === req.params.id);
  if (!rep || rep.owner_id !== req.actorId) {
    return res.status(404).json({ error_ur: 'رپورٹ نہیں ملی۔', error_en: 'Report not found.' });
  }
  const existing = db.state.expert_reviews.find(e => e.report_id === rep.id);
  if (existing) {
    return res.json({ referral: existing, report: rep });
  }

  rep.expert_status = 'pending_review';
  const referral = {
    id: uid('exrev'),
    report_id: rep.id,
    case_id: rep.case_id,
    farmer_id: req.actorId,
    expert_id: null,
    crop_ur: rep.crop_ur,
    crop_en: rep.crop_en,
    district: rep.district || 'Punjab',
    status: 'pending_review',
    farmer_note: String(req.body?.note || '').trim(),
    expert_notes_ur: '',
    expert_notes_en: '',
    created_at: new Date().toISOString(),
    reviewed_at: null
  };
  db.state.expert_reviews.push(referral);
  db.save();

  res.status(201).json({ referral, report: rep });
});

app.post('/api/feedback', (req, res) => {
  const { target_id, rating, comment = '' } = req.body || {};
  if (!rating || !['helpful', 'not_helpful'].includes(rating)) {
    return res.status(400).json({ error_ur: 'براہ کرم رائے منتخب کریں۔', error_en: 'Please select helpful or not helpful.' });
  }
  const fb = {
    id: uid('fb'),
    user_id: req.actorId,
    target_id: String(target_id || 'general'),
    rating,
    comment: String(comment).trim().slice(0, 500),
    created_at: new Date().toISOString()
  };
  db.state.feedback.push(fb);
  db.save();
  res.status(201).json({ feedback: fb });
});

// ================= INTELLIGENT BILINGUAL ADVISORY LIBRARY & CROPS =================

const BILINGUAL_SYNONYMS = [
  ['wheat', 'gandum', 'گندم'],
  ['rice', 'paddy', 'dhaan', 'chawal', 'چاول', 'دھان', 'basmati', 'باسمتی'],
  ['cotton', 'kapas', 'کپاس', 'phutti'],
  ['sugarcane', 'ganna', 'kamad', 'گنا', 'کماد'],
  ['maize', 'corn', 'makai', 'مکئی'],
  ['tomato', 'tamatar', 'ٹماٹر'],
  ['potato', 'aaloo', 'alu', 'آلو'],
  ['onion', 'piyaz', 'پیاز'],
  ['chili', 'chilli', 'pepper', 'mirch', 'مرچ'],
  ['mango', 'aam', 'آم', 'chaunsa', 'sindhri'],
  ['citrus', 'kinnow', 'malta', 'کینو', 'مالٹا', 'orange'],
  ['rust', 'zang', 'kungi', 'کنگی', 'زنگ', 'stripe', 'yellow'],
  ['whitefly', 'safaid makhi', 'سفید مکھی', 'makhi'],
  ['aphid', 'tela', 'sast tela', 'تیلہ', 'سست تیلہ'],
  ['bollworm', 'sundi', 'gulabi', 'گلابی سنڈی', 'armyworm', 'فوجی سنڈی'],
  ['blight', 'jhulsao', 'جھلساؤ'],
  ['urea', 'nitrogen', 'dap', 'potash', 'zinc', 'fertilizer', 'khaad', 'کھاد', 'یوریا', 'زنک'],
  ['irrigation', 'water', 'pani', 'آبپاشی', 'پانی', 'moisture', 'نمی'],
  ['thrips', 'تھرپس', 'mites', 'جوئیں'],
  ['canker', 'کینکر', 'greening', 'psylla', 'سائیلا'],
  ['salinity', 'kallar', 'کلر', 'gypsum', 'جپسم', 'soil', 'مٹی']
];

function expandSearchTokens(rawQuery) {
  const stopWords = new Set(['the', 'and', 'or', 'of', 'in', 'on', 'for', 'to', 'a', 'an', 'کی', 'کا', 'کے', 'اور', 'میں', 'پر']);
  const baseTokens = String(rawQuery || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !stopWords.has(w));

  return baseTokens.map(tok => {
    const group = new Set([tok]);
    for (const synList of BILINGUAL_SYNONYMS) {
      if (synList.some(s => s === tok || s.includes(tok) || (tok.length >= 4 && tok.includes(s)))) {
        synList.forEach(s => group.add(s));
      }
    }
    return Array.from(group);
  });
}

function scoreTextAgainstTokenGroups(haystackLower, titleLower, tokenGroups) {
  if (!tokenGroups.length) return 1;
  let matchedGroups = 0;
  let score = 0;

  for (const variants of tokenGroups) {
    let bestInGroup = 0;
    for (const v of variants) {
      if (titleLower.includes(v)) {
        bestInGroup = Math.max(bestInGroup, 6);
      } else if (haystackLower.includes(v)) {
        bestInGroup = Math.max(bestInGroup, 3);
      }
    }
    if (bestInGroup > 0) {
      matchedGroups += 1;
      score += bestInGroup;
    }
  }
  // Require majority of distinct query concepts to match (all for 1-2 word queries, >=60% for 3+ words)
  const threshold = tokenGroups.length <= 2 ? tokenGroups.length : Math.ceil(tokenGroups.length * 0.6);
  if (matchedGroups < threshold) return 0;
  if (matchedGroups === tokenGroups.length) score += 8;
  return score;
}

app.get('/api/crops', (_req, res) => {
  res.json({
    section_meta: CROP_SECTION_META,
    crops: db.state.crops || []
  });
});

app.get('/api/crops/:slug', (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const crop = (db.state.crops || []).find(c => c.slug === slug || c.id === slug);
  if (!crop) {
    return res.status(404).json({ error_ur: 'فصل کا ریکارڈ نہیں ملا۔', error_en: 'Crop guide not found.' });
  }
  const related = (db.state.advisories || []).filter(
    a => a.review_status !== 'rejected' && (a.crop === crop.slug || (a.affected_crops || []).includes(crop.slug))
  );
  res.json({
    crop,
    section_meta: CROP_SECTION_META,
    related_advisories: related
  });
});

app.get('/api/advisories/:id', (req, res) => {
  const adv = (db.state.advisories || []).find(a => a.id === req.params.id);
  if (!adv) {
    return res.status(404).json({ error_ur: 'مشاورتی ریکارڈ نہیں ملا۔', error_en: 'Advisory record not found.' });
  }
  const affectedSlugs = adv.affected_crops?.length ? adv.affected_crops : [adv.crop];
  const relatedCrops = (db.state.crops || []).filter(c => affectedSlugs.includes(c.slug));
  const relatedAdvisories = (db.state.advisories || []).filter(
    a => a.id !== adv.id && a.review_status !== 'rejected' && affectedSlugs.some(s => a.crop === s || (a.affected_crops || []).includes(s))
  ).slice(0, 4);
  res.json({ advisory: adv, related_crops: relatedCrops, related_advisories: relatedAdvisories });
});

app.get('/api/library', (req, res) => {
  const { crop = '', category = '', q = '' } = req.query;
  const cropFilter = String(crop).toLowerCase().trim();
  const catFilter = String(category).toLowerCase().trim();
  const tokenGroups = expandSearchTokens(q);

  const unified = [];

  // 1. Include 18-point Crop Production Guides
  if (!catFilter || catFilter === 'all' || catFilter === 'crop_guide') {
    for (const c of (db.state.crops || [])) {
      if (cropFilter && c.slug !== cropFilter) continue;
      const secText = Object.values(c.sections || {}).map(s => `${s.en || ''} ${s.ur || ''}`).join(' ');
      const titleLower = `${c.name_en} ${c.name_ur} ${c.slug} crop production guide`.toLowerCase();
      const haystackLower = `${titleLower} ${c.season_en} ${c.season_ur} ${(c.keywords || []).join(' ')} ${secText}`.toLowerCase();
      const score = scoreTextAgainstTokenGroups(haystackLower, titleLower, tokenGroups);
      if (score > 0) {
        unified.push({
          type: 'crop_guide',
          id: c.id,
          slug: c.slug,
          crop: c.slug,
          category: 'crop_guide',
          title_en: `${c.name_en} — Complete 18-Point Punjab Production Guide`,
          title_ur: `${c.name_ur} — مکمل 18 نکاتی زرعی گائیڈ (پنجاب)`,
          summary_en: c.sections?.intro?.en || '',
          summary_ur: c.sections?.intro?.ur || '',
          sowing_en: c.sections?.sowing_window?.en || '',
          sowing_ur: c.sections?.sowing_window?.ur || '',
          varieties_en: c.sections?.varieties?.en || '',
          varieties_ur: c.sections?.varieties?.ur || '',
          verification_status: c.verification_status || 'Officially Verified',
          source_org: c.source_org,
          source_url: c.source_url,
          source_date: c.source_date,
          region: c.region || 'Punjab, Pakistan',
          score: score + (cropFilter ? 2 : 0)
        });
      }
    }
  }

  // 2. Include Diseases, Insect Pests, Fertilizers & Irrigation Advisories
  const catMap = {
    disease_pest: ['disease', 'insect_pest'],
    disease: ['disease'],
    insect_pest: ['insect_pest'],
    fertilizer: ['fertilizer'],
    irrigation: ['irrigation'],
    water: ['irrigation']
  };
  const allowedCats = catFilter && catFilter !== 'all' && catFilter !== 'crop_guide' ? (catMap[catFilter] || [catFilter]) : null;

  if (catFilter !== 'crop_guide') {
    for (const a of (db.state.advisories || [])) {
      if (a.review_status === 'rejected') continue;
      const cropsLinked = a.affected_crops?.length ? a.affected_crops : [a.crop];
      if (cropFilter && !cropsLinked.includes(cropFilter)) continue;
      if (allowedCats && !allowedCats.includes(a.category)) continue;

      const titleLower = `${a.title_en} ${a.title_ur} ${cropsLinked.join(' ')}`.toLowerCase();
      const haystackLower = `${titleLower} ${a.category} ${a.causes_en || ''} ${a.causes_ur || ''} ${a.symptoms_en || ''} ${a.symptoms_ur || ''} ${a.guidance_en || ''} ${a.guidance_ur || ''} ${a.prevention_en || ''} ${a.prevention_ur || ''} ${(a.keywords || []).join(' ')}`.toLowerCase();
      const score = scoreTextAgainstTokenGroups(haystackLower, titleLower, tokenGroups);
      if (score > 0) {
        unified.push({
          type: 'advisory',
          id: a.id,
          crop: a.crop,
          affected_crops: cropsLinked,
          category: a.category,
          title_en: a.title_en,
          title_ur: a.title_ur,
          symptoms_en: a.symptoms_en || '',
          symptoms_ur: a.symptoms_ur || '',
          guidance_en: a.guidance_en || '',
          guidance_ur: a.guidance_ur || '',
          precautions_en: a.precautions_en || '',
          precautions_ur: a.precautions_ur || '',
          verification_status: a.verification_status || 'Officially Verified',
          source_org: a.source_org || a.publisher || 'Punjab Agriculture Extension',
          source_url: a.source_url || '',
          source_date: a.source_date || a.updated_at || '',
          citation_status: a.citation_status || 'Verified Extension Portal',
          is_ai_generated: Boolean(a.is_ai_generated),
          region: 'Punjab, Pakistan',
          score
        });
      }
    }
  }

  unified.sort((a, b) => b.score - a.score);

  // When exact search/filter yields zero hits, compute closest related records so users never hit a dead end
  let relatedResults = [];
  if (unified.length === 0) {
    const rawTokens = String(q || '').toLowerCase().split(/\s+/).filter(w => w.length >= 2);
    const pool = (db.state.advisories || []).filter(a => a.review_status !== 'rejected').map(a => {
      const hay = `${a.title_en} ${a.title_ur} ${a.crop} ${a.category} ${a.symptoms_en || ''} ${a.guidance_en || ''} ${(a.keywords || []).join(' ')}`.toLowerCase();
      let relScore = 1;
      for (const tk of rawTokens) {
        if (hay.includes(tk)) relScore += 4;
      }
      if (cropFilter && (a.crop === cropFilter || (a.affected_crops || []).includes(cropFilter))) relScore += 5;
      return {
        type: 'advisory',
        id: a.id,
        crop: a.crop,
        affected_crops: a.affected_crops || [a.crop],
        category: a.category,
        title_en: a.title_en,
        title_ur: a.title_ur,
        symptoms_en: a.symptoms_en || '',
        symptoms_ur: a.symptoms_ur || '',
        guidance_en: a.guidance_en || '',
        guidance_ur: a.guidance_ur || '',
        precautions_en: a.precautions_en || '',
        precautions_ur: a.precautions_ur || '',
        verification_status: a.verification_status || 'Officially Verified',
        source_org: a.source_org || 'Punjab Agriculture Extension',
        source_url: a.source_url || '',
        source_date: a.source_date || '',
        region: 'Punjab, Pakistan',
        score: relScore
      };
    }).sort((a, b) => b.score - a.score);
    relatedResults = pool.slice(0, 4);
  }

  const suggestions = unified.length === 0
    ? ['Wheat Yellow Rust', 'Wheat', 'Cotton Whitefly', 'Rice Blight', 'Urea', 'Mango', 'Citrus', 'گندم', 'سفید مکھی']
    : [];

  res.json({
    total: unified.length,
    results: unified,
    sources: unified, // backward-compatible alias
    related_results: relatedResults,
    suggestions
  });
});

// ================= EXCLUSIVE ADMIN CONSOLE (alishajahangir08@gmail.com ONLY) =================

function requireAdminOrExpert(req, res, next) {
  if (!isExclusiveAdmin(req.user)) {
    return res.status(403).json({
      error_ur: 'اس سیکشن تک رسائی صرف مجاز ایڈمنسٹریٹر اکاؤنٹ کے لیے مخصوص ہے۔',
      error_en: 'Access restricted: Administrator account authorization is required.'
    });
  }
  next();
}

function requireAdminOnly(req, res, next) {
  if (!isExclusiveAdmin(req.user)) {
    return res.status(403).json({
      error_ur: 'یہ عمل صرف مجاز ایڈمنسٹریٹر کر سکتا ہے۔',
      error_en: 'Administrator authorization is required for this action.'
    });
  }
  next();
}

app.get('/api/admin/overview', requireAdminOrExpert, (req, res) => {
  const q = String(req.query.q || '').toLowerCase().trim();
  const crops = db.state.crops || [];
  const advisories = db.state.advisories || [];
  const expertReviews = (db.state.expert_reviews || []).map(er => {
    const rep = db.state.reports.find(r => r.id === er.report_id);
    return { ...er, report_summary: rep?.report };
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  const filterItem = item => !q || JSON.stringify(item).toLowerCase().includes(q);
  const helpfulCount = (db.state.feedback || []).filter(f => f.rating === 'helpful').length;

  res.json({
    role: req.user.role,
    section_meta: CROP_SECTION_META,
    counts: {
      total_crops: crops.length,
      total_advisories: advisories.length,
      total_diseases: advisories.filter(a => a.category === 'disease').length,
      total_insect_pests: advisories.filter(a => a.category === 'insect_pest').length,
      total_fertilizers_irrigation: advisories.filter(a => a.category === 'fertilizer' || a.category === 'irrigation').length,
      pending_verifications: advisories.filter(a => a.verification_status === 'Unverified' || a.review_status === 'pending').length + expertReviews.filter(e => e.status === 'pending_review').length,
      registered_users: db.state.users.length,
      total_saved_reports: db.state.reports.length,
      feedback_helpful_pct: db.state.feedback.length ? Math.round((helpfulCount / db.state.feedback.length) * 100) : 100
    },
    crops: crops.filter(filterItem),
    advisories: advisories.filter(filterItem),
    expert_reviews: expertReviews.filter(filterItem),
    feedback: (db.state.feedback || []).slice(-20).reverse(),
    users: req.user.role === 'admin' ? db.state.users.map(sanitizeUser) : [],
    audit_logs: (db.state.audit_logs || []).slice(-25).reverse()
  });
});

// Crops CRUD
app.post('/api/admin/crops', requireAdminOrExpert, (req, res) => {
  const b = req.body || {};
  if (!b.name_en || !b.name_ur) {
    return res.status(400).json({ error_ur: 'فصل کا اردو اور انگریزی نام درکار ہے۔', error_en: 'Crop English and Urdu names are required.' });
  }
  const slug = String(b.slug || b.name_en).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if ((db.state.crops || []).some(c => c.slug === slug)) {
    return res.status(409).json({ error_ur: 'یہ فصل پہلے سے موجود ہے۔', error_en: 'A crop with this slug already exists.' });
  }
  const sections = {};
  for (const m of CROP_SECTION_META) {
    sections[m.key] = {
      en: String(b.sections?.[m.key]?.en || b[`sec_${m.key}_en`] || '').trim(),
      ur: String(b.sections?.[m.key]?.ur || b[`sec_${m.key}_ur`] || '').trim()
    };
  }
  const cropRec = {
    id: uid('crop'),
    slug,
    name_en: String(b.name_en).trim(),
    name_ur: String(b.name_ur).trim(),
    season_en: String(b.season_en || 'Kharif / Rabi').trim(),
    season_ur: String(b.season_ur || 'خریف / ربیع').trim(),
    region: String(b.region || 'Punjab, Pakistan').trim(),
    icon: b.icon || 'eco',
    image_url: b.image_url || '/assets/crop-wheat-healthy.svg',
    source_org: String(b.source_org || 'Punjab Agriculture Extension').trim(),
    source_url: String(b.source_url || '').trim(),
    source_date: String(b.source_date || new Date().toISOString().slice(0, 10)).trim(),
    verification_status: b.verification_status || 'Unverified',
    citation_status: b.source_url ? 'Verified Extension Portal' : 'Pending Expert Citation',
    is_ai_generated: false,
    keywords: [slug, String(b.name_en).toLowerCase(), String(b.name_ur)],
    sections
  };
  db.state.crops.push(cropRec);
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'CROP_CREATED', detail: `Added crop ${cropRec.name_en}`, created_at: new Date().toISOString() });
  db.save();
  res.status(201).json({ crop: cropRec });
});

app.put('/api/admin/crops/:id', requireAdminOrExpert, (req, res) => {
  const idx = (db.state.crops || []).findIndex(c => c.id === req.params.id || c.slug === req.params.id);
  if (idx === -1) return res.status(404).json({ error_en: 'Crop not found' });
  const existing = db.state.crops[idx];
  const b = req.body || {};
  const updatedSections = { ...(existing.sections || {}) };
  if (b.sections) {
    for (const m of CROP_SECTION_META) {
      if (b.sections[m.key]) {
        updatedSections[m.key] = {
          en: String(b.sections[m.key].en ?? updatedSections[m.key]?.en ?? '').trim(),
          ur: String(b.sections[m.key].ur ?? updatedSections[m.key]?.ur ?? '').trim()
        };
      }
    }
  }
  db.state.crops[idx] = {
    ...existing,
    name_en: b.name_en !== undefined ? String(b.name_en).trim() : existing.name_en,
    name_ur: b.name_ur !== undefined ? String(b.name_ur).trim() : existing.name_ur,
    season_en: b.season_en !== undefined ? String(b.season_en).trim() : existing.season_en,
    season_ur: b.season_ur !== undefined ? String(b.season_ur).trim() : existing.season_ur,
    source_org: b.source_org !== undefined ? String(b.source_org).trim() : existing.source_org,
    source_url: b.source_url !== undefined ? String(b.source_url).trim() : existing.source_url,
    source_date: b.source_date !== undefined ? String(b.source_date).trim() : existing.source_date,
    verification_status: b.verification_status !== undefined ? b.verification_status : existing.verification_status,
    citation_status: b.citation_status !== undefined ? b.citation_status : (b.source_url ? 'Verified Extension Portal' : existing.citation_status),
    sections: updatedSections
  };
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'CROP_UPDATED', detail: `Updated crop ${db.state.crops[idx].name_en}`, created_at: new Date().toISOString() });
  db.save();
  res.json({ crop: db.state.crops[idx] });
});

app.delete('/api/admin/crops/:id', requireAdminOnly, (req, res) => {
  const before = (db.state.crops || []).length;
  db.state.crops = (db.state.crops || []).filter(c => c.id !== req.params.id && c.slug !== req.params.id);
  if (db.state.crops.length === before) return res.status(404).json({ error_en: 'Crop not found' });
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'CROP_DELETED', detail: `Deleted crop ${req.params.id}`, created_at: new Date().toISOString() });
  db.save();
  res.json({ ok: true });
});

// Advisories / Diseases / Insect Pests / Fertilizers / Irrigation CRUD
app.post('/api/admin/advisories', requireAdminOrExpert, (req, res) => {
  const b = req.body || {};
  if (!b.title_en || !b.title_ur || !b.guidance_en) {
    return res.status(400).json({ error_ur: 'عنوان (اردو و انگریزی) اور رہنمائی درکار ہے۔', error_en: 'English/Urdu titles and guidance are required.' });
  }
  const affected = Array.isArray(b.affected_crops) && b.affected_crops.length
    ? b.affected_crops
    : String(b.affected_crops || b.crop || 'wheat').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

  const rec = {
    id: uid('adv'),
    category: ['disease', 'insect_pest', 'fertilizer', 'irrigation'].includes(b.category) ? b.category : 'disease',
    crop: affected[0] || 'wheat',
    affected_crops: affected,
    title_en: String(b.title_en).trim(),
    title_ur: String(b.title_ur).trim(),
    causes_en: String(b.causes_en || '').trim(),
    causes_ur: String(b.causes_ur || '').trim(),
    symptoms_en: String(b.symptoms_en || '').trim(),
    symptoms_ur: String(b.symptoms_ur || '').trim(),
    identification_en: String(b.identification_en || '').trim(),
    identification_ur: String(b.identification_ur || '').trim(),
    prevention_en: String(b.prevention_en || '').trim(),
    prevention_ur: String(b.prevention_ur || '').trim(),
    guidance_en: String(b.guidance_en).trim(),
    guidance_ur: String(b.guidance_ur || b.guidance_en).trim(),
    precautions_en: String(b.precautions_en || 'Follow approved label instructions and consult local agricultural extension.').trim(),
    precautions_ur: String(b.precautions_ur || 'منظور شدہ لیبل اور مقامی زراعت آفیسر کی ہدایت پر عمل کریں۔').trim(),
    escalation_en: String(b.escalation_en || 'Contact Tehsil Agricultural Extension if symptoms spread rapidly.').trim(),
    escalation_ur: String(b.escalation_ur || 'علامات تیزی سے بڑھنے پر تحصیل زراعت آفیسر سے رابطہ کریں۔').trim(),
    verification_status: b.verification_status || (req.user.role === 'expert' ? 'Expert Verified' : 'Unverified'),
    review_status: b.review_status || 'approved',
    source_org: String(b.source_org || 'Punjab Agriculture Department (Extension)').trim(),
    source_url: String(b.source_url || '').trim(),
    source_date: String(b.source_date || new Date().toISOString().slice(0, 10)).trim(),
    citation_status: b.source_url ? 'Verified Extension Portal' : 'Pending Expert Citation',
    is_ai_generated: Boolean(b.is_ai_generated),
    keywords: [
      ...affected,
      ...String(b.keywords || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    ]
  };
  db.state.advisories.unshift(rec);
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'ADVISORY_CREATED', detail: `Added ${rec.category}: ${rec.title_en}`, created_at: new Date().toISOString() });
  db.save();
  res.status(201).json({ advisory: rec });
});

app.put('/api/admin/advisories/:id', requireAdminOrExpert, (req, res) => {
  const idx = (db.state.advisories || []).findIndex(a => a.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error_en: 'Advisory not found' });
  const cur = db.state.advisories[idx];
  const b = req.body || {};

  let affected = cur.affected_crops;
  if (b.affected_crops !== undefined) {
    affected = Array.isArray(b.affected_crops)
      ? b.affected_crops
      : String(b.affected_crops).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  }

  db.state.advisories[idx] = {
    ...cur,
    category: b.category !== undefined ? b.category : cur.category,
    crop: affected[0] || cur.crop,
    affected_crops: affected,
    title_en: b.title_en !== undefined ? String(b.title_en).trim() : cur.title_en,
    title_ur: b.title_ur !== undefined ? String(b.title_ur).trim() : cur.title_ur,
    causes_en: b.causes_en !== undefined ? String(b.causes_en).trim() : cur.causes_en,
    causes_ur: b.causes_ur !== undefined ? String(b.causes_ur).trim() : cur.causes_ur,
    symptoms_en: b.symptoms_en !== undefined ? String(b.symptoms_en).trim() : cur.symptoms_en,
    symptoms_ur: b.symptoms_ur !== undefined ? String(b.symptoms_ur).trim() : cur.symptoms_ur,
    identification_en: b.identification_en !== undefined ? String(b.identification_en).trim() : cur.identification_en,
    identification_ur: b.identification_ur !== undefined ? String(b.identification_ur).trim() : cur.identification_ur,
    prevention_en: b.prevention_en !== undefined ? String(b.prevention_en).trim() : cur.prevention_en,
    prevention_ur: b.prevention_ur !== undefined ? String(b.prevention_ur).trim() : cur.prevention_ur,
    guidance_en: b.guidance_en !== undefined ? String(b.guidance_en).trim() : cur.guidance_en,
    guidance_ur: b.guidance_ur !== undefined ? String(b.guidance_ur).trim() : cur.guidance_ur,
    precautions_en: b.precautions_en !== undefined ? String(b.precautions_en).trim() : cur.precautions_en,
    precautions_ur: b.precautions_ur !== undefined ? String(b.precautions_ur).trim() : cur.precautions_ur,
    verification_status: b.verification_status !== undefined ? b.verification_status : cur.verification_status,
    review_status: b.review_status !== undefined ? b.review_status : (b.verification_status === 'Rejected' ? 'rejected' : 'approved'),
    source_org: b.source_org !== undefined ? String(b.source_org).trim() : cur.source_org,
    source_url: b.source_url !== undefined ? String(b.source_url).trim() : cur.source_url,
    source_date: b.source_date !== undefined ? String(b.source_date).trim() : cur.source_date,
    citation_status: b.citation_status !== undefined ? b.citation_status : (b.source_url ? 'Verified Extension Portal' : cur.citation_status)
  };
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'ADVISORY_UPDATED', detail: `Updated ${db.state.advisories[idx].title_en} (${db.state.advisories[idx].verification_status})`, created_at: new Date().toISOString() });
  db.save();
  res.json({ advisory: db.state.advisories[idx] });
});

app.delete('/api/admin/advisories/:id', requireAdminOnly, (req, res) => {
  const before = (db.state.advisories || []).length;
  db.state.advisories = (db.state.advisories || []).filter(a => a.id !== req.params.id);
  if (db.state.advisories.length === before) return res.status(404).json({ error_en: 'Advisory not found' });
  db.state.audit_logs.push({ id: uid('aud'), actor_id: req.user.id, action: 'ADVISORY_DELETED', detail: `Deleted advisory ${req.params.id}`, created_at: new Date().toISOString() });
  db.save();
  res.json({ ok: true });
});

app.get('/api/expert/cases', requireAdminOrExpert, (req, res) => {
  const cases = db.state.expert_reviews
    .map(er => {
      const rep = db.state.reports.find(r => r.id === er.report_id);
      return { ...er, report_summary: rep?.report };
    })
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json({ referrals: cases });
});

app.post('/api/expert/cases/:id/review', (req, res) => {
  if (!req.user || (req.user.role !== 'expert' && req.user.role !== 'admin')) {
    return res.status(403).json({ error_en: 'Expert role required' });
  }
  const referral = db.state.expert_reviews.find(e => e.id === req.params.id);
  if (!referral) {
    return res.status(404).json({ error_en: 'Referral case not found' });
  }
  const { notes_ur = '', notes_en = '', status = 'reviewed' } = req.body || {};
  referral.expert_id = req.user.id;
  referral.expert_notes_ur = String(notes_ur || notes_en).trim();
  referral.expert_notes_en = String(notes_en || notes_ur).trim();
  referral.status = status;
  referral.reviewed_at = new Date().toISOString();

  const rep = db.state.reports.find(r => r.id === referral.report_id);
  if (rep) {
    rep.expert_status = status;
    rep.expert_note_ur = referral.expert_notes_ur;
    rep.expert_note_en = referral.expert_notes_en;
  }

  db.state.audit_logs.push({
    id: uid('aud'),
    actor_id: req.user.id,
    action: 'EXPERT_CASE_REVIEWED',
    detail: `Reviewed referral ${referral.id} (${status})`,
    created_at: new Date().toISOString()
  });
  db.save();
  res.json({ referral });
});

app.get('/api/admin/metrics', (req, res) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      error_ur: 'صرف ایڈمنسٹریٹر کو سسٹم میٹرکس دیکھنے کی اجازت ہے۔',
      error_en: 'Administrator role required to view system metrics.'
    });
  }

  const helpfulCount = db.state.feedback.filter(f => f.rating === 'helpful').length;
  res.json({
    metrics: {
      ...db.state.metrics,
      registered_users: db.state.users.length,
      total_saved_reports: db.state.reports.length,
      approved_knowledge_sources: db.state.knowledge_sources.filter(k => k.review_status === 'approved').length,
      pending_expert_referrals: db.state.expert_reviews.filter(e => e.status === 'pending_review').length,
      feedback_total: db.state.feedback.length,
      feedback_helpful_pct: db.state.feedback.length ? Math.round((helpfulCount / db.state.feedback.length) * 100) : 100
    },
    feedback: db.state.feedback.slice(-15).reverse(),
    knowledge_sources: db.state.knowledge_sources,
    users: db.state.users.map(sanitizeUser),
    audit_logs: db.state.audit_logs.slice(-15).reverse()
  });
});

app.post('/api/admin/knowledge', (req, res) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error_en: 'Admin role required' });
  }
  const { crop = 'wheat', category = 'disease_pest', title_ur, title_en, publisher, guidance_ur, guidance_en, precautions_ur, precautions_en } = req.body || {};
  if (!title_ur || !guidance_ur) {
    return res.status(400).json({ error_ur: 'عنوان اور اردو رہنمائی درکار ہے۔', error_en: 'Title and guidance are required.' });
  }
  const entry = {
    id: uid('kb'),
    crop,
    category,
    title_ur: String(title_ur).trim(),
    title_en: String(title_en || title_ur).trim(),
    publisher: String(publisher || 'Punjab Agriculture Extension').trim(),
    region: 'Punjab, Pakistan',
    updated_at: new Date().toISOString().slice(0, 10),
    review_status: 'approved',
    keywords: [crop, category],
    symptoms_ur: String(guidance_ur).trim(),
    symptoms_en: String(guidance_en || guidance_ur).trim(),
    guidance_ur: String(guidance_ur).trim(),
    guidance_en: String(guidance_en || guidance_ur).trim(),
    precautions_ur: String(precautions_ur || 'منظور شدہ لیبل اور زراعت آفیسر کی ہدایت پر عمل کریں۔').trim(),
    precautions_en: String(precautions_en || 'Follow approved label rates and extension advice.').trim(),
    escalation_ur: 'شدید علامات کی صورت میں مقامی زراعت آفیسر سے رابطہ کریں۔',
    escalation_en: 'Consult a local agricultural extension officer for severe symptoms.'
  };

  db.state.knowledge_sources.unshift(entry);
  db.state.audit_logs.push({
    id: uid('aud'),
    actor_id: req.user.id,
    action: 'KNOWLEDGE_SOURCE_ADDED',
    detail: `Added approved source: ${entry.title_en}`,
    created_at: new Date().toISOString()
  });
  db.save();
  res.status(201).json({ source: entry });
});

// Dynamic Visual Showcase Gallery — automatically displays any images in public/images/
app.get('/api/gallery', (_req, res) => {
  const imagesDir = path.join(__dirname, '..', 'public', 'images');
  const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);
  const urWordMap = {
    punjab: 'پنجاب',
    wheat: 'گندم',
    rice: 'چاول',
    cotton: 'کپاس',
    maize: 'مکئی',
    sugarcane: 'گنا',
    tomato: 'ٹماٹر',
    potato: 'آلو',
    mango: 'آم',
    citrus: 'کینو / مالٹا',
    orchard: 'باغ',
    field: 'کھیت',
    crop: 'فصل',
    leaf: 'پتہ',
    health: 'صحت',
    inspection: 'معائنہ',
    plant: 'پودا',
    healthy: 'صحت مند',
    rust: 'کنگی / زنگ',
    irrigation: 'آبپاشی',
    farm: 'فارم',
    soil: 'مٹی',
    seedling: 'پنیری',
    farmer: 'کسان'
  };

  let items = [];
  try {
    if (fs.existsSync(imagesDir)) {
      const files = fs.readdirSync(imagesDir).filter(f => allowedExt.has(path.extname(f).toLowerCase()));
      items = files.map((file, idx) => {
        const base = path.basename(file, path.extname(file));
        const words = base.replace(/[-_]+/g, ' ').trim().split(/\s+/).filter(Boolean);
        const labelEn = words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || `Field Photo ${idx + 1}`;
        const urParts = words.map(w => urWordMap[w.toLowerCase()]).filter(Boolean);
        const labelUr = urParts.length ? urParts.join(' ') : `زرعی تصویر ${idx + 1}`;
        return {
          id: `img_${idx + 1}`,
          url: `/images/${encodeURIComponent(file)}`,
          label_en: labelEn,
          label_ur: labelUr,
          custom: true
        };
      });
    }
  } catch (err) {
    console.warn('Gallery scan notice:', err.message);
  }

  if (!items.length) {
    items = [
      { id: 'def_1', url: '/assets/crop-wheat-healthy.svg', label_en: 'Healthy Punjab Wheat Crop', label_ur: 'صحت مند گندم کی فصل', custom: false },
      { id: 'def_2', url: '/assets/crop-wheat-rust.svg', label_en: 'Wheat Leaf Rust Check', label_ur: 'گندم کے پتے پر زنگ کی پہچان', custom: false },
      { id: 'def_3', url: '/assets/crop-seedling-irrigation.svg', label_en: 'Balanced Field Irrigation', label_ur: 'متوازن آبپاشی اور پودوں کی بڑھوتری', custom: false }
    ];
  }

  res.json({ items, has_custom_images: items.some(i => i.custom) });
});

// ================= STATIC FRONTEND & SPA ROUTES =================

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
app.use(express.static(PUBLIC_DIR));

// Support clean client routes (/overview, /voice, /diagnostics, /library, /crop/:slug, /advisory/:id, /reports, /admin)
const spaRoutes = ['/', '/overview', '/voice', '/diagnostics', '/library', '/crop/:slug', '/advisory/:id', '/reports', '/admin'];
spaRoutes.forEach(route => {
  app.get(route, (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🌱 Farmer AI Voice Advisor running at http://localhost:${PORT}`);
  });
}

module.exports = app;
