/**
 * Comprehensive End-to-End Verification Suite for Farmer AI
 * Verifies Data Preservation, Strict Single-Language UI, Visitor vs. Customer vs. Exclusive Admin RBAC,
 * Bilingual Search + Related-Match Fallback, Interactive Voice/Chat Q&A, Theme Contrast, and Live Camera.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const BASE = `http://localhost:${process.env.PORT || 3000}`;

async function run() {
  console.log('Running Farmer AI comprehensive verification against', BASE);

  // 1. Static Home, Theme CSS, Light Mode Contrast, Auth Gates & No Role-Switcher Bypasses
  const homeRes = await fetch(`${BASE}/`);
  assert.strictEqual(homeRes.status, 200);
  const html = await homeRes.text();
  assert(html.includes('openLiveCamera'), 'Live camera capture trigger must exist');
  assert(html.includes('camera-modal'), 'Desktop webcam preview modal must exist');
  assert(html.includes('admin-access-guard'), 'Admin access guard must exist (never blank)');
  assert(html.includes('id="primary-text-nav"') && html.includes('hidden md:flex'), 'Duplicate text nav pill must be hidden on mobile');
  assert(html.includes('id="mobile-icon-nav"') && html.includes('flex md:hidden'), 'Compact mobile icon nav bar must exist for mobile viewports');
  assert(html.includes('id="mobile-nav-admin-btn"'), 'Mobile admin icon button must exist and be role-gated');
  assert(!html.includes('voice-field-summary'), 'Active Field Context telemetry clutter must be removed from Voice & Chat');
  assert(!html.includes('soil_telemetry_title'), 'Soil Telemetry clutter must be removed from Crop Diagnosis');
  assert(html.includes('btn-voice-chat-mode') && html.includes('chat-photo-preview-bar'), '1-to-1 Voice Chat button and photo attachment preview chip must exist');
  assert(html.includes('inline-recording-bar') && html.includes('hero-get-started-btn'), 'Inline bottom-bar voice recording and Landing Page Get Started CTA must exist');
  assert(html.includes('accounts.google.com/gsi/client') && html.includes('google-signin-btn'), 'Google Identity Services script and Continue with Google container must exist');
  assert(!html.includes('psychology') && !html.includes('hero-logo-full') && !html.includes('modal-logo-emblem') && !html.includes('diag-logo-emblem'), 'Extra generic AI brain icons and duplicate template logos must be removed');
  assert(html.includes('home-gallery-grid'), 'Visual showcase gallery section must exist on Home');
  const galleryRes = await (await fetch(`${BASE}/api/gallery`)).json();
  assert(Array.isArray(galleryRes.items) && galleryRes.items.length >= 1, '/api/gallery must return gallery items');

  // Verify Google Auth config & validation endpoints
  const authCfg = await (await fetch(`${BASE}/api/auth/config`)).json();
  assert.strictEqual(authCfg.google_enabled, true, '/api/auth/config must expose Google Sign-In enabled status');
  assert(authCfg.google_client_id && authCfg.google_client_id.includes('.apps.googleusercontent.com'), 'Valid GOOGLE_CLIENT_ID must be exposed safely');
  const badGoogleRes = await fetch(`${BASE}/api/auth/google`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: '' })
  });
  assert.strictEqual(badGoogleRes.status, 400, '/api/auth/google must reject missing credentials');
  assert(html.includes('voice-auth-gate') && html.includes('diag-auth-gate'), 'Visitor auth gates must exist for Voice & Diagnosis');
  assert(html.includes('data-i18n="auth_modal_title"'), 'Account modal must use strict single-language data-i18n');
  assert(!html.includes('1-Click Local Role Switcher'), '1-Click Local Role Switcher must be completely removed');
  assert(!html.includes('switchDemoRole'), 'switchDemoRole must be completely removed from HTML');
  assert(!html.includes('loginAsGuestFarmer') && !html.includes('reg-district'), 'Guest button and District registration input must be removed');

  const i18nJs = await (await fetch(`${BASE}/js/i18n.js`)).text();
  assert(i18nJs.includes("auth_login_heading: 'Admin Sign In'"), 'Sign In section must be labeled "Admin Sign In"');

  const appJs = await (await fetch(`${BASE}/js/app.js`)).text();
  assert(!appJs.includes('switchDemoRole'), 'switchDemoRole must be completely removed from app.js');
  assert(!appJs.includes('Enter as Admin'), 'Enter as Admin bypass button must be completely removed');
  assert(!appJs.includes('Enter as Agri Expert'), 'Enter as Agri Expert bypass button must be completely removed');
  assert(appJs.includes('translateSelectOptions') && appJs.includes('is_exclusive_admin'), 'Dynamic select localization and exclusive admin guard must exist');
  assert(appJs.includes('data-mobile-nav') && appJs.includes('data-i18n-title'), 'Mobile icon nav active state and localized tooltips must exist');

  const cssRes = await fetch(`${BASE}/css/styles.css`);
  const css = await cssRes.text();
  assert(css.includes('#4A3200') && css.includes('.precaution-box'), 'High-contrast Light Mode precaution text (#4A3200) must be defined');
  assert(css.includes('@keyframes fadeSlideUp'), 'Smooth page/card entrance animations must be defined');
  assert(css.includes('@media (max-width: 768px)') && css.includes('#primary-text-nav') && css.includes('overflow-x: hidden !important') && css.includes('calc(100vw - 24px)'), 'Mobile 375x812 / 390x844 CSS safeguards must be defined');
  console.log('✓ Sage Green & Off-White theme, Light Mode contrast, mobile 375x812/390x844 layout rules, single-language markup & zero role-switcher bypasses verified');

  // 2. Existing User Data Preservation & Exclusive Admin Record Check
  const dbRaw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'farmer_ai_db.json'), 'utf8'));
  const requiredKeys = ['users', 'sessions', 'fields', 'conversations', 'messages', 'uploads', 'diagnosis_cases', 'reports', 'knowledge_sources', 'feedback', 'expert_reviews', 'audit_logs', 'metrics', 'crops', 'advisories'];
  for (const k of requiredKeys) {
    assert(dbRaw[k] !== undefined, `Top-level DB section "${k}" must be preserved`);
  }
  const alisha = dbRaw.users.find(u => (u.phone_or_email || '').toLowerCase() === 'alishajahangir08@gmail.com');
  assert(alisha, 'Existing user Alisha (alishajahangir08@gmail.com) must be preserved');
  assert.strictEqual(alisha.role, 'admin', 'alishajahangir08@gmail.com must have role "admin"');
  assert(alisha.password_hash && alisha.password_hash.length > 10, 'Alisha existing password_hash must be preserved');
  assert(dbRaw.crops.length >= 11, 'All 11 core Pakistani crops must be populated');
  console.log(`✓ Existing data preserved (${dbRaw.users.length} users, Alisha=admin, ${dbRaw.crops.length} 18-point crops, ${dbRaw.advisories.length} advisories)`);

  // 3. Disabled Role-Switcher Endpoint Check
  const demoSwitchRes = await fetch(`${BASE}/api/auth/demo-switch`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'admin' })
  });
  assert.strictEqual(demoSwitchRes.status, 403, '/api/auth/demo-switch must be disabled (403)');
  console.log('✓ /api/auth/demo-switch returns 403 (disabled)');

  // 4. Signed-Out Visitor Permissions (Browse-Only Allowed, Q&A / Diagnosis / Admin Blocked)
  assert.strictEqual((await fetch(`${BASE}/api/dashboard`)).status, 200, 'Visitor can browse dashboard');
  assert.strictEqual((await fetch(`${BASE}/api/library?q=Wheat`)).status, 200, 'Visitor can browse library');
  assert.strictEqual((await fetch(`${BASE}/api/crops/wheat`)).status, 200, 'Visitor can view 18-point crop guide');
  assert.strictEqual((await fetch(`${BASE}/api/advisories/adv_wheat_yellow_rust`)).status, 200, 'Visitor can view advisory detail');

  const visitorChat = await fetch(`${BASE}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hello' })
  });
  assert.strictEqual(visitorChat.status, 401, 'Signed-out visitor must be blocked (401) from Voice & Chat Q&A');

  const visitorDiag = await fetch(`${BASE}/api/diagnosis/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ crop: 'wheat', sample_image_url: '/assets/crop-wheat-rust.svg' })
  });
  assert.strictEqual(visitorDiag.status, 401, 'Signed-out visitor must be blocked (401) from Crop Diagnosis');

  const visitorAdmin = await fetch(`${BASE}/api/admin/overview`);
  assert.strictEqual(visitorAdmin.status, 403, 'Signed-out visitor must be blocked (403) from /api/admin/overview');
  console.log('✓ Signed-out visitor permissions verified (browse=200, chat=401, diagnosis=401, admin=403)');

  // 5. Intelligent Bilingual Advisory Library Search & Smart Related-Match Fallback
  const wheatRes = await (await fetch(`${BASE}/api/library?q=Wheat`)).json();
  assert(wheatRes.results.length >= 4, `"Wheat" must return multiple records (got ${wheatRes.results.length})`);

  const rustRes = await (await fetch(`${BASE}/api/library?q=${encodeURIComponent('wheat yellow rust')}`)).json();
  assert(rustRes.results.length >= 1, '"wheat yellow rust" must return results');
  assert(rustRes.results[0].id === 'adv_wheat_yellow_rust', 'Top match for "wheat yellow rust" should be Wheat Yellow & Brown Leaf Rust');

  const cottonRes = await (await fetch(`${BASE}/api/library?q=Cotton`)).json();
  assert(cottonRes.results.length >= 3, `"Cotton" must return crop guide + pests (got ${cottonRes.results.length})`);

  const urWheatRes = await (await fetch(`${BASE}/api/library?q=${encodeURIComponent('گندم')}`)).json();
  assert(urWheatRes.results.length >= 4, 'Urdu query "گندم" must return all wheat records');

  const urWhiteflyRes = await (await fetch(`${BASE}/api/library?q=${encodeURIComponent('سفید مکھی')}`)).json();
  assert(urWhiteflyRes.results.length >= 1, 'Urdu query "سفید مکھی" must match Cotton Whitefly');

  // Verify external data/punjab_agri_knowledge.json records are merged into Advisory Library
  const roseRes = await (await fetch(`${BASE}/api/library?q=Rose`)).json();
  assert(roseRes.results.some(r => r.id === 'flower-rose-blackspot'), 'Merged data/punjab_agri_knowledge.json Rose record must be searchable');
  const armywormRes = await (await fetch(`${BASE}/api/library?q=${encodeURIComponent('Fall Armyworm')}`)).json();
  assert(armywormRes.results.some(r => r.id === 'crop-maize-fall-armyworm'), 'Merged data/punjab_agri_knowledge.json Maize Fall Armyworm must be searchable');

  const unmatchedLib = await (await fetch(`${BASE}/api/library?q=xyzunknowncrop999`)).json();
  assert.strictEqual(unmatchedLib.results.length, 0);
  assert(Array.isArray(unmatchedLib.related_results) && unmatchedLib.related_results.length > 0, 'Unmatched library search must return related_results fallback');
  assert(Array.isArray(unmatchedLib.suggestions) && unmatchedLib.suggestions.length > 0, 'Unmatched library search must return suggestions');

  const wheatDetail = await (await fetch(`${BASE}/api/crops/wheat`)).json();
  assert.strictEqual(wheatDetail.section_meta.length, 18, 'Crop detail must expose all 18 structured sections');
  assert(wheatDetail.crop.sections.varieties.en.includes('Akbar-2019'), 'Approved Pakistani wheat varieties must be present');
  assert(wheatDetail.related_advisories.length >= 3, 'Wheat detail must link related diseases/pests/fertilizers');
  console.log('✓ Intelligent bilingual search, 18-point crop detail & zero-hit related_results fallback verified');

  // 6. Customer Registration (Always "farmer"), Interactive Q&A, Related-Match AI Fallback, and Strict Admin Block
  const testEmail = `smoketest_${Date.now()}@example.com`;
  const regRes = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Smoke Test Farmer',
      phone_or_email: testEmail,
      password: 'testpassword123',
      district: 'Faisalabad',
      role: 'admin' // Attempted privilege escalation must be ignored!
    })
  });
  assert.strictEqual(regRes.status, 201, 'Customer registration must succeed');
  const regData = await regRes.json();
  assert.strictEqual(regData.user.role, 'farmer', 'Newly registered customer MUST strictly receive role "farmer"');
  assert.strictEqual(regData.user.is_exclusive_admin, false, 'Newly registered customer must NOT be exclusive admin');

  const custHeaders = { 'Content-Type': 'application/json', 'x-session-token': regData.token };

  // Customer cannot access Admin
  const custAdminTry = await fetch(`${BASE}/api/admin/overview`, { headers: custHeaders });
  assert.strictEqual(custAdminTry.status, 403, 'Signed-in farmer customer must receive 403 on /api/admin/overview');

  // Customer CAN use Voice & Chat (language-independent: English input with UI='ur' replies in 'en', Roman Urdu with UI='en' replies in 'ur')
  const symptomChatRes = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: custHeaders,
    body: JSON.stringify({ text: 'My wheat leaves have yellow spots', language: 'ur', input_type: 'voice' })
  });
  assert.strictEqual(symptomChatRes.status, 200);
  const symptomChat = await symptomChatRes.json();
  assert.strictEqual(symptomChat.ai_message.language, 'en', 'Spoken English must receive an English reply even when UI language is Urdu');
  assert.strictEqual(symptomChat.ai_message.awaiting_followup, true, 'AI must ask diagnostic follow-up questions before final advice');
  assert(symptomChat.ai_message.follow_up_questions.length >= 2, 'Should ask 1-2 focused diagnostic questions');

  const romanUrChatRes = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: custHeaders,
    body: JSON.stringify({ text: 'Meri gandum ke patte peele ho rahe hain kya karoon', language: 'en', input_type: 'voice' })
  });
  assert.strictEqual(romanUrChatRes.status, 200);
  const romanUrChat = await romanUrChatRes.json();
  assert.strictEqual(romanUrChat.ai_message.language, 'ur', 'Spoken Roman Urdu must receive an Urdu reply even when UI language is English');

  // Customer CAN ask an unmatched/obscure question and STILL receive helpful related advice + context questions
  const unmatchedChatRes = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: custHeaders,
    body: JSON.stringify({ text: 'My dragonfruit vines in Multan have weird curling tips', language: 'en', input_type: 'text' })
  });
  assert.strictEqual(unmatchedChatRes.status, 200);
  const unmatchedChat = await unmatchedChatRes.json();
  assert(unmatchedChat.ai_message.text_en && unmatchedChat.ai_message.text_en.length > 40, 'AI must always return helpful related guidance for unmatched queries');
  assert(unmatchedChat.ai_message.guidance_badge_en, 'AI response must include guidance_badge distinguishing verified vs related guidance');

  // Customer CAN start Crop Diagnosis
  const diagStartRes = await fetch(`${BASE}/api/diagnosis/start`, {
    method: 'POST',
    headers: custHeaders,
    body: JSON.stringify({ crop: 'wheat', affected_part: 'leaves', sample_image_url: '/assets/crop-wheat-rust.svg', consent: true })
  });
  assert.strictEqual(diagStartRes.status, 201, 'Signed-in customer must be able to start Crop Diagnosis');

  // Clean up temporary smoke-test customer account so DB stays spotless
  const delAccRes = await fetch(`${BASE}/api/auth/account`, { method: 'DELETE', headers: custHeaders });
  assert.strictEqual(delAccRes.status, 200, 'Temporary smoke-test account should be deleted cleanly');
  console.log('✓ Customer role ("farmer"), interactive Q&A, unmatched related-match AI fallback, diagnosis & cleanup verified');

  // 7. Existing Admin Login (alishajahangir08@gmail.com / alisha123) + Guest/Test Login + Exclusive Admin Enforcement
  const ownerAdminLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone_or_email: 'alishajahangir08@gmail.com', password: 'alisha123' })
  });
  assert.strictEqual(ownerAdminLogin.status, 200, 'Existing Admin login (alishajahangir08@gmail.com / alisha123) must work');
  const ownerAdminData = await ownerAdminLogin.json();
  assert.strictEqual(ownerAdminData.user.role, 'admin');
  assert.strictEqual(ownerAdminData.user.is_exclusive_admin, true);
  const ownerAdminOv = await fetch(`${BASE}/api/admin/overview`, { headers: { 'x-session-token': ownerAdminData.token } });
  assert.strictEqual(ownerAdminOv.status, 200, 'Exclusive Admin must receive 200 on /api/admin/overview');

  const guestLogin = await fetch(`${BASE}/api/auth/guest`, { method: 'POST' });
  assert.strictEqual(guestLogin.status, 403, 'Guest demo login must be disabled (403)');

  const savedFarmerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone_or_email: 'alishaspam08@gmail.com', password: 'alisha' })
  });
  assert.strictEqual(savedFarmerLogin.status, 200, 'Saved farmer account (alishaspam08@gmail.com / alisha) must log in cleanly');
  const savedFarmerData = await savedFarmerLogin.json();
  assert.strictEqual(savedFarmerData.user.role, 'farmer', 'alishaspam08@gmail.com must strictly have role "farmer"');
  assert.strictEqual(savedFarmerData.user.is_exclusive_admin, false);
  const savedFarmerAdminTry = await fetch(`${BASE}/api/admin/overview`, { headers: { 'x-session-token': savedFarmerData.token } });
  assert.strictEqual(savedFarmerAdminTry.status, 403, 'Saved farmer account must receive 403 on /api/admin/overview');

  const otherAdminLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone_or_email: 'admin@farmerai.pk', password: 'admin123' })
  });
  if (otherAdminLogin.ok) {
    const otherAdminData = await otherAdminLogin.json();
    assert.strictEqual(otherAdminData.user.is_exclusive_admin, false, 'Other accounts must have is_exclusive_admin=false');
    const otherAdminTry = await fetch(`${BASE}/api/admin/overview`, {
      headers: { 'x-session-token': otherAdminData.token }
    });
    assert.strictEqual(otherAdminTry.status, 403, 'Non-exclusive admin@farmerai.pk must receive 403 on /api/admin/overview');
    console.log('✓ Existing Admin (alishajahangir08@gmail.com / alisha123), Guest/Test Farmer, and Exclusive Admin enforcement verified');
  }

  console.log('\nALL FARMER AI END-TO-END VERIFICATION TESTS PASSED!');
}

run().catch(err => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
