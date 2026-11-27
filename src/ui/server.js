// =============================================
//  EXPRESS + SOCKET.IO SERVER
//  Serves dashboard & pushes real-time events
// =============================================

const express  = require('express');
const http     = require('http');
const socketIo = require('socket.io');
const path     = require('path');
const cors     = require('cors');
const helmet   = require('helmet');
const logger   = require('../utils/logger');

class UIServer {
  constructor(bot, config) {
    this.bot    = bot;
    this.config = config;
    this.app    = express();
    this.server = http.createServer(this.app);
    this.io     = socketIo(this.server, {
      cors: { origin: '*', methods: ['GET', 'POST'] },
    });

    this._setupMiddleware();
    this._setupRoutes();
    this._setupSocketIO();
  }

  _setupMiddleware() {
    this.app.use(cors());
    this.app.use(helmet({ contentSecurityPolicy: false }));
    this.app.use(express.json());
    this.app.use(express.static(path.join(__dirname, 'public')));
  }

  _setupRoutes() {
    // Dashboard
    this.app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });

    // REST API
    this.app.get('/api/portfolio', (req, res) => {
      res.json(this.bot.getPortfolio());
    });

    this.app.get('/api/signals', (req, res) => {
      res.json(this.bot.getSignalHistory());
    });

    this.app.get('/api/config', (req, res) => {
      res.json({
        mode:   this.config.mode,
        broker: this.config.broker || 'dhan',
        timeframes: Object.keys(this.config.timeframes).map(tf => ({
          name:       tf,
          enabled:    this.config.timeframes[tf].enabled,
          stochastic: this.config.timeframes[tf].stochastic,
          overbought: this.config.timeframes[tf].overbought,
          oversold:   this.config.timeframes[tf].oversold,
        })),
        watchlist: this.config.watchlist,
      });
    });

    this.app.post('/api/config/timeframe', (req, res) => {
      const { timeframe, enabled } = req.body;
      if (this.config.timeframes[timeframe]) {
        this.config.timeframes[timeframe].enabled = enabled;
        this.bot.reloadSchedules();
        res.json({ ok: true });
      } else {
        res.status(400).json({ error: 'Unknown timeframe' });
      }
    });

    this.app.post('/api/exit/:orderId', (req, res) => {
      const { orderId } = req.params;
      const { price }   = req.body;
      const result = this.bot.manualExit(orderId, price);
      res.json(result || { error: 'Position not found' });
    });

    this.app.post('/api/watchlist/add', (req, res) => {
      const { symbol, securityId, exchangeSegment } = req.body;
      this.config.watchlist.push({ symbol, securityId, exchangeSegment });
      res.json({ ok: true });
    });

    // Manual trigger analysis for a timeframe
    this.app.post('/api/trigger/:timeframe', async (req, res) => {
      const { timeframe } = req.params;
      try {
        await this.bot.triggerAnalysis(timeframe);
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    });
  }

  _setupSocketIO() {
    this.io.on('connection', (socket) => {
      logger.info(`[UI] Client connected: ${socket.id}`);

      // Send initial state
      socket.emit('portfolio', this.bot.getPortfolio());
      socket.emit('signals',   this.bot.getSignalHistory());
      socket.emit('config',    this.config);

      socket.on('disconnect', () => {
        logger.info(`[UI] Client disconnected: ${socket.id}`);
      });
    });

    // Forward bot events to all UI clients
    this.bot.on('signal',      data => this.io.emit('signal',      data));
    this.bot.on('orderPlaced', data => this.io.emit('orderPlaced', data));
    this.bot.on('orderClosed', data => this.io.emit('orderClosed', data));
    this.bot.on('portfolio',   data => this.io.emit('portfolio',   data));
    this.bot.on('tick',        data => this.io.emit('tick',        data));
    this.bot.on('log',         data => this.io.emit('log',         data));
  }

  /** Broadcast any message to dashboard */
  broadcast(event, data) {
    this.io.emit(event, data);
  }

  start() {
    const port = this.config.server.port;
    this.server.listen(port, () => {
      logger.info(`✅ Dashboard running at http://localhost:${port}`);
    });
  }
}

module.exports = UIServer;
