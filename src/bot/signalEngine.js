// =============================================
//  SIGNAL ENGINE - Combines Stochastic signals
//  with volume & trend filters
// =============================================

const StochasticIndicator = require('./stochastic');
const logger = require('../utils/logger');

class SignalEngine {
  constructor(config) {
    this.config = config;
  }

  /**
   * Run full analysis on candle data for a symbol
   * @param {string} symbol
   * @param {Array}  candles - OHLCV array
   * @param {string} timeframe - 'intraday' | 'weekly' | 'monthly' | 'yearly'
   * @returns {object} Full signal report
   */
  analyze(symbol, candles, timeframe = 'intraday') {
    const tfConfig = this.config.timeframes[timeframe];
    if (!tfConfig) throw new Error(`Unknown timeframe: ${timeframe}`);

    const stoch = new StochasticIndicator(
      tfConfig.stochastic.kPeriod,
      tfConfig.stochastic.dPeriod,
      tfConfig.stochastic.slowing
    );

    const stochResult = stoch.calculate(candles);
    const signal      = stoch.getSignal(stochResult, tfConfig.oversold, tfConfig.overbought);

    // Additional filters
    const trendFilter = this._trendFilter(candles);
    const volumeFilter = this._volumeFilter(candles);

    // Confirm signal with trend alignment
    let finalSignal = signal.signal;
    let confirmation = [];

    if (signal.signal === 'BUY' && trendFilter.trend === 'DOWN') {
      finalSignal = 'HOLD';
      confirmation.push('⚠️ BUY signal ignored - downtrend detected');
    }
    if (signal.signal === 'SELL' && trendFilter.trend === 'UP') {
      finalSignal = 'HOLD';
      confirmation.push('⚠️ SELL signal ignored - uptrend detected');
    }
    if (!volumeFilter.sufficient) {
      confirmation.push('⚠️ Low volume - signal weak');
    }

    const lastCandle = candles[candles.length - 1];
    const report = {
      symbol,
      timeframe,
      timestamp: new Date().toISOString(),
      price: lastCandle.close,
      stochastic: {
        k: stochResult.kValue,
        d: stochResult.dValue,
        kPrev: stochResult.kPrev,
        dPrev: stochResult.dPrev,
      },
      rawSignal: signal.signal,
      finalSignal,
      signalStrength: signal.strength || 'N/A',
      reason: signal.reason,
      trend: trendFilter.trend,
      volume: volumeFilter,
      confirmation,
      targets: finalSignal === 'BUY' || finalSignal === 'SELL'
        ? this._calcTargets(lastCandle.close, finalSignal, tfConfig)
        : null,
    };

    logger.info(`[${symbol}][${timeframe}] Signal: ${finalSignal} | K:${stochResult.kValue} D:${stochResult.dValue}`);
    return report;
  }

  /** Simple EMA-based trend filter */
  _trendFilter(candles) {
    if (candles.length < 20) return { trend: 'NEUTRAL', ema20: null };
    const closes = candles.map(c => c.close);
    const ema20 = this._ema(closes, 20);
    const last = closes[closes.length - 1];
    return {
      trend: last > ema20 ? 'UP' : last < ema20 ? 'DOWN' : 'NEUTRAL',
      ema20: parseFloat(ema20.toFixed(2)),
    };
  }

  /** Volume spike filter */
  _volumeFilter(candles) {
    if (candles.length < 10) return { sufficient: true, avgVolume: 0, lastVolume: 0 };
    const vols = candles.slice(-10).map(c => c.volume || 0);
    const avg = vols.reduce((s, v) => s + v, 0) / vols.length;
    const last = vols[vols.length - 1];
    return {
      sufficient: last >= avg * 0.7,
      avgVolume: Math.round(avg),
      lastVolume: last,
      ratio: avg > 0 ? parseFloat((last / avg).toFixed(2)) : 1,
    };
  }

  /** EMA calculation */
  _ema(values, period) {
    const k = 2 / (period + 1);
    let ema = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
    }
    return ema;
  }

  /** Calculate SL and Target levels */
  _calcTargets(price, signal, tfConfig) {
    if (signal === 'BUY') {
      return {
        entry: price,
        stopLoss: parseFloat((price * (1 - tfConfig.stopLossPercent / 100)).toFixed(2)),
        target:   parseFloat((price * (1 + tfConfig.targetPercent / 100)).toFixed(2)),
        riskReward: parseFloat((tfConfig.targetPercent / tfConfig.stopLossPercent).toFixed(2)),
      };
    } else {
      return {
        entry: price,
        stopLoss: parseFloat((price * (1 + tfConfig.stopLossPercent / 100)).toFixed(2)),
        target:   parseFloat((price * (1 - tfConfig.targetPercent / 100)).toFixed(2)),
        riskReward: parseFloat((tfConfig.targetPercent / tfConfig.stopLossPercent).toFixed(2)),
      };
    }
  }
}

module.exports = SignalEngine;
