/**
 * Orion Trading Bot — Main App Controller
 * Equivalent of MainActivity.kt + OrionViewModel.kt
 */

// ============================================================
// APP STATE (mirrors ViewModel + Room DB via LocalStorage)
// ============================================================
const AppState = (() => {
  const SIGNALS_KEY = 'orion_signals';
  const SETTINGS_KEY = 'orion_settings';

  const DEFAULT_SETTINGS = {
    scanIntervalSeconds: 60,
    telegramToken: '',
    telegramChatIds: '',
    minProbability: 70,
    isAutoScanning: true,
    isSoundEnabled: true,
    isTelegramEnabled: true,
    selectedSymbols: 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,DOGEUSDT,XRPUSDT,ADAUSDT',
    tradingStyle: 'NORMAL',
    isInstantEntryEnabled: false,
    isCancelIfExceedsTargetEnabled: true,
    isVolumeFilterEnabled: false,
    minVolumeRatio: 0.8,
    isVwapFilterEnabled: false,
    is4hBuyersFilterEnabled: false,
    min4hBuyersPercentage: 60,
    isMarketCapFilterEnabled: false,
    isPriceFilterEnabled: false,
    priceFilterType: 'GREATER',
    priceThreshold: 1.0,
    isSmcEnabled: true,
    isFibonacciEnabled: true,
    isSupplyDemandEnabled: true,
    isLiquidationEnabled: true,
    isGannSquareOfNineEnabled: true,
    isGannPriceAngleEnabled: true,
    isWyckoffEnabled: true,
    isSmartLiquiditySweepEnabled: true,
    strategyPreset: 'ALL_COMBINED',
    allowMultipleActiveSignals: false,
    replaceWeakerPendingSignals: false,
    isSingleCoinModeEnabled: false,
    singleCoinSymbol: 'BTCUSDT',
    okxApiKey: '',
    okxApiSecret: '',
    okxPassphrase: '',
    okxIsTestnet: true,
    okxIsAutoTradingEnabled: false,
    okxLeverage: 10,
    okxVolumeUsdt: 10,
    okxVolumeType: 'USDT',
    okxVolumePercent: 10,
    okxMarginMode: 'cross',
    okxIsMaxLeverageEnabled: false,
    isOkxDataIntegrationEnabled: false,
    isAdaptiveStopLossEnabled: false,
    adaptiveStopLossLimitUsdt: 1.0,
    isFilterOnlyOkxCoinsEnabled: false,
    isLiquiditySupportEnabled: false,
    isLiquidityLimitEnabled: false,
    liquidityLimitCount: 10,
    isFilterHighVolatilityEnabled: false,
    isFilterSidewaysEnabled: false,
    isMarketMakerModeEnabled: false,
    isFilterMemeCoinsEnabled: false,
    isNoStopLossModeEnabled: false
  };

  // Logs
  const logs = [];

  function getSettings() {
    try {
      const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return { ...DEFAULT_SETTINGS, ...stored };
    } catch { return { ...DEFAULT_SETTINGS }; }
  }

  function saveSettings(partial) {
    const current = getSettings();
    const updated = { ...current, ...partial };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
    return updated;
  }

  function getSignals() {
    try {
      return JSON.parse(localStorage.getItem(SIGNALS_KEY) || '[]');
    } catch { return []; }
  }

  function saveSignals(signals) {
    localStorage.setItem(SIGNALS_KEY, JSON.stringify(signals));
  }

  function addSignal(data) {
    const signals = getSignals();
    const sig = {
      id: Date.now() + Math.random(),
      timestamp: Date.now(),
      updateTimestamp: Date.now(),
      currentPrice: data.currentPrice || data.entryPrice,
      lastNotifiedStatus: '',
      replacementReason: '',
      ...data
    };
    signals.unshift(sig);
    if (signals.length > 1000) signals.length = 1000;
    saveSignals(signals);
    UI.refreshSignals();
    UI.updateSignalsBadge();
    return sig;
  }

  function updateSignalStatus(id, newStatus, price, replacementReason = '') {
    const signals = getSignals();
    const idx = signals.findIndex(s => s.id === id);
    if (idx >= 0) {
      signals[idx].status = newStatus;
      signals[idx].updateTimestamp = Date.now();
      if (price) signals[idx].currentPrice = price;
      if (replacementReason) signals[idx].replacementReason = replacementReason;
    }
    saveSignals(signals);
    UI.refreshSignals();
    UI.updateSignalsBadge();
  }

  function updateSignalCurrentPrice(id, price) {
    const signals = getSignals();
    const idx = signals.findIndex(s => s.id === id);
    if (idx >= 0) {
      signals[idx].currentPrice = price;
    }
    saveSignals(signals);
    // Refresh signal cards to show floating PnL (throttled)
    UI.refreshCurrentPrices();
  }

  function clearSignals() {
    saveSignals([]);
    UI.refreshSignals();
    UI.updateSignalsBadge();
  }

  function addLog(msg, type = '') {
    logs.unshift({ msg, type, t: Date.now() });
    if (logs.length > 200) logs.length = 200;
    UI.appendLog(msg, type);
  }

  function getLogs() { return logs; }

  return {
    getSettings, saveSettings,
    getSignals, addSignal, updateSignalStatus, updateSignalCurrentPrice, clearSignals,
    addLog, getLogs
  };
})();

// ============================================================
// UI CONTROLLER
// ============================================================
const UI = (() => {
  let currentPage = 'dashboard';
  let currentSignalFilter = 'ALL';
  let currentSearchTerm = '';
  let priceRefreshThrottle = null;

  function navigate(page) {
    // Hide all pages
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.getElementById(`page-${page}`)?.classList.add('active');
    document.getElementById(`nav-${page}`)?.classList.add('active');
    currentPage = page;
    // Close mobile sidebar
    document.getElementById('sidebar')?.classList.remove('open');
  }

  function formatPrice(p) {
    if (!p && p !== 0) return '--';
    if (p >= 10000) return p.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (p >= 1000) return p.toFixed(2);
    if (p >= 1) return p.toFixed(4);
    if (p >= 0.01) return p.toFixed(5);
    if (p >= 0.001) return p.toFixed(6);
    return p.toFixed(8);
  }

  function timeAgo(ts) {
    const diff = Date.now() - ts;
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return `منذ ${m} دقيقة`;
    const h = Math.floor(m / 60);
    if (h < 24) return `منذ ${h} ساعة`;
    return `منذ ${Math.floor(h / 24)} يوم`;
  }

  function getStatusBadge(status) {
    const map = {
      'ACTIVE': '<span class="signal-status-badge badge-active">نشطة ⚡</span>',
      'PENDING': '<span class="signal-status-badge badge-pending">معلقة ⏳</span>',
      'HIT_TP': '<span class="signal-status-badge badge-tp">هدف ✅</span>',
      'HIT_SL': '<span class="signal-status-badge badge-sl">ستوب 🔴</span>',
      'CANCELLED': '<span class="signal-status-badge badge-cancelled">ملغاة ❌</span>',
      'REPLACED': '<span class="signal-status-badge badge-replaced">مستبدلة 🔄</span>'
    };
    return map[status] || status;
  }

  function getCardClass(sig) {
    const classes = [`signal-card ${sig.side.toLowerCase()}`];
    if (sig.status === 'ACTIVE') classes.push('active-card');
    if (sig.status === 'HIT_TP') classes.push('tp-card');
    if (sig.status === 'HIT_SL') classes.push('sl-card');
    return classes.join(' ');
  }

  function calcPnL(sig) {
    if (!sig.currentPrice || !sig.entryPrice) return null;
    const diff = sig.side === 'Long'
      ? sig.currentPrice - sig.entryPrice
      : sig.entryPrice - sig.currentPrice;
    const pct = (diff / sig.entryPrice) * 100;
    return { diff, pct };
  }

  function renderSignalCard(sig) {
    const pnl = calcPnL(sig);
    const pnlHTML = pnl ? `
      <span class="signal-pnl ${pnl.diff >= 0 ? 'positive' : 'negative'}">
        ${pnl.diff >= 0 ? '+' : ''}${pnl.pct.toFixed(2)}%
      </span>` : '';
    const settings = AppState.getSettings();
    const canExecuteOkx = settings.okxApiKey && (sig.status === 'PENDING' || sig.status === 'ACTIVE');

    return `
    <div class="${getCardClass(sig)}" id="sig-${sig.id.toString().replace('.', '_')}">
      <div class="signal-header">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="signal-symbol">${sig.symbol}</span>
          <span class="signal-side-badge ${sig.side.toLowerCase()}">${sig.side === 'Long' ? '📈 Long' : '📉 Short'}</span>
          <span class="quality-badge quality-${sig.quality}">${sig.quality}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          ${pnlHTML}
          ${getStatusBadge(sig.status)}
        </div>
      </div>

      <div class="signal-prices">
        <div class="signal-price-item">
          <div class="signal-price-label">الدخول</div>
          <div class="signal-price-value">${formatPrice(sig.entryPrice)}</div>
        </div>
        <div class="signal-price-item">
          <div class="signal-price-label">الهدف TP</div>
          <div class="signal-price-value green">${formatPrice(sig.takeProfit)}</div>
        </div>
        <div class="signal-price-item">
          <div class="signal-price-label">الوقف SL</div>
          <div class="signal-price-value red">${sig.stopLoss > 0 ? formatPrice(sig.stopLoss) : 'بدون وقف'}</div>
        </div>
      </div>

      <div class="signal-stats-row">
        <div class="signal-stat">السعر الحالي: <span>${formatPrice(sig.currentPrice)}</span></div>
        <div class="signal-stat">الاحتمالية: <span class="cyan">${sig.probability}%</span></div>
        <div class="signal-stat">R:R: <span>1:${sig.rr}</span></div>
        <div class="signal-stat">${timeAgo(sig.timestamp)}</div>
      </div>

      ${sig.replacementReason ? `<div class="signal-behavior" style="color:var(--purple)">${sig.replacementReason}</div>` : ''}

      <div class="signal-behavior" onclick="this.classList.toggle('expanded')">${sig.behavior || sig.volumeAnalysis || ''}</div>

      <div class="signal-actions">
        ${canExecuteOkx ? `<button class="btn btn-sm btn-success" onclick="manualExecuteOkx(${JSON.stringify(sig.id)})">⚡ تنفيذ OKX</button>` : ''}
        ${sig.status === 'PENDING' || sig.status === 'ACTIVE' ? `<button class="btn btn-sm btn-outline btn-danger" onclick="cancelSignal(${JSON.stringify(sig.id)})">❌ إلغاء</button>` : ''}
      </div>
    </div>`;
  }

  function refreshSignals() {
    if (typeof renderSignalsList === 'function') renderSignalsList();
    updateSignalsBadge();
  }

  function refreshCurrentPrices() {
    if (priceRefreshThrottle) return;
    priceRefreshThrottle = setTimeout(() => {
      if (currentPage === 'signals') refreshSignals();
      priceRefreshThrottle = null;
    }, 2000);
  }

  function updateSignalsBadge() {
    const activeCount = AppState.getSignals().filter(s => s.status === 'ACTIVE' || s.status === 'PENDING').length;
    const badge = document.getElementById('signals-badge');
    const mobileBadge = document.getElementById('mobile-signals-badge');
    if (badge) { badge.style.display = activeCount > 0 ? 'flex' : 'none'; badge.textContent = activeCount; }
    if (mobileBadge) { mobileBadge.style.display = activeCount > 0 ? 'flex' : 'none'; mobileBadge.textContent = activeCount; }
    el('active-signals-count').textContent = activeCount;
  }

  function appendLog(msg, type = '') {
    const terminal = document.getElementById('log-terminal');
    if (!terminal) return;
    const line = document.createElement('div');
    line.className = 'terminal-line' + (type === 'error' ? ' error' : type === 'success' ? ' success' : type === 'warn' ? ' warn' : '');
    line.textContent = msg;
    terminal.appendChild(line);
    // Keep last 200 lines
    while (terminal.children.length > 200) terminal.removeChild(terminal.firstChild);
    terminal.scrollTop = terminal.scrollHeight;
  }

  function el(id) { return document.getElementById(id) || { textContent: '', style: {}, checked: false, value: '' }; }

  function loadSettingsToUI() {
    const s = AppState.getSettings();
    // Telegram
    el('tg-token').value = s.telegramToken || '';
    el('tg-chat-ids').value = s.telegramChatIds || '';
    el('tg-enabled-toggle').checked = s.isTelegramEnabled !== false;
    // Scanner
    el('min-prob-range').value = s.minProbability;
    el('min-prob-display').textContent = s.minProbability + '%';
    el('trading-style-select').value = s.tradingStyle || 'NORMAL';
    el('instant-entry-toggle').checked = s.isInstantEntryEnabled || false;
    el('multi-signal-toggle').checked = s.allowMultipleActiveSignals || false;
    el('replace-weak-toggle').checked = s.replaceWeakerPendingSignals || false;
    // Coins
    el('single-coin-toggle').checked = s.isSingleCoinModeEnabled || false;
    el('single-coin-symbol').value = s.singleCoinSymbol || 'BTCUSDT';
    el('selected-symbols').value = s.selectedSymbols || 'BTCUSDT,ETHUSDT,SOLUSDT';
    document.getElementById('single-coin-input').style.display = s.isSingleCoinModeEnabled ? 'block' : 'none';
    el('liquidity-limit-toggle').checked = s.isLiquidityLimitEnabled || false;
    el('liquidity-limit-count').value = s.liquidityLimitCount || 10;
    // Strategies
    el('strategy-preset-select').value = s.strategyPreset || 'ALL_COMBINED';
    el('smc-toggle').checked = s.isSmcEnabled !== false;
    el('fib-toggle').checked = s.isFibonacciEnabled !== false;
    el('sd-toggle').checked = s.isSupplyDemandEnabled !== false;
    el('liq-toggle').checked = s.isLiquidationEnabled !== false;
    el('gann-sq-toggle').checked = s.isGannSquareOfNineEnabled !== false;
    el('gann-angle-toggle').checked = s.isGannPriceAngleEnabled !== false;
    el('wyckoff-toggle').checked = s.isWyckoffEnabled !== false;
    el('smart-sweep-toggle').checked = s.isSmartLiquiditySweepEnabled !== false;
    // Advanced
    el('vol-filter-toggle').checked = s.isVolumeFilterEnabled || false;
    el('vol-min-ratio').value = s.minVolumeRatio || 0.8;
    document.getElementById('vol-filter-row').style.display = s.isVolumeFilterEnabled ? 'block' : 'none';
    el('vwap-filter-toggle').checked = s.isVwapFilterEnabled || false;
    el('buyers-filter-toggle').checked = s.is4hBuyersFilterEnabled || false;
    el('buyers-min-pct').value = s.min4hBuyersPercentage || 60;
    document.getElementById('buyers-filter-row').style.display = s.is4hBuyersFilterEnabled ? 'block' : 'none';
    el('mcap-filter-toggle').checked = s.isMarketCapFilterEnabled || false;
    el('price-filter-toggle').checked = s.isPriceFilterEnabled || false;
    el('high-vol-filter-toggle').checked = s.isFilterHighVolatilityEnabled || false;
    el('sideways-filter-toggle').checked = s.isFilterSidewaysEnabled || false;
    el('meme-filter-toggle').checked = s.isFilterMemeCoinsEnabled || false;
    el('mm-mode-toggle').checked = s.isMarketMakerModeEnabled || false;
    el('no-sl-toggle').checked = s.isNoStopLossModeEnabled || false;
    // OKX
    el('okx-api-key').value = s.okxApiKey || '';
    el('okx-api-secret').value = s.okxApiSecret || '';
    el('okx-passphrase').value = s.okxPassphrase || '';
    el('okx-testnet-toggle').checked = s.okxIsTestnet !== false;
    el('okx-testnet-label').textContent = s.okxIsTestnet !== false ? 'Testnet' : 'Live';
    el('auto-trading-toggle').checked = s.okxIsAutoTradingEnabled || false;
    el('okx-data-toggle').checked = s.isOkxDataIntegrationEnabled || false;
    el('okx-margin-mode').value = s.okxMarginMode || 'cross';
    el('okx-leverage').value = s.okxLeverage || 10;
    el('okx-volume-usdt').value = s.okxVolumeUsdt || 10;
    el('okx-volume-pct').value = s.okxVolumePercent || 10;
    el('okx-max-leverage-toggle').checked = s.okxIsMaxLeverageEnabled || false;
    el('adaptive-sl-toggle').checked = s.isAdaptiveStopLossEnabled || false;
    el('adaptive-sl-limit').value = s.adaptiveStopLossLimitUsdt || 1;
    document.getElementById('adaptive-sl-limit-row').style.display = s.isAdaptiveStopLossEnabled ? 'block' : 'none';
    el('okx-filter-toggle').checked = s.isFilterOnlyOkxCoinsEnabled || false;
    el('liquidity-support-toggle').checked = s.isLiquiditySupportEnabled || false;
    // Scanner interval select
    el('scan-interval-select').value = String(s.scanIntervalSeconds || 60);
    el('auto-scan-toggle').checked = s.isAutoScanning !== false;
    // AI params
    el('ai-rr-mult').value = AiModelBrain.getRrMultiplier();
    el('ai-sl-mult').value = AiModelBrain.getSlMultiplier();
    el('ai-min-prob-offset').value = AiModelBrain.getMinProbabilityOffset();
    el('ai-em-bias').value = AiModelBrain.getEmBias();
    el('ai-enabled-toggle').checked = AiModelBrain.isAiEnabled();
  }

  return {
    navigate, formatPrice, refreshSignals, refreshCurrentPrices,
    updateSignalsBadge, appendLog, loadSettingsToUI, el
  };
})();

// ============================================================
// NAVIGATION
// ============================================================
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => {
    const page = item.dataset.page;
    if (page) UI.navigate(page);
  });
});

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

// ============================================================
// SCANNER CONTROLS
// ============================================================
let scannerRunning = false;

function toggleScanner() {
  if (scannerRunning) {
    OrionScanner.stopScanner();
    scannerRunning = false;
    UI.el('btn-toggle-scan').textContent = '▶ تشغيل الفحص';
    UI.el('btn-toggle-scan').className = 'btn btn-primary';
    UI.el('scanner-status-dot').className = 'status-dot';
    UI.el('scan-status-text').textContent = 'الفاحص متوقف';
    document.getElementById('scanner-pulse').classList.remove('visible');
  } else {
    OrionScanner.startScanner();
    scannerRunning = true;
    UI.el('btn-toggle-scan').textContent = '⏹ إيقاف الفحص';
    UI.el('btn-toggle-scan').className = 'btn btn-danger';
    UI.el('scanner-status-dot').className = 'status-dot active';
    UI.el('scan-status-text').textContent = 'الفاحص يعمل الآن';
    document.getElementById('scanner-pulse').classList.add('visible');
  }
}

function doQuickScan() {
  OrionScanner.quickScan();
  showToast('⚡ بدء فحص خاطف...', 'info');
}

function onAutoScanToggle(checked) {
  AppState.saveSettings({ isAutoScanning: checked });
}

function onScanIntervalChange(val) {
  AppState.saveSettings({ scanIntervalSeconds: parseInt(val) });
  showToast(`تم تغيير فاصل الفحص إلى ${val} ثانية`, 'info');
}

function clearLogs() {
  const terminal = document.getElementById('log-terminal');
  if (terminal) { terminal.innerHTML = '<div class="terminal-line dim">⬛ تم مسح السجل.</div>'; }
}

// ============================================================
// SCANNER EVENTS
// ============================================================
OrionScanner.on('log', ({ msg, type }) => { /* handled by AppState.addLog */ });
OrionScanner.on('working', (working) => {
  if (working) {
    UI.el('scan-status-text').textContent = 'جاري الفحص الآن...';
  } else {
    UI.el('scan-status-text').textContent = scannerRunning ? 'ينتظر الدورة القادمة' : 'الفاحص متوقف';
  }
});
OrionScanner.on('countdown', (cd) => {
  UI.el('countdown-display').textContent = cd > 0 ? `${cd}ث` : '--';
});
OrionScanner.on('sentiment', (s) => {
  UI.el('fg-value').textContent = s.fearGreedValue;
  UI.el('fg-label').textContent = s.fearGreedClassification;
  const fgBar = document.getElementById('fg-bar');
  if (fgBar) fgBar.style.width = `${s.fearGreedValue}%`;
  UI.el('mt-value').textContent = s.marketTrendValue + '%';
  UI.el('mt-label').textContent = s.marketTrendClassification;
  const mtBar = document.getElementById('mt-bar');
  if (mtBar) mtBar.style.width = `${s.marketTrendValue}%`;
});

// ============================================================
// SIGNALS PAGE
// ============================================================
let _signalFilter = 'ALL';
let _searchTerm = '';

function filterSignals(filter, btn) {
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  _signalFilter = filter;
  renderSignalsList();
}

function searchSignals(term) {
  _searchTerm = term;
  renderSignalsList();
}

function renderSignalsList() {
  const allSignals = AppState.getSignals();
  let filtered = allSignals;
  if (_signalFilter !== 'ALL') filtered = filtered.filter(s => s.status === _signalFilter);
  if (_searchTerm) filtered = filtered.filter(s => s.symbol.toLowerCase().includes(_searchTerm.toLowerCase()));

  const container = document.getElementById('signals-list');
  const empty = document.getElementById('signals-empty');
  if (!container) return;

  if (filtered.length === 0) {
    if (empty) empty.style.display = 'block';
    container.querySelectorAll('.signal-card').forEach(c => c.remove());
  } else {
    if (empty) empty.style.display = 'none';
    container.innerHTML = filtered.map(sig => renderSignalCardFull(sig)).join('');
  }

  // Update win rate stats
  const tp = allSignals.filter(s => s.status === 'HIT_TP').length;
  const sl = allSignals.filter(s => s.status === 'HIT_SL').length;
  const total = allSignals.length;
  const wr = total > 0 ? (tp / total * 100) : 0;
  UI.el('wr-total').textContent = total;
  UI.el('wr-tp').textContent = tp;
  UI.el('wr-sl').textContent = sl;
  UI.el('wr-rate').textContent = total > 0 ? `${wr.toFixed(1)}%` : '--';
  const wrBar = document.getElementById('wr-progress');
  if (wrBar) wrBar.style.width = `${wr}%`;
}

function renderSignalCardFull(sig) {
  const formatP = UI.formatPrice.bind(UI);
  const pnl = sig.currentPrice && sig.entryPrice ?
    (sig.side === 'Long' ? sig.currentPrice - sig.entryPrice : sig.entryPrice - sig.currentPrice) : null;
  const pnlPct = pnl !== null ? (pnl / sig.entryPrice * 100) : null;
  const pnlHTML = pnlPct !== null ? `<span class="signal-pnl ${pnlPct >= 0 ? 'positive' : 'negative'}">${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%</span>` : '';

  const statusMap = {
    'ACTIVE': '<span class="signal-status-badge badge-active">نشطة ⚡</span>',
    'PENDING': '<span class="signal-status-badge badge-pending">معلقة ⏳</span>',
    'HIT_TP': '<span class="signal-status-badge badge-tp">هدف ✅</span>',
    'HIT_SL': '<span class="signal-status-badge badge-sl">ستوب 🔴</span>',
    'CANCELLED': '<span class="signal-status-badge badge-cancelled">ملغاة ❌</span>',
    'REPLACED': '<span class="signal-status-badge badge-replaced">مستبدلة 🔄</span>'
  };
  const statusBadge = statusMap[sig.status] || sig.status;
  const cardClass = `signal-card ${sig.side.toLowerCase()} ${sig.status === 'ACTIVE' ? 'active-card' : sig.status === 'HIT_TP' ? 'tp-card' : sig.status === 'HIT_SL' ? 'sl-card' : ''}`;
  const settings = AppState.getSettings();
  const canOkx = settings.okxApiKey && (sig.status === 'PENDING' || sig.status === 'ACTIVE');
  const canCancel = sig.status === 'PENDING' || sig.status === 'ACTIVE';

  function timeAgo(ts) {
    const d = Date.now() - ts, m = Math.floor(d / 60000);
    if (m < 1) return 'الآن'; if (m < 60) return `منذ ${m}د`; if (m < 1440) return `منذ ${Math.floor(m/60)}س`; return `منذ ${Math.floor(m/1440)}ي`;
  }

  return `<div class="${cardClass}">
    <div class="signal-header">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="signal-symbol">${sig.symbol}</span>
        <span class="signal-side-badge ${sig.side.toLowerCase()}">${sig.side === 'Long' ? '📈 Long' : '📉 Short'}</span>
        <span class="quality-badge quality-${sig.quality}">${sig.quality || 'B'}</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px">${pnlHTML}${statusBadge}</div>
    </div>
    <div class="signal-prices">
      <div class="signal-price-item"><div class="signal-price-label">الدخول</div><div class="signal-price-value">${formatP(sig.entryPrice)}</div></div>
      <div class="signal-price-item"><div class="signal-price-label">الهدف TP</div><div class="signal-price-value green">${formatP(sig.takeProfit)}</div></div>
      <div class="signal-price-item"><div class="signal-price-label">الوقف SL</div><div class="signal-price-value red">${sig.stopLoss > 0 ? formatP(sig.stopLoss) : 'بدون'}</div></div>
    </div>
    <div class="signal-stats-row">
      <div class="signal-stat">السعر: <span>${formatP(sig.currentPrice)}</span></div>
      <div class="signal-stat">الاحتمالية: <span class="cyan">${sig.probability}%</span></div>
      <div class="signal-stat">R:R: <span>1:${sig.rr}</span></div>
      <div class="signal-stat text2">${timeAgo(sig.timestamp)}</div>
    </div>
    ${sig.replacementReason ? `<div class="signal-behavior" style="color:var(--purple);max-height:none">${sig.replacementReason}</div>` : ''}
    <div class="signal-behavior" onclick="this.classList.toggle('expanded')">${(sig.behavior || sig.volumeAnalysis || '').substring(0, 600)}</div>
    <div class="signal-actions">
      ${canOkx ? `<button class="btn btn-sm btn-success" onclick="manualExecuteOkx('${sig.id}')">⚡ تنفيذ OKX</button>` : ''}
      ${canCancel ? `<button class="btn btn-sm btn-outline btn-danger" onclick="cancelSignal('${sig.id}')">❌ إلغاء</button>` : ''}
    </div>
  </div>`;
}

function clearAllSignals() {
  showConfirm('مسح جميع الإشارات', 'هل أنت متأكد من مسح جميع الإشارات؟ لا يمكن التراجع.', () => {
    AppState.clearSignals();
    renderSignalsList();
    UI.updateSignalsBadge();
    showToast('تم مسح جميع الإشارات', 'info');
  });
}

function cancelSignal(id) {
  AppState.updateSignalStatus(id, 'CANCELLED', null);
  renderSignalsList();
  UI.updateSignalsBadge();
  showToast('تم إلغاء الإشارة', 'info');
}

async function manualExecuteOkx(sigId) {
  const sig = AppState.getSignals().find(s => String(s.id) === String(sigId));
  if (!sig) return;
  const settings = AppState.getSettings();
  if (!settings.okxApiKey) { showToast('يرجى إدخال بيانات OKX API أولاً', 'error'); return; }
  showToast('⚡ جاري تنفيذ الصفقة على OKX...', 'info');
  try {
    const result = await OkxClient.placeOrder(
      { apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet, okxLeverage: settings.okxLeverage, okxMarginMode: settings.okxMarginMode },
      { symbol: sig.symbol, side: sig.side === 'Long' ? 'buy' : 'sell', entryPrice: sig.entryPrice, stopLoss: sig.stopLoss, takeProfit: sig.takeProfit, quantityUsdt: settings.okxVolumeUsdt || 10, isMarketOrder: sig.status === 'ACTIVE' }
    );
    showToast(result.ok ? `✅ ${result.msg}` : `❌ ${result.msg}`, result.ok ? 'success' : 'error');
  } catch (e) { showToast('❌ خطأ في تنفيذ الصفقة', 'error'); }
}

// ============================================================
// OKX PAGE
// ============================================================
function saveOkxSettings() {
  const s = AppState.getSettings();
  const volType = document.querySelector('input[name="volume-type"]:checked')?.value || 'USDT';
  AppState.saveSettings({
    okxApiKey: UI.el('okx-api-key').value,
    okxApiSecret: UI.el('okx-api-secret').value,
    okxPassphrase: UI.el('okx-passphrase').value,
    okxIsTestnet: UI.el('okx-testnet-toggle').checked,
    okxIsAutoTradingEnabled: UI.el('auto-trading-toggle').checked,
    isOkxDataIntegrationEnabled: UI.el('okx-data-toggle').checked,
    okxMarginMode: UI.el('okx-margin-mode').value,
    okxLeverage: parseInt(UI.el('okx-leverage').value) || 10,
    okxVolumeType: volType,
    okxVolumeUsdt: parseFloat(UI.el('okx-volume-usdt').value) || 10,
    okxVolumePercent: parseFloat(UI.el('okx-volume-pct').value) || 10,
    okxIsMaxLeverageEnabled: UI.el('okx-max-leverage-toggle').checked,
    isAdaptiveStopLossEnabled: UI.el('adaptive-sl-toggle').checked,
    adaptiveStopLossLimitUsdt: parseFloat(UI.el('adaptive-sl-limit').value) || 1,
    isFilterOnlyOkxCoinsEnabled: UI.el('okx-filter-toggle').checked,
    isLiquiditySupportEnabled: UI.el('liquidity-support-toggle').checked
  });
  const testnet = UI.el('okx-testnet-toggle').checked;
  UI.el('okx-testnet-label').textContent = testnet ? 'Testnet' : 'Live';
  document.getElementById('adaptive-sl-limit-row').style.display = UI.el('adaptive-sl-toggle').checked ? 'block' : 'none';
}

async function testOkxConnection() {
  const settings = AppState.getSettings();
  if (!settings.okxApiKey || !settings.okxApiSecret || !settings.okxPassphrase) {
    showToast('يرجى إدخال بيانات API أولاً', 'error'); return;
  }
  UI.el('btn-test-okx').textContent = '⏳ جاري الاختبار...';
  UI.el('btn-test-okx').disabled = true;
  const resultDiv = document.getElementById('okx-test-result');
  resultDiv.style.display = 'none';
  try {
    const okxSettings = { apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet };
    const result = await OkxClient.testConnection(okxSettings);
    resultDiv.style.display = 'block';
    resultDiv.className = result.ok ? 'okx-test-success' : 'okx-test-error';
    resultDiv.textContent = (result.ok ? '✅ ' : '❌ ') + result.msg;
    showToast(result.ok ? '✅ تم الاتصال بنجاح!' : '❌ فشل الاتصال', result.ok ? 'success' : 'error');
  } catch (e) {
    resultDiv.style.display = 'block';
    resultDiv.className = 'okx-test-error';
    resultDiv.textContent = '❌ ' + e.message;
  }
  UI.el('btn-test-okx').textContent = '🔌 اختبار الاتصال بـ OKX';
  UI.el('btn-test-okx').disabled = false;
}

function onAutoTradingToggle(checked) {
  AppState.saveSettings({ okxIsAutoTradingEnabled: checked });
  showToast(checked ? '⚡ تم تفعيل التداول الآلي' : '⏸ تم إيقاف التداول الآلي', 'info');
}

async function refreshOkxBalance() {
  const settings = AppState.getSettings();
  if (!settings.okxApiKey) { showToast('أدخل بيانات API أولاً', 'error'); return; }
  try {
    const info = await OkxClient.fetchAccountInfo({ apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet });
    UI.el('okx-total-balance').textContent = info.totalEquity.toFixed(2) + ' USDT';
    UI.el('okx-available-balance').textContent = info.availableBalance.toFixed(2) + ' USDT';
    const uplEl = UI.el('okx-unrealized-pnl');
    uplEl.textContent = (info.unrealizedPnl >= 0 ? '+' : '') + info.unrealizedPnl.toFixed(2) + ' USDT';
    uplEl.className = 'balance-value ' + (info.unrealizedPnl >= 0 ? 'green' : 'red');
  } catch (e) { showToast('فشل تحديث الرصيد: ' + e.message, 'error'); }
}

async function refreshOkxPositions() {
  const settings = AppState.getSettings();
  if (!settings.okxApiKey) return;
  try {
    const positions = await OkxClient.fetchActivePositions({ apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet });
    const container = document.getElementById('okx-positions-list');
    const empty = document.getElementById('positions-empty');
    if (positions.length === 0) {
      empty.style.display = 'block';
      container.querySelectorAll('.position-card').forEach(c => c.remove());
    } else {
      empty.style.display = 'none';
      const posHTML = positions.map(p => `
        <div class="position-card">
          <div class="position-header">
            <span class="position-sym">${p.instId} <span class="signal-side-badge ${p.posSide === 'long' ? 'long' : 'short'}" style="margin-right:8px">${p.posSide === 'long' ? '📈 Long' : '📉 Short'}</span></span>
            <span class="position-pnl ${p.upl >= 0 ? 'pos' : 'neg'}">${p.upl >= 0 ? '+' : ''}${p.upl.toFixed(2)} USDT</span>
          </div>
          <div class="position-info">
            <div class="position-data">دخول: <span>${UI.formatPrice(p.avgPx)}</span></div>
            <div class="position-data">الحجم: <span>${p.pos} عقد</span></div>
            <div class="position-data">الرافعة: <span>${p.leverage}x</span></div>
          </div>
          <div class="signal-actions" style="margin-top:8px">
            <button class="btn btn-sm btn-outline btn-danger" onclick="closeOkxPosition('${p.instId}','${p.posSide}')">🔴 إغلاق المركز</button>
          </div>
        </div>`).join('');
      container.innerHTML = '<div id="positions-empty" style="display:none" class="empty-state-sm">لا توجد مراكز مفتوحة حالياً</div>' + posHTML;
    }
  } catch (e) { showToast('فشل تحديث المراكز: ' + e.message, 'error'); }
}

async function closeOkxPosition(instId, posSide) {
  const settings = AppState.getSettings();
  showConfirm('إغلاق المركز', `هل تريد إغلاق مركز ${instId} (${posSide})؟`, async () => {
    const result = await OkxClient.closePosition({ apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet }, instId, posSide);
    showToast(result.ok ? '✅ ' + result.msg : '❌ ' + result.msg, result.ok ? 'success' : 'error');
    if (result.ok) refreshOkxPositions();
  });
}

async function refreshOkxOrders() {
  const settings = AppState.getSettings();
  if (!settings.okxApiKey) return;
  try {
    const orders = await OkxClient.fetchPendingOrders({ apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet });
    const container = document.getElementById('okx-orders-list');
    const empty = document.getElementById('orders-empty');
    if (orders.length === 0) {
      empty.style.display = 'block';
      container.querySelectorAll('.position-card').forEach(c => c.remove());
    } else {
      empty.style.display = 'none';
      container.innerHTML = '<div id="orders-empty" style="display:none" class="empty-state-sm"></div>' + orders.map(o => `
        <div class="position-card">
          <div class="position-header">
            <span class="position-sym">${o.instId}</span>
            <span class="signal-side-badge ${o.posSide === 'long' ? 'long' : 'short'}">${o.side} ${o.posSide}</span>
          </div>
          <div class="position-info">
            <div class="position-data">السعر: <span>${UI.formatPrice(o.px)}</span></div>
            <div class="position-data">الحجم: <span>${o.sz}</span></div>
            <div class="position-data">الرافعة: <span>${o.lever}x</span></div>
          </div>
          <div class="signal-actions" style="margin-top:8px">
            <button class="btn btn-sm btn-outline btn-danger" onclick="cancelOkxOrder('${o.instId}','${o.ordId}')">❌ إلغاء الأمر</button>
          </div>
        </div>`).join('');
    }
  } catch (e) {}
}

async function cancelOkxOrder(instId, ordId) {
  const settings = AppState.getSettings();
  const result = await OkxClient.cancelOrder({ apiKey: settings.okxApiKey, apiSecret: settings.okxApiSecret, passphrase: settings.okxPassphrase, isTestnet: settings.okxIsTestnet }, instId, ordId);
  showToast(result.ok ? '✅ ' + result.msg : '❌ ' + result.msg, result.ok ? 'success' : 'error');
  if (result.ok) refreshOkxOrders();
}

// ============================================================
// AI PAGE
// ============================================================
function switchAiTab(tab, btn) {
  document.querySelectorAll('.seg-tab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.ai-tab-content').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById(`ai-tab-${tab}`)?.classList.add('active');
  if (tab === 'profiles') refreshCoinProfiles();
  if (tab === 'learning') refreshLearningList();
  if (tab === 'loop') refreshLoopTab();
}

function onAiToggle(checked) {
  AiModelBrain.setAiEnabled(checked);
  const badge = document.getElementById('ai-status-badge');
  if (badge) { badge.textContent = checked ? 'متصل بالشبكة العصبية ⚡' : 'متوقف مؤقتاً ⏸️'; badge.className = 'status-badge ' + (checked ? 'active' : 'inactive'); }
  showToast(checked ? '🧠 تم تفعيل حلقة التعلم' : '⏸ تم إيقاف المراقبة الذكية', 'info');
}

function saveAiParams() {
  AiModelBrain.setParams({
    rrMultiplier: parseFloat(UI.el('ai-rr-mult').value) || 1.5,
    slMultiplier: parseFloat(UI.el('ai-sl-mult').value) || 1.0,
    minProbOffset: parseInt(UI.el('ai-min-prob-offset').value) || 0,
    emBias: parseFloat(UI.el('ai-em-bias').value) || 1.0
  });
  showToast('تم حفظ معاملات الذكاء الاصطناعي', 'success');
}

function refreshAiDashboard() {
  const { totalTrades, tpCount, slCount } = AiModelBrain.getStatistics();
  const wr = AiModelBrain.getWinRate();
  UI.el('ai-total-trades').textContent = totalTrades;
  UI.el('ai-tp-count').textContent = tpCount;
  UI.el('ai-sl-count').textContent = slCount;
  const wrStr = wr.toFixed(1) + '%';
  UI.el('ai-win-rate').textContent = wrStr;
  UI.el('ai-wr-current').textContent = 'الحالي: ' + wrStr;
  const wrBar = document.getElementById('ai-wr-bar');
  if (wrBar) wrBar.style.width = wr + '%';
}

function refreshCoinProfiles() {
  const profiles = AiModelBrain.getCoinProfiles();
  const container = document.getElementById('coin-profiles-list');
  if (!container) return;
  if (profiles.length === 0) {
    container.innerHTML = '<div class="empty-state-sm">لا توجد ملفات تعلم بعد. قم بتشغيل الفاحص.</div>';
    return;
  }
  container.innerHTML = profiles.map(p => `
    <div class="coin-profile-card">
      <div class="cp-header">
        <div style="display:flex;align-items:center;gap:10px">
          <div class="cp-symbol-badge">${p.symbol.replace('USDT','').substring(0,2)}</div>
          <div><div style="font-weight:700;font-size:14px;color:var(--text)">${p.symbol}</div>
          <div style="font-size:9px;color:var(--text2)">آخر تحديث: ${new Date(p.lastUpdate).toLocaleString('ar-SA',{hour12:false})}</div></div>
        </div>
        <div class="cp-wr-badge">نجاح: ${p.winRate}%</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:10px">
        <div><div style="color:var(--green);font-weight:700;margin-bottom:3px">🟢 الدعوم</div><div style="color:var(--text)">${p.supports || '—'}</div></div>
        <div><div style="color:var(--red);font-weight:700;margin-bottom:3px">🔴 المقاومات</div><div style="color:var(--text)">${p.resistances || '—'}</div></div>
      </div>
      <div style="margin-top:8px">
        <div style="font-size:10px;color:var(--cyan);font-weight:700">⚡ التذبذب: ${p.averageVolatility}%</div>
        <div style="height:4px;background:var(--border);border-radius:2px;margin-top:4px"><div style="width:${Math.min(100,p.averageVolatility*20)}%;height:100%;background:${p.averageVolatility>3?'var(--red)':'var(--cyan)'};border-radius:2px"></div></div>
      </div>
      <div style="font-size:10px;color:var(--text2);margin-top:8px;line-height:1.5">${p.characteristics}</div>
      ${p.recommendations ? `<div style="font-size:10px;color:var(--gold);margin-top:4px">💡 ${p.recommendations}</div>` : ''}
    </div>`).join('');
}

async function generateCoinProfiles() {
  const btn = document.getElementById('btn-gen-profiles');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ جاري التوليد...'; }
  showToast('⚡ جاري توليد ملفات الذكاء للعملات...', 'info');
  try {
    const symbols = AppState.getSettings().selectedSymbols?.split(',').map(s => s.trim()) || ['BTCUSDT', 'ETHUSDT'];
    for (const sym of symbols.slice(0, 15)) {
      const [k1d, k4h, k1h, k15m] = await Promise.all([
        BinanceClient.fetchKlines(sym, '1d', 100),
        BinanceClient.fetchKlines(sym, '4h', 100),
        BinanceClient.fetchKlines(sym, '1h', 100),
        BinanceClient.fetchKlines(sym, '15m', 100)
      ]);
      await AiModelBrain.learnForCoin(sym, k1d, k4h, k1h, k15m);
    }
    refreshCoinProfiles();
    showToast('✅ تم توليد ملفات الذكاء بنجاح', 'success');
  } catch (e) {
    showToast('❌ حدث خطأ أثناء التوليد', 'error');
  }
  if (btn) { btn.disabled = false; btn.textContent = '⚡ توليد الملفات'; }
}

function refreshLearningList() {
  const learnings = AiModelBrain.getLearningsList();
  const container = document.getElementById('learning-list');
  if (!container) return;
  if (learnings.length === 0) { container.innerHTML = '<div class="empty-state-sm">لا توجد بيانات تعلم بعد.</div>'; return; }
  container.innerHTML = learnings.slice(0, 50).map(l => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--text)">${l.symbol} ${l.side === 'Long' ? '📈' : '📉'}</div>
        <div style="font-size:10px;color:var(--text2)">${new Date(l.timestamp).toLocaleString('ar-SA',{hour12:false})}</div>
      </div>
      <div style="text-align:left">
        <span class="signal-status-badge ${l.status === 'HIT_TP' ? 'badge-tp' : l.status === 'HIT_SL' ? 'badge-sl' : 'badge-pending'}">${l.status === 'HIT_TP' ? '✅ TP' : l.status === 'HIT_SL' ? '🔴 SL' : l.status}</span>
        <div style="font-size:10px;color:var(--text2);margin-top:2px">${l.prob}%</div>
      </div>
    </div>`).join('');
}

function refreshLoopTab() {
  UI.el('evolution-count').textContent = AiModelBrain.getEvolutionCount();
  const hyps = AiModelBrain.getHypotheses();
  UI.el('hypotheses-count').textContent = hyps.length;
  const backtests = AiModelBrain.getBacktests();
  const container = document.getElementById('backtests-list');
  if (!container) return;
  if (backtests.length === 0) { container.innerHTML = '<div class="empty-state-sm">لم يتم تشغيل باكتيست بعد.</div>'; return; }
  container.innerHTML = backtests.slice(0, 20).map(b => `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
      <div><div style="font-size:12px;color:var(--text)">${b.description}</div><div style="font-size:10px;color:var(--text2)">${new Date(b.timestamp).toLocaleString('ar-SA',{hour12:false})}</div></div>
      <div style="text-align:left"><div style="font-family:'JetBrains Mono';font-weight:700;color:${parseFloat(b.simWinRate)>=90?'var(--green)':'var(--gold)'}">${b.simWinRate}%</div><div style="font-size:9px;color:var(--text2)">${b.totalSimTrades} صفقة</div></div>
    </div>`).join('');
}

function runRecalibration() {
  AiModelBrain.autoEvolve();
  refreshAiDashboard();
  const terminal = document.getElementById('adaptation-log');
  if (terminal) {
    const now = new Date().toLocaleTimeString('ar-SA',{hour12:false});
    terminal.querySelector('.ai-terminal').innerHTML += `<div class="ai-thought">[${now}] 🔧 إعادة معايرة يدوية — تم تحليل ${AiModelBrain.getStatistics().totalTrades} صفقة.</div>`;
  }
  showToast('✅ تم إعادة المعايرة', 'success');
}

async function runEvolution() {
  const btn = document.querySelector('#ai-tab-loop .btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ جاري التطور...'; }
  showToast('🧬 جاري تشغيل دورة التطور...', 'info');
  await new Promise(r => setTimeout(r, 1200));
  AiModelBrain.runBacktest(`باكتيست تطور #${AiModelBrain.getEvolutionCount() + 1}`);
  AiModelBrain.generateHypothesis();
  refreshLoopTab();
  refreshAiDashboard();
  showToast('✅ اكتملت دورة التطور', 'success');
  if (btn) { btn.disabled = false; btn.textContent = '🧬 تشغيل دورة التطور الآن'; }
}

// AI Thought Stream
let thoughtIdx = 0;
const thoughts = [
  '🧠 [التعلم الذاتي] جاري مراجعة آخر 10 صفقات مكتملة على BTCUSDT وSOLUSDT...',
  '📊 [التكيف البرمجي] تعديل عتبات مؤشر القوة النسبية لمنع فخاخ الاختراق الصاعد...',
  '⚡ [حلقة التحسين] محاكاة الباكتيست لاختبار فرضية السيولة اللحظية...',
  '🛡️ [إدارة المخاطر] تقليص حزام الوقف الوقائي لمنع الانزلاق السعري...',
  '🔍 [التحليل العميق] فحص أنماط Elliott Wave على الإطار الزمني 1H...',
  '💡 [الاقتراح] رصد منطقة Order Block قوية على BTC عند مستوى الدعم الأسبوعي...'
];
setInterval(() => {
  if (!AiModelBrain.isAiEnabled()) return;
  thoughtIdx = (thoughtIdx + 1) % thoughts.length;
  const el = document.getElementById('ai-thought-terminal');
  if (el) el.innerHTML = `<span class="ai-thought">${thoughts[thoughtIdx]}</span>`;
}, 3500);

// ============================================================
// SETTINGS PAGE
// ============================================================
function saveSettings() {
  AppState.saveSettings({
    telegramToken: UI.el('tg-token').value,
    telegramChatIds: UI.el('tg-chat-ids').value,
    isTelegramEnabled: UI.el('tg-enabled-toggle').checked,
    minProbability: parseInt(UI.el('min-prob-range').value) || 70,
    tradingStyle: UI.el('trading-style-select').value,
    isInstantEntryEnabled: UI.el('instant-entry-toggle').checked,
    allowMultipleActiveSignals: UI.el('multi-signal-toggle').checked,
    replaceWeakerPendingSignals: UI.el('replace-weak-toggle').checked,
    isSingleCoinModeEnabled: UI.el('single-coin-toggle').checked,
    singleCoinSymbol: UI.el('single-coin-symbol').value,
    selectedSymbols: UI.el('selected-symbols').value,
    isLiquidityLimitEnabled: UI.el('liquidity-limit-toggle').checked,
    liquidityLimitCount: parseInt(UI.el('liquidity-limit-count').value) || 10,
    strategyPreset: UI.el('strategy-preset-select').value,
    isSmcEnabled: UI.el('smc-toggle').checked,
    isFibonacciEnabled: UI.el('fib-toggle').checked,
    isSupplyDemandEnabled: UI.el('sd-toggle').checked,
    isLiquidationEnabled: UI.el('liq-toggle').checked,
    isGannSquareOfNineEnabled: UI.el('gann-sq-toggle').checked,
    isGannPriceAngleEnabled: UI.el('gann-angle-toggle').checked,
    isWyckoffEnabled: UI.el('wyckoff-toggle').checked,
    isSmartLiquiditySweepEnabled: UI.el('smart-sweep-toggle').checked,
    isVolumeFilterEnabled: UI.el('vol-filter-toggle').checked,
    minVolumeRatio: parseFloat(UI.el('vol-min-ratio').value) || 0.8,
    isVwapFilterEnabled: UI.el('vwap-filter-toggle').checked,
    is4hBuyersFilterEnabled: UI.el('buyers-filter-toggle').checked,
    min4hBuyersPercentage: parseInt(UI.el('buyers-min-pct').value) || 60,
    isMarketCapFilterEnabled: UI.el('mcap-filter-toggle').checked,
    isPriceFilterEnabled: UI.el('price-filter-toggle').checked,
    isFilterHighVolatilityEnabled: UI.el('high-vol-filter-toggle').checked,
    isFilterSidewaysEnabled: UI.el('sideways-filter-toggle').checked,
    isFilterMemeCoinsEnabled: UI.el('meme-filter-toggle').checked,
    isMarketMakerModeEnabled: UI.el('mm-mode-toggle').checked,
    isNoStopLossModeEnabled: UI.el('no-sl-toggle').checked
  });
}

function onProbChange(val) {
  UI.el('min-prob-display').textContent = val + '%';
  saveSettings();
}

function toggleSingleCoin(checked) {
  document.getElementById('single-coin-input').style.display = checked ? 'block' : 'none';
  saveSettings();
}

function toggleLiquidityLimit(checked) {
  saveSettings();
}

function toggleVolFilter(checked) {
  document.getElementById('vol-filter-row').style.display = checked ? 'block' : 'none';
  saveSettings();
}

function toggleBuyersFilter(checked) {
  document.getElementById('buyers-filter-row').style.display = checked ? 'block' : 'none';
  saveSettings();
}

function toggleMcapFilter(checked) { saveSettings(); }
function togglePriceFilter(checked) { saveSettings(); }

function exportSettings() {
  const settings = AppState.getSettings();
  const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `orion_settings_${Date.now()}.json`;
  a.click(); URL.revokeObjectURL(url);
  showToast('✅ تم تصدير الإعدادات', 'success');
}

function exportSignals() {
  const signals = AppState.getSignals();
  const blob = new Blob([JSON.stringify(signals, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `orion_signals_${Date.now()}.json`;
  a.click(); URL.revokeObjectURL(url);
  showToast('✅ تم تصدير الإشارات', 'success');
}

function importSettings() { document.getElementById('import-file-input').click(); }
function importSignals() { document.getElementById('import-file-input').setAttribute('data-mode', 'signals'); document.getElementById('import-file-input').click(); }

function onImportFile(input) {
  const file = input.files[0];
  if (!file) return;
  const mode = input.getAttribute('data-mode') || 'settings';
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (mode === 'signals') {
        localStorage.setItem('orion_signals', JSON.stringify(data));
        renderSignalsList();
        UI.updateSignalsBadge();
        showToast('✅ تم استيراد الإشارات', 'success');
      } else {
        AppState.saveSettings(data);
        UI.loadSettingsToUI();
        showToast('✅ تم استيراد الإعدادات', 'success');
      }
    } catch (err) {
      showToast('❌ ملف غير صالح', 'error');
    }
  };
  reader.readAsText(file);
  input.value = '';
  input.removeAttribute('data-mode');
}

// ============================================================
// TOAST
// ============================================================
let toastTimer;
function showToast(msg, type = '') {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.className = 'toast ' + type;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, 3000);
}

// ============================================================
// CONFIRM MODAL
// ============================================================
let _confirmCallback = null;
function showConfirm(title, body, callback) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').textContent = body;
  _confirmCallback = callback;
  document.getElementById('confirm-modal').style.display = 'flex';
  document.getElementById('modal-confirm-btn').onclick = () => {
    closeModal();
    if (_confirmCallback) _confirmCallback();
  };
}
function closeModal() {
  document.getElementById('confirm-modal').style.display = 'none';
  _confirmCallback = null;
}

// ============================================================
// INIT
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  // Request notification permission
  if (Notification && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // Load settings into UI
  UI.loadSettingsToUI();

  // Render signals
  renderSignalsList();
  UI.updateSignalsBadge();

  // Refresh AI dashboard
  refreshAiDashboard();

  // Load initial market sentiment (silent)
  OrionScanner.fetchAndUpdateMarketSentiment(false).catch(() => {});

  // Auto-start scanner if settings say so
  const settings = AppState.getSettings();
  if (settings.isAutoScanning) {
    setTimeout(() => {
      if (!scannerRunning) toggleScanner();
    }, 1500);
  }

  // Auto-refresh OKX balance on page if API key exists
  if (settings.okxApiKey) {
    refreshOkxBalance().catch(() => {});
  }

  console.log('🛸 Orion Trading Bot — Ready!');
});
