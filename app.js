(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const GR = ['A', 'B', 'C', 'Review'];
  const GV = ['--A', '--B', '--C', '--R'];
  const SC = ['Large', 'Medium', 'Small'];
  const WC = ['Heavy', 'Medium', 'Light'];

  const STORAGE_KEY_SESSION = 'scgs_active_session_v2';
  const STORAGE_KEY_SELLER_PREFIX = 'scgs_seller_batches_v2_';
  const STORAGE_KEY_BUYER = 'scgs_buyer_lots_v2';

  // =========================================================================
  // Application State (Privacy-safe: never stores raw 12-digit Aadhaar)
  // =========================================================================
  let session = null; // { sessionId, name, maskedMobile, aadhaarLast4, maskedAadhaar, role }
  let currentPage = 'register';
  let sellerBatches = [];
  let activeSellerBatchId = null;
  let buyerLots = [];
  let activeBuyerLotId = null;

  // Default calibrated thresholds (matching original site & grading rules)
  const DEFAULT_CUTOFFS = { wh: 550, wl: 450, dl: 100, dm: 90 }; // dl/dm in mm

  function getCutoffs() {
    const whEl = $('wh'), wlEl = $('wl'), dlEl = $('dl'), dmEl = $('dm');
    if (!whEl) return { ...DEFAULT_CUTOFFS };
    return {
      wh: +whEl.value,
      wl: +wlEl.value,
      dl: Math.round(+dlEl.value * 10),
      dm: Math.round(+dmEl.value * 10)
    };
  }

  function sizeRank(dMm, t = getCutoffs()) {
    return dMm >= t.dl ? 0 : (dMm >= t.dm ? 1 : 2);
  }

  function weightRank(wG, t = getCutoffs()) {
    return wG >= t.wh ? 0 : (wG >= t.wl ? 1 : 2);
  }

  function evaluateCoconut(dMm, wG, t = getCutoffs()) {
    const s = sizeRank(dMm, t);
    const w = weightRank(wG, t);
    const gradeIdx = Math.abs(s - w) === 2 ? 3 : w;
    const reason = gradeIdx === 3
      ? `Size is ${SC[s].toLowerCase()} but weight is ${WC[w].toLowerCase()}. Two-step mismatch -> Review bin.`
      : `Weight is ${WC[w].toLowerCase()}, so assigned Grade ${GR[gradeIdx]}.` + (s !== w ? ' Weight leads when size differs by one step.' : '');
    return { sizeClassIdx: s, weightClassIdx: w, gradeIdx, reason };
  }

  function nowFormatted() {
    return new Date().toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  // Preserved deterministic sample records for immediate realistic demonstration
  function buildSampleRecords(startId = 1) {
    const samples = [
      [108, 635], [103, 585], [96, 565], [94, 510],
      [88, 475], [101, 495], [84, 415], [92, 430],
      [108, 380], [83, 595], [106, 610], [95, 505]
    ];
    return samples.map(([d, w], idx) => {
      const ev = evaluateCoconut(d, w, DEFAULT_CUTOFFS);
      return {
        id: startId + idx,
        d,
        wd: Math.round(d * 0.92),
        w,
        s: ev.sizeClassIdx,
        wc: ev.weightClassIdx,
        g: ev.gradeIdx,
        why: ev.reason,
        ts: nowFormatted()
      };
    });
  }

  function createSellerBatch(num) {
    const id = `BATCH-2026-${String(num).padStart(3, '0')}`;
    return {
      id,
      village: 'Pollachi, Coimbatore',
      variety: 'Tall Variety (Mature Green)',
      updatedAt: nowFormatted(),
      nextNutId: num === 1 ? 13 : 1,
      records: num === 1 ? buildSampleRecords(1) : []
    };
  }

  function createDefaultBuyerLots() {
    const lot1Records = buildSampleRecords(1);
    const lot2Records = [
      [105, 620], [102, 575], [93, 520], [97, 485], [86, 410], [109, 390]
    ].map(([d, w], idx) => {
      const ev = evaluateCoconut(d, w, DEFAULT_CUTOFFS);
      return {
        id: idx + 1, d, wd: Math.round(d * 0.92), w,
        s: ev.sizeClassIdx, wc: ev.weightClassIdx, g: ev.gradeIdx,
        why: ev.reason, ts: nowFormatted()
      };
    });
    return [
      {
        id: 'LOT-CBE-104',
        collectionPoint: 'Pollachi FPO Collection Point #4',
        variety: 'Tall Variety (Mature Green)',
        updatedAt: nowFormatted(),
        verified: false,
        nextNutId: lot1Records.length + 1,
        records: lot1Records
      },
      {
        id: 'LOT-TPR-108',
        collectionPoint: 'Kangeyam Cooperative Yard #2',
        variety: 'West Coast Tall',
        updatedAt: nowFormatted(),
        verified: true,
        nextNutId: lot2Records.length + 1,
        records: lot2Records
      }
    ];
  }

  function getActiveBatch() {
    if (!session) return null;
    if (session.role === 'buyer') {
      return buyerLots.find((l) => l.id === activeBuyerLotId) || buyerLots[0] || null;
    }
    return sellerBatches.find((b) => b.id === activeSellerBatchId) || sellerBatches[0] || null;
  }

  function computeSummary(records) {
    const bins = GR.map(() => ({ n: 0, g: 0, kg: 0 }));
    let totalN = 0;
    let totalG = 0;
    for (const r of records) {
      const idx = r.g;
      bins[idx].n += 1;
      bins[idx].g += r.w;
      bins[idx].kg = bins[idx].g / 1000;
      totalN += 1;
      totalG += r.w;
    }
    return {
      bins,
      totalN,
      totalKg: totalG / 1000,
      avgG: totalN ? Math.round(totalG / totalN) : 0
    };
  }

  // =========================================================================
  // Storage Persistence (Zero raw Aadhaar stored)
  // =========================================================================
  function saveState() {
    try {
      if (session) {
        sessionStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
        if (session.role === 'seller' && sellerBatches.length) {
          localStorage.setItem(
            STORAGE_KEY_SELLER_PREFIX + session.sessionId,
            JSON.stringify({ activeSellerBatchId, sellerBatches })
          );
        }
      } else {
        sessionStorage.removeItem(STORAGE_KEY_SESSION);
      }
      if (buyerLots.length) {
        localStorage.setItem(STORAGE_KEY_BUYER, JSON.stringify({ activeBuyerLotId, buyerLots }));
      }
    } catch (_) {
      // Ignore storage quota errors gracefully
    }
  }

  function loadSellerBatches(sessionId) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SELLER_PREFIX + sessionId);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.sellerBatches) && parsed.sellerBatches.length) {
          sellerBatches = parsed.sellerBatches;
          activeSellerBatchId = parsed.activeSellerBatchId || sellerBatches[0].id;
          return;
        }
      }
    } catch (_) {}
    sellerBatches = [createSellerBatch(1)];
    activeSellerBatchId = sellerBatches[0].id;
  }

  function loadBuyerLots() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BUYER);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.buyerLots) && parsed.buyerLots.length) {
          buyerLots = parsed.buyerLots;
          activeBuyerLotId = parsed.activeBuyerLotId || buyerLots[0].id;
          return;
        }
      }
    } catch (_) {}
    buyerLots = createDefaultBuyerLots();
    activeBuyerLotId = buyerLots[0].id;
  }

  function restoreSession() {
    loadBuyerLots();
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY_SESSION);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.sessionId && parsed.name && parsed.maskedAadhaar) {
          session = parsed;
          loadSellerBatches(session.sessionId);
          return;
        }
      }
    } catch (_) {}
    session = null;
  }

  // =========================================================================
  // Navigation & Page Management
  // =========================================================================
  const PAGE_ORDER = ['register', 'role', 'dashboard', 'simulation', 'results'];
  const PAGE_HASHES = {
    register: '#page1',
    role: '#page2',
    dashboard: '#page3',
    simulation: '#page4',
    results: '#page5'
  };

  function pageFromHash(hash) {
    const idx = Object.values(PAGE_HASHES).indexOf(hash);
    return idx >= 0 ? PAGE_ORDER[idx] : null;
  }

  function canAccessPage(page) {
    if (page === 'register') return true;
    if (!session) return false;
    if (page === 'role') return true;
    return session.role === 'seller' || session.role === 'buyer';
  }

  function navigateTo(page, updateHash = true) {
    if (!canAccessPage(page)) {
      page = session ? 'role' : 'register';
    }
    currentPage = page;

    if (updateHash && window.location.hash !== PAGE_HASHES[page]) {
      try {
        history.pushState({ page }, '', PAGE_HASHES[page]);
      } catch (_) {
        window.location.hash = PAGE_HASHES[page];
      }
    }

    PAGE_ORDER.forEach((p) => {
      const el = $('page-' + p);
      if (!el) return;
      const active = p === page;
      el.hidden = !active;
      el.classList.toggle('active', active);
    });

    updateHeaderAndStepBar();
    renderCurrentPage();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function updateHeaderAndStepBar() {
    const userBar = $('navUserBar');
    if (session) {
      userBar.hidden = false;
      $('navUserName').textContent = session.name;
      const rb = $('navRoleBadge');
      if (session.role) {
        rb.textContent = session.role.toUpperCase();
        rb.classList.toggle('buyer', session.role === 'buyer');
      } else {
        rb.textContent = 'SELECT ROLE';
        rb.classList.remove('buyer');
      }
      $('navAadhaarBadge').textContent = session.role === 'buyer'
        ? `ID: ${session.maskedAadhaar}`
        : `Aadhaar: ${session.maskedAadhaar}`;

      const batchWrap = $('navBatchWrap');
      if (session.role === 'seller' || session.role === 'buyer') {
        batchWrap.hidden = false;
        const sel = $('navBatchSelect');
        const list = session.role === 'buyer' ? buyerLots : sellerBatches;
        const activeId = session.role === 'buyer' ? activeBuyerLotId : activeSellerBatchId;
        sel.innerHTML = list.map((item) =>
          `<option value="${item.id}" ${item.id === activeId ? 'selected' : ''}>${item.id}</option>`
        ).join('');
        $('btnNewBatch').textContent = session.role === 'buyer' ? '+ Lot' : '+ Batch';
      } else {
        batchWrap.hidden = true;
      }
    } else {
      userBar.hidden = true;
    }
  }

  function renderCurrentPage() {
    if (currentPage === 'register') {
      const banner = $('regResumeBanner');
      if (banner) {
        if (session) {
          banner.hidden = false;
          $('regResumeName').textContent = `${session.name} (${session.maskedAadhaar})`;
        } else {
          banner.hidden = true;
        }
      }
    } else if (currentPage === 'role' && session) {
      $('roleUserName').textContent = `${session.name} (${session.maskedAadhaar})`;
    } else if (currentPage === 'dashboard') {
      renderDashboard();
    } else if (currentPage === 'simulation') {
      syncSimulationWithBatch();
    } else if (currentPage === 'results') {
      renderResultsPage();
    }
  }

  // =========================================================================
  // Page 1: Registration Validation & Privacy Masking
  // =========================================================================
  function initRegistration() {
    const form = $('registerForm');
    const nameEl = $('regName');
    const mobileEl = $('regMobile');
    const aadhaarEl = $('regAadhaar');

    // Keep mobile numeric & max 10 digits
    mobileEl.addEventListener('input', () => {
      mobileEl.value = mobileEl.value.replace(/\D/g, '').slice(0, 10);
      $('errMobile').textContent = '';
    });

    // Allow digits (and optional spaces while typing) up to 12 digits
    aadhaarEl.addEventListener('input', () => {
      const digits = aadhaarEl.value.replace(/\D/g, '').slice(0, 12);
      aadhaarEl.value = digits;
      $('errAadhaar').textContent = '';
    });

    nameEl.addEventListener('input', () => {
      $('errName').textContent = '';
    });

    const resumeBtn = $('btnResumeToRole');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', () => {
        if (session) navigateTo('role');
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let valid = true;

      const name = nameEl.value.trim();
      const mobile = mobileEl.value.replace(/\D/g, '');
      const aadhaarDigits = aadhaarEl.value.replace(/\D/g, '');

      if (name.length < 2) {
        $('errName').textContent = 'Please enter a valid farmer / user name (at least 2 characters).';
        valid = false;
      }
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        $('errMobile').textContent = 'Enter a valid 10-digit Indian mobile number starting with 6–9.';
        valid = false;
      }
      if (!/^\d{12}$/.test(aadhaarDigits)) {
        $('errAadhaar').textContent = 'Enter a valid 12-digit Aadhaar number.';
        valid = false;
      }

      if (!valid) return;

      // Immediately extract only last 4 digits and discard full 12-digit number
      const last4 = aadhaarDigits.slice(-4);
      const maskedAadhaar = `XXXX-XXXX-${last4}`;
      const maskedMobile = `+91 XXXXXX${mobile.slice(-4)}`;

      // Clear raw Aadhaar field immediately from DOM
      aadhaarEl.value = '';

      const sessionId = 'usr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      session = {
        sessionId,
        name,
        maskedMobile,
        aadhaarLast4: last4,
        maskedAadhaar,
        role: null
      };

      loadSellerBatches(sessionId);
      saveState();
      navigateTo('role');
    });
  }

  // =========================================================================
  // Page 2: Role Selection
  // =========================================================================
  function selectRole(role) {
    if (!session) return navigateTo('register');
    session.role = role;
    saveState();
    syncSimulationWithBatch();
    navigateTo('dashboard');
  }

  function initRoleSelection() {
    $('btnBackToReg').addEventListener('click', () => navigateTo('register'));
    $('btnSelectSeller').addEventListener('click', (e) => {
      e.stopPropagation();
      selectRole('seller');
    });
    $('btnSelectBuyer').addEventListener('click', (e) => {
      e.stopPropagation();
      selectRole('buyer');
    });

    const cardSeller = $('cardSeller');
    const cardBuyer = $('cardBuyer');
    cardSeller.addEventListener('click', () => selectRole('seller'));
    cardBuyer.addEventListener('click', () => selectRole('buyer'));
    cardSeller.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRole('seller'); }
    });
    cardBuyer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRole('buyer'); }
    });
  }

  // =========================================================================
  // Page 3: Role-Based Dashboards (Seller vs Buyer)
  // =========================================================================
  function renderDashboard() {
    if (!session || !session.role) return;
    const isSeller = session.role === 'seller';
    $('sellerDashboardView').hidden = !isSeller;
    $('buyerDashboardView').hidden = isSeller;

    const batch = getActiveBatch();
    const summary = computeSummary(batch ? batch.records : []);

    if (isSeller) {
      $('dashRoleTag').textContent = 'SELLER DASHBOARD';
      $('dashHeading').textContent = `Welcome, ${session.name}`;
      $('dashSub').textContent = 'Track your coconut weights, grade-wise quantities, recent records, and Farmer’s Slip.';

      $('sdFarmerName').textContent = session.name;
      $('sdAadhaar').textContent = session.maskedAadhaar;
      $('sdMobile').textContent = session.maskedMobile;
      $('sdBatch').textContent = batch ? batch.id : '–';
      $('sdVillage').textContent = batch ? batch.village : '–';

      $('sdTotalNuts').textContent = summary.totalN;
      $('sdCountA').textContent = summary.bins[0].n;
      $('sdCountB').textContent = summary.bins[1].n;
      $('sdCountC').textContent = summary.bins[2].n;
      $('sdCountR').textContent = summary.bins[3].n;
      $('sdTotalKg').textContent = `${summary.totalKg.toFixed(1)} kg`;
      $('sdAvgG').textContent = `${summary.avgG} g`;

      // 1. My Grading Results table
      $('sdResultsBody').innerHTML = GR.map((g, i) => {
        const b = summary.bins[i];
        const avg = b.n ? Math.round(b.g / b.n) : '–';
        const share = summary.totalN ? ((b.n / summary.totalN) * 100).toFixed(0) + '%' : '0%';
        return `<tr>
          <td><span class="pill g${i}">${g}</span></td>
          <td class="n">${b.n}</td>
          <td class="n">${b.kg.toFixed(1)}</td>
          <td class="n">${avg}</td>
          <td class="n">${share}</td>
        </tr>`;
      }).join('') + `<tr>
        <td><b>Total</b></td>
        <td class="n"><b>${summary.totalN}</b></td>
        <td class="n"><b>${summary.totalKg.toFixed(1)}</b></td>
        <td class="n"><b>${summary.totalN ? summary.avgG : '–'}</b></td>
        <td class="n"><b>${summary.totalN ? '100%' : '0%'}</b></td>
      </tr>`;

      // 2. Farmer's Slip preview
      $('sdSlipFarmer').textContent = session.name;
      $('sdSlipBatch').textContent = batch ? batch.id : '–';
      $('sdSlipType').textContent = batch ? batch.variety : '–';
      $('sdSlipTime').textContent = batch ? batch.updatedAt : '–';
      $('sdSlipStatus').textContent = summary.totalN ? `${summary.totalN} nuts recorded` : 'Empty batch';

      // 3. Recent Coconut Records
      const recent = (batch ? batch.records : []).slice(-6).reverse();
      $('sdRecentBody').innerHTML = recent.length
        ? recent.map((r) => `<tr>
            <td>#${r.id}</td>
            <td class="n">${(r.d / 10).toFixed(1)}</td>
            <td class="n">${r.w}</td>
            <td><span class="pill g${r.g}">${GR[r.g]}</span></td>
            <td>${r.why}</td>
          </tr>`).join('')
        : '<tr><td colspan="5" class="mut-sm">No coconuts graded in this batch yet. Start simulation to grade nuts.</td></tr>';
    } else {
      $('dashRoleTag').textContent = 'BUYER DASHBOARD';
      $('dashHeading').textContent = `Buyer Inspection: ${session.name}`;
      $('dashSub').textContent = 'Inspect grade-wise coconut availability, verify weights against grading rules, and audit collection-point lots.';

      $('bdBuyerName').textContent = session.name;
      $('bdLotId').textContent = batch ? batch.id : '–';
      $('bdCollectionPoint').textContent = batch ? batch.collectionPoint : '–';
      const vb = $('bdVerifyBadge');
      vb.textContent = batch && batch.verified ? 'Verified by Buyer' : 'Pending Inspection';
      vb.style.color = batch && batch.verified ? 'var(--emerald-dark)' : 'var(--orange-dark)';

      $('bdTotalNuts').textContent = summary.totalN;
      $('bdSummaryA').textContent = `${summary.bins[0].n} / ${summary.bins[0].kg.toFixed(1)} kg`;
      $('bdSummaryB').textContent = `${summary.bins[1].n} / ${summary.bins[1].kg.toFixed(1)} kg`;
      $('bdSummaryC').textContent = `${summary.bins[2].n} / ${summary.bins[2].kg.toFixed(1)} kg`;
      $('bdSummaryR').textContent = `${summary.bins[3].n} / ${summary.bins[3].kg.toFixed(1)} kg`;
      $('bdAvgG').textContent = `${summary.avgG} g`;

      // Available Grade A, B, C, Review cards
      const ids = ['A', 'B', 'C', 'R'];
      ids.forEach((letter, i) => {
        const b = summary.bins[i];
        $('bdLot' + letter + 'Qty').textContent = `${b.n} nuts`;
        $('bdLot' + letter + 'Kg').textContent = `${b.kg.toFixed(1)} kg`;
        $('bdLot' + letter + 'Avg').textContent = b.n ? `${Math.round(b.g / b.n)} g` : '–';
      });

      const recent = (batch ? batch.records : []).slice(-8).reverse();
      $('bdRecentBody').innerHTML = recent.length
        ? recent.map((r) => `<tr>
            <td>#${r.id}</td>
            <td class="n">${(r.d / 10).toFixed(1)}</td>
            <td>${SC[r.s]}</td>
            <td class="n">${r.w}</td>
            <td>${WC[r.wc]}</td>
            <td><span class="pill g${r.g}">${GR[r.g]}</span></td>
            <td>${r.g === 3 ? 'Held for manual check' : 'Passed RPi5 rule'}</td>
          </tr>`).join('')
        : '<tr><td colspan="7" class="mut-sm">No coconuts in this lot yet. Start simulation to inspect grading.</td></tr>';
    }
  }

  function initDashboardActions() {
    $('btnDashToRole').addEventListener('click', () => navigateTo('role'));
    $('btnDashStartSim').addEventListener('click', () => navigateTo('simulation'));
    $('btnSellerLaunchSim').addEventListener('click', () => navigateTo('simulation'));
    $('btnBuyerLaunchSim').addEventListener('click', () => navigateTo('simulation'));
    $('btnSellerGoResults').addEventListener('click', () => navigateTo('results'));
    $('btnSellerViewSlip').addEventListener('click', () => navigateTo('results'));
    $('btnSellerOpenReport').addEventListener('click', () => navigateTo('results'));
    $('btnBuyerToResults').addEventListener('click', () => navigateTo('results'));
    $('btnSellerDownloadPdf').addEventListener('click', () => downloadFarmerSlipPdf());

    // Buyer Grading Verification tool
    $('btnVerifyRule').addEventListener('click', () => {
      const sz = parseFloat($('verifySizeInput').value);
      const wt = parseFloat($('verifyWeightInput').value);
      if (Number.isNaN(sz) || Number.isNaN(wt) || sz <= 0 || wt <= 0) {
        $('verifyRuleResult').textContent = 'Please enter valid positive size (cm) and weight (g).';
        return;
      }
      const ev = evaluateCoconut(Math.round(sz * 10), Math.round(wt));
      $('verifyRuleResult').innerHTML =
        `Result: <span class="pill g${ev.gradeIdx}">${GR[ev.gradeIdx]}</span> — ` +
        `<strong>${SC[ev.sizeClassIdx]}</strong> (${sz.toFixed(1)} cm) &amp; ` +
        `<strong>${WC[ev.weightClassIdx]}</strong> (${Math.round(wt)} g). ${ev.reason}`;
    });

    $('btnApproveLot').addEventListener('click', () => {
      const batch = getActiveBatch();
      if (!batch || session?.role !== 'buyer') return;
      batch.verified = true;
      batch.updatedAt = nowFormatted();
      saveState();
      renderDashboard();
    });
  }

  // =========================================================================
  // Page 4: Live Conveyor Simulation (Preserved + Enhanced from existing site)
  // =========================================================================
  const cv = $('c');
  const ctx = cv.getContext('2d');
  const W = 900, H = 300, dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = W * dpr;
  cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const BY = 123, BH = 46, GX = 230, WX = 360, IRX = 152;
  const PX = [500, 600, 700], BX = [500, 600, 700, 855], BIN = 215;

  let nuts = [], nid = 0, cnt = GR.map(() => ({ n: 0, kg: 0 })), flash = [0, 0, 0, 0], rows = [];
  let pu = PX.map(() => ({ t: 0 }));
  let off = 0, spd = 1, last = performance.now();
  let irFlash = 0, encPulse = 0;
  let run = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let activeStageKey = 'hopper';

  function setLiveStage(key) {
    activeStageKey = key;
    document.querySelectorAll('#liveStepsStrip .ls-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.getAttribute('data-step') === key);
    });
  }

  function rn() {
    let u = 0, v = 0;
    while (!u) u = Math.random();
    while (!v) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function spawn(d, w, isCustom = false) {
    nuts.push({
      id: ++nid,
      x: 62,
      y: 72,
      d,
      wd: d * (0.86 + Math.random() * 0.12),
      w: Math.round(w),
      st: 3, // 3: dropping from hopper, 0: on belt, 1: pushed to bin, 2: falling to review
      ir: false,
      m: false,
      wg: false,
      g: null,
      vy: 0,
      done: false,
      custom: isCustom
    });
    setLiveStage('hopper');
  }

  function randNut() {
    const w = Math.max(330, Math.min(700, Math.round(500 + rn() * 75)));
    const d = Math.max(80, Math.min(115, 95 + (w - 500) * 0.06 + rn() * 5));
    spawn(d, w, false);
  }

  function syncSimulationWithBatch() {
    const batch = getActiveBatch();
    nuts = [];
    flash = [0, 0, 0, 0];
    pu = PX.map(() => ({ t: 0 }));
    if (!batch) return;

    const summary = computeSummary(batch.records);
    cnt = summary.bins.map((b) => ({ n: b.n, kg: b.kg }));
    nid = batch.records.length ? Math.max(...batch.records.map((r) => r.id)) : 0;
    rows = batch.records.slice(-5).reverse().map((r) => ({ id: r.id, d: r.d, w: r.w, g: r.g }));

    $('simSlipHeading').textContent = session?.role === 'buyer'
      ? `Lot Inspection (${batch.id})`
      : `Farmer’s Slip (${batch.id})`;

    if (batch.records.length) {
      const latest = batch.records[batch.records.length - 1];
      $('r_id').textContent = '#' + latest.id;
      $('r_wd').textContent = (latest.wd / 10).toFixed(1) + ' cm';
      $('r_d').textContent = (latest.d / 10).toFixed(1) + ' cm';
      $('r_w').textContent = latest.w + ' g';
      $('r_sc').textContent = SC[latest.s];
      $('r_wc').textContent = WC[latest.wc];
      $('r_g').textContent = GR[latest.g];
      $('why').textContent = latest.why;
    } else {
      ['r_id', 'r_wd', 'r_d', 'r_w', 'r_sc', 'r_wc', 'r_g'].forEach((k) => $(k).textContent = '–');
      $('why').textContent = 'Waiting for the first nut.';
    }
    tables();
  }

  function resetSimulationBatch() {
    const batch = getActiveBatch();
    if (batch) {
      batch.records = [];
      batch.nextNutId = 1;
      batch.updatedAt = nowFormatted();
      if (session?.role === 'buyer') batch.verified = false;
      saveState();
    }
    nuts = [];
    nid = 0;
    cnt = GR.map(() => ({ n: 0, kg: 0 }));
    flash = [0, 0, 0, 0];
    rows = [];
    pu = PX.map(() => ({ t: 0 }));
    ['r_id', 'r_wd', 'r_d', 'r_w', 'r_sc', 'r_wc', 'r_g'].forEach((k) => $(k).textContent = '–');
    $('why').textContent = 'Waiting for the first nut.';
    tables();
    setLiveStage('hopper');
  }

  function tables() {
    let n = 0, kg = 0;
    $('slip').innerHTML = GR.map((g, i) => {
      n += cnt[i].n;
      kg += cnt[i].kg;
      return `<tr>
        <td><span class="pill g${i}">${g}</span></td>
        <td class="n">${cnt[i].n}</td>
        <td class="n">${cnt[i].kg.toFixed(1)}</td>
        <td class="n">${cnt[i].n ? Math.round(cnt[i].kg * 1000 / cnt[i].n) : '–'}</td>
      </tr>`;
    }).join('') +
    `<tr>
      <td><b>Total</b></td>
      <td class="n"><b>${n}</b></td>
      <td class="n"><b>${kg.toFixed(1)}</b></td>
      <td class="n"><b>${n ? Math.round(kg * 1000 / n) : '–'}</b></td>
    </tr>`;

    $('log').innerHTML = rows.length
      ? rows.map((r) => `<tr>
          <td>${r.id}</td>
          <td class="n">${(r.d / 10).toFixed(1)}</td>
          <td class="n">${r.w}</td>
          <td><span class="pill g${r.g}">${GR[r.g]}</span></td>
        </tr>`).join('')
      : '<tr><td colspan="4" style="color:var(--mut)">No nuts graded yet.</td></tr>';
  }

  function irDetect(n) {
    setLiveStage('ir');
    irFlash = 0.6;
    $('r_id').textContent = '#' + n.id + (n.custom ? ' (Manual)' : '');
    $('why').textContent = 'IR sensor detected coconut entering feed belt.';
  }

  function gate(n) {
    setLiveStage('camera');
    const t = getCutoffs();
    const s = sizeRank(n.d, t);
    $('r_id').textContent = '#' + n.id + (n.custom ? ' (Manual)' : '');
    $('r_d').textContent = (n.d / 10).toFixed(1) + ' cm';
    $('r_wd').textContent = (n.wd / 10).toFixed(1) + ' cm';
    $('r_sc').textContent = SC[s];
    ['r_w', 'r_wc', 'r_g'].forEach((k) => $(k).textContent = '–');
    $('why').textContent = 'Camera measured size; moving onto weigh belt + HX711 load cell.';
  }

  function weigh(n) {
    setLiveStage('pi');
    const t = getCutoffs();
    const ev = evaluateCoconut(n.d, n.w, t);
    n.s = ev.sizeClassIdx;
    n.wc = ev.weightClassIdx;
    n.g = ev.gradeIdx;
    n.why = ev.reason;

    $('r_w').textContent = n.w + ' g';
    $('r_wc').textContent = WC[n.wc];
    $('r_g').textContent = GR[n.g];
    $('why').textContent = n.why;
  }

  function land(n) {
    n.done = true;
    drop(n.g);
    cnt[n.g].n++;
    cnt[n.g].kg += n.w / 1000;
    flash[n.g] = 1;
    rows.unshift({ id: n.id, d: n.d, w: n.w, g: n.g });
    rows.length = Math.min(rows.length, 5);

    const batch = getActiveBatch();
    if (batch) {
      batch.records.push({
        id: n.id,
        d: Math.round(n.d),
        wd: Math.round(n.wd),
        w: n.w,
        s: n.s,
        wc: n.wc,
        g: n.g,
        why: n.why,
        ts: nowFormatted()
      });
      batch.nextNutId = n.id + 1;
      batch.updatedAt = nowFormatted();
      saveState();
    }

    setLiveStage('db');
    tables();
  }

  function update(dt) {
    if (!run || currentPage !== 'simulation') return;
    const v = 100 * spd;
    off = (off + v * dt) % 24;
    if (!nuts.some((n) => (n.st === 0 || n.st === 3) && n.x < 212)) randNut();

    for (const n of nuts) {
      if (n.st === 3) {
        n.vy += 650 * dt;
        n.y += n.vy * dt;
        if (n.y >= BY) {
          n.y = BY;
          n.vy = 0;
          n.st = 0;
          setLiveStage('feed');
        }
        continue;
      }
      if (n.st === 0) {
        n.x += v * dt;
        if (!n.ir && n.x >= IRX) { n.ir = true; irDetect(n); }
        if (!n.m && n.x >= GX) { n.m = true; gate(n); }
        if (n.m && !n.wg && n.x >= 310) { setLiveStage('loadcell'); }
        if (!n.wg && n.x >= WX) { n.wg = true; weigh(n); }
        if (n.wg && n.x > 430 && n.x < PX[0]) {
          setLiveStage('encoder');
          encPulse = 0.25;
        }
        if (n.wg && n.g < 3 && n.x >= PX[n.g]) {
          n.st = 1;
          n.dl = 0.14;
          pu[n.g].t = 0.5;
          setLiveStage('gate');
        }
        if (n.wg && n.g === 3 && n.x >= 862) {
          n.st = 2;
          n.vy = 0;
          setLiveStage('gate');
        }
      } else if (n.st === 1) {
        if (n.dl > 0) n.dl -= dt;
        else {
          n.y += 300 * dt;
          if (n.y >= BIN + 24) land(n);
        }
      } else {
        n.vy += 700 * dt;
        n.y += n.vy * dt;
        n.x = Math.min(n.x + v * dt * 0.4, 882);
        if (n.y >= BIN + 24) land(n);
      }
    }

    nuts = nuts.filter((n) => !n.done);
    pu.forEach((p) => { p.t = Math.max(0, p.t - dt); });
    for (let i = 0; i < 4; i++) flash[i] = Math.max(0, flash[i] - dt * 2.5);
    irFlash = Math.max(0, irFlash - dt * 2.2);
    encPulse = Math.max(0, encPulse - dt * 2);
  }

  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  function beltDraw(x0, x1, edge) {
    const top = BY - BH / 2;
    ctx.fillStyle = '#A5B1C2';
    rr(x0, top, x1 - x0, BH, 6);
    ctx.fill();
    ctx.save();
    rr(x0, top, x1 - x0, BH, 6);
    ctx.clip();
    ctx.strokeStyle = '#8392A7';
    ctx.lineWidth = 2;
    for (let x = x0 - 24 + off; x < x1; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + BH);
      ctx.stroke();
    }
    ctx.restore();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 2;
      rr(x0, top, x1 - x0, BH, 6);
      ctx.stroke();
    }
  }

  function txt(s, x, y, c, size, w) {
    ctx.fillStyle = c;
    ctx.font = `${w || 400} ${size || 13}px "IBM Plex Sans",system-ui,Arial,sans-serif`;
    ctx.fillText(s, x, y);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    const fg = '#162235', mut = '#4A5D78', ctl = '#102D5C', tl = '#1B6FE3', org = '#DD6322';
    const binCols = ['#1B6FE3', '#BA7517', '#D85A30', '#64748B'];

    // Raspberry Pi 5 Central Controller & Signal Links
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = mut;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(380, 36); ctx.lineTo(IRX, 68);
    ctx.moveTo(410, 36); ctx.lineTo(GX, 58);
    ctx.moveTo(445, 36); ctx.lineTo(WX, 100);
    ctx.moveTo(480, 36); ctx.lineTo(480, 46);
    ctx.moveTo(480, 46); ctx.lineTo(760, 46);
    ctx.moveTo(760, 46); ctx.lineTo(760, 100);
    PX.forEach((x) => {
      ctx.moveTo(x - 16, 46);
      ctx.lineTo(x - 16, 52);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = ctl;
    rr(330, 10, 240, 26, 6);
    ctx.fill();
    txt('Raspberry Pi 5 controller', 450, 28, '#FFFFFF', 13, 600);

    // Hopper with coconut pile
    ctx.fillStyle = '#A9B3AE';
    ctx.beginPath();
    ctx.moveTo(14, 48); ctx.lineTo(110, 48); ctx.lineTo(80, 98); ctx.lineTo(44, 98);
    ctx.closePath();
    ctx.fill();

    const wob = nuts.some((n) => n.st === 3) ? Math.sin(performance.now() / 60) * 1.2 : 0;
    const pile = [
      [36, 43], [54, 43], [72, 43], [90, 43], [45, 36], [63, 36], [81, 36],
      [28, 57], [46, 57], [64, 57], [82, 57], [97, 57],
      [36, 70], [54, 70], [72, 70], [89, 70],
      [44, 83], [62, 83], [79, 83], [62, 94]
    ];
    pile.forEach(([x, y]) => {
      ctx.fillStyle = '#7A4A22';
      ctx.strokeStyle = '#4A2C12';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x + wob, y, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#A06A3A';
      ctx.beginPath();
      ctx.ellipse(x + wob - 2, y - 2.5, 2.6, 1.7, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = '#88948E';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(12, 48); ctx.lineTo(112, 48);
    ctx.stroke();
    txt('Hopper', 62, 22, mut, 12.5, 600);

    // Belts: Feed belt, Weigh belt, Sort belt
    beltDraw(40, 300);
    beltDraw(305, 415, '#BA7517');
    beltDraw(425, 860);

    // IR Sensor on Feed Belt
    const top = BY - BH / 2;
    ctx.strokeStyle = irFlash > 0 ? org : tl;
    ctx.lineWidth = irFlash > 0 ? 2.5 : 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(IRX, top);
    ctx.lineTo(IRX, top + BH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = irFlash > 0 ? org : ctl;
    rr(IRX - 15, 70, 30, 18, 4);
    ctx.fill();
    txt('IR', IRX, 83, '#fff', 11, 600);
    txt('IR sensor', IRX, 196, mut, 12);

    // Camera at the size gate
    const inView = nuts.some((n) => n.st === 0 && Math.abs(n.x - GX) < 30);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = tl;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(GX - 10, 82); ctx.lineTo(GX - 32, top);
    ctx.moveTo(GX + 10, 82); ctx.lineTo(GX + 32, top);
    ctx.stroke();
    ctx.strokeRect(GX - 32, top, 64, BH);
    ctx.setLineDash([]);
    if (inView) {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = tl;
      ctx.fillRect(GX - 32, top, 64, BH);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = fg;
    rr(GX - 18, 58, 36, 24, 5);
    ctx.fill();
    ctx.fillStyle = tl;
    ctx.beginPath(); ctx.arc(GX, 70, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(GX, 70, 2.8, 0, Math.PI * 2); ctx.fill();

    // Load cell + HX711 amplifier
    ctx.fillStyle = '#BA7517';
    rr(WX - 24, 152, 48, 14, 3);
    ctx.fill();
    ctx.fillStyle = ctl;
    rr(WX - 26, 169, 52, 14, 3);
    ctx.fill();
    txt('HX711', WX, 180, '#fff', 10, 600);
    ctx.fillStyle = tl;
    [305, 415].forEach((x) => {
      rr(x - 3, 90, 6, 10, 2);
      ctx.fill();
    });

    // Encoder module on sort belt
    ctx.fillStyle = encPulse > 0 ? tl : ctl;
    rr(744, 150, 32, 16, 4);
    ctx.fill();
    txt('ENC', 760, 162, '#fff', 10, 600);

    txt('Feed belt', 92, 196, mut, 12);
    txt('Camera (size)', GX, 196, mut, 12);
    txt('Weigh belt + load cell', WX, 199, mut, 12);
    txt('Sort belt + encoder', 780, 196, mut, 12);

    // Three Push Gates / Servo Arms
    pu.forEach((p, i) => {
      const x = PX[i] - 16;
      const e = p.t > 0 ? Math.sin(Math.PI * (1 - p.t / 0.5)) : 0;
      const ang = e * 1.4;
      ctx.fillStyle = ctl;
      rr(x - 14, 68, 28, 22, 4);
      ctx.fill();
      ctx.fillRect(x - 4, 88, 8, 12);
      ctx.save();
      ctx.translate(x, 100);
      ctx.rotate(ang);
      ctx.fillStyle = org;
      ctx.fillRect(-4, -3, 46, 6);
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, 100, 3.5, 0, Math.PI * 2);
      ctx.fill();
      txt('Gate ' + GR[i], x, 63, mut, 11.5, 600);
    });

    // Collection Bins A, B, C & Review
    for (let i = 0; i < 4; i++) {
      const cx = BX[i], c = binCols[i];
      ctx.globalAlpha = 0.16 + flash[i] * 0.45;
      ctx.fillStyle = c;
      rr(cx - 36, BIN, 72, 62, 6);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      rr(cx - 36, BIN, 72, 62, 6);
      ctx.stroke();
      txt(GR[i], cx, BIN + 19, fg, i === 3 ? 13 : 16, 600);
      txt(String(cnt[i].n), cx, BIN + 46, fg, 18, 600);
    }

    // Moving Coconuts
    for (const n of nuts) {
      const rx = n.d / 10.5, ry = n.wd / 10.5;
      if (n.wg) {
        ctx.strokeStyle = binCols[n.g];
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(n.x, n.y, rx + 2.5, ry + 2.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#7A4A22';
      ctx.strokeStyle = '#4A2C12';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(n.x, n.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#A06A3A';
      ctx.beginPath();
      ctx.ellipse(n.x - rx * 0.3, n.y - ry * 0.35, rx * 0.35, ry * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      if (n.st === 0 && Math.abs(n.x - GX) < 30) {
        ctx.strokeStyle = tl;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(n.x - rx - 3, n.y - ry - 3, 2 * rx + 6, 2 * ry + 6);
        txt(`W ${(n.wd / 10).toFixed(1)} × H ${(n.d / 10).toFixed(1)} cm`, Math.max(n.x, 70), BY - BH / 2 - 8, fg, 12, 600);
      } else if (n.st === 0 && n.m && n.x < 845) {
        txt(n.wg ? `${(n.d / 10).toFixed(1)} cm, ${n.w} g` : `${(n.d / 10).toFixed(1)} cm`, n.x, BY - BH / 2 - 8, fg, 12, 600);
      }
    }
  }

  function loop(t) {
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    update(dt);
    if (currentPage === 'simulation') draw();
    requestAnimationFrame(loop);
  }

  // Water-drop Web Audio sound (preserved)
  let ac = null, snd = true;
  function ensureAudio() {
    try {
      if (!ac) {
        const A = window.AudioContext || window.webkitAudioContext;
        if (A) ac = new A();
      }
      if (ac && ac.state === 'suspended') ac.resume();
    } catch (_) {}
  }
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, ensureAudio));

  function drop(g) {
    if (!snd || !ac || ac.state !== 'running') return;
    const t = ac.currentTime, k = [1.25, 1, 0.85, 0.7][g];
    [[0, 0.22], [0.09, 0.08]].forEach(([d, a]) => {
      const o = ac.createOscillator(), v = ac.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(380 * k, t + d);
      o.frequency.exponentialRampToValueAtTime(1150 * k, t + d + 0.09);
      v.gain.setValueAtTime(0.0001, t + d);
      v.gain.exponentialRampToValueAtTime(a, t + d + 0.01);
      v.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28);
      o.connect(v);
      v.connect(ac.destination);
      o.start(t + d);
      o.stop(t + d + 0.3);
    });
  }

  function updateManualHints() {
    const sz = parseFloat($('manualSize').value);
    const wt = parseFloat($('manualWeight').value);
    const t = getCutoffs();
    if (!Number.isNaN(sz)) {
      const sr = sizeRank(sz * 10, t);
      const label = sr === 0 ? `Large (≥ ${(t.dl / 10).toFixed(1)} cm)` : (sr === 1 ? `Medium (${(t.dm / 10).toFixed(1)}–${(t.dl / 10 - 0.1).toFixed(1)} cm)` : `Small (< ${(t.dm / 10).toFixed(1)} cm)`);
      $('manualSizeHint').textContent = label;
    }
    if (!Number.isNaN(wt)) {
      const wr = weightRank(wt, t);
      const label = wr === 0 ? `Heavy (≥ ${t.wh} g)` : (wr === 1 ? `Medium (${t.wl}–${t.wh - 1} g)` : `Light (< ${t.wl} g)`);
      $('manualWeightHint').textContent = label;
    }
  }

  function initSimulationControls() {
    $('snd').onclick = () => {
      snd = !snd;
      ensureAudio();
      $('snd').textContent = 'Sound: ' + (snd ? 'on' : 'off');
      $('snd').setAttribute('aria-pressed', String(snd));
      if (snd && ac) ac.resume().then(() => drop(1));
    };

    $('go').textContent = run ? 'Pause' : 'Start';
    $('go').onclick = () => {
      run = !run;
      $('go').textContent = run ? 'Pause' : 'Resume';
    };

    $('rst').onclick = resetSimulationBatch;

    $('odd').onclick = () => {
      if (!run) { run = true; $('go').textContent = 'Pause'; }
      spawn(108, 380, true);
    };

    $('spd').oninput = (e) => {
      spd = +e.target.value;
      $('spdo').textContent = spd.toFixed(1) + '×';
    };

    function sync(e) {
      let wh = +$('wh').value, wl = +$('wl').value, dl = +$('dl').value, dm = +$('dm').value;
      const k = e && e.target.id;
      if (k === 'wh' && wh < wl + 10) { wl = wh - 10; $('wl').value = wl; }
      if (k === 'wl' && wl > wh - 10) { wh = wl + 10; $('wh').value = wh; }
      if (k === 'dl' && dl < dm + 0.19) { dm = +(dl - 0.2).toFixed(1); $('dm').value = dm; }
      if (k === 'dm' && dm > dl - 0.19) { dl = +(dm + 0.2).toFixed(1); $('dl').value = dl; }
      $('who').textContent = wh;
      $('wlo').textContent = wl;
      $('dlo').textContent = dl.toFixed(1);
      $('dmo').textContent = dm.toFixed(1);
      updateManualHints();
    }
    ['wh', 'wl', 'dl', 'dm'].forEach((k) => $(k).addEventListener('input', sync));
    sync();

    $('manualSize').addEventListener('input', updateManualHints);
    $('manualWeight').addEventListener('input', updateManualHints);
    updateManualHints();

    $('manualNutForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const sz = parseFloat($('manualSize').value);
      const wt = parseFloat($('manualWeight').value);
      if (Number.isNaN(sz) || Number.isNaN(wt)) return;
      if (!run) { run = true; $('go').textContent = 'Pause'; }
      spawn(Math.round(sz * 10), Math.round(wt), true);
    });

    document.querySelectorAll('.preset-row .btn-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('manualSize').value = btn.getAttribute('data-size');
        $('manualWeight').value = btn.getAttribute('data-weight');
        updateManualHints();
        if (!run) { run = true; $('go').textContent = 'Pause'; }
        spawn(Math.round(parseFloat($('manualSize').value) * 10), Math.round(parseFloat($('manualWeight').value)), true);
      });
    });

    $('btnSimToDash').addEventListener('click', () => navigateTo('dashboard'));
    $('btnSimToResults').addEventListener('click', () => navigateTo('results'));
  }

  // =========================================================================
  // Page 5: Farmer's Grading Slip, Exports (PDF / CSV / Print) & Impact
  // =========================================================================
  function renderResultsPage() {
    const batch = getActiveBatch();
    if (!batch || !session) return;

    const isBuyer = session.role === 'buyer';
    $('slipReportTitle').textContent = isBuyer ? 'Verified Lot Grading Slip' : "Farmer's Grading Slip";
    $('slipNameLabel').textContent = isBuyer ? 'Inspector / Buyer Name' : 'Farmer Name';
    $('slipFarmerInput').value = isBuyer
      ? `${session.name} (Buyer Inspection)`
      : `${session.name} (${session.maskedAadhaar})`;
    $('slipVillageInput').value = isBuyer ? batch.collectionPoint : batch.village;
    $('slipVillageInput').readOnly = isBuyer;
    $('slipBatchInput').value = batch.id;
    $('slipVarietyInput').value = batch.variety;
    $('slipDateInput').value = batch.updatedAt;

    const summary = computeSummary(batch.records);
    $('reportSlipBody').innerHTML = GR.map((g, i) => {
      const b = summary.bins[i];
      return `<tr>
        <td><span class="pill g${i}">${g}</span></td>
        <td class="n">${b.n}</td>
        <td class="n">${b.kg.toFixed(1)}</td>
        <td class="n">${b.n ? Math.round(b.g / b.n) : '–'}</td>
      </tr>`;
    }).join('') + `<tr>
      <td><b>Total</b></td>
      <td class="n"><b>${summary.totalN}</b></td>
      <td class="n"><b>${summary.totalKg.toFixed(1)}</b></td>
      <td class="n"><b>${summary.totalN ? summary.avgG : '–'}</b></td>
    </tr>`;

    renderFullRecordsTable();
  }

  function renderFullRecordsTable() {
    const batch = getActiveBatch();
    const filter = $('gradeFilter').value;
    const records = (batch ? batch.records : []).slice().reverse().filter((r) =>
      filter === 'all' ? true : String(r.g) === filter
    );

    $('fullRecordsBody').innerHTML = records.length
      ? records.map((r) => `<tr>
          <td>#${r.id}</td>
          <td class="n">${(r.d / 10).toFixed(1)}</td>
          <td>${SC[r.s]}</td>
          <td class="n">${r.w}</td>
          <td>${WC[r.wc]}</td>
          <td><span class="pill g${r.g}">${GR[r.g]}</span></td>
          <td>${r.why}</td>
        </tr>`).join('')
      : '<tr><td colspan="7" class="mut-sm">No coconut records match the selected grade filter.</td></tr>';
  }

  // Pure-JS valid single-page PDF 1.4 generator (no external dependencies)
  function downloadFarmerSlipPdf() {
    const batch = getActiveBatch();
    if (!batch || !session) return;
    const summary = computeSummary(batch.records);
    const isBuyer = session.role === 'buyer';

    const cleanAscii = (str) => String(str || '').replace(/[^\x20-\x7E]/g, '-');
    const escPdf = (str) => cleanAscii(str).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

    const lines = [];
    const addText = (x, y, text, font = 'F1', size = 11) => {
      lines.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escPdf(text)}) Tj ET`);
    };
    const addLine = (x1, y1, x2, y2) => {
      lines.push(`${x1} ${y1} m ${x2} ${y2} l S`);
    };

    // Header
    addText(48, 790, 'SMART COCONUT GRADING SYSTEM', 'F2', 16);
    addText(48, 772, isBuyer ? 'Verified Lot Grading Slip (Raspberry Pi 5 Record)' : "Official Farmer's Grading Slip", 'F1', 11);
    addLine(48, 762, 548, 762);

    // Metadata
    const entityLabel = isBuyer ? `Buyer Inspector: ${session.name}` : `Farmer Name: ${session.name} (${session.maskedAadhaar})`;
    const locLabel = isBuyer ? `Collection Point: ${batch.collectionPoint}` : `Village: ${batch.village}`;
    addText(48, 740, entityLabel, 'F1', 10.5);
    addText(48, 724, locLabel, 'F1', 10.5);
    addText(320, 740, `Batch / Lot: ${batch.id}`, 'F1', 10.5);
    addText(320, 724, `Coconut Type: ${batch.variety}`, 'F1', 10.5);
    addText(48, 708, `Date and Time: ${batch.updatedAt}`, 'F1', 10.5);
    addLine(48, 696, 548, 696);

    // Slip Summary Table Header
    addText(48, 676, 'Grade', 'F2', 11);
    addText(170, 676, 'Number of Nuts', 'F2', 11);
    addText(310, 676, 'Total Weight (kg)', 'F2', 11);
    addText(445, 676, 'Average Weight (g)', 'F2', 11);
    addLine(48, 668, 548, 668);

    let y = 648;
    GR.forEach((g, i) => {
      const b = summary.bins[i];
      addText(48, y, g, 'F2', 11);
      addText(185, y, String(b.n), 'F1', 11);
      addText(325, y, b.kg.toFixed(1), 'F1', 11);
      addText(465, y, b.n ? String(Math.round(b.g / b.n)) : '-', 'F1', 11);
      y -= 22;
    });
    addLine(48, y + 10, 548, y + 10);
    addText(48, y - 6, 'Total', 'F2', 11);
    addText(185, y - 6, String(summary.totalN), 'F2', 11);
    addText(325, y - 6, summary.totalKg.toFixed(1), 'F2', 11);
    addText(465, y - 6, summary.totalN ? String(summary.avgG) : '-', 'F2', 11);
    addLine(48, y - 16, 548, y - 16);

    // Recent Individual Nut Records (up to 16 rows)
    let ry = y - 42;
    addText(48, ry, 'Recent Individual Coconut Measurements (Latest 15)', 'F2', 11);
    ry -= 18;
    addText(48, ry, 'Nut #', 'F2', 9.5);
    addText(105, ry, 'Size (cm)', 'F2', 9.5);
    addText(180, ry, 'Size Class', 'F2', 9.5);
    addText(265, ry, 'Weight (g)', 'F2', 9.5);
    addText(345, ry, 'Weight Class', 'F2', 9.5);
    addText(445, ry, 'Grade', 'F2', 9.5);
    ry -= 14;
    const recSlice = batch.records.slice(-15);
    for (const r of recSlice) {
      addText(48, ry, '#' + r.id, 'F1', 9.5);
      addText(110, ry, (r.d / 10).toFixed(1), 'F1', 9.5);
      addText(180, ry, SC[r.s], 'F1', 9.5);
      addText(270, ry, String(r.w), 'F1', 9.5);
      addText(345, ry, WC[r.wc], 'F1', 9.5);
      addText(445, ry, GR[r.g], 'F2', 9.5);
      ry -= 14;
    }

    addText(48, 48, 'Generated by Smart Coconut Grading System (Raspberry Pi 5 + HX711 + Optical Camera).', 'F1', 9);

    const stream = lines.join('\n');
    const objects = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
      `6 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    ];

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objects) {
      offsets.push(pdf.length);
      pdf += obj;
    }
    const xrefPos = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

    const blob = new Blob([pdf], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Farmer_Grading_Slip_${batch.id}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportRecordsCsv() {
    const batch = getActiveBatch();
    if (!batch || !session) return;
    const summary = computeSummary(batch.records);
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    const rowsOut = [
      ['Smart Coconut Grading System - Batch Export'],
      ['Role', session.role.toUpperCase()],
      [session.role === 'buyer' ? 'Buyer' : 'Farmer', session.name],
      [session.role === 'buyer' ? 'Collection Point' : 'Village', session.role === 'buyer' ? batch.collectionPoint : batch.village],
      ['Batch / Lot', batch.id],
      ['Coconut Type', batch.variety],
      ['Date and Time', batch.updatedAt],
      [],
      ['SUMMARY BY GRADE'],
      ['Grade', 'Number of Nuts', 'Total Weight (kg)', 'Average Weight (g)'],
      ...GR.map((g, i) => {
        const b = summary.bins[i];
        return [g, b.n, b.kg.toFixed(1), b.n ? Math.round(b.g / b.n) : 0];
      }),
      ['Total', summary.totalN, summary.totalKg.toFixed(1), summary.avgG],
      [],
      ['INDIVIDUAL NUT RECORDS'],
      ['Nut ID', 'Size (cm)', 'Size Class', 'Weight (g)', 'Weight Class', 'Grade', 'Decision Reason', 'Timestamp'],
      ...batch.records.map((r) => [
        r.id, (r.d / 10).toFixed(1), SC[r.s], r.w, WC[r.wc], GR[r.g], r.why, r.ts
      ])
    ];

    const csv = rowsOut.map((line) => line.map(csvEsc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Coconut_Grading_Records_${batch.id}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function updateImpactCalculator() {
    const nutsCount = Math.max(0, parseFloat($('calcNuts').value) || 0);
    const gap = Math.max(0, parseFloat($('calcGap').value) || 0);
    const pct = Math.max(0, Math.min(100, parseFloat($('calcPct').value) || 0));
    const harvests = Math.max(0, parseFloat($('calcHarv').value) || 0);
    const perHarvest = Math.round(nutsCount * gap * (pct / 100));
    const annual = Math.round(perHarvest * harvests);
    $('calcOutput').innerHTML =
      `Per harvest: <strong>₹${perHarvest.toLocaleString('en-IN')}</strong> · ` +
      `Annual (illustrative): <strong>₹${annual.toLocaleString('en-IN')}</strong>`;
  }

  function initResultsActions() {
    $('btnResToSim').addEventListener('click', () => navigateTo('simulation'));
    $('btnResToDash').addEventListener('click', () => navigateTo('dashboard'));
    $('btnDownloadPdf').addEventListener('click', downloadFarmerSlipPdf);
    $('btnExportCsv').addEventListener('click', exportRecordsCsv);
    $('btnPrintSlip').addEventListener('click', () => window.print());
    $('gradeFilter').addEventListener('change', renderFullRecordsTable);

    $('slipVillageInput').addEventListener('input', () => {
      const batch = getActiveBatch();
      if (batch && session?.role === 'seller') {
        batch.village = $('slipVillageInput').value.trim() || 'Pollachi, Coimbatore';
        saveState();
      }
    });

    $('slipVarietyInput').addEventListener('change', () => {
      const batch = getActiveBatch();
      if (batch) {
        batch.variety = $('slipVarietyInput').value;
        saveState();
      }
    });

    ['calcNuts', 'calcGap', 'calcPct', 'calcHarv'].forEach((id) => {
      $(id).addEventListener('input', updateImpactCalculator);
    });
    updateImpactCalculator();
  }

  // =========================================================================
  // Topbar Global Navigation & Batch Management
  // =========================================================================
  function initGlobalNavigation() {
    $('btnNavBack').addEventListener('click', () => {
      const idx = PAGE_ORDER.indexOf(currentPage);
      if (idx > 0) navigateTo(PAGE_ORDER[idx - 1]);
    });

    $('btnNavHome').addEventListener('click', () => {
      if (!session) navigateTo('register');
      else if (!session.role) navigateTo('role');
      else navigateTo('dashboard');
    });

    $('btnSwitchRole').addEventListener('click', () => {
      if (session) navigateTo('role');
    });

    $('btnLogout').addEventListener('click', () => {
      session = null;
      sellerBatches = [];
      activeSellerBatchId = null;
      $('registerForm').reset();
      $('errName').textContent = '';
      $('errMobile').textContent = '';
      $('errAadhaar').textContent = '';
      saveState();
      navigateTo('register');
    });

    $('navBatchSelect').addEventListener('change', (e) => {
      const val = e.target.value;
      if (session?.role === 'buyer') activeBuyerLotId = val;
      else activeSellerBatchId = val;
      saveState();
      syncSimulationWithBatch();
      renderCurrentPage();
    });

    $('btnNewBatch').addEventListener('click', () => {
      if (!session || !session.role) return;
      if (session.role === 'buyer') {
        const nextNum = buyerLots.length + 109;
        const newLot = {
          id: `LOT-TN-${nextNum}`,
          collectionPoint: `Collection Yard #${buyerLots.length + 1}`,
          variety: 'Tall Variety (Mature Green)',
          updatedAt: nowFormatted(),
          verified: false,
          nextNutId: 1,
          records: []
        };
        buyerLots.push(newLot);
        activeBuyerLotId = newLot.id;
      } else {
        const b = createSellerBatch(sellerBatches.length + 1);
        sellerBatches.push(b);
        activeSellerBatchId = b.id;
      }
      saveState();
      updateHeaderAndStepBar();
      syncSimulationWithBatch();
      renderCurrentPage();
    });
  }

  // =========================================================================
  // Bootstrap
  // =========================================================================
  restoreSession();
  initGlobalNavigation();
  initRegistration();
  initRoleSelection();
  initDashboardActions();
  initSimulationControls();
  initResultsActions();

  window.addEventListener('hashchange', () => {
    const target = pageFromHash(window.location.hash);
    if (target && target !== currentPage) {
      navigateTo(target, false);
    }
  });

  // Start at appropriate page based on hash or restored session
  const initialHashPage = pageFromHash(window.location.hash);
  if (initialHashPage && canAccessPage(initialHashPage)) {
    if (session && session.role) syncSimulationWithBatch();
    navigateTo(initialHashPage, false);
  } else if (session && session.role) {
    syncSimulationWithBatch();
    navigateTo('dashboard');
  } else if (session) {
    navigateTo('role');
  } else {
    navigateTo('register');
  }

  requestAnimationFrame(loop);
})();
