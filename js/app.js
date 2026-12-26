// ==================== STATE MANAGEMENT & REAL-TIME CLOUD SYNC ====================
// DEMO MODE: opening index.html locally (file:// or localhost) or adding ?demo=1 shows the local DRAFT
// from js/default-data.js and NEVER reads/writes Firebase, so drafts can be previewed safely before publishing.
const IS_DEMO = location.protocol === 'file:'
  || ['localhost', '127.0.0.1'].includes(location.hostname)
  || new URLSearchParams(location.search).has('demo');
const STORAGE_KEY = IS_DEMO ? 'japan_winter_2027_trip_demo' : 'japan_winter_2027_trip_v1';
const CLOUD_CONFIG_KEY = 'japan_winter_2027_cloud_cfg';
const DEFAULT_ROOM_ID = 'nha-minh-2027';
const CHUNK_CHAR_SIZE = 350000;
const ALLOWED_EMAILS = ['duynguyen3491@gmail.com', 'vynguyen1901@gmail.com'];
let authInstance = null;
let googleProviderInstance = null;
let pendingCloudInit = null;

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBzN3Y4k7mtqKQuNnVLRjWpopZ4np7l-mE",
  authDomain: "nhatban2027-7c55d.firebaseapp.com",
  projectId: "nhatban2027-7c55d",
  storageBucket: "nhatban2027-7c55d.firebasestorage.app",
  messagingSenderId: "1074664153087",
  appId: "1:1074664153087:web:64aa1913d5d4b93c7a91ca"
};

const DEFAULT_DATA = window.DEFAULT_TRIP_DATA || {
  exchangeRate: 170,
  selectedDayIndex: 0,
  days: [],
  vault: [],
  checklist: [],
  expenses: [],
  expenseCategories: [],
  cashTopups: [],
  expenseBudgets: { dailyJpy: 0, byCategory: {} }
};

let appData = loadData();
let activeVaultTag = 'ALL';
let pushingVaultItemId = null;
let tempModalImages = { act: [], vault: [] };
let tempActVaultIds = [];
let lightboxState = { images: [], index: 0, title: '' };
let cloudState = { active: false, db: null, unsub: null, roomId: '', isApplyingRemote: false };

function loadData() {
  if (IS_DEMO) {
    // Always start the demo from the freshest local draft file
    return JSON.parse(JSON.stringify(DEFAULT_DATA));
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.days) && parsed.days.length > 0) {
        if (!Array.isArray(parsed.vault)) parsed.vault = [];
        if (!Array.isArray(parsed.checklist)) parsed.checklist = JSON.parse(JSON.stringify(DEFAULT_DATA.checklist || []));
        if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
        if (!Array.isArray(parsed.expenseCategories)) parsed.expenseCategories = [];
        if (!Array.isArray(parsed.cashTopups)) parsed.cashTopups = [];
        if (!parsed.expenseBudgets || typeof parsed.expenseBudgets !== 'object') parsed.expenseBudgets = { dailyJpy: 0, byCategory: {} };
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Không đọc được dữ liệu cũ, khởi tạo mặc định:', e);
  }
  return JSON.parse(JSON.stringify(DEFAULT_DATA));
}

function saveData(silent = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  } catch (e) {
    console.warn('LocalStorage đã đầy (vẫn tiếp tục đồng bộ lên Cloud nếu đang kết nối):', e);
    if (!cloudState.active) {
      showToast('Bộ nhớ trình duyệt đầy! Hãy kết nối Cloud hoặc xuất file JSON.');
      return;
    }
  }
  updateBudgets();
  updateVaultBadge();
  if (typeof updateExpenseBadge === 'function') updateExpenseBadge();
  if (IS_DEMO) {
    if (!silent) showToast('DEMO: thay đổi chỉ tạm trên máy này, không đồng bộ');
    return;
  }
  if (cloudState.active && !cloudState.isApplyingRemote) {
    pushStateToCloud(silent);
  } else if (!silent) {
    showToast('Đã lưu thay đổi trên máy này');
  }
}

function parseFirebaseConfigInput(rawText) {
  let cleaned = (rawText || '').trim();
  const cfgMatch = cleaned.match(/firebaseConfig\s*=\s*(\{[\s\S]*?\});/);
  if (cfgMatch && cfgMatch[1]) {
    cleaned = cfgMatch[1];
  } else {
    const braceStart = cleaned.indexOf('{');
    const braceEnd = cleaned.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      cleaned = cleaned.slice(braceStart, braceEnd + 1);
    }
  }
  const jsonReady = cleaned
    .replace(/,\s*}/g, '}')
    .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
  return JSON.parse(jsonReady);
}

function updateCloudStatusUI(status, text) {
  const dot = document.getElementById('cloud-status-dot');
  const label = document.getElementById('cloud-status-text');
  const disconnectBtn = document.getElementById('btn-cloud-disconnect');
  if (!dot || !label) return;
  label.textContent = text;
  dot.className = 'w-2 h-2 rounded-full ' + (
    status === 'connected' ? 'bg-emerald-400 animate-pulse' :
    status === 'connecting' ? 'bg-amber-400 animate-ping' :
    status === 'demo' ? 'bg-sky-400' :
    status === 'error' ? 'bg-red-500 animate-pulse' : 'bg-amber-400'
  );
  if (disconnectBtn) {
    disconnectBtn.classList.toggle('hidden', status !== 'connected');
  }
}

function splitStringChunks(str, size) {
  const chunks = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks.length > 0 ? chunks : ['{}'];
}

async function pushStateToCloud(silent = false) {
  if (!cloudState.active || !cloudState.db || !cloudState.roomId) return;
  try {
    updateCloudStatusUI('connecting', 'Đang đồng bộ...');
    const { doc, setDoc } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js');
    const serialized = JSON.stringify(appData);
    const chunks = splitStringChunks(serialized, CHUNK_CHAR_SIZE);
    const nowMs = Date.now();

    // 1. Write overflow chunks FIRST so onSnapshot readers on root doc never encounter missing chunks
    if (chunks.length > 1) {
      const overflowPromises = [];
      for (let i = 1; i < chunks.length; i++) {
        const chunkRef = doc(cloudState.db, 'artifacts', 'japan-trip-2027', 'public', 'data', 'trips', `${cloudState.roomId}__c${i}`);
        overflowPromises.push(setDoc(chunkRef, {
          chunk: chunks[i],
          chunkIndex: i,
          updatedAt: nowMs
        }));
      }
      await Promise.all(overflowPromises);
    }

    // 2. Write root document LAST (triggers onSnapshot atomically)
    const roomRef = doc(cloudState.db, 'artifacts', 'japan-trip-2027', 'public', 'data', 'trips', cloudState.roomId);
    await setDoc(roomRef, {
      payload: chunks[0],
      chunkCount: chunks.length,
      updatedAt: nowMs
    }, { merge: true });

    updateCloudStatusUI('connected', `Đang đồng bộ: ${cloudState.roomId}`);
    if (!silent) showToast('Đã lưu & đồng bộ 2 máy');
  } catch (err) {
    console.error('Lỗi đẩy dữ liệu lên Cloud:', err);
    updateCloudStatusUI('error', 'Lỗi đồng bộ Cloud!');
    showToast('⚠️ Lỗi đẩy dữ liệu lên Cloud: ' + (err.message || 'Kiểm tra mạng'));
  }
}

function showAuthGate(statusText = '', errorText = '', showSwitchBtn = false) {
  const gate = document.getElementById('auth-gate');
  const statusEl = document.getElementById('auth-gate-status');
  const errEl = document.getElementById('auth-gate-error');
  const switchBtn = document.getElementById('btn-google-signout-gate');
  if (gate) gate.classList.remove('hidden');
  if (statusEl) statusEl.textContent = statusText;
  if (errEl) {
    errEl.textContent = errorText;
    errEl.classList.toggle('hidden', !errorText);
  }
  if (switchBtn) switchBtn.classList.toggle('hidden', !showSwitchBtn);
}

function hideAuthGate(userEmail) {
  const gate = document.getElementById('auth-gate');
  if (gate) gate.classList.add('hidden');
  const row = document.getElementById('auth-user-row');
  const emailEl = document.getElementById('auth-user-email');
  if (row && emailEl && userEmail) {
    emailEl.textContent = userEmail;
    row.classList.remove('hidden');
  }
}

async function signInWithGoogle() {
  if (!authInstance || !googleProviderInstance) {
    showAuthGate('', 'Đang khởi tạo đăng nhập Google, vui lòng thử lại sau 1 giây.');
    return;
  }
  try {
    showAuthGate('Đang mở cửa sổ đăng nhập Google...');
    const { signInWithPopup, signInWithRedirect } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js');
    try {
      await signInWithPopup(authInstance, googleProviderInstance);
    } catch (popupErr) {
      if (popupErr && (popupErr.code === 'auth/popup-blocked' || popupErr.code === 'auth/operation-not-supported-in-this-environment')) {
        await signInWithRedirect(authInstance, googleProviderInstance);
      } else {
        throw popupErr;
      }
    }
  } catch (err) {
    console.error('Lỗi đăng nhập Google:', err);
    showAuthGate('', 'Đăng nhập chưa thành công: ' + (err.message || err.code || 'Vui lòng thử lại.'));
  }
}

async function signOutGoogle() {
  try {
    if (cloudState.unsub) cloudState.unsub();
    cloudState = { active: false, db: null, unsub: null, roomId: '', isApplyingRemote: false };
    const row = document.getElementById('auth-user-row');
    if (row) row.classList.add('hidden');
    if (authInstance) {
      const { signOut } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js');
      await signOut(authInstance);
    }
    showAuthGate('Đã đăng xuất. Vui lòng chọn đúng Gmail được cấp quyền.');
    updateCloudStatusUI('offline', 'Chưa đăng nhập');
  } catch (err) {
    console.error('Lỗi đăng xuất:', err);
  }
}

async function startFirestoreSyncForUser(app, configObj, roomId, isManualConnect) {
  const { getFirestore, doc, onSnapshot, getDoc } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js');
  const db = getFirestore(app);
  if (cloudState.unsub) cloudState.unsub();

  cloudState.active = true;
  cloudState.db = db;
  cloudState.roomId = roomId;

  const roomRef = doc(db, 'artifacts', 'japan-trip-2027', 'public', 'data', 'trips', roomId);
  const snap = await getDoc(roomRef);
  if (!snap.exists()) {
    await pushStateToCloud(true);
  }

  cloudState.unsub = onSnapshot(roomRef, async docSnap => {
    if (!docSnap.exists()) return;
    const data = docSnap.data();
    if (data && data.payload) {
      try {
        let fullPayload = data.payload;
        const chunkCount = Number(data.chunkCount || 1);
        if (chunkCount > 1) {
          const chunkReads = [];
          for (let i = 1; i < chunkCount; i++) {
            const cRef = doc(db, 'artifacts', 'japan-trip-2027', 'public', 'data', 'trips', `${roomId}__c${i}`);
            chunkReads.push(getDoc(cRef));
          }
          const chunkSnaps = await Promise.all(chunkReads);
          for (const cSnap of chunkSnaps) {
            if (!cSnap.exists() || !cSnap.data()?.chunk) {
              throw new Error('Thiếu dữ liệu chunk từ Cloud');
            }
            fullPayload += cSnap.data().chunk;
          }
        }

        const remoteData = JSON.parse(fullPayload);
        if (remoteData && Array.isArray(remoteData.days)) {
          const keepSelectedIdx = appData.selectedDayIndex || 0;
          cloudState.isApplyingRemote = true;
          appData = remoteData;
          appData.selectedDayIndex = Math.min(keepSelectedIdx, appData.days.length - 1);
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
          } catch (e) {}
          renderItinerary();
          renderVault();
          renderChecklist();
          renderBudgetBreakdown();
          updateVaultBadge();
          if (typeof renderExpensesView === 'function') renderExpensesView();
          cloudState.isApplyingRemote = false;
        }
      } catch (e) {
        console.error('Lỗi đọc dữ liệu Cloud:', e);
        cloudState.isApplyingRemote = false;
      }
    }
    updateCloudStatusUI('connected', `Đang đồng bộ: ${roomId}`);
  }, err => {
    console.error('Lỗi đồng bộ realtime:', err);
    updateCloudStatusUI('error', 'Lỗi quyền Firestore');
  });

  localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ configObj, roomId }));
  updateCloudStatusUI('connected', `Đang đồng bộ: ${roomId}`);
  if (isManualConnect) showToast(`Đã kết nối phòng chung "${roomId}"!`);
}

async function initCloudSync(configObj, roomId, isManualConnect = false) {
  if (!configObj || !configObj.apiKey || !configObj.projectId || !roomId) return;
  updateCloudStatusUI('connecting', 'Đang kiểm tra đăng nhập...');
  pendingCloudInit = { configObj, roomId, isManualConnect };
  showAuthGate('Đang kiểm tra phiên đăng nhập...');
  try {
    const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js');
    const {
      getAuth,
      GoogleAuthProvider,
      onAuthStateChanged,
      getRedirectResult,
      setPersistence,
      browserLocalPersistence
    } = await import('https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js');

    const app = getApps().length ? getApps()[0] : initializeApp(configObj);
    const auth = getAuth(app);
    authInstance = auth;
    googleProviderInstance = new GoogleAuthProvider();
    googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
    await setPersistence(auth, browserLocalPersistence);
    getRedirectResult(auth).catch(() => {});

    if (!window._japanAuthBound) {
      window._japanAuthBound = true;
      onAuthStateChanged(auth, async user => {
        const target = pendingCloudInit || { configObj, roomId, isManualConnect: false };
        if (!user) {
          cloudState.active = false;
          updateCloudStatusUI('offline', 'Cần đăng nhập Google');
          showAuthGate('Vui lòng đăng nhập bằng Google để mở lịch trình.');
          return;
        }
        const email = (user.email || '').toLowerCase();
        if (!user.emailVerified || !ALLOWED_EMAILS.includes(email)) {
          cloudState.active = false;
          updateCloudStatusUI('error', 'Sai tài khoản Google');
          showAuthGate(
            '',
            `Tài khoản "${user.email || 'không rõ'}" chưa được cấp quyền. Vui lòng đổi sang đúng Gmail của 2 vợ chồng.`,
            true
          );
          return;
        }
        hideAuthGate(user.email);
        try {
          await startFirestoreSyncForUser(app, target.configObj, target.roomId, target.isManualConnect);
        } catch (err) {
          console.error(err);
          cloudState.active = false;
          updateCloudStatusUI('error', 'Lỗi quyền Firestore');
          showToast('Lỗi đồng bộ Firebase: ' + err.message);
        }
      });
    } else if (auth.currentUser) {
      const email = (auth.currentUser.email || '').toLowerCase();
      if (auth.currentUser.emailVerified && ALLOWED_EMAILS.includes(email)) {
        hideAuthGate(auth.currentUser.email);
        await startFirestoreSyncForUser(app, configObj, roomId, isManualConnect);
      }
    }
  } catch (err) {
    console.error(err);
    cloudState.active = false;
    updateCloudStatusUI('error', 'Kết nối thất bại');
    showAuthGate('', 'Lỗi kết nối Firebase Auth: ' + (err.message || 'Vui lòng thử lại.'));
    if (isManualConnect) showToast('Lỗi cấu hình Firebase: ' + err.message);
  }
}

function connectCloudSync() {
  const roomId = (document.getElementById('cloud-room-id').value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const rawCfg = document.getElementById('cloud-firebase-config').value;
  if (!roomId) {
    showToast('Vui lòng nhập Mã Phòng Chuyến Đi (VD: nha-minh-2027)!');
    return;
  }
  try {
    const configObj = parseFirebaseConfigInput(rawCfg);
    initCloudSync(configObj, roomId, true);
  } catch (e) {
    showToast('Mã Firebase Config chưa đúng định dạng JSON/JS.');
  }
}

function disconnectCloudSync() {
  if (cloudState.unsub) cloudState.unsub();
  cloudState = { active: false, db: null, unsub: null, roomId: '', isApplyingRemote: false };
  localStorage.removeItem(CLOUD_CONFIG_KEY);
  updateCloudStatusUI('offline', 'Offline (Máy này)');
  showToast('Đã ngắt đồng bộ đám mây');
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  const toastMsg = document.getElementById('toast-msg');
  toastMsg.textContent = msg;
  toast.classList.remove('hidden', 'translate-y-4', 'opacity-0');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    toast.classList.add('translate-y-4', 'opacity-0');
    setTimeout(() => toast.classList.add('hidden'), 300);
  }, 2800);
}

// ==================== NAVIGATION & BUDGETS ====================
function switchTab(tab) {
  ['itinerary', 'vault', 'expenses', 'prep'].forEach(t => {
    const view = document.getElementById(`view-${t}`);
    if (view) view.classList.toggle('hidden', t !== tab);
    const btn = document.getElementById(`tab-${t}`);
    if (!btn) return;
    if (t === tab) {
      btn.classList.add('bg-velvet', 'text-washi', 'shadow');
      btn.classList.remove('text-ash');
    } else {
      btn.classList.remove('bg-velvet', 'text-washi', 'shadow');
      btn.classList.add('text-ash');
    }
  });
  if (tab === 'vault') renderVault();
  if (tab === 'expenses' && typeof renderExpensesView === 'function') renderExpensesView();
  if (tab === 'prep') {
    renderChecklist();
    renderBudgetBreakdown();
  }
  lucide.createIcons();
}

function formatVND(jpy) {
  const vnd = Math.round((jpy || 0) * (appData.exchangeRate || 170));
  return vnd.toLocaleString('vi-VN') + ' ₫';
}

function updateExchangeRate(val) {
  const rate = parseFloat(val);
  if (!isNaN(rate) && rate > 0) {
    appData.exchangeRate = rate;
    saveData();
    renderBudgetBreakdown();
  }
}

function updateBudgets() {
  let totalJpy = 0;
  appData.days.forEach(d => {
    (d.activities || []).forEach(a => totalJpy += Number(a.cost || 0));
  });
  const curDay = appData.days[appData.selectedDayIndex];
  let dayJpy = 0;
  if (curDay) {
    (curDay.activities || []).forEach(a => dayJpy += Number(a.cost || 0));
  }

  document.getElementById('total-jpy').textContent = `¥${totalJpy.toLocaleString('en-US')}`;
  document.getElementById('total-vnd').textContent = `(~${formatVND(totalJpy)})`;
  document.getElementById('day-jpy').textContent = `¥${dayJpy.toLocaleString('en-US')}`;
  document.getElementById('day-vnd').textContent = `(~${formatVND(dayJpy)})`;
  document.getElementById('exchange-rate').value = appData.exchangeRate || 170;
}

function updateVaultBadge() {
  document.getElementById('vault-count-badge').textContent = (appData.vault || []).length;
}

// ==================== VERIFIED GOOGLE MAPS NAVIGATION (ZERO-HALLUCINATION) ====================
function isGoogleMapsUrl(url) {
  if (!url) return false;
  const u = String(url).toLowerCase();
  return u.includes('google.com/maps') || u.includes('maps.google.') || u.includes('maps.app.goo.gl') || u.includes('goo.gl/maps');
}

function resolveActivityMapTarget(act) {
  if (!act) return '';
  if ((act.mapUrl || '').trim()) return act.mapUrl.trim();
  const gmapLink = (act.links || []).find(l => isGoogleMapsUrl(l.url));
  return gmapLink ? gmapLink.url.trim() : '';
}

function resolveVaultMapTarget(item) {
  if (!item) return '';
  if ((item.mapUrl || '').trim()) return item.mapUrl.trim();
  if (isGoogleMapsUrl(item.url)) return item.url.trim();
  return '';
}

function openVerifiedGoogleMaps(rawTarget) {
  const target = (rawTarget || '').trim();
  if (!target) return false;

  if (/^https?:\/\//i.test(target)) {
    const lower = target.toLowerCase();
    // Never discard exact Google Maps shortlinks (maps.app.goo.gl / goo.gl/maps): open directly so Maps app resolves exact Place ID pin
    if (lower.includes('maps.app.goo.gl') || lower.includes('goo.gl/maps')) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return true;
    }

    try {
      const urlObj = new URL(target);
      const qParam = urlObj.searchParams.get('q') || urlObj.searchParams.get('query') || urlObj.searchParams.get('destination');
      const coordMatch = target.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
      const placeMatch = target.match(/\/place\/([^/@?]+)/);

      // If URL carries a specific Google Place ID (!1s0x... or ftid= or cid=), open directly to preserve exact building pin
      if (target.includes('!1s0x') || urlObj.searchParams.get('ftid') || urlObj.searchParams.get('cid')) {
        window.open(target, '_blank', 'noopener,noreferrer');
        return true;
      }

      let destination = '';
      if (qParam) {
        destination = qParam;
      } else if (coordMatch) {
        destination = `${coordMatch[1]},${coordMatch[2]}`;
      } else if (placeMatch && placeMatch[1]) {
        destination = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
      }

      if (destination) {
        const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=transit`;
        window.open(directionsUrl, '_blank', 'noopener,noreferrer');
        return true;
      }
    } catch (e) {}

    window.open(target, '_blank', 'noopener,noreferrer');
    return true;
  }

  // Canonical place name / Japanese address string explicitly entered by user or verified agent
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}&travelmode=transit`;
  window.open(directionsUrl, '_blank', 'noopener,noreferrer');
  return true;
}

function navigateToStay() {
  const day = appData.days[appData.selectedDayIndex];
  if (!day) return;
  const stayMap = (day.stayMapUrl || '').trim();
  if (!stayMap) {
    showToast('⚠️ Chưa có link Google Maps khách sạn/ryokan! Hãy dán link Maps chuẩn để tránh đi nhầm.');
    document.getElementById('day-stay-map-input').focus();
    return;
  }
  openVerifiedGoogleMaps(stayMap);
}

function navigateToActivity(actId) {
  const day = appData.days[appData.selectedDayIndex];
  const act = (day?.activities || []).find(a => a.id === actId);
  if (!act) return;
  const target = resolveActivityMapTarget(act);
  if (!target) {
    showToast('⚠️ Mục này chưa gắn link Google Maps xác thực! Hãy dán link Maps chuẩn trước.');
    openActivityModal(actId);
    setTimeout(() => document.getElementById('act-map-url')?.focus(), 80);
    return;
  }
  openVerifiedGoogleMaps(target);
}

function navigateToVaultItem(vaultId) {
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item) return;
  const target = resolveVaultMapTarget(item);
  if (!target) {
    showToast('⚠️ Thẻ này chưa gắn link Google Maps xác thực! Hãy dán link Maps chuẩn trước.');
    openVaultModal(vaultId);
    setTimeout(() => document.getElementById('vault-map-url')?.focus(), 80);
    return;
  }
  openVerifiedGoogleMaps(target);
}

// ==================== ITINERARY RENDERING & ACTIONS ====================
function renderDayPills() {
  const container = document.getElementById('day-pills');
  const headerBadge = document.getElementById('header-days-badge');
  if (headerBadge) {
    headerBadge.textContent = `${appData.days.length} Ngày`;
  }
  container.innerHTML = appData.days.map((d, idx) => {
    const active = idx === appData.selectedDayIndex;
    const shortDateMatch = String(d.date || '').match(/(\d{1,2}\/\d{1,2})/);
    const shortDate = shortDateMatch ? ` • ${shortDateMatch[1]}` : '';
    return `
      <button onclick="selectDay(${idx})"
        class="shrink-0 px-3.5 py-2 rounded-xl border text-left transition-all ${
          active
            ? 'bg-velvet border-gold text-washi shadow-md'
            : 'bg-sumi border-borderDark text-ash hover:text-washi hover:border-gold/40'
        }">
        <div class="text-[11px] font-bold uppercase tracking-wider ${active ? 'text-gold' : 'text-ash'}">Ngày ${idx + 1}${escapeHtml(shortDate)}</div>
        <div class="text-xs font-medium truncate max-w-[115px]">${escapeHtml(d.region || 'Nhật Bản')}</div>
      </button>
    `;
  }).join('');
}

function selectDay(idx) {
  appData.selectedDayIndex = idx;
  // Viewing a day is a local UI preference only: never push the whole trip to Firestore for it
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  } catch (e) {}
  renderItinerary();
}

function autoResizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.max(el.scrollHeight, 44) + 'px';
}

function renderItinerary() {
  renderDayPills();
  const day = appData.days[appData.selectedDayIndex];
  if (!day) return;

  document.getElementById('current-day-badge').textContent = `Ngày ${appData.selectedDayIndex + 1}`;
  document.getElementById('day-date-input').value = day.date || '';
  document.getElementById('day-region-select').value = day.region || 'Tokyo';
  const titleEl = document.getElementById('day-title-input');
  const transitEl = document.getElementById('day-transit-input');
  const stayEl = document.getElementById('day-stay-input');
  titleEl.value = day.title || '';
  transitEl.value = day.transit || '';
  stayEl.value = day.stay || '';
  autoResizeTextarea(titleEl);
  autoResizeTextarea(transitEl);
  autoResizeTextarea(stayEl);
  document.getElementById('day-stay-map-input').value = day.stayMapUrl || '';

  const transitOptsEl = document.getElementById('day-transit-options');
  if (transitOptsEl) {
    const opts = day.transitOptions;
    if (opts && (opts.fastest || opts.cheapest)) {
      const renderOptCard = (opt, badgeText, badgeCls, borderCls) => {
        if (!opt) return '';
        return `
          <div class="bg-sumi/70 border ${borderCls} rounded-xl p-3.5 space-y-1.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${badgeCls}">${badgeText}</span>
              <div class="flex items-center gap-2 text-xs">
                ${opt.duration ? `<span class="text-washi font-semibold">⏱ ${escapeHtml(opt.duration)}</span>` : ''}
                ${opt.price ? `<span class="text-gold font-semibold">• ${escapeHtml(opt.price)}</span>` : ''}
              </div>
            </div>
            <p class="text-xs sm:text-sm font-medium text-washi leading-snug">${escapeHtml(opt.mode || '')}</p>
            ${opt.note ? `<p class="text-[11px] text-ash leading-relaxed">${escapeHtml(opt.note)}</p>` : ''}
          </div>
        `;
      };
      transitOptsEl.innerHTML =
        renderOptCard(opts.fastest, '⚡ Nhanh nhất', 'bg-sky-500/15 text-sky-300 border border-sky-400/30', 'border-sky-500/30') +
        renderOptCard(opts.cheapest, '💸 Rẻ nhất', 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30', 'border-emerald-500/30');
      transitOptsEl.classList.remove('hidden');
    } else {
      transitOptsEl.innerHTML = '';
      transitOptsEl.classList.add('hidden');
    }
  }

  const stayBtn = document.getElementById('btn-navigate-stay');
  if (stayBtn) {
    const hasStayMap = Boolean((day.stayMapUrl || '').trim());
    stayBtn.className = hasStayMap
      ? 'px-2.5 py-1 rounded-lg bg-velvet hover:bg-velvetHover border border-gold/40 text-washi text-xs font-medium flex items-center gap-1.5 transition-all shadow shrink-0'
      : 'px-2.5 py-1 rounded-lg bg-sumi hover:bg-charcoal border border-dashed border-amber-500/50 text-amber-300 text-xs font-medium flex items-center gap-1.5 transition-all shrink-0';
    stayBtn.innerHTML = hasStayMap
      ? '<i data-lucide="navigation" class="w-3.5 h-3.5 text-gold"></i><span>Dẫn đường về đây</span>'
      : '<i data-lucide="map-pin-off" class="w-3.5 h-3.5 text-amber-400"></i><span>Chưa gắn Maps lưu trú</span>';
  }

  const slots = [
    { key: 'Sáng', label: '🌅 Buổi Sáng (Morning)', accent: 'text-amber-300' },
    { key: 'Trưa', label: '☀️ Buổi Trưa (Afternoon)', accent: 'text-orange-300' },
    { key: 'Chiều', label: '🌇 Buổi Chiều (Late Afternoon)', accent: 'text-rose-300' },
    { key: 'Tối', label: '🌙 Buổi Tối (Night)', accent: 'text-indigo-300' }
  ];

  const container = document.getElementById('time-slots-container');
  container.innerHTML = slots.map(slot => {
    const items = (day.activities || []).filter(a => a.slot === slot.key);
    return `
      <div class="bg-charcoal border border-borderDark rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4">
        <div class="space-y-3">
          <div class="flex items-center justify-between border-b border-borderDark pb-2.5">
            <h3 class="font-serif text-lg font-bold ${slot.accent}">${slot.label}</h3>
            <button onclick="openActivityModal(null, '${slot.key}')"
              class="text-xs px-2.5 py-1.5 rounded-lg bg-panel hover:bg-velvet border border-borderDark text-washi flex items-center gap-1 transition-colors">
              <i data-lucide="plus" class="w-3.5 h-3.5 text-gold"></i> Thêm
            </button>
          </div>

          ${items.length === 0
            ? `<div class="py-8 text-center text-xs text-ash/60 border border-dashed border-borderDark rounded-xl">
                 Chưa có hoạt động buổi ${slot.key.toLowerCase()}
               </div>`
            : `<div class="space-y-3">
                ${items.map(act => renderActivityCard(act)).join('')}
               </div>`
          }
        </div>
      </div>
    `;
  }).join('');

  updateBudgets();
  lucide.createIcons();
}

function scrollActCarousel(id, dir) {
  const el = document.getElementById(id);
  if (!el) return;
  const step = Math.max(200, Math.round(el.clientWidth * 0.78));
  el.scrollBy({ left: dir * step, behavior: 'smooth' });
}

function renderActivityCard(act) {
  const tagsHtml = (act.tags || []).map(t =>
    `<span class="text-[11px] px-2 py-0.5 rounded-md bg-sumi border border-borderDark text-gold">${escapeHtml(t)}</span>`
  ).join('');

  const linksHtml = (act.links || []).map(l => {
    const platform = detectPlatform(l.url);
    return `
      <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer"
        class="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-sumi hover:bg-velvet/40 border border-borderDark text-washi transition-colors">
        <i data-lucide="external-link" class="w-3 h-3 text-gold"></i>
        <span class="truncate max-w-[150px]">${escapeHtml(l.label || platform)}</span>
      </a>
    `;
  }).join('');

  const linkedItems = findLinkedVaultItems(act);
  const isMultiPlace = linkedItems.length >= 2;
  const singleVault = linkedItems.length === 1 ? linkedItems[0] : null;

  // Inherit Vault photos automatically when the activity itself has none (keeps Firestore lean — zero Base64 duplication!)
  const ownImages = act.images || [];
  const inheritVaultImgs = !isMultiPlace && ownImages.length === 0 && singleVault && Array.isArray(singleVault.images) && singleVault.images.length > 0;
  const images = inheritVaultImgs ? singleVault.images : ownImages;
  const imgSrcType = inheritVaultImgs ? 'vault' : 'act';
  const imgSrcId = inheritVaultImgs ? singleVault.id : act.id;
  const carouselId = `act-carousel-${act.id}`;

  const imagesHtml = images.length === 1
    ? `<div class="pt-1">
        <button type="button" onclick="event.stopPropagation(); openLightbox('${imgSrcType}', '${imgSrcId}', 0)"
          class="group relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-borderDark bg-sumi block">
          <img src="${escapeHtml(images[0])}" alt="${escapeHtml(act.title)}" onerror="this.src='https://placehold.co/600x360/1E1D1B/D4AF37?text=Japan+2027'"
            class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
          <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-washi text-[10px]">Phóng to</span>
        </button>
      </div>`
    : (images.length >= 2
      ? `<div class="relative pt-1 group/car">
          <div id="${carouselId}" class="flex gap-2.5 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-1.5" style="scrollbar-width:thin;">
            ${images.map((src, i) => `
              <button type="button" onclick="event.stopPropagation(); openLightbox('${imgSrcType}', '${imgSrcId}', ${i})"
                class="relative shrink-0 w-[82%] sm:w-[76%] snap-center aspect-[16/10] rounded-xl overflow-hidden border border-borderDark bg-sumi block group">
                <img src="${escapeHtml(src)}" alt="${escapeHtml(act.title)} ${i + 1}" onerror="this.src='https://placehold.co/600x380/1E1D1B/D4AF37?text=Japan+2027'"
                  class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-washi text-[10px] font-medium">${i + 1}/${images.length}</span>
              </button>
            `).join('')}
          </div>
          <button type="button" aria-label="Ảnh trước"
            onclick="event.stopPropagation(); scrollActCarousel('${carouselId}', -1)"
            class="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-velvet border border-gold/40 text-washi shadow transition-colors">
            <i data-lucide="chevron-left" class="w-4 h-4"></i>
          </button>
          <button type="button" aria-label="Ảnh tiếp"
            onclick="event.stopPropagation(); scrollActCarousel('${carouselId}', 1)"
            class="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/70 hover:bg-velvet border border-gold/40 text-washi shadow transition-colors">
            <i data-lucide="chevron-right" class="w-4 h-4"></i>
          </button>
        </div>`
      : '');

  const hasVerifiedMap = Boolean(resolveActivityMapTarget(act));
  const navBtnHtml = hasVerifiedMap
    ? `<button type="button" onclick="navigateToActivity('${act.id}')" title="Dẫn đường tới điểm đã xác thực trên Google Maps"
        class="px-2 py-1 rounded-lg bg-velvet/80 hover:bg-velvet border border-gold/40 text-washi text-[11px] font-medium flex items-center gap-1 transition-colors">
        <i data-lucide="navigation" class="w-3 h-3 text-gold"></i>
        <span class="hidden sm:inline">Dẫn đường</span>
      </button>`
    : `<button type="button" onclick="navigateToActivity('${act.id}')" title="Chưa có link Google Maps xác thực — bấm để gắn Maps tránh đi nhầm"
        class="px-2 py-1 rounded-lg bg-sumi hover:bg-charcoal border border-dashed border-amber-500/50 text-amber-300 text-[11px] font-medium flex items-center gap-1 transition-colors">
        <i data-lucide="map-pin-off" class="w-3 h-3 text-amber-400"></i>
        <span class="hidden sm:inline">Gắn Maps</span>
      </button>`;

function findLinkedVaultItems(act) {
  if (!act || !Array.isArray(appData.vault)) return [];
  const results = [];
  const seen = new Set();
  const pushById = (id) => {
    if (!id || seen.has(id)) return;
    const found = appData.vault.find(v => v.id === id);
    if (found) { seen.add(found.id); results.push(found); }
  };
  if (Array.isArray(act.vaultIds)) act.vaultIds.forEach(pushById);
  if (act.vaultId) pushById(act.vaultId);
  if (results.length === 0) {
    const actMap = (act.mapUrl || '').trim();
    if (actMap) {
      const byMap = appData.vault.find(v => (v.mapUrl || '').trim() === actMap || (v.url || '').trim() === actMap);
      if (byMap) pushById(byMap.id);
    }
  }
  return results;
}

  const cardOpenAttr = singleVault
    ? `onclick="if(!event.target.closest('button,a')) openVaultDetailModal('${singleVault.id}')"`
    : '';
  const cardCursorCls = singleVault ? 'cursor-pointer hover:border-gold/70' : 'hover:border-gold/40';
  const detailBtnHtml = singleVault
    ? `<button type="button" onclick="openVaultDetailModal('${singleVault.id}')"
        class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold text-[11px] font-semibold transition-colors">
        <i data-lucide="info" class="w-3 h-3"></i>
        Xem chi tiết${(singleVault.images || []).length ? ` & ${singleVault.images.length} ảnh` : ''}
      </button>`
    : '';
  const headerNavHtml = isMultiPlace
    ? `<span class="px-2 py-1 rounded-lg bg-gold/15 border border-gold/40 text-gold text-[11px] font-semibold flex items-center gap-1">
        <i data-lucide="map-pinned" class="w-3 h-3"></i>
        ${linkedItems.length} điểm
      </span>`
    : navBtnHtml;

  const multiPlacesHtml = isMultiPlace
    ? `<div class="space-y-2.5 pt-2.5 border-t border-borderDark/70">
        <div class="text-[11px] uppercase tracking-wider text-gold font-semibold flex items-center gap-1.5">
          <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
          Danh sách địa điểm (${linkedItems.length}) — bấm để xem chi tiết & phóng to ảnh
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          ${linkedItems.map(v => {
            const thumb = (v.images && v.images[0]) ? v.images[0] : '';
            const extraImgs = (v.images && v.images.length > 1) ? v.images.length - 1 : 0;
            const vMap = (typeof resolveVaultMapTarget === 'function' ? resolveVaultMapTarget(v) : (v.mapUrl || v.url || ''));
            const subMeta = [v.city, v.region].filter(Boolean).join(' • ');
            return `
              <div onclick="if(!event.target.closest('a,button')) openVaultDetailModal('${v.id}')"
                class="flex flex-col overflow-hidden rounded-xl bg-sumi/90 border border-borderDark hover:border-gold/70 cursor-pointer transition-all group">
                ${thumb
                  ? `<div class="relative w-full aspect-[4/3] bg-charcoal overflow-hidden">
                      <img src="${escapeHtml(thumb)}" alt="${escapeHtml(v.title)}" onerror="this.src='https://placehold.co/600x450/1E1D1B/D4AF37?text=Japan+2027'"
                        class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      ${extraImgs > 0 ? `<span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-washi text-[10px] font-medium">+${extraImgs} ảnh</span>` : ''}
                    </div>`
                  : `<div class="w-full aspect-[4/3] bg-charcoal flex items-center justify-center text-gold/70"><i data-lucide="image" class="w-6 h-6"></i></div>`
                }
                <div class="p-3 flex flex-col flex-1 justify-between gap-2">
                  <div>
                    <div class="text-xs sm:text-sm font-semibold text-washi leading-snug break-words">${escapeHtml(v.title)}</div>
                    ${subMeta ? `<div class="text-[11px] text-ash mt-0.5">${escapeHtml(subMeta)}</div>` : ''}
                  </div>
                  <div class="flex items-center justify-between gap-2 pt-1 border-t border-borderDark/60">
                    <span class="text-[11px] text-gold font-medium">Xem chi tiết</span>
                    ${vMap
                      ? `<a href="${escapeHtml(vMap)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()"
                          class="shrink-0 px-2.5 py-1 rounded-lg bg-velvet/80 hover:bg-velvet border border-gold/40 text-washi text-[11px] font-medium flex items-center gap-1 transition-colors"
                          title="Dẫn đường tới điểm này">
                          <i data-lucide="navigation" class="w-3 h-3 text-gold"></i>
                          <span>Dẫn đường</span>
                        </a>`
                      : ''
                    }
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>`
    : '';

  return `
    <div ${cardOpenAttr} class="bg-panel border border-borderDark ${cardCursorCls} rounded-xl p-4 space-y-2.5 transition-all">
      <div class="flex items-start justify-between gap-2">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            ${act.time ? `<span class="px-2 py-0.5 rounded bg-velvet/40 text-gold font-medium">${escapeHtml(act.time)}</span>` : ''}
            ${Number(act.cost) > 0 ? `<span class="text-gold font-semibold">¥${Number(act.cost).toLocaleString('en-US')}</span>` : ''}
          </div>
          <h4 class="font-semibold text-sm sm:text-base text-washi leading-snug ${singleVault ? 'underline decoration-gold/30 underline-offset-4' : ''}">${escapeHtml(act.title)}</h4>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          ${headerNavHtml}
          <button onclick="openActivityModal('${act.id}')" title="Sửa" class="p-1.5 rounded-lg text-ash hover:text-gold hover:bg-sumi">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="deleteActivity('${act.id}')" title="Xóa" class="p-1.5 rounded-lg text-ash hover:text-red-400 hover:bg-sumi">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>

      ${act.notes ? `<p class="text-xs text-ash leading-relaxed whitespace-pre-line">${escapeHtml(act.notes)}</p>` : ''}
      ${multiPlacesHtml}
      ${tagsHtml ? `<div class="flex flex-wrap gap-1.5">${tagsHtml}</div>` : ''}
      ${(linksHtml || detailBtnHtml) ? `<div class="flex flex-wrap items-center gap-1.5 pt-0.5">${detailBtnHtml}${linksHtml}</div>` : ''}
      ${imagesHtml}
    </div>
  `;
}

function updateDayField(field, value) {
  const day = appData.days[appData.selectedDayIndex];
  if (!day) return;
  day[field] = value;
  saveData();
  if (field === 'stayMapUrl') {
    renderItinerary();
  } else {
    renderDayPills();
  }
}

function addNewDay() {
  const nextNum = appData.days.length + 1;
  appData.days.push({
    id: 'day-' + Date.now(),
    date: `Ngày ${nextNum}`,
    region: 'Tokyo',
    title: `Chặng khám phá ngày ${nextNum}`,
    transit: '',
    stay: '',
    stayMapUrl: '',
    activities: []
  });
  appData.selectedDayIndex = appData.days.length - 1;
  saveData();
  renderItinerary();
}

function deleteCurrentDay() {
  if (appData.days.length <= 1) {
    showToast('Cần giữ lại ít nhất 1 ngày trong lịch trình.');
    return;
  }
  openConfirmModal(
    'Xóa ngày hành trình?',
    `Bạn có chắc muốn xóa Ngày ${appData.selectedDayIndex + 1} khỏi lịch trình?`,
    () => {
      appData.days.splice(appData.selectedDayIndex, 1);
      appData.selectedDayIndex = Math.max(0, appData.selectedDayIndex - 1);
      saveData();
      renderItinerary();
    }
  );
}

// ==================== ACTIVITY MODAL & IMAGES ====================
function openActivityModal(actId = null, defaultSlot = 'Sáng') {
  const day = appData.days[appData.selectedDayIndex];
  const act = actId ? (day.activities || []).find(a => a.id === actId) : null;

  document.getElementById('activity-modal-title').textContent = act ? 'Chỉnh Sửa Hoạt Động' : 'Thêm Hoạt Động Lịch Trình';
  document.getElementById('act-id').value = act ? act.id : '';
  document.getElementById('act-slot').value = act ? act.slot : defaultSlot;
  document.getElementById('act-time').value = act ? (act.time || '') : '';
  document.getElementById('act-cost').value = act ? (act.cost || 0) : '';
  document.getElementById('act-title').value = act ? act.title : '';
  document.getElementById('act-map-url').value = act ? (act.mapUrl || '') : '';
  document.getElementById('act-tags').value = act ? (act.tags || []).join(', ') : '';
  document.getElementById('act-notes').value = act ? (act.notes || '') : '';

  const picker = document.getElementById('act-vault-picker');
  picker.innerHTML = `<option value="">-- Chọn thêm địa điểm từ Kho Link (có thể chọn nhiều) --</option>` +
    (appData.vault || []).map(v => `<option value="${v.id}">[${v.region}${v.city ? ' • ' + v.city : ''}] ${escapeHtml(v.title)}</option>`).join('');

  tempActVaultIds = act ? findLinkedVaultItems(act).map(v => v.id) : [];
  renderSelectedActVaults();

  const linksContainer = document.getElementById('act-links-container');
  linksContainer.innerHTML = '';
  if (act && act.links && act.links.length > 0) {
    act.links.forEach(l => addActivityLinkRow(l.label, l.url));
  }

  tempModalImages.act = act && act.images ? [...act.images] : [];
  renderModalImagePreviews('act');

  document.getElementById('activity-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closeActivityModal() {
  document.getElementById('activity-modal').classList.add('hidden');
}

function addActivityLinkRow(label = '', url = '') {
  const container = document.getElementById('act-links-container');
  const row = document.createElement('div');
  row.className = 'flex gap-2 items-center act-link-row';
  row.innerHTML = `
    <input type="text" placeholder="Nhãn (VD: Google Maps)" value="${escapeHtml(label)}"
      class="w-1/3 bg-sumi border border-borderDark rounded-lg px-3 py-2 text-xs text-washi focus:outline-none focus:border-gold link-label" />
    <input type="url" placeholder="https://..." value="${escapeHtml(url)}"
      class="flex-1 bg-sumi border border-borderDark rounded-lg px-3 py-2 text-xs text-washi focus:outline-none focus:border-gold link-url" />
    <button type="button" onclick="this.parentElement.remove()" class="p-2 text-ash hover:text-red-400">
      <i data-lucide="x" class="w-4 h-4"></i>
    </button>
  `;
  container.appendChild(row);
  lucide.createIcons();
}

function renderSelectedActVaults() {
  const wrap = document.getElementById('act-selected-vaults');
  if (!wrap) return;
  if (!tempActVaultIds.length) {
    wrap.innerHTML = '';
    return;
  }
  wrap.innerHTML = tempActVaultIds.map(id => {
    const v = (appData.vault || []).find(x => x.id === id);
    if (!v) return '';
    return `
      <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-gold/15 border border-gold/40 text-gold text-[11px]">
        <span class="max-w-[200px] truncate">${escapeHtml(v.title)}</span>
        <button type="button" onclick="removeActVaultId('${id}')" class="hover:text-red-400">✕</button>
      </span>
    `;
  }).join('');
}

function removeActVaultId(id) {
  tempActVaultIds = tempActVaultIds.filter(x => x !== id);
  renderSelectedActVaults();
}

function attachFromVaultPicker(vaultId) {
  if (!vaultId) return;
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item) return;
  if (!tempActVaultIds.includes(vaultId)) {
    tempActVaultIds.push(vaultId);
    renderSelectedActVaults();
  }
  const picker = document.getElementById('act-vault-picker');
  if (picker) picker.value = '';
  if (!document.getElementById('act-title').value) {
    document.getElementById('act-title').value = item.title;
  }
  const verifiedMap = resolveVaultMapTarget(item);
  if (verifiedMap && tempActVaultIds.length === 1 && !document.getElementById('act-map-url').value) {
    document.getElementById('act-map-url').value = verifiedMap;
  }
  if (tempModalImages.act.length === 0 && item.images && item.images.length && tempActVaultIds.length === 1) {
    tempModalImages.act = Array.from(new Set([...tempModalImages.act, ...item.images]));
    renderModalImagePreviews('act');
  }
  showToast(`Đã gắn: ${item.title} (${tempActVaultIds.length} điểm)`);
}

function saveActivity(e) {
  e.preventDefault();
  const day = appData.days[appData.selectedDayIndex];
  if (!day) return;

  const id = document.getElementById('act-id').value;
  const links = Array.from(document.querySelectorAll('#act-links-container .act-link-row')).map(row => ({
    label: row.querySelector('.link-label').value.trim(),
    url: row.querySelector('.link-url').value.trim()
  })).filter(l => l.url);

  const payload = {
    id: id || 'act-' + Date.now(),
    slot: document.getElementById('act-slot').value,
    time: document.getElementById('act-time').value.trim(),
    cost: Number(document.getElementById('act-cost').value || 0),
    title: document.getElementById('act-title').value.trim(),
    mapUrl: document.getElementById('act-map-url').value.trim(),
    tags: parseTags(document.getElementById('act-tags').value),
    notes: document.getElementById('act-notes').value.trim(),
    links,
    images: [...tempModalImages.act],
    vaultIds: [...tempActVaultIds],
    ...(tempActVaultIds.length === 1 ? { vaultId: tempActVaultIds[0] } : {})
  };

  if (!day.activities) day.activities = [];
  if (id) {
    const idx = day.activities.findIndex(a => a.id === id);
    if (idx !== -1) day.activities[idx] = payload;
  } else {
    day.activities.push(payload);
  }

  saveData();
  closeActivityModal();
  renderItinerary();
}

function deleteActivity(actId) {
  const day = appData.days[appData.selectedDayIndex];
  if (!day) return;
  openConfirmModal('Xóa hoạt động?', 'Bạn có chắc muốn xóa hoạt động này khỏi lịch trình?', () => {
    day.activities = (day.activities || []).filter(a => a.id !== actId);
    saveData();
    renderItinerary();
  });
}

// ==================== VAULT (SAVED LINKS & PLACES) ====================
function detectPlatform(url) {
  if (!url) return 'Web';
  const u = url.toLowerCase();
  if (isGoogleMapsUrl(u)) return 'Google Maps';
  if (u.includes('tiktok.com')) return 'TikTok';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  if (u.includes('instagram.com')) return 'Instagram';
  if (u.includes('tabelog.com')) return 'Web';
  return 'Web';
}

function getVaultReviewLinks(item) {
  if (!item) return [];
  if (Array.isArray(item.reviewLinks) && item.reviewLinks.length > 0) {
    return item.reviewLinks
      .filter(l => l && l.url && String(l.url).trim())
      .map(l => ({
        url: String(l.url).trim(),
        label: l.label ? String(l.label).trim() : '',
        platform: l.platform || detectPlatform(l.url)
      }));
  }
  if (item.url && !isGoogleMapsUrl(item.url)) {
    return [{ url: item.url, label: '', platform: item.platform || detectPlatform(item.url) }];
  }
  return [];
}

function getReviewBadgeIcon(platform) {
  if (platform === 'YouTube') return 'youtube';
  if (platform === 'TikTok') return 'video';
  if (platform === 'Instagram') return 'instagram';
  return 'external-link';
}

function addVaultReviewLinkRow(linkData = { url: '', label: '' }) {
  const list = document.getElementById('vault-review-links-list');
  if (!list) return;
  const row = document.createElement('div');
  row.className = 'vault-review-row flex flex-col sm:flex-row gap-2 items-stretch sm:items-center';
  row.innerHTML = `
    <input type="url" class="vault-review-url flex-1 bg-charcoal border border-borderDark rounded-lg px-3 py-2 text-xs text-washi focus:outline-none focus:border-gold"
      placeholder="https://youtube.com/... | tiktok.com/... | instagram.com/..." value="${escapeHtml(linkData.url || '')}" />
    <div class="flex gap-2 items-center">
      <input type="text" class="vault-review-label w-32 sm:w-28 bg-charcoal border border-borderDark rounded-lg px-2.5 py-2 text-xs text-gold focus:outline-none focus:border-gold"
        placeholder="Nhãn (tuỳ chọn)" value="${escapeHtml(linkData.label || '')}" />
      <button type="button" onclick="this.closest('.vault-review-row').remove()" title="Xóa link này"
        class="p-2 rounded-lg bg-panel border border-borderDark text-ash hover:text-red-400 hover:border-red-500/40 shrink-0">
        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
      </button>
    </div>
  `;
  list.appendChild(row);
  if (window.lucide) lucide.createIcons();
}

function renderVaultReviewLinksInputs(links) {
  const list = document.getElementById('vault-review-links-list');
  if (!list) return;
  list.innerHTML = '';
  const initial = (links && links.length > 0) ? links : [{ url: '', label: '' }];
  initial.forEach(l => addVaultReviewLinkRow(l));
}

function collectVaultReviewLinksInputs() {
  const rows = document.querySelectorAll('#vault-review-links-list .vault-review-row');
  const out = [];
  rows.forEach(row => {
    const url = (row.querySelector('.vault-review-url')?.value || '').trim();
    const label = (row.querySelector('.vault-review-label')?.value || '').trim();
    if (url) {
      out.push({ url, label, platform: detectPlatform(url) });
    }
  });
  return out;
}

function autoDetectPlatformPreview(url) {
  const el = document.getElementById('platform-preview');
  if (!el) return;
  const p = detectPlatform(url);
  el.innerHTML = `<i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> <span>Nguồn nhận diện: <strong>${p}</strong></span>`;
  lucide.createIcons();
}

const CITY_PRESETS_BY_REGION = {
  Tokyo: ['Ginza', 'Shibuya', 'Omotesando', 'Harajuku', 'Shinjuku', 'Asakusa', 'Akihabara', 'Shibamata', 'Tsukiji', 'Yanaka', 'Nihonbashi', 'Ueno', 'Kawagoe'],
  Hokkaido: ['Sapporo', 'Susukino', 'Otaru', 'Akanko', 'Asahikawa', 'Furano', 'Noboribetsu', 'New Chitose (CTS)'],
  Tohoku: ['Sendai', 'Matsushima', 'Tendo Onsen', 'Ginzan Onsen', 'Nyuto Onsenkyo'],
  'Khác': []
};

function onVaultRegionFilterChange() {
  const citySelect = document.getElementById('vault-filter-city');
  if (citySelect) citySelect.value = 'ALL';
  renderVault();
}

function populateVaultCityFilter(regionFilter) {
  const citySelect = document.getElementById('vault-filter-city');
  if (!citySelect) return;
  const current = citySelect.value || 'ALL';
  const citiesSet = new Set();
  (appData.vault || []).forEach(v => {
    if (regionFilter !== 'ALL' && v.region !== regionFilter) return;
    if (v.city && String(v.city).trim()) citiesSet.add(String(v.city).trim());
  });
  const sorted = Array.from(citiesSet).sort((a, b) => a.localeCompare(b, 'vi'));
  citySelect.innerHTML = `<option value="ALL">${regionFilter === 'ALL' ? 'Tất cả TP/Quận' : `Tất cả ở ${escapeHtml(regionFilter)}`}</option>` +
    sorted.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  if (sorted.includes(current)) {
    citySelect.value = current;
  } else {
    citySelect.value = 'ALL';
  }
}

function updateVaultCitySuggestions() {
  const dl = document.getElementById('vault-city-suggestions');
  const reg = document.getElementById('vault-region')?.value || 'Tokyo';
  if (!dl) return;
  const set = new Set(CITY_PRESETS_BY_REGION[reg] || []);
  (appData.vault || []).forEach(v => {
    if (v.region === reg && v.city && String(v.city).trim()) set.add(String(v.city).trim());
  });
  dl.innerHTML = Array.from(set).sort((a, b) => a.localeCompare(b, 'vi')).map(c => `<option value="${escapeHtml(c)}"></option>`).join('');
}

function renderVault() {
  const search = (document.getElementById('vault-search').value || '').toLowerCase();
  const regionFilter = document.getElementById('vault-filter-region').value;
  populateVaultCityFilter(regionFilter);
  const cityFilter = document.getElementById('vault-filter-city')?.value || 'ALL';
  const platformFilter = document.getElementById('vault-filter-platform').value;

  const allTags = new Set();
  (appData.vault || []).forEach(v => (v.tags || []).forEach(t => allTags.add(t)));

  const tagContainer = document.getElementById('vault-tag-filters');
  const tagsList = ['ALL', ...Array.from(allTags)];
  tagContainer.innerHTML = tagsList.map(t => {
    const active = activeVaultTag === t;
    return `
      <button onclick="setVaultTagFilter('${escapeHtml(t)}')"
        class="text-xs px-2.5 py-1 rounded-lg border transition-colors ${
          active
            ? 'bg-velvet border-gold text-washi font-medium'
            : 'bg-sumi border-borderDark text-ash hover:text-washi'
        }">
        ${t === 'ALL' ? 'Tất cả' : escapeHtml(t)}
      </button>
    `;
  }).join('');

  const filtered = (appData.vault || []).filter(item => {
    if (regionFilter !== 'ALL' && item.region !== regionFilter) return false;
    if (cityFilter !== 'ALL' && (item.city || '').trim() !== cityFilter) return false;
    if (platformFilter !== 'ALL' && item.platform !== platformFilter) return false;
    if (activeVaultTag !== 'ALL' && !(item.tags || []).includes(activeVaultTag)) return false;
    if (search) {
      const hay = `${item.title} ${item.city || ''} ${item.notes || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const grid = document.getElementById('vault-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-panel border border-dashed border-borderDark rounded-2xl p-10 text-center space-y-2">
        <p class="text-sm text-ash">Không tìm thấy địa điểm hoặc link nào phù hợp bộ lọc.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(item => {
    const images = item.images || [];
    const subItems = item.subItems || [];
    const hasSubItems = subItems.length > 0;
    const hasVerifiedMap = Boolean(resolveVaultMapTarget(item));
    const reviewLinks = getVaultReviewLinks(item);
    const reviewLinksHtml = reviewLinks.length > 0
      ? `<div class="flex flex-wrap gap-1.5 pt-1">
          ${reviewLinks.map((rl, idx) => {
            const label = rl.label || (rl.platform !== 'Web' ? rl.platform : `Review ${idx + 1}`);
            return `<a href="${escapeHtml(rl.url)}" target="_blank" rel="noopener noreferrer"
              class="text-[11px] px-2.5 py-1 rounded-lg bg-sumi hover:bg-charcoal border border-borderDark hover:border-gold/50 text-gold flex items-center gap-1 font-medium transition-colors">
              <i data-lucide="${getReviewBadgeIcon(rl.platform)}" class="w-3 h-3 shrink-0"></i>
              <span class="truncate max-w-[140px]">${escapeHtml(label)}</span>
            </a>`;
          }).join('')}
        </div>`
      : '';
    const coverHtml = images.length > 0
      ? `<div class="relative h-40 w-full overflow-hidden rounded-xl border border-borderDark bg-sumi cursor-pointer group" onclick="${hasSubItems ? `openVaultDetailModal('${item.id}')` : `openLightbox('vault', '${item.id}', 0)`}">
          <img src="${escapeHtml(images[0])}" alt="${escapeHtml(item.title)}" onerror="this.src='https://placehold.co/600x400/1E1D1B/D4AF37?text=Nhat+Ban'"
            class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
          ${hasSubItems
            ? `<span class="absolute bottom-2 left-2 px-2.5 py-1 rounded-md bg-velvet/95 border border-gold/50 text-washi text-[11px] font-semibold flex items-center gap-1 shadow"><i data-lucide="list" class="w-3 h-3 text-gold"></i> ${subItems.length} món đặc sản</span>`
            : (images.length > 1 ? `<span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-washi text-[11px]">+${images.length - 1} ảnh</span>` : '')}
         </div>`
      : '';

    const navBtnHtml = hasVerifiedMap
      ? `<button type="button" onclick="navigateToVaultItem('${item.id}')" title="Dẫn đường tới tọa độ/link Google Maps đã xác thực"
          class="text-xs text-washi hover:text-gold flex items-center gap-1 font-medium">
          <i data-lucide="navigation" class="w-3.5 h-3.5 text-gold"></i> Dẫn đường
        </button>`
      : `<button type="button" onclick="navigateToVaultItem('${item.id}')" title="Chưa gắn link Google Maps — bấm để bổ sung tránh đi nhầm"
          class="text-xs text-amber-300 hover:text-gold flex items-center gap-1 font-medium">
          <i data-lucide="map-pin-off" class="w-3.5 h-3.5 text-amber-400"></i> Gắn Maps
        </button>`;

    return `
      <div class="bg-panel border border-borderDark hover:border-gold/40 rounded-2xl p-4 flex flex-col justify-between space-y-3 transition-all ${hasSubItems ? 'cursor-pointer' : ''}"
        ${hasSubItems ? `onclick="if(!event.target.closest('button, a')) openVaultDetailModal('${item.id}')"` : ''}>
        <div class="space-y-2.5">
          ${coverHtml}
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <span class="px-2 py-0.5 rounded-md bg-gold/15 text-gold font-semibold">${escapeHtml(item.platform || 'Web')}</span>
            <span class="px-2 py-0.5 rounded-md bg-sumi border border-borderDark text-ash">${escapeHtml(item.region || 'Khác')}${item.city ? ` • <span class="text-gold">${escapeHtml(item.city)}</span>` : ''}</span>
          </div>
          <h3 class="font-serif text-lg font-bold text-washi leading-snug ${hasSubItems ? 'hover:text-gold transition-colors' : ''}">${escapeHtml(item.title)}</h3>
          ${item.notes ? `<p class="text-xs text-ash leading-relaxed whitespace-pre-line break-words">${escapeHtml(item.notes)}</p>` : ''}
          ${hasSubItems ? `
            <button type="button" onclick="openVaultDetailModal('${item.id}')"
              class="w-full py-2 px-3 rounded-xl bg-sumi hover:bg-charcoal border border-gold/40 text-gold text-xs font-medium flex items-center justify-center gap-1.5 transition-colors">
              <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
              <span>Xem chi tiết danh sách ${subItems.length} món & hình ảnh</span>
            </button>
          ` : ''}
          <div class="flex flex-wrap gap-1.5">
            ${(item.tags || []).map(t => `<span class="text-[11px] px-2 py-0.5 rounded bg-sumi border border-borderDark text-gold">${escapeHtml(t)}</span>`).join('')}
          </div>
          ${reviewLinksHtml}
        </div>

        <div class="pt-3 border-t border-borderDark flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            ${navBtnHtml}
            ${reviewLinks.length === 0 && item.url ? `
              <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer"
                class="text-xs text-gold hover:underline flex items-center gap-1 font-medium">
                <i data-lucide="external-link" class="w-3.5 h-3.5"></i> Mở Link
              </a>
            ` : ''}
          </div>
          <div class="flex items-center gap-1.5">
            <button onclick="openPushModal('${item.id}')"
              class="px-2.5 py-1.5 rounded-lg bg-velvet hover:bg-velvetHover text-washi text-xs font-medium flex items-center gap-1">
              <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i> Đưa vào Lịch
            </button>
            <button onclick="openVaultModal('${item.id}')" title="Sửa" class="p-1.5 rounded-lg bg-sumi text-ash hover:text-gold">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            </button>
            <button onclick="deleteVaultItem('${item.id}')" title="Xóa" class="p-1.5 rounded-lg bg-sumi text-ash hover:text-red-400">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  lucide.createIcons();
}

function openVaultDetailModal(vaultId) {
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item) return;

  document.getElementById('vdetail-platform').textContent = item.platform || 'Web';
  document.getElementById('vdetail-region').textContent = item.region || 'Khác';
  document.getElementById('vdetail-title').textContent = item.title;
  document.getElementById('vdetail-notes').textContent = item.notes || '';
  document.getElementById('vdetail-tags').innerHTML = (item.tags || [])
    .map(t => `<span class="text-xs px-2.5 py-0.5 rounded-md bg-sumi border border-borderDark text-gold">${escapeHtml(t)}</span>`)
    .join('');

  // Render full photo gallery for item.images[] (clickable to open fullscreen Lightbox!)
  const galleryEl = document.getElementById('vdetail-gallery');
  if (galleryEl) {
    const imgs = item.images || [];
    if (imgs.length === 1) {
      galleryEl.className = 'w-full';
      galleryEl.innerHTML = `
        <div class="relative rounded-2xl overflow-hidden border border-borderDark bg-sumi cursor-zoom-in group"
          onclick="openLightbox('vault', '${item.id}', 0)">
          <img src="${escapeHtml(imgs[0])}" alt="${escapeHtml(item.title)}"
            onerror="this.src='https://placehold.co/800x500/1E1D1B/D4AF37?text=Japan+2027'"
            class="w-full max-h-[380px] object-contain mx-auto bg-charcoal" />
          <span class="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-washi text-[11px] font-medium flex items-center gap-1">
            <i data-lucide="maximize-2" class="w-3 h-3 text-gold"></i> Phóng to
          </span>
        </div>`;
    } else if (imgs.length >= 2) {
      galleryEl.className = 'grid grid-cols-1 sm:grid-cols-2 gap-2.5';
      galleryEl.innerHTML = imgs.map((src, i) => `
        <div class="relative rounded-xl overflow-hidden border border-borderDark bg-charcoal aspect-[4/3] cursor-zoom-in group"
          onclick="openLightbox('vault', '${item.id}', ${i})">
          <img src="${escapeHtml(src)}" alt="${escapeHtml(item.title)} ${i + 1}"
            onerror="this.src='https://placehold.co/600x450/1E1D1B/D4AF37?text=Japan+2027'"
            class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
          <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/75 text-washi text-[10px]">${i + 1}/${imgs.length}</span>
        </div>`).join('');
    } else {
      galleryEl.className = 'hidden';
      galleryEl.innerHTML = '';
    }
  }

  // Render review / official / booking links inside detail modal
  const reviewWrap = document.getElementById('vdetail-review-links');
  if (reviewWrap) {
    const rLinks = typeof getVaultReviewLinks === 'function' ? getVaultReviewLinks(item) : (item.reviewLinks || []);
    if (rLinks.length > 0) {
      reviewWrap.className = 'flex flex-wrap gap-2';
      reviewWrap.innerHTML = rLinks.map(l => `
        <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sumi hover:bg-charcoal border border-gold/40 text-gold text-xs font-medium transition-colors">
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i> ${escapeHtml(l.label || 'Xem thêm')}
        </a>`).join('');
    } else {
      reviewWrap.className = 'hidden';
      reviewWrap.innerHTML = '';
    }
  }

  const subItems = item.subItems || [];
  document.getElementById('vdetail-subitems').innerHTML = subItems.map((sub, subIdx) => `
    <div class="bg-sumi/80 border border-borderDark rounded-xl p-3.5 flex flex-col sm:flex-row gap-3.5 items-start">
      <div class="w-full sm:w-36 shrink-0 space-y-1.5">
        ${sub.image ? `
          <div class="relative group rounded-lg overflow-hidden border border-borderDark">
            <img src="${escapeHtml(sub.image)}" alt="${escapeHtml(sub.name)}"
              onerror="this.src='https://placehold.co/400x300/1E1D1B/D4AF37?text=Dac+San'"
              class="w-full h-32 sm:h-24 object-cover" />
            <button type="button" onclick="removeSubItemImage('${item.id}', ${subIdx})" title="Xóa ảnh"
              class="absolute top-1 right-1 p-1 rounded-full bg-black/80 text-washi hover:bg-red-600 opacity-90">
              <i data-lucide="x" class="w-3 h-3"></i>
            </button>
          </div>
        ` : `
          <div class="w-full h-24 rounded-lg border border-dashed border-borderDark bg-charcoal/60 flex flex-col items-center justify-center text-ash/60 text-[11px] gap-1">
            <i data-lucide="image" class="w-4 h-4 text-gold/70"></i>
            <span>Chưa có ảnh</span>
          </div>
        `}
        <div class="grid grid-cols-2 gap-1">
          <label class="cursor-pointer py-1 px-1.5 rounded bg-panel hover:bg-charcoal border border-borderDark hover:border-gold/50 text-[10px] text-washi flex items-center justify-center gap-1 transition-colors" title="Chọn file ảnh từ máy">
            <i data-lucide="upload" class="w-3 h-3 text-gold"></i>
            <span>Chọn ảnh</span>
            <input type="file" accept="image/*" onchange="uploadSubItemImage(event, '${item.id}', ${subIdx})" class="hidden" />
          </label>
          <button type="button" onclick="pasteSubItemImage('${item.id}', ${subIdx})" title="Dán ảnh vừa chụp màn hình (Clipboard)"
            class="py-1 px-1.5 rounded bg-panel hover:bg-charcoal border border-borderDark hover:border-gold/50 text-[10px] text-gold flex items-center justify-center gap-1 transition-colors">
            <i data-lucide="clipboard-paste" class="w-3 h-3"></i>
            <span>Dán ảnh</span>
          </button>
        </div>
      </div>
      <div class="space-y-1.5 flex-1 min-w-0">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 class="font-semibold text-sm sm:text-base text-washi">${escapeHtml(sub.name)}</h4>
            ${sub.japaneseName ? `<p class="text-[11px] text-ash/80">${escapeHtml(sub.japaneseName)}</p>` : ''}
          </div>
          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            ${sub.priceJpy ? `<span class="text-[11px] px-2 py-0.5 rounded bg-gold/15 border border-gold/40 text-gold font-semibold">¥${Number(sub.priceJpy).toLocaleString('en-US')}</span>` : ''}
            ${sub.badge ? `<span class="text-[11px] px-2 py-0.5 rounded bg-velvet/50 border border-gold/30 text-gold">${escapeHtml(sub.badge)}</span>` : ''}
          </div>
        </div>
        ${(sub.brand || sub.area) ? `
          <div class="flex flex-wrap items-center gap-2 text-[11px] text-gold/90">
            ${sub.brand ? `<span class="font-medium">🏪 ${escapeHtml(sub.brand)}</span>` : ''}
            ${sub.area ? `<span class="text-ash">• 📍 ${escapeHtml(sub.area)}</span>` : ''}
          </div>
        ` : ''}
        <p class="text-xs text-ash leading-relaxed">${escapeHtml(sub.desc || '')}</p>
        ${(sub.mapUrl || sub.sourceUrl) ? `
          <div class="pt-1 flex flex-wrap items-center gap-3">
            ${sub.mapUrl ? `
              <a href="${escapeHtml(sub.mapUrl)}" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-velvet/40 hover:bg-velvet border border-gold/40 text-washi font-medium transition-colors">
                <i data-lucide="navigation" class="w-3 h-3 text-gold"></i> Chỉ đường (Google Maps)
              </a>
            ` : ''}
            ${sub.sourceUrl && /youtube\.com|youtu\.be|tiktok\.com|instagram\.com/i.test(sub.sourceUrl) ? `
              <a href="${escapeHtml(sub.sourceUrl)}" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-[11px] text-gold hover:underline">
                <i data-lucide="play-circle" class="w-3.5 h-3.5"></i> Xem video
              </a>
            ` : ''}
          </div>
        ` : ''}
      </div>
    </div>
  `).join('');

  document.getElementById('vdetail-link').href = item.url || '#';
  document.getElementById('vdetail-nav-btn').onclick = () => {
    closeVaultDetailModal();
    navigateToVaultItem(item.id);
  };
  document.getElementById('vdetail-push-btn').onclick = () => {
    closeVaultDetailModal();
    openPushModal(item.id);
  };

  document.getElementById('vault-detail-modal').classList.remove('hidden');
  lucide.createIcons();
}

async function uploadSubItemImage(event, vaultId, subIdx) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const compressed = await compressImageFile(file, 700, 0.75);
    setSubItemImage(vaultId, subIdx, compressed);
  } catch (err) {
    showToast('Không thể đọc file ảnh này.');
  }
  event.target.value = '';
}

async function pasteSubItemImage(vaultId, subIdx) {
  try {
    if (!navigator.clipboard || !navigator.clipboard.read) {
      showToast('Trình duyệt không hỗ trợ đọc ảnh clipboard, hãy dùng nút Chọn ảnh.');
      return;
    }
    const clipboardItems = await navigator.clipboard.read();
    for (const clipItem of clipboardItems) {
      const imageType = clipItem.types.find(t => t.startsWith('image/'));
      if (imageType) {
        const blob = await clipItem.getType(imageType);
        const compressed = await compressImageFile(blob, 700, 0.75);
        setSubItemImage(vaultId, subIdx, compressed);
        return;
      }
    }
    showToast('Chưa có ảnh trong bộ nhớ tạm! Hãy chụp màn hình (Win+Shift+S) trước.');
  } catch (err) {
    showToast('Cần cấp quyền dán ảnh hoặc dùng nút Chọn ảnh bên cạnh.');
  }
}

function setSubItemImage(vaultId, subIdx, dataUrl) {
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item || !item.subItems || !item.subItems[subIdx]) return;
  item.subItems[subIdx].image = dataUrl;
  if (!item.images || item.images.length === 0 || item.images[0].includes('unsplash.com')) {
    item.images = [dataUrl];
  }
  saveData();
  openVaultDetailModal(vaultId);
  renderVault();
  showToast('Đã gắn ảnh cho món!');
}

function removeSubItemImage(vaultId, subIdx) {
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item || !item.subItems || !item.subItems[subIdx]) return;
  item.subItems[subIdx].image = '';
  saveData();
  openVaultDetailModal(vaultId);
  showToast('Đã xóa ảnh của món');
}

function closeVaultDetailModal() {
  document.getElementById('vault-detail-modal').classList.add('hidden');
}

// ==================== SMART IMPORT (TEXT+IMAGES / GEMINI JSON CODE / FILE) ====================
let tempImportImages = [];

function openSmartImportModal(defaultTab = 'text') {
  tempImportImages = [];
  document.getElementById('imp-text-title').value = '';
  document.getElementById('imp-text-url').value = '';
  document.getElementById('imp-text-body').value = '';
  document.getElementById('imp-json-code').value = '';
  renderImportImagesPreview();
  switchImportTab(defaultTab);
  document.getElementById('smart-import-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closeSmartImportModal() {
  document.getElementById('smart-import-modal').classList.add('hidden');
}

// ==================== AI VIDEO / LINK ANALYZER ====================
let lastAiParsedResult = null;

function openAiAnalyzeModal() {
  const savedKey = localStorage.getItem('japan_2027_gemini_key') || '';
  document.getElementById('ai-api-key').value = savedKey;
  document.getElementById('ai-result-container').classList.add('hidden');
  const statusBox = document.getElementById('ai-status-box');
  if (statusBox) statusBox.classList.add('hidden');
  lastAiParsedResult = null;
  document.getElementById('ai-analyze-modal').classList.remove('hidden');
  lucide.createIcons();
}

function setAiStatus(type, message) {
  const box = document.getElementById('ai-status-box');
  if (!box) return;
  box.classList.remove('hidden', 'bg-red-950/60', 'border-red-500/50', 'text-red-200', 'bg-amber-950/60', 'border-amber-500/50', 'text-amber-200', 'bg-emerald-950/60', 'border-emerald-500/50', 'text-emerald-200');
  if (type === 'error') {
    box.classList.add('bg-red-950/60', 'border-red-500/50', 'text-red-200');
  } else if (type === 'loading') {
    box.classList.add('bg-amber-950/60', 'border-amber-500/50', 'text-amber-200');
  } else {
    box.classList.add('bg-emerald-950/60', 'border-emerald-500/50', 'text-emerald-200');
  }
  box.textContent = message;
}

function closeAiAnalyzeModal() {
  document.getElementById('ai-analyze-modal').classList.add('hidden');
}

function extractYoutubeThumbnail(url) {
  if (!url) return '';
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : '';
}

async function fetchTikTokMeta(videoUrl) {
  try {
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`;
    const resp = await fetch(oembedUrl);
    if (resp.ok) {
      const d = await resp.json();
      if (d && (d.title || d.thumbnail_url)) {
        return {
          title: d.title || '',
          author: d.author_name || '',
          thumbnail: d.thumbnail_url || ''
        };
      }
    }
  } catch (e) {}

  try {
    const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`)}`;
    const resp = await fetch(proxyUrl);
    if (resp.ok) {
      const d = await resp.json();
      if (d && (d.title || d.thumbnail_url)) {
        return {
          title: d.title || '',
          author: d.author_name || '',
          thumbnail: d.thumbnail_url || ''
        };
      }
    }
  } catch (e) {}

  return null;
}

async function callGeminiAnalyzeApi(apiKey, prompt) {
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastError = null;

  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    let resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }]
      })
    });
    let data = await resp.json();
    if (!resp.ok) {
      resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });
      data = await resp.json();
    }
    if (resp.ok) return data;
    lastError = new Error(data?.error?.message || `Lỗi API (${resp.status})`);
  }
  throw lastError || new Error('Không gọi được Gemini API');
}

async function runAiVideoAnalysis() {
  const apiKey = (document.getElementById('ai-api-key').value || '').trim();
  const videoUrl = (document.getElementById('ai-video-url').value || '').trim();
  const hint = (document.getElementById('ai-video-hint').value || '').trim();

  if (!apiKey) {
    showToast('Vui lòng dán Gemini API Key (bấm "Lấy Key miễn phí")!');
    document.getElementById('ai-api-key').focus();
    return;
  }
  if (!videoUrl) {
    showToast('Vui lòng dán link YouTube hoặc TikTok!');
    return;
  }

  localStorage.setItem('japan_2027_gemini_key', apiKey);
  const btn = document.getElementById('btn-run-ai-analyze');
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i><span>Đang đọc dữ liệu video & phân tích...</span>`;
  document.getElementById('ai-result-container').classList.add('hidden');
  lucide.createIcons();

  try {
    let fetchedMetaText = '';
    let autoThumb = extractYoutubeThumbnail(videoUrl);

    if (videoUrl.toLowerCase().includes('tiktok.com')) {
      setAiStatus('loading', 'Đang tự động đọc caption & ảnh bìa từ TikTok...');
      const ttMeta = await fetchTikTokMeta(videoUrl);
      if (ttMeta && (ttMeta.title || ttMeta.author)) {
        if (ttMeta.thumbnail) autoThumb = ttMeta.thumbnail;
        fetchedMetaText = `\n[Dữ liệu thật lấy được từ TikTok]\n- Kênh: ${ttMeta.author}\n- Caption/Tiêu đề: ${ttMeta.title}`;
        setAiStatus('loading', 'Đã đọc được caption TikTok! Đang gửi cho Gemini phân tích & đối chiếu...');
      } else if (!hint) {
        setAiStatus('error', '⚠️ Không đọc được nội dung thật từ link TikTok này (TikTok đang chặn truy cập từ trình duyệt). Để TUYỆT ĐỐI không bịa thông tin, app đã dừng phân tích. Bạn vui lòng mở video TikTok, copy caption/mô tả (hoặc gõ tên quán) dán vào ô "Ghi chú thêm" rồi bấm lại!');
        return;
      } else {
        setAiStatus('loading', 'Không đọc tự động được link TikTok, sẽ CHỈ phân tích dựa trên ghi chú bạn đã nhập...');
      }
    } else {
      setAiStatus('loading', 'Đang kết nối Gemini API để phân tích & xác thực địa điểm...');
    }

    const prompt = `Bạn là trợ lý du lịch trung thực tuyệt đối. CHỈ dựa trên dữ liệu thật được cung cấp bên dưới và kết quả Google Search xác thực (tuyệt đối KHÔNG tự bịa địa chỉ, tên quán, giá tiền hoặc nội dung không có nguồn). Nếu thông tin nào không xác thực được, hãy ghi rõ "Chưa có thông tin xác thực".
URL: ${videoUrl}
Ghi chú của người dùng: ${hint || 'Không có'}${fetchedMetaText}

Hãy trả về DUY NHẤT một đối tượng JSON hợp lệ (không bọc markdown, không giải thích ngoài JSON) theo đúng cấu trúc sau:
{
  "title": "Tiêu đề ngắn gọn tiếng Việt dựa trên dữ liệu thật",
  "region": "Tokyo" hoặc "Tohoku" hoặc "Hokkaido" hoặc "Khác",
  "tags": ["#ẨmThực", "#Shopping"],
  "verifiedMapQuery": "Tên quán chính xác bằng tiếng Anh/Nhật kèm quận/thành phố nếu đã xác thực chắc chắn 100%, hoặc chuỗi rỗng '' nếu chưa xác định chắc chắn",
  "summary": "Tóm tắt nội dung chính dựa strictly trên dữ liệu thật",
  "addressNotes": "Địa chỉ chính thức nếu đã xác thực, nếu không ghi 'Chưa có thông tin xác thực'",
  "otherNotes": "Ghi chú khác nếu có trong dữ liệu, nếu không ghi 'Chưa có thông tin'",
  "imageHint": "Mô tả hình ảnh nếu được nhắc tới, nếu không ghi 'Chưa có thông tin'",
  "subItems": []
}`;

    const data = await callGeminiAnalyzeApi(apiKey, prompt);

    const rawText = (data?.candidates?.[0]?.content?.parts || [])
      .map(p => p.text || '')
      .join('\n');
    const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const jsonStart = cleaned.indexOf('{');
    const jsonEnd = cleaned.lastIndexOf('}');
    if (jsonStart === -1 || jsonEnd === -1) {
      throw new Error('AI không trả về đúng định dạng JSON. Hãy thêm vài chữ mô tả vào ô "Ghi chú thêm" (VD: tên quán / khu vực) rồi bấm thử lại!');
    }

    const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));

    const formattedNotes = [
      parsed.summary ? `📌 Tóm tắt clip:\n${parsed.summary}` : '',
      parsed.addressNotes ? `📍 Địa chỉ:\n${parsed.addressNotes}` : '',
      parsed.otherNotes ? `📝 Ghi chú khác:\n${parsed.otherNotes}` : '',
      parsed.imageHint ? `🖼️ Hình gợi nhớ:\n${parsed.imageHint}` : ''
    ].filter(Boolean).join('\n\n') || (parsed.notes || '');

    const cleanMapQuery = (parsed.verifiedMapQuery || '').trim();
    const computedMapUrl = cleanMapQuery
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanMapQuery)}`
      : (isGoogleMapsUrl(videoUrl) ? videoUrl : '');

    lastAiParsedResult = {
      id: 'v-ai-' + Date.now(),
      title: parsed.title || 'Địa điểm từ video AI phân tích',
      region: ['Tokyo', 'Tohoku', 'Hokkaido', 'Khác'].includes(parsed.region) ? parsed.region : 'Khác',
      url: videoUrl,
      mapUrl: computedMapUrl,
      platform: detectPlatform(videoUrl),
      tags: Array.isArray(parsed.tags) && parsed.tags.length ? parsed.tags : ['#ẨmThực'],
      notes: formattedNotes,
      images: autoThumb ? [autoThumb] : [],
      subItems: Array.isArray(parsed.subItems) ? parsed.subItems : []
    };

    const preview = document.getElementById('ai-result-preview');
    preview.innerHTML = `
      ${autoThumb ? `<img src="${escapeHtml(autoThumb)}" class="w-full h-36 object-cover rounded-lg border border-borderDark mb-2" />` : `
        <div class="w-full p-2.5 rounded-lg bg-charcoal border border-dashed border-gold/40 text-gold text-[11px] flex items-center gap-2 mb-2">
          <i data-lucide="image" class="w-4 h-4 shrink-0"></i>
          <span><strong>Hình gợi nhớ:</strong> ${escapeHtml(parsed.imageHint || 'Chưa lấy được ảnh bìa tự động — bạn có thể thêm ảnh sau khi Import.')}</span>
        </div>
      `}
      <div class="flex flex-wrap items-center gap-2 text-[11px]">
        <span class="px-2 py-0.5 rounded bg-gold/20 text-gold font-semibold">${escapeHtml(lastAiParsedResult.platform)}</span>
        <span class="px-2 py-0.5 rounded bg-charcoal border border-borderDark text-ash">${escapeHtml(lastAiParsedResult.region)}</span>
        ${computedMapUrl
          ? `<span class="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300">📍 Đã xác thực vị trí Maps</span>`
          : `<span class="px-2 py-0.5 rounded bg-amber-950/80 border border-amber-500/40 text-amber-300">⚠️ Chưa gắn tọa độ Maps (tránh đoán mò)</span>`}
      </div>
      <h4 class="font-serif text-base font-bold text-washi">${escapeHtml(lastAiParsedResult.title)}</h4>
      <div class="space-y-2 text-xs leading-relaxed">
        ${parsed.summary ? `<div class="p-2.5 rounded-lg bg-charcoal/80 border border-borderDark/70"><span class="text-gold font-semibold">📌 Tóm tắt nội dung clip:</span><div class="text-ash mt-0.5 whitespace-pre-line">${escapeHtml(parsed.summary)}</div></div>` : ''}
        ${parsed.addressNotes ? `<div class="p-2.5 rounded-lg bg-charcoal/80 border border-borderDark/70"><span class="text-gold font-semibold">📍 Ghi chú địa chỉ:</span><div class="text-ash mt-0.5 whitespace-pre-line">${escapeHtml(parsed.addressNotes)}</div></div>` : ''}
        ${parsed.otherNotes ? `<div class="p-2.5 rounded-lg bg-charcoal/80 border border-borderDark/70"><span class="text-gold font-semibold">📝 Ghi chú khác:</span><div class="text-ash mt-0.5 whitespace-pre-line">${escapeHtml(parsed.otherNotes)}</div></div>` : ''}
      </div>
      ${lastAiParsedResult.subItems.length > 0 ? `
        <div class="pt-2 border-t border-borderDark/70 space-y-1.5">
          <div class="text-gold font-semibold">Đã bóc tách ${lastAiParsedResult.subItems.length} địa điểm / món:</div>
          ${lastAiParsedResult.subItems.map((s, i) => `
            <div class="p-2 rounded-lg bg-charcoal border border-borderDark/60">
              <div class="font-semibold text-washi">${i + 1}. ${escapeHtml(s.name)} ${s.area ? `<span class="text-ash font-normal">• ${escapeHtml(s.area)}</span>` : ''}</div>
              <div class="text-ash mt-0.5">${escapeHtml(s.desc || '')}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
    document.getElementById('ai-result-container').classList.remove('hidden');
    setAiStatus('success', 'Đã phân tích xong! Bạn kiểm tra thông tin bên dưới rồi bấm "Import Thẳng Vào Kho Link".');
    showToast('Phân tích xong! Kiểm tra rồi bấm Import.');
  } catch (err) {
    console.error(err);
    setAiStatus('error', 'Lỗi phân tích: ' + (err.message || 'Không xác định'));
    showToast('Lỗi: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalHtml;
    lucide.createIcons();
  }
}

function importAiResultToVault() {
  if (!lastAiParsedResult) return;
  if (!appData.vault) appData.vault = [];
  appData.vault.unshift(lastAiParsedResult);
  saveData();
  closeAiAnalyzeModal();
  switchTab('vault');
  renderVault();
  showToast(`Đã thêm "${lastAiParsedResult.title}" vào Kho Link!`);
}

function switchImportTab(tab) {
  ['text', 'code', 'file'].forEach(t => {
    const panel = document.getElementById(`imp-panel-${t}`);
    const btn = document.getElementById(`imp-tab-${t}`);
    if (panel) panel.classList.toggle('hidden', t !== tab);
    if (btn) {
      if (t === tab) {
        btn.classList.add('bg-velvet', 'text-washi');
        btn.classList.remove('text-ash');
      } else {
        btn.classList.remove('bg-velvet', 'text-washi');
        btn.classList.add('text-ash');
      }
    }
  });
  lucide.createIcons();
}

async function handleImportImagesUpload(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  for (const file of files) {
    try {
      const compressed = await compressImageFile(file, 720, 0.72);
      tempImportImages.push(compressed);
    } catch (err) {
      console.error('Lỗi nén ảnh import:', err);
    }
  }
  event.target.value = '';
  renderImportImagesPreview();
  showToast(`Đã tải lên ${files.length} ảnh`);
}

function removeImportImage(idx) {
  tempImportImages.splice(idx, 1);
  renderImportImagesPreview();
}

function renderImportImagesPreview() {
  const container = document.getElementById('imp-images-preview');
  container.innerHTML = tempImportImages.map((src, idx) => `
    <div class="relative aspect-square rounded-lg overflow-hidden border border-borderDark bg-charcoal">
      <img src="${escapeHtml(src)}" class="w-full h-full object-cover" />
      <span class="absolute bottom-1 left-1 px-1.5 py-0.2 rounded bg-black/80 text-[10px] text-gold font-bold">#${idx + 1}</span>
      <button type="button" onclick="removeImportImage(${idx})"
        class="absolute top-1 right-1 p-0.5 rounded-full bg-black/80 text-washi hover:bg-red-600">
        <i data-lucide="x" class="w-3 h-3"></i>
      </button>
    </div>
  `).join('');
  lucide.createIcons();
}

function parseTextBlocksToSubItems(rawText, images) {
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const items = [];
  let current = null;

  lines.forEach(line => {
    const numberedMatch = line.match(/^(?:\*+)?(\d+[\.\)\-:]|\•|\-)\s*(.+)$/);
    if (numberedMatch) {
      if (current) items.push(current);
      const content = numberedMatch[2].replace(/\*\*/g, '').trim();
      const splitIdx = content.search(/\s[-–—:]\s/);
      if (splitIdx > 0) {
        current = {
          name: content.slice(0, splitIdx).trim(),
          badge: '',
          desc: content.slice(splitIdx + 3).trim(),
          image: ''
        };
      } else {
        current = { name: content, badge: '', desc: '', image: '' };
      }
    } else if (current) {
      const cleanLine = line.replace(/\*\*/g, '');
      current.desc = current.desc ? `${current.desc}\n${cleanLine}` : cleanLine;
    }
  });
  if (current) items.push(current);

  items.forEach((it, idx) => {
    if (images[idx]) it.image = images[idx];
  });
  return items;
}

function executeTextImport() {
  const title = document.getElementById('imp-text-title').value.trim();
  const body = document.getElementById('imp-text-body').value.trim();
  if (!title || !body) {
    showToast('Vui lòng nhập Tên thẻ và Nội dung danh sách!');
    return;
  }

  const region = document.getElementById('imp-text-region').value;
  const url = document.getElementById('imp-text-url').value.trim();
  const tags = parseTags(document.getElementById('imp-text-tags').value);
  const subItems = parseTextBlocksToSubItems(body, tempImportImages);

  const newVaultItem = {
    id: 'v-' + Date.now(),
    title,
    region,
    url: url || '#',
    mapUrl: isGoogleMapsUrl(url) ? url : '',
    platform: detectPlatform(url),
    tags: tags.length ? tags : ['#Souvenir'],
    notes: subItems.length > 0
      ? `Gồm ${subItems.length} mục chi tiết được import. Bấm vào thẻ để xem đầy đủ hình ảnh & mô tả.`
      : body,
    images: [...tempImportImages],
    ...(subItems.length > 0 ? { subItems } : {})
  };

  if (!appData.vault) appData.vault = [];
  appData.vault.unshift(newVaultItem);
  saveData();
  closeSmartImportModal();
  switchTab('vault');
  renderVault();
  showToast(`Đã import "${title}" (${subItems.length || 1} mục)`);
}

function processParsedJsonPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Dữ liệu JSON không hợp lệ');
  }

  if (Array.isArray(parsed.days)) {
    appData = parsed;
    appData.selectedDayIndex = 0;
    saveData();
    renderItinerary();
    renderVault();
    renderChecklist();
    renderBudgetBreakdown();
    showToast('Đã import toàn bộ lịch trình!');
    return;
  }

  if (Array.isArray(parsed) && parsed.length > 0 && !parsed[0].title && (parsed[0].name || parsed[0].description)) {
    const firstUrl = (parsed[0].sourceUrl || parsed[0].url || '').split('&t=')[0] || '#';
    const isNewChitose = parsed.some(x => String(x.id || '').startsWith('cts-') || String(x.area || '').includes('Nội địa') || String(x.area || '').includes('Smile Road'));
    const hubTitle = isNewChitose
      ? `Sân Bay New Chitose (CTS) – ${parsed.length} Đặc Sản Giới Hạn`
      : `Danh Sách Địa Điểm / Món Ăn Import (${parsed.length} mục)`;

    const mappedSubItems = parsed.map((item, idx) => ({
      name: `${idx + 1}. ${item.name || item.title || 'Mục ' + (idx + 1)}`,
      japaneseName: item.japaneseName || '',
      brand: item.brand || '',
      area: item.area || '',
      priceJpy: item.priceJpy || null,
      badge: item.storage || item.category || '',
      desc: item.description || item.desc || item.notes || '',
      image: item.image || '',
      sourceUrl: item.sourceUrl || item.url || ''
    }));

    const hubCard = {
      id: isNewChitose ? 'v-cts-hub' : `v-imp-hub-${Date.now()}`,
      title: hubTitle,
      region: isNewChitose ? 'Hokkaido' : 'Khác',
      url: firstUrl,
      mapUrl: isNewChitose ? 'https://www.google.com/maps/search/?api=1&query=New+Chitose+Airport+Domestic+Terminal+Bibi+Chitose+Hokkaido' : (isGoogleMapsUrl(firstUrl) ? firstUrl : ''),
      platform: detectPlatform(firstUrl),
      tags: ['#Souvenir', '#ẨmThực', '#Shopping'],
      notes: `Tổng hợp ${parsed.length} món đặc sản & quà lưu niệm chi tiết (kèm giá Yên, vị trí tầng/shop, cách bảo quản và mốc thời gian video từng món). Bấm vào thẻ để xem đầy đủ.`,
      images: [
        'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=900&q=80'
      ],
      subItems: mappedSubItems
    };

    if (!appData.vault) appData.vault = [];
    const existingIdx = appData.vault.findIndex(v => v.id === hubCard.id);
    if (existingIdx !== -1) {
      appData.vault[existingIdx] = hubCard;
    } else {
      appData.vault.unshift(hubCard);
    }

    saveData();
    switchTab('vault');
    renderVault();
    showToast(`Đã gom ${parsed.length} món vào "${hubTitle}"!`);
    return;
  }

  const itemsToAdd = Array.isArray(parsed) ? parsed : [parsed];
  let addedCount = 0;
  if (!appData.vault) appData.vault = [];

  itemsToAdd.forEach((rawItem, idx) => {
    const resolvedTitle = rawItem?.title || rawItem?.name;
    if (!rawItem || !resolvedTitle) return;
    const rawUrl = rawItem.url || rawItem.sourceUrl || '#';
    const normalized = {
      id: rawItem.id || `v-imp-${Date.now()}-${idx}`,
      title: String(resolvedTitle),
      region: rawItem.region || 'Khác',
      url: rawUrl,
      mapUrl: rawItem.mapUrl || (isGoogleMapsUrl(rawUrl) ? rawUrl : ''),
      platform: rawItem.platform || detectPlatform(rawUrl),
      tags: Array.isArray(rawItem.tags)
        ? rawItem.tags.map(t => (String(t).startsWith('#') ? String(t) : '#' + String(t)))
        : ['#Souvenir'],
      notes: rawItem.notes || rawItem.description || '',
      images: Array.isArray(rawItem.images) ? rawItem.images : (rawItem.image ? [rawItem.image] : []),
      ...(Array.isArray(rawItem.subItems) ? { subItems: rawItem.subItems } : {})
    };
    const existingIdx = appData.vault.findIndex(v => v.id === normalized.id);
    if (existingIdx !== -1) {
      appData.vault[existingIdx] = normalized;
    } else {
      appData.vault.unshift(normalized);
    }
    addedCount++;
  });

  if (addedCount === 0) {
    throw new Error('Không tìm thấy dữ liệu hợp lệ trong JSON');
  }

  saveData();
  switchTab('vault');
  renderVault();
  showToast(`Đã import thành công ${addedCount} địa điểm từ JSON!`);
}

function executeJsonCodeImport() {
  let raw = (document.getElementById('imp-json-code').value || '').trim();
  if (!raw) {
    showToast('Vui lòng dán đoạn mã JSON vào ô!');
    return;
  }
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(raw);
    processParsedJsonPayload(parsed);
    closeSmartImportModal();
  } catch (err) {
    showToast('Lỗi cú pháp JSON: ' + err.message);
  }
}

function handleSmartJsonFileUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      processParsedJsonPayload(parsed);
      closeSmartImportModal();
    } catch (err) {
      showToast('File JSON lỗi: ' + err.message);
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function setVaultTagFilter(tag) {
  activeVaultTag = tag;
  renderVault();
}

function openVaultModal(vaultId = null) {
  const item = vaultId ? (appData.vault || []).find(v => v.id === vaultId) : null;
  document.getElementById('vault-modal-title').textContent = item ? 'Chỉnh Sửa Địa Điểm / Link' : 'Lưu Link / Địa Điểm Tham Khảo';
  document.getElementById('vault-id').value = item ? item.id : '';
  document.getElementById('vault-map-url').value = item ? (item.mapUrl || (isGoogleMapsUrl(item.url) ? item.url : '')) : '';
  document.getElementById('vault-title').value = item ? item.title : '';
  document.getElementById('vault-region').value = item ? (item.region || 'Tokyo') : 'Tokyo';
  document.getElementById('vault-city').value = item ? (item.city || '') : '';
  updateVaultCitySuggestions();
  document.getElementById('vault-tags').value = item ? (item.tags || []).join(', ') : '';
  document.getElementById('vault-notes').value = item ? (item.notes || '') : '';
  renderVaultReviewLinksInputs(getVaultReviewLinks(item));

  tempModalImages.vault = item && item.images ? [...item.images] : [];
  renderModalImagePreviews('vault');

  document.getElementById('vault-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closeVaultModal() {
  document.getElementById('vault-modal').classList.add('hidden');
}

function saveVaultItem(e) {
  e.preventDefault();
  const id = document.getElementById('vault-id').value;
  const existing = id ? (appData.vault || []).find(v => v.id === id) : null;
  const explicitMapUrl = document.getElementById('vault-map-url').value.trim();
  const reviewLinks = collectVaultReviewLinksInputs();
  if (!explicitMapUrl && reviewLinks.length === 0) {
    showToast('Vui lòng nhập ít nhất 1 link Google Maps hoặc 1 link Review!');
    return;
  }
  const primaryUrl = reviewLinks.length > 0 ? reviewLinks[0].url : explicitMapUrl;
  const payload = {
    id: id || 'v-' + Date.now(),
    url: primaryUrl,
    mapUrl: explicitMapUrl,
    reviewLinks,
    platform: reviewLinks.length > 0 ? reviewLinks[0].platform : detectPlatform(explicitMapUrl),
    title: document.getElementById('vault-title').value.trim(),
    region: document.getElementById('vault-region').value,
    city: (document.getElementById('vault-city')?.value || '').trim(),
    tags: parseTags(document.getElementById('vault-tags').value),
    notes: document.getElementById('vault-notes').value.trim(),
    images: [...tempModalImages.vault],
    ...(existing && existing.subItems ? { subItems: existing.subItems } : {})
  };

  if (!appData.vault) appData.vault = [];
  if (id) {
    const idx = appData.vault.findIndex(v => v.id === id);
    if (idx !== -1) appData.vault[idx] = payload;
  } else {
    appData.vault.unshift(payload);
  }

  saveData();
  closeVaultModal();
  renderVault();
}

function deleteVaultItem(vaultId) {
  openConfirmModal('Xóa khỏi Kho Link?', 'Bạn có chắc muốn xóa địa điểm/video này khỏi kho lưu trữ?', () => {
    appData.vault = (appData.vault || []).filter(v => v.id !== vaultId);
    saveData();
    renderVault();
  });
}

// ==================== PUSH VAULT ITEM TO ITINERARY ====================
function openPushModal(vaultId) {
  const item = (appData.vault || []).find(v => v.id === vaultId);
  if (!item) return;
  pushingVaultItemId = vaultId;
  document.getElementById('push-item-name').textContent = item.title;

  const select = document.getElementById('push-day-select');
  select.innerHTML = appData.days.map((d, idx) =>
    `<option value="${idx}" ${idx === appData.selectedDayIndex ? 'selected' : ''}>Ngày ${idx + 1}: ${escapeHtml(d.title)}</option>`
  ).join('');

  document.getElementById('push-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closePushModal() {
  document.getElementById('push-modal').classList.add('hidden');
  pushingVaultItemId = null;
}

function confirmPushToItinerary() {
  const item = (appData.vault || []).find(v => v.id === pushingVaultItemId);
  if (!item) return;
  const dayIdx = Number(document.getElementById('push-day-select').value);
  const slotRadio = document.querySelector('input[name="push-slot"]:checked');
  const slot = slotRadio ? slotRadio.value : 'Sáng';

  const targetDay = appData.days[dayIdx];
  if (!targetDay) return;
  if (!targetDay.activities) targetDay.activities = [];

  const verifiedMap = resolveVaultMapTarget(item);
  const links = [];
  if (item.url && item.url !== '#') {
    links.push({ label: item.platform || 'Link', url: item.url });
  }
  if (verifiedMap && /^https?:\/\//i.test(verifiedMap) && verifiedMap !== item.url) {
    links.push({ label: 'Google Maps', url: verifiedMap });
  }

  targetDay.activities.push({
    id: 'act-' + Date.now(),
    slot,
    time: '',
    cost: 0,
    title: item.title,
    mapUrl: verifiedMap,
    tags: [...(item.tags || [])],
    notes: (item.subItems && item.subItems.length > 0)
      ? `${item.notes || ''}\n\nDanh sách đặc sản:\n` + item.subItems.map(s => `• ${s.name} (${s.badge || ''})`).join('\n')
      : (item.notes || ''),
    links,
    images: [...(item.images || [])]
  });

  appData.selectedDayIndex = dayIdx;
  saveData();
  closePushModal();
  switchTab('itinerary');
  renderItinerary();
  showToast(`Đã thêm vào buổi ${slot} - Ngày ${dayIdx + 1}`);
}

// ==================== IMAGE UPLOAD, COMPRESSION & LIGHTBOX ====================
function compressImageFile(file, maxWidth = 720, quality = 0.74) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleImageFileUpload(event, target) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  for (const file of files) {
    try {
      const compressed = await compressImageFile(file);
      tempModalImages[target].push(compressed);
    } catch (err) {
      console.error('Lỗi nén ảnh:', err);
    }
  }
  event.target.value = '';
  renderModalImagePreviews(target);
  showToast(`Đã đính kèm ${files.length} ảnh`);
}

function addImageByUrl(target) {
  const input = document.getElementById(`${target}-img-url-input`);
  const url = (input.value || '').trim();
  if (!url) return;
  tempModalImages[target].push(url);
  input.value = '';
  renderModalImagePreviews(target);
}

function removeModalImage(target, idx) {
  tempModalImages[target].splice(idx, 1);
  renderModalImagePreviews(target);
}

function renderModalImagePreviews(target) {
  const container = document.getElementById(`${target}-images-preview`);
  const list = tempModalImages[target] || [];
  container.innerHTML = list.map((src, idx) => `
    <div class="relative aspect-video rounded-lg overflow-hidden border border-borderDark bg-charcoal group">
      <img src="${escapeHtml(src)}" alt="Preview" class="w-full h-full object-cover" />
      <button type="button" onclick="removeModalImage('${target}', ${idx})"
        class="absolute top-1 right-1 p-1 rounded-full bg-black/80 text-washi hover:bg-red-600 transition-colors">
        <i data-lucide="x" class="w-3 h-3"></i>
      </button>
    </div>
  `).join('');
  lucide.createIcons();
}

function openLightbox(sourceType, itemId, startIndex = 0) {
  let images = [];
  let title = '';
  if (sourceType === 'act') {
    const day = appData.days[appData.selectedDayIndex];
    const act = (day?.activities || []).find(a => a.id === itemId);
    if (act) {
      images = act.images || [];
      title = act.title;
    }
  } else if (sourceType === 'vault') {
    const v = (appData.vault || []).find(x => x.id === itemId);
    if (v) {
      images = v.images || [];
      title = v.title;
    }
  }
  if (!images.length) return;
  lightboxState = { images, index: startIndex, title };
  updateLightboxUI();
  document.getElementById('lightbox-modal').classList.remove('hidden');
  lucide.createIcons();
}

function updateLightboxUI() {
  const { images, index, title } = lightboxState;
  document.getElementById('lightbox-title').textContent = title;
  document.getElementById('lightbox-counter').textContent = `${index + 1} / ${images.length}`;
  document.getElementById('lightbox-img').src = images[index];

  document.getElementById('lightbox-prev').classList.toggle('hidden', images.length <= 1);
  document.getElementById('lightbox-next').classList.toggle('hidden', images.length <= 1);

  document.getElementById('lightbox-thumbs').innerHTML = images.map((src, i) => `
    <button onclick="setLightboxIndex(${i}, event)"
      class="w-14 h-10 rounded-lg overflow-hidden border-2 shrink-0 ${i === index ? 'border-gold' : 'border-transparent opacity-50 hover:opacity-100'}">
      <img src="${escapeHtml(src)}" class="w-full h-full object-cover" />
    </button>
  `).join('');
}

function navigateLightbox(delta, event) {
  if (event) event.stopPropagation();
  const len = lightboxState.images.length;
  if (len <= 1) return;
  lightboxState.index = (lightboxState.index + delta + len) % len;
  updateLightboxUI();
}

function setLightboxIndex(idx, event) {
  if (event) event.stopPropagation();
  lightboxState.index = idx;
  updateLightboxUI();
}

function closeLightbox(event) {
  if (event && event.target.id !== 'lightbox-modal') return;
  document.getElementById('lightbox-modal').classList.add('hidden');
}

// ==================== CHECKLIST, BUDGET BREAKDOWN & SYNC ====================
function renderChecklist() {
  const list = appData.checklist || [];
  const doneCount = list.filter(i => i.done).length;
  document.getElementById('checklist-progress').textContent = `${doneCount}/${list.length} Hoàn tất`;

  document.getElementById('checklist-container').innerHTML = list.map(item => `
    <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-sumi/70 border border-borderDark hover:border-gold/30 transition-colors">
      <label class="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
        <input type="checkbox" ${item.done ? 'checked' : ''} onchange="toggleChecklistItem('${item.id}')"
          class="w-4 h-4 accent-velvet rounded cursor-pointer shrink-0" />
        <span class="text-sm ${item.done ? 'line-through text-ash/50' : 'text-washi'}">${escapeHtml(item.text)}</span>
      </label>
      <button onclick="deleteChecklistItem('${item.id}')" class="text-ash hover:text-red-400 p-1 shrink-0">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
    </div>
  `).join('');
  lucide.createIcons();
}

function addChecklistItem(e) {
  e.preventDefault();
  const input = document.getElementById('new-checklist-input');
  const text = input.value.trim();
  if (!text) return;
  appData.checklist.unshift({ id: 'c-' + Date.now(), text, done: false });
  input.value = '';
  saveData();
  renderChecklist();
}

function toggleChecklistItem(id) {
  const item = (appData.checklist || []).find(c => c.id === id);
  if (item) {
    item.done = !item.done;
    saveData(true);
    renderChecklist();
  }
}

function deleteChecklistItem(id) {
  appData.checklist = (appData.checklist || []).filter(c => c.id !== id);
  saveData();
  renderChecklist();
}

function renderBudgetBreakdown() {
  const byRegion = {};
  appData.days.forEach(d => {
    const reg = d.region || 'Khác';
    if (!byRegion[reg]) byRegion[reg] = 0;
    (d.activities || []).forEach(a => byRegion[reg] += Number(a.cost || 0));
  });

  const container = document.getElementById('budget-breakdown');
  container.innerHTML = Object.entries(byRegion).map(([reg, jpy]) => `
    <div class="flex items-center justify-between py-2 border-b border-borderDark/60 last:border-0">
      <span class="text-ash">${escapeHtml(reg)}</span>
      <div class="text-right">
        <span class="font-semibold text-gold">¥${jpy.toLocaleString('en-US')}</span>
        <span class="text-xs text-ash ml-1">(${formatVND(jpy)})</span>
      </div>
    </div>
  `).join('');
}

function exportDataJSON() {
  const blob = new Blob([JSON.stringify(appData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Japan_Trip_2027_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Đã xuất file lịch trình (.JSON)');
}

function importDataJSON(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || !Array.isArray(parsed.days)) throw new Error('File không đúng định dạng');
      appData = parsed;
      appData.selectedDayIndex = 0;
      saveData();
      renderItinerary();
      renderVault();
      renderChecklist();
      renderBudgetBreakdown();
      showToast('Đã nhập dữ liệu thành công!');
    } catch (err) {
      showToast('Lỗi: File JSON không hợp lệ.');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function confirmResetData() {
  openConfirmModal(
    'Khôi phục bản chuẩn từ Repo?',
    'Toàn bộ chỉnh sửa hiện tại sẽ được đồng bộ về bản chuẩn mới nhất đã lưu trong dự án.',
    () => {
      appData = JSON.parse(JSON.stringify(DEFAULT_DATA));
      saveData();
      renderItinerary();
      renderVault();
      renderChecklist();
      renderBudgetBreakdown();
      showToast('Đã khôi phục bản chuẩn');
    }
  );
}

// ==================== HELPERS & CONFIRM MODAL ====================
function parseTags(str) {
  return (str || '')
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)
    .map(t => (t.startsWith('#') ? t : '#' + t));
}

function toggleTagInput(inputId, tag) {
  const input = document.getElementById(inputId);
  const tags = parseTags(input.value);
  const idx = tags.indexOf(tag);
  if (idx === -1) tags.push(tag);
  else tags.splice(idx, 1);
  input.value = tags.join(', ');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let confirmCallback = null;
function openConfirmModal(title, desc, onConfirm) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-desc').textContent = desc;
  confirmCallback = onConfirm;
  document.getElementById('confirm-modal').classList.remove('hidden');
}

function closeConfirmModal() {
  document.getElementById('confirm-modal').classList.add('hidden');
  confirmCallback = null;
}

// ==================== BOOTSTRAP ====================
window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('confirm-ok-btn')?.addEventListener('click', () => {
    if (confirmCallback) confirmCallback();
    closeConfirmModal();
  });

  renderItinerary();
  updateVaultBadge();
  if (typeof updateExpenseBadge === 'function') updateExpenseBadge();
  lucide.createIcons();

  if (IS_DEMO) {
    document.getElementById('demo-banner')?.classList.remove('hidden');
    updateCloudStatusUI('demo', 'DEMO • Bản nháp chưa đồng bộ');
    document.title = '[DEMO] ' + document.title;
    return;
  }

  // Auto-connect using saved config or pre-configured Firebase project
  try {
    const savedCloud = JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY) || 'null');
    const activeCfg = (savedCloud && savedCloud.configObj) ? savedCloud.configObj : DEFAULT_FIREBASE_CONFIG;
    const activeRoom = (savedCloud && savedCloud.roomId) ? savedCloud.roomId : DEFAULT_ROOM_ID;

    document.getElementById('cloud-room-id').value = activeRoom;
    document.getElementById('cloud-firebase-config').value = JSON.stringify(activeCfg, null, 2);
    initCloudSync(activeCfg, activeRoom, false);
  } catch (e) {}
});
