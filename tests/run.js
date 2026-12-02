// اختبارات تلقائية لأبليكيشن المعلم (عملاء + مناديب) — بتتشغل قبل أي تحديث:  node tests/run.js
// مبتلمسش أي بيانات حقيقية: Firebase متبدل بنسخة وهمية بتسجل بس الأبليكيشن طلب إيه.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, '..', 'index.html');
const results = [];
async function test(name, fn) { try { await fn(); results.push([true, name]); } catch (e) { results.push([false, name, e.message]); } }
function assert(c, msg) { if (!c) throw new Error(msg || 'assert'); }

(async () => {
  const browser = await chromium.launch();
  async function open(mode) {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.__errs = []; p.__loads = 0;
    p.on('pageerror', e => p.__errs.push(e.message));
    await p.route('**/*', r => { const u = r.request().url(); if (u.startsWith('https://x.test/')) { p.__loads++; return r.fulfill({ body: fs.readFileSync(FILE, 'utf8'), contentType: 'text/html' }); } return r.abort(); });
    await p.addInitScript((mode) => {
      if (mode === 'customerIn') { localStorage.setItem('app_customer_phone', '01012345678'); }
      else if (mode !== 'customer') { localStorage.setItem('app_rep_mode', '1'); localStorage.setItem('app_current_rep', JSON.stringify({ code: 'R1', name: 'مندوب', type: mode })); }
      window.__subs = [];
      const q = (name) => { const o = { where: () => o, orderBy: () => o, limit: () => o, doc: () => o, collection: (n) => q(n),
        onSnapshot(cb) { window.__subs.push(name); if (name === 'appMeta' && typeof cb === 'function' && window.__pushOff) setTimeout(() => cb({ exists: true, data: () => ({ items: [], pushOff: window.__pushOff }) }), 300); return () => {}; }, get: () => (name === 'appMeta' && (window.__blockLevel || window.__appMetaEmpty)) ? Promise.resolve({ exists: !!window.__blockLevel, data: () => ({ level: window.__blockLevel }) }) : new Promise(() => {}), set: (d) => { (window.__writes = window.__writes || []).push([name, 'set', JSON.stringify(d)]); return Promise.resolve(); }, update: (d) => { (window.__writes = window.__writes || []).push([name, 'update', JSON.stringify(d)]); return Promise.resolve(); } }; return o; };
      const fsdb = { collection: q, batch: () => ({ set() {}, commit: () => Promise.resolve() }), runTransaction: () => new Promise(() => {}) };
      const f = () => fsdb; f.FieldValue = { serverTimestamp: () => 0, increment: () => 0, arrayUnion: () => 0 };
      window.firebase = { initializeApp() {}, firestore: f, auth: () => ({ onAuthStateChanged(cb) { cb(null); return () => {}; }, currentUser: null, signOut: () => Promise.resolve() }), messaging: () => ({}) };
      window.OneSignalDeferred = [];
    }, mode);
    await p.goto('https://x.test/app/index.html'); await p.waitForTimeout(4000);
    return p;
  }
  const subs = p => p.evaluate(() => [...new Set(window.__subs)]);

  const ci = await open('customerIn');
  await test('عميل قافل الإشعارات: بيظهرله زرار "فعّل"', async () => {
    await ci.evaluate(() => { window.__pushOff = Date.now(); notifInboxStarted = false; startNotifInbox(); }); await ci.waitForTimeout(800);
    const t = await ci.evaluate(() => { const b = document.getElementById('pushOffBanner'); return b ? b.innerText : ''; });
    assert(/الإشعارات مقفولة/.test(t), 'الزرار مش ظاهر');
    await ci.screenshot({ path: path.join(__dirname, 'pushoff.png') });
  });
  await test('عميل الإشعارات شغالة عنده: مفيش زرار', async () => {
    await ci.evaluate(() => { window._pushOff = 0; renderPushOffBanner(); });
    assert(!(await ci.evaluate(() => !!document.getElementById('pushOffBanner'))), 'الزرار ظاهر');
  });
  await test('البحث بالصوت: الزرار بيظهر جوه الأبليكشن، والكلام بيدوّر صح حتى لو الحروف مختلفة', async () => {
    const r = await ci.evaluate(() => {
      window.AlmoallemAndroid = { hasVoice: () => true, startVoice: () => setTimeout(() => amVoiceResult('زيت بيت العزه لتر'), 50) };
      initVoiceButtons();
      products = [{ code: 'P1', name: 'زيت بيت العز لتر *12 زجاجة', brand: 'بيت العز', price: 10, showInApp: true }, { code: 'P2', name: 'سكر خشن 1 ك', price: 5, showInApp: true }];
      window.inStockOnly = a => a;
      return new Promise(res => { startVoiceSearch(); setTimeout(() => res({ shown: getComputedStyle(document.querySelector('.voice-btn')).display, q: document.getElementById('searchInput').value, hits: document.getElementById('searchResultsGrid').innerText }), 400); });
    });
    assert(r.shown !== 'none', 'الزرار مش ظاهر'); assert(r.q === 'زيت بيت العزه لتر', 'الكلام ما اتكتبش: ' + r.q); assert(/بيت العز/.test(r.hits) && !/سكر/.test(r.hits), 'النتايج غلط: ' + r.hits.slice(0, 80));
    await ci.screenshot({ path: path.join(__dirname, 'voice.png') });
  });
  await test('عميل عادي (مش محظور): تأكيد الطلب بيوصل للإرسال مرة واحدة من غير ما يلف', async () => {
    const r = await ci.evaluate(() => new Promise(res => { window.__blockLevel = ''; window.__appMetaEmpty = true; let calls = 0; const orig = window.getCartLineItems; window.getCartLineItems = () => { calls++; return []; };
      window._blockOkAt = 0; sendOrderToServer(); setTimeout(() => { window.getCartLineItems = orig; res({ calls }); }, 1500); }));
    assert(r.calls === 1, 'الإرسال اتنده ' + r.calls + ' مرة (المفروض 1)');
  });
  await test('طلب عميل عادي بيكمل لحد إنشاء الطلب مرة واحدة (من غير ما يقف على جاري التحميل)', async () => {
    const r = await ci.evaluate(() => new Promise(res => {
      window.__blockLevel = ''; window.__appMetaEmpty = true; window._blockOkAt = 0;
      const keep = { gl: window.getCartLineItems, f: window.findOpenSameDayOrder, c: window.reserveStockForItems, s: window.sanitizeCart };
      let created = 0;
      window.sanitizeCart = () => false;
      window.getCartLineItems = () => [{ product: { code: 'P1', name: 'زيت' }, unitLabel: 'كرتونة', entry: { qty: 1 }, unitPrice: 100, lineTotal: 100 }];
      window.findOpenSameDayOrder = () => Promise.resolve(null);
      window.reserveStockForItems = () => { created++; return new Promise(() => {}); };
      sendOrderToServer();
      setTimeout(() => { Object.assign(window, { getCartLineItems: keep.gl, findOpenSameDayOrder: keep.f, reserveStockForItems: keep.c, sanitizeCart: keep.s }); res({ created }); }, 1500);
    }));
    assert(r.created === 1, 'إنشاء الطلب اتنده ' + r.created + ' مرة');
  });
  await test('عميل ممنوع يطلب: الطلب مبيتبعتش وبتظهر رسالة التواصل مع الشركة', async () => {
    const r = await ci.evaluate(() => new Promise(res => { window.__blockLevel = 'order'; window._blockOkAt = 0; let sent = false; const orig = window.getCartLineItems; window.getCartLineItems = () => { sent = true; return []; };
      sendOrderToServer(); setTimeout(() => { window.getCartLineItems = orig; res({ sent, flag: !!window._orderBlocked, toast: (document.querySelector('.toast, #toast, .app-toast') || {}).innerText || document.body.innerText.includes('برجاء التواصل مع الشركة') }); }, 500); }));
    assert(!r.sent && r.flag, JSON.stringify(r));
  });
  await test('عميل محظور حظر كامل: بيتطلّع برا وتظهر شاشة الحظر', async () => {
    await ci.evaluate(() => { window.__blockLevel = 'full'; applyCustomerBlock(); }); await ci.waitForTimeout(500);
    const r = await ci.evaluate(() => ({ phone: localStorage.getItem('app_customer_phone'), screen: document.body.innerText.includes('حسابك موقوف حاليًا') }));
    assert(!r.phone && r.screen, JSON.stringify(r));
    await ci.evaluate(() => { window.__blockLevel = ''; });
  });
  await test('صنف خلصان: زرار "نبهني لما يرجع" بيظهر وبيسجل الطلب', async () => {
    const r = await ci.evaluate(() => new Promise(res => {
      products = [{ code: 'Z1', name: 'جبنة دومتي خلصانة', price: 50, unit: 'كرتونة', showInApp: true }];
      window.isSellable = p => p.code !== 'Z1';
      openProductSheet('Z1');
      setTimeout(() => {
        const btn = [...document.querySelectorAll('button')].find(b => /نبهني لما يرجع/.test(b.textContent));
        if (!btn) return res({ btn: false });
        window.__writes = []; btn.click();
        setTimeout(() => res({ btn: true, w: (window.__writes || []).filter(x => x[0] === 'customerCarts').map(x => x[2]).join(' '), after: document.body.innerText.includes('هنبهك أول ما يرجع') }), 300);
      }, 400);
    }));
    assert(r.btn && /restock\.Z1/.test(r.w) && r.after, JSON.stringify(r));
    try { await ci.evaluate(() => { try { closeProductSheet(); } catch (e) {} }); } catch (e) {}
  });
  await test('الدوس على إشعار فيه صنف بيفتح الصنف', async () => {
    const r = await ci.evaluate(() => new Promise(res => { window.isSellable = () => true; products = [{ code: 'P9', name: 'زيت عرض', price: 70, unit: 'كرتونة', showInApp: true }]; amOpenPush({ productCode: 'P9' }); setTimeout(() => res(document.body.innerText.includes('زيت عرض')), 400); }));
    assert(r, 'الصنف ما اتفتحش');
  });
  await test('أبليكيشن العميل (داخل) بيفتح من غير أخطاء', async () => { assert(!ci.__errs.length, ci.__errs.join(' | ')); });
  const c = await open('customer');
  await test('أبليكيشن العميل بيفتح من غير أخطاء', async () => { assert(!c.__errs.length, c.__errs.join(' | ')); });

  const s = await open('sales');
  await test('مندوب البيع: لما يفتح وهو داخل أصلاً، الزيارات والطلبيات والتارجت بيتحملوا (من غير خروج ودخول)', async () => {
    const l = await subs(s); ['customerVisitRecords', 'customerOrders', 'meta', 'customerRecords'].forEach(n => assert(l.includes(n), 'ناقص: ' + n + ' — اللي اتحمل: ' + l));
  });
  await test('مندوب البيع: بيفتح من غير أخطاء', async () => { assert(!s.__errs.length, s.__errs.join(' | ')); });
  await test('مندوب البيع: البحث بيفضل مكتوب لما البيانات توصل وتحدّث الشاشة', async () => {
    const v = await s.evaluate(() => new Promise(res => {
      try { setRepPage('customers'); } catch (e) {}
      const i = document.getElementById('repClientSearch'); i.focus(); i.value = 'احمد'; i.dispatchEvent(new Event('input'));
      i.blur();   // حتى لو الكيبورد اتقفل
      refreshRepScreensIfNeeded(); setTimeout(() => res(document.getElementById('repClientSearch').value), 600);
    }));
    assert(v === 'احمد', 'البحث اتمسح: "' + v + '"');
  });
  await test('مندوب البيع: البحث بيلاقي العميل بالمنطقة والعنوان كمان', async () => {
    const r = await s.evaluate(() => {
      allCustomers = [{ code: 'C1', name: 'احمد علي', shopName: 'بقالة الامل', neighborhood: 'السيل الجديد', address: 'شارع المدرسة', phone: '01011112222', salesmanCode: 'R1' },
                      { code: 'C2', name: 'محمود', shopName: 'ماركت النور', neighborhood: 'الصداقة', address: 'جنب الجامع', phone: '01099990000', salesmanCode: 'R1' }];
      const t = q => allCustomers.filter(c => repCustMatches(c, q)).map(c => c.code).join(',');
      return { area: t('السيل'), addr: t('الجامع'), mix: t('بقاله سيل'), phone: t('2222'), none: t('اسوان') };
    });
    assert(r.area === 'C1' && r.addr === 'C2' && r.mix === 'C1' && r.phone === 'C1' && r.none === '', JSON.stringify(r));
  });
  await test('مفيش زرار تحديث (التحديث بالسحب)', async () => { assert(await s.locator('[onclick="repManualRefresh()"]').count() === 0); });
  const cdp = await s.context().newCDPSession(s);
  async function drag(dist) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 200 }] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 200 + dist * i / 10 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await s.waitForTimeout(1500);
  }
  await test('سحبة صغيرة لتحت مبتعملش تحديث', async () => { const b = s.__loads; await drag(40); assert(s.__loads === b, 'اتحدث'); });
  await test('سحبة طويلة وفيه طلبية شغالة مبتعملش تحديث', async () => { const b = s.__loads; await s.evaluate(() => { repTargetCustomer = { code: 'C1' }; }); await drag(160); await s.evaluate(() => { repTargetCustomer = null; }); assert(s.__loads === b, 'اتحدث والطلبية شغالة'); });
  await test('سحبة طويلة لتحت بتعمل تحديث', async () => { const b = s.__loads; await drag(160); await s.waitForTimeout(1500); assert(s.__loads > b, 'ما اتحدثش'); });

  const d = await open('delivery');
  await test('مندوب التسليم: لما يفتح وهو داخل أصلاً، الطلبيات والتحصيل بيتحملوا', async () => {
    const l = await subs(d); ['customerOrders', 'deliveryCollectionRecords', 'meta'].forEach(n => assert(l.includes(n), 'ناقص: ' + n + ' — اللي اتحمل: ' + l));
  });
  await test('تعديل العميل لطلبه: الفرق بيتحسب صح (قبل/بعد)', async () => {
    const r = await d.evaluate(() => orderItemsDiff([{ productCode: 'S', productName: 'سكر', unit: 'شوال', qty: 15 }, { productCode: 'R', productName: 'رز', unit: '', qty: 2 }], [{ productCode: 'S', productName: 'سكر', unit: 'شوال', qty: 5 }, { productCode: 'R', productName: 'رز', unit: '', qty: 2 }, { productCode: 'Z', productName: 'زيت', unit: '', qty: 1 }]));
    assert(r.length === 2, JSON.stringify(r)); const s1 = r.find(x => x.c === 'S'), z = r.find(x => x.c === 'Z');
    assert(s1.f === 15 && s1.t === 5 && z.f === 0 && z.t === 1, JSON.stringify(r));
  });
  await test('مندوب التسليم: بيفتح من غير أخطاء', async () => { assert(!d.__errs.length, d.__errs.join(' | ')); });
  await browser.close();

  let bad = 0; results.forEach(([ok, n, e]) => { if (!ok) bad++; console.log((ok ? '✓ ' : '✗ ') + n + (ok ? '' : '  ←  ' + e)); });
  console.log(bad ? `\n${bad} اختبار فشل — ما ترفعش التحديث` : `\nكل الاختبارات نجحت (${results.length})`);
  process.exit(bad ? 1 : 0);
})();
