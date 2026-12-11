/**
 * Farmer AI — Full-Stack Client Application
 */

const state = {
  lang: localStorage.getItem('fai_lang') || 'ur',
  theme: localStorage.getItem('fai_theme') || 'light',
  autoSpeak: true,
  voiceChatMode: false,
  pendingChatPhoto: null, // { url, name }
  galleryItems: [],
  currentView: 'home',
  currentDetail: null, // { type: 'crop'|'advisory', id }
  adminTab: 'crops',
  adminSearch: '',
  adminData: null,
  cameraTarget: 'chat', // 'chat' | 'diagnostics'
  cameraStream: null,
  cameraPermissionGranted: false,
  micStream: null,
  user: null,
  dashboard: null,
  activeFieldId: 'fld_wheat_a1',
  activeConversationId: null,
  messages: [],
  conversations: [],
  // Voice recorder state
  isRecording: false,
  recordingSeconds: 0,
  recordingTimerId: null,
  mediaRecorder: null,
  audioChunks: [],
  speechRec: null,
  liveSpeechDraft: '',
  // Interactive Crop Diagnosis state (preserved across language switches!)
  diag: {
    step: 1, // 1=upload, 2=questions, 4=report
    uploadId: null,
    sampleImageUrl: null,
    previewUrl: null,
    fileMeta: '',
    qualityWarningsUr: [],
    qualityWarningsEn: [],
    caseData: null,
    answers: {},
    reportRecord: null
  }
};

function t(key) {
  const dict = window.FAI_I18N[state.lang] || window.FAI_I18N.ur;
  return dict[key] || key;
}

function pickBi(obj, baseKey) {
  if (!obj) return '';
  const val = state.lang === 'ur' ? obj[`${baseKey}_ur`] : obj[`${baseKey}_en`];
  return val !== undefined && val !== '' ? val : (obj[`${baseKey}_en`] || obj[`${baseKey}_ur`] || '');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msgUr, msgEn, tone = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const msg = state.lang === 'ur' ? (msgUr || msgEn) : (msgEn || msgUr);
  const el = document.createElement('div');
  const borderCls = tone === 'error' ? 'border-red-400 bg-red-950/90 text-red-100' : 'border-brand-leaf botanical-card text-botanical-main';
  el.className = `pointer-events-auto rounded-xl border p-3.5 text-xs shadow-xl flex items-center justify-between gap-2 ${borderCls}`;
  el.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="opacity-70 hover:opacity-100">✕</button>`;
  el.querySelector('button').onclick = () => el.remove();
  container.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.remove(); }, 4600);
}

// ================= THEME & LOGO ADAPTATION =================

function applyTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  localStorage.setItem('fai_theme', state.theme);
  const isDark = state.theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);

  const icon = document.getElementById('theme-icon');
  if (icon) icon.textContent = isDark ? 'light_mode' : 'dark_mode';

  // Dynamically swap header & footer logo assets to match dark or light botanical theme
  const emblemSrc = isDark ? '/assets/logo-emblem-dark.png' : '/assets/logo-emblem-light.png';
  ['header-logo-emblem', 'footer-logo-emblem'].forEach(id => {
    const img = document.getElementById(id);
    if (img) img.src = emblemSrc;
  });
}

function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
}

// ================= BILINGUAL URDU / ENGLISH & RTL ENGINE =================

function setLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'ur';
  localStorage.setItem('fai_lang', state.lang);
  const isUr = state.lang === 'ur';

  document.documentElement.lang = isUr ? 'ur' : 'en';
  document.documentElement.dir = isUr ? 'rtl' : 'ltr';

  const btnUr = document.getElementById('btn-lang-ur');
  const btnEn = document.getElementById('btn-lang-en');
  if (btnUr && btnEn) {
    btnUr.className = isUr ? 'rounded-full botanical-pill-active px-3 py-1 text-xs transition-all' : 'rounded-full text-botanical-muted px-3 py-1 text-xs hover:text-botanical-main transition-all';
    btnEn.className = !isUr ? 'rounded-full botanical-pill-active px-3 py-1 text-xs transition-all' : 'rounded-full text-botanical-muted px-3 py-1 text-xs hover:text-botanical-main transition-all';
  }

  // Update static data-i18n labels
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    el.setAttribute('placeholder', t(key));
  });

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    const val = t(key);
    el.setAttribute('title', val);
    el.setAttribute('aria-label', val);
  });

  translateSelectOptions();
  updateHeaderUserUI();

  // Re-render dynamic components without losing progress
  if (state.dashboard) renderDashboard(state.dashboard);
  renderGalleryShowcase();
  renderChatMessages();
  renderVoiceSidebar();
  if (state.diag.step === 2 && state.diag.caseData) renderDiagnosisQuestions();
  if (state.diag.step === 4 && state.diag.reportRecord) renderDiagnosisReport(state.diag.reportRecord);
  if (state.currentView === 'library') loadAdvisoryLibrary();
  if (state.currentView === 'detail' && state.currentDetail) {
    if (state.currentDetail.type === 'crop') openCropDetail(state.currentDetail.id, false);
    else openAdvisoryDetail(state.currentDetail.id, false);
  }
  if (state.currentView === 'admin') loadAdminAndExpertView();
}

// ================= NAVIGATION & ROUTING =================

function navigateTo(view, evt = null, opts = {}) {
  if (evt && evt.preventDefault) evt.preventDefault();
  const validViews = ['home', 'overview', 'voice', 'diagnostics', 'library', 'detail', 'admin'];
  if (!validViews.includes(view)) view = 'home';

  // Strict Navigation Flow: Landing Page -> Authentication -> Dashboard -> Feature Tabs
  if (!state.user && view !== 'home') {
    view = 'home';
    openAuthModal();
    showToast('ڈیش بورڈ اور زرعی سہولیات استعمال کرنے کے لیے پہلے لاگ ان کریں۔', 'Please sign in first to access the Dashboard and tools.');
  }

  state.currentView = view;

  const urlMap = {
    home: '/',
    overview: '/overview',
    voice: '/voice',
    diagnostics: '/diagnostics',
    library: '/library',
    admin: '/admin'
  };
  if (urlMap[view] && window.location.pathname !== urlMap[view]) {
    window.history.pushState({ view }, '', urlMap[view]);
  }

  const homeEl = document.getElementById('view-home');
  const shellEl = document.getElementById('workspace-shell');

  if (view === 'home') {
    homeEl.classList.remove('hidden');
    homeEl.classList.remove('view-enter');
    void homeEl.offsetWidth;
    homeEl.classList.add('view-enter');
    shellEl.classList.add('hidden');
    shellEl.classList.remove('flex');
  } else {
    homeEl.classList.add('hidden');
    shellEl.classList.remove('hidden');
    shellEl.classList.add('flex');
    ['overview', 'voice', 'diagnostics', 'library', 'detail', 'admin'].forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (el) {
        const show = v === view;
        el.classList.toggle('hidden', !show);
        if (show) {
          el.classList.remove('view-enter');
          void el.offsetWidth;
          el.classList.add('view-enter');
        }
      }
    });
  }

  // Highlight active top nav pill & left rail icon
  const navHighlight = view === 'detail' ? 'library' : view;
  document.querySelectorAll('.nav-pill').forEach(btn => {
    const active = btn.getAttribute('data-nav') === navHighlight;
    btn.className = active
      ? 'nav-pill shrink-0 mobile-tap rounded-full px-4 py-2 text-xs sm:text-sm botanical-pill-active transition-all'
      : 'nav-pill shrink-0 mobile-tap rounded-full px-4 py-2 text-xs sm:text-sm text-botanical-muted hover:text-botanical-main transition-all';
  });
  document.querySelectorAll('.rail-btn').forEach(btn => {
    const active = btn.getAttribute('data-rail') === navHighlight;
    btn.className = active
      ? 'rail-btn inline-flex items-center justify-center w-10 h-10 rounded-full botanical-pill-active transition-all'
      : 'rail-btn inline-flex items-center justify-center w-10 h-10 rounded-full text-botanical-muted hover:text-botanical-main transition-all';
  });
  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    const active = btn.getAttribute('data-mobile-nav') === navHighlight;
    const isHidden = btn.classList.contains('hidden');
    btn.className = `${isHidden ? 'hidden ' : ''}mobile-nav-btn inline-flex items-center justify-center w-11 h-11 rounded-full transition-all ${active ? 'botanical-pill-active shadow-sm' : 'text-botanical-muted hover:text-botanical-main'}`;
  });

  if (view === 'overview') fetchDashboard();
  if (view === 'voice') {
    fetchConversations();
    if (opts.focusInput) setTimeout(() => document.getElementById('chat-text-input')?.focus(), 120);
    if (opts.autoFocusMic) setTimeout(() => document.getElementById('voice-orb-btn')?.focus(), 120);
  }
  if (view === 'library') {
    if (opts.category) {
      const catSel = document.getElementById('lib-cat-filter');
      if (catSel) catSel.value = opts.category;
    }
    loadAdvisoryLibrary();
  }
  if (view === 'admin') loadAdminAndExpertView();

  window.scrollTo({ top: 0, behavior: 'smooth' });
  return false;
}

window.addEventListener('popstate', () => {
  const path = window.location.pathname.replace(/^\//, '') || 'home';
  navigateTo(path === '' ? 'home' : path);
});

function translateSelectOptions() {
  const isUr = state.lang === 'ur';
  const autoDetectLbl = isUr ? 'معلوم نہیں / تصویر سے خود پہچانیں' : 'Not Sure / Auto-Detect from Photo';
  const maps = {
    'diag-crop': {
      unknown: autoDetectLbl,
      wheat: isUr ? 'گندم' : 'Wheat',
      cotton: isUr ? 'کپاس' : 'Cotton',
      rice: isUr ? 'چاول / دھان' : 'Rice',
      maize: isUr ? 'مکئی' : 'Maize',
      sugarcane: isUr ? 'گنا / کماد' : 'Sugarcane',
      vegetables: isUr ? 'سبزیاں / پودے / پھول' : 'Vegetables / Plants / Flowers'
    },
    'diag-part': {
      unknown: autoDetectLbl,
      leaves: isUr ? 'پتے' : 'Leaves',
      stem: isUr ? 'تنا / شاخیں' : 'Stem / Branches',
      fruit_grain: isUr ? 'سٹہ / پھل / پھول' : 'Grain / Fruit / Flower',
      roots: isUr ? 'جڑیں' : 'Roots',
      whole_plant: isUr ? 'پورا پودا' : 'Whole Plant'
    },
    'diag-stage': {
      unknown: autoDetectLbl,
      seedling: isUr ? 'ابتدائی اگاؤ' : 'Seedling',
      vegetative: isUr ? 'بڑھوتری / شگوفے' : 'Vegetative / Tillering',
      booting: isUr ? 'گوبھ کا مرحلہ' : 'Booting',
      flowering: isUr ? 'پھول / سٹہ نکلنا' : 'Flowering / Heading',
      fruiting: isUr ? 'دانہ / پھل بننا' : 'Grain Fill / Fruiting'
    },
    'lib-crop-filter': {
      '': isUr ? 'تمام فصلیں' : 'All Crops',
      wheat: isUr ? 'گندم' : 'Wheat',
      rice: isUr ? 'چاول / دھان' : 'Rice',
      cotton: isUr ? 'کپاس' : 'Cotton',
      sugarcane: isUr ? 'گنا / کماد' : 'Sugarcane',
      maize: isUr ? 'مکئی' : 'Maize',
      tomato: isUr ? 'ٹماٹر' : 'Tomato',
      potato: isUr ? 'آلو' : 'Potato',
      onion: isUr ? 'پیاز' : 'Onion',
      chili: isUr ? 'مرچ' : 'Chili',
      mango: isUr ? 'آم' : 'Mango',
      citrus: isUr ? 'کینو / مالٹا' : 'Citrus (Kinnow)',
      rose: isUr ? 'گلاب' : 'Rose',
      ornamental: isUr ? 'گھریلو اور سجاوٹی پودے' : 'Indoor & Ornamental Plants'
    },
    'lib-cat-filter': {
      '': isUr ? 'تمام شعبے' : 'All Categories',
      crop_guide: isUr ? 'مکمل 18 نکاتی فصل گائیڈز' : 'Crop Production Guides (18-Point)',
      disease: isUr ? 'بیماریاں' : 'Diseases',
      insect_pest: isUr ? 'نقصان دہ کیڑے' : 'Insect Pests',
      fertilizer: isUr ? 'کھاد اور زمین' : 'Fertilizers & Soil',
      irrigation: isUr ? 'آبپاشی' : 'Irrigation'
    }
  };
  Object.entries(maps).forEach(([selId, optMap]) => {
    const sel = document.getElementById(selId);
    if (!sel) return;
    Array.from(sel.options).forEach(opt => {
      if (optMap[opt.value] !== undefined) opt.textContent = optMap[opt.value];
    });
  });
}

// ================= AUTH & ROLES =================

async function initSession() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    state.user = data.authenticated ? (data.user || null) : null;
    updateHeaderUserUI();
  } catch (err) {
    console.warn('Session init warning:', err);
  }
}

function updateAuthGates() {
  const signedIn = Boolean(state.user);
  const voiceGate = document.getElementById('voice-auth-gate');
  const voiceMain = document.getElementById('voice-main-content');
  if (voiceGate && voiceMain) {
    voiceGate.classList.toggle('hidden', signedIn);
    voiceMain.classList.toggle('hidden', !signedIn);
  }
  const diagGate = document.getElementById('diag-auth-gate');
  const diagMain = document.getElementById('diag-main-content');
  if (diagGate && diagMain) {
    diagGate.classList.toggle('hidden', signedIn);
    diagMain.classList.toggle('hidden', !signedIn);
  }
}

function handleLandingPrimaryCta() {
  if (!state.user) {
    openAuthModal();
  } else {
    navigateTo('overview');
  }
}

function handleLandingSecondaryCta() {
  if (!state.user) {
    openAuthModal();
  } else {
    navigateTo('voice', null, { autoFocusMic: true });
  }
}

function updateHeaderUserUI() {
  const lbl = document.getElementById('header-user-label');
  const signedActions = document.getElementById('signed-in-actions');
  const adminNavBtn = document.getElementById('nav-admin-btn');
  const primaryTextNav = document.getElementById('primary-text-nav');
  const mobileIconNav = document.getElementById('mobile-icon-nav');
  const heroCtaLbl = document.getElementById('hero-cta-primary-lbl');
  const signedIn = Boolean(state.user);

  if (signedIn) {
    const displayName = state.lang === 'ur' ? (state.user.name_ur || state.user.name) : state.user.name;
    if (lbl) lbl.textContent = displayName;
    if (signedActions) signedActions.classList.remove('hidden');
    if (heroCtaLbl) heroCtaLbl.textContent = t('hero_cta_dash');
  } else {
    if (lbl) lbl.textContent = t('auth_signin');
    if (signedActions) signedActions.classList.add('hidden');
    if (heroCtaLbl) heroCtaLbl.textContent = t('hero_cta_get_started');
  }

  // Hide internal workspace tabs on Landing Page until authenticated
  if (primaryTextNav) {
    primaryTextNav.classList.toggle('md:flex', signedIn);
    primaryTextNav.classList.toggle('hidden', true);
  }
  if (mobileIconNav) {
    mobileIconNav.classList.toggle('flex', signedIn);
    mobileIconNav.classList.toggle('hidden', !signedIn);
  }

  const isExclusiveAdmin = Boolean(state.user && state.user.is_exclusive_admin);
  if (adminNavBtn) {
    adminNavBtn.classList.toggle('hidden', !isExclusiveAdmin);
  }
  const mobileAdminBtn = document.getElementById('mobile-nav-admin-btn');
  if (mobileAdminBtn) {
    mobileAdminBtn.classList.toggle('hidden', !isExclusiveAdmin);
  }

  updateAuthGates();
}

function openAuthModal() {
  document.getElementById('auth-modal')?.classList.remove('hidden');
  initGoogleSignInButton();
}
function closeAuthModal() { document.getElementById('auth-modal')?.classList.add('hidden'); }

let googleClientIdCache = '';
let googleBtnRendered = false;

async function initGoogleSignInButton() {
  try {
    if (!googleClientIdCache) {
      const res = await fetch('/api/auth/config');
      const cfg = await res.json();
      googleClientIdCache = cfg.google_client_id || '';
    }
    if (!googleClientIdCache) return;
    const wrap = document.getElementById('google-signin-wrap');
    const target = document.getElementById('google-signin-btn');
    if (!wrap || !target) return;

    const tryRender = (attempts = 0) => {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        if (!googleBtnRendered) {
          window.google.accounts.id.initialize({
            client_id: googleClientIdCache,
            callback: handleGoogleCredentialResponse
          });
          target.innerHTML = '';
          window.google.accounts.id.renderButton(target, {
            theme: state.theme === 'dark' ? 'filled_black' : 'outline',
            size: 'large',
            shape: 'pill',
            text: 'continue_with',
            width: 300
          });
          googleBtnRendered = true;
        }
        wrap.classList.remove('hidden');
      } else if (attempts < 12) {
        setTimeout(() => tryRender(attempts + 1), 250);
      }
    };
    tryRender();
  } catch (err) {
    console.warn('Google Sign-In init notice:', err);
  }
}

async function handleGoogleCredentialResponse(response) {
  if (!response || !response.credential) return;
  try {
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential })
    });
    const data = await res.json();
    if (!res.ok) {
      return showToast(data.error_ur, data.error_en, 'error');
    }
    state.user = data.user;
    updateHeaderUserUI();
    closeAuthModal();
    await fetchDashboard();
    await fetchConversations();
    navigateTo('overview');
    showToast('گوگل اکاؤنٹ سے کامیابی سے لاگ ان ہو گئے!', 'Signed in with Google successfully!');
  } catch (err) {
    showToast('گوگل لاگ ان میں خرابی پیش آئی۔', 'Failed to complete Google Sign-In.', 'error');
  }
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const phone_or_email = document.getElementById('login-id').value;
  const password = document.getElementById('login-pw').value;
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone_or_email, password })
  });
  const data = await res.json();
  if (!res.ok) {
    return showToast(data.error_ur, data.error_en, 'error');
  }
  state.user = data.user;
  updateHeaderUserUI();
  closeAuthModal();
  await fetchDashboard();
  await fetchConversations();
  navigateTo('overview');
  showToast('کامیابی سے لاگ ان ہو گئے!', 'Signed in successfully!');
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('reg-name').value,
    phone_or_email: document.getElementById('reg-id').value,
    password: document.getElementById('reg-pw').value,
    preferred_language: state.lang
  };
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    return showToast(data.error_ur, data.error_en, 'error');
  }
  state.user = data.user;
  updateHeaderUserUI();
  closeAuthModal();
  await fetchDashboard();
  await fetchConversations();
  navigateTo('overview');
  showToast('اکاؤنٹ بن گیا اور آپ لاگ ان ہیں!', 'Account created and signed in!');
}

function releaseMicStream() {
  if (state.micStream) {
    state.micStream.getTracks().forEach(tr => tr.stop());
    state.micStream = null;
  }
}

window.addEventListener('beforeunload', () => {
  releaseMicStream();
  closeLiveCamera();
});

async function logoutAccount() {
  releaseMicStream();
  closeLiveCamera();
  await fetch('/api/auth/logout', { method: 'POST' });
  state.user = null;
  state.messages = [];
  state.conversations = [];
  updateHeaderUserUI();
  closeAuthModal();
  navigateTo('home');
  showToast('آپ لاگ آؤٹ ہو چکے ہیں۔', 'Signed out.');
}

async function deleteMyAccount() {
  const msg = state.lang === 'ur'
    ? 'کیا آپ واقعی اپنا اکاؤنٹ اور تمام محفوظ رپورٹس مستقل طور پر حذف کرنا چاہتے ہیں؟'
    : 'Permanently delete your farmer account and saved reports?';
  if (!window.confirm(msg)) return;
  const res = await fetch('/api/auth/account', { method: 'DELETE' });
  if (res.ok) {
    state.user = null;
    updateHeaderUserUI();
    closeAuthModal();
    navigateTo('home');
    showToast('آپ کا اکاؤنٹ اور ڈیٹا حذف کر دیا گیا ہے۔', 'Account and stored data deleted.');
  }
}

// ================= DASHBOARD / SMART FARMING OVERVIEW =================

async function fetchDashboard() {
  try {
    const res = await fetch('/api/dashboard');
    const data = await res.json();
    state.dashboard = data;
    renderDashboard(data);
    renderVoiceSidebar();
  } catch (err) {
    console.error('Dashboard fetch error:', err);
  }
}

function renderDashboard(data) {
  if (!data || !data.fields) return;
  const isUr = state.lang === 'ur';
  const userName = state.user ? (isUr ? (state.user.name_ur || state.user.name) : state.user.name) : t('auth_guest');

  const welcomeEl = document.getElementById('dash-welcome-heading');
  if (welcomeEl) welcomeEl.textContent = `${t('dash_welcome')}، ${userName}`;

  const locEl = document.getElementById('dash-location-sub');
  if (locEl && data.weather_context) {
    locEl.textContent = isUr
      ? `علاقائی موسم و کھیت: ${data.weather_context.location_ur}`
      : `Regional Field & Weather Context: ${data.weather_context.location_en}`;
  }

  const activeField = data.fields.find(f => f.id === state.activeFieldId) || data.fields[0];
  state.activeFieldId = activeField.id;

  const homeFieldLbl = document.getElementById('home-field-label');
  if (homeFieldLbl) homeFieldLbl.textContent = `${pickBi(activeField, 'name')} (${pickBi(activeField, 'district')})`;

  const fImg = document.getElementById('dash-field-img');
  if (fImg) fImg.src = activeField.image_url;
  const fStage = document.getElementById('dash-field-stage');
  if (fStage) fStage.textContent = `${pickBi(activeField, 'name')} · ${pickBi(activeField, 'growth_stage')}`;
  const fHealth = document.getElementById('dash-field-health');
  if (fHealth) fHealth.textContent = isUr ? `${activeField.health_score}% صحت انڈیکس` : `${activeField.health_score}% Health Index`;
  const fMoist = document.getElementById('dash-field-leaf-moist');
  if (fMoist) fMoist.textContent = isUr ? `${activeField.leaf_moisture}% نمی` : `${activeField.leaf_moisture}% Leaf Moisture`;

  // Field Thumbnails
  const thumbs = document.getElementById('dash-field-thumbs');
  if (thumbs) {
    thumbs.innerHTML = data.fields.map(f => {
      const selected = f.id === activeField.id;
      return `<button type="button" onclick="changeActiveField('${f.id}')" title="${escapeHtml(pickBi(f, 'name'))}" class="w-16 h-16 rounded-xl overflow-hidden transition-all ${selected ? 'ring-2 ring-brand-leaf scale-105' : 'opacity-70 hover:opacity-100 border border-botanical'}">
        <img src="${f.image_url}" alt="${escapeHtml(f.name_en)}" class="w-full h-full object-cover">
      </button>`;
    }).join('') + `<button type="button" onclick="navigateTo('diagnostics')" title="${escapeHtml(t('card2_title'))}" class="w-16 h-16 rounded-xl botanical-card flex items-center justify-center text-botanical-primary hover:border-brand-leaf">
      <span class="material-symbols-outlined text-2xl">add</span>
    </button>`;
  }

  // 7-Day Forecast
  const forecastList = document.getElementById('dash-forecast-list');
  if (forecastList && data.forecast) {
    forecastList.innerHTML = data.forecast.map(d => {
      const iconColor = d.tone === 'warning' ? 'text-warning' : d.tone === 'primary' ? 'text-botanical-primary' : 'text-botanical-muted';
      return `<div class="grid grid-cols-12 items-center gap-2 text-xs">
        <span class="col-span-3 text-botanical-muted truncate">${escapeHtml(isUr ? d.day_ur : d.day_en)}</span>
        <span class="col-span-2 material-symbols-outlined text-base ${iconColor}">${d.icon}</span>
        <div class="col-span-4 h-1.5 rounded-full bg-black/25 overflow-hidden">
          <div class="h-full rounded-full bg-brand-leaf" style="width:${d.bar_pct}%"></div>
        </div>
        <span class="col-span-3 text-end font-mono text-botanical-main tabular-nums" dir="ltr">${d.temp}</span>
      </div>`;
    }).join('');
  }

  // Dynamic Pentagon Radar SVG
  const radarCrop = document.getElementById('dash-radar-crop');
  if (radarCrop) radarCrop.textContent = pickBi(activeField, 'name');
  updateRadarPolygon(activeField);

  // KPIs
  if (data.kpis) {
    document.getElementById('kpi-fields-val').textContent = data.kpis.total_fields;
    document.getElementById('kpi-area-val').textContent = `${data.kpis.total_area_ha} ha (${Math.round(data.kpis.total_area_ha * 2.47)} ac)`;
    document.getElementById('kpi-health-val').textContent = `${data.kpis.avg_health} / 100`;
    document.getElementById('kpi-moist-val').textContent = `${data.kpis.avg_moisture}%`;
    document.getElementById('kpi-reports-val').textContent = data.kpis.saved_reports_count;
  }

  // Saved Reports List
  const repContainer = document.getElementById('dash-reports-list');
  if (repContainer) {
    const reps = data.recent_reports || [];
    if (!reps.length) {
      repContainer.innerHTML = `<div class="md:col-span-2 rounded-xl botanical-card-low p-6 text-center text-sm text-botanical-muted">${escapeHtml(t('dash_no_reports'))}</div>`;
    } else {
      repContainer.innerHTML = reps.map(r => {
        const badge = r.expert_status === 'reviewed'
          ? `<span class="rounded-full bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 text-[11px] font-semibold">${isUr ? 'زرعی ماہر سے تصدیق شدہ' : 'Expert Reviewed'}</span>`
          : r.expert_status === 'pending_review'
            ? `<span class="rounded-full bg-amber-500/20 text-amber-300 px-2.5 py-0.5 text-[11px] font-semibold">${isUr ? 'ماہر کے جائزے کے منتظر' : 'Pending Expert Review'}</span>`
            : `<span class="rounded-full botanical-surface-high text-botanical-primary px-2.5 py-0.5 text-[11px]">${isUr ? 'محفوظ رپورٹ' : 'Saved Advisory'}</span>`;
        const dateStr = new Date(r.created_at).toLocaleDateString(isUr ? 'ur-PK' : 'en-GB');
        return `<article class="rounded-xl botanical-card-low p-4 flex items-start gap-3.5 hover:border-brand-leaf transition-all cursor-pointer" onclick="openSavedReport('${r.id}')">
          <img src="${r.image_url}" alt="Crop scan" class="w-16 h-16 rounded-lg object-cover shrink-0 border border-botanical">
          <div class="flex-1 min-w-0 flex flex-col gap-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-headline text-sm font-semibold text-botanical-main">${escapeHtml(pickBi(r, 'crop'))} · ${escapeHtml(r.district || '')}</h3>
              ${badge}
            </div>
            <p class="text-xs text-botanical-muted line-clamp-2">${escapeHtml(pickBi(r.report, 'summary'))}</p>
            <span class="text-[11px] text-botanical-primary font-mono">${escapeHtml(dateStr)} →</span>
          </div>
        </article>`;
      }).join('');
    }
  }
}

function updateRadarPolygon(f) {
  const cx = 115, cy = 104, maxR = 74;
  const vals = [f.health_score || 90, f.ndvi || 85, f.soil_moisture || 55, f.temp_ok || 95, f.yield_index || 80];
  const angles = [-90, -18, 54, 126, 198].map(a => (a * Math.PI) / 180);
  const pts = vals.map((v, i) => {
    const r = (Math.max(25, Math.min(100, v)) / 100) * maxR;
    return `${Math.round(cx + r * Math.cos(angles[i]))},${Math.round(cy + r * Math.sin(angles[i]))}`;
  }).join(' ');
  document.getElementById('dash-radar-poly')?.setAttribute('points', pts);
  document.getElementById('radar-lbl-health').textContent = `${vals[0]}% Health`;
  document.getElementById('radar-lbl-ndvi').textContent = `${vals[1]}% NDVI`;
  document.getElementById('radar-lbl-moist').textContent = `${vals[2]}% Moist`;
  document.getElementById('radar-lbl-temp').textContent = `${vals[3]}% Temp`;
  document.getElementById('radar-lbl-yield').textContent = `${vals[4]}% Growth`;
}

function changeActiveField(fieldId) {
  state.activeFieldId = fieldId;
  if (state.dashboard) renderDashboard(state.dashboard);
  renderVoiceSidebar();
}

async function openSavedReport(reportId) {
  const res = await fetch(`/api/reports/${reportId}`);
  const data = await res.json();
  if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');

  state.diag.reportRecord = data.report;
  state.diag.previewUrl = data.report.image_url;
  state.diag.step = 4;
  navigateTo('diagnostics');

  document.getElementById('diag-empty-prompt')?.classList.add('hidden');
  document.getElementById('diag-preview-wrap')?.classList.remove('hidden');
  document.getElementById('diag-preview-img').src = data.report.image_url;
  renderDiagnosisReport(data.report);
}

function submitQuickDashboardQuestion(e) {
  e.preventDefault();
  const input = document.getElementById('dash-quick-input');
  const q = input.value.trim();
  if (!q) return;
  input.value = '';
  if (!state.user) {
    navigateTo('voice');
    openAuthModal();
    showToast('سوال پوچھنے کے لیے پہلے لاگ ان کریں۔', 'Please sign in first to ask the AI Advisor.');
    return;
  }
  navigateTo('voice');
  sendChatMessage(q, 'text');
}

// ================= VOICE RECORDING, TRANSCRIPT EDITING & CHAT =================

async function fetchConversations() {
  try {
    const res = await fetch('/api/conversations');
    const data = await res.json();
    state.conversations = data.conversations || [];
    state.activeConversationId = data.active_conversation?.id || null;
    state.messages = data.messages || [];
    renderChatMessages();
    renderVoiceSidebar();
  } catch (err) {
    console.error('Conversations load error:', err);
  }
}

function renderVoiceSidebar() {
  const fields = state.dashboard?.fields || [];
  const sel = document.getElementById('voice-field-select');
  if (sel && fields.length) {
    sel.innerHTML = fields.map(f => `<option value="${f.id}" ${f.id === state.activeFieldId ? 'selected' : ''}>${escapeHtml(pickBi(f, 'name'))} (${f.area_ha} ha)</option>`).join('');
  }
  const activeF = fields.find(f => f.id === state.activeFieldId) || fields[0];
  const summaryEl = document.getElementById('voice-field-summary');
  if (summaryEl && activeF) {
    const isUr = state.lang === 'ur';
    summaryEl.innerHTML = `
      <div>
        <span class="text-xs text-botanical-muted">${isUr ? 'مٹی کی نمی' : 'Soil Moisture'}</span>
        <p class="font-mono font-semibold text-botanical-primary" dir="ltr">${activeF.soil_moisture}%</p>
      </div>
      <div>
        <span class="text-xs text-botanical-muted">${isUr ? 'مٹی کا pH' : 'Soil pH'}</span>
        <p class="font-mono font-semibold text-botanical-main" dir="ltr">${activeF.soil_ph}</p>
      </div>
      <div class="col-span-2">
        <span class="text-xs text-botanical-muted">${isUr ? 'مرحلہ' : 'Growth Stage'}</span>
        <p class="text-xs font-semibold text-botanical-main">${escapeHtml(pickBi(activeF, 'growth_stage'))}</p>
      </div>`;
  }

  const sessList = document.getElementById('voice-sessions-list');
  if (sessList) {
    const isUr = state.lang === 'ur';
    sessList.innerHTML = (state.conversations || []).slice(0, 4).map(c => `
      <div class="rounded-lg botanical-card-low p-3 flex flex-col gap-0.5">
        <p class="text-xs font-semibold text-botanical-main truncate">${escapeHtml(pickBi(c, 'title'))}</p>
        <p class="text-[11px] text-botanical-muted">${c.mode === 'voice' ? (isUr ? '🎤 آواز' : '🎤 Voice') : (isUr ? '💬 چیٹ' : '💬 Chat')} · ${new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
      </div>
    `).join('');
  }
}

function detectSpokenLanguage(text) {
  const s = String(text || '').trim();
  if (!s) return state.lang;
  if (/[\u0600-\u06FF]/.test(s)) return 'ur';
  if (/\b(kya|hai|hain|mera|meri|mere|fasal|gandum|kapas|dhaan|chawal|pani|khaad|urea|pattay|patte|peelay|peele|zang|kab|kaise|khet|barish|masla|dhabbay|keeday|keede|sundi|poda|podha|pauda|phool|batao|batain|karein|karoon|karu|haan|nahi|din|hafte|aaj|kal|salam|assalam)\b/i.test(s)) return 'ur';
  if (/\b(the|is|are|my|crop|wheat|rice|cotton|leaf|leaves|plant|flower|water|yellow|spots|rust|pest|fertilizer|what|how|when|why|help|please|should|can|this|that)\b/i.test(s)) return 'en';
  return state.lang;
}

function renderChatMessages() {
  const container = document.getElementById('chat-messages-list');
  if (!container) return;
  const isUr = state.lang === 'ur';

  container.innerHTML = (state.messages || []).map(m => {
    if (m.sender === 'farmer') {
      const label = m.input_type === 'voice' || m.input_type === 'voice_chat'
        ? (isUr ? 'آپ (آواز)' : 'You (Voice)')
        : (isUr ? 'آپ' : 'You');
      const userMsgLang = m.language || detectSpokenLanguage(m.text_ur || m.text_en || '');
      return `<div class="self-end max-w-[90%] sm:max-w-lg rounded-2xl botanical-surface-high px-4 py-3" dir="${userMsgLang === 'ur' ? 'rtl' : 'ltr'}">
        <p class="text-[11px] text-botanical-muted mb-1">${escapeHtml(label)}</p>
        ${m.image_url ? `<img src="${escapeHtml(m.image_url)}" alt="Attached photo" class="w-40 h-28 object-cover rounded-lg mb-2 border border-botanical">` : ''}
        <p class="text-sm text-botanical-main leading-relaxed">${escapeHtml(userMsgLang === 'ur' ? (m.text_ur || m.text_en) : (m.text_en || m.text_ur))}</p>
      </div>`;
    }

    const s = m.structured;
    // Language-independent reply rendering: always honor the actual spoken/detected reply language
    const msgLang = m.language || state.lang;
    const msgIsUr = msgLang === 'ur';
    const msgText = msgIsUr ? (m.text_ur || m.text_en || '') : (m.text_en || m.text_ur || '');
    const steps = s ? ((msgIsUr ? s.next_steps_ur : s.next_steps_en) || []).slice(0, 3) : [];
    const stepsHtml = steps.length
      ? `<ul class="list-disc ps-5 mt-1.5 space-y-1 text-xs sm:text-sm text-botanical-main/90">${steps.map(st => `<li>${escapeHtml(st)}</li>`).join('')}</ul>`
      : '';
    const precautionText = s ? (msgIsUr ? (s.precaution_ur || s.precaution_en) : (s.precaution_en || s.precaution_ur)) : '';
    const precautionHtml = precautionText
      ? `<p class="mt-2 text-xs text-botanical-muted italic">${escapeHtml(precautionText)}</p>`
      : '';

    return `<div class="self-start max-w-[94%] sm:max-w-xl rounded-2xl botanical-card-low border border-botanical px-4 py-3.5 flex flex-col gap-1.5 view-enter" dir="${msgIsUr ? 'rtl' : 'ltr'}">
      <div class="flex items-center justify-between gap-2">
        <span class="inline-flex items-center gap-1 text-xs font-semibold text-botanical-primary"><span class="material-symbols-outlined text-sm">eco</span> ${msgIsUr ? 'فارمر اے آئی' : 'Farmer AI'}</span>
        <button type="button" onclick="speakAdvisoryText(${JSON.stringify(msgText).replace(/"/g, '&quot;')}, '${msgLang}')" title="${escapeHtml(t('voice_listen_btn'))}" aria-label="${escapeHtml(t('voice_listen_btn'))}" class="inline-flex items-center gap-1 rounded-full botanical-surface-high px-2.5 py-1 text-[11px] text-botanical-primary hover:border-brand-leaf">
          <span class="material-symbols-outlined text-sm">volume_up</span>
          <span>${escapeHtml(t('voice_listen_btn'))}</span>
        </button>
      </div>
      <p class="text-sm text-botanical-main leading-relaxed">${escapeHtml(msgText)}</p>
      ${stepsHtml}
      ${precautionHtml}
    </div>`;
  }).join('');

  container.scrollTop = container.scrollHeight;
}

function toggleVoiceChatMode() {
  if (!state.user) {
    openAuthModal();
    showToast('آواز گفتگو کے لیے پہلے لاگ ان کریں۔', 'Please sign in first to start Voice Chat.');
    return;
  }
  state.voiceChatMode = !state.voiceChatMode;
  const btn = document.getElementById('btn-voice-chat-mode');
  const icon = document.getElementById('voice-chat-mode-icon');
  const lbl = document.getElementById('voice-chat-mode-lbl');

  if (btn) {
    btn.className = state.voiceChatMode
      ? 'mobile-tap inline-flex items-center gap-1.5 rounded-full danger-box px-4 py-2 text-xs font-semibold transition-all'
      : 'mobile-tap inline-flex items-center gap-1.5 rounded-full botanical-btn-primary px-4 py-2 text-xs font-semibold transition-all';
  }
  if (icon) icon.textContent = state.voiceChatMode ? 'stop_circle' : 'record_voice_over';
  if (lbl) lbl.textContent = state.voiceChatMode ? t('voice_chat_end') : t('voice_chat_start');

  if (state.voiceChatMode) {
    const greeting = state.lang === 'ur'
      ? 'السلام علیکم! میں سن رہا ہوں۔ اپنی فصل یا پودے کے بارے میں بولیں، یا کیمرہ سے تصویر دکھائیں۔'
      : 'Hello! I am listening. Tell me about your crop or plant, or share a photo, and we will talk it through together.';
    speakAdvisoryText(greeting, state.lang, { quietFallback: true });
    showToast('1-to-1 آواز گفتگو شروع ہو گئی ہے۔ بولنے کے لیے مائیک دبائیں۔', '1-to-1 Voice Chat active. Tap the mic to speak.');
  } else {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (state.isRecording) cancelVoiceRecording();
    showToast('آواز گفتگو بند کر دی گئی۔', 'Voice Chat ended.');
  }
}

function triggerChatPhotoPicker() {
  if (!state.user) {
    openAuthModal();
    showToast('تصویر اپ لوڈ کرنے کے لیے پہلے لاگ ان کریں۔', 'Please sign in first to upload a photo.');
    return;
  }
  document.getElementById('chat-photo-input')?.click();
}

async function handleChatPhotoUpload(evt) {
  const file = evt.target.files?.[0];
  evt.target.value = '';
  if (!file) return;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('consent', 'true');
  try {
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');
    state.pendingChatPhoto = { url: data.upload.url, name: file.name };
    renderChatPhotoChip();
    showToast('تصویر منسلک ہو گئی — اب سوال لکھیں یا آواز ریکارڈ کریں۔', 'Photo attached — type a question, record voice, or press Send.');
  } catch (err) {
    showToast('تصویر اپ لوڈ کرنے میں خرابی پیش آئی۔', 'Failed to upload photo.', 'error');
  }
}

function renderChatPhotoChip() {
  const bar = document.getElementById('chat-photo-preview-bar');
  const thumb = document.getElementById('chat-photo-thumb');
  const nameEl = document.getElementById('chat-photo-name');
  if (!bar) return;
  if (state.pendingChatPhoto) {
    if (thumb) thumb.src = state.pendingChatPhoto.url;
    if (nameEl) nameEl.textContent = state.pendingChatPhoto.name || (state.lang === 'ur' ? 'فصل کی تصویر' : 'Crop Photo');
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

function clearChatPhotoAttachment() {
  state.pendingChatPhoto = null;
  renderChatPhotoChip();
}

function handleChatSubmit(e) {
  e.preventDefault();
  const input = document.getElementById('chat-text-input');
  const q = input.value.trim();
  if (!q && !state.pendingChatPhoto) return;
  input.value = '';
  const textToSend = q || (state.lang === 'ur' ? 'اس تصویر کا جائزہ لیں اور رہنمائی کریں۔' : 'Please inspect this photo and tell me what plant it is and if it looks healthy.');
  sendChatMessage(textToSend, 'text');
}

async function sendChatMessage(text, inputType = 'text', imageUrl = '') {
  const sendBtn = document.getElementById('chat-send-btn');
  if (sendBtn) sendBtn.disabled = true;

  const attachedUrl = imageUrl || state.pendingChatPhoto?.url || '';
  if (state.pendingChatPhoto) {
    clearChatPhotoAttachment();
  }
  const effectiveInputType = state.voiceChatMode ? 'voice_chat' : inputType;

  const detectedLang = detectSpokenLanguage(text);

  // Optimistic farmer bubble
  state.messages.push({
    id: 'tmp_' + Date.now(),
    sender: 'farmer',
    language: detectedLang,
    input_type: effectiveInputType,
    image_url: attachedUrl || null,
    text_ur: text,
    text_en: text
  });
  renderChatMessages();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        language: detectedLang,
        input_type: effectiveInputType,
        voice_chat_mode: state.voiceChatMode,
        image_url: attachedUrl,
        conversation_id: state.activeConversationId,
        field_id: state.activeFieldId
      })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error_ur, data.error_en, 'error');
      return;
    }
    state.activeConversationId = data.conversation.id;
    state.messages = state.messages.filter(m => !String(m.id).startsWith('tmp_'));
    state.messages.push(data.farmer_message, data.ai_message);
    renderChatMessages();

    // Smart Input-to-Output Mode:
    // - Voice Recording or 1-to-1 Voice Chat Mode -> auto-speak reply aloud + clean text
    // - Typed Text Message (with or without photo) -> clean text ONLY (no forced auto-speak; optional Play button available)
    const shouldSpeak = effectiveInputType === 'voice' || effectiveInputType === 'voice_chat' || state.voiceChatMode;
    if (shouldSpeak) {
      const aiLang = data.ai_message.language || state.lang;
      const spokenText = aiLang === 'ur'
        ? (data.ai_message.text_ur || data.ai_message.text_en)
        : (data.ai_message.text_en || data.ai_message.text_ur);
      speakAdvisoryText(spokenText, aiLang, { quietFallback: true });
    }
  } catch (err) {
    showToast('سرور سے رابطہ منقطع ہو گیا۔ دوبارہ کوشش کریں۔', 'Network error while reaching AI advisor.', 'error');
  } finally {
    if (sendBtn) sendBtn.disabled = false;
  }
}

// Language-Independent TTS Playback (automatically matches spoken Urdu or English regardless of UI toggle)
function speakAdvisoryText(text, forceLang = '', opts = {}) {
  if (!('speechSynthesis' in window)) {
    if (!opts.quietFallback) showToast('آپ کے براؤزر میں آواز سنانے کی سہولت موجود نہیں۔', 'Text-to-speech is not supported in this browser.', 'error');
    return;
  }
  window.speechSynthesis.cancel();
  const targetLang = forceLang || detectSpokenLanguage(text);
  const isUrduSpeech = targetLang === 'ur' || /[\u0600-\u06FF]/.test(text);
  const voices = window.speechSynthesis.getVoices() || [];

  const u = new SpeechSynthesisUtterance(text);
  if (isUrduSpeech) {
    // Prefer native ur-PK / ur-IN / ur voice, then natural South Asian hi-IN fallback (never English pronunciation!)
    const urVoice = voices.find(v => /^ur(-PK|-IN)?$/i.test(v.lang))
      || voices.find(v => /^ur/i.test(v.lang) || /urdu/i.test(v.name))
      || voices.find(v => /^hi-IN/i.test(v.lang) || /hindi/i.test(v.name));
    if (urVoice) {
      u.voice = urVoice;
      u.lang = urVoice.lang;
    } else {
      u.lang = 'ur-PK';
    }
    u.rate = 0.92;
  } else {
    const enVoice = voices.find(v => /^en-(US|GB|IN)/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang));
    if (enVoice) u.voice = enVoice;
    u.lang = enVoice ? enVoice.lang : 'en-US';
    u.rate = 0.98;
  }
  window.speechSynthesis.speak(u);
}

// ================= LIVE ON-THE-SPOT CAMERA CAPTURE ("TAKE PHOTO NOW") =================

async function openLiveCamera(target = 'chat') {
  if (!state.user) {
    openAuthModal();
    return;
  }
  state.cameraTarget = target;
  // Prefer native rear-camera capture on phones/tablets/touch devices (zero browser WebRTC camera permission dialog!)
  const isMobileOrTouch = window.matchMedia('(max-width: 1024px)').matches
    || ('ontouchstart' in window && navigator.maxTouchPoints > 0)
    || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  if (isMobileOrTouch || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    document.getElementById('mobile-camera-input')?.click();
    return;
  }

  // Desktop fallback: check permission state if supported so denied devices open file picker seamlessly without error popups
  if (!state.cameraPermissionGranted && navigator.permissions && navigator.permissions.query) {
    try {
      const perm = await navigator.permissions.query({ name: 'camera' });
      if (perm.state === 'denied') {
        document.getElementById('mobile-camera-input')?.click();
        return;
      }
      if (perm.state === 'granted') state.cameraPermissionGranted = true;
    } catch (_) {}
  }

  const modal = document.getElementById('camera-modal');
  const video = document.getElementById('camera-video-preview');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    state.cameraPermissionGranted = true;
    state.cameraStream = stream;
    if (video) video.srcObject = stream;
    modal?.classList.remove('hidden');
  } catch (err) {
    // Seamless fallback to native file/camera selector without intrusive error dialog
    document.getElementById('mobile-camera-input')?.click();
  }
}

function closeLiveCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach(t => t.stop());
    state.cameraStream = null;
  }
  document.getElementById('camera-modal')?.classList.add('hidden');
}

function triggerMobileCameraFallback() {
  closeLiveCamera();
  document.getElementById('mobile-camera-input')?.click();
}

async function captureAndSendWebcamPhoto() {
  const video = document.getElementById('camera-video-preview');
  const canvas = document.getElementById('camera-capture-canvas');
  if (!video || !canvas) return;
  canvas.width = video.videoWidth || 960;
  canvas.height = video.videoHeight || 640;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  canvas.toBlob(async blob => {
    if (!blob) return;
    closeLiveCamera();
    const file = new File([blob], `camera-crop-${Date.now()}.jpg`, { type: 'image/jpeg' });
    await routeCapturedCameraFile(file);
  }, 'image/jpeg', 0.9);
}

async function handleMobileCameraCapture(evt) {
  const file = evt.target.files?.[0];
  evt.target.value = '';
  if (!file) return;
  await routeCapturedCameraFile(file);
}

async function routeCapturedCameraFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('consent', 'true');
  try {
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');

    if (state.cameraTarget === 'diagnostics') {
      state.diag.uploadId = data.upload.id;
      state.diag.sampleImageUrl = null;
      state.diag.previewUrl = data.upload.url;
      state.diag.fileMeta = `${file.name} (${Math.round(file.size / 1024)} KB)`;
      state.diag.qualityWarningsUr = data.upload.quality_warnings_ur || [];
      state.diag.qualityWarningsEn = data.upload.quality_warnings_en || [];
      navigateTo('diagnostics');
      renderPhotoPreview();
      showToast('کیمرہ تصویر موصول ہو گئی — ابتدائی جائزہ شروع کریں!', 'Camera photo captured — ready for guided diagnosis!');
    } else {
      navigateTo('voice');
      state.pendingChatPhoto = { url: data.upload.url, name: file.name || (state.lang === 'ur' ? 'کیمرہ تصویر' : 'Camera Photo') };
      renderChatPhotoChip();
      if (state.voiceChatMode) {
        const promptMsg = state.lang === 'ur'
          ? 'میں نے کیمرہ سے پودے کی تصویر لی ہے، براہ کرم دیکھ کر رہنمائی کریں۔'
          : 'I just captured this plant photo—please tell me what it is and guide me.';
        await sendChatMessage(promptMsg, 'voice_chat', data.upload.url);
      } else {
        document.getElementById('chat-text-input')?.focus();
        showToast('کیمرہ تصویر منسلک ہو گئی — اب سوال لکھیں، آواز ریکارڈ کریں یا بھیجیں۔', 'Camera photo attached — type your question, record voice, or click Send.');
      }
    }
  } catch (err) {
    showToast('تصویر اپ لوڈ کرنے میں خرابی پیش آئی۔', 'Failed to upload captured photo.', 'error');
  }
}

function copyText(text) {
  navigator.clipboard?.writeText(text);
  showToast('مشورہ کاپی ہو گیا۔', 'Advisory copied to clipboard.');
}

// Live Microphone Recording + SpeechRecognition + Editable Transcript Confirmation
async function toggleVoiceRecording() {
  if (state.isRecording) {
    stopVoiceRecording(false);
  } else {
    await startVoiceRecording();
  }
}

async function startVoiceRecording() {
  document.getElementById('transcript-confirm-box')?.classList.add('hidden');
  state.liveSpeechDraft = '';
  state.audioChunks = [];

  // 1. Start browser SpeechRecognition if available (ur-PK / en-US)
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    try {
      const rec = new SR();
      rec.lang = state.lang === 'ur' ? 'ur-PK' : 'en-US';
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = evt => {
        let combined = '';
        for (let i = 0; i < evt.results.length; i++) {
          combined += evt.results[i][0].transcript + ' ';
        }
        state.liveSpeechDraft = combined.trim();
        const hint = document.getElementById('voice-hint-text');
        if (hint && state.liveSpeechDraft) hint.textContent = `"${state.liveSpeechDraft}"`;
      };
      rec.onerror = () => {};
      rec.start();
      state.speechRec = rec;
    } catch (_) {}
  }

  // 2. Request Microphone stream ONCE per session and reuse it across recordings (avoids repeated permission prompts)
  try {
    const hasLiveStream = state.micStream && state.micStream.getAudioTracks().some(t => t.readyState === 'live');
    if (!hasLiveStream) {
      state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    state.micStream.getAudioTracks().forEach(t => { t.enabled = true; });
    const mr = new MediaRecorder(state.micStream);
    mr.ondataavailable = e => { if (e.data && e.data.size > 0) state.audioChunks.push(e.data); };
    mr.onstop = async () => {
      // Mute tracks while idle rather than tearing down the granted stream so browser does not re-prompt
      if (state.micStream) state.micStream.getAudioTracks().forEach(t => { t.enabled = false; });
      if (state.cancelledRecording) return;
      await processRecordedVoiceBlob();
    };
    mr.start();
    state.mediaRecorder = mr;
  } catch (err) {
    // Graceful fallback if mic permission denied or no hardware mic attached on desktop!
    if (state.speechRec) { try { state.speechRec.stop(); } catch (_) {} }
    showToast(
      'مائیکروفون کی اجازت نہیں ملی یا مائیک موجود نہیں۔ آپ نیچے نمونہ آواز کی تحریر میں ترمیم کر کے بھیج سکتے ہیں۔',
      'Microphone unavailable or permission declined. Opening editable voice transcript box so you can edit or type directly.',
      'error'
    );
    openTranscriptConfirmation(
      state.lang === 'ur'
        ? 'گندم کے پتوں پر پیلے دھبے نظر آ رہے ہیں، کیا مجھے آج پانی لگانا چاہیے؟'
        : 'Yellow spots are appearing on my wheat leaves—should I irrigate today?',
      true
    );
    return;
  }

  state.cancelledRecording = false;
  state.isRecording = true;
  state.recordingSeconds = 0;
  updateRecordingUI(true);

  state.recordingTimerId = setInterval(() => {
    state.recordingSeconds += 1;
    const mm = String(Math.floor(state.recordingSeconds / 60)).padStart(2, '0');
    const ss = String(state.recordingSeconds % 60).padStart(2, '0');
    const timerEl = document.getElementById('voice-timer');
    if (timerEl) timerEl.textContent = `${mm}:${ss} / 01:30`;
    if (state.recordingSeconds >= 90) stopVoiceRecording(false);
  }, 1000);
}

function stopVoiceRecording(cancelled = false) {
  state.cancelledRecording = cancelled;
  state.isRecording = false;
  clearInterval(state.recordingTimerId);
  updateRecordingUI(false);

  if (state.speechRec) {
    try { state.speechRec.stop(); } catch (_) {}
    state.speechRec = null;
  }
  if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
    state.mediaRecorder.stop();
  }
}

function cancelVoiceRecording() {
  stopVoiceRecording(true);
  document.getElementById('voice-hint-text').textContent = t('voice_tap_hint');
}

function retryVoiceRecording() {
  document.getElementById('transcript-confirm-box')?.classList.add('hidden');
  startVoiceRecording();
}

function updateRecordingUI(recording) {
  const inlineBar = document.getElementById('inline-recording-bar');
  if (inlineBar) inlineBar.classList.toggle('hidden', !recording);

  const orbBtn = document.getElementById('voice-orb-btn');
  if (orbBtn) {
    orbBtn.className = recording
      ? 'mobile-tap inline-flex items-center gap-1.5 rounded-full danger-box px-3.5 py-2 text-xs font-semibold transition-all'
      : 'mobile-tap inline-flex items-center gap-1.5 rounded-full botanical-btn-primary px-3.5 py-2 text-xs font-semibold transition-all';
  }
  const orbIcon = document.getElementById('voice-orb-icon');
  if (orbIcon) orbIcon.textContent = recording ? 'stop' : 'mic';
  const toggleLbl = document.getElementById('btn-voice-toggle-lbl');
  if (toggleLbl) toggleLbl.textContent = recording ? t('voice_stop_btn') : t('voice_record_btn');
}

async function processRecordedVoiceBlob() {
  const blob = new Blob(state.audioChunks, { type: 'audio/webm' });
  const fd = new FormData();
  fd.append('audio', blob, 'farmer-query.webm');
  fd.append('language', 'auto');
  if (state.liveSpeechDraft) fd.append('client_transcript', state.liveSpeechDraft);

  try {
    const res = await fetch('/api/voice/transcribe', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) {
      return showToast(data.error_ur, data.error_en, 'error');
    }
    openTranscriptConfirmation(data.transcript, data.uncertain);
  } catch (err) {
    openTranscriptConfirmation(state.liveSpeechDraft || '', true);
  }
}

function openTranscriptConfirmation(transcriptText, isUncertain = false) {
  const box = document.getElementById('transcript-confirm-box');
  const area = document.getElementById('transcript-edit-area');
  const pill = document.getElementById('transcript-notice-pill');
  if (!box || !area) return;
  box.classList.remove('hidden');
  area.value = transcriptText;
  area.focus();
  if (pill) pill.classList.toggle('hidden', !isUncertain);
  document.getElementById('voice-hint-text').textContent = t('voice_tap_hint');
}

function submitConfirmedTranscript() {
  const area = document.getElementById('transcript-edit-area');
  const confirmed = area?.value.trim();
  if (!confirmed) return;
  document.getElementById('transcript-confirm-box')?.classList.add('hidden');
  sendChatMessage(confirmed, 'voice');
}

// ================= INTERACTIVE MULTI-STEP CROP DIAGNOSIS =================

function setDiagnosisStepUI(step) {
  state.diag.step = step;
  [1, 2, 3, 4].forEach(n => {
    const pill = document.getElementById(`step-pill-${n}`);
    if (!pill) return;
    const active = n <= step;
    pill.className = active
      ? 'rounded-full px-4 py-2 text-xs font-semibold text-center botanical-pill-active transition-all'
      : 'rounded-full px-4 py-2 text-xs font-semibold text-center botanical-surface-high text-botanical-muted transition-all';
  });

  document.getElementById('diag-stage-intro')?.classList.toggle('hidden', step !== 1);
  document.getElementById('diag-stage-questions')?.classList.toggle('hidden', step !== 2);
  document.getElementById('diag-stage-report')?.classList.toggle('hidden', step !== 4);
}

async function handleCropFileSelected(evt) {
  const file = evt.target.files?.[0];
  if (!file) return;

  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    return showToast(
      'یہ فائل فارمیٹ درست نہیں۔ صرف JPG، PNG یا WEBP تصویر منتخب کریں۔',
      'Unsupported file format. Please choose a JPG, PNG, or WEBP photo.',
      'error'
    );
  }
  if (file.size > 8 * 1024 * 1024) {
    return showToast(
      'تصویر کا سائز 8MB سے زیادہ ہے۔ براہ کرم چھوٹی تصویر منتخب کریں۔',
      'Image exceeds the 8 MB limit. Please select a smaller photo.',
      'error'
    );
  }

  const fd = new FormData();
  fd.append('file', file);
  fd.append('consent', String(document.getElementById('diag-consent-chk')?.checked ?? true));

  try {
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) {
      return showToast(data.error_ur, data.error_en, 'error');
    }

    state.diag.uploadId = data.upload.id;
    state.diag.sampleImageUrl = null;
    state.diag.previewUrl = data.upload.url;
    state.diag.fileMeta = `${file.name} (${Math.round(file.size / 1024)} KB)`;
    state.diag.qualityWarningsUr = data.upload.quality_warnings_ur || [];
    state.diag.qualityWarningsEn = data.upload.quality_warnings_en || [];
    renderPhotoPreview();
    showToast('تصویر کامیابی سے اپ لوڈ ہو گئی۔', 'Crop photo validated and uploaded.');
  } catch (err) {
    showToast('تصویر اپ لوڈ کرنے میں خرابی پیش آئی۔', 'Upload failed. Please retry.', 'error');
  }
}

function useSampleRustImage() {
  state.diag.uploadId = null;
  state.diag.sampleImageUrl = '/assets/crop-wheat-rust.svg';
  state.diag.previewUrl = '/assets/crop-wheat-rust.svg';
  state.diag.fileMeta = 'sample-wheat-leaf-rust.svg';
  state.diag.qualityWarningsUr = [];
  state.diag.qualityWarningsEn = [];
  document.getElementById('diag-crop').value = 'wheat';
  document.getElementById('diag-part').value = 'leaves';
  document.getElementById('diag-stage').value = 'booting';
  renderPhotoPreview();
}

function renderPhotoPreview() {
  document.getElementById('diag-empty-prompt')?.classList.add('hidden');
  document.getElementById('diag-preview-wrap')?.classList.remove('hidden');
  document.getElementById('diag-preview-img').src = state.diag.previewUrl;
  document.getElementById('diag-file-meta').textContent = state.diag.fileMeta;

  const warnBox = document.getElementById('diag-quality-warnings');
  const warns = state.lang === 'ur' ? state.diag.qualityWarningsUr : state.diag.qualityWarningsEn;
  if (warnBox) {
    if (warns && warns.length) {
      warnBox.classList.remove('hidden');
      warnBox.textContent = '⚠️ ' + warns.join(' ');
    } else {
      warnBox.classList.add('hidden');
    }
  }
}

async function startInteractiveDiagnosis() {
  if (!state.diag.uploadId && !state.diag.sampleImageUrl) {
    return showToast(
      'براہ کرم پہلے فصل کی تصویر اپ لوڈ کریں یا نمونہ تصویر منتخب کریں۔',
      'Please upload a crop photo or click Try Sample Wheat Rust Leaf first.',
      'error'
    );
  }
  if (!document.getElementById('diag-consent-chk')?.checked) {
    return showToast(
      'براہ کرم تجزیے کے لیے تصویر اپ لوڈ کرنے کی اجازت منتخب کریں۔',
      'Please check the photo analysis consent box to continue.',
      'error'
    );
  }

  const btn = document.getElementById('btn-diag-start');
  if (btn) btn.disabled = true;

  try {
    const payload = {
      upload_id: state.diag.uploadId,
      sample_image_url: state.diag.sampleImageUrl,
      crop: document.getElementById('diag-crop').value,
      affected_part: document.getElementById('diag-part').value,
      growth_stage: document.getElementById('diag-stage').value,
      district: document.getElementById('diag-district').value
    };

    const res = await fetch('/api/diagnosis/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      return showToast(data.error_ur, data.error_en, 'error');
    }

    state.diag.caseData = data.diagnosis_case;
    state.diag.answers = {};
    setDiagnosisStepUI(2);
    renderDiagnosisQuestions();
  } catch (err) {
    showToast('ابتدائی جائزے میں تکنیکی خرابی پیش آئی۔', 'Error starting interactive diagnosis.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderDiagnosisQuestions() {
  const c = state.diag.caseData;
  if (!c) return;
  const isUr = state.lang === 'ur';

  document.getElementById('diag-prelim-text').textContent = pickBi(c, 'preliminary');
  const cats = (isUr ? c.possible_categories_ur : c.possible_categories_en) || [];
  document.getElementById('diag-prelim-cats').innerHTML = cats
    .map(cat => `<span class="rounded-full botanical-surface-high px-3 py-1 text-[11px] text-botanical-primary">${escapeHtml(cat)}</span>`)
    .join('');

  const qContainer = document.getElementById('diag-questions-container');
  qContainer.innerHTML = (c.questions || []).map((q, idx) => {
    const selectedVal = state.diag.answers[q.id] || '';
    const qTitle = isUr ? q.question_ur : q.question_en;
    const optsHtml = (q.options || []).map(opt => {
      const active = selectedVal === opt.value;
      const cls = active
        ? 'botanical-pill-active border-transparent'
        : 'botanical-surface-high text-botanical-main hover:border-brand-leaf';
      return `<button type="button" onclick="selectDiagOption('${q.id}', '${opt.value}')" class="rounded-full px-3.5 py-1.5 text-xs transition-all ${cls}">
        ${escapeHtml(isUr ? opt.label_ur : opt.label_en)}
      </button>`;
    }).join('');

    return `<div class="rounded-xl botanical-card-low p-4 flex flex-col gap-2.5">
      <div class="flex items-start justify-between gap-2">
        <p class="text-sm font-semibold text-botanical-main">${idx + 1}. ${escapeHtml(qTitle)}</p>
        <button type="button" onclick="selectDiagOption('${q.id}', 'skipped')" class="text-[11px] text-botanical-muted hover:text-botanical-main underline shrink-0">${escapeHtml(t('diag_skip_q'))}</button>
      </div>
      <div class="flex flex-wrap gap-2">${optsHtml}</div>
    </div>`;
  }).join('');
}

function selectDiagOption(qId, value) {
  state.diag.answers[qId] = value;
  renderDiagnosisQuestions();
}

function recordDiagnosisVoiceAnswer() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const noteArea = document.getElementById('diag-custom-note');
  if (!SR) {
    noteArea.value = state.lang === 'ur'
      ? 'یہ مسئلہ چار دن سے صرف کچھ حصوں میں ہے اور دس دن پہلے یوریا کھاد ڈالی تھی۔'
      : 'Appeared 4 days ago in scattered patches; applied Urea 10 days ago.';
    noteArea.focus();
    return showToast(
      'تحریر باکس میں درج کر دی گئی ہے، آپ ارسال کرنے سے پہلے ترمیم کر سکتے ہیں۔',
      'Voice draft inserted—feel free to edit before running combined analysis.'
    );
  }
  const rec = new SR();
  rec.lang = state.lang === 'ur' ? 'ur-PK' : 'en-US';
  showToast('اب بولیں...', 'Listening for your answer...');
  rec.onresult = e => {
    const tr = e.results?.[0]?.[0]?.transcript || '';
    noteArea.value = (noteArea.value ? noteArea.value + ' ' : '') + tr;
    noteArea.focus();
  };
  rec.start();
}

async function submitDiagnosisAnswers() {
  if (!state.diag.caseData) return;
  setDiagnosisStepUI(3);
  const btn = document.getElementById('btn-diag-submit-answers');
  if (btn) btn.disabled = true;

  const customNote = document.getElementById('diag-custom-note')?.value.trim();
  if (customNote) state.diag.answers.custom_note = customNote;

  try {
    const res = await fetch(`/api/diagnosis/${state.diag.caseData.id}/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: state.diag.answers, save_report: true })
    });
    const data = await res.json();
    if (!res.ok) {
      setDiagnosisStepUI(2);
      return showToast(data.error_ur, data.error_en, 'error');
    }

    state.diag.reportRecord = data.report;
    setDiagnosisStepUI(4);
    renderDiagnosisReport(data.report);
    fetchDashboard();
  } catch (err) {
    setDiagnosisStepUI(2);
    showToast('مشترکہ تجزیہ مکمل کرنے میں خرابی پیش آئی۔', 'Failed to generate diagnosis report.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderDiagnosisReport(repRecord) {
  const container = document.getElementById('diag-stage-report');
  if (!container || !repRecord?.report) return;
  setDiagnosisStepUI(4);

  const isUr = state.lang === 'ur';
  const r = repRecord.report;
  const obs = (isUr ? r.observations_ur : r.observations_en) || [];
  const causes = (isUr ? r.possible_causes_ur : r.possible_causes_en) || [];
  const steps = (isUr ? r.next_steps_ur : r.next_steps_en) || [];
  const sources = repRecord.sources || [];

  const expertBanner = repRecord.expert_status === 'reviewed'
    ? `<div class="rounded-xl verified-badge p-4 text-xs">
        <strong>👩‍🔬 ${isUr ? 'زرعی ماہر کا تصدیق شدہ نوٹ:' : 'Verified Agricultural Expert Review:'}</strong>
        <p class="mt-1">${escapeHtml(pickBi(repRecord, 'expert_note'))}</p>
      </div>`
    : repRecord.expert_status === 'pending_review'
      ? `<div class="rounded-xl precaution-box p-3.5 text-xs">
          ⏳ ${isUr ? 'یہ کیس زرعی ماہر کو بھیج دیا گیا ہے اور جائزے کے مرحلے میں ہے۔' : 'This case has been referred to an Agricultural Expert and is awaiting review.'}
        </div>`
      : '';

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-botanical">
      <div>
        <span class="text-xs font-semibold text-botanical-primary">✓ ${escapeHtml(t('rep_save_btn'))}</span>
        <h2 class="font-headline text-xl font-bold text-botanical-main">${escapeHtml(t('rep_heading'))}</h2>
      </div>
      <div class="flex flex-wrap items-center gap-2 no-print">
        <button type="button" onclick="speakAdvisoryText(${JSON.stringify((pickBi(r, 'reasoning') + ' ' + steps.join(' '))).replace(/"/g, '&quot;')})" class="inline-flex items-center gap-1 rounded-full botanical-surface-high px-3 py-1.5 text-xs text-botanical-primary">
          <span class="material-symbols-outlined text-sm">volume_up</span>
          <span>${escapeHtml(t('voice_listen_btn'))}</span>
        </button>
        <button type="button" onclick="window.print()" class="inline-flex items-center gap-1 rounded-full botanical-surface-high px-3 py-1.5 text-xs text-botanical-main">
          <span class="material-symbols-outlined text-sm">print</span>
          <span>${escapeHtml(t('rep_print_btn'))}</span>
        </button>
      </div>
    </div>

    ${expertBanner}

    <!-- Case Summary -->
    <div class="rounded-xl botanical-card-low p-4">
      <h3 class="text-xs font-semibold text-botanical-primary mb-1">${escapeHtml(t('rep_summary'))}</h3>
      <p class="text-sm text-botanical-main">${escapeHtml(pickBi(r, 'summary'))}</p>
    </div>

    <!-- Visual Observations & Possible Causes -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-2">
        <h3 class="text-xs font-semibold text-botanical-primary flex items-center gap-1.5">
          <span class="material-symbols-outlined text-base">visibility</span>
          <span>${escapeHtml(t('rep_observations'))}</span>
        </h3>
        <ul class="list-disc ps-5 text-xs text-botanical-main space-y-1.5">${obs.map(o => `<li>${escapeHtml(o)}</li>`).join('')}</ul>
      </div>

      <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-2">
        <h3 class="text-xs font-semibold text-warning flex items-center gap-1.5">
          <span class="material-symbols-outlined text-base">help_clinic</span>
          <span>${escapeHtml(t('rep_causes'))}</span>
        </h3>
        <ul class="list-disc ps-5 text-xs text-botanical-main space-y-1.5">${causes.map(c => `<li>${escapeHtml(c)}</li>`).join('')}</ul>
      </div>
    </div>

    <!-- Reasoning (Combines Photo + Farmer Answers) -->
    <div class="rounded-xl botanical-card-low p-4">
      <h3 class="text-xs font-semibold text-botanical-primary mb-1">${escapeHtml(t('rep_reasoning'))}</h3>
      <p class="text-xs text-botanical-main">${escapeHtml(pickBi(r, 'reasoning'))}</p>
    </div>

    <!-- Safe Recommended Next Steps -->
    <div class="rounded-xl botanical-card-low p-4 border-s-4 border-brand-leaf">
      <h3 class="text-sm font-semibold text-botanical-primary mb-2">${escapeHtml(t('rep_next_steps'))}</h3>
      <ol class="list-decimal ps-5 text-sm text-botanical-main space-y-2">${steps.map(st => `<li>${escapeHtml(st)}</li>`).join('')}</ol>
    </div>

    <!-- Precautions & Uncertainty (No fabricated numeric confidence!) -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="rounded-xl precaution-box p-4 text-xs">
        <h3 class="font-semibold mb-1">⚠️ ${escapeHtml(t('rep_precautions'))}</h3>
        <p>${escapeHtml(pickBi(r, 'precautions'))}</p>
      </div>
      <div class="rounded-xl botanical-card-low p-4 text-xs">
        <h3 class="font-semibold text-botanical-muted mb-1">ℹ️ ${escapeHtml(t('rep_uncertainty'))}</h3>
        <p class="text-botanical-muted">${escapeHtml(pickBi(r, 'uncertainty'))}</p>
      </div>
    </div>

    <!-- What to Monitor & When to Contact an Expert -->
    <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-2 text-xs">
      <div><strong class="text-botanical-primary">${escapeHtml(t('rep_monitor'))}:</strong> <span class="text-botanical-main">${escapeHtml(pickBi(r, 'monitor'))}</span></div>
      <div><strong class="text-warning">${escapeHtml(t('rep_escalation'))}:</strong> <span class="text-botanical-main">${escapeHtml(pickBi(r, 'escalation'))}</span></div>
    </div>

    ${sources.length ? `<div class="text-[11px] text-botanical-muted">
      <strong>${escapeHtml(t('rep_sources'))}:</strong>
      ${sources.map(s => `${escapeHtml(isUr ? s.title_ur : s.title_en)} (${escapeHtml(s.publisher)})`).join(' · ')}
    </div>` : ''}

    <!-- Escalation & Feedback Actions -->
    <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-botanical no-print">
      <div class="flex items-center gap-2">
        <button type="button" onclick="submitQuickFeedback('${repRecord.id}', 'helpful')" class="inline-flex items-center gap-1 rounded-full botanical-surface-high px-3.5 py-1.5 text-xs text-botanical-main hover:border-brand-leaf">
          <span class="material-symbols-outlined text-sm text-botanical-primary">thumb_up</span>
          <span>${escapeHtml(t('rep_helpful'))}</span>
        </button>
        <button type="button" onclick="submitQuickFeedback('${repRecord.id}', 'not_helpful')" class="inline-flex items-center gap-1 rounded-full botanical-surface-high px-3.5 py-1.5 text-xs text-botanical-muted hover:text-botanical-main">
          <span class="material-symbols-outlined text-sm">thumb_down</span>
          <span>${escapeHtml(t('rep_not_helpful'))}</span>
        </button>
      </div>

      <button type="button" onclick="escalateReportToExpert('${repRecord.id}')" class="inline-flex items-center gap-1.5 rounded-full botanical-pill-active px-4 py-2 text-xs">
        <span class="material-symbols-outlined text-base">support_agent</span>
        <span>${escapeHtml(t('rep_expert_btn'))}</span>
      </button>
    </div>
  `;
}

function resetDiagnosisFlow() {
  state.diag = {
    step: 1,
    uploadId: null,
    sampleImageUrl: null,
    previewUrl: null,
    fileMeta: '',
    qualityWarningsUr: [],
    qualityWarningsEn: [],
    caseData: null,
    answers: {},
    reportRecord: null
  };
  document.getElementById('diag-empty-prompt')?.classList.remove('hidden');
  document.getElementById('diag-preview-wrap')?.classList.add('hidden');
  const fi = document.getElementById('diag-file-input');
  if (fi) fi.value = '';
  setDiagnosisStepUI(1);
}

async function escalateReportToExpert(reportId) {
  const note = window.prompt(
    state.lang === 'ur'
      ? 'زرعی ماہر کے لیے کوئی مختصر نوٹ درج کریں (اختیاری):'
      : 'Optional note for the local Agricultural Expert:',
    ''
  );
  if (note === null) return;
  const res = await fetch(`/api/reports/${reportId}/escalate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ note })
  });
  const data = await res.json();
  if (res.ok) {
    state.diag.reportRecord = data.report;
    renderDiagnosisReport(data.report);
    showToast('کیس زرعی ماہر کو بھیج دیا گیا ہے!', 'Case referred to Agricultural Expert for review!');
  }
}

async function submitQuickFeedback(targetId, rating) {
  await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_id: targetId, rating })
  });
  showToast('آپ کی قیمتی رائے کا شکریہ!', 'Thank you for your feedback!');
}

// ================= INTELLIGENT BILINGUAL ADVISORY LIBRARY & DETAIL PAGES =================

function verificationBadgeHtml(status) {
  const s = status || 'Unverified';
  const isUr = state.lang === 'ur';
  const isVerified = s === 'Officially Verified' || s === 'Expert Verified';
  const cls = isVerified ? 'verified-badge' : 'unverified-badge';
  const icon = s === 'Officially Verified' ? 'verified' : s === 'Expert Verified' ? 'task_alt' : 'help';
  const label = isUr
    ? (s === 'Officially Verified' ? 'سرکاری طور پر تصدیق شدہ' : s === 'Expert Verified' ? 'ماہر سے تصدیق شدہ' : 'غیر تصدیق شدہ')
    : s;
  return `<span class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}">
    <span class="material-symbols-outlined text-xs">${icon}</span>
    <span>${escapeHtml(label)}</span>
  </span>`;
}

function categoryBadgeLabel(cat, isUr) {
  const map = {
    crop_guide: isUr ? '18 نکاتی فصل گائیڈ' : '18-Point Crop Guide',
    disease: isUr ? 'بیماری' : 'Disease',
    insect_pest: isUr ? 'نقصان دہ کیڑا' : 'Insect Pest',
    fertilizer: isUr ? 'کھاد اور مٹی' : 'Fertilizer & Soil',
    irrigation: isUr ? 'آبپاشی' : 'Irrigation'
  };
  return map[cat] || cat;
}

function renderLibraryCardHtml(s, isUr) {
  const isCropGuide = s.type === 'crop_guide';
  const openAction = isCropGuide ? `openCropDetail('${escapeHtml(s.slug)}')` : `openAdvisoryDetail('${escapeHtml(s.id)}')`;
  const bodyHtml = isCropGuide
    ? `<p class="text-sm text-botanical-main leading-relaxed">${escapeHtml(pickBi(s, 'summary'))}</p>
       <div class="rounded-xl botanical-card-low p-3 text-xs flex flex-col gap-1.5">
         <div><strong class="text-botanical-primary">${isUr ? 'کاشت کا وقت:' : 'Sowing Window:'}</strong> <span class="text-botanical-muted">${escapeHtml(pickBi(s, 'sowing'))}</span></div>
         <div><strong class="text-botanical-primary">${isUr ? 'منظور شدہ اقسام:' : 'Approved Varieties:'}</strong> <span class="text-botanical-muted">${escapeHtml(pickBi(s, 'varieties'))}</span></div>
       </div>`
    : `${pickBi(s, 'symptoms') ? `<p class="text-xs text-botanical-muted"><strong>${isUr ? 'علامات:' : 'Symptoms:'}</strong> ${escapeHtml(pickBi(s, 'symptoms'))}</p>` : ''}
       <p class="text-sm text-botanical-main leading-relaxed">${escapeHtml(pickBi(s, 'guidance'))}</p>
       ${pickBi(s, 'precautions') ? `<div class="rounded-xl precaution-box p-3 text-xs leading-relaxed">
         <strong>⚠️ ${isUr ? 'احتیاط:' : 'Precaution:'}</strong> ${escapeHtml(pickBi(s, 'precautions'))}
       </div>` : ''}`;

  return `<article class="rounded-2xl botanical-card card-lift p-5 sm:p-6 flex flex-col justify-between gap-4">
    <div class="flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="rounded-full px-3 py-0.5 text-[11px] font-semibold" style="background: var(--primary-container); color: var(--on-primary-container);">
            ${escapeHtml(categoryBadgeLabel(s.category, isUr))}
          </span>
          <span class="rounded-full botanical-surface-high px-2.5 py-0.5 text-[11px] text-botanical-muted uppercase">${escapeHtml(s.crop)}</span>
        </div>
        ${verificationBadgeHtml(s.verification_status)}
      </div>
      <h2 onclick="${openAction}" class="font-headline text-lg font-bold text-botanical-main hover:text-botanical-primary cursor-pointer transition-colors">${escapeHtml(pickBi(s, 'title'))}</h2>
      ${bodyHtml}
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-botanical text-xs">
      <span class="text-botanical-muted truncate max-w-[260px]">🏛️ ${escapeHtml(s.source_org || 'Punjab Agriculture Extension')}</span>
      <div class="flex items-center gap-3">
        <button type="button" onclick="${openAction}" class="font-semibold text-botanical-primary hover:underline">
          ${escapeHtml(t('lib_view_details'))} →
        </button>
        <button type="button" onclick="askLibraryTopic(${JSON.stringify(pickBi(s, 'title')).replace(/"/g, '&quot;')})" class="text-botanical-muted hover:text-botanical-main">
          ${isUr ? 'اے آئی سے پوچھیں' : 'Ask AI'}
        </button>
      </div>
    </div>
  </article>`;
}

async function loadAdvisoryLibrary() {
  const q = document.getElementById('lib-search-input')?.value || '';
  const crop = document.getElementById('lib-crop-filter')?.value || '';
  const category = document.getElementById('lib-cat-filter')?.value || '';

  const params = new URLSearchParams({ q, crop, category });
  const res = await fetch(`/api/library?${params.toString()}`);
  const data = await res.json();
  const grid = document.getElementById('library-cards-grid');
  const countEl = document.getElementById('lib-result-count');
  if (!grid) return;
  const isUr = state.lang === 'ur';
  const items = data.results || data.sources || [];
  const related = data.related_results || [];

  if (countEl) {
    countEl.textContent = isUr ? `${items.length} مستند ریکارڈز` : `${items.length} Records Found`;
  }

  if (!items.length) {
    const sug = isUr
      ? ['گندم', 'گندم کی پیلی کنگی', 'کپاس سفید مکھی', 'یوریا', 'چاول']
      : ['Wheat', 'Wheat Yellow Rust', 'Cotton Whitefly', 'Urea', 'Rice'];
    const queryPrompt = q.trim() || (isUr ? 'میری فصل کی رہنمائی کریں' : 'Help me with my crop problem');
    grid.innerHTML = `<div class="md:col-span-2 rounded-2xl botanical-card p-8 text-center flex flex-col items-center gap-4">
      <span class="material-symbols-outlined text-4xl text-botanical-primary">search_off</span>
      <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'اس تلاش سے عین مطابق ریکارڈ نہیں ملا' : 'No exact matching record found'}</h2>
      <p class="text-xs text-botanical-muted max-w-md">${isUr ? 'آپ براہِ راست اے آئی مشیر سے یہ سوال پوچھ سکتے ہیں یا نیچے موجود قریبی متعلقہ ریکارڈز دیکھیں:' : 'Ask our AI Advisor directly about your query, try a popular search, or browse the closest related records below:'}</p>
      <div class="flex flex-wrap items-center justify-center gap-2.5">
        <button type="button" onclick="askLibraryTopic(${JSON.stringify(queryPrompt).replace(/"/g, '&quot;')})" class="mobile-tap inline-flex items-center gap-1.5 rounded-full botanical-btn-primary px-5 py-2.5 text-xs">
          <span class="material-symbols-outlined text-base">graphic_eq</span>
          <span>${escapeHtml(t('lib_ask_ai_about'))}</span>
        </button>
        ${sug.map(s => `<button type="button" onclick="quickLibrarySearch(${JSON.stringify(s).replace(/"/g, '&quot;')})" class="rounded-full botanical-surface-high px-3.5 py-2 text-xs text-botanical-main hover:border-brand-leaf">${escapeHtml(s)}</button>`).join('')}
      </div>
    </div>
    ${related.length ? `<div class="md:col-span-2 pt-2"><h3 class="font-headline text-base font-bold text-botanical-main mb-3">${escapeHtml(t('lib_related_heading'))}</h3></div>` + related.map(r => renderLibraryCardHtml(r, isUr)).join('') : ''}`;
    return;
  }

  grid.innerHTML = items.map(s => renderLibraryCardHtml(s, isUr)).join('');
}

function quickLibrarySearch(term) {
  const inp = document.getElementById('lib-search-input');
  if (inp) inp.value = term;
  document.getElementById('lib-crop-filter').value = '';
  document.getElementById('lib-cat-filter').value = '';
  loadAdvisoryLibrary();
}

async function openCropDetail(slug, pushUrl = true) {
  const res = await fetch(`/api/crops/${encodeURIComponent(slug)}`);
  const data = await res.json();
  if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');

  state.currentDetail = { type: 'crop', id: slug };
  if (pushUrl) window.history.pushState({ view: 'detail', type: 'crop', id: slug }, '', `/crop/${slug}`);
  navigateTo('detail');

  const isUr = state.lang === 'ur';
  const c = data.crop;
  const meta = data.section_meta || [];
  const related = data.related_advisories || [];
  const root = document.getElementById('detail-page-root');

  root.innerHTML = `
    <section class="rounded-2xl botanical-card p-5 sm:p-7 flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onclick="navigateTo('library')" class="inline-flex items-center gap-1.5 rounded-full botanical-surface-high px-4 py-2 text-xs text-botanical-main hover:border-brand-leaf">
          <span class="material-symbols-outlined text-base rtl-flip">arrow_back</span>
          <span>${escapeHtml(t('lib_back_btn'))}</span>
        </button>
        ${verificationBadgeHtml(c.verification_status)}
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        <div>
          <span class="text-xs font-semibold text-botanical-primary">${escapeHtml(isUr ? c.season_ur : c.season_en)} · ${escapeHtml(c.region || 'Punjab, Pakistan')}</span>
          <h1 class="font-headline text-2xl sm:text-3xl font-bold text-botanical-main mt-1">${escapeHtml(isUr ? c.name_ur : c.name_en)} — ${isUr ? 'مکمل 18 نکاتی زرعی گائیڈ' : '18-Point Punjab Production Guide'}</h1>
        </div>
        <button type="button" onclick="askLibraryTopic(${JSON.stringify((isUr ? c.name_ur : c.name_en) + (isUr ? ' کی کاشت اور دیکھ بھال کے بارے میں مشورہ دیں' : ' complete cultivation guidance in Punjab')).replace(/"/g, '&quot;')})" class="mobile-tap inline-flex items-center gap-2 rounded-full botanical-btn-primary px-5 py-2.5 text-xs shrink-0">
          <span class="material-symbols-outlined text-base">mic</span>
          <span>${isUr ? 'اس فصل پر آواز سے سوال پوچھیں' : 'Ask Voice Advisor'}</span>
        </button>
      </div>

      <div class="text-xs text-botanical-muted flex flex-wrap items-center gap-3 pt-2 border-t border-botanical">
        <span>🏛️ ${escapeHtml(c.source_org)}</span>
        <span>📅 ${escapeHtml(c.source_date || '')}</span>
        ${c.source_url ? `<a href="${escapeHtml(c.source_url)}" target="_blank" rel="noopener noreferrer" class="text-botanical-primary underline">${escapeHtml(c.source_url)}</a>` : `<span class="unverified-badge rounded-full px-2 py-0.5">${escapeHtml(c.citation_status || 'Pending Expert Citation')}</span>`}
      </div>
    </section>

    <!-- All 18 Structured Advisory Sections -->
    <section class="stagger-grid grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
      ${meta.map(m => {
        const val = c.sections?.[m.key];
        const text = isUr ? (val?.ur || val?.en || '—') : (val?.en || val?.ur || '—');
        return `<article class="rounded-2xl botanical-card p-5 flex flex-col gap-2">
          <div class="flex items-center gap-2.5">
            <span class="inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold shrink-0" style="background: var(--primary-container); color: var(--on-primary-container);">${m.num}</span>
            <h2 class="font-headline text-sm sm:text-base font-bold text-botanical-main">${escapeHtml(isUr ? m.ur : m.en)}</h2>
          </div>
          <p class="text-xs sm:text-sm text-botanical-muted leading-relaxed">${escapeHtml(text)}</p>
        </article>`;
      }).join('')}
    </section>

    <!-- Linked Diseases, Insect Pests, Fertilizers & Irrigation Guides -->
    ${related.length ? `<section class="rounded-2xl botanical-card p-5 sm:p-6 flex flex-col gap-4">
      <h2 class="font-headline text-xl font-bold text-botanical-main">${isUr ? 'متعلقہ بیماریاں، کیڑے، کھاد اور آبپاشی کی رپورٹس' : 'Related Diseases, Pests, Fertilizers & Irrigation Advisories'}</h2>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${related.map(r => `
          <button type="button" onclick="openAdvisoryDetail('${escapeHtml(r.id)}')" class="text-start rounded-xl botanical-card-low card-lift p-4 flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-semibold text-botanical-primary">${escapeHtml(categoryBadgeLabel(r.category, isUr))}</span>
              ${verificationBadgeHtml(r.verification_status)}
            </div>
            <h3 class="font-headline text-sm font-bold text-botanical-main">${escapeHtml(pickBi(r, 'title'))}</h3>
            <p class="text-xs text-botanical-muted line-clamp-2">${escapeHtml(pickBi(r, 'guidance'))}</p>
          </button>
        `).join('')}
      </div>
    </section>` : ''}
  `;
}

async function openAdvisoryDetail(id, pushUrl = true) {
  const res = await fetch(`/api/advisories/${encodeURIComponent(id)}`);
  const data = await res.json();
  if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');

  state.currentDetail = { type: 'advisory', id };
  if (pushUrl) window.history.pushState({ view: 'detail', type: 'advisory', id }, '', `/advisory/${id}`);
  navigateTo('detail');

  const isUr = state.lang === 'ur';
  const a = data.advisory;
  const relatedCrops = data.related_crops || [];
  const relatedAdvs = data.related_advisories || [];
  const root = document.getElementById('detail-page-root');

  const blocks = [
    { icon: 'science', title: isUr ? 'وجوہات اور سازگار حالات' : 'Causes & Favorable Conditions', body: pickBi(a, 'causes') },
    { icon: 'visibility', title: isUr ? 'ظاہری علامات' : 'Visible Symptoms', body: pickBi(a, 'symptoms') },
    { icon: 'search_check', title: isUr ? 'کھیت میں شناخت کا طریقہ' : 'Field Identification Guidance', body: pickBi(a, 'identification') },
    { icon: 'shield', title: isUr ? 'بچاؤ کی تدابیر' : 'Prevention Methods', body: pickBi(a, 'prevention') },
    { icon: 'task_alt', title: isUr ? 'سائنسی و زرعی تدارک کی سفارشات' : 'Scientifically Supported Management', body: pickBi(a, 'guidance') },
    { icon: 'support_agent', title: isUr ? 'زرعی ماہر سے کب رابطہ کریں' : 'When to Contact an Extension Expert', body: pickBi(a, 'escalation') }
  ].filter(b => b.body);

  root.innerHTML = `
    <section class="rounded-2xl botanical-card p-5 sm:p-7 flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onclick="navigateTo('library')" class="inline-flex items-center gap-1.5 rounded-full botanical-surface-high px-4 py-2 text-xs text-botanical-main hover:border-brand-leaf">
          <span class="material-symbols-outlined text-base rtl-flip">arrow_back</span>
          <span>${escapeHtml(t('lib_back_btn'))}</span>
        </button>
        <div class="flex flex-wrap items-center gap-2">
          <span class="rounded-full px-3 py-0.5 text-xs font-semibold" style="background: var(--primary-container); color: var(--on-primary-container);">${escapeHtml(categoryBadgeLabel(a.category, isUr))}</span>
          ${verificationBadgeHtml(a.verification_status)}
        </div>
      </div>

      <h1 class="font-headline text-2xl sm:text-3xl font-bold text-botanical-main">${escapeHtml(pickBi(a, 'title'))}</h1>

      <div class="flex flex-wrap items-center gap-2">
        ${relatedCrops.map(rc => `<button type="button" onclick="openCropDetail('${escapeHtml(rc.slug)}')" class="rounded-full botanical-surface-high px-3.5 py-1 text-xs font-semibold text-botanical-primary hover:border-brand-leaf">🌾 ${escapeHtml(isUr ? rc.name_ur : rc.name_en)} (${isUr ? '18 نکاتی گائیڈ' : '18-Point Guide'}) →</button>`).join('')}
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        ${blocks.map(b => `
          <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-1.5">
            <h2 class="font-headline text-sm font-bold text-botanical-primary flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base">${b.icon}</span>
              <span>${escapeHtml(b.title)}</span>
            </h2>
            <p class="text-xs sm:text-sm text-botanical-main leading-relaxed">${escapeHtml(b.body)}</p>
          </div>
        `).join('')}
      </div>

      ${pickBi(a, 'precautions') ? `<div class="rounded-xl precaution-box p-4 text-xs sm:text-sm leading-relaxed">
        <strong>⚠️ ${isUr ? 'حفاظتی احتیاط:' : 'Safety Precaution:'}</strong> ${escapeHtml(pickBi(a, 'precautions'))}
      </div>` : ''}

      <div class="text-xs text-botanical-muted flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-botanical">
        <div class="flex flex-wrap items-center gap-3">
          <span>🏛️ ${escapeHtml(a.source_org || 'Punjab Agriculture Extension')}</span>
          <span>📅 ${escapeHtml(a.source_date || '')}</span>
          ${a.source_url ? `<a href="${escapeHtml(a.source_url)}" target="_blank" rel="noopener noreferrer" class="text-botanical-primary underline">${escapeHtml(a.source_url)}</a>` : `<span class="unverified-badge rounded-full px-2 py-0.5">${escapeHtml(a.citation_status || 'Pending Expert Citation')}</span>`}
        </div>
        <button type="button" onclick="speakAdvisoryText(${JSON.stringify((pickBi(a, 'title') + '. ' + pickBi(a, 'guidance'))).replace(/"/g, '&quot;')}, '${state.lang}')" class="inline-flex items-center gap-1 rounded-full verified-badge px-3.5 py-1.5 text-xs font-semibold">
          <span class="material-symbols-outlined text-sm">volume_up</span>
          <span>${escapeHtml(t('voice_listen_btn'))}</span>
        </button>
      </div>
    </section>

    ${relatedAdvs.length ? `<section class="rounded-2xl botanical-card p-5 flex flex-col gap-3">
      <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'مزید متعلقہ مشورے' : 'Related Advisories'}</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${relatedAdvs.map(ra => `<button type="button" onclick="openAdvisoryDetail('${escapeHtml(ra.id)}')" class="text-start rounded-xl botanical-card-low card-lift p-3.5 text-xs font-semibold text-botanical-main hover:text-botanical-primary">${escapeHtml(pickBi(ra, 'title'))} →</button>`).join('')}
      </div>
    </section>` : ''}
  `;
}

function askLibraryTopic(topicTitle) {
  navigateTo('voice');
  if (!state.user) {
    openAuthModal();
    showToast('اے آئی مشیر سے سوال پوچھنے کے لیے پہلے لاگ ان کریں۔', 'Please sign in first to ask the AI Advisor.');
    return;
  }
  sendChatMessage(topicTitle, 'text');
}

// ================= EXCLUSIVE ROLE-PROTECTED ADMIN DASHBOARD (/admin) =================

async function loadAdminAndExpertView() {
  const guardEl = document.getElementById('admin-access-guard');
  const rootEl = document.getElementById('admin-dashboard-root');
  if (!guardEl || !rootEl) return;
  const isUr = state.lang === 'ur';

  const allowed = Boolean(state.user && state.user.is_exclusive_admin);
  if (!allowed) {
    rootEl.classList.add('hidden');
    guardEl.classList.remove('hidden');
    guardEl.innerHTML = `
      <span class="inline-flex items-center justify-center w-16 h-16 rounded-full precaution-box">
        <span class="material-symbols-outlined text-3xl">admin_panel_settings</span>
      </span>
      <h1 class="font-headline text-2xl font-bold text-botanical-main">${isUr ? 'ایڈمن ڈیش بورڈ — محدود رسائی' : 'Admin Dashboard — Restricted Access'}</h1>
      <p class="text-sm text-botanical-muted max-w-lg">
        ${isUr
          ? 'یہ کنسول صرف مجاز ایڈمن اکاؤنٹ کے لیے مخصوص ہے۔ اگر آپ ایڈمن ہیں تو اپنے ایڈمن اکاؤنٹ سے لاگ ان کریں۔'
          : 'This management portal is restricted exclusively to the authorized Admin account. If you are the administrator, please sign in with your admin credentials.'}
      </p>
      <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
        ${!state.user ? `<button type="button" onclick="openAuthModal()" class="mobile-tap rounded-full botanical-btn-primary px-6 py-2.5 text-sm">${isUr ? 'لاگ ان کریں' : 'Sign In'}</button>` : ''}
        <button type="button" onclick="navigateTo('home')" class="mobile-tap rounded-full botanical-surface-high text-botanical-main px-5 py-2.5 text-sm">
          ${isUr ? 'ہوم پر واپس جائیں' : 'Return to Home'}
        </button>
      </div>`;
    return;
  }

  guardEl.classList.add('hidden');
  rootEl.classList.remove('hidden');
  rootEl.classList.add('flex');

  try {
    const res = await fetch(`/api/admin/overview?q=${encodeURIComponent(state.adminSearch || '')}`);
    const data = await res.json();
    if (!res.ok) {
      rootEl.innerHTML = `<div class="rounded-xl danger-box p-5 text-sm">${escapeHtml(isUr ? data.error_ur : data.error_en)}</div>`;
      return;
    }
    state.adminData = data;
    renderAdminDashboard(data);
  } catch (err) {
    rootEl.innerHTML = `<div class="rounded-xl danger-box p-5 text-sm">Failed to load admin overview. Please refresh.</div>`;
  }
}

function setAdminTab(tab) {
  state.adminTab = tab;
  if (state.adminData) renderAdminDashboard(state.adminData);
}

function handleAdminSearchInput(val) {
  state.adminSearch = val;
  clearTimeout(window._admSearchTimer);
  window._admSearchTimer = setTimeout(() => loadAdminAndExpertView(), 220);
}

function renderAdminDashboard(data) {
  const rootEl = document.getElementById('admin-dashboard-root');
  if (!rootEl) return;
  const isUr = state.lang === 'ur';
  const c = data.counts || {};
  const isAdmin = data.role === 'admin';

  const kpiCards = [
    { icon: 'grain', label: isUr ? 'کل فصلیں' : 'Total Crops', val: c.total_crops },
    { icon: 'library_books', label: isUr ? 'کل مشورے' : 'Total Advisories', val: c.total_advisories },
    { icon: 'coronavirus', label: isUr ? 'بیماریاں' : 'Total Diseases', val: c.total_diseases },
    { icon: 'bug_report', label: isUr ? 'نقصان دہ کیڑے' : 'Insect Pests', val: c.total_insect_pests },
    { icon: 'compost', label: isUr ? 'کھاد اور آبپاشی' : 'Fert. & Irrigation', val: c.total_fertilizers_irrigation },
    { icon: 'pending_actions', label: isUr ? 'زیرِ التواء تصدیق' : 'Pending Verifications', val: c.pending_verifications }
  ];

  const tabs = [
    { id: 'crops', label: isUr ? `فصلیں (${data.crops.length})` : `Crops Manager (${data.crops.length})` },
    { id: 'advisories', label: isUr ? `بیماریاں، کیڑے و کھاد (${data.advisories.length})` : `Diseases, Pests & Fertilizers (${data.advisories.length})` },
    { id: 'reviews', label: isUr ? `ماہر کے کیسز (${data.expert_reviews.length})` : `Expert Case Reviews (${data.expert_reviews.length})` },
    { id: 'audit', label: isUr ? 'آڈٹ لاگ' : 'Audit Log' }
  ];

  let panelHtml = '';

  if (state.adminTab === 'crops') {
    panelHtml = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'پاکستانی فصلوں کا انتظام (18 نکاتی گائیڈز)' : 'Pakistani Crops Manager (18-Point Guides)'}</h2>
        <button type="button" onclick="openCropCrudModal(null)" class="mobile-tap inline-flex items-center gap-1.5 rounded-full botanical-btn-primary px-4 py-2 text-xs">
          <span class="material-symbols-outlined text-base">add</span>
          <span>${isUr ? 'نئی فصل شامل کریں' : 'Add New Crop'}</span>
        </button>
      </div>
      <div class="stagger-grid grid grid-cols-1 md:grid-cols-2 gap-4">
        ${data.crops.map(cr => `
          <article class="rounded-xl botanical-card-low p-4 flex flex-col justify-between gap-3">
            <div class="flex flex-col gap-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-headline text-base font-bold text-botanical-main">${escapeHtml(isUr ? cr.name_ur : cr.name_en)}</h3>
                ${verificationBadgeHtml(cr.verification_status)}
              </div>
              <p class="text-xs text-botanical-muted">${escapeHtml(isUr ? cr.season_ur : cr.season_en)} · 🏛️ ${escapeHtml(cr.source_org)}</p>
              <p class="text-xs text-botanical-main line-clamp-2">${escapeHtml(cr.sections?.intro?.[isUr ? 'ur' : 'en'] || '')}</p>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-botanical text-xs">
              <button type="button" onclick="openCropDetail('${escapeHtml(cr.slug)}')" class="text-botanical-primary font-semibold hover:underline">${isUr ? '18 نکات دیکھیں' : 'View 18 Sections'}</button>
              <div class="flex items-center gap-2">
                <button type="button" onclick="openCropCrudModal('${escapeHtml(cr.id)}')" class="rounded-full botanical-surface-high px-3 py-1 text-botanical-main hover:border-brand-leaf">${isUr ? 'ترمیم' : 'Edit'}</button>
                ${isAdmin ? `<button type="button" onclick="deleteAdminCrop('${escapeHtml(cr.id)}')" class="rounded-full danger-box px-3 py-1">${isUr ? 'حذف' : 'Delete'}</button>` : ''}
              </div>
            </div>
          </article>
        `).join('')}
      </div>`;
  } else if (state.adminTab === 'advisories') {
    panelHtml = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'بیماریاں، کیڑے، کھاد اور آبپاشی ریکارڈز' : 'Advisories, Diseases, Insect Pests & Fertilizers'}</h2>
        <button type="button" onclick="openAdvisoryCrudModal(null)" class="mobile-tap inline-flex items-center gap-1.5 rounded-full botanical-btn-primary px-4 py-2 text-xs">
          <span class="material-symbols-outlined text-base">add</span>
          <span>${isUr ? 'نیا ریکارڈ شامل کریں' : 'Add Advisory Record'}</span>
        </button>
      </div>
      <div class="flex flex-col gap-3">
        ${data.advisories.map(ad => `
          <article class="rounded-xl botanical-card-low p-4 flex flex-col gap-2.5">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div class="flex flex-wrap items-center gap-1.5 mb-1">
                  <span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style="background: var(--primary-container); color: var(--on-primary-container);">${escapeHtml(categoryBadgeLabel(ad.category, isUr))}</span>
                  <span class="text-[11px] text-botanical-muted uppercase">${escapeHtml((ad.affected_crops || [ad.crop]).join(', '))}</span>
                </div>
                <h3 class="font-headline text-sm sm:text-base font-bold text-botanical-main">${escapeHtml(pickBi(ad, 'title'))}</h3>
              </div>
              ${verificationBadgeHtml(ad.verification_status)}
            </div>
            <p class="text-xs text-botanical-muted line-clamp-2">${escapeHtml(pickBi(ad, 'guidance'))}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-botanical text-xs">
              <span class="text-botanical-muted">🏛️ ${escapeHtml(ad.source_org)} · ${escapeHtml(ad.source_date || '')}</span>
              <div class="flex flex-wrap items-center gap-1.5">
                <button type="button" onclick="quickVerifyAdvisory('${escapeHtml(ad.id)}', 'Officially Verified')" class="rounded-full verified-badge px-2.5 py-1 text-[11px] font-semibold">✓ ${isUr ? 'سرکاری تصدیق' : 'Official'}</button>
                <button type="button" onclick="quickVerifyAdvisory('${escapeHtml(ad.id)}', 'Expert Verified')" class="rounded-full botanical-surface-high px-2.5 py-1 text-[11px] text-botanical-primary font-semibold">✓ ${isUr ? 'ماہر تصدیق' : 'Expert'}</button>
                <button type="button" onclick="quickVerifyAdvisory('${escapeHtml(ad.id)}', 'Unverified')" class="rounded-full unverified-badge px-2.5 py-1 text-[11px]">${isUr ? 'غیر تصدیق شدہ' : 'Unverified'}</button>
                <button type="button" onclick="openAdvisoryCrudModal('${escapeHtml(ad.id)}')" class="rounded-full botanical-surface-high px-3 py-1 text-botanical-main">${isUr ? 'ترمیم' : 'Edit'}</button>
                ${isAdmin ? `<button type="button" onclick="deleteAdminAdvisory('${escapeHtml(ad.id)}')" class="rounded-full danger-box px-3 py-1">${isUr ? 'حذف' : 'Delete'}</button>` : ''}
              </div>
            </div>
          </article>
        `).join('')}
      </div>`;
  } else if (state.adminTab === 'reviews') {
    panelHtml = `
      <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'کسانوں کے بھیجے گئے کیسز کا ماہرانہ جائزہ' : 'Farmer-Submitted Crop Diagnosis Referrals'}</h2>
      <div class="flex flex-col gap-3">
        ${data.expert_reviews.map(er => `
          <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-sm text-botanical-main">${escapeHtml(isUr ? er.crop_ur : er.crop_en)} · ${escapeHtml(er.district)}</span>
              <span class="rounded-full px-3 py-0.5 text-xs font-semibold ${er.status === 'reviewed' ? 'verified-badge' : 'precaution-box'}">${escapeHtml(er.status === 'reviewed' ? (isUr ? 'تصدیق شدہ' : 'Reviewed') : (isUr ? 'زیرِ التواء' : 'Pending'))}</span>
            </div>
            <p class="text-xs text-botanical-muted">${escapeHtml(isUr ? (er.report_summary?.summary_ur || er.report_summary?.summary_en || '') : (er.report_summary?.summary_en || er.report_summary?.summary_ur || ''))}</p>
            ${er.farmer_note ? `<p class="text-xs text-botanical-primary font-medium">${isUr ? 'کسان کا نوٹ:' : 'Farmer Note:'} "${escapeHtml(er.farmer_note)}"</p>` : ''}
            <div class="flex flex-col sm:flex-row gap-2">
              <input id="exp-note-${er.id}" type="text" value="${escapeHtml(isUr ? (er.expert_notes_ur || er.expert_notes_en || '') : (er.expert_notes_en || er.expert_notes_ur || ''))}" placeholder="${isUr ? 'تصدیق شدہ زرعی مشورہ درج کریں...' : 'Enter verified expert guidance...'}" class="flex-1 rounded-lg botanical-input text-xs px-3 py-2">
              <button type="button" onclick="saveExpertReview('${er.id}')" class="mobile-tap rounded-full botanical-btn-primary px-4 py-2 text-xs">${isUr ? 'تصدیق شدہ مشورہ محفوظ کریں' : 'Save Verified Advice'}</button>
            </div>
          </div>
        `).join('')}
      </div>`;
  } else {
    panelHtml = `
      <h2 class="font-headline text-lg font-bold text-botanical-main">${isUr ? 'حالیہ ایڈمن و ماہر آڈٹ لاگ' : 'Recent Admin & Verification Audit Log'}</h2>
      <div class="flex flex-col gap-2">
        ${(data.audit_logs || []).map(log => `
          <div class="rounded-lg botanical-card-low p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <div><strong class="text-botanical-primary">${escapeHtml(log.action)}</strong> — <span class="text-botanical-main">${escapeHtml(log.detail)}</span></div>
            <span class="font-mono text-[11px] text-botanical-muted">${new Date(log.created_at).toLocaleString()}</span>
          </div>
        `).join('')}
      </div>`;
  }

  rootEl.innerHTML = `
    <section class="rounded-2xl botanical-card p-5 sm:p-7 flex flex-col gap-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span class="rounded-full verified-badge px-3 py-0.5 text-[11px] font-semibold uppercase">${isUr ? 'ایڈمن رسائی' : 'Admin Access'}</span>
          <h1 class="font-headline text-2xl sm:text-3xl font-bold text-botanical-main mt-1">${isUr ? 'ایڈمن اور زرعی ماہر کنٹرول ڈیش بورڈ' : 'Admin & Agri-Expert Management Dashboard'}</h1>
        </div>
        <div class="w-full sm:w-72 relative">
          <span class="material-symbols-outlined text-base text-botanical-muted absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none">search</span>
          <input type="search" value="${escapeHtml(state.adminSearch)}" oninput="handleAdminSearchInput(this.value)" placeholder="${isUr ? 'تمام ریکارڈز میں تلاش کریں...' : 'Global admin search...'}" class="w-full rounded-full botanical-input text-xs ps-9 pe-3 py-2">
        </div>
      </div>

      <!-- Real-Time Live DB KPI Overview -->
      <div class="stagger-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        ${kpiCards.map(k => `
          <div class="rounded-xl botanical-card-low p-4 flex flex-col gap-1">
            <div class="flex items-center gap-1.5 text-botanical-muted text-[11px]">
              <span class="material-symbols-outlined text-base text-botanical-primary">${k.icon}</span>
              <span>${escapeHtml(k.label)}</span>
            </div>
            <p class="font-headline text-2xl font-bold text-botanical-main tabular-nums">${k.val ?? 0}</p>
          </div>
        `).join('')}
      </div>

      <!-- Admin Sub-Navigation Tabs -->
      <div class="nav-scroll flex items-center gap-1.5 pb-1">
        ${tabs.map(tb => `
          <button type="button" onclick="setAdminTab('${tb.id}')" class="shrink-0 mobile-tap rounded-full px-4 py-2 text-xs font-semibold transition-all ${state.adminTab === tb.id ? 'botanical-pill-active' : 'botanical-surface-high text-botanical-muted hover:text-botanical-main'}">
            ${escapeHtml(tb.label)}
          </button>
        `).join('')}
      </div>
    </section>

    <section class="rounded-2xl botanical-card p-5 sm:p-6 flex flex-col gap-4 view-enter">
      ${panelHtml}
    </section>`;
}

function closeAdminCrudModal() {
  document.getElementById('admin-crud-modal')?.classList.add('hidden');
}

function openCropCrudModal(cropId) {
  const modal = document.getElementById('admin-crud-modal');
  const body = document.getElementById('admin-crud-modal-body');
  const existing = cropId ? (state.adminData?.crops || []).find(c => c.id === cropId) : null;
  const meta = state.adminData?.section_meta || [];

  body.innerHTML = `
    <div class="flex items-center justify-between">
      <h2 class="font-headline text-lg font-bold text-botanical-main">${existing ? 'Edit Crop Record' : 'Add New Pakistani Crop'}</h2>
      <button type="button" onclick="closeAdminCrudModal()" class="w-8 h-8 rounded-full botanical-surface-high inline-flex items-center justify-center">✕</button>
    </div>
    <form onsubmit="submitCropCrud(event, '${existing ? existing.id : ''}')" class="flex flex-col gap-3 text-xs">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input id="crud-crop-en" required value="${escapeHtml(existing?.name_en || '')}" placeholder="Crop Name (English, e.g., Chickpea)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-crop-ur" required value="${escapeHtml(existing?.name_ur || '')}" placeholder="فصل کا نام (اردو، مثلاً چنا)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-crop-season-en" value="${escapeHtml(existing?.season_en || 'Rabi / Kharif')}" placeholder="Season (EN)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-crop-season-ur" value="${escapeHtml(existing?.season_ur || 'ربیع / خریف')}" placeholder="موسم (UR)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-crop-org" value="${escapeHtml(existing?.source_org || 'Punjab Agriculture Department (Extension)')}" placeholder="Authentic Source Organization" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-crop-url" value="${escapeHtml(existing?.source_url || '')}" placeholder="Reference Portal URL (optional, never fabricate)" class="rounded-lg botanical-input px-3 py-2">
        <select id="crud-crop-ver" class="rounded-lg botanical-input px-3 py-2 sm:col-span-2">
          <option value="Officially Verified" ${existing?.verification_status === 'Officially Verified' ? 'selected' : ''}>Officially Verified</option>
          <option value="Expert Verified" ${existing?.verification_status === 'Expert Verified' ? 'selected' : ''}>Expert Verified</option>
          <option value="Unverified" ${(!existing || existing?.verification_status === 'Unverified') ? 'selected' : ''}>Unverified</option>
        </select>
      </div>
      <div class="max-h-72 overflow-y-auto flex flex-col gap-2.5 pe-1 border-t border-botanical pt-3">
        ${meta.map(m => `
          <div class="rounded-lg botanical-card-low p-3 flex flex-col gap-1.5">
            <label class="font-semibold text-botanical-primary">${m.num}. ${escapeHtml(m.en)} / ${escapeHtml(m.ur)}</label>
            <textarea id="crud-sec-${m.key}-en" rows="2" placeholder="English guidance..." class="rounded-lg botanical-input p-2 text-xs">${escapeHtml(existing?.sections?.[m.key]?.en || '')}</textarea>
            <textarea id="crud-sec-${m.key}-ur" rows="2" placeholder="اردو رہنمائی..." class="rounded-lg botanical-input p-2 text-xs">${escapeHtml(existing?.sections?.[m.key]?.ur || '')}</textarea>
          </div>
        `).join('')}
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeAdminCrudModal()" class="rounded-full botanical-surface-high px-4 py-2">Cancel</button>
        <button type="submit" class="rounded-full botanical-btn-primary px-6 py-2">Save Crop Record</button>
      </div>
    </form>`;
  modal.classList.remove('hidden');
}

async function submitCropCrud(e, existingId) {
  e.preventDefault();
  const meta = state.adminData?.section_meta || [];
  const sections = {};
  for (const m of meta) {
    sections[m.key] = {
      en: document.getElementById(`crud-sec-${m.key}-en`)?.value || '',
      ur: document.getElementById(`crud-sec-${m.key}-ur`)?.value || ''
    };
  }
  const payload = {
    name_en: document.getElementById('crud-crop-en').value,
    name_ur: document.getElementById('crud-crop-ur').value,
    season_en: document.getElementById('crud-crop-season-en').value,
    season_ur: document.getElementById('crud-crop-season-ur').value,
    source_org: document.getElementById('crud-crop-org').value,
    source_url: document.getElementById('crud-crop-url').value,
    verification_status: document.getElementById('crud-crop-ver').value,
    sections
  };
  const url = existingId ? `/api/admin/crops/${existingId}` : '/api/admin/crops';
  const method = existingId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');
  closeAdminCrudModal();
  showToast('فصل کا ریکارڈ محفوظ ہو گیا!', 'Crop record saved to database!');
  loadAdminAndExpertView();
}

async function deleteAdminCrop(id) {
  if (!window.confirm('Delete this crop record permanently?')) return;
  const res = await fetch(`/api/admin/crops/${id}`, { method: 'DELETE' });
  if (res.ok) {
    showToast('فصل حذف کر دی گئی۔', 'Crop deleted.');
    loadAdminAndExpertView();
  }
}

function openAdvisoryCrudModal(advId) {
  const modal = document.getElementById('admin-crud-modal');
  const body = document.getElementById('admin-crud-modal-body');
  const existing = advId ? (state.adminData?.advisories || []).find(a => a.id === advId) : null;

  body.innerHTML = `
    <div class="flex items-center justify-between">
      <h2 class="font-headline text-lg font-bold text-botanical-main">${existing ? 'Edit Advisory Record' : 'Add Disease, Pest, Fertilizer or Irrigation Record'}</h2>
      <button type="button" onclick="closeAdminCrudModal()" class="w-8 h-8 rounded-full botanical-surface-high inline-flex items-center justify-center">✕</button>
    </div>
    <form onsubmit="submitAdvisoryCrud(event, '${existing ? existing.id : ''}')" class="flex flex-col gap-3 text-xs">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <select id="crud-adv-cat" class="rounded-lg botanical-input px-3 py-2">
          <option value="disease" ${existing?.category === 'disease' ? 'selected' : ''}>Disease (بیماری)</option>
          <option value="insect_pest" ${existing?.category === 'insect_pest' ? 'selected' : ''}>Insect Pest (کیڑا)</option>
          <option value="fertilizer" ${existing?.category === 'fertilizer' ? 'selected' : ''}>Fertilizer & Soil (کھاد و مٹی)</option>
          <option value="irrigation" ${existing?.category === 'irrigation' ? 'selected' : ''}>Irrigation (آبپاشی)</option>
        </select>
        <input id="crud-adv-crops" required value="${escapeHtml((existing?.affected_crops || [existing?.crop || 'wheat']).join(', '))}" placeholder="Affected crops (comma-separated slugs: wheat, rice)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-adv-title-en" required value="${escapeHtml(existing?.title_en || '')}" placeholder="Title (English)" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-adv-title-ur" required value="${escapeHtml(existing?.title_ur || '')}" placeholder="عنوان (اردو)" class="rounded-lg botanical-input px-3 py-2">
        <textarea id="crud-adv-sym-en" rows="2" placeholder="Visible Symptoms (EN)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.symptoms_en || '')}</textarea>
        <textarea id="crud-adv-sym-ur" rows="2" placeholder="ظاہری علامات (UR)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.symptoms_ur || '')}</textarea>
        <textarea id="crud-adv-guide-en" required rows="3" placeholder="Management Recommendations (EN)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.guidance_en || '')}</textarea>
        <textarea id="crud-adv-guide-ur" required rows="3" placeholder="زرعی سفارشات (UR)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.guidance_ur || '')}</textarea>
        <textarea id="crud-adv-prec-en" rows="2" placeholder="Safety Precautions (EN)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.precautions_en || '')}</textarea>
        <textarea id="crud-adv-prec-ur" rows="2" placeholder="احتیاطی تدابیر (UR)" class="rounded-lg botanical-input p-2">${escapeHtml(existing?.precautions_ur || '')}</textarea>
        <input id="crud-adv-org" value="${escapeHtml(existing?.source_org || 'Ayub Agricultural Research Institute (AARI), Faisalabad')}" placeholder="Authentic Source Organization" class="rounded-lg botanical-input px-3 py-2">
        <input id="crud-adv-url" value="${escapeHtml(existing?.source_url || '')}" placeholder="Verified Extension URL (leave blank if unverified)" class="rounded-lg botanical-input px-3 py-2">
        <select id="crud-adv-ver" class="rounded-lg botanical-input px-3 py-2 sm:col-span-2">
          <option value="Officially Verified" ${existing?.verification_status === 'Officially Verified' ? 'selected' : ''}>Officially Verified</option>
          <option value="Expert Verified" ${existing?.verification_status === 'Expert Verified' ? 'selected' : ''}>Expert Verified</option>
          <option value="Unverified" ${(!existing || existing?.verification_status === 'Unverified') ? 'selected' : ''}>Unverified</option>
        </select>
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeAdminCrudModal()" class="rounded-full botanical-surface-high px-4 py-2">Cancel</button>
        <button type="submit" class="rounded-full botanical-btn-primary px-6 py-2">Save Advisory</button>
      </div>
    </form>`;
  modal.classList.remove('hidden');
}

async function submitAdvisoryCrud(e, existingId) {
  e.preventDefault();
  const payload = {
    category: document.getElementById('crud-adv-cat').value,
    affected_crops: document.getElementById('crud-adv-crops').value,
    title_en: document.getElementById('crud-adv-title-en').value,
    title_ur: document.getElementById('crud-adv-title-ur').value,
    symptoms_en: document.getElementById('crud-adv-sym-en').value,
    symptoms_ur: document.getElementById('crud-adv-sym-ur').value,
    guidance_en: document.getElementById('crud-adv-guide-en').value,
    guidance_ur: document.getElementById('crud-adv-guide-ur').value,
    precautions_en: document.getElementById('crud-adv-prec-en').value,
    precautions_ur: document.getElementById('crud-adv-prec-ur').value,
    source_org: document.getElementById('crud-adv-org').value,
    source_url: document.getElementById('crud-adv-url').value,
    verification_status: document.getElementById('crud-adv-ver').value
  };
  const url = existingId ? `/api/admin/advisories/${existingId}` : '/api/admin/advisories';
  const method = existingId ? 'PUT' : 'POST';
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) return showToast(data.error_ur, data.error_en, 'error');
  closeAdminCrudModal();
  showToast('مشاورتی ریکارڈ محفوظ اور لائبریری میں اپ ڈیٹ ہو گیا!', 'Advisory saved and immediately live in Advisory Library!');
  loadAdminAndExpertView();
}

async function quickVerifyAdvisory(id, verification_status) {
  const res = await fetch(`/api/admin/advisories/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verification_status })
  });
  if (res.ok) {
    showToast(`تصدیق کی حیثیت اپ ڈیٹ: ${verification_status}`, `Updated status to ${verification_status}`);
    loadAdminAndExpertView();
  }
}

async function deleteAdminAdvisory(id) {
  if (!window.confirm('Delete this advisory record permanently?')) return;
  const res = await fetch(`/api/admin/advisories/${id}`, { method: 'DELETE' });
  if (res.ok) {
    showToast('ریکارڈ حذف کر دیا گیا۔', 'Advisory record deleted.');
    loadAdminAndExpertView();
  }
}

async function saveExpertReview(referralId) {
  const note = document.getElementById(`exp-note-${referralId}`)?.value || '';
  const res = await fetch(`/api/expert/cases/${referralId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notes_ur: note, notes_en: note, status: 'reviewed' })
  });
  if (res.ok) {
    showToast('ماہر کی تصدیق محفوظ کر دی گئی!', 'Expert verification saved!');
    loadAdminAndExpertView();
  }
}

// ================= VISUAL FIELD & CROP GALLERY (public/images/) =================

async function loadGalleryShowcase() {
  try {
    const res = await fetch('/api/gallery');
    const data = await res.json();
    state.galleryItems = data.items || [];
    renderGalleryShowcase();
  } catch (err) {
    console.warn('Gallery load notice:', err);
  }
}

function renderGalleryShowcase() {
  const grid = document.getElementById('home-gallery-grid');
  if (!grid || !state.galleryItems.length) return;
  const isUr = state.lang === 'ur';
  grid.innerHTML = state.galleryItems.map(item => `
    <figure class="rounded-2xl botanical-card overflow-hidden card-lift flex flex-col">
      <div class="aspect-[4/3] w-full overflow-hidden bg-black/5">
        <img src="${escapeHtml(item.url)}" alt="${escapeHtml(isUr ? item.label_ur : item.label_en)}" loading="lazy" class="w-full h-full object-cover">
      </div>
      <figcaption class="p-4 flex items-center justify-between gap-2">
        <span class="font-headline text-sm font-semibold text-botanical-main">${escapeHtml(isUr ? item.label_ur : item.label_en)}</span>
        <span class="material-symbols-outlined text-base text-botanical-primary">eco</span>
      </figcaption>
    </figure>
  `).join('');
}

// ================= BOOTSTRAP =================

document.addEventListener('DOMContentLoaded', async () => {
  applyTheme(state.theme);
  setLanguage(state.lang);
  await initSession();
  await fetchDashboard();
  await fetchConversations();
  await loadGalleryShowcase();

  const rawPath = window.location.pathname.replace(/^\//, '');
  if (rawPath.startsWith('crop/')) {
    await openCropDetail(rawPath.replace('crop/', ''), false);
  } else if (rawPath.startsWith('advisory/')) {
    await openAdvisoryDetail(rawPath.replace('advisory/', ''), false);
  } else if (rawPath && ['overview', 'voice', 'diagnostics', 'library', 'admin'].includes(rawPath)) {
    navigateTo(rawPath);
  } else {
    navigateTo('home');
  }
});
