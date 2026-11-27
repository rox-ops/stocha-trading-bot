// =============================================
//  PAPER TRADING ENGINE
//  Simulates trades without real money
// =============================================

const EventEmitter = require('events');
const logger = require('../utils/logger');

class PaperTrader extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    const pc = config.paperTrading;

    this.capital    = pc.initialCapital;
    this.available  = pc.initialCapital;
    this.perTrade   = pc.capitalPerTrade;

    this.positions  = [];    // Open positions
    this.trades     = [];    // All completed trades
    this.orders     = [];    // Order log
    this.pnl        = 0;
    this.stats      = {
      totalTrades: 0,
      winners: 0,
      losers: 0,
      maxWin: 0,
      maxLoss: 0,
      totalPnl: 0,
    };
  }

  // ------------------------------------------------
  //  PLACE ORDER
  // ------------------------------------------------

  placeOrder(signal, currentPrice) {
    const { symbol, securityId, exchangeSegment, targets, timeframe } = signal;

    if (signal.finalSignal !== 'BUY' && signal.finalSignal !== 'SELL') return null;

    // Check if position already open for this symbol
    if (this.positions.find(p => p.symbol === symbol && p.timeframe === timeframe)) {
      logger.info(`[Paper] Already have position in ${symbol} [${timeframe}]`);
      return null;
    }

    // Check capital
    const qty = Math.floor(this.perTrade / currentPrice);
    if (qty < 1 || this.available < currentPrice * qty) {
      logger.warn(`[Paper] Insufficient capital for ${symbol}`);
      return null;
    }

    const cost = qty * currentPrice;
    this.available -= cost;

    const order = {
      id:              `PO-${Date.now()}`,
      symbol,
      securityId,
      exchangeSegment,
      timeframe,
      side:            signal.finalSignal,
      qty,
      entryPrice:      currentPrice,
      stopLoss:        targets?.stopLoss,
      target:          targets?.target,
      entryTime:       new Date().toISOString(),
      status:          'OPEN',
      stochK:          signal.stochastic?.k,
      stochD:          signal.stochastic?.d,
      reason:          signal.reason,
    };

    this.positions.push(order);
    this.orders.push({ ...order, event: 'OPEN' });

    logger.info(`[Paper] BUY ${qty} ${symbol} @ ₹${currentPrice} | SL:${targets?.stopLoss} T:${targets?.target}`);
    this.emit('orderPlaced', order);
    return order;
  }

  // ------------------------------------------------
  //  MARK-TO-MARKET (called on each tick/candle)
  // ------------------------------------------------

  updatePositions(prices) {
    // prices: { 'RELIANCE': 2450.5, ... }
    const closedNow = [];

    this.positions = this.positions.filter(pos => {
      const ltp = prices[pos.symbol];
      if (!ltp) return true;

      const isBuy  = pos.side === 'BUY';
      const slHit  = isBuy ? ltp <= pos.stopLoss : ltp >= pos.stopLoss;
      const tgtHit = isBuy ? ltp >= pos.target   : ltp <= pos.target;

      if (slHit || tgtHit) {
        const exitPrice = ltp;
        const pnl = isBuy
          ? (exitPrice - pos.entryPrice) * pos.qty
          : (pos.entryPrice - exitPrice) * pos.qty;

        const closed = {
          ...pos,
          exitPrice,
          exitTime: new Date().toISOString(),
          pnl: parseFloat(pnl.toFixed(2)),
          status: slHit ? 'SL_HIT' : 'TARGET_HIT',
          exitReason: slHit ? '🔴 Stop Loss Hit' : '🟢 Target Hit',
        };

        this.available += pos.qty * exitPrice;
        this.pnl       += pnl;
        this.stats.totalTrades++;
        this.stats.totalPnl += pnl;

        if (pnl > 0) {
          this.stats.winners++;
          this.stats.maxWin = Math.max(this.stats.maxWin, pnl);
        } else {
          this.stats.losers++;
          this.stats.maxLoss = Math.min(this.stats.maxLoss, pnl);
        }

        this.trades.push(closed);
        this.orders.push({ ...closed, event: 'CLOSE' });
        closedNow.push(closed);

        logger.info(`[Paper] CLOSED ${pos.symbol} @ ₹${exitPrice} | P&L: ₹${pnl.toFixed(2)} | ${closed.exitReason}`);
        this.emit('orderClosed', closed);
        return false;
      }

      return true;
    });

    return closedNow;
  }

  // ------------------------------------------------
  //  MANUAL EXIT
  // ------------------------------------------------

  exitPosition(orderId, currentPrice) {
    const idx = this.positions.findIndex(p => p.id === orderId);
    if (idx === -1) return null;

    const pos = this.positions[idx];
    const isBuy = pos.side === 'BUY';
    const pnl   = isBuy
      ? (currentPrice - pos.entryPrice) * pos.qty
      : (pos.entryPrice - currentPrice) * pos.qty;

    const closed = {
      ...pos,
      exitPrice:  currentPrice,
      exitTime:   new Date().toISOString(),
      pnl:        parseFloat(pnl.toFixed(2)),
      status:     'MANUAL_EXIT',
      exitReason: '👤 Manual Exit',
    };

    this.available    += pos.qty * currentPrice;
    this.pnl          += pnl;
    this.stats.totalTrades++;
    this.stats.totalPnl += pnl;
    pnl > 0 ? this.stats.winners++ : this.stats.losers++;

    this.trades.push(closed);
    this.orders.splice(idx, 1);
    this.positions.splice(idx, 1);
    this.emit('orderClosed', closed);
    return closed;
  }

  // ------------------------------------------------
  //  PORTFOLIO SNAPSHOT
  // ------------------------------------------------

  getPortfolio(livePrices = {}) {
    const openPnl = this.positions.reduce((sum, pos) => {
      const ltp = livePrices[pos.symbol] || pos.entryPrice;
      const pnl = pos.side === 'BUY'
        ? (ltp - pos.entryPrice) * pos.qty
        : (pos.entryPrice - ltp) * pos.qty;
      return sum + pnl;
    }, 0);

    return {
      capital:          this.capital,
      available:        parseFloat(this.available.toFixed(2)),
      invested:         parseFloat((this.capital - this.available).toFixed(2)),
      realizedPnl:      parseFloat(this.pnl.toFixed(2)),
      unrealizedPnl:    parseFloat(openPnl.toFixed(2)),
      totalPnl:         parseFloat((this.pnl + openPnl).toFixed(2)),
      openPositions:    this.positions,
      recentTrades:     this.trades.slice(-20),
      stats:            {
        ...this.stats,
        winRate: this.stats.totalTrades > 0
          ? parseFloat(((this.stats.winners / this.stats.totalTrades) * 100).toFixed(1))
          : 0,
      },
    };
  }
}

module.exports = PaperTrader;
