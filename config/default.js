// =============================================
//  STOCHASTIC TRADING BOT - DEFAULT CONFIG
// =============================================

module.exports = {
  // ---- TRADING MODE ----
  mode:   process.env.TRADING_MODE || 'paper',  // 'paper' | 'live'

  // ---- ACTIVE BROKER ----
  // 'dhan'   → Indian market via Dhan API
  // 'alpaca' → US market via Alpaca Markets API
  broker: process.env.BROKER || 'dhan',

  // ---- TIMEFRAME SETTINGS ----
  // Note: interval codes differ per broker.
  //   Dhan:   '5' | '15' | '60' | 'D' | 'W' | 'M'
  //   Alpaca: '5Min' | '15Min' | '1Hour' | '1Day' | '1Week' | '1Month'
  // The bot auto-maps these for the active broker.
  timeframes: {
    intraday: {
      enabled:      true,
      interval:     '5',               // 5-minute candles
      cronSchedule: '*/5 9-15 * * 1-5',
      // For Alpaca (US market hours EST): '*/5 9-15 * * 1-5'
      // cronSchedule_alpaca: '*/5 9-15 * * 1-5',
      stochastic:   { kPeriod: 14, dPeriod: 3, slowing: 3 },
      overbought:   80,
      oversold:     20,
      stopLossPercent:  0.5,
      targetPercent:    1.0,
      maxPositions:     3,
    },
    weekly: {
      enabled:      false,
      interval:     'D',
      cronSchedule: '0 9 * * 1',
      stochastic:   { kPeriod: 14, dPeriod: 3, slowing: 3 },
      overbought:   80,
      oversold:     20,
      stopLossPercent:  2.0,
      targetPercent:    4.0,
      maxPositions:     2,
    },
    monthly: {
      enabled:      false,
      interval:     'W',
      cronSchedule: '0 9 1 * *',
      stochastic:   { kPeriod: 14, dPeriod: 3, slowing: 3 },
      overbought:   80,
      oversold:     20,
      stopLossPercent:  5.0,
      targetPercent:    10.0,
      maxPositions:     2,
    },
    yearly: {
      enabled:      false,
      interval:     'M',
      cronSchedule: '0 9 1 1 *',
      stochastic:   { kPeriod: 14, dPeriod: 3, slowing: 3 },
      overbought:   80,
      oversold:     20,
      stopLossPercent:  10.0,
      targetPercent:    25.0,
      maxPositions:     1,
    },
  },

  // ---- WATCHLIST ----
  // Dhan:   use securityId + exchangeSegment
  // Alpaca: only symbol is needed (securityId ignored)
  watchlist: [
    // ----- DHAN (Indian stocks) -----
    // { symbol: 'RELIANCE',  securityId: '2885',  exchangeSegment: 'NSE_EQ' },
    // { symbol: 'TCS',       securityId: '11536', exchangeSegment: 'NSE_EQ' },
    // { symbol: 'INFY',      securityId: '1594',  exchangeSegment: 'NSE_EQ' },
    // { symbol: 'HDFCBANK',  securityId: '1333',  exchangeSegment: 'NSE_EQ' },
    // { symbol: 'ICICIBANK', securityId: '4963',  exchangeSegment: 'NSE_EQ' },

    // ----- ALPACA (US stocks) — uncomment when BROKER=alpaca -----
    { symbol: 'AAPL',  securityId: '', exchangeSegment: 'NASDAQ' },
    { symbol: 'TSLA',  securityId: '', exchangeSegment: 'NASDAQ' },
    { symbol: 'NVDA',  securityId: '', exchangeSegment: 'NASDAQ' },
    { symbol: 'MSFT',  securityId: '', exchangeSegment: 'NASDAQ' },
    { symbol: 'AMZN',  securityId: '', exchangeSegment: 'NASDAQ' },
  ],

  // ---- PAPER TRADING ----
  paperTrading: {
    initialCapital:  100000,   // ₹1,00,000 (or $1,000 for Alpaca)
    capitalPerTrade:  10000,   // Per trade allocation
  },

  // ---- SERVER ----
  server: {
    port: process.env.PORT || 3000,
  },

  // ---- DHAN API ----
  dhan: {
    baseUrl: 'https://api.dhan.co',
    wsUrl:   'wss://api-feed.dhan.co',
  },

  // ---- ALPACA API ----
  alpaca: {
    baseUrl:      'https://api.alpaca.markets',
    paperBaseUrl: 'https://paper-api.alpaca.markets',
    dataUrl:      'https://data.alpaca.markets',
    wsDataUrl:    'wss://stream.data.alpaca.markets/v2/iex',
    // Bracket orders: auto SL+TP per trade
    useBracketOrders: true,
  },
};
