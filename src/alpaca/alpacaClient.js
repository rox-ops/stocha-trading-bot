// =============================================
//  ALPACA API CLIENT
//  US Markets + Paper Trading Support
//  REST API v2 + WebSocket Data Feed
// =============================================

const axios   = require('axios');
const WebSocket = require('ws');
const logger  = require('../utils/logger');

class AlpacaClient {
  constructor() {
    this.apiKey    = process.env.ALPACA_API_KEY;
    this.apiSecret = process.env.ALPACA_API_SECRET;
    this.paper     = process.env.ALPACA_PAPER !== 'false'; // default: paper mode

    // Base URLs — paper vs live
    this.baseUrl  = this.paper
      ? 'https://paper-api.alpaca.markets'
      : 'https://api.alpaca.markets';
    this.dataUrl  = 'https://data.alpaca.markets';

    // WebSocket feed URLs
    this.wsUrl    = this.paper
      ? 'wss://paper-api.alpaca.markets/stream'
      : 'wss://stream.data.alpaca.markets/v2/iex'; // IEX real-time feed

    this.ws       = null;
    this._wsReady = false;

    // Axios instances
    const headers = {
      'APCA-API-KEY-ID':     this.apiKey,
      'APCA-API-SECRET-KEY': this.apiSecret,
      'Content-Type':        'application/json',
    };

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: 15000,
      headers,
    });

    this.dataHttp = axios.create({
      baseURL: this.dataUrl,
      timeout: 15000,
      headers,
    });

    this._setupInterceptors();
    logger.info(`[Alpaca] Initialized — ${this.paper ? '📄 Paper' : '🔴 Live'} mode`);
  }

  _setupInterceptors() {
    const handler = err => {
      const msg = err.response?.data?.message || err.message;
      logger.error(`[AlpacaAPI] ${err.response?.status || ''} ${msg}`);
      throw err;
    };
    this.http.interceptors.response.use(r => r, handler);
    this.dataHttp.interceptors.response.use(r => r, handler);
  }

  // ------------------------------------------------
  //  ACCOUNT
  // ------------------------------------------------

  async getAccount() {
    const res = await this.http.get('/v2/account');
    return res.data;
  }

  // ------------------------------------------------
  //  HISTORICAL DATA (Alpaca Data API v2)
  // ------------------------------------------------

  /**
   * Get historical bars for a symbol
   * @param {string} symbol   - e.g. 'AAPL'
   * @param {string} timeframe - '5Min' | '1Hour' | '1Day' | '1Week' | '1Month'
   * @param {string} start    - ISO date 'YYYY-MM-DD'
   * @param {string} end      - ISO date 'YYYY-MM-DD'
   * @param {number} limit    - max bars (default 1000)
   */
  async getHistoricalData(symbol, timeframe = '5Min', start, end, limit = 1000) {
    try {
      const res = await this.dataHttp.get(`/v2/stocks/${symbol}/bars`, {
        params: {
          timeframe,
          start:     `${start}T00:00:00Z`,
          end:       `${end}T23:59:59Z`,
          limit,
          feed:      'iex',      // 'sip' needs premium; 'iex' is free
          adjustment: 'raw',
        },
      });

      return this._parseBars(res.data.bars || []);
    } catch (err) {
      logger.error(`[Alpaca] getHistoricalData(${symbol}) failed: ${err.message}`);
      throw err;
    }
  }

  /**
   * Parse Alpaca bars into standard OHLCV format
   */
  _parseBars(bars) {
    return bars.map(b => ({
      timestamp: b.t,
      open:   b.o,
      high:   b.h,
      low:    b.l,
      close:  b.c,
      volume: b.v,
    }));
  }

  /**
   * Get latest quote / snapshot for a symbol
   */
  async getLatestQuote(symbol) {
    try {
      const res = await this.dataHttp.get(`/v2/stocks/${symbol}/snapshot`, {
        params: { feed: 'iex' },
      });
      return res.data?.latestTrade?.p || res.data?.latestQuote?.ap || null;
    } catch {
      return null;
    }
  }

  /**
   * Get latest quotes for multiple symbols
   */
  async getLatestQuotes(symbols) {
    try {
      const res = await this.dataHttp.get('/v2/stocks/snapshots', {
        params: { symbols: symbols.join(','), feed: 'iex' },
      });
      const result = {};
      for (const [sym, snap] of Object.entries(res.data || {})) {
        result[sym] = snap?.latestTrade?.p || snap?.latestQuote?.ap || null;
      }
      return result;
    } catch {
      return {};
    }
  }

  // ------------------------------------------------
  //  ORDERS
  // ------------------------------------------------

  /**
   * Place a market or limit order
   * @param {object} params
   * @param {string} params.symbol
   * @param {string} params.side         - 'buy' | 'sell'
   * @param {number} params.qty
   * @param {string} params.orderType    - 'market' | 'limit' | 'stop_limit'
   * @param {string} params.timeInForce  - 'day' | 'gtc' | 'ioc' | 'fok'
   * @param {number} [params.limitPrice]
   * @param {number} [params.stopPrice]
   * @param {number} [params.stopLoss]   - bracket order SL
   * @param {number} [params.takeProfit] - bracket order TP
   */
  async placeOrder(params) {
    const payload = {
      symbol:        params.symbol,
      qty:           String(params.qty),
      side:          params.side.toLowerCase(),       // 'buy' | 'sell'
      type:          params.orderType || 'market',
      time_in_force: params.timeInForce || 'day',
    };

    if (params.limitPrice) payload.limit_price  = String(params.limitPrice);
    if (params.stopPrice)  payload.stop_price   = String(params.stopPrice);

    // Bracket order (auto SL + TP)
    if (params.stopLoss || params.takeProfit) {
      payload.order_class = 'bracket';
      if (params.stopLoss)   payload.stop_loss   = { stop_price: String(params.stopLoss) };
      if (params.takeProfit) payload.take_profit = { limit_price: String(params.takeProfit) };
    }

    const res = await this.http.post('/v2/orders', payload);
    logger.info(`[Alpaca] Order placed: ${params.side.toUpperCase()} ${params.qty} ${params.symbol} — ID: ${res.data.id}`);
    return res.data;
  }

  /**
   * Get all orders
   */
  async getOrders(status = 'open') {
    const res = await this.http.get('/v2/orders', { params: { status } });
    return res.data;
  }

  /**
   * Cancel a specific order
   */
  async cancelOrder(orderId) {
    await this.http.delete(`/v2/orders/${orderId}`);
    logger.info(`[Alpaca] Order cancelled: ${orderId}`);
  }

  /**
   * Cancel all open orders
   */
  async cancelAllOrders() {
    await this.http.delete('/v2/orders');
    logger.info('[Alpaca] All orders cancelled');
  }

  // ------------------------------------------------
  //  POSITIONS
  // ------------------------------------------------

  async getPositions() {
    const res = await this.http.get('/v2/positions');
    return res.data;
  }

  async closePosition(symbol) {
    const res = await this.http.delete(`/v2/positions/${symbol}`);
    return res.data;
  }

  async closeAllPositions() {
    const res = await this.http.delete('/v2/positions');
    return res.data;
  }

  // ------------------------------------------------
  //  PORTFOLIO HISTORY
  // ------------------------------------------------

  async getPortfolioHistory(period = '1D', timeframe = '5Min') {
    const res = await this.http.get('/v2/account/portfolio/history', {
      params: { period, timeframe },
    });
    return res.data;
  }

  // ------------------------------------------------
  //  LIVE WEBSOCKET FEED
  // ------------------------------------------------

  /**
   * Connect to Alpaca live data stream
   * @param {string[]} symbols  - e.g. ['AAPL', 'TSLA']
   * @param {Function} onTick   - called on each quote/trade update
   */
  connectLiveFeed(symbols, onTick) {
    if (this.ws) {
      logger.warn('[Alpaca] WebSocket already connected');
      return;
    }

    // For paper accounts, use the paper websocket stream
    const feedUrl = this.paper
      ? 'wss://stream.data.alpaca.markets/v2/iex'
      : 'wss://stream.data.alpaca.markets/v2/sip';

    this.ws = new WebSocket(feedUrl);

    this.ws.on('open', () => {
      logger.info('[Alpaca] WebSocket connected — authenticating...');

      // Step 1: Authenticate
      this.ws.send(JSON.stringify({
        action: 'auth',
        key:    this.apiKey,
        secret: this.apiSecret,
      }));
    });

    this.ws.on('message', (raw) => {
      try {
        const messages = JSON.parse(raw.toString());
        for (const msg of (Array.isArray(messages) ? messages : [messages])) {

          if (msg.T === 'success' && msg.msg === 'authenticated') {
            logger.info('[Alpaca] WebSocket authenticated ✅');
            // Step 2: Subscribe to quotes + trades
            this.ws.send(JSON.stringify({
              action:  'subscribe',
              quotes:  symbols,
              trades:  symbols,
            }));
            this._wsReady = true;
          }

          if (msg.T === 'q') {
            // Quote update
            onTick({ symbol: msg.S, ltp: msg.ap || msg.bp, type: 'quote', raw: msg });
          }

          if (msg.T === 't') {
            // Trade (last sale)
            onTick({ symbol: msg.S, ltp: msg.p, type: 'trade', raw: msg });
          }

          if (msg.T === 'error') {
            logger.error(`[Alpaca WS] Error: ${msg.msg} (code ${msg.code})`);
          }
        }
      } catch (e) {
        // ignore parse errors
      }
    });

    this.ws.on('close', () => {
      logger.warn('[Alpaca] WebSocket closed. Reconnecting in 5s...');
      this.ws       = null;
      this._wsReady = false;
      setTimeout(() => this.connectLiveFeed(symbols, onTick), 5000);
    });

    this.ws.on('error', err => {
      logger.error(`[Alpaca] WebSocket error: ${err.message}`);
    });
  }

  disconnectLiveFeed() {
    if (this.ws) {
      this.ws.terminate();
      this.ws       = null;
      this._wsReady = false;
      logger.info('[Alpaca] WebSocket disconnected');
    }
  }

  // ------------------------------------------------
  //  WATCHLIST (Alpaca native)
  // ------------------------------------------------

  async createWatchlist(name, symbols) {
    const res = await this.http.post('/v2/watchlists', { name, symbols });
    return res.data;
  }

  async getWatchlists() {
    const res = await this.http.get('/v2/watchlists');
    return res.data;
  }

  /**
   * Map Alpaca timeframe string from our internal timeframe name
   */
  static mapTimeframe(tfName, interval) {
    // interval is from config: '5', '15', '60', 'D', 'W', 'M'
    const map = {
      '1':  '1Min',
      '5':  '5Min',
      '15': '15Min',
      '25': '30Min',
      '60': '1Hour',
      'D':  '1Day',
      'W':  '1Week',
      'M':  '1Month',
    };
    return map[interval] || '5Min';
  }
}

module.exports = AlpacaClient;
