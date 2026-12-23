// ==================== INDEX V2 — PRO TRAVELER ENHANCEMENTS ====================
// Non-destructive overlay loaded ONLY by index-v2.html (never modifies index.html / app.js).
(function () {
  const TRIP_START = new Date('2027-02-09T00:00:00+07:00');
  const LEAVE_HOTEL_KEY = 'japan_v2_leave_hotel_checks';
  const FX_SETTINGS_KEY = 'japan_v2_fx_settings';
  const SHOP_CART_KEY = 'japan_v2_shop_cart';

  function loadShopCart() {
    try {
      const arr = JSON.parse(localStorage.getItem(SHOP_CART_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveShopCart(arr) {
    try { localStorage.setItem(SHOP_CART_KEY, JSON.stringify(arr)); } catch (e) {}
  }

  function loadFxSettings() {
    const base = (typeof appData !== 'undefined' && appData.exchangeRate) ? Number(appData.exchangeRate) : 170;
    const defaults = { mode: 'visa', visaRate: base, masterRate: base, visaFeePct: 3.0, masterFeePct: 3.0, liveDate: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(FX_SETTINGS_KEY) || 'null');
      if (!saved) return defaults;
      const legacyFee = saved.feePct != null ? Number(saved.feePct) : 3.0;
      return {
        ...defaults,
        ...saved,
        visaFeePct: saved.visaFeePct != null ? Number(saved.visaFeePct) : legacyFee,
        masterFeePct: saved.masterFeePct != null ? Number(saved.masterFeePct) : legacyFee
      };
    } catch (e) {
      return defaults;
    }
  }

  function saveFxSettings(s) {
    try { localStorage.setItem(FX_SETTINGS_KEY, JSON.stringify(s)); } catch (e) {}
  }

  const PHRASE_GROUPS = [
    {
      cat: '🦵 Đầu gối & Y tế',
      items: [
        { vi: 'Tôi bị đau đầu gối, thang máy ở đâu?', jp: '膝を痛めているので、エレベーターはどこですか？' },
        { vi: 'Tôi muốn mua miếng dán giảm đau (Salonpas)', jp: '湿布（しっぷ）をください。' },
        { vi: 'Tôi cần bó/băng bảo vệ đầu gối', jp: '膝サポーターはありますか？' },
        { vi: 'Vui lòng gọi cấp cứu / bác sĩ', jp: '救急車を呼んでください。' }
      ]
    },
    {
      cat: '🚆 Tàu, Bus & Tuyết',
      items: [
        { vi: 'Tàu có bị trễ do tuyết không?', jp: '雪で電車は遅れていますか？' },
        { vi: 'Xin cho tôi đến địa chỉ này (đưa tài xế taxi)', jp: 'ここまでお願いします。' },
        { vi: 'Chỗ này có ghế ngồi ưu tiên không?', jp: '優先席はどこですか？' },
        { vi: 'Cho tôi gửi hành lý trước giờ check-in', jp: 'チェックイン前に荷物を預けられますか？' }
      ]
    },
    {
      cat: '🍜 Ăn uống & Thanh toán',
      items: [
        { vi: 'Có dùng được thẻ / Suica không?', jp: 'クレジットカードかSuicaは使えますか？' },
        { vi: 'Chúng tôi có 2 người', jp: '2人です。お願いします。' },
        { vi: 'Xin thêm nước dùng pha loãng tsukemen', jp: 'スープ割をお願いします。' },
        { vi: 'Miễn thuế (Tax-free) được không?', jp: '免税（タックスフリー）できますか？' },
        { vi: 'Có bồn tắm onsen riêng không?', jp: '貸切風呂はありますか？' }
      ]
    }
  ];

  const LEAVE_HOTEL_ITEMS = [
    'Hộ chiếu (bắt buộc để mua Tax-free & nhận khách sạn)',
    'Đế gai chống trượt (crampons) + đai bảo vệ đầu gối',
    'Tiền mặt Yên lẻ (cho quán ramen Cash Only & bus nhỏ)',
    'Thẻ Suica / Pasmo / thẻ tín dụng (quán Cashless)',
    'Pin sạc dự phòng (trời -15°C pin iPhone tụt rất nhanh!)',
    'Miếng dán giữ nhiệt (kairo), găng tay & son dưỡng',
    'Túi gấp mua đồ / chai nước ấm'
  ];

  function copyStr(text, msg = 'Đã copy câu tiếng Nhật!') {
    const done = () => { if (typeof showToast === 'function') showToast(msg); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => {});
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  }

  function formatJstClock() {
    const now = new Date();
    const jst = new Date(now.getTime() + (9 * 60 + now.getTimezoneOffset()) * 60000);
    const vn = new Date(now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60000);
    const pad = n => String(n).padStart(2, '0');
    return `🇯🇵 ${pad(jst.getHours())}:${pad(jst.getMinutes())} JST • 🇻🇳 ${pad(vn.getHours())}:${pad(vn.getMinutes())}`;
  }

  function getCountdownText() {
    const now = new Date();
    const diffDays = Math.ceil((TRIP_START - now) / 86400000);
    if (diffDays > 0) return `⏳ Còn ${diffDays} ngày nữa bay`;
    if (diffDays >= -15) return `✈️ Đang trong chuyến — Ngày ${1 - diffDays}/16`;
    return `❄️ Japan Winter 2027`;
  }

  function detectSmartBadges(text) {
    const t = String(text || '').toLowerCase();
    const badges = [];
    if (/(cash only|chỉ nhận tiền mặt|tiền mặt.*không.*thẻ)/i.test(t)) {
      badges.push('<span class="v2-badge-pill v2-pill-cash">💵 Cash Only</span>');
    }
    if (/(cashless|không tiền mặt)/i.test(t)) {
      badges.push('<span class="v2-badge-pill v2-pill-cashless">💳 Cashless</span>');
    }
    if (/(đầu gối|gối|dốc|trơn|bậc|crampons|đế gai)/i.test(t)) {
      badges.push('<span class="v2-badge-pill v2-pill-knee">🦵 Lưu ý gối</span>');
    }
    if (/(đặt trước|all-reserved|bắt buộc đặt|đặt chỗ trước)/i.test(t)) {
      badges.push('<span class="v2-badge-pill v2-pill-book">📅 Đặt trước</span>');
    }
    return badges.join('');
  }

  function getDayWinterInfo(day) {
    if (!day) return '';
    const title = `${day.region || ''} ${day.title || ''}`.toLowerCase();
    if (title.includes('akanko') || title.includes('ainu')) {
      return '🥶 <strong>Akanko T2:</strong> có thể xuống <strong>-15°C đến -20°C</strong> • Mặt hồ băng rất trơn → bắt buộc đế gai chống trượt & pin dự phòng!';
    }
    if (title.includes('asahikawa') || title.includes('furano')) {
      return '❄️ <strong>Asahikawa / Furano T2:</strong> rất lạnh (-10°C đến -18°C) • Sở thú Asahiyama có dốc → vào <strong>Cổng Tây</strong> đỡ hại gối.';
    }
    if (day.region === 'Hokkaido') {
      return '❄️ <strong>Hokkaido T2:</strong> trời tối sớm (~16:55–17:05) • Tuyết nén dễ trơn, luôn mang đế gai chống trượt & tiền mặt lẻ.';
    }
    if (day.region === 'Tokyo') {
      return '🌤️ <strong>Tokyo T2:</strong> mát lạnh (~4–10°C), hầu hết đường bằng êm gối • Một số quán hot (Menchirashi, AFURI) chỉ nhận Cashless.';
    }
    return '';
  }

  function injectSmartBadgesAndContext() {
    // 1. Vault cards
    document.querySelectorAll('#vault-grid > div').forEach(card => {
      if (card.dataset.v2Badged) return;
      const html = detectSmartBadges(card.textContent);
      if (html) {
        const row = document.createElement('div');
        row.className = 'flex flex-wrap gap-1 pt-0.5';
        row.innerHTML = html;
        const heading = card.querySelector('h3');
        if (heading && heading.parentElement) {
          heading.parentElement.insertBefore(row, heading.nextSibling);
        }
      }
      card.dataset.v2Badged = '1';
    });

    // 2. Activity cards inside itinerary
    document.querySelectorAll('#time-slots-container .bg-panel').forEach(card => {
      if (card.dataset.v2Badged) return;
      const html = detectSmartBadges(card.textContent);
      if (html) {
        const row = document.createElement('div');
        row.className = 'flex flex-wrap gap-1';
        row.innerHTML = html;
        card.appendChild(row);
      }
      card.dataset.v2Badged = '1';
    });

    // 3. Winter reality strip on currently selected day
    const wEl = document.getElementById('v2-winter-context');
    if (wEl && typeof appData !== 'undefined' && Array.isArray(appData.days)) {
      const day = appData.days[appData.selectedDayIndex];
      const msg = getDayWinterInfo(day);
      wEl.innerHTML = msg;
      wEl.classList.toggle('hidden', !msg);
    }

    // 4. Live Vault count indicator
    const countEl = document.getElementById('v2-vault-live-count');
    if (countEl) {
      const cards = document.querySelectorAll('#vault-grid > div h3').length;
      countEl.textContent = cards ? `Đang hiện ${cards} địa điểm` : 'Không có kết quả';
    }
  }

  function buildQuickStrip() {
    const itineraryView = document.getElementById('view-itinerary');
    if (!itineraryView || document.getElementById('v2-quick-strip')) return;

    const strip = document.createElement('div');
    strip.id = 'v2-quick-strip';
    strip.className = 'bg-panel border border-gold/30 rounded-2xl px-4 py-3 space-y-2 text-xs';
    strip.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ash border-b border-borderDark/60 pb-2">
        <span class="font-semibold text-gold">${getCountdownText()}</span>
        <span id="v2-jst-clock" class="font-mono text-washi/90">${formatJstClock()}</span>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" onclick="v2JumpRegion('Hokkaido')" class="px-2.5 py-1 rounded-lg bg-sumi border border-borderDark hover:border-gold text-washi">❄️ Hokkaido</button>
          <button type="button" onclick="v2JumpRegion('Tokyo')" class="px-2.5 py-1 rounded-lg bg-sumi border border-borderDark hover:border-gold text-washi">🗼 Tokyo</button>
          <button type="button" onclick="v2OpenSearchModal()" class="px-2.5 py-1 rounded-lg bg-sumi border border-gold/40 text-gold">🔍 Tìm 16 ngày</button>
          <button type="button" onclick="v2OpenTaxiCard()" class="px-2.5 py-1 rounded-lg bg-sumi border border-gold/40 text-gold">🚕 Đưa taxi</button>
          <button type="button" onclick="v2OpenToolkit('leave')" class="px-2.5 py-1 rounded-lg bg-sumi border border-borderDark hover:border-gold text-washi">🎒 Ra khỏi KS</button>
          <button type="button" onclick="v2OpenToolkit('convert')" class="px-2.5 py-1 rounded-lg bg-sumi border border-gold/40 text-gold">💴 Đổi tiền</button>
          <button type="button" onclick="v2OpenToolkit('phrases')" class="px-2.5 py-1 rounded-lg bg-sumi border border-gold/40 text-gold">🗣️ Tiếng Nhật</button>
          <button type="button" onclick="v2OpenToolkit('sos')" class="px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200">🚑 SOS</button>
        </div>
        <button type="button" onclick="window.print()" class="px-2.5 py-1 rounded-lg bg-charcoal border border-borderDark hover:border-gold text-ash hover:text-washi">🖨️ In / PDF</button>
      </div>
      <div id="v2-winter-context" class="hidden text-[11px] bg-sky-950/40 border border-sky-500/30 text-sky-100 rounded-xl px-3 py-1.5 leading-relaxed"></div>
    `;
    itineraryView.insertBefore(strip, itineraryView.firstChild);

    setInterval(() => {
      const el = document.getElementById('v2-jst-clock');
      if (el) el.textContent = formatJstClock();
    }, 30000);

    const vaultFilterBar = document.querySelector('#view-vault > div');
    if (vaultFilterBar && !document.getElementById('v2-vault-live-count')) {
      const c = document.createElement('div');
      c.id = 'v2-vault-live-count';
      c.className = 'text-[11px] text-gold/90 font-medium pt-0.5';
      vaultFilterBar.appendChild(c);
    }
  }

  function renderLeaveChecklist() {
    const box = document.getElementById('v2-leave-list');
    if (!box) return;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LEAVE_HOTEL_KEY) || '{}'); } catch (e) {}
    box.innerHTML = LEAVE_HOTEL_ITEMS.map((item, i) => `
      <label class="flex items-start gap-2.5 bg-sumi border border-borderDark rounded-xl p-2.5 cursor-pointer text-xs">
        <input type="checkbox" ${saved[i] ? 'checked' : ''} onchange="v2ToggleLeave(${i}, this.checked)" class="mt-0.5 accent-amber-400" />
        <span class="${saved[i] ? 'line-through text-ash' : 'text-washi'}">${item}</span>
      </label>
    `).join('');
  }

  function buildModalsAndFabs() {
    if (!document.getElementById('v2-toolkit-modal')) {
      const modal = document.createElement('div');
      modal.id = 'v2-toolkit-modal';
      modal.className = 'hidden fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4';
      modal.innerHTML = `
        <div class="w-full max-w-md bg-panel border border-gold/40 rounded-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl">
          <div class="flex items-center justify-between border-b border-borderDark pb-2.5">
            <h3 class="font-serif text-lg font-bold text-washi">Túi Đồ Du Lịch V2</h3>
            <button type="button" onclick="v2CloseAllModals()" class="v2-close-btn text-ash hover:text-washi px-2 py-1 text-lg">✕</button>
          </div>
          <div class="grid grid-cols-4 gap-1 text-[11px]">
            <button type="button" id="v2-tab-convert" onclick="v2OpenToolkit('convert')" class="py-2 rounded-lg bg-velvet text-washi font-semibold">💴 Tiền</button>
            <button type="button" id="v2-tab-phrases" onclick="v2OpenToolkit('phrases')" class="py-2 rounded-lg bg-sumi text-ash">🗣️ Nhật</button>
            <button type="button" id="v2-tab-leave" onclick="v2OpenToolkit('leave')" class="py-2 rounded-lg bg-sumi text-ash">🎒 Đi chơi</button>
            <button type="button" id="v2-tab-sos" onclick="v2OpenToolkit('sos')" class="py-2 rounded-lg bg-sumi text-ash">🚑 SOS</button>
          </div>
          <div id="v2-pane-convert" class="space-y-3">
            <div class="flex items-center gap-2">
              <span class="text-gold font-bold">¥</span>
              <input id="v2-jpy-input" type="number" value="1000" oninput="v2CalcVnd()"
                class="flex-1 bg-sumi border border-borderDark rounded-xl px-3 py-2 text-base text-washi font-semibold focus:outline-none focus:border-gold" />
              <label class="text-xs text-ash flex items-center gap-1 shrink-0">
                <input id="v2-couple-toggle" type="checkbox" onchange="v2CalcVnd()" class="accent-amber-400" /> ×2
              </label>
            </div>
            <div class="grid grid-cols-3 gap-1.5 text-[11px]">
              <button type="button" id="v2-fx-visa" onclick="v2SetFxMode('visa')" class="py-1.5 rounded-lg bg-velvet text-washi font-semibold">💳 Visa</button>
              <button type="button" id="v2-fx-master" onclick="v2SetFxMode('master')" class="py-1.5 rounded-lg bg-sumi text-ash">💳 Master</button>
              <button type="button" id="v2-fx-cash" onclick="v2SetFxMode('cash')" class="py-1.5 rounded-lg bg-sumi text-ash">💵 Tiền mặt</button>
            </div>
            <div class="grid grid-cols-2 gap-2 text-[11px]">
              <div>
                <label class="block text-ash mb-1">Tỷ giá Visa</label>
                <input id="v2-rate-visa" type="number" step="0.1" oninput="v2OnFxInputChange()"
                  class="w-full bg-sumi border border-borderDark rounded-lg px-2 py-1.5 text-xs text-washi font-mono focus:outline-none focus:border-gold" />
              </div>
              <div>
                <label class="block text-ash mb-1">Phí Visa (%)</label>
                <input id="v2-fee-visa" type="number" step="0.1" min="0" max="10" oninput="v2OnFxInputChange()"
                  class="w-full bg-sumi border border-borderDark rounded-lg px-2 py-1.5 text-xs text-gold font-mono focus:outline-none focus:border-gold" />
              </div>
              <div>
                <label class="block text-ash mb-1">Tỷ giá Master</label>
                <input id="v2-rate-master" type="number" step="0.1" oninput="v2OnFxInputChange()"
                  class="w-full bg-sumi border border-borderDark rounded-lg px-2 py-1.5 text-xs text-washi font-mono focus:outline-none focus:border-gold" />
              </div>
              <div>
                <label class="block text-ash mb-1">Phí Master (%)</label>
                <input id="v2-fee-master" type="number" step="0.1" min="0" max="10" oninput="v2OnFxInputChange()"
                  class="w-full bg-sumi border border-borderDark rounded-lg px-2 py-1.5 text-xs text-gold font-mono focus:outline-none focus:border-gold" />
              </div>
            </div>
            <div class="flex items-center justify-between gap-2 text-[11px]">
              <button type="button" onclick="v2FetchLiveRate()" class="px-2.5 py-1 rounded-lg bg-charcoal border border-gold/40 text-gold hover:bg-sumi">🔄 Lấy tỷ giá thị trường</button>
              <span id="v2-fx-live-note" class="text-ash truncate"></span>
            </div>
            <div class="bg-sumi border border-gold/30 rounded-xl p-3 text-center space-y-0.5">
              <div id="v2-vnd-label" class="text-[11px] text-ash">Quy đổi ước tính (1 người)</div>
              <div id="v2-vnd-out" class="text-2xl font-bold text-gold">170.000 ₫</div>
              <div id="v2-fx-effective" class="text-[11px] text-emerald-300/90 font-mono"></div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${[500, 1000, 2000, 5000, 10000, 20000].map(v =>
                `<button type="button" onclick="document.getElementById('v2-jpy-input').value=${v};v2CalcVnd()" class="px-2.5 py-1.5 rounded-lg bg-charcoal border border-borderDark text-xs text-washi hover:border-gold">¥${v.toLocaleString('en-US')}</button>`
              ).join('')}
            </div>

            <!-- Shopping Quick Cart + Tax-Free Helper -->
            <div class="pt-3 border-t border-borderDark space-y-2.5">
              <div class="flex items-center justify-between gap-2 text-[11px]">
                <span class="font-bold text-gold uppercase tracking-wider">🛒 Tính nhanh giỏ mua sắm</span>
                <button type="button" onclick="v2ClearShopCart()" class="text-ash hover:text-red-400 underline">Xóa giỏ</button>
              </div>
              <div class="grid grid-cols-3 gap-1 text-[11px]">
                <button type="button" id="v2-tax-none" onclick="v2SetTaxMode('none')" class="py-1.5 rounded-lg bg-velvet text-washi font-semibold">Giá gốc</button>
                <button type="button" id="v2-tax-free" onclick="v2SetTaxMode('taxfree')" class="py-1.5 rounded-lg bg-sumi text-ash">Miễn thuế (-10%)</button>
                <button type="button" id="v2-tax-add10" onclick="v2SetTaxMode('add10')" class="py-1.5 rounded-lg bg-sumi text-ash">+10% thuế</button>
              </div>
              <div class="flex gap-1.5">
                <input id="v2-shop-name" type="text" placeholder="Tên món (tùy chọn)"
                  class="flex-1 bg-sumi border border-borderDark rounded-lg px-2.5 py-1.5 text-xs text-washi focus:outline-none focus:border-gold" />
                <input id="v2-shop-qty" type="number" min="1" value="1" title="Số lượng"
                  class="w-14 bg-sumi border border-borderDark rounded-lg px-2 py-1.5 text-xs text-gold text-center font-mono focus:outline-none focus:border-gold" />
                <button type="button" onclick="v2AddShopItem()"
                  class="px-3 py-1.5 rounded-lg bg-velvet hover:bg-velvetHover text-washi text-xs font-semibold shrink-0">+ Giỏ</button>
              </div>
              <div id="v2-shop-list" class="space-y-1 max-h-36 overflow-y-auto empty:hidden"></div>
              <div id="v2-shop-total" class="hidden bg-emerald-950/40 border border-emerald-500/40 rounded-xl px-3 py-2 space-y-2 text-xs">
                <div class="flex items-center justify-between">
                  <span class="text-emerald-200 font-semibold">Tổng giỏ (<span id="v2-shop-jpy">¥0</span>)</span>
                  <span id="v2-shop-vnd" class="text-gold font-bold text-sm">0 ₫</span>
                </div>
                <button type="button" onclick="v2PushCartToExpense()"
                  class="w-full py-1.5 rounded-lg bg-gold hover:bg-goldDim text-sumi font-bold text-[11px] flex items-center justify-center gap-1">
                  ⚡ Ghi thẳng vào tab Chi Tiêu
                </button>
              </div>
              <div id="v2-taxfree-hint" class="hidden text-[11px] text-amber-300 text-center"></div>
            </div>
          </div>
          <div id="v2-pane-phrases" class="hidden space-y-3">
            ${PHRASE_GROUPS.map(g => `
              <div class="space-y-1.5">
                <div class="text-[11px] font-bold text-gold uppercase tracking-wider">${g.cat}</div>
                ${g.items.map(p => `
                  <div class="bg-sumi border border-borderDark rounded-xl p-2.5 space-y-1">
                    <div class="text-[11px] text-ash">${p.vi}</div>
                    <div class="text-sm font-semibold text-gold">${p.jp}</div>
                    <button type="button" onclick="v2CopyPhrase(this.dataset.jp)" data-jp="${p.jp.replace(/"/g, '&quot;')}" class="text-[11px] text-sky-300 hover:underline">📋 Copy đưa nhân viên</button>
                  </div>
                `).join('')}
              </div>
            `).join('')}
          </div>
          <div id="v2-pane-leave" class="hidden space-y-2">
            <div class="flex items-center justify-between text-[11px] text-ash">
              <span>Kiểm tra nhanh mỗi sáng trước khi rời khách sạn</span>
              <button type="button" onclick="v2ResetLeave()" class="text-gold hover:underline">Reset</button>
            </div>
            <div id="v2-leave-list" class="space-y-1.5"></div>
          </div>
          <div id="v2-pane-sos" class="hidden space-y-2 text-xs">
            <div class="bg-rose-950/40 border border-rose-500/40 rounded-xl p-3 space-y-1.5">
              <div>🚑 <strong>119</strong> — Cấp cứu / Cứu hỏa (miễn phí tại Nhật)</div>
              <div>🚓 <strong>110</strong> — Cảnh sát</div>
              <div>🩺 <strong>#7119</strong> — Tư vấn y tế khẩn cấp (nếu có hỗ trợ vùng)</div>
              <div>🇻🇳 <strong>ĐSQ Việt Nam tại Tokyo:</strong> +81-3-3466-3311</div>
              <div>☎️ <strong>Bảo hộ công dân 24/7:</strong> +81-80-3590-9136</div>
            </div>
          </div>
        </div>
      `;
      modal.addEventListener('click', (e) => { if (e.target === modal) v2CloseAllModals(); });
      document.body.appendChild(modal);
    }

    if (!document.getElementById('v2-search-modal')) {
      const sm = document.createElement('div');
      sm.id = 'v2-search-modal';
      sm.className = 'hidden fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4';
      sm.innerHTML = `
        <div class="w-full max-w-md bg-panel border border-gold/40 rounded-2xl p-5 space-y-3 max-h-[80vh] flex flex-col shadow-2xl">
          <div class="flex items-center justify-between border-b border-borderDark pb-2">
            <h3 class="font-serif text-lg font-bold text-washi">Tìm Nhanh Trong 16 Ngày</h3>
            <button type="button" onclick="v2CloseAllModals()" class="v2-close-btn text-ash hover:text-washi px-2 py-1 text-lg">✕</button>
          </div>
          <input id="v2-day-search-input" type="text" oninput="v2RunDaySearch(this.value)" placeholder="Gõ: Kawagoe, 13:20, ramen, onsen..."
            class="w-full bg-sumi border border-borderDark rounded-xl px-3.5 py-2.5 text-sm text-washi focus:outline-none focus:border-gold" />
          <div id="v2-day-search-results" class="overflow-y-auto space-y-1.5 flex-1"></div>
        </div>
      `;
      sm.addEventListener('click', (e) => { if (e.target === sm) v2CloseAllModals(); });
      document.body.appendChild(sm);
    }

    if (!document.getElementById('v2-taxi-modal')) {
      const tm = document.createElement('div');
      tm.id = 'v2-taxi-modal';
      tm.className = 'hidden fixed inset-0 z-[115] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4';
      tm.innerHTML = `
        <div class="w-full max-w-md bg-washi text-sumi rounded-2xl p-6 space-y-4 text-center shadow-2xl">
          <div class="text-xs uppercase tracking-widest text-neutral-500 font-bold">Đưa màn hình cho tài xế taxi</div>
          <div id="v2-taxi-text" class="v2-big-card font-bold text-neutral-900"></div>
          <div class="text-sm text-neutral-600">ここまでお願いします。<br/>(Xin vui lòng chở tôi đến địa chỉ này)</div>
          <div class="flex gap-2 justify-center pt-2">
            <button type="button" onclick="v2CopyPhrase(document.getElementById('v2-taxi-text').textContent)" class="px-4 py-2.5 rounded-xl bg-velvet text-washi text-sm font-semibold">📋 Copy</button>
            <button type="button" onclick="v2CloseAllModals()" class="px-4 py-2.5 rounded-xl bg-neutral-200 text-neutral-800 text-sm font-semibold">Đóng</button>
          </div>
        </div>
      `;
      tm.addEventListener('click', (e) => { if (e.target === tm) v2CloseAllModals(); });
      document.body.appendChild(tm);
    }

    if (!document.getElementById('v2-fab-group')) {
      const fabs = document.createElement('div');
      fabs.id = 'v2-fab-group';
      fabs.innerHTML = `
        <button type="button" onclick="v2OpenToolkit('convert')" title="Tính tỷ giá & mua sắm nhanh"
          class="v2-fab bg-velvet border border-gold/60 text-gold text-lg">🛒</button>
        <button type="button" id="v2-top-btn" onclick="window.scrollTo({top:0,behavior:'smooth'})" title="Lên đầu trang"
          class="v2-fab bg-panel border border-borderDark text-washi text-sm opacity-0 pointer-events-none">↑</button>
      `;
      document.body.appendChild(fabs);
      window.addEventListener('scroll', () => {
        const btn = document.getElementById('v2-top-btn');
        if (!btn) return;
        const show = window.scrollY > 360;
        btn.classList.toggle('opacity-0', !show);
        btn.classList.toggle('pointer-events-none', !show);
      }, { passive: true });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') v2CloseAllModals();
    });
  }

  window.v2CloseAllModals = function () {
    ['v2-toolkit-modal', 'v2-search-modal', 'v2-taxi-modal'].forEach(id => {
      document.getElementById(id)?.classList.add('hidden');
    });
  };

  window.v2JumpRegion = function (region) {
    if (typeof appData === 'undefined' || !Array.isArray(appData.days)) return;
    const idx = appData.days.findIndex(d => d.region === region);
    if (idx !== -1 && typeof selectDay === 'function') {
      selectDay(idx);
      const pill = document.querySelector('#day-pills-container button');
      if (pill && pill.scrollIntoView) pill.parentElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  window.v2OpenToolkit = function (tab) {
    v2CloseAllModals();
    document.getElementById('v2-toolkit-modal')?.classList.remove('hidden');
    ['convert', 'phrases', 'leave', 'sos'].forEach(t => {
      document.getElementById(`v2-pane-${t}`)?.classList.toggle('hidden', t !== tab);
      const btn = document.getElementById(`v2-tab-${t}`);
      if (btn) {
        btn.className = t === tab
          ? 'py-2 rounded-lg bg-velvet text-washi font-semibold'
          : 'py-2 rounded-lg bg-sumi text-ash';
      }
    });
    if (tab === 'convert') v2CalcVnd();
    if (tab === 'leave') renderLeaveChecklist();
  };

  function syncFxInputsUI() {
    const s = loadFxSettings();
    const rv = document.getElementById('v2-rate-visa');
    const rm = document.getElementById('v2-rate-master');
    const fv = document.getElementById('v2-fee-visa');
    const fm = document.getElementById('v2-fee-master');
    const note = document.getElementById('v2-fx-live-note');
    if (rv && document.activeElement !== rv) rv.value = s.visaRate;
    if (rm && document.activeElement !== rm) rm.value = s.masterRate;
    if (fv && document.activeElement !== fv) fv.value = s.visaFeePct;
    if (fm && document.activeElement !== fm) fm.value = s.masterFeePct;
    if (note) note.textContent = s.liveDate ? `Cập nhật: ${s.liveDate}` : 'Tự nhập hoặc lấy live';
    ['visa', 'master', 'cash'].forEach(m => {
      const btn = document.getElementById(`v2-fx-${m}`);
      if (btn) {
        btn.className = s.mode === m
          ? 'py-1.5 rounded-lg bg-velvet text-washi font-semibold'
          : 'py-1.5 rounded-lg bg-sumi text-ash';
      }
    });
  }

  window.v2SetFxMode = function (mode) {
    const s = loadFxSettings();
    s.mode = mode;
    saveFxSettings(s);
    syncFxInputsUI();
    v2CalcVnd();
  };

  window.v2OnFxInputChange = function () {
    const s = loadFxSettings();
    const rv = parseFloat(document.getElementById('v2-rate-visa')?.value || '');
    const rm = parseFloat(document.getElementById('v2-rate-master')?.value || '');
    const fv = parseFloat(document.getElementById('v2-fee-visa')?.value || '');
    const fm = parseFloat(document.getElementById('v2-fee-master')?.value || '');
    if (!isNaN(rv) && rv > 0) s.visaRate = rv;
    if (!isNaN(rm) && rm > 0) s.masterRate = rm;
    if (!isNaN(fv) && fv >= 0) s.visaFeePct = fv;
    if (!isNaN(fm) && fm >= 0) s.masterFeePct = fm;
    saveFxSettings(s);
    v2CalcVnd();
  };

  window.v2FetchLiveRate = async function () {
    const note = document.getElementById('v2-fx-live-note');
    if (note) note.textContent = 'Đang lấy tỷ giá...';
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/JPY');
      const data = await res.json();
      const vnd = data && data.rates && Number(data.rates.VND);
      if (!vnd || isNaN(vnd)) throw new Error('Dữ liệu không hợp lệ');
      const rounded = Math.round(vnd * 10) / 10;
      const s = loadFxSettings();
      s.visaRate = rounded;
      s.masterRate = rounded;
      s.liveDate = new Date().toLocaleDateString('vi-VN');
      saveFxSettings(s);
      syncFxInputsUI();
      v2CalcVnd();
      if (typeof showToast === 'function') showToast(`Đã cập nhật tỷ giá: 1¥ ≈ ${rounded} ₫`);
    } catch (e) {
      if (note) note.textContent = 'Không lấy được (dùng số nhập tay)';
    }
  };

  let v2TaxMode = 'none';

  function getCurrentEffectiveRate() {
    const s = loadFxSettings();
    const baseAppRate = (typeof appData !== 'undefined' && appData.exchangeRate) ? Number(appData.exchangeRate) : 170;
    const baseRate = s.mode === 'visa' ? Number(s.visaRate) : (s.mode === 'master' ? Number(s.masterRate) : baseAppRate);
    const feePct = s.mode === 'visa' ? (Number(s.visaFeePct) || 0) : (s.mode === 'master' ? (Number(s.masterFeePct) || 0) : 0);
    return { s, baseRate, feePct, effective: baseRate * (1 + feePct / 100) };
  }

  function applyTaxMode(jpy) {
    if (v2TaxMode === 'taxfree') return jpy / 1.1;
    if (v2TaxMode === 'add10') return jpy * 1.1;
    return jpy;
  }

  function renderShopCart() {
    const listEl = document.getElementById('v2-shop-list');
    const totalBox = document.getElementById('v2-shop-total');
    const hintEl = document.getElementById('v2-taxfree-hint');
    if (!listEl || !totalBox) return;

    ['none', 'taxfree', 'add10'].forEach(m => {
      const btn = document.getElementById(`v2-tax-${m}`);
      if (btn) {
        btn.className = v2TaxMode === m
          ? 'py-1.5 rounded-lg bg-velvet text-washi font-semibold'
          : 'py-1.5 rounded-lg bg-sumi text-ash';
      }
    });

    const cart = loadShopCart();
    if (cart.length === 0) {
      listEl.innerHTML = '';
      totalBox.classList.add('hidden');
      if (hintEl) hintEl.classList.add('hidden');
      return;
    }

    const { effective } = getCurrentEffectiveRate();
    let sumRaw = 0;
    listEl.innerHTML = cart.map((item, i) => {
      const lineRaw = Number(item.jpy) * Number(item.qty || 1);
      sumRaw += lineRaw;
      const lineAdj = applyTaxMode(lineRaw);
      const lineVnd = Math.round(lineAdj * effective).toLocaleString('vi-VN');
      return `
        <div class="flex items-center justify-between gap-2 bg-sumi border border-borderDark rounded-lg px-2.5 py-1.5 text-[11px]">
          <div class="truncate text-washi">${item.name ? `${item.name} ` : ''}×${item.qty || 1} <span class="text-ash">(¥${Math.round(lineRaw).toLocaleString('en-US')})</span></div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-gold font-semibold">${lineVnd} ₫</span>
            <button type="button" onclick="v2RemoveShopItem(${i})" class="text-ash hover:text-red-400">✕</button>
          </div>
        </div>
      `;
    }).join('');

    const sumAdj = applyTaxMode(sumRaw);
    document.getElementById('v2-shop-jpy').textContent = `¥${Math.round(sumAdj).toLocaleString('en-US')}`;
    document.getElementById('v2-shop-vnd').textContent = `${Math.round(sumAdj * effective).toLocaleString('vi-VN')} ₫`;
    totalBox.classList.remove('hidden');

    if (hintEl) {
      if (sumRaw < 5000) {
        hintEl.textContent = `💡 Mua thêm ¥${(5000 - Math.round(sumRaw)).toLocaleString('en-US')} nữa để đủ mốc Tax-free ¥5,000!`;
        hintEl.classList.remove('hidden');
      } else {
        hintEl.textContent = '✅ Đã đủ mốc Tax-free (≥ ¥5,000 — mang hộ chiếu khi thanh toán)!';
        hintEl.classList.remove('hidden');
      }
    }
  }

  window.v2SetTaxMode = function (mode) {
    v2TaxMode = mode;
    v2CalcVnd();
  };

  window.v2PushCartToExpense = function () {
    const cart = loadShopCart();
    if (!cart.length) return;
    let sumRaw = 0;
    const summaryParts = [];
    cart.forEach(it => {
      const qty = Number(it.qty || 1);
      const raw = Number(it.jpy || 0) * qty;
      sumRaw += raw;
      summaryParts.push(`${it.name || 'Món'} ×${qty} (¥${Math.round(raw).toLocaleString('en-US')})`);
    });
    const sumAdj = Math.round(applyTaxMode(sumRaw));
    const s = loadFxSettings();
    const paymentLabel = s.mode === 'visa' ? 'Thẻ Visa' : s.mode === 'master' ? 'Thẻ Mastercard' : 'Tiền mặt';
    const modal = document.getElementById('v2-tools-modal');
    if (modal) modal.classList.add('hidden');
    if (typeof window.prefillExpenseFromCart === 'function') {
      window.prefillExpenseFromCart({
        jpyAmount: sumAdj,
        paymentLabel,
        taxFree: v2TaxMode === 'taxfree',
        note: summaryParts.join(', ')
      });
    }
  };

  window.v2AddShopItem = function () {
    const jpy = parseFloat(document.getElementById('v2-jpy-input')?.value || '0') || 0;
    if (jpy <= 0) return;
    const name = (document.getElementById('v2-shop-name')?.value || '').trim();
    const qty = Math.max(1, parseInt(document.getElementById('v2-shop-qty')?.value || '1', 10) || 1);
    const cart = loadShopCart();
    cart.unshift({ name, jpy, qty });
    saveShopCart(cart);
    const nameInp = document.getElementById('v2-shop-name');
    const qtyInp = document.getElementById('v2-shop-qty');
    if (nameInp) nameInp.value = '';
    if (qtyInp) qtyInp.value = '1';
    renderShopCart();
  };

  window.v2RemoveShopItem = function (idx) {
    const cart = loadShopCart();
    cart.splice(idx, 1);
    saveShopCart(cart);
    renderShopCart();
  };

  window.v2ClearShopCart = function () {
    saveShopCart([]);
    renderShopCart();
  };

  window.v2CalcVnd = function () {
    syncFxInputsUI();
    const { s, baseRate, feePct, effective } = getCurrentEffectiveRate();
    const rawJpy = parseFloat(document.getElementById('v2-jpy-input')?.value || '0') || 0;
    const adjJpy = applyTaxMode(rawJpy);
    const mul = document.getElementById('v2-couple-toggle')?.checked ? 2 : 1;
    const modeLabel = s.mode === 'visa' ? 'Visa' : (s.mode === 'master' ? 'Mastercard' : 'Tiền mặt');
    const taxLabel = v2TaxMode === 'taxfree' ? ' • Miễn thuế' : (v2TaxMode === 'add10' ? ' • +10% thuế' : '');
    const lbl = document.getElementById('v2-vnd-label');
    if (lbl) lbl.textContent = `${modeLabel}${taxLabel} • ${mul === 2 ? '2 vợ chồng (×2)' : '1 người'}`;
    const out = document.getElementById('v2-vnd-out');
    if (out) out.textContent = Math.round(adjJpy * mul * effective).toLocaleString('vi-VN') + ' ₫';
    const effEl = document.getElementById('v2-fx-effective');
    if (effEl) {
      effEl.textContent = feePct > 0
        ? `Thực tế: 1¥ = ${effective.toFixed(2)} ₫ (${baseRate} + ${feePct}% phí)`
        : `Thực tế: 1¥ = ${effective.toFixed(2)} ₫ (0% phí)`;
    }
    renderShopCart();
  };

  window.v2CopyPhrase = function (text) {
    copyStr(text);
  };

  window.v2ToggleLeave = function (idx, checked) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(LEAVE_HOTEL_KEY) || '{}'); } catch (e) {}
    saved[idx] = checked;
    try { localStorage.setItem(LEAVE_HOTEL_KEY, JSON.stringify(saved)); } catch (e) {}
    renderLeaveChecklist();
  };

  window.v2ResetLeave = function () {
    try { localStorage.removeItem(LEAVE_HOTEL_KEY); } catch (e) {}
    renderLeaveChecklist();
  };

  window.v2OpenSearchModal = function () {
    v2CloseAllModals();
    document.getElementById('v2-search-modal')?.classList.remove('hidden');
    const inp = document.getElementById('v2-day-search-input');
    if (inp) { inp.focus(); v2RunDaySearch(inp.value); }
  };

  window.v2RunDaySearch = function (query) {
    const box = document.getElementById('v2-day-search-results');
    if (!box || typeof appData === 'undefined' || !Array.isArray(appData.days)) return;
    const q = (query || '').trim().toLowerCase();
    const hits = [];
    appData.days.forEach((d, idx) => {
      const hay = `${d.date} ${d.region} ${d.title} ${d.transit || ''} ${d.stay || ''} ${(d.activities || []).map(a => `${a.time} ${a.title} ${a.notes || ''}`).join(' ')}`.toLowerCase();
      if (!q || hay.includes(q)) hits.push({ d, idx });
    });
    if (hits.length === 0) {
      box.innerHTML = '<div class="text-xs text-ash text-center py-6">Không tìm thấy ngày phù hợp.</div>';
      return;
    }
    box.innerHTML = hits.map(({ d, idx }) => `
      <button type="button" onclick="selectDay(${idx});v2CloseAllModals();"
        class="w-full text-left bg-sumi hover:bg-charcoal border border-borderDark hover:border-gold rounded-xl p-3 space-y-0.5 transition-colors">
        <div class="flex items-center justify-between text-[11px]">
          <span class="font-bold text-gold">Ngày ${idx + 1} • ${d.date}</span>
          <span class="text-ash">${d.region}</span>
        </div>
        <div class="text-xs font-semibold text-washi">${d.title}</div>
      </button>
    `).join('');
  };

  window.v2OpenTaxiCard = function () {
    if (typeof appData === 'undefined' || !Array.isArray(appData.days)) return;
    const day = appData.days[appData.selectedDayIndex];
    const stay = (day && day.stay) ? day.stay : 'Chưa nhập khách sạn đêm nay';
    v2CloseAllModals();
    document.getElementById('v2-taxi-text').textContent = stay;
    document.getElementById('v2-taxi-modal')?.classList.remove('hidden');
  };

  window.addEventListener('DOMContentLoaded', () => {
    buildQuickStrip();
    buildModalsAndFabs();
    injectSmartBadgesAndContext();

    const obs = new MutationObserver(() => injectSmartBadgesAndContext());
    ['vault-grid', 'time-slots-container', 'day-pills-container'].forEach(id => {
      const el = document.getElementById(id);
      if (el) obs.observe(el, { childList: true });
    });
  });
})();
