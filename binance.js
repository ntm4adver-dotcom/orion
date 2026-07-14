/**
 * Orion Trading Bot — Binance API Client
 * Mirrors BinanceClient.kt functionality
 */

const BinanceClient = (() => {
  const BASE = 'https://fapi.binance.com';
  const CG_BASE = 'https://api.coingecko.com/api/v3';

  let marketCapCache = {};
  let lastCacheTime = 0;

  /**
   * Fetch candlestick (kline) data from Binance Futures
   */
  async function fetchKlines(symbol, interval, limit = 150) {
    try {
      const url = `${BASE}/fapi/v1/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
      const resp = await fetch(url);
      if (!resp.ok) return [];
      const data = await resp.json();
      return data.map(item => ({
        openTime:  item[0],
        open:      parseFloat(item[1]),
        high:      parseFloat(item[2]),
        low:       parseFloat(item[3]),
        close:     parseFloat(item[4]),
        volume:    parseFloat(item[5]),
        closeTime: item[6]
      }));
    } catch (e) {
      console.error('[BinanceClient] fetchKlines error:', e);
      return [];
    }
  }

  /**
   * Fetch top symbols by 24h quote volume from Binance Futures
   */
  async function fetchTopSymbols(limitCount = 10) {
    try {
      const url = `${BASE}/fapi/v1/ticker/24hr`;
      const resp = await fetch(url);
      if (!resp.ok) return defaultSymbols();
      const data = await resp.json();

      const candidates = data
        .filter(t => t.symbol.endsWith('USDT'))
        .filter(t => parseFloat(t.quoteVolume) >= 10_000_000)
        .filter(t => parseFloat(t.lastPrice) >= 0.0001)
        .map(t => ({ symbol: t.symbol, vol: parseFloat(t.quoteVolume) }))
        .sort((a, b) => b.vol - a.vol)
        .slice(0, limitCount)
        .map(t => t.symbol);

      return candidates.length > 0 ? candidates : defaultSymbols();
    } catch (e) {
      console.error('[BinanceClient] fetchTopSymbols error:', e);
      return defaultSymbols();
    }
  }

  /**
   * Fetch all futures prices
   */
  async function fetchAllPrices() {
    try {
      const url = `${BASE}/fapi/v1/ticker/price`;
      const resp = await fetch(url);
      if (!resp.ok) return {};
      const data = await resp.json();
      const prices = {};
      data.forEach(t => { prices[t.symbol] = parseFloat(t.price); });
      return prices;
    } catch (e) {
      console.error('[BinanceClient] fetchAllPrices error:', e);
      return {};
    }
  }

  /**
   * Fetch market caps from CoinGecko (cached 1h)
   */
  async function fetchMarketCaps() {
    const now = Date.now();
    if (Object.keys(marketCapCache).length > 0 && (now - lastCacheTime) < 3_600_000) {
      return marketCapCache;
    }
    try {
      const url = `${CG_BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1`;
      const resp = await fetch(url);
      if (!resp.ok) return marketCapCache;
      const data = await resp.json();
      const caps = {};
      data.forEach(c => { caps[c.symbol.toUpperCase()] = c.market_cap; });
      marketCapCache = caps;
      lastCacheTime = now;
      return caps;
    } catch (e) {
      console.error('[BinanceClient] fetchMarketCaps error:', e);
      return marketCapCache;
    }
  }

  /**
   * Fetch Fear & Greed index from alternative.me
   */
  async function fetchFearGreed() {
    try {
      const resp = await fetch('https://api.alternative.me/fng/?limit=1');
      if (!resp.ok) return { value: 50, classification: 'محايد 😐' };
      const data = await resp.json();
      const item = data.data[0];
      const value = parseInt(item.value);
      let classification;
      if (value <= 20) classification = 'خوف شديد 😱';
      else if (value <= 40) classification = 'خوف 😨';
      else if (value <= 60) classification = 'محايد 😐';
      else if (value <= 80) classification = 'طمع 🤑';
      else classification = 'طمع شديد 🚀';
      return { value, classification };
    } catch (e) {
      return { value: 50, classification: 'محايد 😐' };
    }
  }

  /**
   * Fetch BTC 1h klines to compute market trend
   */
  async function fetchMarketTrend() {
    try {
      const klines = await fetchKlines('BTCUSDT', '1h', 24);
      if (klines.length < 5) return { value: 50, classification: 'محايد ⚖️' };
      const closes = klines.map(k => k.close);
      const first = closes[0];
      const last = closes[closes.length - 1];
      const changePct = ((last - first) / first) * 100;

      let value = 50;
      if (changePct > 3) value = 80;
      else if (changePct > 1) value = 65;
      else if (changePct > 0) value = 55;
      else if (changePct > -1) value = 45;
      else if (changePct > -3) value = 30;
      else value = 15;

      let classification;
      if (value >= 70) classification = 'صعود قوي 📈';
      else if (value >= 55) classification = 'صعود خفيف 🟢';
      else if (value >= 45) classification = 'تذبذب / مسار عرضي ⚖️';
      else if (value >= 30) classification = 'هبوط خفيف 🔴';
      else classification = 'هبوط حاد 📉';

      return { value, classification };
    } catch (e) {
      return { value: 50, classification: 'محايد ⚖️' };
    }
  }

  function defaultSymbols() {
    return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'DOGEUSDT', 'XRPUSDT', 'ADAUSDT'];
  }

  return { fetchKlines, fetchTopSymbols, fetchAllPrices, fetchMarketCaps, fetchFearGreed, fetchMarketTrend };
})();
