// =============================================
//  MAIN BOT ORCHESTRATOR
//  Ties together: Signal Engine + Paper/Live Trading
//  + Scheduling + Event Emitting
// =============================================

require('dotenv').config();
const EventEmitter         = require('events');
const cron                 = require('node-cron');
const config               = require('../config/default');
const SignalEngine          = require('./bot/signalEngine');
const PaperTrader           = require('./paper/paperTrader');
const { createBrokerClient } = require('./brokerFactory');
const AlpacaClient          = require('./alpaca/alpacaClient');
const logger                = require('./utils/logger');

class TradingBot extends EventEmitter {
  constructor() {
    super();
    this.config       = config;
    this.broker       = config.broker || 'dhan';   // 'dhan' | 'alpaca'
    this.signalEngine = new SignalEngine(config);
    this.client       = createBrokerClient();      // Active broker client
    this.paper        = new PaperTrader(config);
    this.cronJobs     = {};
    this.signalHistory= [];
    this.livePrices   = {};

    logger.info(`🏦 Active broker: ${this.broker.toUpperCase()}`);

    // Forward paper trader events
    this.paper.on('orderPlaced', o => { this.emit('orderPlaced', o); this._pushPortfolio(); });
    this.paper.on('orderClosed', o => { this.emit('orderClosed', o); this._pushPortfolio(); });
  }

  // ------------------------------------------------
  //  STARTUP
  // ------------------------------------------------

  async start() {
    logger.info('🤖 Stochastic Trading Bot starting...');
    logger.info(`📊 Mode: ${this.config.mode.toUpperCase()}`);
    logger.info(`🏦 Broker: ${this.broker.toUpperCase()}`);

    this._setupSchedules();

    // Start live feed for price updates
    if (this.config.watchlist.length > 0) {
      const symbols = this.config.watchlist.map(s => s.symbol);

      if (this.broker === 'alpaca') {
        // Alpaca live feed — symbol-based
        this.client.connectLiveFeed(symbols, (tick) => this._onTick(tick));
      } else {
        // Dhan live feed — securityId-based
        this.client.connectLiveFeed(this.config.watchlist, (tick) => this._onTick(tick));
      }
    }

    logger.info('✅ Bot started. Monitoring watchlist...');
    this.emit('log', { level: 'info', msg: `🤖 Bot started (${this.broker.toUpperCase()})!` });
  }

  // ------------------------------------------------
  //  CRON SCHEDULES
  // ------------------------------------------------

  _setupSchedules() {
    const timezone = this.broker === 'alpaca' ? 'America/New_York' : 'Asia/Kolkata';

    Object.entries(this.config.timeframes).forEach(([tf, tfConfig]) => {
      if (!tfConfig.enabled) return;

      logger.info(`⏰ Scheduling [${tf}] with cron: ${tfConfig.cronSchedule} (${timezone})`);

      this.cronJobs[tf] = cron.schedule(tfConfig.cronSchedule, async () => {
        if (this.broker === 'alpaca' && tf === 'intraday') {
          const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          }).formatToParts(new Date());
          const hour = Number(parts.find(part => part.type === 'hour').value);
          const minute = Number(parts.find(part => part.type === 'minute').value);

          if (hour === 9 && minute < 35) return;
        }

        logger.info(`⚡ Cron triggered for [${tf}]`);
        await this._runAnalysis(tf);
      }, { timezone });
    });
  }

  reloadSchedules() {
    // Stop all existing
    Object.values(this.cronJobs).forEach(j => j.stop());
    this.cronJobs = {};
    this._setupSchedules();
    logger.info('🔄 Schedules reloaded');
  }

  // ------------------------------------------------
  //  ANALYSIS RUN (per timeframe)
  // ------------------------------------------------

  async _runAnalysis(timeframe) {
    const tfConfig = this.config.timeframes[timeframe];
    const today    = new Date().toISOString().split('T')[0];
    const from     = this._getFromDate(timeframe);

    for (const stock of this.config.watchlist) {
      try {
        logger.info(`🔍 Analyzing ${stock.symbol} [${timeframe}] via ${this.broker}`);

        let candles;

        if (this.broker === 'alpaca') {
          // Alpaca: map interval → Alpaca timeframe string
          const alpacaTf = AlpacaClient.mapTimeframe(timeframe, tfConfig.interval);
          candles = await this.client.getHistoricalData(
            stock.symbol, alpacaTf, from, today
          );
        } else {
          // Dhan
          candles = await this.client.getHistoricalData(
            stock.securityId,
            stock.exchangeSegment,
            'EQUITY',
            tfConfig.interval,
            from,
            today
          );
        }

        if (!candles || candles.length < 20) {
          logger.warn(`⚠️ Not enough candles for ${stock.symbol}`);
          continue;
        }

        const report = this.signalEngine.analyze(stock.symbol, candles, timeframe);
        report.securityId      = stock.securityId;
        report.exchangeSegment = stock.exchangeSegment;
        report.broker          = this.broker;

        this.signalHistory.unshift(report);
        if (this.signalHistory.length > 200) this.signalHistory.pop();

        this.emit('signal', report);
        this.emit('log', {
          level: 'info',
          msg: `[${stock.symbol}][${timeframe}] ${report.finalSignal} | K:${report.stochastic.k} D:${report.stochastic.d}`,
        });

        // Execute if signal is actionable
        if (['BUY', 'SELL'].includes(report.finalSignal)) {
          await this._execute(report, candles[candles.length - 1].close);
        }

      } catch (err) {
        logger.error(`❌ Error analyzing ${stock.symbol}: ${err.message}`);
        this.emit('log', { level: 'error', msg: `Error: ${stock.symbol} - ${err.message}` });
      }
    }
  }

  // ------------------------------------------------
  //  EXECUTE SIGNAL
  // ------------------------------------------------

  async _execute(signal, price) {
    if (this.config.mode === 'paper') {
      return this.paper.placeOrder(signal, price);
    }

    // ---- LIVE TRADING ----
    const qty = Math.floor(10000 / price);
    if (qty < 1) return;

    try {
      if (this.broker === 'alpaca') {
        // Alpaca bracket order (auto SL + TP)
        const order = await this.client.placeOrder({
          symbol:        signal.symbol,
          side:          signal.finalSignal.toLowerCase(), // 'buy' | 'sell'
          qty,
          orderType:     'market',
          timeInForce:   'day',
          stopLoss:      signal.targets?.stopLoss,
          takeProfit:    signal.targets?.target,
        });
        logger.info(`✅ [Alpaca] Order placed: ${JSON.stringify(order.id)}`);
        return order;

      } else {
        // Dhan live order
        const order = await this.client.placeOrder({
          securityId:      signal.securityId,
          exchangeSegment: signal.exchangeSegment,
          side:            signal.finalSignal,
          quantity:        qty,
          productType:     'INTRADAY',
          orderType:       'MARKET',
        });
        logger.info(`✅ [Dhan] Order placed: ${JSON.stringify(order)}`);
        return order;
      }
    } catch (err) {
      logger.error(`❌ Live order failed (${this.broker}): ${err.message}`);
    }
  }

  // ------------------------------------------------
  //  LIVE TICK HANDLER
  // ------------------------------------------------

  _onTick(tick) {
    // Normalize tick format across brokers
    // Alpaca tick: { symbol, ltp, type }
    // Dhan tick:   { security_id, last_price/ltp }

    let symbol, ltp;

    if (this.broker === 'alpaca') {
      symbol = tick.symbol;
      ltp    = tick.ltp;
    } else {
      // Dhan
      if (!tick || !tick.security_id) return;
      const stock = this.config.watchlist.find(
        s => s.securityId === String(tick.security_id)
      );
      if (!stock) return;
      symbol = stock.symbol;
      ltp    = tick.last_price || tick.ltp;
    }

    if (!symbol || !ltp) return;

    this.livePrices[symbol] = ltp;
    this.emit('tick', { symbol, ltp, broker: this.broker, time: new Date().toISOString() });

    // Update paper trader SL/Target checks
    if (this.config.mode === 'paper') {
      const closed = this.paper.updatePositions(this.livePrices);
      if (closed.length > 0) this._pushPortfolio();
    }
  }

  // ------------------------------------------------
  //  HELPERS
  // ------------------------------------------------

  _pushPortfolio() {
    this.emit('portfolio', this.paper.getPortfolio(this.livePrices));
  }

  _getFromDate(timeframe) {
    const now = new Date();
    const map = {
      intraday: 10,   // last 10 days
      weekly:   180,  // last 6 months
      monthly:  730,  // last 2 years
      yearly:   1825, // last 5 years
    };
    const days = map[timeframe] || 60;
    now.setDate(now.getDate() - days);
    return now.toISOString().split('T')[0];
  }

  getPortfolio()     { return this.paper.getPortfolio(this.livePrices); }
  getSignalHistory() { return this.signalHistory; }
  manualExit(id, price) { return this.paper.exitPosition(id, price); }

  /** Manual trigger analysis (for testing from UI) */
  async triggerAnalysis(timeframe) {
    logger.info(`🔧 Manual trigger: [${timeframe}]`);
    await this._runAnalysis(timeframe);
  }
}

module.exports = TradingBot;
