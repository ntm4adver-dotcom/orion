/**
 * Orion Trading Bot — OKX API Client (Web Version)
 * Mirrors OkxClient.kt functionality using SubtleCrypto for HMAC-SHA256
 */

const OkxClient = (() => {
  const BASE = 'https://www.okx.com';

  // ----- HMAC-SHA256 via Web Crypto API -----
  async function generateSignature(timestamp, method, path, body, secret) {
    try {
      const preHash = timestamp + method.toUpperCase() + path + body;
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey(
        'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
      );
      const sig = await crypto.subtle.sign('HMAC', key, enc.encode(preHash));
      return btoa(String.fromCharCode(...new Uint8Array(sig)));
    } catch (e) {
      console.error('[OkxClient] Signature error:', e);
      return '';
    }
  }

  function getTimestamp() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, '.000Z');
  }

  async function request(method, path, body = '', settings = {}) {
    const { apiKey, apiSecret, passphrase, isTestnet } = settings;
    if (!apiKey || !apiSecret || !passphrase) return null;

    const timestamp = getTimestamp();
    const signature = await generateSignature(timestamp, method, path, body, apiSecret);

    const headers = {
      'OK-ACCESS-KEY': apiKey,
      'OK-ACCESS-SIGN': signature,
      'OK-ACCESS-TIMESTAMP': timestamp,
      'OK-ACCESS-PASSPHRASE': passphrase,
      'x-simulated-trading': isTestnet ? '1' : '0'
    };
    if (method === 'POST') headers['Content-Type'] = 'application/json';

    try {
      const resp = await fetch(BASE + path, {
        method,
        headers,
        body: method === 'POST' ? body : undefined
      });
      return resp.json();
    } catch (e) {
      console.error('[OkxClient] Request error:', e);
      return null;
    }
  }

  async function publicGet(path) {
    try {
      const resp = await fetch(BASE + path);
      return resp.json();
    } catch (e) {
      return null;
    }
  }

  // ----- Public: Klines -----
  async function fetchKlines(symbol, interval, limit = 150) {
    const baseCoin = symbol.replace('USDT', '').replace('USDC', '').toUpperCase();
    const instId = `${baseCoin}-USDT-SWAP`;
    // OKX bar map
    const barMap = { '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D' };
    const bar = barMap[interval] || interval;
    try {
      const data = await publicGet(`/api/v5/market/candles?instId=${instId}&bar=${bar}&limit=${limit}`);
      if (!data || data.code !== '0') return [];
      // OKX returns: [ts, o, h, l, c, vol, volCcy, volCcyQuote, confirm]
      return (data.data || []).reverse().map(item => ({
        openTime: parseInt(item[0]),
        open: parseFloat(item[1]),
        high: parseFloat(item[2]),
        low: parseFloat(item[3]),
        close: parseFloat(item[4]),
        volume: parseFloat(item[5]),
        closeTime: parseInt(item[0]) + 60000
      }));
    } catch (e) {
      console.error('[OkxClient] fetchKlines error:', e);
      return [];
    }
  }

  // ----- Public: Top symbols -----
  async function fetchTopSymbols(limit = 10) {
    try {
      const data = await publicGet('/api/v5/market/tickers?instType=SWAP');
      if (!data || data.code !== '0') return defaultSymbols();
      const candidates = (data.data || [])
        .filter(t => t.instId.endsWith('-USDT-SWAP'))
        .map(t => ({
          symbol: t.instId.replace('-USDT-SWAP', '') + 'USDT',
          vol: parseFloat(t.volCcy24h || 0)
        }))
        .sort((a, b) => b.vol - a.vol)
        .slice(0, limit)
        .map(t => t.symbol);
      return candidates.length > 0 ? candidates : defaultSymbols();
    } catch (e) {
      return defaultSymbols();
    }
  }

  // ----- Public: All prices -----
  async function fetchAllPrices() {
    try {
      const data = await publicGet('/api/v5/market/tickers?instType=SWAP');
      if (!data || data.code !== '0') return {};
      const prices = {};
      (data.data || []).forEach(t => {
        if (t.instId.endsWith('-USDT-SWAP')) {
          const sym = t.instId.replace('-USDT-SWAP', '') + 'USDT';
          prices[sym] = parseFloat(t.last);
        }
      });
      return prices;
    } catch (e) {
      return {};
    }
  }

  // ----- Authenticated: Test connection -----
  async function testConnection(settings) {
    try {
      const data = await request('GET', '/api/v5/account/config', '', settings);
      if (!data) return { ok: false, msg: 'فشل الاتصال — تحقق من الإنترنت' };
      if (data.code === '0') {
        const posMode = data.data?.[0]?.posMode;
        const modeText = posMode === 'net_mode' ? 'صافي المراكز (Net Mode)' : 'التحوط ثنائي الاتجاه (Hedge)';
        return { ok: true, msg: `تم الاتصال بنجاح! وضع الحساب: ${modeText}` };
      }
      return { ok: false, msg: `خطأ من OKX: ${data.msg} (كود: ${data.code})` };
    } catch (e) {
      return { ok: false, msg: `خطأ: ${e.message}` };
    }
  }

  // ----- Authenticated: Account balance -----
  async function fetchAccountInfo(settings) {
    try {
      const data = await request('GET', '/api/v5/account/balance?ccy=USDT', '', settings);
      if (!data || data.code !== '0') return { totalEquity: 0, availableBalance: 0, unrealizedPnl: 0, statusMessage: 'فشل الجلب' };
      const acc = data.data?.[0];
      const totalEq = parseFloat(acc?.totalEq || 0);
      let availBal = 0, upl = 0;
      (acc?.details || []).forEach(d => {
        if (d.ccy === 'USDT') {
          availBal = parseFloat(d.availBal || 0);
          upl = parseFloat(d.upl || 0);
        }
      });
      if (!availBal) availBal = parseFloat(acc?.availEq || totalEq);
      return { totalEquity: totalEq, availableBalance: availBal, unrealizedPnl: upl, statusMessage: 'نشط' };
    } catch (e) {
      return { totalEquity: 0, availableBalance: 0, unrealizedPnl: 0, statusMessage: e.message };
    }
  }

  // ----- Authenticated: Active positions -----
  async function fetchActivePositions(settings) {
    try {
      const data = await request('GET', '/api/v5/account/positions', '', settings);
      if (!data || data.code !== '0') return [];
      return (data.data || [])
        .filter(p => parseFloat(p.pos || 0) !== 0)
        .map(p => ({
          instId: p.instId,
          posSide: p.posSide,
          side: p.side,
          pos: parseFloat(p.pos),
          avgPx: parseFloat(p.avgPx || 0),
          upl: parseFloat(p.upl || 0),
          leverage: p.lever
        }));
    } catch (e) { return []; }
  }

  // ----- Authenticated: Pending orders -----
  async function fetchPendingOrders(settings) {
    try {
      const data = await request('GET', '/api/v5/trade/orders-pending?instType=SWAP', '', settings);
      if (!data || data.code !== '0') return [];
      return (data.data || []).map(o => ({
        ordId: o.ordId,
        instId: o.instId,
        ordType: o.ordType,
        side: o.side,
        posSide: o.posSide,
        px: parseFloat(o.px || 0),
        sz: parseFloat(o.sz || 0),
        state: o.state,
        lever: parseInt(o.lever || 10)
      }));
    } catch (e) { return []; }
  }

  // ----- Authenticated: Close position -----
  async function closePosition(settings, instId, posSide) {
    const body = JSON.stringify({ instId, mgnMode: settings.marginMode || 'cross', posSide, ccy: 'USDT', autoCxl: true });
    const data = await request('POST', '/api/v5/trade/close-position', body, settings);
    if (data?.code === '0') return { ok: true, msg: 'تم إغلاق المركز بنجاح' };
    return { ok: false, msg: data?.msg || 'فشل الإغلاق' };
  }

  // ----- Authenticated: Cancel order -----
  async function cancelOrder(settings, instId, ordId) {
    const body = JSON.stringify({ instId, ordId });
    const data = await request('POST', '/api/v5/trade/cancel-order', body, settings);
    if (data?.code === '0') return { ok: true, msg: 'تم إلغاء الأمر بنجاح' };
    return { ok: false, msg: data?.msg || 'فشل الإلغاء' };
  }

  // ----- Authenticated: Place order with TP/SL -----
  async function placeOrder(settings, { symbol, side, entryPrice, stopLoss, takeProfit, quantityUsdt, isMarketOrder }) {
    try {
      const baseCoin = symbol.replace('USDT', '').toUpperCase();
      const instId = `${baseCoin}-USDT-SWAP`;
      const leverage = settings.okxLeverage || 10;
      const mgnMode = settings.okxMarginMode || 'cross';

      // Set leverage
      await request('POST', '/api/v5/account/set-leverage',
        JSON.stringify({ instId, lever: leverage.toString(), mgnMode }),
        settings
      );

      // Get contract value from public API
      let ctVal = 1.0;
      const instrData = await publicGet(`/api/v5/public/instruments?instType=SWAP&instId=${instId}`);
      if (instrData?.code === '0') {
        ctVal = parseFloat(instrData.data?.[0]?.ctVal || 1);
      }

      const refPrice = entryPrice > 0 ? entryPrice : (await publicGet(`/api/v5/market/ticker?instId=${instId}`))?.data?.[0]?.last || 1;
      const qty = (quantityUsdt * leverage) / parseFloat(refPrice);
      const sz = Math.max(1, Math.round(qty / ctVal));

      // Get position mode
      const config = await request('GET', '/api/v5/account/config', '', settings);
      const isHedge = config?.data?.[0]?.posMode !== 'net_mode';
      const posSide = isHedge ? (side === 'buy' ? 'long' : 'short') : 'net';

      const orderBody = {
        instId, tdMode: mgnMode, side,
        posSide: isHedge ? posSide : undefined,
        ordType: isMarketOrder ? 'market' : 'limit',
        px: isMarketOrder ? undefined : String(entryPrice),
        sz: String(sz),
        tpTriggerPx: takeProfit > 0 ? String(takeProfit) : undefined,
        tpOrdPx: takeProfit > 0 ? '-1' : undefined,
        slTriggerPx: stopLoss > 0 ? String(stopLoss) : undefined,
        slOrdPx: stopLoss > 0 ? '-1' : undefined
      };
      // Remove undefined keys
      Object.keys(orderBody).forEach(k => orderBody[k] === undefined && delete orderBody[k]);

      const data = await request('POST', '/api/v5/trade/order', JSON.stringify(orderBody), settings);
      if (data?.code === '0') return { ok: true, msg: `تم فتح الصفقة بنجاح (${sz} عقد)` };
      return { ok: false, msg: data?.msg || 'فشل فتح الصفقة' };
    } catch (e) {
      return { ok: false, msg: e.message };
    }
  }

  function defaultSymbols() {
    return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'DOGEUSDT', 'XRPUSDT', 'ADAUSDT'];
  }

  return {
    fetchKlines, fetchTopSymbols, fetchAllPrices,
    testConnection, fetchAccountInfo,
    fetchActivePositions, fetchPendingOrders,
    closePosition, cancelOrder, placeOrder
  };
})();
