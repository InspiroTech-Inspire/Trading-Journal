/* =========================================================
   MARK. — Trading Journal
   Data layer: localStorage persistence, grading & stats helpers
   ========================================================= */

const DB_KEYS = {
  trades:     'mark_tj_trades_v1',
  strategies: 'mark_tj_strategies_v1',
  propfirms:  'mark_tj_propfirms_v1',
  settings:   'mark_tj_settings_v1',
};

const DEFAULT_SETTINGS = {
  gradeThresholds: { a: 90, b: 75, c: 60 }, // >= a -> 'A', >= b -> 'B', >= c -> 'C', else 'D'
  baseCurrency: 'USD',
};

function uid(prefix){
  return (prefix||'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
}

function readLS(key, fallback){
  try{
    const raw = localStorage.getItem(key);
    if(raw === null) return fallback;
    return JSON.parse(raw);
  }catch(e){
    console.error('Failed reading', key, e);
    return fallback;
  }
}
function writeLS(key, value){
  try{
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  }catch(e){
    console.error('Failed writing', key, e);
    toast('Storage error — your browser storage may be full.', 'err');
    return false;
  }
}

/* ---------------- Trades ---------------- */
const Trades = {
  all(){ return readLS(DB_KEYS.trades, []); },
  save(list){ return writeLS(DB_KEYS.trades, list); },
  get(id){ return Trades.all().find(t => t.id === id); },
  upsert(trade){
    const list = Trades.all();
    const i = list.findIndex(t => t.id === trade.id);
    if(i >= 0) list[i] = trade; else list.unshift(trade);
    Trades.save(list);
    return trade;
  },
  remove(id){
    Trades.save(Trades.all().filter(t => t.id !== id));
  },
};

/* ---------------- Strategies ---------------- */
const Strategies = {
  all(){ return readLS(DB_KEYS.strategies, []); },
  save(list){ return writeLS(DB_KEYS.strategies, list); },
  get(id){ return Strategies.all().find(s => s.id === id); },
  upsert(strategy){
    const list = Strategies.all();
    const i = list.findIndex(s => s.id === strategy.id);
    if(i >= 0) list[i] = strategy; else list.unshift(strategy);
    Strategies.save(list);
    return strategy;
  },
  remove(id){
    Strategies.save(Strategies.all().filter(s => s.id !== id));
  },
};

/* ---------------- Prop firm accounts ---------------- */
const PropFirms = {
  all(){ return readLS(DB_KEYS.propfirms, []); },
  save(list){ return writeLS(DB_KEYS.propfirms, list); },
  get(id){ return PropFirms.all().find(p => p.id === id); },
  upsert(acc){
    const list = PropFirms.all();
    const i = list.findIndex(p => p.id === acc.id);
    if(i >= 0) list[i] = acc; else list.unshift(acc);
    PropFirms.save(list);
    return acc;
  },
  remove(id){
    PropFirms.save(PropFirms.all().filter(p => p.id !== id));
  },
};

/* ---------------- Settings ---------------- */
const Settings = {
  get(){ return Object.assign({}, DEFAULT_SETTINGS, readLS(DB_KEYS.settings, {})); },
  save(s){ return writeLS(DB_KEYS.settings, s); },
};

/* =========================================================
   Grading
   ========================================================= */
function computeGrade(checkedCount, totalCount, thresholds){
  thresholds = thresholds || Settings.get().gradeThresholds;
  if(!totalCount){ return { score: 0, grade: null }; }
  const score = Math.round((checkedCount / totalCount) * 100);
  let grade;
  if(score >= thresholds.a) grade = 'A';
  else if(score >= thresholds.b) grade = 'B';
  else if(score >= thresholds.c) grade = 'C';
  else grade = 'D';
  return { score, grade };
}

/* =========================================================
   Formatting helpers
   ========================================================= */
function money(n, currency){
  currency = currency || Settings.get().baseCurrency || 'USD';
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  try{
    return sign + new Intl.NumberFormat('en-US', { style:'currency', currency, minimumFractionDigits:2, maximumFractionDigits:2 }).format(Math.abs(v));
  }catch(e){
    return sign + '$' + Math.abs(v).toFixed(2);
  }
}
function moneySigned(n, currency){
  const v = Number(n) || 0;
  return (v > 0 ? '+' : '') + money(v, currency);
}
function pct(n, digits){
  digits = digits === undefined ? 1 : digits;
  return (Number(n)||0).toFixed(digits) + '%';
}
function fmtDate(iso){
  if(!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if(isNaN(d)) return iso;
  return d.toLocaleDateString('en-US', { month:'short', day:'2-digit', year:'numeric' });
}
function todayISO(){
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function monthKey(iso){ return (iso||'').slice(0,7); }
function escapeHtml(s){
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* =========================================================
   Image handling — resize + compress before storing as base64
   ========================================================= */
function resizeImageFile(file, maxW, quality){
  maxW = maxW || 900; quality = quality || 0.72;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('image decode failed'));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* =========================================================
   Stats helpers (shared by dashboard + analytics)
   ========================================================= */
function filterTrades(trades, f){
  f = f || {};
  return trades.filter(t => {
    if(f.from && t.date < f.from) return false;
    if(f.to && t.date > f.to) return false;
    if(f.strategyId && t.strategyId !== f.strategyId) return false;
    if(f.propFirmId && t.propFirmId !== f.propFirmId) return false;
    if(f.symbol && t.symbol !== f.symbol) return false;
    if(f.grade && t.grade !== f.grade) return false;
    return true;
  });
}
function sortByDate(trades){
  return [...trades].sort((a,b) => (a.date+ (a.time||'')).localeCompare(b.date+(b.time||'')));
}
function wins(trades){ return trades.filter(t => t.outcome === 'Win'); }
function losses(trades){ return trades.filter(t => t.outcome === 'Loss'); }
function breakevens(trades){ return trades.filter(t => t.outcome === 'Breakeven'); }
function winRate(trades){
  const w = wins(trades).length, l = losses(trades).length;
  if(w+l === 0) return 0;
  return (w/(w+l))*100;
}
function netPnl(trades){ return trades.reduce((s,t) => s + (Number(t.pnl)||0), 0); }
function profitFactor(trades){
  const gp = trades.reduce((s,t) => t.pnl>0 ? s+t.pnl : s, 0);
  const gl = trades.reduce((s,t) => t.pnl<0 ? s+Math.abs(t.pnl) : s, 0);
  if(gl === 0) return gp > 0 ? Infinity : 0;
  return gp/gl;
}
function expectancy(trades){
  if(!trades.length) return 0;
  return netPnl(trades)/trades.length;
}
function avg(arr){ return arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0; }
function equityCurve(trades, startingBalance){
  const sorted = sortByDate(trades);
  let bal = startingBalance || 0;
  return sorted.map(t => { bal += (Number(t.pnl)||0); return { date:t.date, balance:bal, id:t.id }; });
}
function groupSum(trades, keyFn){
  const map = {};
  trades.forEach(t => {
    const k = keyFn(t) ?? '—';
    if(!map[k]) map[k] = { key:k, pnl:0, count:0, wins:0, losses:0 };
    map[k].pnl += Number(t.pnl)||0;
    map[k].count += 1;
    if(t.outcome === 'Win') map[k].wins++;
    if(t.outcome === 'Loss') map[k].losses++;
  });
  return Object.values(map);
}

/* =========================================================
   Prop firm account metrics — phase-scoped
   ========================================================= */
function accountTrades(accountId){
  return sortByDate(Trades.all().filter(t => t.propFirmId === accountId));
}

// Assigns a phaseId to any legacy trade that has a propFirmId but no phaseId yet,
// so older journals keep working after this update. Uses phase startDate ranges
// where available, falling back to the account's current phase.
function backfillTradePhases(acc){
  const trades = Trades.all();
  let changed = false;
  trades.forEach(t => {
    if(t.propFirmId === acc.id && !t.phaseId){
      const phases = acc.phases || [];
      let assigned = null;
      for(let i = 0; i < phases.length; i++){
        const p = phases[i], next = phases[i+1];
        if(p.startDate && t.date >= p.startDate && (!next || !next.startDate || t.date < next.startDate)) assigned = p.id;
      }
      t.phaseId = assigned || acc.currentPhaseId || (phases[0] && phases[0].id) || null;
      changed = true;
    }
  });
  if(changed) Trades.save(trades);
}

// Checks whether the account's current phase has hit its profit target and, if so,
// advances to the next phase. The new phase starts fresh at the account's initial
// size — trades are scoped per-phase via trade.phaseId, so no balance carries over.
function checkPhaseAdvancement(accountId){
  const acc = PropFirms.get(accountId);
  if(!acc || !acc.phases || !acc.phases.length) return null;
  let result = null;
  for(let guard = 0; guard <= acc.phases.length; guard++){
    const idx = acc.phases.findIndex(p => p.id === acc.currentPhaseId);
    if(idx === -1) break;
    const phase = acc.phases[idx];
    const target = Number(phase.profitTargetPercent) || 0;
    if(target <= 0) break; // no target on this phase (e.g. an ongoing funded phase) — nothing to advance toward
    const phaseTrades = Trades.all().filter(t => t.propFirmId === accountId && t.phaseId === phase.id);
    const phasePnl = phaseTrades.reduce((s,t) => s + (Number(t.pnl)||0), 0);
    const targetAmount = (Number(acc.accountSize)||0) * (target/100);
    if(targetAmount <= 0 || phasePnl < targetAmount) break;
    const next = acc.phases[idx+1];
    phase.passedAt = todayISO();
    if(!next) break; // final phase target hit — nowhere further to advance
    next.startDate = next.startDate || todayISO();
    acc.currentPhaseId = next.id;
    result = { fromPhase: phase.name, toPhase: next.name };
  }
  if(result) PropFirms.upsert(acc);
  return result;
}

function computeAccountMetrics(acc){
  backfillTradePhases(acc);
  const today = todayISO();
  const allTrades = accountTrades(acc.id);

  const phases = (acc.phases||[]).map(phase => {
    const phaseTrades = sortByDate(allTrades.filter(t => t.phaseId === phase.id));
    const phasePnl = phaseTrades.reduce((s,t) => s + (Number(t.pnl)||0), 0);
    const targetAmount = (Number(acc.accountSize)||0) * ((Number(phase.profitTargetPercent)||0)/100);
    const progressPercent = targetAmount > 0 ? (phasePnl/targetAmount)*100 : 0;
    return { ...phase, trades: phaseTrades, phasePnl, targetAmount, progressPercent,
      isCurrent: phase.id === acc.currentPhaseId, isPassed: !!phase.passedAt };
  });

  const currentPhase = phases.find(p => p.isCurrent) || phases[0] || null;
  const currentPhaseTrades = currentPhase ? currentPhase.trades : [];

  let balance = Number(acc.accountSize)||0;
  let peak = balance;
  const seedDate = (currentPhase && currentPhase.startDate) || (acc.createdAt ? acc.createdAt.slice(0,10) : today);
  const series = [{ date: seedDate, balance }];
  currentPhaseTrades.forEach(t => {
    balance += Number(t.pnl)||0;
    if(balance > peak) peak = balance;
    series.push({ date: t.date, balance });
  });
  const currentBalance = balance;
  const dailyPnL = currentPhaseTrades.filter(t => t.date === today).reduce((s,t)=>s+(Number(t.pnl)||0),0);
  const dailyDrawdownPercent = dailyPnL < 0 ? (Math.abs(dailyPnL)/(Number(acc.accountSize)||1))*100 : 0;
  const ddRef = acc.maxDrawdownType === 'trailing' ? peak : (Number(acc.accountSize)||0);
  const drawdownAmount = Math.max(0, ddRef - currentBalance);
  const maxDrawdownPercentUsed = (drawdownAmount/(Number(acc.accountSize)||1))*100;
  const breachedDaily = dailyDrawdownPercent >= (Number(acc.dailyDrawdownPercent)||Infinity);
  const breachedMax = maxDrawdownPercentUsed >= (Number(acc.maxDrawdownPercent)||Infinity);
  const lifetimePnl = allTrades.reduce((s,t) => s + (Number(t.pnl)||0), 0);

  return {
    currentBalance, peak, series, dailyPnL, dailyDrawdownPercent,
    maxDrawdownPercentUsed, drawdownAmount, breachedDaily, breachedMax,
    phases, currentPhase, tradeCount: allTrades.length, lifetimePnl,
  };
}

/* =========================================================
   Export / Import / Reset
   ========================================================= */
function exportAllData(){
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'MARK. Trading Journal',
    version: 1,
    trades: Trades.all(),
    strategies: Strategies.all(),
    propfirms: PropFirms.all(),
    settings: Settings.get(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type:'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mark-journal-backup-${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function importAllData(file, mode){
  return file.text().then(text => {
    const data = JSON.parse(text);
    if(mode === 'replace'){
      if(data.trades) Trades.save(data.trades);
      if(data.strategies) Strategies.save(data.strategies);
      if(data.propfirms) PropFirms.save(data.propfirms);
      if(data.settings) Settings.save(data.settings);
    } else {
      if(data.trades) Trades.save([...data.trades, ...Trades.all()]);
      if(data.strategies) Strategies.save([...data.strategies, ...Strategies.all()]);
      if(data.propfirms) PropFirms.save([...data.propfirms, ...PropFirms.all()]);
    }
    return true;
  });
}
function resetAllData(){
  Object.values(DB_KEYS).forEach(k => localStorage.removeItem(k));
}
