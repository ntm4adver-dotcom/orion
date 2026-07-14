/**
 * Orion Trading Bot — Scanner Engine
 * Port of OrionScanner.kt to JavaScript
 */

const OrionScanner = (() => {
  let scanJob = null;
  let priceTrackerJob = null;
  let countdownJob = null;
  let isActive = false;
  let countdown = 0;

  // Public state (mirrors StateFlow in Kotlin)
  const state = {
    isScanningActive: false,
    isWorking: false,
    lastScanTime: 0,
    fearGreedValue: 55,
    fearGreedClassification: 'محايد 😐',
    marketTrendValue: 50,
    marketTrendClassification: 'تذبذب / مسار عرضي ⚖️',
  };

  const notificationMemory = {};
  const listeners = {};

  function emit(event, data) {
    (listeners[event] || []).forEach(fn => fn(data));
  }
  function on(event, fn) {
    if (!listeners[event]) listeners[event] = [];
    listeners[event].push(fn);
  }

  function addLog(msg, type = '') {
    const now = new Date().toLocaleTimeString('ar-SA', { hour12: false });
    emit('log', { msg: `[${now}] ${msg}`, type });
    // Keep app log
    if (window.AppState) window.AppState.addLog(`[${now}] ${msg}`, type);
  }

  async function fetchAndUpdateMarketSentiment(useOkx) {
    try {
      const fg = await BinanceClient.fetchFearGreed();
      state.fearGreedValue = fg.value;
      state.fearGreedClassification = fg.classification;
      const mt = await BinanceClient.fetchMarketTrend();
      state.marketTrendValue = mt.value;
      state.marketTrendClassification = mt.classification;
      emit('sentiment', state);
    } catch (e) {
      console.warn('[Scanner] Sentiment fetch error:', e);
    }
  }

  async function runOneScan() {
    if (state.isWorking) {
      addLog('⚠️ الفاحص يعمل بالفعل — تخطي دورة مكررة.');
      return;
    }
    state.isWorking = true;
    emit('working', true);

    const settings = AppState.getSettings();

    try {
      // 1. Get list of symbols
      let symbols;
      if (settings.isSingleCoinModeEnabled && settings.singleCoinSymbol) {
        symbols = settings.singleCoinSymbol.split(',')
          .map(s => s.trim().toUpperCase())
          .filter(Boolean)
          .map(s => s.endsWith('USDT') ? s : s + 'USDT');
        addLog(`🎯 [مراقبة مخصصة] فحص عملات: ${symbols.join(', ')}`);
      } else {
        const limit = settings.isLiquidityLimitEnabled ? settings.liquidityLimitCount : 10;
        const fetchLimit = (settings.isFilterOnlyOkxCoinsEnabled || settings.isFilterMemeCoinsEnabled) ? 100 : limit;
        if (settings.isOkxDataIntegrationEnabled) {
          addLog('جاري استعلام OKX عن أزواج العملات الأعلى حجماً...');
          symbols = await OkxClient.fetchTopSymbols(fetchLimit);
        } else {
          addLog('جاري استعلام Binance عن أزواج العملات الأعلى حجماً...');
          symbols = await BinanceClient.fetchTopSymbols(fetchLimit);
        }

        // Filter meme coins
        if (settings.isFilterMemeCoinsEnabled) {
          symbols = symbols.filter(s => !OrionAnalyzer.isMemeCoin(s));
        }

        symbols = symbols.slice(0, limit);
        addLog(`✅ تم العثور على ${symbols.length} زوج للفحص: ${symbols.join(', ')}`);
      }

      // 2. Market Sentiment
      addLog('جاري تحليل مؤشر الخوف والطمع واتجاه السوق العام...');
      await fetchAndUpdateMarketSentiment(settings.isOkxDataIntegrationEnabled);
      addLog(`📊 الخوف/الطمع: ${state.fearGreedValue} (${state.fearGreedClassification}) | السوق: ${state.marketTrendValue}% (${state.marketTrendClassification})`);

      // 3. Scan each symbol
      const isScalping = ['SCALPING', 'FAST_BREAKOUT_SCALPING', 'HEDGE_MOMENTUM'].includes(settings.tradingStyle);
      const currentMs = Date.now();
      const marketCaps = settings.isMarketCapFilterEnabled ? await BinanceClient.fetchMarketCaps() : {};

      for (const symbol of symbols) {
        if (!isActive) break;
        try {
          addLog(`جاري سحب بيانات الشموع لزوج ${symbol}...`);
          const isOkx = settings.isOkxDataIntegrationEnabled;
          const fetchFn = isOkx ? OkxClient.fetchKlines.bind(OkxClient) : BinanceClient.fetchKlines.bind(BinanceClient);
          const delay = isOkx ? 500 : 200;

          const [k4h, k1h, k15m, k5m, kDaily] = await Promise.all([
            fetchFn(symbol, '4h', 100),
            fetchFn(symbol, '1h', 100),
            fetchFn(symbol, '15m', 100),
            fetchFn(symbol, '5m', 100),
            fetchFn(symbol, '1d', 100)
          ]);

          if (!k4h.length || !k1h.length || !k15m.length || !k5m.length) {
            addLog(`⚠️ تخطي ${symbol}: تعذر سحب الشموع الكافية.`);
            continue;
          }

          // Analyze
          const result = OrionAnalyzer.analyze(
            symbol, k4h, k1h, k15m, k5m, kDaily,
            isScalping, settings,
            state.fearGreedValue, state.marketTrendValue
          );

          // Learn coin profile
          AiModelBrain.learnForCoin(symbol, kDaily, k4h, k1h, k15m).catch(() => {});

          if (!result) {
            addLog(`▫️ ${symbol}: ليس له اتجاه كافٍ حالياً.`);
            continue;
          }

          // Volume filter
          if (settings.isVolumeFilterEnabled) {
            const v1h = k1h.slice(-50).map(k => k.volume);
            const volAvg = v1h.slice(0, -1).reduce((a, b) => a + b, 0) / (v1h.length - 1);
            const volNow = v1h[v1h.length - 1];
            const volRatio = volAvg > 0 ? volNow / volAvg : 1;
            if (volRatio < (settings.minVolumeRatio || 0.8)) {
              addLog(`⏳ [${symbol}] تخطي: الحجم (${volRatio.toFixed(2)}x) أقل من الحد (${settings.minVolumeRatio}x).`);
              continue;
            }
          }

          // Price filter
          if (settings.isPriceFilterEnabled) {
            if (settings.priceFilterType === 'GREATER' && result.price < settings.priceThreshold) { addLog(`⏳ [${symbol}] تخطي: سعر أقل من الحد.`); continue; }
            if (settings.priceFilterType === 'LESS' && result.price > settings.priceThreshold) { addLog(`⏳ [${symbol}] تخطي: سعر أكبر من الحد.`); continue; }
          }

          // High volatility filter
          if (settings.isFilterHighVolatilityEnabled) {
            const last10 = k4h.slice(-10);
            const avgMove = last10.map(k => (k.high - k.low) / k.close).reduce((a, b) => a + b, 0) / last10.length;
            if (avgMove > 0.05) { addLog(`⏳ [${symbol}] تخطي: تذبذب شديد (${(avgMove * 100).toFixed(1)}%).`); continue; }
          }

          // Sideways filter
          if (settings.isFilterSidewaysEnabled) {
            const last20 = k1h.slice(-20);
            const maxP = Math.max(...last20.map(k => k.high)), minP = Math.min(...last20.map(k => k.low));
            const avgP = last20.map(k => k.close).reduce((a, b) => a + b, 0) / last20.length;
            const range = avgP > 0 ? (maxP - minP) / avgP : 0;
            if (range < 0.015) { addLog(`⏳ [${symbol}] تخطي: حركة جانبية ضيقة (${(range * 100).toFixed(2)}%).`); continue; }
          }

          // Meme filter (applied per-coin)
          if (settings.isFilterMemeCoinsEnabled && OrionAnalyzer.isMemeCoin(symbol)) {
            addLog(`⏳ [${symbol}] تخطي: عملة ميم.`); continue;
          }

          addLog(`🔍 ${symbol}: الاتجاه ${result.trend} | نسبة الإشارة = ${result.prob}%`);

          if (result.newsTime) {
            addLog(`⚠️ [${symbol}] حركة سعرية حادة محتملة — تم حظر الإشارة.`);
            continue;
          }

          // Probability threshold
          let minProb = settings.minProbability || 70;
          if (AiModelBrain.isAiEnabled()) {
            minProb = Math.min(minProb + AiModelBrain.getMinProbabilityOffset(), 88);
          }

          if (result.prob < minProb) {
            addLog(`⏳ [${symbol}] الاحتمالية (${result.prob}%) أقل من الحد (${minProb}%).`);
            continue;
          }

          // Dedup check
          const lastAlert = notificationMemory[symbol];
          if (lastAlert && lastAlert.side === result.side && (currentMs - lastAlert.time) < 20 * 60000) {
            addLog(`♻️ تخطي إشارة مكررة لـ ${symbol} (${result.side}).`);
            continue;
          }

          // Check existing signals
          const existing = AppState.getSignals().find(s =>
            s.symbol === symbol && s.side === result.side &&
            (s.status === 'PENDING' || s.status === 'ACTIVE')
          );

          if (existing && !settings.allowMultipleActiveSignals) {
            if (settings.replaceWeakerPendingSignals && existing.status === 'PENDING' && result.prob > existing.probability) {
              const priceDiff = Math.abs(result.entryPrice - existing.entryPrice) / existing.entryPrice;
              if (priceDiff >= 0.03) {
                AppState.updateSignalStatus(existing.id, 'REPLACED', existing.entryPrice, `استبدلت بإشارة أقوى (${result.prob}%)`);
                addLog(`🛑 [${symbol}] استبدال الصفقة المعلقة القديمة (${existing.probability}%) بإشارة أقوى (${result.prob}%).`);
              } else {
                addLog(`⏳ [${symbol}] الإشارة الجديدة قريبة جداً من الصفقة المعلقة.`); continue;
              }
            } else {
              addLog(`⏳ [${symbol}] يوجد صفقة ${existing.status === 'ACTIVE' ? 'نشطة' : 'معلقة'} من نفس الاتجاه.`);
              continue;
            }
          }

          // Save signal
          notificationMemory[symbol] = { side: result.side, time: currentMs };
          const isInstant = settings.isInstantEntryEnabled || settings.tradingStyle === 'HEDGE_MOMENTUM';

          // Handle HEDGE_MOMENTUM
          if (settings.tradingStyle === 'HEDGE_MOMENTUM') {
            const slDist = Math.max(result.atr * 0.45, result.price * 0.0018);
            const directions = [
              { side: 'Long', entry: result.entryPrice, sl: result.entryPrice - slDist, tp: result.entryPrice + slDist * 5 },
              { side: 'Short', entry: result.entryPrice, sl: result.entryPrice + slDist, tp: result.entryPrice - slDist * 5 }
            ];
            for (const leg of directions) {
              const sig = AppState.addSignal({
                symbol, side: leg.side,
                entryPrice: leg.entry, stopLoss: leg.sl, takeProfit: leg.tp,
                rr: 5.0, probability: result.prob, quality: 'A+',
                behavior: `🎭 هيدج مزدوج (${leg.side})\n${result.behavior}`,
                volumeAnalysis: result.volumeAnalysis,
                status: 'ACTIVE', currentPrice: result.price
              });
              addLog(`🚀 [${symbol}] تفعيل صفقة هيدج (${leg.side}) عند ${leg.entry.toFixed(4)}`);
              await sendSignalNotification(settings, sig);
              if (settings.okxIsAutoTradingEnabled) {
                await executeOnOkx(settings, { ...sig, side: leg.side === 'Long' ? 'buy' : 'sell' });
              }
            }
          } else {
            // Market Maker mode
            let entryPrice = result.entryPrice;
            let sl = result.stopLoss, tp = result.takeProfit, rr = result.rr;
            let behavior = result.behavior;
            let status = isInstant ? 'ACTIVE' : 'PENDING';

            if (settings.isMarketMakerModeEnabled) {
              const slDist = Math.max(result.atr * 0.5, result.price * 0.002);
              entryPrice = result.stopLoss;
              if (result.side === 'Long') { sl = entryPrice - slDist; tp = entryPrice + slDist * 5; }
              else { sl = entryPrice + slDist; tp = entryPrice - slDist * 5; }
              rr = 5.0; status = 'PENDING';
              behavior = `🎭 [خوارزمية صانع السوق] دخول عند الستوب الأصلي (${entryPrice.toFixed(6)})\n${result.behavior}`;
            }

            if (settings.isNoStopLossModeEnabled) { sl = 0; rr = 0; }

            const sig = AppState.addSignal({
              symbol, side: result.side, entryPrice, stopLoss: sl, takeProfit: tp,
              rr, probability: result.prob, quality: result.quality,
              behavior, volumeAnalysis: result.volumeAnalysis,
              status, currentPrice: result.price
            });
            addLog(`🚀 [${symbol}] ${status === 'ACTIVE' ? 'تفعيل فوري' : 'إشارة معلقة'} (${result.side}) عند ${entryPrice.toFixed(6)} | TP: ${tp.toFixed(6)} | SL: ${sl.toFixed(6)} | الاحتمالية: ${result.prob}%`, 'success');
            await sendSignalNotification(settings, sig);
            if (settings.okxIsAutoTradingEnabled && status === 'ACTIVE') {
              await executeOnOkx(settings, { ...sig, side: result.side === 'Long' ? 'buy' : 'sell' });
            }
          }

          // Small delay between coins
          await new Promise(r => setTimeout(r, delay));
        } catch (coinErr) {
          addLog(`❌ خطأ أثناء فحص ${symbol}: ${coinErr.message}`, 'error');
        }
      }

      state.lastScanTime = Date.now();
      addLog(`✅ اكتمل الفحص لـ ${symbols.length} زوج. الوقت: ${new Date().toLocaleTimeString('ar-SA', { hour12: false })}`);
    } catch (e) {
      addLog(`❌ خطأ عام في الفاحص: ${e.message}`, 'error');
    } finally {
      state.isWorking = false;
      emit('working', false);
    }
  }

  async function sendSignalNotification(settings, signal) {
    if (settings.isTelegramEnabled && settings.telegramToken) {
      try {
        await TelegramSender.sendSignalAlert(settings.telegramToken, settings.telegramChatIds, signal);
        addLog(`📬 تم إرسال إشعار Telegram لـ ${signal.symbol}`);
      } catch (e) {}
    }
    // Browser notification
    if (Notification && Notification.permission === 'granted') {
      new Notification(`Orion: ${signal.symbol} ${signal.side}`, {
        body: `الدخول: ${signal.entryPrice.toFixed(6)} | الاحتمالية: ${signal.probability}%`,
        icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">🛸</text></svg>'
      });
    }
  }

  async function executeOnOkx(settings, signal) {
    try {
      const okxSettings = {
        apiKey: settings.okxApiKey,
        apiSecret: settings.okxApiSecret,
        passphrase: settings.okxPassphrase,
        isTestnet: settings.okxIsTestnet,
        okxLeverage: settings.okxLeverage,
        okxMarginMode: settings.okxMarginMode
      };
      const volumeUsdt = settings.okxVolumeType === 'PERCENTAGE'
        ? (settings.okxVolumePercent || 10)  // Would need balance for real calc
        : (settings.okxVolumeUsdt || 10);

      const result = await OkxClient.placeOrder(okxSettings, {
        symbol: signal.symbol,
        side: signal.side,
        entryPrice: signal.entryPrice,
        stopLoss: signal.stopLoss,
        takeProfit: signal.takeProfit,
        quantityUsdt: volumeUsdt,
        isMarketOrder: signal.status === 'ACTIVE'
      });
      if (result.ok) addLog(`✅ [OKX] تم فتح صفقة ${signal.symbol}: ${result.msg}`, 'success');
      else addLog(`⚠️ [OKX] فشل فتح الصفقة: ${result.msg}`, 'error');
    } catch (e) {
      addLog(`❌ [OKX] خطأ: ${e.message}`, 'error');
    }
  }

  function startPriceTracker() {
    if (priceTrackerJob) return;
    priceTrackerJob = setInterval(async () => {
      try {
        const signals = AppState.getSignals().filter(s => s.status === 'ACTIVE' || s.status === 'PENDING');
        if (signals.length === 0) return;

        const prices = await BinanceClient.fetchAllPrices();
        const settings = AppState.getSettings();

        for (const sig of signals) {
          const cp = prices[sig.symbol];
          if (!cp) continue;
          AppState.updateSignalCurrentPrice(sig.id, cp);

          // Check TP/SL
          let newStatus = null;
          if (sig.status === 'PENDING') {
            // Activate when price reaches entry
            if (sig.side === 'Long' && cp <= sig.entryPrice) newStatus = 'ACTIVE';
            if (sig.side === 'Short' && cp >= sig.entryPrice) newStatus = 'ACTIVE';
            if (settings.isCancelIfExceedsTargetEnabled) {
              if (sig.side === 'Long' && cp > sig.takeProfit) newStatus = 'CANCELLED';
              if (sig.side === 'Short' && cp < sig.takeProfit) newStatus = 'CANCELLED';
            }
          }

          if (sig.status === 'ACTIVE') {
            if (sig.side === 'Long') {
              if (cp >= sig.takeProfit) newStatus = 'HIT_TP';
              else if (sig.stopLoss > 0 && cp <= sig.stopLoss) newStatus = 'HIT_SL';
            } else {
              if (cp <= sig.takeProfit) newStatus = 'HIT_TP';
              else if (sig.stopLoss > 0 && cp >= sig.stopLoss) newStatus = 'HIT_SL';
            }
          }

          if (newStatus && newStatus !== sig.status) {
            AppState.updateSignalStatus(sig.id, newStatus, cp);
            // Record learning
            if (newStatus === 'HIT_TP' || newStatus === 'HIT_SL') {
              AiModelBrain.recordTradeResult({ ...sig, status: newStatus });
            }
            // Telegram notification
            if (settings.isTelegramEnabled && settings.telegramToken) {
              TelegramSender.sendStatusAlert(settings.telegramToken, settings.telegramChatIds, {
                symbol: sig.symbol, direction: sig.side, status: newStatus, price: cp
              }).catch(() => {});
            }
            addLog(`📌 [${sig.symbol}] الحالة تغيرت إلى ${newStatus} عند سعر ${cp}`, newStatus === 'HIT_TP' ? 'success' : 'error');
          }
        }
      } catch (e) {
        // Silent
      }
    }, 15000); // Every 15 seconds
  }

  function stopPriceTracker() {
    if (priceTrackerJob) { clearInterval(priceTrackerJob); priceTrackerJob = null; }
  }

  function startScanner() {
    if (isActive) return;
    isActive = true;
    state.isScanningActive = true;
    addLog('تم بدء تشغيل محرك أوريون الذكي للفحص التلقائي...');
    startPriceTracker();
    emit('scannerState', true);

    const settings = AppState.getSettings();
    const interval = (settings.scanIntervalSeconds || 60) * 1000;

    // Run immediately
    runOneScan();

    // Schedule recurring
    scanJob = setInterval(() => {
      if (isActive) runOneScan();
    }, interval);

    // Countdown
    countdown = settings.scanIntervalSeconds || 60;
    countdownJob = setInterval(() => {
      countdown = Math.max(0, countdown - 1);
      emit('countdown', countdown);
      if (countdown === 0) countdown = settings.scanIntervalSeconds || 60;
    }, 1000);
  }

  function stopScanner() {
    isActive = false;
    state.isScanningActive = false;
    if (scanJob) { clearInterval(scanJob); scanJob = null; }
    if (countdownJob) { clearInterval(countdownJob); countdownJob = null; }
    stopPriceTracker();
    addLog('تم إيقاف الفاحص التلقائي.');
    emit('scannerState', false);
    emit('countdown', 0);
  }

  async function quickScan() {
    addLog('⚡ بدء فحص خاطف...');
    await runOneScan();
  }

  return { startScanner, stopScanner, quickScan, on, state, fetchAndUpdateMarketSentiment };
})();
