// =============================================
//  BROKER FACTORY
//  Returns the right client based on config
// =============================================

const DhanClient   = require('../dhan/dhanClient');
const AlpacaClient = require('../alpaca/alpacaClient');
const logger       = require('../utils/logger');

/**
 * Returns the active broker client based on BROKER env var
 * Supported: 'dhan' (default) | 'alpaca'
 */
function createBrokerClient() {
  const broker = (process.env.BROKER || 'dhan').toLowerCase();

  if (broker === 'alpaca') {
    logger.info('🏦 Broker: Alpaca Markets');
    return new AlpacaClient();
  }

  logger.info('🏦 Broker: Dhan');
  return new DhanClient();
}

module.exports = { createBrokerClient };
