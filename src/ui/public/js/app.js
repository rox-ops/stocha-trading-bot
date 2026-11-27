// =============================================
//  DASHBOARD FRONTEND - REAL-TIME UI
// =============================================

const socket = io();

// State
let allSignals   = [];
let portfolio    = {};
let livePrices   = {};
let configData   = {};

// ---- CLOCK ----
function updateClock() {
  const now = new Date();
  const ist = new Date(now.toLocaleString('en', { timeZone: 'Asia/Kolkata' }));
  document.getElementById('clock').textContent =
    ist.toLocaleTimeString('en-IN', { hour12: false }) + ' IST';

  const h = ist.getHours(), m = ist.getMinutes();
  const isOpen = h > 9 || (h === 9 && m >= 15) && (h < 15 || (h === 15 && m <= 30));
  const ms = document.getElementById('market-status');
  ms.textContent = isOpen ? '🟢 Market Open' : '🔴 Market Closed';
}
setInterval(updateClock, 1000);
updateClock();

// ---- TOAST ----
function showToast(msg, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 5000);
}

// ---- LOG ----
function addLog(level, msg) {
  const container = document.getElementById('log-container');
  const entry = document.createElement('div');
  entry.className = `log-entry log-${level}`;
  const now = new Date().toLocaleTimeString('en-IN', { hour12: false });
  entry.innerHTML = `<span class="log-time">[${now}]</span> ${escapeHtml(msg)}`;
  container.prepend(entry);
  // Keep max 200 entries
  while (container.children.length > 200) container.lastChild.remove();
}

function clearLog() { document.getElementById('log-container').innerHTML = ''; }

// ---- UTILS ----
function fmt(n, dec = 2) { return n != null ? parseFloat(n).toFixed(dec) : '—'; }
function fmtINR(n) { return '₹' + (n != null ? parseFloat(n).toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '0'); }
function escapeHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function sigClass(s) {
  return { BUY:'sig-buy', SELL:'sig-sell', HOLD:'sig-hold',
           WATCH_BUY:'sig-watch-buy', WATCH_SELL:'sig-watch-sell', WAIT:'sig-wait' }[s] || '';
}
function pnlClass(n) { return n >= 0 ? 'pnl-pos' : 'pnl-neg'; }

// ---- PORTFOLIO ----
function renderPortfolio(p) {
  portfolio = p;

  document.getElementById('total-capital').textContent    = fmtINR(p.capital);
  document.getElementById('available').textContent        = fmtINR(p.available);

  const rp = document.getElementById('realized-pnl');
  rp.textContent = fmtINR(p.realizedPnl);
  rp.className = `card-value ${pnlClass(p.realizedPnl)}`;

  const up = document.getElementById('unrealized-pnl');
  up.textContent = fmtINR(p.unrealizedPnl);
  up.className = `card-value ${pnlClass(p.unrealizedPnl)}`;

  document.getElementById('win-rate').textContent   = `${p.stats?.winRate ?? 0}%`;
  document.getElementById('total-trades').textContent = p.stats?.totalTrades ?? 0;

  renderPositions(p.openPositions || []);
  renderTrades(p.recentTrades || []);
}

// ---- POSITIONS TABLE ----
function renderPositions(positions) {
  const tbody = document.getElementById('positions-tbody');
  if (!positions.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty">No open positions</td></tr>';
    return;
  }

  tbody.innerHTML = positions.map(pos => {
    const ltp = livePrices[pos.symbol] || pos.entryPrice;
    const isBuy = pos.side === 'BUY';
    const unrealized = isBuy
      ? (ltp - pos.entryPrice) * pos.qty
      : (pos.entryPrice - ltp) * pos.qty;
    const pnlStr = `${unrealized >= 0 ? '+' : ''}₹${fmt(unrealized)}`;

    return `<tr>
      <td><strong>${escapeHtml(pos.symbol)}</strong></td>
      <td><span style="text-transform:uppercase;font-size:11px">${pos.timeframe}</span></td>
      <td class="${isBuy ? 'sig-buy' : 'sig-sell'}">${pos.side}</td>
      <td>${pos.qty}</td>
      <td>₹${fmt(pos.entryPrice)}</td>
      <td style="color:var(--red)">₹${fmt(pos.stopLoss)}</td>
      <td style="color:var(--green)">₹${fmt(pos.target)}</td>
      <td class="${pnlClass(unrealized)}">${pnlStr}</td>
      <td>
        <button class="btn btn-red btn-sm"
          onclick="manualExit('${pos.id}', ${ltp})">Exit</button>
      </td>
    </tr>`;
  }).join('');
}

// ---- TRADES TABLE ----
function renderTrades(trades) {
  const tbody = document.getElementById('trades-tbody');
  const list  = [...trades].reverse();
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty">No completed trades</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(t => `<tr>
    <td><strong>${escapeHtml(t.symbol)}</strong></td>
    <td class="${t.side === 'BUY' ? 'sig-buy' : 'sig-sell'}">${t.side}</td>
    <td>₹${fmt(t.entryPrice)}</td>
    <td>₹${fmt(t.exitPrice)}</td>
    <td>${t.qty}</td>
    <td class="${pnlClass(t.pnl)}">${t.pnl >= 0 ? '+' : ''}₹${fmt(t.pnl)}</td>
    <td>${t.status || '—'}</td>
    <td>${escapeHtml(t.exitReason || '—')}</td>
  </tr>`).join('');
}

// ---- SIGNALS TABLE ----
function renderSignals() {
  const tf  = document.getElementById('tf-filter').value;
  const sig = document.getElementById('sig-filter').value;
  const filtered = allSignals.filter(s =>
    (!tf  || s.timeframe === tf) &&
    (!sig || s.finalSignal === sig)
  );

  const tbody = document.getElementById('signals-tbody');
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty">Waiting for signals...</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.slice(0, 100).map(s => {
    const t = new Date(s.timestamp).toLocaleTimeString('en-IN', { hour12: false });
    return `<tr>
      <td style="font-family:monospace">${t}</td>
      <td><strong>${escapeHtml(s.symbol)}</strong></td>
      <td style="text-transform:uppercase">${s.timeframe}</td>
      <td class="${sigClass(s.finalSignal)}">${s.finalSignal}</td>
      <td style="color:var(--blue)">${fmt(s.stochastic?.k)}</td>
      <td style="color:var(--orange)">${fmt(s.stochastic?.d)}</td>
      <td>₹${fmt(s.price)}</td>
      <td style="color:${s.trend==='UP'?'var(--green)':s.trend==='DOWN'?'var(--red)':'var(--text-muted)'}">${s.trend}</td>
      <td style="color:var(--text-muted);font-size:11px">${escapeHtml(s.reason || '—')}</td>
    </tr>`;
  }).join('');
}
function filterSignals() { renderSignals(); }

// ---- LIVE PRICES ----
function updateLivePrices(tick) {
  livePrices[tick.symbol] = tick.ltp;

  let container = document.getElementById('live-prices');
  let chip = document.getElementById(`chip-${tick.symbol}`);

  if (!chip) {
    chip = document.createElement('div');
    chip.id = `chip-${tick.symbol}`;
    chip.className = 'price-chip';
    container.appendChild(chip);
  }

  const prevLtp = parseFloat(chip.dataset.ltp || tick.ltp);
  const dir = tick.ltp > prevLtp ? 'up' : tick.ltp < prevLtp ? 'down' : '';
  chip.className = `price-chip ${dir}`;
  chip.dataset.ltp = tick.ltp;
  chip.innerHTML = `
    <div class="sym">${escapeHtml(tick.symbol)}</div>
    <div class="ltp" style="color:${dir==='up'?'var(--green)':dir==='down'?'var(--red)':'var(--text)'}">
      ₹${fmt(tick.ltp)}
    </div>
  `;

  // Update unrealized PnL in positions table
  if (portfolio.openPositions) renderPositions(portfolio.openPositions);
}

// ---- STOCHASTIC GAUGE ----
function updateGauge(signal) {
  const container = document.getElementById('gauge-container');
  let item = document.getElementById(`gauge-${signal.symbol}`);

  if (!item) {
    item = document.createElement('div');
    item.id = `gauge-${signal.symbol}`;
    item.className = 'gauge-item';
    container.appendChild(item);
  }

  const k = signal.stochastic?.k ?? 50;
  const d = signal.stochastic?.d ?? 50;
  const kColor = k < 20 ? 'var(--green)' : k > 80 ? 'var(--red)' : 'var(--blue)';
  const sigColor = { BUY:'var(--green)', SELL:'var(--red)', HOLD:'var(--text-muted)',
                     WATCH_BUY:'#79c0ff', WATCH_SELL:'#ffa198' };

  item.innerHTML = `
    <div class="gauge-symbol">${escapeHtml(signal.symbol)}</div>
    <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px">${signal.timeframe}</div>
    <!-- %K bar -->
    <div style="font-size:10px;color:var(--blue);margin-bottom:2px">%K: ${fmt(k)}</div>
    <div class="gauge-bar-wrap">
      <div class="gauge-bar" style="width:${k}%;background:${kColor}"></div>
      <div style="position:absolute;left:20%;top:-1px;width:1px;height:10px;background:var(--text-muted);opacity:.4"></div>
      <div style="position:absolute;left:80%;top:-1px;width:1px;height:10px;background:var(--text-muted);opacity:.4"></div>
    </div>
    <!-- %D bar -->
    <div style="font-size:10px;color:var(--orange);margin-top:6px;margin-bottom:2px">%D: ${fmt(d)}</div>
    <div class="gauge-bar-wrap">
      <div class="gauge-bar" style="width:${d}%;background:var(--orange)"></div>
    </div>
    <div class="gauge-labels"><span>0</span><span>20</span><span>80</span><span>100</span></div>
    <div class="gauge-signal" style="color:${sigColor[signal.finalSignal]||'var(--text)'}">
      ${signal.finalSignal}
    </div>
  `;
}

// ---- CONFIG / TIMEFRAME TOGGLES ----
function renderToggles(cfg) {
  configData = cfg;
  const container = document.getElementById('timeframe-toggles');
  if (!cfg.timeframes) return;

  container.innerHTML = cfg.timeframes.map(tf => `
    <div class="tf-toggle">
      <label>${tf.name.charAt(0).toUpperCase() + tf.name.slice(1)} (K:${tf.stochastic?.kPeriod} D:${tf.stochastic?.dPeriod})</label>
      <label class="toggle-switch">
        <input type="checkbox" ${tf.enabled ? 'checked' : ''}
          onchange="toggleTimeframe('${tf.name}', this.checked)" />
        <span class="toggle-slider"></span>
      </label>
    </div>
  `).join('');
}

async function toggleTimeframe(tf, enabled) {
  await fetch('/api/config/timeframe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ timeframe: tf, enabled }),
  });
  addLog('info', `${tf} ${enabled ? 'enabled ✅' : 'disabled ❌'}`);
}

// ---- ACTIONS ----
async function triggerAnalysis(timeframe) {
  addLog('info', `🔧 Manual trigger: ${timeframe}...`);
  const res = await fetch(`/api/trigger/${timeframe}`, { method: 'POST' });
  if (res.ok) showToast(`Triggered ${timeframe} analysis`, 'info');
}

async function manualExit(orderId, price) {
  if (!confirm(`Exit position @ ₹${price}?`)) return;
  const res = await fetch(`/api/exit/${orderId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ price }),
  });
  const data = await res.json();
  if (data.pnl !== undefined) {
    showToast(`Exited @ ₹${price} | P&L: ${data.pnl >= 0 ? '+' : ''}₹${fmt(data.pnl)}`,
              data.pnl >= 0 ? 'buy' : 'sell');
    addLog('trade', `Manual exit: ${data.symbol} @ ₹${price} | P&L: ₹${fmt(data.pnl)}`);
  }
}

async function addToWatchlist() {
  const symbol = document.getElementById('inp-symbol').value.trim().toUpperCase();
  const securityId = document.getElementById('inp-secid').value.trim();
  const exchangeSegment = document.getElementById('inp-exchange').value.trim() || 'NSE_EQ';

  if (!symbol || !securityId) return alert('Symbol and Security ID required');

  const res = await fetch('/api/watchlist/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol, securityId, exchangeSegment }),
  });
  if (res.ok) {
    showToast(`Added ${symbol} to watchlist`);
    addLog('info', `Added ${symbol} (${securityId}) to watchlist`);
    document.getElementById('inp-symbol').value = '';
    document.getElementById('inp-secid').value  = '';
  }
}

// ---- SOCKET.IO EVENTS ----
socket.on('connect',    () => addLog('info', '🔌 Connected to server'));
socket.on('disconnect', () => addLog('warn', '🔌 Disconnected from server'));

socket.on('portfolio', (p) => {
  renderPortfolio(p);
});

socket.on('signals', (sigs) => {
  allSignals = sigs;
  renderSignals();
  sigs.forEach(s => updateGauge(s));
});

socket.on('signal', (s) => {
  allSignals.unshift(s);
  if (allSignals.length > 200) allSignals.pop();
  renderSignals();
  updateGauge(s);
  addLog('info', `[${s.symbol}][${s.timeframe}] ${s.finalSignal} | K:${fmt(s.stochastic?.k)} D:${fmt(s.stochastic?.d)}`);
  if (s.finalSignal === 'BUY' || s.finalSignal === 'SELL') {
    showToast(`🔔 ${s.finalSignal}: ${s.symbol} @ ₹${fmt(s.price)}`, s.finalSignal.toLowerCase());
  }
});

socket.on('orderPlaced', (o) => {
  addLog('trade', `🟢 ORDER: ${o.side} ${o.qty} ${o.symbol} @ ₹${fmt(o.entryPrice)} | SL:₹${fmt(o.stopLoss)} T:₹${fmt(o.target)}`);
  showToast(`📋 ${o.side} ${o.qty} ${o.symbol} @ ₹${fmt(o.entryPrice)}`, 'buy');
});

socket.on('orderClosed', (o) => {
  const emoji = o.pnl >= 0 ? '✅' : '❌';
  addLog('trade', `${emoji} CLOSED: ${o.symbol} @ ₹${fmt(o.exitPrice)} | P&L: ₹${fmt(o.pnl)} | ${o.exitReason}`);
  showToast(`${emoji} ${o.symbol} closed @ ₹${fmt(o.exitPrice)} | P&L: ${o.pnl >= 0 ? '+' : ''}₹${fmt(o.pnl)}`, 'close');
});

socket.on('tick', (tick) => {
  updateLivePrices(tick);
});

socket.on('config', (cfg) => {
  renderToggles(cfg);
  const badge = document.getElementById('mode-badge');
  const broker = (cfg.broker || 'dhan').toUpperCase();

  if (cfg.mode === 'live') {
    badge.className = 'badge badge-live';
    badge.textContent = `LIVE · ${broker}`;
  } else {
    badge.className = 'badge badge-paper';
    badge.textContent = `PAPER · ${broker}`;
  }

  // Show broker chip
  let chip = document.getElementById('broker-chip');
  if (!chip) {
    chip = document.createElement('span');
    chip.id = 'broker-chip';
    chip.style.cssText = 'margin-left:10px;padding:2px 10px;border-radius:12px;font-size:11px;font-weight:600;';
    document.querySelector('.header-left').appendChild(chip);
  }
  if (broker === 'ALPACA') {
    chip.style.background = 'rgba(88,166,255,.15)';
    chip.style.color = '#58a6ff';
    chip.style.border = '1px solid #58a6ff';
    chip.textContent = '🇺🇸 Alpaca';
  } else {
    chip.style.background = 'rgba(63,185,80,.15)';
    chip.style.color = '#3fb950';
    chip.style.border = '1px solid #3fb950';
    chip.textContent = '🇮🇳 Dhan';
  }
});

socket.on('log', (entry) => {
  addLog(entry.level || 'info', entry.msg);
});

// ---- LOAD INITIAL DATA ----
(async () => {
  try {
    const [portRes, sigRes, cfgRes] = await Promise.all([
      fetch('/api/portfolio'),
      fetch('/api/signals'),
      fetch('/api/config'),
    ]);
    const portData = await portRes.json();
    const sigData  = await sigRes.json();
    const cfgData  = await cfgRes.json();

    renderPortfolio(portData);
    allSignals = sigData;
    renderSignals();
    sigData.forEach(s => updateGauge(s));
    renderToggles(cfgData);

    addLog('info', '📊 Dashboard loaded');
  } catch (err) {
    addLog('error', 'Failed to load initial data: ' + err.message);
  }
})();
