// ==================== EXPENSE TRACKER MODULE (TAB: CHI TIÊU) ====================
const DEFAULT_EXPENSE_CATEGORIES = [
  '🍜 Ăn uống',
  '🛒 Mua sắm chung',
  '🎁 Mua quà về',
  '🚄 Đi lại',
  '🏨 Khách sạn',
  '🎟️ Vé tham quan',
  '💊 Tiện ích / Y tế',
  '📌 Khác'
];

const PAYMENT_METHODS = ['Tiền mặt', 'Thẻ Visa', 'Thẻ Mastercard', 'IC / Suica'];
const PAYERS = ['Chung', 'Chồng', 'Vợ'];
const MAX_RECEIPT_IMAGES = 4;
const MAX_ITEM_IMAGES = 10;

let expenseFilters = {
  date: 'ALL',
  category: 'ALL',
  payment: 'ALL',
  recipient: 'ALL',
  search: ''
};

let tempExpenseImages = {
  receipt: [],
  item: []
};

let editingExpenseId = null;

function ensureExpenseData() {
  if (!Array.isArray(appData.expenses)) appData.expenses = [];
  if (!Array.isArray(appData.expenseCategories) || appData.expenseCategories.length === 0) {
    appData.expenseCategories = [...DEFAULT_EXPENSE_CATEGORIES];
  }
  if (!Array.isArray(appData.cashTopups)) appData.cashTopups = [];
  if (!appData.expenseBudgets || typeof appData.expenseBudgets !== 'object') {
    appData.expenseBudgets = { dailyJpy: 0, byCategory: {} };
  }
  if (!appData.expenseBudgets.byCategory || typeof appData.expenseBudgets.byCategory !== 'object') {
    appData.expenseBudgets.byCategory = {};
  }
}

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatIsoDateVN(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function getEffectiveRateForPayment(payment) {
  const baseRate = Number(appData.exchangeRate) || 170;
  try {
    const raw = localStorage.getItem('japan_v2_fx_settings');
    if (raw) {
      const cfg = JSON.parse(raw);
      if (payment === 'Thẻ Visa' && Number(cfg.visaRate) > 0) {
        const fee = Number(cfg.visaFeePct) || 0;
        return Number(cfg.visaRate) * (1 + fee / 100);
      }
      if (payment === 'Thẻ Mastercard' && Number(cfg.masterRate) > 0) {
        const fee = Number(cfg.masterFeePct) || 0;
        return Number(cfg.masterRate) * (1 + fee / 100);
      }
    }
  } catch (_) {}
  return baseRate;
}

function getExpenseAmounts(exp) {
  const rate = Number(exp.rateUsed) || getEffectiveRateForPayment(exp.payment) || 170;
  const amount = Number(exp.amount) || 0;
  if (exp.currency === 'VND') {
    return {
      vnd: Math.round(amount),
      jpy: rate > 0 ? Math.round(amount / rate) : 0,
      rate
    };
  }
  return {
    jpy: Math.round(amount),
    vnd: Math.round(amount * rate),
    rate
  };
}

function initExpenseFormDefaults() {
  ensureExpenseData();
  const dateInput = document.getElementById('exp-date');
  if (dateInput && !editingExpenseId && !dateInput.value) {
    dateInput.value = getTodayIsoDate();
  }
  renderExpenseCategoryOptions();
  renderExpensePaymentOptions();
  renderExpensePayerOptions();
  toggleRecipientFieldHighlight();
  updateExpensePreviewConversion();
  updateExpensePhotoCounters();
}

function toggleRecipientFieldHighlight() {
  const cat = (document.getElementById('exp-category')?.value || '').toLowerCase();
  const wrap = document.getElementById('exp-recipient-wrap');
  if (!wrap) return;
  const isGift = cat.includes('quà') || cat.includes('gift') || cat.includes('omiyage');
  wrap.classList.toggle('border-gold/50', isGift);
  wrap.classList.toggle('bg-gold/5', isGift);
}

function renderExpenseCategoryOptions(selectedVal) {
  ensureExpenseData();
  const select = document.getElementById('exp-category');
  if (!select) return;
  const current = selectedVal || select.value || appData.expenseCategories[0];
  select.innerHTML = appData.expenseCategories.map(cat =>
    `<option value="${escapeHtml(cat)}" ${cat === current ? 'selected' : ''}>${escapeHtml(cat)}</option>`
  ).join('');

  const filterSelect = document.getElementById('exp-filter-category');
  if (filterSelect) {
    const fCur = expenseFilters.category || 'ALL';
    filterSelect.innerHTML = `<option value="ALL">Tất cả danh mục</option>` +
      appData.expenseCategories.map(cat =>
        `<option value="${escapeHtml(cat)}" ${cat === fCur ? 'selected' : ''}>${escapeHtml(cat)}</option>`
      ).join('');
  }
}

function renderExpensePaymentOptions(selectedVal) {
  const select = document.getElementById('exp-payment');
  if (!select) return;
  const current = selectedVal || select.value || PAYMENT_METHODS[0];
  select.innerHTML = PAYMENT_METHODS.map(pm =>
    `<option value="${escapeHtml(pm)}" ${pm === current ? 'selected' : ''}>${escapeHtml(pm)}</option>`
  ).join('');
}

function renderExpensePayerOptions(selectedVal) {
  const select = document.getElementById('exp-payer');
  if (!select) return;
  const current = selectedVal || select.value || PAYERS[0];
  select.innerHTML = PAYERS.map(p =>
    `<option value="${escapeHtml(p)}" ${p === current ? 'selected' : ''}>${escapeHtml(p)}</option>`
  ).join('');
}

function addCustomExpenseCategory() {
  ensureExpenseData();
  const input = document.getElementById('exp-new-category-input');
  const name = (input ? input.value : '').trim();
  if (!name) {
    showToast('Nhập tên danh mục mới trước nhé!');
    return;
  }
  const exists = appData.expenseCategories.some(c => c.toLowerCase() === name.toLowerCase());
  if (!exists) {
    appData.expenseCategories.push(name);
    saveData();
  }
  if (input) input.value = '';
  renderExpenseCategoryOptions(name);
  toggleRecipientFieldHighlight();
  renderExpensesView();
  showToast(`Đã thêm danh mục: ${name}`);
}

function updateExpensePreviewConversion() {
  const amountEl = document.getElementById('exp-amount');
  const currencyEl = document.getElementById('exp-currency');
  const paymentEl = document.getElementById('exp-payment');
  const previewEl = document.getElementById('exp-conversion-preview');
  if (!amountEl || !currencyEl || !previewEl) return;

  const val = Number(amountEl.value) || 0;
  const currency = currencyEl.value || 'JPY';
  const payment = paymentEl ? paymentEl.value : 'Tiền mặt';
  const rate = getEffectiveRateForPayment(payment);
  if (val <= 0) {
    previewEl.textContent = `Tỷ giá áp dụng (${payment}): ~${rate.toFixed(1)} ₫/¥`;
    return;
  }
  if (currency === 'JPY') {
    const vnd = Math.round(val * rate);
    previewEl.textContent = `≈ ${vnd.toLocaleString('vi-VN')} ₫ (tỷ giá ~${rate.toFixed(1)} ₫/¥)`;
  } else {
    const jpy = Math.round(val / rate);
    previewEl.textContent = `≈ ¥${jpy.toLocaleString('en-US')} (tỷ giá ~${rate.toFixed(1)} ₫/¥)`;
  }
}

function updateExpensePhotoCounters() {
  const rc = document.getElementById('exp-receipt-count');
  const ic = document.getElementById('exp-item-count');
  if (rc) rc.textContent = `${tempExpenseImages.receipt.length}/${MAX_RECEIPT_IMAGES}`;
  if (ic) ic.textContent = `${tempExpenseImages.item.length}/${MAX_ITEM_IMAGES}`;
}

async function handleExpenseImageUpload(event, kind) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  const isReceipt = kind === 'receipt';
  const targetList = isReceipt ? tempExpenseImages.receipt : tempExpenseImages.item;
  const limit = isReceipt ? MAX_RECEIPT_IMAGES : MAX_ITEM_IMAGES;
  // Stronger compression for item photos (up to 10!) so Firestore multi-chunk stays super fast & light
  const maxW = isReceipt ? 860 : 600;
  const qual = isReceipt ? 0.62 : 0.56;

  let added = 0;
  for (const file of files) {
    if (targetList.length >= limit) {
      showToast(`Tối đa ${limit} ảnh ${isReceipt ? 'bill' : 'món/địa điểm'}!`);
      break;
    }
    try {
      const compressed = await compressImageFile(file, maxW, qual);
      targetList.push(compressed);
      added++;
    } catch (err) {
      console.error('Lỗi nén ảnh chi tiêu:', err);
    }
  }
  event.target.value = '';
  renderExpenseImagePreviews(kind);
  updateExpensePhotoCounters();
  if (added > 0) {
    showToast(`Đã nén & đính kèm ${added} ảnh ${isReceipt ? 'bill' : 'món/địa điểm'}`);
  }
}

function removeExpenseTempImage(kind, idx) {
  const list = kind === 'receipt' ? tempExpenseImages.receipt : tempExpenseImages.item;
  list.splice(idx, 1);
  renderExpenseImagePreviews(kind);
  updateExpensePhotoCounters();
}

function renderExpenseImagePreviews(kind) {
  const list = kind === 'receipt' ? tempExpenseImages.receipt : tempExpenseImages.item;
  const container = document.getElementById(kind === 'receipt' ? 'exp-receipt-preview' : 'exp-item-preview');
  if (!container) return;
  if (!list.length) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = list.map((src, idx) => `
    <div class="relative w-14 h-14 rounded-lg overflow-hidden border border-borderDark bg-charcoal shrink-0">
      <img src="${escapeHtml(src)}" alt="Preview" class="w-full h-full object-cover" />
      <button type="button" onclick="removeExpenseTempImage('${kind}', ${idx})"
        class="absolute top-0.5 right-0.5 p-0.5 rounded-full bg-black/80 text-washi hover:bg-red-600 transition-colors">
        <i data-lucide="x" class="w-3 h-3"></i>
      </button>
    </div>
  `).join('');
  if (window.lucide) lucide.createIcons();
}

// ==================== GEMINI AI RECEIPT SCANNER ====================
async function scanReceiptWithGemini() {
  if (!tempExpenseImages.receipt.length) {
    showToast('Chụp hoặc tải ảnh bill lên trước khi quét nhé!');
    return;
  }
  let apiKey = (localStorage.getItem('japan_2027_gemini_key') || '').trim();
  if (!apiKey) {
    const input = prompt('Dán Gemini API Key (chỉ nhập 1 lần, tự lưu trên máy — lấy miễn phí tại aistudio.google.com/apikey):');
    if (!input || !input.trim()) return;
    apiKey = input.trim();
    localStorage.setItem('japan_2027_gemini_key', apiKey);
  }

  const dataUrl = tempExpenseImages.receipt[0];
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) {
    showToast('Ảnh bill chưa đúng định dạng để quét.');
    return;
  }
  const mimeType = m[1];
  const base64Data = m[2];

  const btn = document.getElementById('exp-ai-scan-btn');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '⏳ Đang đọc bill...';
  }

  const categoriesList = (appData.expenseCategories || DEFAULT_EXPENSE_CATEGORIES).join(', ');
  const promptText = `You are a Japanese/Vietnamese receipt OCR parser. Extract receipt info from this image and return ONLY valid JSON with these exact keys (no markdown fences):
{
  "amount": number (grand total paid, numeric only),
  "currency": "JPY" or "VND",
  "date": "YYYY-MM-DD" or "" (if unreadable),
  "place": string (store/restaurant name, short & clean),
  "category": string (pick the best exact match from: [${categoriesList}]),
  "note": string (brief Vietnamese summary of key items bought, max 120 chars),
  "taxFree": boolean (true if receipt clearly says Tax-free / 免税)
}`;

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let parsed = null;
  let lastErr = null;

  try {
    for (const model of models) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: promptText },
                { inline_data: { mime_type: mimeType, data: base64Data } }
              ]
            }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
          })
        });
        const json = await resp.json();
        if (!resp.ok) throw new Error(json?.error?.message || `HTTP ${resp.status}`);
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = text.replace(/```json|```/gi, '').trim();
        parsed = JSON.parse(cleaned);
        if (parsed) break;
      } catch (err) {
        lastErr = err;
      }
    }

    if (!parsed) throw lastErr || new Error('Không đọc được bill');

    if (Number(parsed.amount) > 0) {
      document.getElementById('exp-amount').value = Math.round(Number(parsed.amount));
    }
    if (parsed.currency === 'JPY' || parsed.currency === 'VND') {
      document.getElementById('exp-currency').value = parsed.currency;
    }
    if (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
      document.getElementById('exp-date').value = parsed.date;
    }
    if (parsed.place) {
      document.getElementById('exp-place').value = String(parsed.place).trim();
    }
    if (parsed.note) {
      document.getElementById('exp-note').value = String(parsed.note).trim();
    }
    if (parsed.category && appData.expenseCategories.includes(parsed.category)) {
      renderExpenseCategoryOptions(parsed.category);
      toggleRecipientFieldHighlight();
    }
    const tfEl = document.getElementById('exp-tax-free');
    if (tfEl && typeof parsed.taxFree === 'boolean') tfEl.checked = parsed.taxFree;

    updateExpensePreviewConversion();
    showToast('✅ Đã đọc bill & điền sẵn form! Kiểm tra lại rồi bấm Lưu.');
  } catch (err) {
    console.error('OCR bill error:', err);
    showToast(`Lỗi quét bill: ${err.message || 'Kiểm tra lại API Key / ảnh bill'}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
      if (window.lucide) lucide.createIcons();
    }
  }
}

// ==================== CASH WALLET TRACKER (JPY) ====================
function addCashTopup() {
  ensureExpenseData();
  const amountEl = document.getElementById('exp-cash-topup-amount');
  const noteEl = document.getElementById('exp-cash-topup-note');
  const amount = Math.round(Number(amountEl?.value || 0));
  if (!amount || amount <= 0) {
    showToast('Nhập số Yên nạp thêm (> 0) nhé!');
    return;
  }
  appData.cashTopups.unshift({
    id: 'top-' + Date.now(),
    date: getTodayIsoDate(),
    amount,
    note: (noteEl?.value || '').trim() || 'Đổi / nạp Yên mặt'
  });
  if (amountEl) amountEl.value = '';
  if (noteEl) noteEl.value = '';
  saveData();
  renderExpensesView();
  showToast(`Đã nạp +¥${amount.toLocaleString('en-US')} vào ví tiền mặt`);
}

function deleteCashTopup(id) {
  if (!confirm('Xóa lần nạp tiền mặt này?')) return;
  ensureExpenseData();
  appData.cashTopups = appData.cashTopups.filter(t => t.id !== id);
  saveData();
  renderExpensesView();
}

// ==================== BUDGET CAPS (DAILY & PER CATEGORY) ====================
function toggleBudgetPanel() {
  const panel = document.getElementById('exp-budget-editor');
  if (!panel) return;
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) renderBudgetEditorFields();
}

function renderBudgetEditorFields() {
  ensureExpenseData();
  const dailyEl = document.getElementById('exp-budget-daily');
  if (dailyEl) dailyEl.value = Number(appData.expenseBudgets.dailyJpy) || '';

  const catWrap = document.getElementById('exp-budget-cat-fields');
  if (!catWrap) return;
  catWrap.innerHTML = appData.expenseCategories.map((cat, idx) => {
    const val = Number(appData.expenseBudgets.byCategory[cat]) || '';
    return `
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="text-washi truncate">${escapeHtml(cat)}</span>
        <div class="flex items-center gap-1 shrink-0">
          <span class="text-ash">¥</span>
          <input type="number" min="0" step="500" data-budget-cat-idx="${idx}" value="${val}" placeholder="0"
            class="w-24 bg-charcoal border border-borderDark rounded-lg px-2 py-1 text-xs text-gold text-right focus:outline-none focus:border-gold" />
        </div>
      </div>
    `;
  }).join('');
}

function saveExpenseBudgets() {
  ensureExpenseData();
  const dailyVal = Math.max(0, Math.round(Number(document.getElementById('exp-budget-daily')?.value || 0)));
  appData.expenseBudgets.dailyJpy = dailyVal;

  const inputs = document.querySelectorAll('[data-budget-cat-idx]');
  inputs.forEach(inp => {
    const idx = Number(inp.getAttribute('data-budget-cat-idx'));
    const cat = appData.expenseCategories[idx];
    if (!cat) return;
    const v = Math.max(0, Math.round(Number(inp.value || 0)));
    if (v > 0) appData.expenseBudgets.byCategory[cat] = v;
    else delete appData.expenseBudgets.byCategory[cat];
  });

  saveData();
  const panel = document.getElementById('exp-budget-editor');
  if (panel) panel.classList.add('hidden');
  renderExpensesView();
  showToast('Đã lưu ngân sách trần!');
}

// ==================== PREFILL FROM SHOPPING CALCULATOR ====================
window.prefillExpenseFromCart = function ({ jpyAmount, paymentLabel, taxFree, note }) {
  ensureExpenseData();
  if (typeof switchTab === 'function') switchTab('expenses');
  resetExpenseForm();

  if (Number(jpyAmount) > 0) {
    document.getElementById('exp-amount').value = Math.round(Number(jpyAmount));
  }
  document.getElementById('exp-currency').value = 'JPY';
  const shopCat = appData.expenseCategories.find(c => c.toLowerCase().includes('mua sắm')) || appData.expenseCategories[0];
  renderExpenseCategoryOptions(shopCat);
  toggleRecipientFieldHighlight();
  if (paymentLabel && PAYMENT_METHODS.includes(paymentLabel)) {
    renderExpensePaymentOptions(paymentLabel);
  }
  const tfEl = document.getElementById('exp-tax-free');
  if (tfEl) tfEl.checked = !!taxFree;
  if (note) document.getElementById('exp-note').value = note;

  updateExpensePreviewConversion();
  const formCard = document.getElementById('exp-form-card');
  if (formCard) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast('Đã đẩy giỏ hàng sang tab Chi Tiêu — kiểm tra & bấm Lưu!');
};

// ==================== CRUD ====================
function resetExpenseForm() {
  editingExpenseId = null;
  tempExpenseImages = { receipt: [], item: [] };
  const dateEl = document.getElementById('exp-date');
  if (dateEl) dateEl.value = getTodayIsoDate();
  const amountEl = document.getElementById('exp-amount');
  if (amountEl) amountEl.value = '';
  const currencyEl = document.getElementById('exp-currency');
  if (currencyEl) currencyEl.value = 'JPY';
  const placeEl = document.getElementById('exp-place');
  if (placeEl) placeEl.value = '';
  const noteEl = document.getElementById('exp-note');
  if (noteEl) noteEl.value = '';
  const recEl = document.getElementById('exp-recipient');
  if (recEl) recEl.value = '';
  const taxFreeEl = document.getElementById('exp-tax-free');
  if (taxFreeEl) taxFreeEl.checked = false;

  const titleEl = document.getElementById('exp-form-title');
  if (titleEl) titleEl.textContent = 'Ghi Khoản Chi Mới';
  const btnEl = document.getElementById('exp-submit-btn');
  if (btnEl) btnEl.innerHTML = `<i data-lucide="plus-circle" class="w-4 h-4"></i> Lưu Khoản Chi`;
  const cancelBtn = document.getElementById('exp-cancel-edit-btn');
  if (cancelBtn) cancelBtn.classList.add('hidden');

  renderExpenseImagePreviews('receipt');
  renderExpenseImagePreviews('item');
  updateExpensePhotoCounters();
  updateExpensePreviewConversion();
  toggleRecipientFieldHighlight();
  if (window.lucide) lucide.createIcons();
}

function saveExpense(event) {
  event.preventDefault();
  ensureExpenseData();

  const date = (document.getElementById('exp-date').value || getTodayIsoDate()).trim();
  const category = (document.getElementById('exp-category').value || DEFAULT_EXPENSE_CATEGORIES[0]).trim();
  const amount = Number(document.getElementById('exp-amount').value);
  const currency = document.getElementById('exp-currency').value || 'JPY';
  const payment = document.getElementById('exp-payment').value || 'Tiền mặt';
  const payer = document.getElementById('exp-payer').value || 'Chung';
  const place = (document.getElementById('exp-place').value || '').trim();
  const note = (document.getElementById('exp-note').value || '').trim();
  const recipient = (document.getElementById('exp-recipient')?.value || '').trim();
  const taxFree = !!(document.getElementById('exp-tax-free') && document.getElementById('exp-tax-free').checked);

  if (!amount || amount <= 0) {
    showToast('Nhập số tiền lớn hơn 0 nhé!');
    return;
  }

  const rateUsed = Number(getEffectiveRateForPayment(payment).toFixed(2));
  const payload = {
    id: editingExpenseId || ('exp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
    date,
    category,
    amount,
    currency,
    rateUsed,
    payment,
    payer,
    place,
    note,
    recipient,
    taxFree,
    receiptImages: [...tempExpenseImages.receipt],
    itemImages: [...tempExpenseImages.item],
    updatedAt: Date.now()
  };

  if (editingExpenseId) {
    const idx = appData.expenses.findIndex(x => x.id === editingExpenseId);
    if (idx !== -1) appData.expenses[idx] = payload;
    showToast('Đã cập nhật khoản chi!');
  } else {
    appData.expenses.unshift(payload);
    showToast('Đã lưu khoản chi mới!');
  }

  saveData();
  resetExpenseForm();
  renderExpensesView();
}

function editExpense(id) {
  ensureExpenseData();
  const exp = appData.expenses.find(x => x.id === id);
  if (!exp) return;

  editingExpenseId = exp.id;
  document.getElementById('exp-date').value = exp.date || getTodayIsoDate();
  renderExpenseCategoryOptions(exp.category);
  renderExpensePaymentOptions(exp.payment);
  renderExpensePayerOptions(exp.payer);
  document.getElementById('exp-amount').value = exp.amount || '';
  document.getElementById('exp-currency').value = exp.currency || 'JPY';
  document.getElementById('exp-place').value = exp.place || '';
  document.getElementById('exp-note').value = exp.note || '';
  const recEl = document.getElementById('exp-recipient');
  if (recEl) recEl.value = exp.recipient || '';
  const taxFreeEl = document.getElementById('exp-tax-free');
  if (taxFreeEl) taxFreeEl.checked = !!exp.taxFree;

  tempExpenseImages = {
    receipt: [...(exp.receiptImages || [])],
    item: [...(exp.itemImages || [])]
  };
  renderExpenseImagePreviews('receipt');
  renderExpenseImagePreviews('item');
  updateExpensePhotoCounters();
  updateExpensePreviewConversion();
  toggleRecipientFieldHighlight();

  const titleEl = document.getElementById('exp-form-title');
  if (titleEl) titleEl.textContent = 'Sửa Khoản Chi';
  const btnEl = document.getElementById('exp-submit-btn');
  if (btnEl) btnEl.innerHTML = `<i data-lucide="save" class="w-4 h-4"></i> Cập Nhật`;
  const cancelBtn = document.getElementById('exp-cancel-edit-btn');
  if (cancelBtn) cancelBtn.classList.remove('hidden');

  const formCard = document.getElementById('exp-form-card');
  if (formCard) formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (window.lucide) lucide.createIcons();
}

function deleteExpense(id) {
  if (!confirm('Xóa khoản chi này?')) return;
  ensureExpenseData();
  appData.expenses = appData.expenses.filter(x => x.id !== id);
  if (editingExpenseId === id) resetExpenseForm();
  saveData();
  renderExpensesView();
  showToast('Đã xóa khoản chi');
}

function openExpenseLightbox(expId, kind, idx) {
  ensureExpenseData();
  const exp = appData.expenses.find(x => x.id === expId);
  if (!exp) return;
  const images = kind === 'receipt' ? (exp.receiptImages || []) : (exp.itemImages || []);
  if (!images.length) return;
  const title = `${kind === 'receipt' ? 'Hóa đơn' : 'Ảnh chi tiêu'} • ${exp.place || exp.category}`;
  lightboxState = { images, index: idx || 0, title };
  updateLightboxUI();
  document.getElementById('lightbox-modal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

function setExpenseFilterDate(dateVal) {
  expenseFilters.date = dateVal;
  renderExpensesView();
}

function setExpenseFilterCategory(catVal) {
  expenseFilters.category = catVal;
  renderExpensesView();
}

function setExpenseFilterPayment(payVal) {
  expenseFilters.payment = payVal;
  renderExpensesView();
}

function setExpenseFilterRecipient(recVal) {
  expenseFilters.recipient = expenseFilters.recipient === recVal ? 'ALL' : recVal;
  renderExpensesView();
}

function setExpenseFilterSearch(q) {
  expenseFilters.search = (q || '').trim().toLowerCase();
  renderExpensesListOnly();
}

function clearExpenseFilters() {
  expenseFilters = { date: 'ALL', category: 'ALL', payment: 'ALL', recipient: 'ALL', search: '' };
  const sEl = document.getElementById('exp-filter-search');
  if (sEl) sEl.value = '';
  const cEl = document.getElementById('exp-filter-category');
  if (cEl) cEl.value = 'ALL';
  const pEl = document.getElementById('exp-filter-payment');
  if (pEl) pEl.value = 'ALL';
  renderExpensesView();
}

function getFilteredExpenses() {
  ensureExpenseData();
  return [...appData.expenses]
    .filter(exp => {
      if (expenseFilters.date !== 'ALL' && exp.date !== expenseFilters.date) return false;
      if (expenseFilters.category !== 'ALL' && exp.category !== expenseFilters.category) return false;
      if (expenseFilters.payment !== 'ALL' && exp.payment !== expenseFilters.payment) return false;
      if (expenseFilters.recipient !== 'ALL' && (exp.recipient || '').trim() !== expenseFilters.recipient) return false;
      if (expenseFilters.search) {
        const hay = `${exp.place || ''} ${exp.note || ''} ${exp.category || ''} ${exp.payer || ''} ${exp.recipient || ''}`.toLowerCase();
        if (!hay.includes(expenseFilters.search)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return (b.date || '').localeCompare(a.date || '');
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
}

function updateExpenseBadge() {
  ensureExpenseData();
  const badge = document.getElementById('expenses-count-badge');
  if (badge) badge.textContent = appData.expenses.length;
}

function renderExpensesView() {
  ensureExpenseData();
  initExpenseFormDefaults();
  updateExpenseBadge();

  const all = appData.expenses;
  let totalJpy = 0;
  let totalVnd = 0;
  let taxFreeJpy = 0;
  let cashSpentJpy = 0;
  const today = getTodayIsoDate();
  let todayJpy = 0;
  let todayVnd = 0;

  const byCategory = {};
  const byDate = {};
  const byPayer = {};
  const byRecipient = {};

  all.forEach(exp => {
    const { jpy, vnd } = getExpenseAmounts(exp);
    totalJpy += jpy;
    totalVnd += vnd;
    if (exp.taxFree) taxFreeJpy += jpy;
    if ((exp.payment || '') === 'Tiền mặt') cashSpentJpy += jpy;
    if (exp.date === today) {
      todayJpy += jpy;
      todayVnd += vnd;
    }

    const cat = exp.category || '📌 Khác';
    if (!byCategory[cat]) byCategory[cat] = { jpy: 0, vnd: 0, count: 0 };
    byCategory[cat].jpy += jpy;
    byCategory[cat].vnd += vnd;
    byCategory[cat].count += 1;

    const dt = exp.date || 'Khác';
    if (!byDate[dt]) byDate[dt] = { jpy: 0, vnd: 0, count: 0 };
    byDate[dt].jpy += jpy;
    byDate[dt].vnd += vnd;
    byDate[dt].count += 1;

    const payer = exp.payer || 'Chung';
    if (!byPayer[payer]) byPayer[payer] = { jpy: 0, vnd: 0, count: 0 };
    byPayer[payer].jpy += jpy;
    byPayer[payer].vnd += vnd;
    byPayer[payer].count += 1;

    const rec = (exp.recipient || '').trim();
    if (rec) {
      if (!byRecipient[rec]) byRecipient[rec] = { jpy: 0, vnd: 0, count: 0 };
      byRecipient[rec].jpy += jpy;
      byRecipient[rec].vnd += vnd;
      byRecipient[rec].count += 1;
    }
  });

  // Planned trip budget from itinerary
  let plannedJpy = 0;
  (appData.days || []).forEach(d => {
    (d.activities || []).forEach(a => { plannedJpy += Number(a.cost) || 0; });
  });

  // Cash wallet totals
  const cashToppedUp = (appData.cashTopups || []).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const cashRemaining = cashToppedUp - cashSpentJpy;
  const baseRate = Number(appData.exchangeRate) || 170;

  const elCashTop = document.getElementById('exp-cash-topup-total');
  const elCashSpent = document.getElementById('exp-cash-spent-total');
  const elCashRem = document.getElementById('exp-cash-remaining');
  const elCashRemVnd = document.getElementById('exp-cash-remaining-vnd');
  const elCashHist = document.getElementById('exp-cash-history');
  if (elCashTop) elCashTop.textContent = `¥${cashToppedUp.toLocaleString('en-US')}`;
  if (elCashSpent) elCashSpent.textContent = `¥${cashSpentJpy.toLocaleString('en-US')}`;
  if (elCashRem) {
    elCashRem.textContent = `¥${cashRemaining.toLocaleString('en-US')}`;
    elCashRem.className = `font-bold text-base sm:text-lg ${cashRemaining < 0 ? 'text-red-400' : 'text-emerald-400'}`;
  }
  if (elCashRemVnd) {
    elCashRemVnd.textContent = `≈ ${Math.round(cashRemaining * baseRate).toLocaleString('vi-VN')} ₫`;
  }
  if (elCashHist) {
    elCashHist.innerHTML = (appData.cashTopups || []).map(t => `
      <div class="flex items-center justify-between gap-2 text-[11px] bg-charcoal/80 border border-borderDark rounded-lg px-2.5 py-1">
        <span class="text-ash truncate">${formatIsoDateVN(t.date)} • ${escapeHtml(t.note || 'Nạp Yên')}</span>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-emerald-300 font-semibold">+¥${Number(t.amount).toLocaleString('en-US')}</span>
          <button type="button" onclick="deleteCashTopup('${t.id}')" class="text-ash hover:text-red-400">✕</button>
        </div>
      </div>
    `).join('');
  }

  // KPI cards
  const elTotalJpy = document.getElementById('exp-stat-total-jpy');
  const elTotalVnd = document.getElementById('exp-stat-total-vnd');
  const elCount = document.getElementById('exp-stat-count');
  const elTodayJpy = document.getElementById('exp-stat-today-jpy');
  const elTodayVnd = document.getElementById('exp-stat-today-vnd');
  const elPlanned = document.getElementById('exp-stat-vs-planned');
  const elTaxFree = document.getElementById('exp-stat-taxfree');
  const elDailyBar = document.getElementById('exp-daily-budget-bar');

  if (elTotalJpy) elTotalJpy.textContent = `¥${totalJpy.toLocaleString('en-US')}`;
  if (elTotalVnd) elTotalVnd.textContent = `${totalVnd.toLocaleString('vi-VN')} ₫`;
  if (elCount) elCount.textContent = `${all.length} khoản chi`;
  if (elTodayJpy) elTodayJpy.textContent = `¥${todayJpy.toLocaleString('en-US')}`;
  if (elTodayVnd) elTodayVnd.textContent = `${todayVnd.toLocaleString('vi-VN')} ₫`;

  const dailyLimit = Number(appData.expenseBudgets.dailyJpy) || 0;
  if (elDailyBar) {
    if (dailyLimit > 0) {
      const pct = Math.round((todayJpy / dailyLimit) * 100);
      const color = pct > 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-400';
      const txtColor = pct > 100 ? 'text-red-400' : pct >= 80 ? 'text-amber-300' : 'text-emerald-300';
      elDailyBar.innerHTML = `
        <div class="mt-2 space-y-1">
          <div class="flex justify-between text-[10px] ${txtColor}">
            <span>Trần/ngày: ¥${dailyLimit.toLocaleString('en-US')}</span>
            <span>${pct}% ${pct > 100 ? '⚠️ Vượt' : ''}</span>
          </div>
          <div class="w-full h-1.5 rounded-full bg-charcoal overflow-hidden">
            <div class="h-full rounded-full ${color}" style="width:${Math.min(100, pct)}%"></div>
          </div>
        </div>
      `;
    } else {
      elDailyBar.innerHTML = '';
    }
  }

  if (elPlanned) {
    const diff = plannedJpy - totalJpy;
    elPlanned.textContent = plannedJpy > 0
      ? (diff >= 0
          ? `Còn ¥${diff.toLocaleString('en-US')} so với dự trù`
          : `Vượt ¥${Math.abs(diff).toLocaleString('en-US')} so với dự trù`)
      : 'Chưa có dự trù lịch trình';
    elPlanned.className = `text-[11px] mt-1 font-medium ${diff >= 0 ? 'text-emerald-400' : 'text-red-400'}`;
  }
  if (elTaxFree) {
    elTaxFree.textContent = taxFreeJpy > 0
      ? `Tax-free: ¥${taxFreeJpy.toLocaleString('en-US')}`
      : 'Tax-free: ¥0';
  }

  // Category breakdown bars with optional budget cap warning
  const catWrap = document.getElementById('exp-stats-by-category');
  if (catWrap) {
    const catEntriesSet = new Set(Object.keys(byCategory));
    Object.keys(appData.expenseBudgets.byCategory || {}).forEach(c => catEntriesSet.add(c));
    const entries = [...catEntriesSet]
      .map(cat => [cat, byCategory[cat] || { jpy: 0, vnd: 0, count: 0 }])
      .sort((a, b) => b[1].vnd - a[1].vnd);

    if (!entries.length) {
      catWrap.innerHTML = `<p class="text-xs text-ash italic py-4 text-center">Chưa có khoản chi nào để thống kê.</p>`;
    } else {
      catWrap.innerHTML = entries.map(([cat, info]) => {
        const cap = Number(appData.expenseBudgets.byCategory[cat]) || 0;
        const pctShare = totalVnd > 0 ? Math.round((info.vnd / totalVnd) * 100) : 0;
        const pctCap = cap > 0 ? Math.round((info.jpy / cap) * 100) : 0;
        const barW = cap > 0 ? Math.min(100, pctCap) : pctShare;
        const barCls = cap > 0
          ? (pctCap > 100 ? 'bg-red-500' : pctCap >= 80 ? 'bg-amber-400' : 'bg-emerald-400')
          : 'bg-gradient-to-r from-velvet to-gold';
        const active = expenseFilters.category === cat;
        return `
          <button type="button" onclick="setExpenseFilterCategory('${active ? 'ALL' : escapeHtml(cat).replace(/'/g, '&#39;')}')"
            class="w-full text-left p-2.5 rounded-xl border transition-all ${active ? 'bg-velvet/30 border-gold/60' : 'bg-sumi/60 border-borderDark hover:border-gold/40'}">
            <div class="flex items-center justify-between gap-2 text-xs mb-1.5">
              <span class="font-medium text-washi break-words">${escapeHtml(cat)} <span class="text-ash">(${info.count})</span></span>
              <span class="text-gold font-semibold shrink-0">¥${info.jpy.toLocaleString('en-US')} <span class="text-ash font-normal">• ${pctShare}%</span></span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-charcoal overflow-hidden">
              <div class="h-full rounded-full ${barCls}" style="width:${barW}%"></div>
            </div>
            <div class="flex items-center justify-between text-[11px] mt-1">
              <span class="${cap > 0 ? (pctCap > 100 ? 'text-red-400 font-semibold' : pctCap >= 80 ? 'text-amber-300' : 'text-emerald-300') : 'text-ash'}">
                ${cap > 0 ? `Trần ¥${cap.toLocaleString('en-US')} (${pctCap}%${pctCap > 100 ? ' ⚠️ Vượt' : ''})` : ''}
              </span>
              <span class="text-ash">${info.vnd.toLocaleString('vi-VN')} ₫</span>
            </div>
          </button>
        `;
      }).join('');
    }
  }

  // Day-by-day summary with daily cap warning
  const dayWrap = document.getElementById('exp-stats-by-date');
  if (dayWrap) {
    const entries = Object.entries(byDate).sort((a, b) => b[0].localeCompare(a[0]));
    if (!entries.length) {
      dayWrap.innerHTML = `<p class="text-xs text-ash italic py-4 text-center">Thêm khoản chi đầu tiên để xem thống kê theo ngày.</p>`;
    } else {
      dayWrap.innerHTML = entries.map(([dt, info]) => {
        const active = expenseFilters.date === dt;
        const isToday = dt === today;
        const overDaily = dailyLimit > 0 && info.jpy > dailyLimit;
        return `
          <button type="button" onclick="setExpenseFilterDate('${active ? 'ALL' : dt}')"
            class="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-all text-left ${active ? 'bg-velvet/30 border-gold/60' : overDaily ? 'bg-red-950/25 border-red-500/40' : 'bg-sumi/60 border-borderDark hover:border-gold/40'}">
            <div class="min-w-0">
              <div class="text-xs font-semibold text-washi flex items-center gap-1.5 flex-wrap">
                <span>${formatIsoDateVN(dt)}</span>
                ${isToday ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-gold/20 text-gold">Hôm nay</span>' : ''}
                ${overDaily ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-300">Vượt trần</span>' : ''}
              </div>
              <div class="text-[11px] text-ash">${info.count} khoản chi</div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-xs font-semibold ${overDaily ? 'text-red-400' : 'text-gold'}">¥${info.jpy.toLocaleString('en-US')}</div>
              <div class="text-[11px] text-ash">${info.vnd.toLocaleString('vi-VN')} ₫</div>
            </div>
          </button>
        `;
      }).join('');
    }
  }

  // Payer summary strip
  const payerWrap = document.getElementById('exp-stats-by-payer');
  if (payerWrap) {
    const entries = Object.entries(byPayer);
    payerWrap.innerHTML = entries.length
      ? entries.map(([p, info]) => `
          <span class="text-[11px] px-2.5 py-1 rounded-full bg-sumi border border-borderDark text-washi">
            ${escapeHtml(p)}: <strong class="text-gold">¥${info.jpy.toLocaleString('en-US')}</strong> (${info.vnd.toLocaleString('vi-VN')} ₫)
          </span>
        `).join('')
      : '';
  }

  // Gift recipients strip
  const recWrap = document.getElementById('exp-stats-recipients');
  if (recWrap) {
    const entries = Object.entries(byRecipient).sort((a, b) => b[1].jpy - a[1].jpy);
    if (!entries.length) {
      recWrap.innerHTML = '';
      recWrap.classList.add('hidden');
    } else {
      recWrap.classList.remove('hidden');
      recWrap.innerHTML = `<span class="text-[11px] text-ash font-medium mr-1">🎁 Quà theo người:</span>` +
        entries.map(([name, info]) => {
          const active = expenseFilters.recipient === name;
          return `
            <button type="button" onclick="setExpenseFilterRecipient('${escapeHtml(name).replace(/'/g, '&#39;')}')"
              class="text-[11px] px-2.5 py-1 rounded-full border transition-all ${active ? 'bg-gold/25 border-gold text-gold font-semibold' : 'bg-sumi border-borderDark text-washi hover:border-gold/50'}">
              ${escapeHtml(name)} (${info.count}) • ¥${info.jpy.toLocaleString('en-US')}
            </button>
          `;
        }).join('');
    }
  }

  renderExpensesListOnly();
  if (window.lucide) lucide.createIcons();
}

function renderExpensesListOnly() {
  const listWrap = document.getElementById('exp-list-container');
  const filterInfo = document.getElementById('exp-active-filter-info');
  if (!listWrap) return;

  const filtered = getFilteredExpenses();
  const hasFilter = expenseFilters.date !== 'ALL'
    || expenseFilters.category !== 'ALL'
    || expenseFilters.payment !== 'ALL'
    || expenseFilters.recipient !== 'ALL'
    || expenseFilters.search;

  if (filterInfo) {
    if (hasFilter) {
      let sumJpy = 0, sumVnd = 0;
      filtered.forEach(e => {
        const a = getExpenseAmounts(e);
        sumJpy += a.jpy; sumVnd += a.vnd;
      });
      filterInfo.textContent = `Đang lọc: ${filtered.length} khoản • ¥${sumJpy.toLocaleString('en-US')} (${sumVnd.toLocaleString('vi-VN')} ₫)`;
      filterInfo.classList.remove('hidden');
    } else {
      filterInfo.classList.add('hidden');
    }
  }

  if (!filtered.length) {
    listWrap.innerHTML = `
      <div class="text-center py-10 px-4 border border-dashed border-borderDark rounded-2xl bg-sumi/40">
        <p class="text-sm text-ash">Chưa có khoản chi nào${hasFilter ? ' khớp bộ lọc' : ''}.</p>
        ${hasFilter ? `<button type="button" onclick="clearExpenseFilters()" class="mt-3 text-xs text-gold underline">Xóa bộ lọc</button>` : ''}
      </div>
    `;
    return;
  }

  listWrap.innerHTML = filtered.map(exp => {
    const { jpy, vnd, rate } = getExpenseAmounts(exp);
    const receipts = exp.receiptImages || [];
    const items = exp.itemImages || [];
    return `
      <article class="p-4 rounded-2xl bg-sumi/80 border border-borderDark hover:border-gold/40 transition-all space-y-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="px-2 py-0.5 rounded-full bg-velvet/40 text-washi font-medium border border-velvet/60">${escapeHtml(exp.category)}</span>
              <span class="px-2 py-0.5 rounded-full bg-charcoal text-ash border border-borderDark">${formatIsoDateVN(exp.date)}</span>
              <span class="px-2 py-0.5 rounded-full bg-charcoal text-ash border border-borderDark">${escapeHtml(exp.payment || 'Tiền mặt')}</span>
              <span class="px-2 py-0.5 rounded-full bg-charcoal text-ash border border-borderDark">${escapeHtml(exp.payer || 'Chung')}</span>
              ${exp.recipient ? `<span class="px-2 py-0.5 rounded-full bg-gold/20 text-gold border border-gold/40 font-medium">🎁 → ${escapeHtml(exp.recipient)}</span>` : ''}
              ${exp.taxFree ? '<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold">Tax-free</span>' : ''}
            </div>
            <h4 class="text-sm sm:text-base font-semibold text-washi break-words">
              ${escapeHtml(exp.place || exp.note || exp.category)}
            </h4>
            ${exp.place && exp.note ? `<p class="text-xs text-ash whitespace-pre-line break-words">${escapeHtml(exp.note)}</p>` : ''}
          </div>
          <div class="text-right shrink-0">
            <div class="text-base font-bold text-gold">¥${jpy.toLocaleString('en-US')}</div>
            <div class="text-xs text-ash">${vnd.toLocaleString('vi-VN')} ₫</div>
            <div class="text-[10px] text-ash/70">@ ${rate.toFixed(1)}</div>
          </div>
        </div>

        ${(receipts.length || items.length) ? `
          <div class="flex flex-wrap gap-3 pt-1">
            ${receipts.length ? `
              <div class="space-y-1">
                <div class="text-[10px] uppercase tracking-wider text-ash">Bill (${receipts.length})</div>
                <div class="flex gap-1.5 flex-wrap">
                  ${receipts.map((src, i) => `
                    <button type="button" onclick="openExpenseLightbox('${exp.id}', 'receipt', ${i})"
                      class="w-12 h-12 rounded-lg overflow-hidden border border-gold/40 bg-charcoal hover:opacity-90">
                      <img src="${escapeHtml(src)}" alt="Bill" class="w-full h-full object-cover" />
                    </button>
                  `).join('')}
                </div>
              </div>
            ` : ''}
            ${items.length ? `
              <div class="space-y-1">
                <div class="text-[10px] uppercase tracking-wider text-ash">Ảnh món/nơi chi (${items.length})</div>
                <div class="flex gap-1.5 flex-wrap">
                  ${items.map((src, i) => `
                    <button type="button" onclick="openExpenseLightbox('${exp.id}', 'item', ${i})"
                      class="w-12 h-12 rounded-lg overflow-hidden border border-borderDark bg-charcoal hover:opacity-90">
                      <img src="${escapeHtml(src)}" alt="Ảnh chi tiêu" class="w-full h-full object-cover" />
                    </button>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        ` : ''}

        <div class="flex items-center justify-end gap-2 pt-1 border-t border-borderDark/60">
          <button type="button" onclick="editExpense('${exp.id}')"
            class="text-xs px-2.5 py-1 rounded-lg bg-charcoal border border-borderDark text-washi hover:border-gold/50 flex items-center gap-1">
            <i data-lucide="pencil" class="w-3 h-3"></i> Sửa
          </button>
          <button type="button" onclick="deleteExpense('${exp.id}')"
            class="text-xs px-2.5 py-1 rounded-lg bg-charcoal border border-borderDark text-red-400 hover:border-red-500/50 flex items-center gap-1">
            <i data-lucide="trash-2" class="w-3 h-3"></i> Xóa
          </button>
        </div>
      </article>
    `;
  }).join('');
  if (window.lucide) lucide.createIcons();
}

function exportExpensesCSV() {
  ensureExpenseData();
  if (!appData.expenses.length) {
    showToast('Chưa có khoản chi nào để xuất!');
    return;
  }
  const rows = [
    ['Ngày', 'Danh mục', 'Địa điểm', 'Ghi chú', 'Người nhận quà', 'Số tiền gốc', 'Đơn vị', 'Tỷ giá', 'Quy đổi JPY', 'Quy đổi VND', 'Thanh toán', 'Người trả', 'Tax-free']
  ];
  [...appData.expenses]
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .forEach(exp => {
      const { jpy, vnd, rate } = getExpenseAmounts(exp);
      rows.push([
        formatIsoDateVN(exp.date),
        exp.category || '',
        exp.place || '',
        exp.note || '',
        exp.recipient || '',
        exp.amount || 0,
        exp.currency || 'JPY',
        rate.toFixed(2),
        jpy,
        vnd,
        exp.payment || '',
        exp.payer || '',
        exp.taxFree ? 'Có' : 'Không'
      ]);
    });

  const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `chi-tieu-nhat-ban-2027-${getTodayIsoDate()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Đã xuất file CSV chi tiêu!');
}
