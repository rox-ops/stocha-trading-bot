# 📈 Stochastic Trading Bot

Stochastic Oscillator पर आधारित ट्रेडिंग बॉट।
**दो ब्रोकर सपोर्ट:** 🇮🇳 **Dhan** (Indian market) + 🇺🇸 **Alpaca** (US market)
Real-time dashboard + Paper Trading mode।

---

## 🚀 Features

| Feature | Detail |
|---|---|
| 📊 Indicator | Stochastic Oscillator (%K, %D crossover) |
| ⏰ Timeframes | Intraday (5min), Weekly, Monthly, Yearly |
| 🎯 Signals | BUY / SELL / WATCH_BUY / WATCH_SELL / HOLD |
| 📋 Paper Mode | Virtual capital paper trading |
| 🔴 Live Mode | Real orders via Dhan or Alpaca API |
| 🇮🇳 Dhan | Indian stocks (NSE/BSE), INR |
| 🇺🇸 Alpaca | US stocks (NASDAQ/NYSE), USD — with Bracket Orders |
| 📡 Live Feed | WebSocket real-time price ticks |
| 🖥️ Dashboard | Real-time UI with Socket.IO |
| 🛡️ Filters | EMA-20 trend filter + Volume filter |
| 📉 Risk Mgmt | Auto Stop Loss + Target levels |

---

## ⚙️ Setup

### 1. Install Dependencies
```bash
cd stoch-trading-bot
npm install
```

### 2. Configure Environment
```bash
copy .env.example .env
```

---

## 🏦 Broker Setup

### 🇮🇳 Dhan (Indian Market — NSE/BSE)

`.env` में:
```
BROKER=dhan
DHAN_ACCESS_TOKEN=your_token
DHAN_CLIENT_ID=your_client_id
```

> **Token कहाँ मिलेगा?**
> [my.dhan.co](https://my.dhan.co) → Apps & API → Create App → Access Token copy करें

`config/default.js` में watchlist:
```js
{ symbol: 'SBIN',    securityId: '3045', exchangeSegment: 'NSE_EQ' },
{ symbol: 'AXISBANK', securityId: '5900', exchangeSegment: 'NSE_EQ' },
```
> Security IDs: Dhan instrument CSV से मिलेंगे।

---

### 🇺🇸 Alpaca (US Market — NASDAQ/NYSE)

`.env` में:
```
BROKER=alpaca
ALPACA_API_KEY=your_api_key
ALPACA_API_SECRET=your_api_secret
ALPACA_PAPER=true        # true = paper, false = live
```

> **Keys कहाँ मिलेंगी?**
> [app.alpaca.markets](https://app.alpaca.markets) → API Keys → Generate

`config/default.js` में watchlist के comments हटाएं:
```js
{ symbol: 'AAPL', securityId: '', exchangeSegment: 'NASDAQ' },
{ symbol: 'TSLA', securityId: '', exchangeSegment: 'NASDAQ' },
{ symbol: 'NVDA', securityId: '', exchangeSegment: 'NASDAQ' },
```

**Alpaca Special Features:**
- 🔲 **Bracket Orders** — एक order में automatic SL + TP set हो जाता है
- 📄 **Built-in Paper Mode** — Alpaca का अपना paper trading endpoint
- 📊 **Free IEX feed** — real-time quotes (SIP premium के बिना)

---

## ▶️ Run

```bash
# Dhan (Indian market)
npm run start:dhan

# Alpaca (US market)
npm run start:alpaca

# Default (.env से BROKER पढ़ेगा)
npm start
```

Dashboard: **http://localhost:3000**

---

## 🖥️ Dashboard Guide

| Section | Description |
|---|---|
| **Mode Badge** | PAPER/LIVE · DHAN/ALPACA दिखाता है |
| **Portfolio Cards** | Capital, Available, P&L, Win Rate |
| **Timeframe Controls** | Toggle ON/OFF intraday/weekly/monthly/yearly |
| **Manual Trigger** | अभी analysis चलाओ |
| **Live Price Feed** | Real-time price ticks |
| **Open Positions** | चल रही trades, manual exit button |
| **Signal History** | सभी signals filter के साथ |
| **Trade History** | Completed trades + P&L |
| **Stochastic Gauge** | %K %D visual bars |
| **Activity Log** | सब events का log |

---

## 📊 Stochastic Signal Logic

```
BUY  → %K ऊपर से %D को cross करे + दोनों oversold zone (<20) में हों
SELL → %K नीचे से %D को cross करे + दोनों overbought zone (>80) में हों
```

Extra Filters:
- **EMA-20 Trend Filter**: downtrend में BUY signal ignore होगा
- **Volume Filter**: कम volume पर signal `WEAK` mark होगा

---

## 📁 Project Structure

```
stoch-trading-bot/
├── config/
│   └── default.js           ← सभी settings + broker config
├── src/
│   ├── index.js              ← Entry point
│   ├── bot.js                ← Main orchestrator (multi-broker)
│   ├── brokerFactory.js      ← Broker selector (Dhan / Alpaca)
│   ├── bot/
│   │   ├── stochastic.js     ← Stochastic indicator
│   │   └── signalEngine.js   ← Signal generation + filters
│   ├── dhan/
│   │   └── dhanClient.js     ← Dhan REST + WebSocket
│   ├── alpaca/
│   │   └── alpacaClient.js   ← Alpaca REST + WebSocket + Bracket Orders
│   ├── paper/
│   │   └── paperTrader.js    ← Paper trading engine
│   ├── ui/
│   │   ├── server.js         ← Express + Socket.IO
│   │   └── public/
│   │       ├── index.html    ← Dashboard UI
│   │       ├── css/style.css
│   │       └── js/app.js
│   └── utils/
│       └── logger.js
├── logs/
├── .env.example
└── package.json
```

---

## ⚠️ Disclaimer

यह bot educational purposes के लिए है।
**Live trading में real money का risk होता है।**
हमेशा paper trading से शुरू करें।

