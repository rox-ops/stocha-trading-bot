// =============================================
//  ENTRY POINT
// =============================================

require('dotenv').config();
const TradingBot = require('./bot');
const UIServer   = require('./ui/server');
const config     = require('../config/default');
const logger     = require('./utils/logger');

(async () => {
  try {
    logger.info('====================================');
    logger.info('  STOCHASTIC TRADING BOT  v1.0');
    logger.info('====================================');

    const bot = new TradingBot();
    const ui  = new UIServer(bot, config);

    ui.start();
    await bot.start();

    // Handle graceful shutdown
    process.on('SIGINT', () => {
      logger.info('\n👋 Shutting down...');
      bot.client.disconnectLiveFeed?.();
      process.exit(0);
    });

  } catch (err) {
    logger.error(`Fatal error: ${err.message}`);
    process.exit(1);
  }
})();
