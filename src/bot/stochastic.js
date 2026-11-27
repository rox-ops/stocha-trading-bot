// =============================================
//  STOCHASTIC INDICATOR ENGINE
//  Calculates %K and %D lines
// =============================================

class StochasticIndicator {
  /**
   * @param {number} kPeriod  - Lookback period for %K (default 14)
   * @param {number} dPeriod  - Smoothing for %D (default 3)
   * @param {number} slowing  - Slowing period (default 3)
   */
  constructor(kPeriod = 14, dPeriod = 3, slowing = 3) {
    this.kPeriod = kPeriod;
    this.dPeriod = dPeriod;
    this.slowing = slowing;
  }

  /**
   * Calculate Raw %K values
   * @param {Array} candles - [{high, low, close}, ...]
   */
  _rawK(candles) {
    const rawKValues = [];
    for (let i = this.kPeriod - 1; i < candles.length; i++) {
      const slice = candles.slice(i - this.kPeriod + 1, i + 1);
      const highestHigh = Math.max(...slice.map(c => c.high));
      const lowestLow   = Math.min(...slice.map(c => c.low));
      const close       = candles[i].close;
      const rawK = highestHigh === lowestLow
        ? 50
        : ((close - lowestLow) / (highestHigh - lowestLow)) * 100;
      rawKValues.push(rawK);
    }
    return rawKValues;
  }

  /**
   * Simple Moving Average helper
   */
  _sma(arr, period) {
    const result = [];
    for (let i = period - 1; i < arr.length; i++) {
      const slice = arr.slice(i - period + 1, i + 1);
      result.push(slice.reduce((s, v) => s + v, 0) / period);
    }
    return result;
  }

  /**
   * Calculate full Stochastic (%K smoothed, %D)
   * @param {Array} candles - Array of OHLC candles
   * @returns {{ k: number[], d: number[], signal: string, kValue: number, dValue: number }}
   */
  calculate(candles) {
    if (candles.length < this.kPeriod + this.dPeriod + this.slowing) {
      return { k: [], d: [], signal: 'WAIT', kValue: null, dValue: null };
    }

    const rawK    = this._rawK(candles);
    const smoothK = this._sma(rawK, this.slowing);   // Slow %K
    const dLine   = this._sma(smoothK, this.dPeriod); // %D

    const kValue = smoothK[smoothK.length - 1];
    const dValue = dLine[dLine.length - 1];
    const kPrev  = smoothK[smoothK.length - 2];
    const dPrev  = dLine[dLine.length - 2];

    return {
      k: smoothK,
      d: dLine,
      kValue: parseFloat(kValue.toFixed(2)),
      dValue: parseFloat(dValue.toFixed(2)),
      kPrev:  parseFloat((kPrev || 0).toFixed(2)),
      dPrev:  parseFloat((dPrev || 0).toFixed(2)),
    };
  }

  /**
   * Generate BUY / SELL / HOLD signal
   * @param {object} stoch - result from calculate()
   * @param {number} oversold  - oversold threshold (default 20)
   * @param {number} overbought - overbought threshold (default 80)
   */
  getSignal(stoch, oversold = 20, overbought = 80) {
    const { kValue, dValue, kPrev, dPrev } = stoch;
    if (kValue === null) return { signal: 'WAIT', reason: 'Not enough data' };

    // BUY: %K crosses above %D in oversold zone
    if (kValue > dValue && kPrev <= dPrev && kValue < oversold + 10) {
      return {
        signal: 'BUY',
        reason: `%K(${kValue}) crossed above %D(${dValue}) in oversold zone`,
        strength: kValue < oversold ? 'STRONG' : 'MODERATE',
      };
    }

    // SELL: %K crosses below %D in overbought zone
    if (kValue < dValue && kPrev >= dPrev && kValue > overbought - 10) {
      return {
        signal: 'SELL',
        reason: `%K(${kValue}) crossed below %D(${dValue}) in overbought zone`,
        strength: kValue > overbought ? 'STRONG' : 'MODERATE',
      };
    }

    // Extreme oversold (potential reversal)
    if (kValue < oversold && dValue < oversold) {
      return { signal: 'WATCH_BUY', reason: `Both in oversold (K:${kValue}, D:${dValue})` };
    }

    // Extreme overbought (potential reversal)
    if (kValue > overbought && dValue > overbought) {
      return { signal: 'WATCH_SELL', reason: `Both in overbought (K:${kValue}, D:${dValue})` };
    }

    return { signal: 'HOLD', reason: `K:${kValue}, D:${dValue} - no crossover signal` };
  }
}

module.exports = StochasticIndicator;
