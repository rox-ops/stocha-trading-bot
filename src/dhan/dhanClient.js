// =============================================
//  DHAN API CLIENT
//  Covers: Historical Data, Order Placement,
//  Portfolio, WebSocket Live Feed
// =============================================

const axios  = require('axios');
const WebSocket = require('ws');
const logger = require('../utils/logger');

class DhanClient {
  constructor() {
    this.accessToken = process.env.DHAN_ACCESS_TOKEN;
    this.clientId    = process.env.DHAN_CLIENT_ID;
    this.baseUrl     = 'https://api.dhan.co';
    this.wsUrl       = 'wss://api-feed.dhan.co';
    this.ws          = null;
    this.liveFeeds   = {};   // { securityId: callback }

    this.http = axios.create({
      baseURL: this.baseUrl,
      timeout: 15000,
      headers: {
        'access-token':  this.accessToken,
        'client-id':     this.clientId,
        'Content-Type':  'application/json',
      },
    });

    this._setupInterceptors();
  }

  _setupInterceptors() {
    this.http.interceptors.response.use(
      res => res,
      err => {
        const msg = err.response?.data?.message || err.message;
        logger.error(`[DhanAPI] Error: ${msg}`);
        throw err;
      }
    );
  }

  // ------------------------------------------------
  //  HISTORICAL DATA
  // ------------------------------------------------

  /**
   * Fetch historical candle data
   * @param {string} securityId
   * @param {string} exchangeSegment  - 'NSE_EQ' | 'NSE_FNO' etc.
   * @param {string} instrument       - 'EQUITY' | 'INDEX'
   * @param {string} interval         - '1' | '5' | '15' | '25' | '60' | 'D' | 'W' | 'M'
   * @param {string} fromDate         - 'YYYY-MM-DD'
   * @param {string} toDate           - 'YYYY-MM-DD'
   */
  async getHistoricalData(securityId, exchangeSegment, instrument = 'EQUITY', interval, fromDate, toDate) {
    try {
      let endpoint, payload;

      if (['D', 'W', 'M'].includes(interval)) {
        // Daily/Weekly/Monthly
        endpoint = '/v2/charts/historical';
        payload  = { securityId, exchangeSegment, instrument, expiryCode: 0, fromDate, toDate };
      } else {
        // Intraday (minute-level)
        endpoint = '/v2/charts/intraday';
        payload  = { securityId, exchangeSegment, instrument, interval, fromDate, toDate };
      }

      const res = await this.http.post(endpoint, payload);
      return this._parseCandles(res.data);
    } catch (err) {
      logger.error(`[DhanClient] getHistoricalData failed: ${err.message}`);
      throw err;
    }
  }

  /**
   * Parse Dhan API candle response into standard OHLCV format
   */
  _parseCandles(data) {
    if (!data || !data.open) return [];
    const candles = [];
    for (let i = 0; i < data.open.length; i++) {
      candles.push({
        timestamp: data.timestamp?.[i] || null,
        open:   data.open[i],
        high:   data.high[i],
        low:    data.low[i],
        close:  data.close[i],
        volume: data.volume?.[i] || 0,
      });
    }
    return candles;
  }

  // ------------------------------------------------
  //  ORDERS
  // ------------------------------------------------

  /**
   * Place an order on Dhan
   * @param {object} orderParams
   */
  async placeOrder(orderParams) {
    const payload = {
      dhanClientId:      this.clientId,
      transactionType:   orderParams.side,          // 'BUY' | 'SELL'
      exchangeSegment:   orderParams.exchangeSegment,
      productType:       orderParams.productType || 'INTRADAY',  // 'INTRADAY' | 'CNC'
      orderType:         orderParams.orderType   || 'MARKET',
      validity:          'DAY',
      securityId:        orderParams.securityId,
      quantity:          orderParams.quantity,
      price:             orderParams.price  || 0,
      triggerPrice:      orderParams.triggerPrice || 0,
    };

    const res = await this.http.post('/v2/orders', payload);
    logger.info(`[DhanClient] Order placed: ${JSON.stringify(res.data)}`);
    return res.data;
  }

  /**
   * Get all open orders
   */
  async getOrders() {
    const res = await this.http.get('/v2/orders');
    return res.data;
  }

  /**
   * Cancel an order
   */
  async cancelOrder(orderId) {
    const res = await this.http.delete(`/v2/orders/${orderId}`);
    return res.data;
  }

  // ------------------------------------------------
  //  PORTFOLIO & HOLDINGS
  // ------------------------------------------------

  async getPositions() {
    const res = await this.http.get('/v2/positions');
    return res.data;
  }

  async getHoldings() {
    const res = await this.http.get('/v2/holdings');
    return res.data;
  }

  async getFunds() {
    const res = await this.http.get('/v2/fundlimit');
    return res.data;
  }

  // ------------------------------------------------
  //  LIVE MARKET FEED (WebSocket)
  // ------------------------------------------------

  /**
   * Connect to Dhan live feed WebSocket
   * @param {Array}    securities  - [{securityId, exchangeSegment}, ...]
   * @param {Function} onTick      - Callback receiving live tick data
   */
  connectLiveFeed(securities, onTick) {
    if (this.ws) {
      logger.warn('[DhanClient] WebSocket already connected');
      return;
    }

    this.ws = new WebSocket(this.wsUrl);

    this.ws.on('open', () => {
      logger.info('[DhanClient] WebSocket connected');

      // Subscribe to market data
      const subscribeMsg = {
        RequestCode: 21,       // Subscribe Ticker
        InstrumentCount: securities.length,
        InstrumentList: securities.map(s => ({
          ExchangeSegment: s.exchangeSegment,
          SecurityId:      s.securityId,
        })),
      };
      this.ws.send(JSON.stringify(subscribeMsg));
    });

    this.ws.on('message', (data) => {
      try {
        const tick = JSON.parse(data.toString());
        if (onTick) onTick(tick);
      } catch (e) {
        // Binary data or other format
      }
    });

    this.ws.on('close', () => {
      logger.warn('[DhanClient] WebSocket closed. Reconnecting in 5s...');
      this.ws = null;
      setTimeout(() => this.connectLiveFeed(securities, onTick), 5000);
    });

    this.ws.on('error', (err) => {
      logger.error(`[DhanClient] WebSocket error: ${err.message}`);
    });
  }

  disconnectLiveFeed() {
    if (this.ws) {
      this.ws.terminate();
      this.ws = null;
    }
  }

  /**
   * Get current LTP for a security
   */
  async getLTP(securityId, exchangeSegment) {
    try {
      const res = await this.http.post('/v2/marketfeed/ltp', {
        NSE_EQ: exchangeSegment === 'NSE_EQ' ? [parseInt(securityId)] : [],
        NSE_FNO: exchangeSegment === 'NSE_FNO' ? [parseInt(securityId)] : [],
      });
      return res.data?.data?.NSE_EQ?.[securityId]?.last_price || null;
    } catch {
      return null;
    }
  }
}

module.exports = DhanClient;
