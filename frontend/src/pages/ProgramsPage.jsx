import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import dayGridPlugin from '@fullcalendar/daygrid';
import tippy from 'tippy.js';
import 'tippy.js/dist/tippy.css';
import 'tippy.js/animations/shift-away.css';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import ParticleBackground from '../components/ParticleBackground';
import { api } from '../api';
import { addNotification } from '../lib/notifications';
import { useAuth } from '../context/AuthContext';
import QRCode from 'qrcode';

/* ═══════════════════════════════════════════════════════════
   DATE UTILITIES
═══════════════════════════════════════════════════════════ */
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY_ABBR    = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const M2I = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
const DAY_MS = 24 * 60 * 60 * 1000;

// Parse a date-range string like:
//   "Jun 18–20, 2026"          → {start: Jun 18, end: Jun 20}
//   "Jul 7 – Aug 15, 2026 | X" → {start: Jul 7,  end: Aug 15}
//   "May 27, 2026"             → {start: May 27,  end: May 27}
function parseRange(str) {
  if (!str) return null;
  const yMatch = str.match(/\b(\d{4})\b/);
  if (!yMatch) return null;
  const yr = +yMatch[1];

  // Cross-month: "Jul 7 – Aug 15" or "Jul 7-Aug 15"
  const cross = str.match(/([A-Z][a-z]{2})\s+(\d+)\s*[–\-]\s*([A-Z][a-z]{2})\s+(\d+)/);
  if (cross && M2I[cross[1]] !== undefined && M2I[cross[3]] !== undefined) {
    return { start: new Date(yr, M2I[cross[1]], +cross[2]), end: new Date(yr, M2I[cross[3]], +cross[4]) };
  }
  // Same-month: "Jun 18–20" or "Aug 3-16"
  const same = str.match(/([A-Z][a-z]{2})\s+(\d+)[–\-](\d+)/);
  if (same && M2I[same[1]] !== undefined) {
    return { start: new Date(yr, M2I[same[1]], +same[2]), end: new Date(yr, M2I[same[1]], +same[3]) };
  }
  // Single: "May 27, 2026"
  const single = str.match(/([A-Z][a-z]{2})\s+(\d+)/);
  if (single && M2I[single[1]] !== undefined) {
    const d = new Date(yr, M2I[single[1]], +single[2]);
    return { start: d, end: d };
  }
  return null;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/* ═══════════════════════════════════════════════════════════
   STYLE CONSTANTS
═══════════════════════════════════════════════════════════ */
const EV_GRADS = {
  Summit:   'linear-gradient(135deg,#001d5c,#1a56db 55%,#4f46e5)',
  Workshop: 'linear-gradient(135deg,#0891b2,#059669)',
  Seminar:  'linear-gradient(135deg,#7c3aed,#ec4899)',
  Funding:  'linear-gradient(135deg,#f59e0b,#f97316)',
};
const EV_COLORS = {
  Summit:   { bg:'rgba(26,86,219,0.35)',  border:'rgba(79,70,229,0.6)',  text:'#a5b4fc' },
  Workshop: { bg:'rgba(8,145,178,0.35)',  border:'rgba(5,150,105,0.6)',  text:'#6ee7b7' },
  Seminar:  { bg:'rgba(124,58,237,0.35)', border:'rgba(236,72,153,0.6)', text:'#f9a8d4' },
  Funding:  { bg:'rgba(245,158,11,0.35)', border:'rgba(249,115,22,0.6)', text:'#fcd34d' },
};
const TR_STYLES = {
  Technology: { accent:'linear-gradient(135deg,#1a56db,#4f46e5)', color:'#60a5fa', bg:'rgba(59,130,246,0.08)', calBg:'rgba(59,130,246,0.3)', calBorder:'rgba(99,102,241,0.6)', calText:'#a5b4fc' },
  Research:   { accent:'linear-gradient(135deg,#059669,#0891b2)', color:'#34d399', bg:'rgba(16,185,129,0.08)', calBg:'rgba(5,150,105,0.3)',  calBorder:'rgba(16,185,129,0.6)', calText:'#6ee7b7' },
  Leadership: { accent:'linear-gradient(135deg,#f59e0b,#f97316)', color:'#fcd34d', bg:'rgba(245,158,11,0.08)', calBg:'rgba(245,158,11,0.3)', calBorder:'rgba(249,115,22,0.6)', calText:'#fcd34d' },
  Governance: { accent:'linear-gradient(135deg,#7c3aed,#1a56db)', color:'#c4b5fd', bg:'rgba(124,58,237,0.08)', calBg:'rgba(124,58,237,0.3)', calBorder:'rgba(139,92,246,0.6)', calText:'#c4b5fd' },
};
const EV_ICONS = { Summit:'🏛', Workshop:'🔬', Seminar:'📢', Funding:'💰' };
const TR_ICONS = { Technology:'💻', Research:'🔬', Leadership:'🏛', Governance:'📋' };

const EV_THEMES = {
  Summit:   { accent: '#3b82f6', bg: 'linear-gradient(180deg, rgba(30,58,138,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(59,130,246,0.35)', badgeBg: 'rgba(59,130,246,0.15)', badgeText: '#93c5fd' },
  Workshop: { accent: '#10b981', bg: 'linear-gradient(180deg, rgba(5,150,105,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(16,185,129,0.35)', badgeBg: 'rgba(16,185,129,0.15)', badgeText: '#6ee7b7' },
  Seminar:  { accent: '#a855f7', bg: 'linear-gradient(180deg, rgba(126,34,206,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(168,85,247,0.35)', badgeBg: 'rgba(168,85,247,0.15)', badgeText: '#d8b4fe' },
  Funding:  { accent: '#f59e0b', bg: 'linear-gradient(180deg, rgba(217,119,6,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(245,158,11,0.35)', badgeBg: 'rgba(245,158,11,0.15)', badgeText: '#fcd34d' },
};

const TR_THEMES = {
  Technology: { accent: '#3b82f6', bg: 'linear-gradient(180deg, rgba(30,58,138,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(59,130,246,0.35)', badgeBg: 'rgba(59,130,246,0.15)', badgeText: '#93c5fd' },
  Research:   { accent: '#10b981', bg: 'linear-gradient(180deg, rgba(5,150,105,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(16,185,129,0.35)', badgeBg: 'rgba(16,185,129,0.15)', badgeText: '#6ee7b7' },
  Leadership: { accent: '#f59e0b', bg: 'linear-gradient(180deg, rgba(217,119,6,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(245,158,11,0.35)', badgeBg: 'rgba(245,158,11,0.15)', badgeText: '#fcd34d' },
  Governance: { accent: '#a855f7', bg: 'linear-gradient(180deg, rgba(126,34,206,0.22) 0%, rgba(15,23,42,0.95) 100%)', border: 'rgba(168,85,247,0.35)', badgeBg: 'rgba(168,85,247,0.15)', badgeText: '#d8b4fe' },
};

const CSS = `
  @keyframes cardIn  { from{transform:translateY(14px);opacity:0} to{transform:translateY(0);opacity:1} }
  @keyframes modalIn { from{transform:scale(.88);opacity:0} to{transform:scale(1);opacity:1} }
  @keyframes panelIn { from{transform:translateX(24px);opacity:0} to{transform:translateX(0);opacity:1} }
  @keyframes checkPop{ 0%{transform:scale(0)} 60%{transform:scale(1.3)} 100%{transform:scale(1)} }
  @keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
  .prog-input {
    width:100%; box-sizing:border-box;
    border:1.5px solid rgba(255,255,255,0.15); border-radius:10px;
    padding:10px 14px; font-size:13.5px; font-family:inherit;
    color:#fff; outline:none; transition:border-color .15s;
    background:rgba(255,255,255,0.07);
  }
  .prog-input::placeholder { color:rgba(255,255,255,0.35); }
  .prog-input:focus { border-color:#f97316; background:rgba(255,255,255,0.11); }
  .cal-event-bar {
    border-radius: 5px; padding: 2px 8px;
    display: flex; align-items: center; gap: 4px;
    cursor: pointer; overflow: hidden;
    transition: filter .12s, transform .1s;
    height: 22px;
  }
  .cal-event-bar:hover { filter: brightness(1.2); transform: translateY(-1px); }
  .cal-day-cell {
    border-left: 1px solid rgba(255,255,255,0.04);
    min-height: 48px; padding: 6px 8px;
    transition: background .12s;
    cursor: default;
  }
  .cal-day-cell:first-child { border-left: none; }

  /* ── FullCalendar Executive Theme Overrides ── */
  .fc-dark-theme .fc {
    font-family: inherit !important;
    --fc-page-bg-color: transparent !important;
    --fc-neutral-bg-color: rgba(255,255,255,0.02) !important;
    --fc-list-event-hover-bg-color: rgba(255,255,255,0.06) !important;
    --fc-theme-standard-border-color: rgba(255,255,255,0.07) !important;
    --fc-border-color: rgba(255,255,255,0.07) !important;
  }
  .fc-dark-theme .fc-toolbar {
    margin-bottom: 18px !important;
    padding: 0 4px !important;
  }
  .fc-dark-theme .fc-toolbar-title {
    font-size: 19px !important;
    font-weight: 900 !important;
    color: #fff !important;
    letter-spacing: -0.4px !important;
  }
  .fc-dark-theme .fc-button {
    background: rgba(255,255,255,0.06) !important;
    border: 1px solid rgba(255,255,255,0.12) !important;
    color: rgba(255,255,255,0.85) !important;
    border-radius: 10px !important;
    font-weight: 700 !important;
    font-size: 12.5px !important;
    text-transform: capitalize !important;
    padding: 7px 14px !important;
    box-shadow: none !important;
    transition: all 0.15s ease !important;
  }
  .fc-dark-theme .fc-button:hover {
    background: rgba(255,255,255,0.12) !important;
    border-color: rgba(255,255,255,0.25) !important;
    color: #fff !important;
  }
  .fc-dark-theme .fc-button-primary:not(:disabled).fc-button-active,
  .fc-dark-theme .fc-button-primary:not(:disabled):active {
    background: linear-gradient(135deg,#f97316,#e11d48) !important;
    border-color: transparent !important;
    color: #fff !important;
    box-shadow: 0 4px 14px rgba(249,115,22,0.35) !important;
  }
  .fc-dark-theme .fc-col-header-cell {
    background: rgba(255,255,255,0.03) !important;
    padding: 10px 0 !important;
    border-color: rgba(255,255,255,0.06) !important;
  }
  .fc-dark-theme .fc-col-header-cell-cushion {
    color: rgba(255,255,255,0.55) !important;
    font-weight: 800 !important;
    font-size: 11px !important;
    text-transform: uppercase !important;
    letter-spacing: 0.6px !important;
    text-decoration: none !important;
  }
  .fc-dark-theme .fc-daygrid-day-frame {
    min-height: 88px !important;
    padding: 4px !important;
    transition: background 0.12s ease !important;
  }
  .fc-dark-theme .fc-daygrid-day-frame:hover {
    background: rgba(255,255,255,0.02) !important;
  }
  .fc-dark-theme .fc-daygrid-day-number {
    color: rgba(255,255,255,0.65) !important;
    font-weight: 700 !important;
    font-size: 12px !important;
    padding: 4px 8px !important;
    text-decoration: none !important;
  }
  .fc-dark-theme .fc-day-today {
    background: rgba(249,115,22,0.05) !important;
  }
  .fc-dark-theme .fc-day-today .fc-daygrid-day-number {
    background: #f97316 !important;
    color: #fff !important;
    border-radius: 50% !important;
    width: 24px !important;
    height: 24px !important;
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    font-weight: 900 !important;
    margin: 4px !important;
    box-shadow: 0 2px 8px rgba(249,115,22,0.4) !important;
  }
  .fc-dark-theme .fc-event {
    border-radius: 7px !important;
    padding: 2px 6px !important;
    margin-bottom: 3px !important;
    transition: transform 0.14s ease, filter 0.14s ease, box-shadow 0.14s ease !important;
    box-shadow: 0 2px 6px rgba(0,0,0,0.3) !important;
    cursor: pointer !important;
  }
  .fc-dark-theme .fc-event:hover {
    transform: translateY(-1px) scale(1.01) !important;
    filter: brightness(1.15) !important;
    box-shadow: 0 6px 16px rgba(0,0,0,0.5) !important;
    z-index: 10 !important;
  }
  .fc-dark-theme .fc-popover {
    background: #0f172a !important;
    border: 1px solid rgba(255,255,255,0.12) !important;
    border-radius: 14px !important;
    box-shadow: 0 20px 60px rgba(0,0,0,0.8) !important;
    backdrop-filter: blur(16px) !important;
  }
  .fc-dark-theme .fc-popover-header {
    background: rgba(255,255,255,0.06) !important;
    color: #fff !important;
    font-weight: 800 !important;
    border-top-left-radius: 14px !important;
    border-top-right-radius: 14px !important;
    padding: 8px 12px !important;
  }
`;

/* ═══════════════════════════════════════════════════════════
   SHARED SMALL COMPONENTS
═══════════════════════════════════════════════════════════ */
function ErrModal({ err, onClose }) {
  const navigate = useNavigate();
  if (!err) return null;
  return (
    <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.65)', zIndex:9300, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background:'#0f172a', border:'1px solid rgba(225,29,72,0.3)', borderRadius:22, maxWidth:360, width:'100%', padding:'32px', textAlign:'center', animation:'modalIn .22s ease' }}>
        <div style={{ fontSize:40, marginBottom:10 }}>{err==='login'?'🔐':err==='already'?'ℹ️':'⚠️'}</div>
        <div style={{ color:'#fff', fontWeight:900, fontSize:17, marginBottom:8 }}>
          {err==='login'?'Sign in required':err==='already'?'Already registered':'Error'}
        </div>
        <p style={{ color:'rgba(255,255,255,0.5)', fontSize:13.5, marginBottom:20, lineHeight:1.6 }}>
          {err==='login'?'You need to log in first.':err==='already'?'You are already registered / enrolled.':err}
        </p>
        {err==='login'
          ? <button onClick={()=>{onClose();navigate('/login');}} style={{ width:'100%', background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:12, padding:'12px', fontSize:14, fontWeight:800, cursor:'pointer', fontFamily:'inherit' }}>Log in</button>
          : <button onClick={onClose} style={{ width:'100%', background:'rgba(255,255,255,0.07)', color:'rgba(255,255,255,0.65)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:12, padding:'12px', fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>OK</button>
        }
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   OUTLOOK-STYLE CALENDAR COMPONENT
═══════════════════════════════════════════════════════════ */
// Returns all items active on a given calendar day
function itemsOnDay(items, day) {
  const dayStart = day.getTime();
  const dayEnd   = dayStart + DAY_MS - 1;
  return items.filter(it => {
    if (!it.startDate) return false;
    const end = it.endDate ? it.endDate.getTime() : it.startDate.getTime();
    return it.startDate.getTime() <= dayEnd && end >= dayStart;
  });
}

function OutlookCal({ items, onClickItem, onClickDay, conflictIds, getColors, onRefresh, refreshing }) {
  const todayDate = new Date();
  const [month, setMonth]         = useState(null);
  const [year,  setYear]          = useState(null);
  const [init,  setInit]          = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerYear, setPickerYear] = useState(todayDate.getFullYear());

  // Auto-jump to earliest month with items
  useEffect(() => {
    if (!items.length || init) return;
    let earliest = null;
    items.forEach(it => {
      if (it.startDate && (!earliest || it.startDate < earliest)) earliest = it.startDate;
    });
    const base = earliest || todayDate;
    setMonth(base.getMonth());
    setYear(base.getFullYear());
    setPickerYear(base.getFullYear());
    setInit(true);
  }, [items.length]);

  const m = month ?? todayDate.getMonth();
  const y = year  ?? todayDate.getFullYear();

  function prevMon() {
    setShowPicker(false);
    if (m === 0) { setMonth(11); setYear(y - 1); setPickerYear(y - 1); }
    else setMonth(m - 1);
  }
  function nextMon() {
    setShowPicker(false);
    if (m === 11) { setMonth(0); setYear(y + 1); setPickerYear(y + 1); }
    else setMonth(m + 1);
  }
  function goToday() {
    setMonth(todayDate.getMonth()); setYear(todayDate.getFullYear());
    setPickerYear(todayDate.getFullYear()); setShowPicker(false);
  }

  function selectMonthYear(mon, yr) {
    setMonth(mon); setYear(yr); setShowPicker(false);
  }

  // Build 6-week grid
  const firstDow   = new Date(y, m, 1).getDay();
  const daysInMon  = new Date(y, m + 1, 0).getDate();
  const weeks = [];
  let cursor = new Date(y, m, 1 - firstDow);
  for (let w = 0; w < 6; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      days.push(new Date(cursor));
      cursor = new Date(cursor.getTime() + DAY_MS);
    }
    const weekStart = days[0];
    const weekEnd   = new Date(days[6].getTime() + DAY_MS - 1);
    weeks.push({ weekStart, weekEnd, days });
    if (days[6].getMonth() > m && days[6].getFullYear() >= y && w >= 3) break;
  }

  // Compute per-week event bars with row assignments (greedy interval scheduling)
  function getWeekItems(weekStart, weekEnd) {
    const wsMs = weekStart.getTime();
    const weMs = weekEnd.getTime();
    const active = items
      .filter(it => {
        if (!it.startDate) return false;
        const endMs = it.endDate ? it.endDate.getTime() : it.startDate.getTime();
        return it.startDate.getTime() <= weMs && endMs >= wsMs;
      })
      .map(it => {
        const endMs  = it.endDate ? it.endDate.getTime() : it.startDate.getTime();
        const sCol   = Math.max(0, Math.floor((it.startDate.getTime() - wsMs) / DAY_MS));
        const eCol   = Math.min(6, Math.floor((endMs - wsMs) / DAY_MS));
        const isStart = it.startDate.getTime() >= wsMs;
        const isEnd   = endMs <= weMs;
        return { ...it, sCol, eCol, isStart, isEnd };
      })
      .sort((a, b) => a.sCol - b.sCol);

    // Greedy row assignment
    const rowEnds = [];
    return active.map(it => {
      let row = rowEnds.findIndex(end => end < it.sCol);
      if (row === -1) { row = rowEnds.length; rowEnds.push(it.eCol); }
      else rowEnds[row] = it.eCol;
      return { ...it, row };
    });
  }

  return (
    <div style={{ background:'rgba(13,20,40,0.85)', border:'1px solid rgba(255,255,255,0.09)', borderRadius:20, overflow:'hidden', marginBottom:28 }}>

      {/* ── Header with month/year picker ── */}
      <div style={{ padding:'14px 20px', borderBottom:'1px solid rgba(255,255,255,0.07)', display:'flex', alignItems:'center', gap:10, position:'relative' }}>
        <button onClick={goToday} style={{ background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.14)', borderRadius:8, padding:'6px 14px', color:'rgba(255,255,255,0.75)', fontSize:12.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit', transition:'all .13s' }}
          onMouseEnter={e=>{e.currentTarget.style.background='rgba(255,255,255,0.13)';}}
          onMouseLeave={e=>{e.currentTarget.style.background='rgba(255,255,255,0.07)';}}
        >Today</button>
        <div style={{ display:'flex', gap:4 }}>
          {[['‹',prevMon],['›',nextMon]].map(([ch,fn])=>(
            <button key={ch} onClick={fn} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.55)', fontSize:18, cursor:'pointer', width:30, height:30, display:'flex', alignItems:'center', justifyContent:'center', borderRadius:6, transition:'all .12s' }}
              onMouseEnter={e=>{e.currentTarget.style.background='rgba(255,255,255,0.08)';e.currentTarget.style.color='#fff';}}
              onMouseLeave={e=>{e.currentTarget.style.background='none';e.currentTarget.style.color='rgba(255,255,255,0.55)';}}
            >{ch}</button>
          ))}
        </div>

        {/* Clickable month/year → opens picker */}
        <button onClick={() => { setPickerYear(y); setShowPicker(s => !s); }} style={{ background: showPicker?'rgba(249,115,22,0.12)':'rgba(255,255,255,0.06)', border:`1px solid ${showPicker?'rgba(249,115,22,0.35)':'rgba(255,255,255,0.1)'}`, borderRadius:10, padding:'6px 14px', color:'#fff', fontWeight:900, fontSize:18, letterSpacing:'-0.3px', cursor:'pointer', fontFamily:'inherit', display:'flex', alignItems:'center', gap:6, transition:'all .13s' }}
          onMouseEnter={e=>e.currentTarget.style.background='rgba(255,255,255,0.12)'}
          onMouseLeave={e=>e.currentTarget.style.background='rgba(255,255,255,0.06)'}
        >
          {MONTH_NAMES[m]} {y}
          <span style={{ fontSize:10, opacity:0.6 }}>{showPicker ? '▲' : '▼'}</span>
        </button>

        {/* Month/Year picker dropdown */}
        {showPicker && (
          <div onClick={e=>e.stopPropagation()} style={{ position:'absolute', top:54, left:120, zIndex:9999, background:'#0d1424', border:'1px solid rgba(255,255,255,0.15)', borderRadius:16, padding:'16px', boxShadow:'0 20px 60px rgba(0,0,0,0.7)', minWidth:280 }}>
            {/* Year selector */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
              <button onClick={()=>setPickerYear(p=>Math.max(2020, p-1))} style={{ background:'rgba(255,255,255,0.07)', border:'none', borderRadius:8, width:32, height:32, color: pickerYear<=2020?'rgba(255,255,255,0.2)':'#fff', fontSize:16, cursor: pickerYear<=2020?'not-allowed':'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>‹</button>
              <span style={{ color:'#fff', fontWeight:900, fontSize:16, minWidth:50, textAlign:'center' }}>{pickerYear}</span>
              <button onClick={()=>setPickerYear(p=>Math.min(2035, p+1))} style={{ background:'rgba(255,255,255,0.07)', border:'none', borderRadius:8, width:32, height:32, color: pickerYear>=2035?'rgba(255,255,255,0.2)':'#fff', fontSize:16, cursor: pickerYear>=2035?'not-allowed':'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>›</button>
            </div>
            {/* 12 months grid */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:6 }}>
              {MONTH_NAMES.map((mn, mi) => {
                const isCurrent = mi === m && pickerYear === y;
                const isToday   = mi === todayDate.getMonth() && pickerYear === todayDate.getFullYear();
                return (
                  <button key={mi} onClick={() => selectMonthYear(mi, pickerYear)} style={{
                    padding:'8px 4px', borderRadius:9, border:'none', fontSize:12.5, fontWeight:700,
                    cursor:'pointer', fontFamily:'inherit', transition:'all .13s',
                    background: isCurrent ? 'linear-gradient(90deg,#f97316,#e11d48)' : isToday ? 'rgba(249,115,22,0.15)' : 'rgba(255,255,255,0.05)',
                    color: isCurrent ? '#fff' : isToday ? '#fb923c' : 'rgba(255,255,255,0.72)',
                    boxShadow: isCurrent ? '0 3px 10px rgba(249,115,22,0.35)' : 'none',
                  }}
                  onMouseEnter={e=>{ if(!isCurrent) e.currentTarget.style.background='rgba(255,255,255,0.12)'; }}
                  onMouseLeave={e=>{ if(!isCurrent) e.currentTarget.style.background= isToday?'rgba(249,115,22,0.15)':'rgba(255,255,255,0.05)'; }}
                  >
                    {mn.slice(0,3)}
                  </button>
                );
              })}
            </div>
            <button onClick={()=>setShowPicker(false)} style={{ marginTop:12, width:'100%', background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.1)', borderRadius:9, padding:'7px', color:'rgba(255,255,255,0.5)', fontSize:12, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Close</button>
          </div>
        )}

        {/* Refresh + item count */}
        <div style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:10 }}>
          <span style={{ fontSize:12, color:'rgba(255,255,255,0.35)', fontWeight:500 }}>
            {items.filter(i=>{ const mo=i.startDate?.getMonth(), yr=i.startDate?.getFullYear(); return mo===m && yr===y; }).length} items in {MONTH_NAMES[m]}
          </span>
          {onRefresh && (
            <button onClick={onRefresh} disabled={refreshing} style={{ background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:8, padding:'5px 12px', color:'rgba(255,255,255,0.65)', fontSize:12, fontWeight:700, cursor: refreshing?'default':'pointer', fontFamily:'inherit', display:'flex', alignItems:'center', gap:5, transition:'all .13s' }}
              onMouseEnter={e=>{ if(!refreshing) e.currentTarget.style.background='rgba(255,255,255,0.13)'; }}
              onMouseLeave={e=>e.currentTarget.style.background='rgba(255,255,255,0.07)'}
            >
              <span style={{ display:'inline-block', animation: refreshing?'spin .7s linear infinite':'none' }}>↻</span>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {/* Close picker when clicking outside */}
      {showPicker && <div onClick={()=>setShowPicker(false)} style={{ position:'fixed', inset:0, zIndex:9998 }} />}

      {/* Day-of-week headers */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
        {DAY_ABBR.map((d, i) => (
          <div key={d} style={{ textAlign:'center', padding:'8px 0', fontSize:11.5, fontWeight:700, color: i === 0 || i === 6 ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.4)', letterSpacing:'.5px', textTransform:'uppercase' }}>{d}</div>
        ))}
      </div>

      {/* Week rows */}
      {weeks.map((week, wi) => {
        const wItems  = getWeekItems(week.weekStart, week.weekEnd);
        const maxRow  = wItems.reduce((mx, it) => Math.max(mx, it.row), -1);
        const nRows   = maxRow + 1;

        return (
          <div key={wi} style={{ borderBottom:'1px solid rgba(255,255,255,0.04)' }}>

            {/* Event bars grid */}
            {nRows > 0 && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gridTemplateRows: `repeat(${nRows}, 24px)`,
                gap: 2,
                padding: '5px 8px',
                minHeight: nRows * 26 + 10,
              }}>
                {wItems.map(it => {
                  const { bg, border, text } = getColors(it);
                  const isConflict = conflictIds?.has(it.id);
                  const lRadius = it.isStart ? 5 : 0;
                  const rRadius = it.isEnd   ? 5 : 0;
                  return (
                    <div
                      key={`${it.id}-w${wi}`}
                      className="cal-event-bar"
                      onClick={() => onClickItem(it)}
                      title={it.title}
                      style={{
                        gridColumnStart: it.sCol + 1,
                        gridColumnEnd:   it.eCol + 2,
                        gridRowStart:    it.row  + 1,
                        background: isConflict ? 'rgba(245,158,11,0.38)' : bg,
                        border: isConflict ? '2px solid rgba(245,158,11,0.9)' : `1px solid ${border}`,
                        borderRadius: `${lRadius}px ${rRadius}px ${rRadius}px ${lRadius}px`,
                        paddingLeft: it.isStart ? 8 : 4,
                      }}
                    >
                      {isConflict && <span style={{ fontSize:10, flexShrink:0 }}>⚠️</span>}
                      {!it.isStart && <span style={{ fontSize:9, color: text, opacity:0.6, flexShrink:0 }}>◀</span>}
                      <span style={{ fontSize:11, fontWeight:700, color: text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', flex:1 }}>
                        {it.title}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {nRows === 0 && <div style={{ height: 8 }} />}

            {/* Day number cells — clickable */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)' }}>
              {week.days.map((day, di) => {
                const inMon    = day.getMonth() === m;
                const isToday  = sameDay(day, todayDate);
                const isWeekend = di === 0 || di === 6;
                const dayItems = inMon ? itemsOnDay(items, day) : [];
                const hasEvents = dayItems.length > 0;
                return (
                  <div
                    key={di}
                    className="cal-day-cell"
                    onClick={() => inMon && onClickDay && onClickDay(day, dayItems)}
                    style={{
                      borderLeft: di > 0 ? '1px solid rgba(255,255,255,0.04)' : 'none',
                      background: isToday ? 'rgba(249,115,22,0.06)' : 'transparent',
                      cursor: inMon ? 'pointer' : 'default',
                      transition: 'background .12s',
                    }}
                    onMouseEnter={e => { if (inMon) e.currentTarget.style.background = isToday ? 'rgba(249,115,22,0.12)' : 'rgba(255,255,255,0.05)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = isToday ? 'rgba(249,115,22,0.06)' : 'transparent'; }}
                  >
                    <div style={{
                      width: 28, height: 28, borderRadius: '50%',
                      background: isToday ? '#f97316' : 'transparent',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12.5, fontWeight: isToday ? 900 : 400,
                      color: isToday ? '#fff' : inMon ? (isWeekend ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.65)') : 'rgba(255,255,255,0.18)',
                      boxShadow: hasEvents && !isToday ? '0 0 0 2px rgba(249,115,22,0.4)' : 'none',
                    }}>
                      {day.getDate()}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN PAGE
═══════════════════════════════════════════════════════════ */
export default function ProgramsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab = ['events','training','calendar'].includes(rawTab) ? rawTab : 'events';
  const { user } = useAuth();
  const setTab = t => setSearchParams({ tab: t }, { replace: true });

  const isCalendar = tab === 'calendar';

  return (
    <div style={{ background:'linear-gradient(180deg,#000d30 0%,#020817 300px,#0f172a 100%)', minHeight:'100vh', position:'relative' }}>
      <ParticleBackground density={45} />
      <style>{CSS}</style>
      <div style={{ position:'relative', zIndex:1 }}>
        <PageHeader
          eyebrow={isCalendar ? 'DASIG Calendar' : 'DASIG Programs'}
          title={isCalendar ? 'Events & Training Calendar' : 'Events & Training'}
        />
        <div style={{ maxWidth: isCalendar ? '95%' : 1120, margin:'0 auto', padding:'0 24px 80px', transition: 'max-width 0.3s ease' }}>

          {/* Tab switcher — pill segmented control */}
          {!isCalendar && (
            <div style={{ marginBottom:20 }}>
              <div style={{
                display:'inline-flex', background:'rgba(255,255,255,0.05)',
                border:'1px solid rgba(255,255,255,0.1)', borderRadius:18,
                padding:5, gap:4, backdropFilter:'blur(12px)',
              }}>
                {[
                  { key:'events',   icon:'📅', label:'Events',           sub:'Summits, workshops & seminars' },
                  { key:'training', icon:'🎓', label:'Training Programs', sub:'Professional development' },
                ].map(t => {
                  const isActive = tab === t.key;
                  return (
                    <button key={t.key} onClick={() => setTab(t.key)} style={{
                      display:'flex', alignItems:'center', gap:10,
                      padding:'10px 20px', borderRadius:14,
                      background: isActive ? 'linear-gradient(135deg,#f97316,#e11d48)' : 'transparent',
                      border:'none', cursor:'pointer', fontFamily:'inherit',
                      transition:'all .2s cubic-bezier(.34,1.56,.64,1)',
                      boxShadow: isActive ? '0 4px 18px rgba(249,115,22,0.35)' : 'none',
                      transform: isActive ? 'scale(1.02)' : 'scale(1)',
                    }}>
                      <span style={{ fontSize:16 }}>{t.icon}</span>
                      <div style={{ textAlign:'left' }}>
                        <div style={{ fontSize:13.5, fontWeight:800, color: isActive ? '#fff' : 'rgba(255,255,255,0.6)', lineHeight:1.2, whiteSpace:'nowrap' }}>{t.label}</div>
                        <div style={{ fontSize:10.5, color: isActive ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.28)', fontWeight:500, whiteSpace:'nowrap' }}>{t.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Executive Member vs Guest Access Status Ribbon */}
          {!isCalendar && (
            <div style={{
              marginBottom: 24,
              borderRadius: 18,
              padding: '16px 22px',
              background: user?.role === 'MEMBER' || user?.role === 'ADMIN'
                ? 'linear-gradient(135deg, rgba(16,185,129,0.14) 0%, rgba(15,23,42,0.92) 100%)'
                : 'linear-gradient(135deg, rgba(59,130,246,0.12) 0%, rgba(15,23,42,0.92) 100%)',
              border: `1.5px solid ${user?.role === 'MEMBER' || user?.role === 'ADMIN' ? 'rgba(16,185,129,0.35)' : 'rgba(59,130,246,0.3)'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14,
              backdropFilter: 'blur(16px)',
              boxShadow: '0 8px 32px rgba(0,0,0,0.35)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{
                  width: 44, height: 44, borderRadius: 12,
                  background: user?.role === 'MEMBER' || user?.role === 'ADMIN'
                    ? 'linear-gradient(135deg, rgba(16,185,129,0.25), rgba(5,150,105,0.4))'
                    : 'linear-gradient(135deg, rgba(59,130,246,0.2), rgba(30,58,138,0.4))',
                  border: `1px solid ${user?.role === 'MEMBER' || user?.role === 'ADMIN' ? 'rgba(16,185,129,0.4)' : 'rgba(59,130,246,0.35)'}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
                  boxShadow: user?.role === 'MEMBER' ? '0 0 16px rgba(16,185,129,0.25)' : 'none',
                }}>
                  {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? '👑' : '👤'}
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <span style={{ color: '#fff', fontSize: 15, fontWeight: 900, letterSpacing: '-0.2px' }}>
                      {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? `Consortium Member: ${user.name}` : 'Guest Attendee Access'}
                    </span>
                    <span style={{
                      fontSize: 10.5, fontWeight: 900, padding: '2px 8px', borderRadius: 6,
                      background: user?.role === 'MEMBER' || user?.role === 'ADMIN' ? 'rgba(16,185,129,0.25)' : 'rgba(59,130,246,0.18)',
                      color: user?.role === 'MEMBER' || user?.role === 'ADMIN' ? '#34d399' : '#93c5fd',
                      border: `1px solid ${user?.role === 'MEMBER' || user?.role === 'ADMIN' ? 'rgba(16,185,129,0.45)' : 'rgba(59,130,246,0.35)'}`,
                      letterSpacing: '0.4px',
                    }}>
                      {user?.role === 'MEMBER' ? 'VIP MEMBER' : user?.role === 'ADMIN' ? 'ADMINISTRATOR' : 'GUEST ATTENDEE'}
                    </span>
                  </div>
                  <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? (
                      <>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span>⚡</span> Instant 1-Click Priority Slots</span>
                        <span>•</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span>🎖️</span> Free Verified Certificates</span>
                        <span>•</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span>📂</span> Full Resource Toolkits & Replays</span>
                      </>
                    ) : (
                      <>
                        <span>Standard public access. Want 1-click priority RSVP, free verified certificates & slide toolkits?</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div>
                {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? (
                  <span style={{
                    fontSize: 12, color: '#34d399', fontWeight: 800,
                    background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.38)',
                    padding: '8px 16px', borderRadius: 10, display: 'inline-flex', alignItems: 'center', gap: 7,
                    boxShadow: '0 0 16px rgba(16,185,129,0.15)',
                  }}>
                    <span>✓</span> 100% Free Member Pass Active
                  </span>
                ) : (
                  <a href="/membership" style={{
                    fontSize: 12.5, color: '#fb923c', fontWeight: 800,
                    background: 'rgba(249,115,22,0.16)', border: '1px solid rgba(249,115,22,0.38)',
                    padding: '8px 16px', borderRadius: 10, textDecoration: 'none',
                    display: 'inline-flex', alignItems: 'center', gap: 7,
                    transition: 'all .15s',
                  }}>
                    <span>👑</span> Apply for Consortium Membership →
                  </a>
                )}
              </div>
            </div>
          )}

          {tab === 'events'   && <EventsTab   user={user} />}
          {tab === 'training' && <TrainingTab user={user} />}
          {tab === 'calendar' && <CalendarTab user={user} />}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   DIGITAL E-TICKET & BOARDING PASS HELPERS
═══════════════════════════════════════════════════════════ */
function DynamicQRCode({ value, size = 135, onDataUrl }) {
  const [dataUrl, setDataUrl] = useState('');
  const [err, setErr] = useState(false);

  useEffect(() => {
    let active = true;
    if (!value) return;
    QRCode.toDataURL(value, {
      width: Math.max(size * 3, 400), // Super high-res retina buffer for crisp scanning
      margin: 3,                      // Standard quiet zone for phone cameras
      color: {
        dark: '#000000',             // Deep true black for maximum optical contrast
        light: '#ffffff',            // Pure white
      },
      errorCorrectionLevel: 'M',
    })
      .then(url => {
        if (active) {
          setDataUrl(url);
          setErr(false);
          if (onDataUrl) onDataUrl(url);
        }
      })
      .catch(e => {
        if (active) setErr(true);
      });
    return () => { active = false; };
  }, [value, size, onDataUrl]);

  if (err || !dataUrl) {
    return (
      <div style={{
        width: size,
        height: size,
        borderRadius: 14,
        background: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
        padding: 8,
      }}>
        <div style={{ fontSize: 11, color: '#64748b', fontWeight: 800, textAlign: 'center' }}>
          {err ? 'QR Error' : 'Generating QR...'}
        </div>
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="Admission QR Code"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: 14,
        background: '#ffffff',
        padding: 6,
        display: 'block',
        boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
        imageRendering: 'pixelated', // Keep QR edges sharp
      }}
    />
  );
}

function getGoogleCalendarUrl(item) {
  if (!item) return '#';
  const range = parseRange(item.date || item.schedule);
  let datesParam = '';
  if (range && range.start) {
    const s = range.start;
    const e = range.end || range.start;
    const sStr = `${s.getFullYear()}${String(s.getMonth()+1).padStart(2,'0')}${String(s.getDate()).padStart(2,'0')}`;
    const eDay = new Date(e);
    eDay.setDate(eDay.getDate() + 1);
    const eStr = `${eDay.getFullYear()}${String(eDay.getMonth()+1).padStart(2,'0')}${String(eDay.getDate()).padStart(2,'0')}`;
    datesParam = `&dates=${sStr}/${eStr}`;
  }
  const title = encodeURIComponent(item.title || 'DASIG Consortium Event');
  const details = encodeURIComponent(`${item.title}\n\nHost: ${item.organizer || item.org || 'DASIG Regional Consortium'}\nTicket Status: Verified & Confirmed.\nPortal: https://dasig-portal.vercel.app`);
  const location = encodeURIComponent(item.venue || 'Central Visayas Node / Online Virtual Hall');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}${datesParam}&details=${details}&location=${location}`;
}

function downloadIcsFile(item, attendeeName) {
  if (!item) return;
  const range = parseRange(item.date || item.schedule);
  const now = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  let startStr = now;
  let endStr = now;
  if (range && range.start) {
    const s = range.start;
    const e = range.end || range.start;
    startStr = `${s.getFullYear()}${String(s.getMonth()+1).padStart(2,'0')}${String(s.getDate()).padStart(2,'0')}T090000Z`;
    endStr = `${e.getFullYear()}${String(e.getMonth()+1).padStart(2,'0')}${String(e.getDate()).padStart(2,'0')}T170000Z`;
  }
  const cleanTitle = (item.title || 'DASIG Event').replace(/[^\w\s-]/gi, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DASIG Regional Consortium//Events Module//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:dsg-${item.id}-${Date.now()}@dasig.edu.ph`,
    `DTSTAMP:${now}`,
    `DTSTART:${startStr}`,
    `DTEND:${endStr}`,
    `SUMMARY:${cleanTitle}`,
    `DESCRIPTION:Attendee: ${attendeeName || 'Consortium Attendee'}\\nHost: ${item.organizer || item.org || 'DASIG Consortium'}`,
    `LOCATION:${(item.venue || 'DASIG Regional Consortium Node').replace(/,/g, '\\,')}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cleanTitle.toLowerCase().replace(/\s+/g, '_')}_ticket_pass.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function DigitalTicketModal({ passData, onClose }) {
  const [enlargeQr, setEnlargeQr] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrPngUrl, setQrPngUrl] = useState('');
  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState('');

  if (!passData) return null;
  const { item, isTraining, role, name, email, institution, position, refCode } = passData;
  const isMember = role === 'MEMBER' || role === 'ADMIN';

  async function handleResend() {
    setResending(true);
    try {
      if (isTraining) {
        await api.training.resendPass(item.id, { name, email, institution, position });
      } else {
        await api.events.resendPass(item.id, { name, email, institution, position });
      }
      setResendStatus('sent');
      setTimeout(() => setResendStatus(''), 4000);
    } catch {
      setResendStatus('err');
      setTimeout(() => setResendStatus(''), 4000);
    } finally {
      setResending(false);
    }
  }

  const dateStr = item.date || item.schedule?.split('|')[0]?.trim() || 'Scheduled Session';
  const timeStr = `${item.start_time || item.session_start_time || '09:00'}${item.end_time ? ` – ${item.end_time}` : item.session_end_time ? ` – ${item.session_end_time}` : ' – 17:00'}`;
  const venueStr = item.venue || item.org || 'Central Visayas Node / Online Virtual Hall';
  const attendeeName = name || 'Registered Attendee';
  const attendeeInst = institution || '';

  const currentOrigin = typeof window !== 'undefined' && window.location ? window.location.origin : 'https://dasig-portal.vercel.app';
  
  // High-scan short URL (~110 chars): creates huge, bold, chunky QR squares that phone cameras scan in milliseconds
  const shortQrParams = new URLSearchParams({
    ref: refCode || 'DSG-PASS-VERIFIED',
    name: attendeeName,
    role: role || 'GUEST',
    type: isTraining ? 'training' : 'event',
    id: String(item.id || 1),
  });
  if (attendeeInst) shortQrParams.set('inst', attendeeInst.slice(0, 30));

  const scanQrUrl = `https://dasig-portal.vercel.app/verify-pass?${shortQrParams.toString()}`;
  const localVerifyUrl = `${currentOrigin}/verify-pass?${shortQrParams.toString()}`;

  function copyLink() {
    navigator.clipboard.writeText(scanQrUrl).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }).catch(() => {});
  }

  function downloadQr() {
    if (!qrPngUrl) return;
    const a = document.createElement('a');
    a.href = qrPngUrl;
    a.download = `${(refCode || 'DASIG_Pass').replace(/[^a-zA-Z0-9_-]/g, '_')}_QR.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
      zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '24px 16px', backdropFilter: 'blur(12px)', overflowY: 'auto',
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: 'linear-gradient(180deg, #0e172a 0%, #060a14 100%)',
        borderRadius: 24, maxWidth: 490, width: '100%', overflow: 'hidden',
        border: isMember ? '1.5px solid rgba(16,185,129,0.45)' : '1.5px solid rgba(59,130,246,0.35)',
        boxShadow: isMember
          ? '0 30px 80px rgba(0,0,0,0.85), 0 0 35px rgba(16,185,129,0.18)'
          : '0 30px 80px rgba(0,0,0,0.85), 0 0 35px rgba(59,130,246,0.15)',
        animation: 'modalIn .25s cubic-bezier(.34,1.56,.64,1)',
        position: 'relative', margin: 'auto',
      }}>
        {/* Top Header Bar */}
        <div style={{
          background: isMember
            ? 'linear-gradient(135deg, rgba(16,185,129,0.2) 0%, rgba(15,23,42,0.95) 100%)'
            : 'linear-gradient(135deg, rgba(59,130,246,0.2) 0%, rgba(15,23,42,0.95) 100%)',
          padding: '16px 20px 14px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>🦅</span>
            <div>
              <div style={{ fontSize: 10, fontWeight: 900, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.8px', textTransform: 'uppercase' }}>
                DASIG REGIONAL CONSORTIUM (REGION VII)
              </div>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#fff' }}>
                Official Digital Admission Pass
              </div>
            </div>
          </div>
          <button onClick={onClose} style={{
            background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)',
            borderRadius: '50%', width: 30, height: 30, color: '#fff', fontSize: 13,
            fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>✕</button>
        </div>

        {/* Boarding Pass Body */}
        <div style={{ padding: '20px 24px 16px' }}>
          {/* Pass Tier Pill */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <span style={{
              background: isMember ? 'rgba(16,185,129,0.18)' : 'rgba(59,130,246,0.15)',
              color: isMember ? '#34d399' : '#93c5fd',
              border: `1px solid ${isMember ? 'rgba(16,185,129,0.4)' : 'rgba(59,130,246,0.3)'}`,
              borderRadius: 8, padding: '3px 10px', fontSize: 11, fontWeight: 900,
              letterSpacing: '0.4px', textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: 5,
            }}>
              {isMember ? '👑 VIP CONSORTIUM MEMBER PASS' : '👤 STANDARD GUEST ATTENDEE PASS'}
            </span>
            <span style={{ fontSize: 11, color: isMember ? '#34d399' : '#94a3b8', fontWeight: 800 }}>
              {isMember ? '100% Free · Priority RSVP' : 'Public Admission'}
            </span>
          </div>

          {/* Title */}
          <div style={{ color: '#fff', fontSize: 18, fontWeight: 900, lineHeight: 1.35, marginBottom: 14 }}>
            {item.title}
          </div>

          {/* Event metadata grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
            <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 10, padding: '8px 12px' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px' }}>Date & Schedule</div>
              <div style={{ fontSize: 12.5, color: '#fff', fontWeight: 700, marginTop: 2 }}>📅 {item.date || item.schedule?.split('|')[0]?.trim() || 'Scheduled Session'}</div>
            </div>
            <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 10, padding: '8px 12px' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px' }}>Session Hours</div>
              <div style={{ fontSize: 12.5, color: '#fde047', fontWeight: 700, marginTop: 2 }}>🕐 {item.start_time || item.session_start_time || '09:00 – 17:00'}{item.end_time ? ` – ${item.end_time}` : item.session_end_time ? ` – ${item.session_end_time}` : ''}</div>
            </div>
            <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 10, padding: '8px 12px', gridColumn: '1/-1' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.4px' }}>Venue / Host Node</div>
              <div style={{ fontSize: 12.5, color: '#fff', fontWeight: 700, marginTop: 2 }}>📍 {item.venue || item.org || 'Central Visayas Node / Online Virtual Hall'}</div>
            </div>
          </div>

          {/* Attendee Info Card */}
          <div style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 12, padding: '12px 14px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 38, height: 38, borderRadius: 10,
                background: isMember ? 'linear-gradient(135deg, #10b981, #059669)' : 'linear-gradient(135deg, #f97316, #ea580c)',
                color: '#fff', fontWeight: 900, fontSize: 15,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                {(name || 'U')[0].toUpperCase()}
              </div>
              <div>
                <div style={{ color: '#fff', fontWeight: 800, fontSize: 13.5 }}>{name}</div>
                <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11 }}>{email}</div>
                {institution && <div style={{ color: '#fb923c', fontSize: 11, fontWeight: 700 }}>🏛 {institution}</div>}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 9.5, color: 'rgba(255,255,255,0.4)', fontWeight: 700, textTransform: 'uppercase' }}>Status</div>
              <div style={{ fontSize: 11.5, color: '#34d399', fontWeight: 800 }}>✓ Confirmed</div>
            </div>
          </div>

          {/* Member perks list */}
          <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {isMember ? (
              <>
                <span style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.25)', borderRadius: 6, padding: '2px 7px', fontWeight: 700 }}>✓ Guaranteed Priority Slot</span>
                <span style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.25)', borderRadius: 6, padding: '2px 7px', fontWeight: 700 }}>🎖️ Free Verified Certificate</span>
                <span style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.25)', borderRadius: 6, padding: '2px 7px', fontWeight: 700 }}>📂 Digital Toolkits & Slides</span>
              </>
            ) : (
              <>
                <span style={{ fontSize: 10.5, background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.7)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, padding: '2px 7px', fontWeight: 700 }}>✓ General Public Admission</span>
                <span style={{ fontSize: 10.5, background: 'rgba(249,115,22,0.12)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.25)', borderRadius: 6, padding: '2px 7px', fontWeight: 700 }}>👑 Member Pass includes Free Certificate</span>
              </>
            )}
          </div>

          {/* Email dispatch indicator & resend pass control */}
          <div style={{
            marginTop: 14, padding: '10px 14px',
            background: resendStatus === 'sent' ? 'rgba(16,185,129,0.12)' : resendStatus === 'err' ? 'rgba(225,29,72,0.12)' : 'rgba(59,130,246,0.1)',
            border: `1px solid ${resendStatus === 'sent' ? 'rgba(16,185,129,0.35)' : resendStatus === 'err' ? 'rgba(225,29,72,0.35)' : 'rgba(59,130,246,0.25)'}`,
            borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: resendStatus === 'sent' ? '#34d399' : resendStatus === 'err' ? '#f87171' : '#93c5fd', display: 'flex', alignItems: 'center', gap: 5 }}>
                <span>{resendStatus === 'sent' ? '✓' : '📧'}</span>
                <span>{resendStatus === 'sent' ? 'Official Pass Sent to Email!' : resendStatus === 'err' ? 'Failed to Resend' : 'Pass & QR Dispatched to Email'}</span>
              </div>
              <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.65)', marginTop: 2, lineHeight: 1.35 }}>
                Sent to <strong style={{ color: '#fff' }}>{email || 'your email'}</strong>. (Check <em style={{ color: '#fde047' }}>Updates</em>, <em style={{ color: '#fde047' }}>Promotions</em>, or <em style={{ color: '#fde047' }}>Spam</em> if not in Primary)
              </div>
            </div>
            <button
              type="button"
              disabled={resending}
              onClick={handleResend}
              style={{
                flexShrink: 0,
                background: resendStatus === 'sent' ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.08)',
                border: `1px solid ${resendStatus === 'sent' ? 'rgba(16,185,129,0.4)' : 'rgba(255,255,255,0.18)'}`,
                borderRadius: 8, padding: '5px 11px',
                fontSize: 11, fontWeight: 700, color: resendStatus === 'sent' ? '#34d399' : '#fff',
                cursor: resending ? 'default' : 'pointer',
                opacity: resending ? 0.6 : 1, fontFamily: 'inherit',
                display: 'inline-flex', alignItems: 'center', gap: 4,
                transition: 'all .15s',
              }}
            >
              {resending ? 'Sending...' : resendStatus === 'sent' ? '✓ Sent' : '📨 Resend Email'}
            </button>
          </div>
        </div>

        {/* Perforated Divider with cutouts */}
        <div style={{ position: 'relative', margin: '6px 0', display: 'flex', alignItems: 'center' }}>
          <div style={{ position: 'absolute', left: -14, width: 28, height: 28, borderRadius: '50%', background: '#000', border: '1px solid rgba(255,255,255,0.1)' }} />
          <div style={{ flex: 1, borderTop: '2px dashed rgba(255,255,255,0.18)', margin: '0 24px' }} />
          <div style={{ position: 'absolute', right: -14, width: 28, height: 28, borderRadius: '50%', background: '#000', border: '1px solid rgba(255,255,255,0.1)' }} />
        </div>

        {/* Ticket Barcode / QR Bottom Stub */}
        <div style={{ padding: '16px 20px 22px', background: 'rgba(0,0,0,0.3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.45)', fontWeight: 800, letterSpacing: '0.6px', textTransform: 'uppercase' }}>Ticket Reference No.</div>
              <div style={{ fontSize: 15, fontWeight: 900, color: '#fff', letterSpacing: '1px', fontFamily: 'monospace', marginTop: 2 }}>{refCode}</div>
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 4, lineHeight: 1.4 }}>
                Instant admission pass. Point phone camera at QR code or tap to enlarge for quick scanner mode.
              </div>

              {/* Action Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                <button
                  type="button"
                  onClick={copyLink}
                  style={{
                    background: copiedLink ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.08)',
                    border: `1px solid ${copiedLink ? 'rgba(16,185,129,0.45)' : 'rgba(255,255,255,0.15)'}`,
                    color: copiedLink ? '#34d399' : 'rgba(255,255,255,0.9)',
                    borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4,
                    transition: 'all .15s',
                  }}
                >
                  {copiedLink ? '✓ Copied!' : '📋 Copy Link'}
                </button>

                <button
                  type="button"
                  onClick={downloadQr}
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: 'rgba(255,255,255,0.9)',
                    borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 4,
                    transition: 'all .15s',
                  }}
                >
                  📥 Save QR
                </button>
              </div>
            </div>

            {/* QR Card with Click to Enlarge */}
            <div style={{ flexShrink: 0, textAlign: 'center', margin: '0 auto' }}>
              <div
                onClick={() => setEnlargeQr(true)}
                title="Tap to enlarge QR for quick camera scan"
                style={{
                  cursor: 'pointer',
                  display: 'inline-block',
                  borderRadius: 14,
                  padding: 4,
                  background: '#ffffff',
                  boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
                  transition: 'transform .15s ease',
                }}
                onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.03)'}
                onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
              >
                <DynamicQRCode size={125} value={scanQrUrl} onDataUrl={setQrPngUrl} />
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => setEnlargeQr(true)}
                  style={{
                    marginTop: 6,
                    background: 'rgba(59,130,246,0.18)',
                    border: '1px solid rgba(59,130,246,0.4)',
                    borderRadius: 6, padding: '3px 8px',
                    fontSize: 10, fontWeight: 800, color: '#93c5fd',
                    cursor: 'pointer', fontFamily: 'inherit',
                    display: 'inline-flex', alignItems: 'center', gap: 3,
                  }}
                >
                  🔍 Tap to Enlarge
                </button>
              </div>
            </div>
          </div>

          {/* Direct Pass Verification Test Link */}
          <div style={{ marginTop: 14, textAlign: 'center' }}>
            <a
              href={localVerifyUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                fontSize: 12, fontWeight: 800,
                color: isMember ? '#34d399' : '#93c5fd',
                textDecoration: 'none',
                background: isMember ? 'rgba(16,185,129,0.1)' : 'rgba(59,130,246,0.1)',
                border: `1px solid ${isMember ? 'rgba(16,185,129,0.3)' : 'rgba(59,130,246,0.3)'}`,
                borderRadius: 9, padding: '7px 16px',
                transition: 'all .15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = isMember ? 'rgba(16,185,129,0.18)' : 'rgba(59,130,246,0.18)'}
              onMouseLeave={e => e.currentTarget.style.background = isMember ? 'rgba(16,185,129,0.1)' : 'rgba(59,130,246,0.1)'}
            >
              <span>🔍</span> Preview Live Pass Verification Page →
            </a>
          </div>

          {/* Action buttons: Calendar & Download */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
            <a
              href={getGoogleCalendarUrl(item)}
              target="_blank"
              rel="noreferrer"
              style={{
                background: 'rgba(255,255,255,0.07)',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: 11, padding: '10px',
                fontSize: 12, fontWeight: 800, color: '#fff',
                textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                transition: 'all .15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='rgba(255,255,255,0.13)'}
              onMouseLeave={e => e.currentTarget.style.background='rgba(255,255,255,0.07)'}
            >
              <span>📅</span> Add to Google Cal
            </a>
            <button
              onClick={() => downloadIcsFile(item, name)}
              style={{
                background: 'rgba(255,255,255,0.07)',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: 11, padding: '10px',
                fontSize: 12, fontWeight: 800, color: '#fff',
                cursor: 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                transition: 'all .15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background='rgba(255,255,255,0.13)'}
              onMouseLeave={e => e.currentTarget.style.background='rgba(255,255,255,0.07)'}
            >
              <span>📥</span> Download .ics Pass
            </button>
          </div>

          {/* Close button */}
          <button
            onClick={onClose}
            style={{
              width: '100%',
              background: isMember ? 'linear-gradient(90deg, #059669, #10b981)' : 'linear-gradient(90deg, #f97316, #e11d48)',
              color: '#fff', border: 'none', borderRadius: 12, padding: '11px',
              fontSize: 13.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
              marginTop: 10, boxShadow: isMember ? '0 4px 16px rgba(16,185,129,0.35)' : '0 4px 16px rgba(249,115,22,0.35)',
            }}
          >
            ✓ Done & Return to Programs
          </button>
        </div>

        {/* Fullscreen High-Contrast Camera Scanner Modal */}
        {enlargeQr && (
          <div
            onClick={() => setEnlargeQr(false)}
            style={{
              position: 'fixed', inset: 0,
              background: 'rgba(0,0,0,0.92)',
              zIndex: 100005,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: 16, backdropFilter: 'blur(16px)',
              animation: 'modalIn .2s ease-out',
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{
                background: 'linear-gradient(180deg, #0f172a 0%, #020817 100%)',
                border: '1.5px solid rgba(59,130,246,0.5)',
                borderRadius: 24,
                maxWidth: 420, width: '100%',
                padding: '24px 20px',
                textAlign: 'center',
                boxShadow: '0 30px 90px rgba(0,0,0,0.9), 0 0 45px rgba(59,130,246,0.25)',
                position: 'relative',
              }}
            >
              {/* Header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 18 }}>📱</span>
                  <span style={{ fontSize: 11.5, fontWeight: 900, color: '#93c5fd', letterSpacing: '0.8px', textTransform: 'uppercase' }}>
                    Camera Scan Mode
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEnlargeQr(false)}
                  style={{
                    background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '50%', width: 28, height: 28, color: '#fff', fontSize: 12,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  ✕
                </button>
              </div>

              <div style={{ fontSize: 17, fontWeight: 900, color: '#fff', marginBottom: 4 }}>
                Point Smartphone Camera
              </div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginBottom: 16, lineHeight: 1.4 }}>
                Hold your phone camera (iOS / Android / Google Lens) 4–8 inches away from screen.
              </div>

              {/* Massive High-Contrast QR Code Card */}
              <div style={{
                position: 'relative',
                display: 'inline-block',
                background: '#ffffff',
                padding: 16,
                borderRadius: 20,
                boxShadow: '0 12px 40px rgba(0,0,0,0.7)',
                margin: '0 auto',
              }}>
                <DynamicQRCode size={240} value={scanQrUrl} />
              </div>

              <div style={{
                fontFamily: 'monospace', fontSize: 13.5, fontWeight: 900,
                color: '#93c5fd', letterSpacing: '1px', marginTop: 14,
              }}>
                {refCode}
              </div>

              {/* Action Buttons in Scanner Mode */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 16 }}>
                <button
                  type="button"
                  onClick={copyLink}
                  style={{
                    background: copiedLink ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.08)',
                    border: `1px solid ${copiedLink ? 'rgba(16,185,129,0.5)' : 'rgba(255,255,255,0.15)'}`,
                    color: copiedLink ? '#34d399' : '#fff',
                    borderRadius: 10, padding: '10px', fontSize: 12, fontWeight: 800,
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  {copiedLink ? '✓ Copied!' : '📋 Copy Link'}
                </button>
                <button
                  type="button"
                  onClick={downloadQr}
                  style={{
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: '#fff', borderRadius: 10, padding: '10px', fontSize: 12, fontWeight: 800,
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  📥 Download PNG
                </button>
              </div>

              <a
                href={localVerifyUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'block', marginTop: 10,
                  background: 'linear-gradient(90deg, #2563eb, #3b82f6)',
                  color: '#fff', borderRadius: 10, padding: '11px', fontSize: 13, fontWeight: 800,
                  textDecoration: 'none',
                }}
              >
                🔍 Open Pass Verification Directly →
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   CANCEL CONFIRMATION MODAL — replaces browser window.confirm
═══════════════════════════════════════════════════════════ */
function CancelConfirmModal({ title, subtitle, onConfirm, onCancel, confirming }) {
  return (
    <div onClick={onCancel} style={{
      position:'fixed', inset:0, background:'rgba(0,0,0,0.72)', zIndex:9500,
      display:'flex', alignItems:'center', justifyContent:'center', padding:20,
      backdropFilter:'blur(4px)',
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:'linear-gradient(180deg,#0f172a,#020817)',
        border:'1px solid rgba(225,29,72,0.3)', borderRadius:22,
        maxWidth:'min(400px,calc(100vw - 32px))', width:'100%', padding:'32px 28px',
        boxShadow:'0 32px 80px rgba(0,0,0,0.8)', textAlign:'center',
      }}>
        <div style={{ fontSize:44, marginBottom:14 }}>⚠️</div>
        <div style={{ color:'#fff', fontWeight:900, fontSize:18, marginBottom:8 }}>{title}</div>
        <p style={{ color:'rgba(255,255,255,0.55)', fontSize:14, lineHeight:1.7, marginBottom:26 }}>{subtitle}</p>
        <div style={{ display:'flex', gap:10 }}>
          <button onClick={onCancel} style={{
            flex:1, background:'rgba(255,255,255,0.07)', color:'rgba(255,255,255,0.7)',
            border:'1px solid rgba(255,255,255,0.12)', borderRadius:12,
            padding:'13px', fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:'inherit',
          }}
          onMouseEnter={e=>e.currentTarget.style.background='rgba(255,255,255,0.13)'}
          onMouseLeave={e=>e.currentTarget.style.background='rgba(255,255,255,0.07)'}
          >Keep It</button>
          <button onClick={onConfirm} disabled={confirming} style={{
            flex:1, background: confirming?'#475569':'linear-gradient(90deg,#e11d48,#be123c)',
            color:'#fff', border:'none', borderRadius:12, padding:'13px',
            fontSize:14, fontWeight:800, cursor: confirming?'not-allowed':'pointer',
            fontFamily:'inherit', boxShadow: confirming?'none':'0 4px 16px rgba(225,29,72,0.4)',
          }}>{confirming ? '⏳ Cancelling…' : 'Yes, Cancel'}</button>
        </div>
      </div>
    </div>
  );
}

// Event dates are stored either as ISO dates (2026-12-12) or as text ("Sep 28, 2026", "Sep 18–20, 2026",
// "Sep 30 – Oct 2, 2026"). eventDays() turns both into { start, end } as YYYY-MM-DD so they compare correctly.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const eventDays = (raw) => {
  if (!raw) return null;
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) { const d = `${iso[1]}-${iso[2]}-${iso[3]}`; return { start: d, end: d }; }
  const t = s.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:\s*[–—-]\s*(?:([A-Za-z]{3,})\.?\s+)?(\d{1,2}))?,?\s+(\d{4})/);
  if (t) {
    const m1 = MONTHS[t[1].slice(0, 3).toLowerCase()];
    const m2 = t[3] ? MONTHS[t[3].slice(0, 3).toLowerCase()] : m1;
    if (m1 && m2) return { start: ymd(t[5], m1, t[2]), end: ymd(t[5], m2, t[4] || t[2]) };
  }
  return null;
};

/* ═══════════════════════════════════════════════════════════
   CARD COMPONENTS (must be outside any map/render loop)
═══════════════════════════════════════════════════════════ */
function EvCard({ ev, idx, registered, onRegister, onViewTicket, onCancel, cancelling, user }) {
  const [hov, setHov] = useState(false);
  const pct  = ev.total > 0 ? Math.min(100, Math.round((ev.enrolled / ev.total) * 100)) : 0;
  const full = ev.total > 0 && ev.enrolled >= ev.total;
  const todayPH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const evDays = eventDays(ev.date);
  const dlDays = eventDays(ev.registration_deadline);
  const closed = Boolean((evDays && evDays.end < todayPH) || (dlDays && dlDays.end < todayPH));
  const theme = EV_THEMES[ev?.category] || EV_THEMES.Summit;
  const isMember = user?.role === 'MEMBER' || user?.role === 'ADMIN';

  return (
    <div onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        borderRadius: 18, overflow: 'hidden',
        background: 'rgba(15, 23, 42, 0.88)',
        backdropFilter: 'blur(16px)',
        border: `1px solid ${hov ? 'rgba(249,115,22,0.45)' : 'rgba(255,255,255,0.08)'}`,
        boxShadow: hov ? '0 16px 44px rgba(0,0,0,0.45), 0 0 20px rgba(249,115,22,0.12)' : '0 8px 30px rgba(0,0,0,0.35)',
        transform: hov ? 'translateY(-4px)' : 'none',
        transition: 'all .24s cubic-bezier(.34,1.56,.64,1)',
        animation: `cardIn .35s ease ${idx * 0.05}s both`,
        display: 'flex', flexDirection: 'column',
      }}>
      {/* Header with ambient glow accent line */}
      <div style={{
        background: theme.bg,
        borderTop: `3px solid ${theme.accent}`,
        padding: '16px 18px 14px',
        position: 'relative', overflow: 'hidden',
      }}>
        <div style={{ position: 'absolute', right: -12, bottom: -14, fontSize: 64, opacity: 0.08 }}>
          {EV_ICONS[ev.category] || '📅'}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, alignItems: 'center', position: 'relative', zIndex: 1 }}>
          <span style={{
            background: theme.badgeBg, color: theme.badgeText,
            border: `1px solid ${theme.border}`,
            borderRadius: 6, padding: '3px 9px', fontSize: 10.5, fontWeight: 800,
            display: 'inline-flex', alignItems: 'center', gap: 4,
          }}>
            <span>{EV_ICONS[ev.category] || '📅'}</span> {ev.category}
          </span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {isMember ? (
              <span style={{
                background: 'rgba(16,185,129,0.2)', color: '#6ee7b7',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800,
                border: '1px solid rgba(16,185,129,0.4)', display: 'inline-flex', alignItems: 'center', gap: 3,
              }}>
                👑 VIP Member Pass
              </span>
            ) : (
              <span style={{
                background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.6)',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 700,
                border: '1px solid rgba(255,255,255,0.1)',
              }}>
                Public Pass
              </span>
            )}
            {registered && (
              <span style={{
                background: 'rgba(16,185,129,0.28)', color: '#34d399',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800,
                border: '1px solid rgba(16,185,129,0.4)',
              }}>
                ✓ Enrolled
              </span>
            )}
            {full && !registered && (
              <span style={{ background: 'rgba(225,29,72,0.28)', color: '#f87171', borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800 }}>
                Full
              </span>
            )}
          </div>
        </div>

        <div style={{ color: '#fff', fontSize: 15.5, fontWeight: 900, lineHeight: 1.32, marginBottom: 8, position: 'relative', zIndex: 1 }}>
          {ev.title}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, rowGap: 5, position: 'relative', zIndex: 1 }}>
          <span style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 4 }}>
            <span>📅</span> {ev.date}
          </span>
          <span style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 4 }}>
            <span>📍</span> {ev.venue}
          </span>
          {ev.start_time && (
            <span style={{ color: 'rgba(253,224,130,0.95)', fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>🕐</span> {ev.start_time}{ev.end_time ? ` – ${ev.end_time}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Body & Actions */}
      <div style={{ padding: '14px 18px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
              {closed ? '⚫ Registration closed' : full ? '🔴 No seats remaining' : pct > 80 ? '🟡 Filling up quickly' : '🟢 Open for registration'}
            </span>
            <span style={{ fontSize: 11.5, color: full ? '#f87171' : pct > 80 ? '#fcd34d' : '#6ee7b7', fontWeight: 700 }}>
              {ev.enrolled} / {ev.total} seats
            </span>
          </div>
          <div style={{ height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{
              height: '100%', width: `${pct}%`,
              background: full ? 'linear-gradient(90deg,#e11d48,#f97316)' : pct > 80 ? 'linear-gradient(90deg,#f59e0b,#f97316)' : 'linear-gradient(90deg,#059669,#10b981)',
              borderRadius: 3, transition: 'width .6s',
            }} />
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 5 }}>
            <span>🏛</span> <span>{ev.organizer}</span>
          </div>

          {registered ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={onViewTicket}
                style={{
                  flex: 1,
                  background: 'rgba(16,185,129,0.15)',
                  color: '#34d399',
                  border: '1px solid rgba(16,185,129,0.3)',
                  borderRadius: 10,
                  padding: '9px 12px',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  transition: 'all .15s',
                }}
                onMouseEnter={e => e.currentTarget.style.background='rgba(16,185,129,0.25)'}
                onMouseLeave={e => e.currentTarget.style.background='rgba(16,185,129,0.15)'}
              >
                <span>🎟️</span> View Digital Pass
              </button>
              <button
                onClick={onCancel}
                disabled={cancelling}
                title="Cancel registration"
                style={{
                  background: 'rgba(225,29,72,0.1)',
                  border: '1px solid rgba(225,29,72,0.25)',
                  borderRadius: 10,
                  padding: '9px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#f87171',
                  cursor: cancelling ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                  transition: 'all .15s',
                }}
                onMouseEnter={e => e.currentTarget.style.background='rgba(225,29,72,0.2)'}
                onMouseLeave={e => e.currentTarget.style.background='rgba(225,29,72,0.1)'}
              >
                {cancelling ? '…' : '✕ Cancel'}
              </button>
            </div>
          ) : (
            <button
              onClick={onRegister}
              disabled={full || closed}
              style={{
                width: '100%',
                background: (full || closed)
                  ? 'rgba(255,255,255,0.05)'
                  : isMember
                  ? 'linear-gradient(90deg,#059669,#10b981)'
                  : 'linear-gradient(90deg,#f97316,#ea580c)',
                color: (full || closed) ? 'rgba(255,255,255,0.3)' : '#fff',
                border: (full || closed) ? '1px solid rgba(255,255,255,0.08)' : 'none',
                borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 800,
                cursor: (full || closed) ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                boxShadow: (full || closed) ? 'none' : isMember ? '0 4px 14px rgba(16,185,129,0.35)' : '0 4px 14px rgba(249,115,22,0.35)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                transition: 'all .15s',
              }}
            >
              {closed ? 'Registration Closed' : full ? 'Fully Booked' : isMember ? '⚡ Fast RSVP (Member Pass)' : '🎟️ Register (Guest Pass)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TrCard({ t, idx, registered, onRegister, onViewTicket, onCancel, cancelling, user }) {
  const [hov, setHov] = useState(false);
  const pct  = t.total > 0 ? Math.min(100, Math.round((t.enrolled / t.total) * 100)) : 0;
  const full = t.total > 0 && t.enrolled >= t.total;
  const theme = TR_THEMES[t?.category] || TR_THEMES.Technology;
  const isMember = user?.role === 'MEMBER' || user?.role === 'ADMIN';

  return (
    <div onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        borderRadius: 18, overflow: 'hidden',
        background: 'rgba(15, 23, 42, 0.88)',
        backdropFilter: 'blur(16px)',
        border: `1px solid ${hov ? 'rgba(249,115,22,0.45)' : 'rgba(255,255,255,0.08)'}`,
        boxShadow: hov ? '0 16px 44px rgba(0,0,0,0.45), 0 0 20px rgba(249,115,22,0.12)' : '0 8px 30px rgba(0,0,0,0.35)',
        transform: hov ? 'translateY(-4px)' : 'none',
        transition: 'all .24s cubic-bezier(.34,1.56,.64,1)',
        animation: `cardIn .35s ease ${idx * 0.05}s both`,
        display: 'flex', flexDirection: 'column',
      }}>
      {/* Header with ambient glow accent line */}
      <div style={{
        background: theme.bg,
        borderTop: `3px solid ${theme.accent}`,
        padding: '16px 18px 14px',
        position: 'relative', overflow: 'hidden',
      }}>
        <div style={{ position: 'absolute', right: -12, bottom: -14, fontSize: 64, opacity: 0.08 }}>
          {TR_ICONS[t.category] || '🎓'}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, alignItems: 'center', position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'flex', gap: 5 }}>
            <span style={{
              background: theme.badgeBg, color: theme.badgeText,
              border: `1px solid ${theme.border}`,
              borderRadius: 6, padding: '3px 9px', fontSize: 10.5, fontWeight: 800,
              display: 'inline-flex', alignItems: 'center', gap: 4,
            }}>
              <span>{TR_ICONS[t.category] || '🎓'}</span> {t.category}
            </span>
            <span style={{
              background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.7)',
              borderRadius: 6, padding: '3px 8px', fontSize: 10.5, fontWeight: 700,
              border: '1px solid rgba(255,255,255,0.12)',
            }}>
              {t.level}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {isMember ? (
              <span style={{
                background: 'rgba(16,185,129,0.2)', color: '#6ee7b7',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800,
                border: '1px solid rgba(16,185,129,0.4)', display: 'inline-flex', alignItems: 'center', gap: 3,
              }}>
                👑 VIP Member Pass
              </span>
            ) : (
              <span style={{
                background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.6)',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 700,
                border: '1px solid rgba(255,255,255,0.1)',
              }}>
                Public Pass
              </span>
            )}
            {registered && (
              <span style={{
                background: 'rgba(16,185,129,0.28)', color: '#34d399',
                borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800,
                border: '1px solid rgba(16,185,129,0.4)',
              }}>
                ✓ Enrolled
              </span>
            )}
            {full && !registered && (
              <span style={{ background: 'rgba(225,29,72,0.28)', color: '#f87171', borderRadius: 6, padding: '2px 8px', fontSize: 10, fontWeight: 800 }}>
                Full
              </span>
            )}
          </div>
        </div>

        <div style={{ color: '#fff', fontSize: 15.5, fontWeight: 900, lineHeight: 1.32, marginBottom: 8, position: 'relative', zIndex: 1 }}>
          {t.title}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, rowGap: 5, position: 'relative', zIndex: 1 }}>
          <span style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 4 }}>
            <span>🏛</span> {t.org}
          </span>
          <span style={{ color: 'rgba(255,255,255,0.75)', fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 4 }}>
            <span>⏱</span> {t.duration}
          </span>
        </div>
      </div>

      {/* Body & Actions */}
      <div style={{ padding: '14px 18px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div style={{ marginBottom: 12 }}>
          {t.schedule && (
            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.45)', marginBottom: t.session_start_time ? 4 : 8 }}>
              📅 {t.schedule.split('|')[0].trim()}
            </div>
          )}
          {t.session_start_time && (
            <div style={{ fontSize: 11.5, color: 'rgba(253,224,130,0.95)', fontWeight: 700, marginBottom: 8 }}>
              🕐 {t.session_start_time}{t.session_end_time ? ` – ${t.session_end_time}` : ''}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.4)' }}>
              {full ? '🔴 Cohort full' : pct > 80 ? '🟡 Few slots remaining' : '🟢 Cohort registration open'}
            </span>
            <span style={{ fontSize: 11.5, color: full ? '#f87171' : pct > 80 ? '#fcd34d' : '#6ee7b7', fontWeight: 700 }}>
              {t.enrolled} / {t.total} enrolled
            </span>
          </div>
          <div style={{ height: 5, background: 'rgba(255,255,255,0.06)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{
              height: '100%', width: `${pct}%`,
              background: full ? 'linear-gradient(90deg,#e11d48,#f97316)' : pct > 80 ? 'linear-gradient(90deg,#f59e0b,#f97316)' : 'linear-gradient(90deg,#059669,#10b981)',
              borderRadius: 3, transition: 'width .6s',
            }} />
          </div>
        </div>

        <div>
          {registered ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={onViewTicket}
                style={{
                  flex: 1,
                  background: 'rgba(16,185,129,0.15)',
                  color: '#34d399',
                  border: '1px solid rgba(16,185,129,0.3)',
                  borderRadius: 10,
                  padding: '9px 12px',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  transition: 'all .15s',
                }}
                onMouseEnter={e => e.currentTarget.style.background='rgba(16,185,129,0.25)'}
                onMouseLeave={e => e.currentTarget.style.background='rgba(16,185,129,0.15)'}
              >
                <span>🎟️</span> View Training Pass
              </button>
              <button
                onClick={onCancel}
                disabled={cancelling}
                title="Cancel enrollment"
                style={{
                  background: 'rgba(225,29,72,0.1)',
                  border: '1px solid rgba(225,29,72,0.25)',
                  borderRadius: 10,
                  padding: '9px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#f87171',
                  cursor: cancelling ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                  transition: 'all .15s',
                }}
                onMouseEnter={e => e.currentTarget.style.background='rgba(225,29,72,0.2)'}
                onMouseLeave={e => e.currentTarget.style.background='rgba(225,29,72,0.1)'}
              >
                {cancelling ? '…' : '✕ Cancel'}
              </button>
            </div>
          ) : (
            <button
              onClick={onRegister}
              disabled={full}
              style={{
                width: '100%',
                background: full
                  ? 'rgba(255,255,255,0.05)'
                  : isMember
                  ? 'linear-gradient(90deg,#059669,#10b981)'
                  : 'linear-gradient(90deg,#f97316,#ea580c)',
                color: full ? 'rgba(255,255,255,0.3)' : '#fff',
                border: full ? '1px solid rgba(255,255,255,0.08)' : 'none',
                borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 800,
                cursor: full ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit',
                boxShadow: full ? 'none' : isMember ? '0 4px 14px rgba(16,185,129,0.35)' : '0 4px 14px rgba(249,115,22,0.35)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                transition: 'all .15s',
              }}
            >
              {full ? 'Fully Booked' : isMember ? '⚡ Fast Enroll (Member Pass)' : '🎓 Enroll (Guest Pass)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   EVENTS TAB
═══════════════════════════════════════════════════════════ */
const EV_FILTERS = ['All','Summit','Workshop','Seminar','Funding'];

function EventsTab({ user }) {
  const [active, setActive]       = useState('All');
  const [search, setSearch]       = useState('');
  const [events, setEvents]       = useState([]);
  const [loading, setLoading]     = useState(true);
  const [lastUpdated, setLastUp]  = useState(null);
  const [myRegs, setMyRegs]       = useState({});
  const [cancellingId, setCancellingId] = useState(null);
  const [cancelConfirm, setCancelConfirm] = useState(null); // event to cancel
  const [detail, setDetail]       = useState(null);
  const [formModal, setFormModal] = useState(null);
  const [conflict, setConflict]   = useState(null);
  const [ticketModal, setTicketModal] = useState(null);
  const [errModal, setErrModal]   = useState('');
  const [submitting, setSub]      = useState(false);
  const [fname, setFname]         = useState('');
  const [phone, setPhone]         = useState('');
  const [email, setEmail]         = useState('');
  const [institution, setInst]    = useState('');
  const [position, setPosition]   = useState('');
  const [fnameErr, setFnameErr]   = useState(false);
  const navigate = useNavigate();

  function viewTicket(ev) {
    const refCode = `DSG-2026-EVT-${String(ev.id).padStart(4, '0')}-${(user?.name || 'GST').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}`;
    setTicketModal({
      item: ev,
      isTraining: false,
      role: user?.role || 'GUEST',
      name: user?.name || fname || 'Guest Attendee',
      email: user?.email || email || '',
      institution: user?.institution || institution || '',
      position: user?.campus || position || '',
      refCode,
    });
  }

  const loadEvents = useCallback((showSpinner = false) => {
    if (showSpinner) setLoading(true);
    api.events.list({ limit: 1000 })
      .then(r => { setEvents(Array.isArray(r) ? r : (r?.data || [])); setLastUp(new Date()); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // Initial load
  useEffect(() => { loadEvents(true); }, [loadEvents]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const id = setInterval(() => loadEvents(false), 30000);
    return () => clearInterval(id);
  }, [loadEvents]);

  // Refresh when user comes back to the tab
  useEffect(() => {
    function onVisible() { if (!document.hidden) loadEvents(false); }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadEvents]);

  useEffect(() => {
    if (!user) return;
    api.auth.myRegistrations()
      .then(regs => {
        const m = {};
        regs.forEach(r => { m[+r.event_id] = { attended: r.attended }; });
        setMyRegs(m);
      })
      .catch(() => {});
  }, [user]);

  const filteredEvents = events.filter(ev =>
    (active === 'All' || ev.category === active) &&
    (!search.trim() || ev.title.toLowerCase().includes(search.trim().toLowerCase()) || ev.venue?.toLowerCase().includes(search.trim().toLowerCase()))
  );

  // Conflict IDs: registered events whose date ranges overlap each other
  const registeredEvItems = events.filter(ev => myRegs[ev.id]).map(ev => {
    const r = parseRange(ev.date);
    return { ...ev, startDate: r?.start||null, endDate: r?.end||null };
  });
  const conflictIds = new Set();
  for (let i = 0; i < registeredEvItems.length; i++) {
    for (let j = i+1; j < registeredEvItems.length; j++) {
      const a = registeredEvItems[i], b = registeredEvItems[j];
      if (!a.startDate || !b.startDate) continue;
      const aE = a.endDate||a.startDate, bE = b.endDate||b.startDate;
      if (a.startDate <= bE && b.startDate <= aE) { conflictIds.add(a.id); conflictIds.add(b.id); }
    }
  }

  // Check ALL conflicts before opening form
  function openForm(ev) {
    if (!user) { setErrModal('login'); return; }
    const range = parseRange(ev.date);
    if (range) {
      const allConflicts = Object.keys(myRegs)
        .map(id => events.find(e => e.id === +id))
        .filter(other => {
          if (!other || other.id === ev.id) return false;
          const oRange = parseRange(other.date);
          return oRange && range.start <= oRange.end && oRange.start <= range.end;
        });
      if (allConflicts.length > 0) {
        setConflict({ event: ev, conflictsWith: allConflicts });
        return;
      }
    }
    prefill(ev);
  }

  function prefill(ev) {
    setFname(user?.name || '');
    setEmail(user?.email || '');
    setPhone(user?.phone || '');
    setInst(user?.institution || '');
    setPosition(user?.campus || '');
    setFnameErr(false); setFormModal(ev); setConflict(null); setDetail(null);
  }

  async function cancelReg(ev) {
    setCancelConfirm(ev); // show custom modal instead of window.confirm
  }

  async function doCancelReg() {
    const ev = cancelConfirm;
    if (!ev) return;
    setCancelConfirm(null);
    setCancellingId(ev.id);
    try {
      await api.events.unregister(ev.id);
      setMyRegs(p => { const n = { ...p }; delete n[ev.id]; return n; });
      setEvents(p => p.map(e => e.id === ev.id ? { ...e, enrolled: Math.max(0, e.enrolled - 1) } : e));
    } catch (err) {
      setErrModal(err.message || 'Failed to cancel registration');
    } finally {
      setCancellingId(null);
    }
  }

  async function submit() {
    if (!fname.trim()) { setFnameErr(true); return; }
    setSub(true);
    try {
      const res = await api.events.register(formModal.id, {
        name: fname,
        email: email || user?.email || '',
        phone,
        institution,
        position,
      });
      const updated = { ...formModal, enrolled: res.enrolled ?? formModal.enrolled + 1 };
      setEvents(p => p.map(e => e.id === formModal.id ? updated : e));
      setMyRegs(p => ({ ...p, [formModal.id]: { attended: false } }));
      const refCode = `DSG-2026-EVT-${String(updated.id).padStart(4, '0')}-${(fname || user?.name || 'GST').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}`;
      try {
        addNotification(user?.id || user?.email, {
          title: '🎟️ Event Registration Confirmed',
          msg: `You have successfully registered for "${updated.title}". Check-in pass ref: ${refCode}.`,
          category: 'Event',
          path: `/verify-pass?ref=${refCode}&title=${encodeURIComponent(updated.title)}&name=${encodeURIComponent(fname)}&type=event`,
        });
      } catch (_) {}
      setFormModal(null);
      setTicketModal({
        item: updated,
        isTraining: false,
        name: fname,
        email: email || user?.email || '',
        phone,
        institution,
        position,
        role: user?.role || 'GUEST',
        refCode,
      });
    } catch (err) {
      const msg = err.message || '';
      setFormModal(null);
      setErrModal(msg.toLowerCase().includes('already') ? 'already' : msg || 'Registration failed');
    } finally { setSub(false); }
  }

  const grad = ev => EV_GRADS[ev?.category] || EV_GRADS.Summit;

  return (
    <>
      <ErrModal err={errModal} onClose={() => setErrModal('')} />

      {/* Cancel registration confirmation */}
      {cancelConfirm && (
        <CancelConfirmModal
          title="Cancel Registration?"
          subtitle={`Are you sure you want to cancel your registration for "${cancelConfirm.title}"? Your slot will be released to other attendees.`}
          confirming={!!cancellingId}
          onConfirm={doCancelReg}
          onCancel={() => setCancelConfirm(null)}
        />
      )}

      {/* Conflict warning — shows ALL conflicting events */}
      {conflict && (
        <div onClick={() => setConflict(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.78)', zIndex:9300, display:'flex', alignItems:'center', justifyContent:'center', padding:20, backdropFilter:'blur(4px)', overflowY:'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'linear-gradient(180deg,#0f1832,#080e1e)', border:'1px solid rgba(245,158,11,0.35)', borderRadius:24, maxWidth:'min(480px,calc(100vw - 32px))', width:'100%', overflow:'hidden', animation:'modalIn .22s ease', boxShadow:'0 32px 80px rgba(0,0,0,0.8)', margin:'auto' }}>
            {/* Header */}
            <div style={{ background:'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(249,115,22,0.12))', padding:'22px 24px 18px', textAlign:'center', borderBottom:'1px solid rgba(245,158,11,0.2)' }}>
              <div style={{ fontSize:44, marginBottom:8 }}>⚠️</div>
              <div style={{ color:'#fbbf24', fontWeight:900, fontSize:19, letterSpacing:'-0.3px' }}>Scheduling Conflict Detected</div>
              <p style={{ color:'rgba(255,255,255,0.5)', fontSize:13, marginTop:5, lineHeight:1.5 }}>
                {conflict.conflictsWith.length === 1
                  ? 'You already have an event registered on the same dates.'
                  : `You have ${conflict.conflictsWith.length} registered events that overlap these dates.`}
              </p>
            </div>
            <div style={{ padding:'20px 24px', maxHeight:'65vh', overflowY:'auto' }}>
              {/* All conflicting registered events */}
              <div style={{ marginBottom:10 }}>
                <div style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:'.5px', marginBottom:8 }}>
                  Already registered ({conflict.conflictsWith.length})
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  {conflict.conflictsWith.map((ev, i) => (
                    <div key={ev.id} style={{ background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)', borderRadius:12, padding:'12px 14px', display:'flex', gap:12, alignItems:'flex-start' }}>
                      <span style={{ fontSize:18, flexShrink:0, marginTop:1 }}>📅</span>
                      <div style={{ flex:1 }}>
                        <div style={{ color:'#fff', fontWeight:800, fontSize:13.5, marginBottom:2 }}>{ev.title}</div>
                        <div style={{ color:'rgba(255,255,255,0.55)', fontSize:12 }}>{ev.date}</div>
                        {ev.start_time && <div style={{ color:'rgba(239,68,68,0.85)', fontSize:12, fontWeight:700, marginTop:2 }}>🕐 {ev.start_time}{ev.end_time ? ` – ${ev.end_time}` : ''}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* Arrow */}
              <div style={{ textAlign:'center', color:'rgba(245,158,11,0.7)', fontSize:20, margin:'8px 0' }}>⬇</div>
              {/* New event trying to register */}
              <div style={{ marginBottom:20 }}>
                <div style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:'.5px', marginBottom:8 }}>You're trying to register</div>
                <div style={{ background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.3)', borderRadius:12, padding:'12px 14px', display:'flex', gap:12, alignItems:'flex-start' }}>
                  <span style={{ fontSize:18, flexShrink:0, marginTop:1 }}>🆕</span>
                  <div>
                    <div style={{ color:'#fff', fontWeight:800, fontSize:13.5, marginBottom:2 }}>{conflict.event.title}</div>
                    <div style={{ color:'rgba(255,255,255,0.55)', fontSize:12 }}>{conflict.event.date}</div>
                    {conflict.event.start_time && <div style={{ color:'rgba(245,158,11,0.85)', fontSize:12, fontWeight:700, marginTop:2 }}>🕐 {conflict.event.start_time}{conflict.event.end_time ? ` – ${conflict.event.end_time}` : ''}</div>}
                  </div>
                </div>
              </div>
              <div style={{ display:'flex', gap:10 }}>
                <button onClick={() => setConflict(null)} style={{ flex:1, background:'rgba(255,255,255,0.07)', color:'rgba(255,255,255,0.7)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:13, padding:'13px', fontSize:13.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit', transition:'all .15s' }}
                  onMouseEnter={e=>e.currentTarget.style.background='rgba(255,255,255,0.12)'}
                  onMouseLeave={e=>e.currentTarget.style.background='rgba(255,255,255,0.07)'}
                >Go Back</button>
                <button onClick={() => prefill(conflict.event)} style={{ flex:1, background:'linear-gradient(90deg,#f59e0b,#f97316)', color:'#fff', border:'none', borderRadius:13, padding:'13px', fontSize:13.5, fontWeight:800, cursor:'pointer', fontFamily:'inherit', boxShadow:'0 4px 14px rgba(249,115,22,0.35)', transition:'all .15s' }}
                  onMouseEnter={e=>{e.currentTarget.style.opacity='.85'; e.currentTarget.style.transform='translateY(-1px)';}}
                  onMouseLeave={e=>{e.currentTarget.style.opacity='1'; e.currentTarget.style.transform='none';}}
                >Register Anyway →</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail panel overlay */}
      {detail && !formModal && (
        <div onClick={() => setDetail(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:9100, display:'flex', alignItems:'flex-start', justifyContent:'flex-end', padding:20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#0f172a', border:'1px solid rgba(255,255,255,0.12)', borderRadius:20, width:360, maxHeight:'80vh', overflow:'auto', animation:'panelIn .22s ease' }}>
            <div style={{ background: grad(detail), padding:'24px 22px 18px', position:'relative' }}>
              <button onClick={() => setDetail(null)} style={{ position:'absolute', top:12, right:12, background:'rgba(0,0,0,0.70)', border:'2px solid rgba(255,255,255,0.5)', borderRadius:'50%', width:36, height:36, color:'#fff', fontSize:16, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', backdropFilter:'blur(10px)', boxShadow:'0 2px 8px rgba(0,0,0,0.4)' }}>✕</button>
              <div style={{ color:'rgba(255,255,255,0.65)', fontSize:10.5, fontWeight:700, letterSpacing:1, marginBottom:4 }}>{detail.category}</div>
              <div style={{ color:'#fff', fontSize:17, fontWeight:900, lineHeight:1.35 }}>{detail.title}</div>
            </div>
            <div style={{ padding:'16px 20px' }}>
              {[
                { i:'📅', l:'Date',      v: detail.date },
                { i:'📍', l:'Venue',     v: detail.venue },
                { i:'🏛', l:'Organizer', v: detail.organizer },
                { i:'👥', l:'Seats',     v: `${detail.enrolled}/${detail.total} enrolled` },
              ].map(r => r.v && (
                <div key={r.l} style={{ display:'flex', gap:10, marginBottom:10 }}>
                  <span style={{ fontSize:15, flexShrink:0 }}>{r.i}</span>
                  <div>
                    <div style={{ fontSize:10, color:'rgba(255,255,255,0.3)', fontWeight:700, letterSpacing:'.5px', textTransform:'uppercase' }}>{r.l}</div>
                    <div style={{ fontSize:13, color:'#fff', fontWeight:600 }}>{r.v}</div>
                  </div>
                </div>
              ))}
              {conflictIds.has(detail.id) && (
                <div style={{ background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.35)', borderRadius:10, padding:'10px 12px', marginBottom:12 }}>
                  <div style={{ color:'#fbbf24', fontWeight:700, fontSize:12.5 }}>⚠️ Scheduling conflict detected</div>
                  <div style={{ color:'rgba(255,255,255,0.5)', fontSize:11.5, marginTop:3 }}>This event overlaps with another event you registered for.</div>
                </div>
              )}
              {detail.description && (
                <p style={{ color:'rgba(255,255,255,0.5)', fontSize:12.5, lineHeight:1.65, marginBottom:14 }}>{detail.description}</p>
              )}
              {myRegs[detail.id]
                ? <div style={{ background:'rgba(16,185,129,0.12)', border:'1px solid rgba(16,185,129,0.3)', borderRadius:12, padding:'12px 14px', textAlign:'center', color:'#34d399', fontWeight:700 }}>✓ You are registered</div>
                : detail.enrolled >= detail.total
                  ? <div style={{ background:'rgba(225,29,72,0.1)', border:'1px solid rgba(225,29,72,0.3)', borderRadius:12, padding:'12px 14px', textAlign:'center', color:'#f87171', fontWeight:700 }}>This event is fully booked</div>
                  : <button onClick={() => openForm(detail)} style={{ width:'100%', background: grad(detail), color:'#fff', border:'none', borderRadius:12, padding:'12px', fontSize:14, fontWeight:800, cursor:'pointer', fontFamily:'inherit', boxShadow:'0 4px 16px rgba(0,0,0,0.3)' }}>
                      Register for this event →
                    </button>
              }
            </div>
          </div>
        </div>
      )}

      {/* Registration form */}
      {formModal && (
        <div onClick={() => !submitting && setFormModal(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', zIndex:999999, display:'flex', alignItems:'center', justifyContent:'center', padding:'72px 20px 36px', overflowY:'auto', backdropFilter:'blur(10px)' }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'linear-gradient(180deg,#0f172a,#020817)', borderRadius:22, maxWidth:'min(480px,calc(100vw - 32px))', width:'100%', position:'relative', border:'1px solid rgba(255,255,255,0.1)', maxHeight:'calc(100vh - 90px)', margin:'auto' }}>
            <div style={{ background: grad(formModal), padding:'22px 24px 18px', position:'relative' }}>
              <button onClick={() => setFormModal(null)} style={{ position:'absolute', top:14, right:14, background:'rgba(0,0,0,0.70)', border:'2px solid rgba(255,255,255,0.5)', borderRadius:'50%', width:36, height:36, color:'#fff', fontSize:16, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', backdropFilter:'blur(10px)', boxShadow:'0 2px 8px rgba(0,0,0,0.4)' }}>✕</button>
              <div style={{ color:'rgba(255,255,255,0.65)', fontSize:10.5, fontWeight:700, letterSpacing:1, marginBottom:4 }}>EVENT REGISTRATION</div>
              <div style={{ color:'#fff', fontSize:17, fontWeight:900 }}>{formModal.title}</div>
              <div style={{ display:'flex', gap:14, marginTop:8, flexWrap:'wrap' }}>
                <span style={{ color:'rgba(255,255,255,0.8)', fontSize:12 }}>📅 {formModal.date}</span>
                <span style={{ color:'rgba(255,255,255,0.8)', fontSize:12 }}>📍 {formModal.venue}</span>
              </div>
              <div style={{ marginTop:8, background:'rgba(255,255,255,0.15)', borderRadius:8, padding:'4px 12px', display:'inline-flex', gap:6 }}>
                <span style={{ color:'rgba(255,255,255,0.65)', fontSize:11 }}>Slots left:</span>
                <span style={{ color:'#fff', fontWeight:800, fontSize:12 }}>{formModal.total - formModal.enrolled}</span>
              </div>
            </div>
            <div style={{ padding:'18px 24px 22px', display:'flex', flexDirection:'column', gap:12 }}>
              {/* 2-column grid for compact layout */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                {/* Full Name */}
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:10.5, fontWeight:700, color: fnameErr?'#f87171':'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Full Name <span style={{ color:'#e11d48' }}>*</span>
                  </label>
                  <input className="prog-input" value={fname} placeholder="Your full name"
                    onChange={e => { setFname(e.target.value); if (e.target.value.trim()) setFnameErr(false); }}
                    style={fnameErr ? { borderColor:'#e11d48' } : {}} />
                  {fnameErr && <div style={{ color:'#f87171', fontSize:12, marginTop:4 }}>⚠ Full name is required.</div>}
                </div>
                {/* Email */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Email Address <span style={{ color:'rgba(255,255,255,0.25)', fontSize:10, fontWeight:400 }}>(for confirmation)</span>
                  </label>
                  <input className="prog-input" type="email" value={email} placeholder="your@email.com"
                    onChange={e => setEmail(e.target.value)} />
                </div>
                {/* Phone */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Phone Number
                  </label>
                  <input className="prog-input" value={phone} placeholder="e.g. 09XX-XXX-XXXX"
                    onChange={e => setPhone(e.target.value)} />
                </div>
                {/* Institution */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Institution / Organization
                  </label>
                  <input className="prog-input" value={institution} placeholder="Your institution"
                    onChange={e => setInst(e.target.value)} />
                </div>
                {/* Position */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Position / Designation
                  </label>
                  <input className="prog-input" value={position} placeholder="e.g. Faculty, Researcher"
                    onChange={e => setPosition(e.target.value)} />
                </div>
              </div>

              {/* VIP Member Privileges vs Guest Comparison Banner */}
              {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? (
                <div style={{
                  background: 'linear-gradient(135deg, rgba(16,185,129,0.14) 0%, rgba(245,158,11,0.12) 100%)',
                  border: '1.5px solid rgba(16,185,129,0.38)',
                  borderRadius: 14, padding: '12px 16px',
                  boxShadow: '0 4px 20px rgba(16,185,129,0.12)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14 }}>👑</span>
                      <span style={{ fontSize: 12, fontWeight: 900, color: '#34d399', letterSpacing: '0.4px', textTransform: 'uppercase' }}>
                        VIP Consortium Member Perks
                      </span>
                    </div>
                    <span style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.25)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.4)', padding: '2px 8px', borderRadius: 6, fontWeight: 800 }}>
                      100% Free Pass
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11, color: 'rgba(255,255,255,0.82)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>⚡</span><span>Instant Priority Slot</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>🎖️</span><span>Free Certificate</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>📂</span><span>Workshop Materials</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>✓</span><span>Fast-Track Pass</span></div>
                  </div>
                </div>
              ) : (
                <div style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.09)',
                  borderRadius: 14, padding: '12px 16px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14 }}>👤</span>
                      <span style={{ fontSize: 12, fontWeight: 800, color: 'rgba(255,255,255,0.75)' }}>
                        Standard Guest Registration
                      </span>
                    </div>
                    <span style={{ fontSize: 10, background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                      Public Pass
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>
                    Want instant priority seats, free certificates & workshop slides? <a href="/membership" target="_blank" rel="noreferrer" style={{ color: '#fb923c', fontWeight: 800, textDecoration: 'underline' }}>Apply for DASIG Membership →</a>
                  </div>
                </div>
              )}

              <div style={{ display:'flex', gap:10, marginTop:4 }}>
                <button onClick={() => setFormModal(null)} style={{ flex:1, background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.55)', border:'1px solid rgba(255,255,255,0.1)', borderRadius:12, padding:'12px', fontSize:13.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Cancel</button>
                <button
                  onClick={submit}
                  disabled={submitting}
                  style={{
                    flex: 2,
                    background: submitting
                      ? '#475569'
                      : user?.role === 'MEMBER' || user?.role === 'ADMIN'
                      ? 'linear-gradient(90deg, #059669, #10b981)'
                      : 'linear-gradient(90deg, #f97316, #e11d48)',
                    color: '#fff', border: 'none', borderRadius: 12, padding: '12px',
                    fontSize: 14, fontWeight: 800, cursor: submitting ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit',
                    boxShadow: submitting ? 'none' : user?.role === 'MEMBER' ? '0 4px 16px rgba(16,185,129,0.4)' : '0 4px 16px rgba(249,115,22,0.4)',
                  }}
                >
                  {submitting
                    ? '⏳ Submitting…'
                    : user?.role === 'MEMBER' || user?.role === 'ADMIN'
                    ? '⚡ Confirm VIP Member Registration'
                    : '✅ Confirm Guest Registration'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Digital Admission Pass / Boarding Pass */}
      {ticketModal && (
        <DigitalTicketModal passData={ticketModal} onClose={() => setTicketModal(null)} />
      )}

      {/* Search + Filter toolbar */}
      <div style={{
        background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.09)',
        borderRadius:18, padding:'14px 16px', marginBottom:22, backdropFilter:'blur(10px)',
        display:'flex', flexDirection:'column', gap:12,
      }}>
        {/* Search row */}
        <div style={{ position:'relative' }}>
          <span style={{ position:'absolute', left:14, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.3)', fontSize:15, pointerEvents:'none' }}>⌕</span>
          <input
            className="prog-input"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search events by title or venue…"
            style={{ paddingLeft:40, background:'rgba(255,255,255,0.05)', border:'1.5px solid rgba(255,255,255,0.1)', borderRadius:12, fontSize:13.5 }}
          />
          {search && (
            <button onClick={() => setSearch('')} style={{ position:'absolute', right:12, top:'50%', transform:'translateY(-50%)', background:'rgba(255,255,255,0.12)', border:'none', borderRadius:'50%', width:22, height:22, color:'rgba(255,255,255,0.7)', cursor:'pointer', fontSize:12, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'inherit' }}>✕</button>
          )}
        </div>
        {/* Filter + refresh row */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:8 }}>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            {EV_FILTERS.map(f => {
              const isActive = active === f;
              return (
                <button key={f} onClick={() => setActive(f)} style={{
                  background: isActive ? 'linear-gradient(90deg,#f97316,#e11d48)' : 'rgba(255,255,255,0.07)',
                  color: isActive ? '#fff' : 'rgba(255,255,255,0.55)',
                  border: isActive ? 'none' : '1px solid rgba(255,255,255,0.1)',
                  borderRadius:20, padding:'6px 16px', fontSize:12.5, fontWeight:700,
                  cursor:'pointer', fontFamily:'inherit', transition:'all .15s',
                  boxShadow: isActive ? '0 3px 12px rgba(249,115,22,0.35)' : 'none',
                  transform: isActive ? 'scale(1.04)' : 'scale(1)',
                }}>{f}</button>
              );
            })}
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            {lastUpdated && <span style={{ fontSize:11, color:'rgba(255,255,255,0.25)', fontWeight:500 }}>Updated {lastUpdated.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</span>}
            <button onClick={() => loadEvents(true)} disabled={loading} style={{
              background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)',
              borderRadius:9, padding:'6px 13px', color:'rgba(255,255,255,0.6)',
              fontSize:12, fontWeight:700, cursor: loading ? 'default' : 'pointer',
              fontFamily:'inherit', display:'flex', alignItems:'center', gap:5, transition:'all .14s',
            }}
            onMouseEnter={e => { if (!loading) { e.currentTarget.style.background='rgba(255,255,255,0.13)'; e.currentTarget.style.color='#fff'; }}}
            onMouseLeave={e => { e.currentTarget.style.background='rgba(255,255,255,0.07)'; e.currentTarget.style.color='rgba(255,255,255,0.6)'; }}>
              <span style={{ display:'inline-block', animation: loading ? 'spin .7s linear infinite' : 'none' }}>↻</span>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {/* Event cards grid with Register buttons */}
      {!loading && filteredEvents.length > 0 && (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(min(100%, 290px),1fr))', gap:18 }}>
          {filteredEvents.map((ev, i) => (
            <EvCard
              key={ev.id}
              ev={ev}
              idx={i}
              registered={!!myRegs[ev.id]}
              onRegister={() => openForm(ev)}
              onViewTicket={() => viewTicket(ev)}
              onCancel={() => cancelReg(ev)}
              cancelling={cancellingId === ev.id}
              user={user}
            />
          ))}
        </div>
      )}
      {!loading && search && (
        <div style={{ marginBottom:14, display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:12.5, color:'rgba(255,255,255,0.35)', fontWeight:600 }}>
            {filteredEvents.length > 0
              ? `${filteredEvents.length} result${filteredEvents.length > 1 ? 's' : ''} for "${search}"`
              : `No results for "${search}"`}
          </span>
          {filteredEvents.length > 0 && <div style={{ flex:1, height:1, background:'rgba(255,255,255,0.06)' }} />}
        </div>
      )}
      {!loading && filteredEvents.length === 0 && (
        <div style={{ textAlign:'center', padding:'60px 0' }}>
          <div style={{ fontSize:42, marginBottom:14 }}>🔍</div>
          <div style={{ color:'rgba(255,255,255,0.55)', fontSize:16, fontWeight:800, marginBottom:8 }}>
            No events found
          </div>
          <div style={{ color:'rgba(255,255,255,0.3)', fontSize:13, marginBottom:20 }}>
            {search ? `No events match "${search}"` : 'No events available in this category.'}
          </div>
          {search && <button onClick={() => setSearch('')} style={{ background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:10, padding:'9px 22px', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Clear Search</button>}
        </div>
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════
   TRAINING TAB
═══════════════════════════════════════════════════════════ */
const TR_CATS = ['All','Technology','Research','Leadership','Governance'];

function TrainingTab({ user }) {
  const [trainings, setTrainings] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [lastUpdated, setLastUp]  = useState(null);
  const [catFilter, setCat]       = useState('All');
  const [search, setSearch]       = useState('');
  const [myEnr, setMyEnr]         = useState({});
  const [detail, setDetail]       = useState(null);
  const [formModal, setFormModal] = useState(null);
  const [ticketModal, setTicketModal] = useState(null);
  const [errModal, setErrModal]   = useState('');
  const [submitting, setSub]      = useState(false);
  const [cancellingEnrId, setCancellingEnrId] = useState(null);
  const [cancelEnrConfirm, setCancelEnrConfirm] = useState(null);
  const [conflictTr, setConflictTr] = useState(null); // { training, conflictsWith }
  const [fname, setFname]         = useState('');
  const [email, setEmail]         = useState('');
  const [phone, setPhone]         = useState('');
  const [institution, setInst]    = useState('');
  const [position, setPosition]   = useState('');
  const [fnameErr, setFnameErr]   = useState(false);
  const navigate = useNavigate();

  function viewTrainingTicket(t) {
    const refCode = `DSG-2026-TRN-${String(t.id).padStart(4, '0')}-${(user?.name || 'GST').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}`;
    setTicketModal({
      item: t,
      isTraining: true,
      role: user?.role || 'GUEST',
      name: user?.name || fname || 'Guest Attendee',
      email: user?.email || email || '',
      institution: user?.institution || institution || '',
      position: user?.campus || position || '',
      refCode,
    });
  }

  const loadTrainings = useCallback((showSpinner = false) => {
    if (showSpinner) setLoading(true);
    api.training.list().then(r => { setTrainings(r.data || []); setLastUp(new Date()); }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadTrainings(true); }, [loadTrainings]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const id = setInterval(() => loadTrainings(false), 30000);
    return () => clearInterval(id);
  }, [loadTrainings]);

  // Refresh when tab regains focus
  useEffect(() => {
    function onVisible() { if (!document.hidden) loadTrainings(false); }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadTrainings]);
  useEffect(() => {
    if (!user) return;
    api.auth.myEnrollments().then(enrs => {
      const m = {}; enrs.forEach(e => { m[+e.training_id] = true; }); setMyEnr(m);
    }).catch(() => {});
  }, [user]);

  const calItems = trainings.map(t => {
    const range = parseRange(t.schedule);
    return { ...t, startDate: range?.start || null, endDate: range?.end || null, _type: 'training' };
  });

  // Detect conflicts among enrolled trainings
  const enrolledItems = calItems.filter(t => myEnr[t.id]);
  const conflictIds = new Set();
  for (let i = 0; i < enrolledItems.length; i++) {
    for (let j = i + 1; j < enrolledItems.length; j++) {
      const a = enrolledItems[i], b = enrolledItems[j];
      if (!a.startDate || !b.startDate) continue;
      const aEnd = a.endDate || a.startDate, bEnd = b.endDate || b.startDate;
      if (a.startDate <= bEnd && b.startDate <= aEnd) {
        conflictIds.add(a.id); conflictIds.add(b.id);
      }
    }
  }

  const ts = t => TR_STYLES[t?.category] || TR_STYLES.Technology;
  function trColors(it) {
    const s = ts(it);
    return { bg: s.calBg, border: s.calBorder, text: s.calText };
  }

  function openEnroll(t) {
    if (!user) { setErrModal('login'); return; }
    // Check ALL schedule conflicts with already-registered trainings
    const tRange = parseRange(t.schedule);
    if (tRange) {
      const allConflicts = Object.keys(myEnr)
        .map(id => trainings.find(tr => tr.id === +id))
        .filter(other => {
          if (!other || other.id === t.id) return false;
          const oRange = parseRange(other.schedule);
          return oRange && tRange.start <= oRange.end && oRange.start <= tRange.end;
        });
      if (allConflicts.length > 0) {
        setConflictTr({ training: t, conflictsWith: allConflicts });
        return;
      }
    }
    setFname(user.name || '');
    setEmail(user.email || '');
    setPhone(user.phone || '');
    setInst(user.institution || '');
    setPosition(user.campus || '');
    setFnameErr(false); setFormModal(t); setDetail(null);
  }

  async function cancelEnr(t) {
    setCancelEnrConfirm(t); // show custom modal
  }

  async function doCancelEnr() {
    const t = cancelEnrConfirm;
    if (!t) return;
    setCancelEnrConfirm(null);
    setCancellingEnrId(t.id);
    try {
      await api.training.unenroll(t.id);
      setMyEnr(p => { const n = { ...p }; delete n[t.id]; return n; });
      setTrainings(p => p.map(tr => tr.id === t.id ? { ...tr, enrolled: Math.max(0, tr.enrolled - 1) } : tr));
    } catch (err) {
      setErrModal(err.message || 'Failed to cancel enrollment');
    } finally {
      setCancellingEnrId(null);
    }
  }

  async function submitEnroll() {
    if (!fname.trim()) { setFnameErr(true); return; }
    setSub(true);
    try {
      const res = await api.training.enroll(formModal.id, {
        name: fname,
        email: email || user?.email || '',
        phone,
        institution,
        position,
      });
      const upd = { ...formModal, enrolled: res.enrolled ?? formModal.enrolled + 1 };
      setTrainings(p => p.map(t => t.id === formModal.id ? upd : t));
      setMyEnr(p => ({ ...p, [formModal.id]: true }));
      const refCode = `DSG-2026-TRN-${String(upd.id).padStart(4, '0')}-${(fname || user?.name || 'GST').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}`;
      try {
        addNotification(user?.id || user?.email, {
          title: '🎓 Training Enrollment Confirmed',
          msg: `You have enrolled in "${upd.title}". Check-in ref: ${refCode}.`,
          category: 'Training',
          path: `/verify-pass?ref=${refCode}&title=${encodeURIComponent(upd.title)}&name=${encodeURIComponent(fname)}&type=training`,
        });
      } catch (_) {}
      setFormModal(null);
      setTicketModal({
        item: upd,
        isTraining: true,
        name: fname,
        email,
        phone,
        institution,
        position,
        role: user?.role || 'GUEST',
        refCode,
      });
    } catch (err) {
      const msg = err.message || '';
      setFormModal(null);
      setErrModal(msg.toLowerCase().includes('already') ? 'already' : msg || 'Registration failed');
    } finally { setSub(false); }
  }

  const filtered = trainings.filter(t =>
    (catFilter === 'All' || t.category === catFilter) &&
    (!search.trim() || t.title.toLowerCase().includes(search.trim().toLowerCase()) || t.org?.toLowerCase().includes(search.trim().toLowerCase()))
  );

  return (
    <>
      <ErrModal err={errModal} onClose={() => setErrModal('')} />

      {/* Cancel registration confirmation */}
      {cancelEnrConfirm && (
        <CancelConfirmModal
          title="Cancel Registration?"
          subtitle={`Are you sure you want to cancel your registration in "${cancelEnrConfirm.title}"? Your slot will be returned to the available pool.`}
          confirming={!!cancellingEnrId}
          onConfirm={doCancelEnr}
          onCancel={() => setCancelEnrConfirm(null)}
        />
      )}

      {/* Training conflict warning modal — shows ALL conflicting programs */}
      {conflictTr && (
        <div onClick={() => setConflictTr(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.78)', zIndex:9300, display:'flex', alignItems:'center', justifyContent:'center', padding:20, backdropFilter:'blur(4px)', overflowY:'auto' }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'linear-gradient(180deg,#0f1832,#080e1e)', border:'1px solid rgba(245,158,11,0.35)', borderRadius:24, maxWidth:'min(480px,calc(100vw - 32px))', width:'100%', overflow:'hidden', animation:'modalIn .22s ease', boxShadow:'0 32px 80px rgba(0,0,0,0.8)', margin:'auto' }}>
            <div style={{ background:'linear-gradient(135deg,rgba(245,158,11,0.2),rgba(249,115,22,0.12))', padding:'22px 24px 18px', textAlign:'center', borderBottom:'1px solid rgba(245,158,11,0.2)' }}>
              <div style={{ fontSize:44, marginBottom:8 }}>⚠️</div>
              <div style={{ color:'#fbbf24', fontWeight:900, fontSize:19, letterSpacing:'-0.3px' }}>Schedule Conflict Detected</div>
              <p style={{ color:'rgba(255,255,255,0.5)', fontSize:13, marginTop:5, lineHeight:1.5 }}>
                {conflictTr.conflictsWith.length === 1
                  ? 'You already have a program registered on overlapping dates.'
                  : `You have ${conflictTr.conflictsWith.length} registered programs that overlap these dates.`}
              </p>
            </div>
            <div style={{ padding:'20px 24px', maxHeight:'65vh', overflowY:'auto' }}>
              <div style={{ marginBottom:10 }}>
                <div style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:'.5px', marginBottom:8 }}>
                  Already registered ({conflictTr.conflictsWith.length})
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  {conflictTr.conflictsWith.map(t => (
                    <div key={t.id} style={{ background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)', borderRadius:12, padding:'12px 14px', display:'flex', gap:12, alignItems:'flex-start' }}>
                      <span style={{ fontSize:18, flexShrink:0, marginTop:1 }}>🎓</span>
                      <div style={{ flex:1 }}>
                        <div style={{ color:'#fff', fontWeight:800, fontSize:13.5, marginBottom:2 }}>{t.title}</div>
                        <div style={{ color:'rgba(255,255,255,0.55)', fontSize:12 }}>{t.schedule?.split('|')[0]?.trim()}</div>
                        {t.session_start_time && <div style={{ color:'rgba(239,68,68,0.85)', fontSize:12, fontWeight:700, marginTop:2 }}>🕐 {t.session_start_time}{t.session_end_time ? ` – ${t.session_end_time}` : ''}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ textAlign:'center', color:'rgba(245,158,11,0.7)', fontSize:20, margin:'8px 0' }}>⬇</div>
              <div style={{ marginBottom:20 }}>
                <div style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:'.5px', marginBottom:8 }}>You're trying to register</div>
                <div style={{ background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.3)', borderRadius:12, padding:'12px 14px', display:'flex', gap:12, alignItems:'flex-start' }}>
                  <span style={{ fontSize:18, flexShrink:0, marginTop:1 }}>🆕</span>
                  <div>
                    <div style={{ color:'#fff', fontWeight:800, fontSize:13.5, marginBottom:2 }}>{conflictTr.training.title}</div>
                    <div style={{ color:'rgba(255,255,255,0.55)', fontSize:12 }}>{conflictTr.training.schedule?.split('|')[0]?.trim()}</div>
                    {conflictTr.training.session_start_time && <div style={{ color:'rgba(245,158,11,0.85)', fontSize:12, fontWeight:700, marginTop:2 }}>🕐 {conflictTr.training.session_start_time}{conflictTr.training.session_end_time ? ` – ${conflictTr.training.session_end_time}` : ''}</div>}
                  </div>
                </div>
              </div>
              <div style={{ display:'flex', gap:10 }}>
                <button onClick={() => setConflictTr(null)} style={{ flex:1, background:'rgba(255,255,255,0.07)', color:'rgba(255,255,255,0.7)', border:'1px solid rgba(255,255,255,0.15)', borderRadius:12, padding:'11px', fontSize:13.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Go Back</button>
                <button onClick={() => { const t = conflictTr.training; setConflictTr(null); setFname(user?.name||''); setEmail(user?.email||''); setPhone(user?.phone||''); setInst(user?.institution||''); setPosition(user?.campus||''); setFnameErr(false); setFormModal(t); }} style={{ flex:2, background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:12, padding:'11px', fontSize:13.5, fontWeight:800, cursor:'pointer', fontFamily:'inherit' }}>Register Anyway</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Detail panel */}
      {detail && !formModal && (
        <div onClick={() => setDetail(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:9100, display:'flex', alignItems:'flex-start', justifyContent:'flex-end', padding:20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#0f172a', border:'1px solid rgba(255,255,255,0.12)', borderRadius:20, width:360, maxHeight:'80vh', overflow:'auto', animation:'panelIn .22s ease' }}>
            <div style={{ background: ts(detail).accent, padding:'22px 20px 18px', position:'relative' }}>
              <button onClick={() => setDetail(null)} style={{ position:'absolute', top:12, right:12, background:'rgba(0,0,0,0.70)', border:'2px solid rgba(255,255,255,0.5)', borderRadius:'50%', width:36, height:36, color:'#fff', fontSize:16, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', backdropFilter:'blur(10px)', boxShadow:'0 2px 8px rgba(0,0,0,0.4)' }}>✕</button>
              <span style={{ background:'rgba(255,255,255,0.2)', color:'#fff', borderRadius:5, padding:'2px 8px', fontSize:10, fontWeight:700 }}>{detail.category}</span>
              <div style={{ color:'#fff', fontSize:16, fontWeight:900, lineHeight:1.35, marginTop:6 }}>{detail.title}</div>
            </div>
            <div style={{ padding:'16px 20px' }}>
              {[
                { i:'🏛', l:'Organizer', v: detail.org },
                { i:'⏱', l:'Duration',  v: detail.duration },
                { i:'📊', l:'Level',     v: detail.level },
                { i:'📅', l:'Schedule',  v: detail.schedule },
                { i:'👥', l:'Enrollment',v: `${detail.enrolled}/${detail.total}` },
              ].map(r => r.v && (
                <div key={r.l} style={{ display:'flex', gap:10, marginBottom:10 }}>
                  <span style={{ fontSize:14, flexShrink:0 }}>{r.i}</span>
                  <div>
                    <div style={{ fontSize:10, color:'rgba(255,255,255,0.3)', fontWeight:700, letterSpacing:'.5px', textTransform:'uppercase' }}>{r.l}</div>
                    <div style={{ fontSize:13, color:'#fff', fontWeight:600 }}>{r.v}</div>
                  </div>
                </div>
              ))}
              {conflictIds.has(detail.id) && (
                <div style={{ background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.35)', borderRadius:10, padding:'10px 12px', marginBottom:12 }}>
                  <div style={{ color:'#fbbf24', fontWeight:700, fontSize:12.5 }}>⚠️ Schedule conflict with another enrolled program</div>
                </div>
              )}
              {detail.description && <p style={{ color:'rgba(255,255,255,0.5)', fontSize:12.5, lineHeight:1.65, marginBottom:14 }}>{detail.description}</p>}
              {myEnr[detail.id]
                ? <div style={{ background:'rgba(16,185,129,0.12)', border:'1px solid rgba(16,185,129,0.3)', borderRadius:12, padding:'12px 14px', textAlign:'center', color:'#34d399', fontWeight:700 }}>✓ You are registered</div>
                : detail.enrolled >= detail.total
                  ? <div style={{ background:'rgba(225,29,72,0.1)', border:'1px solid rgba(225,29,72,0.3)', borderRadius:12, padding:'12px', textAlign:'center', color:'#f87171', fontWeight:700 }}>Fully booked</div>
                  : <button onClick={() => openEnroll(detail)} style={{ width:'100%', background: ts(detail).accent, color:'#fff', border:'none', borderRadius:12, padding:'12px', fontSize:14, fontWeight:800, cursor:'pointer', fontFamily:'inherit' }}>
                      Register for this program →
                    </button>
              }
            </div>
          </div>
        </div>
      )}

      {/* Enrollment form */}
      {formModal && (
        <div onClick={() => !submitting && setFormModal(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', zIndex:999999, display:'flex', alignItems:'center', justifyContent:'center', padding:'72px 20px 36px', overflowY:'auto', backdropFilter:'blur(10px)' }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'linear-gradient(180deg,#0f172a,#020817)', borderRadius:22, maxWidth:'min(480px,calc(100vw - 32px))', width:'100%', position:'relative', border:'1px solid rgba(255,255,255,0.1)', maxHeight:'calc(100vh - 90px)', margin:'auto' }}>
            <div style={{ background: ts(formModal).accent, padding:'22px 24px 18px', position:'relative' }}>
              <button onClick={() => setFormModal(null)} style={{ position:'absolute', top:14, right:14, background:'rgba(0,0,0,0.70)', border:'2px solid rgba(255,255,255,0.5)', borderRadius:'50%', width:36, height:36, color:'#fff', fontSize:16, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', backdropFilter:'blur(10px)', boxShadow:'0 2px 8px rgba(0,0,0,0.4)' }}>✕</button>
              <div style={{ color:'rgba(255,255,255,0.65)', fontSize:10.5, fontWeight:700, letterSpacing:1, marginBottom:4 }}>PROGRAM REGISTRATION</div>
              <div style={{ color:'#fff', fontSize:17, fontWeight:900 }}>{formModal.title}</div>
              <div style={{ display:'flex', gap:12, marginTop:8, flexWrap:'wrap' }}>
                {[{i:'🏛',v:formModal.org},{i:'⏱',v:formModal.duration},{i:'📊',v:formModal.level}].map(r=>
                  <span key={r.v} style={{ color:'rgba(255,255,255,0.78)', fontSize:11.5 }}>{r.i} {r.v}</span>
                )}
              </div>
            </div>
            <div style={{ padding:'18px 24px 22px', display:'flex', flexDirection:'column', gap:12 }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                {/* Full Name */}
                <div style={{ gridColumn:'1/-1' }}>
                  <label style={{ fontSize:10.5, fontWeight:700, color: fnameErr?'#f87171':'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>
                    Full Name <span style={{ color:'#e11d48' }}>*</span>
                  </label>
                  <input className="prog-input" value={fname} placeholder="Your full name"
                    onChange={e => { setFname(e.target.value); if (e.target.value.trim()) setFnameErr(false); }}
                    style={fnameErr ? { borderColor:'#e11d48' } : {}} />
                  {fnameErr && <div style={{ color:'#f87171', fontSize:12, marginTop:4 }}>⚠ Full name is required.</div>}
                </div>
                {/* Email */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>Email Address</label>
                  <input className="prog-input" type="email" value={email} placeholder="your@email.com"
                    onChange={e => setEmail(e.target.value)} />
                </div>
                {/* Phone */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>Phone Number</label>
                  <input className="prog-input" value={phone} placeholder="e.g. 09XX-XXX-XXXX"
                    onChange={e => setPhone(e.target.value)} />
                </div>
                {/* Institution */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>Institution</label>
                  <input className="prog-input" value={institution} placeholder="Your institution"
                    onChange={e => setInst(e.target.value)} />
                </div>
                {/* Position */}
                <div>
                  <label style={{ fontSize:10.5, fontWeight:700, color:'rgba(255,255,255,0.4)', display:'block', marginBottom:5, letterSpacing:'.5px', textTransform:'uppercase' }}>Position / Designation</label>
                  <input className="prog-input" value={position} placeholder="e.g. Faculty, Researcher"
                    onChange={e => setPosition(e.target.value)} />
                </div>
              </div>

              {/* VIP Member Privileges vs Guest Comparison Banner */}
              {user?.role === 'MEMBER' || user?.role === 'ADMIN' ? (
                <div style={{
                  background: 'linear-gradient(135deg, rgba(16,185,129,0.14) 0%, rgba(245,158,11,0.12) 100%)',
                  border: '1.5px solid rgba(16,185,129,0.38)',
                  borderRadius: 14, padding: '12px 16px',
                  boxShadow: '0 4px 20px rgba(16,185,129,0.12)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14 }}>👑</span>
                      <span style={{ fontSize: 12, fontWeight: 900, color: '#34d399', letterSpacing: '0.4px', textTransform: 'uppercase' }}>
                        VIP Consortium Member Perks
                      </span>
                    </div>
                    <span style={{ fontSize: 10.5, background: 'rgba(16,185,129,0.25)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.4)', padding: '2px 8px', borderRadius: 6, fontWeight: 800 }}>
                      100% Free Pass
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11, color: 'rgba(255,255,255,0.82)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>⚡</span><span>Instant Priority Slot</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>🎖️</span><span>Free Certificate</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>📂</span><span>Course Toolkits & Slides</span></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span>✓</span><span>Fast-Track Enrollment</span></div>
                  </div>
                </div>
              ) : (
                <div style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(255,255,255,0.09)',
                  borderRadius: 14, padding: '12px 16px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 14 }}>👤</span>
                      <span style={{ fontSize: 12, fontWeight: 800, color: 'rgba(255,255,255,0.75)' }}>
                        Standard Guest Registration
                      </span>
                    </div>
                    <span style={{ fontSize: 10, background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                      Public Pass
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>
                    Want instant priority seats, free certificates & course toolkits? <a href="/membership" target="_blank" rel="noreferrer" style={{ color: '#fb923c', fontWeight: 800, textDecoration: 'underline' }}>Apply for DASIG Membership →</a>
                  </div>
                </div>
              )}

              <div style={{ display:'flex', gap:10, marginTop:4 }}>
                <button onClick={() => setFormModal(null)} style={{ flex:1, background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.55)', border:'1px solid rgba(255,255,255,0.1)', borderRadius:12, padding:'12px', fontSize:13.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Cancel</button>
                <button
                  onClick={submitEnroll}
                  disabled={submitting}
                  style={{
                    flex: 2,
                    background: submitting
                      ? '#475569'
                      : user?.role === 'MEMBER' || user?.role === 'ADMIN'
                      ? 'linear-gradient(90deg, #059669, #10b981)'
                      : ts(formModal).accent,
                    color: '#fff', border: 'none', borderRadius: 12, padding: '12px',
                    fontSize: 14, fontWeight: 800, cursor: submitting ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit',
                    boxShadow: submitting ? 'none' : user?.role === 'MEMBER' ? '0 4px 16px rgba(16,185,129,0.4)' : '0 4px 16px rgba(249,115,22,0.4)',
                  }}
                >
                  {submitting
                    ? '⏳ Registering…'
                    : user?.role === 'MEMBER' || user?.role === 'ADMIN'
                    ? '⚡ Confirm VIP Member Enrollment'
                    : '✅ Confirm Guest Enrollment'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Digital Admission Pass / Cohort E-Ticket */}
      {ticketModal && (
        <DigitalTicketModal passData={ticketModal} onClose={() => setTicketModal(null)} />
      )}

      {loading && <div style={{ textAlign:'center', padding:'60px 0', color:'rgba(255,255,255,0.3)' }}><div style={{ fontSize:32, marginBottom:10 }}>⏳</div>Loading…</div>}

      {/* Search + Filter toolbar */}
      <div style={{
        background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.09)',
        borderRadius:18, padding:'14px 16px', marginBottom:22, backdropFilter:'blur(10px)',
        display:'flex', flexDirection:'column', gap:12,
      }}>
        {/* Search row */}
        <div style={{ position:'relative' }}>
          <span style={{ position:'absolute', left:14, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.3)', fontSize:15, pointerEvents:'none' }}>⌕</span>
          <input
            className="prog-input"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search programs by title or organizer…"
            style={{ paddingLeft:40, background:'rgba(255,255,255,0.05)', border:'1.5px solid rgba(255,255,255,0.1)', borderRadius:12, fontSize:13.5 }}
          />
          {search && (
            <button onClick={() => setSearch('')} style={{ position:'absolute', right:12, top:'50%', transform:'translateY(-50%)', background:'rgba(255,255,255,0.12)', border:'none', borderRadius:'50%', width:22, height:22, color:'rgba(255,255,255,0.7)', cursor:'pointer', fontSize:12, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'inherit' }}>✕</button>
          )}
        </div>
        {/* Filter + refresh row */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:8 }}>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
            {TR_CATS.map(c => {
              const isActive = catFilter === c;
              return (
                <button key={c} onClick={() => setCat(c)} style={{
                  background: isActive ? 'linear-gradient(90deg,#f97316,#e11d48)' : 'rgba(255,255,255,0.07)',
                  color: isActive ? '#fff' : 'rgba(255,255,255,0.55)',
                  border: isActive ? 'none' : '1px solid rgba(255,255,255,0.1)',
                  borderRadius:20, padding:'6px 16px', fontSize:12.5, fontWeight:700,
                  cursor:'pointer', fontFamily:'inherit', transition:'all .15s',
                  boxShadow: isActive ? '0 3px 12px rgba(249,115,22,0.35)' : 'none',
                  transform: isActive ? 'scale(1.04)' : 'scale(1)',
                }}>{c}</button>
              );
            })}
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            {lastUpdated && <span style={{ fontSize:11, color:'rgba(255,255,255,0.25)', fontWeight:500 }}>Updated {lastUpdated.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</span>}
            <button onClick={() => loadTrainings(true)} disabled={loading} style={{
              background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)',
              borderRadius:9, padding:'6px 13px', color:'rgba(255,255,255,0.6)',
              fontSize:12, fontWeight:700, cursor: loading ? 'default' : 'pointer',
              fontFamily:'inherit', display:'flex', alignItems:'center', gap:5, transition:'all .14s',
            }}
            onMouseEnter={e => { if (!loading) { e.currentTarget.style.background='rgba(255,255,255,0.13)'; e.currentTarget.style.color='#fff'; }}}
            onMouseLeave={e => { e.currentTarget.style.background='rgba(255,255,255,0.07)'; e.currentTarget.style.color='rgba(255,255,255,0.6)'; }}>
              <span style={{ display:'inline-block', animation: loading ? 'spin .7s linear infinite' : 'none' }}>↻</span>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {/* Training cards */}
      {!loading && filtered.length > 0 && (
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(min(100%, 290px),1fr))', gap:18 }}>
          {filtered.map((t, idx) => (
            <TrCard
              key={t.id}
              t={t}
              idx={idx}
              registered={!!myEnr[t.id]}
              onRegister={() => openEnroll(t)}
              onViewTicket={() => viewTrainingTicket(t)}
              onCancel={() => cancelEnr(t)}
              cancelling={cancellingEnrId === t.id}
              user={user}
            />
          ))}
        </div>
      )}
      {!loading && search && (
        <div style={{ marginBottom:14, display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:12.5, color:'rgba(255,255,255,0.35)', fontWeight:600 }}>
            {filtered.length > 0
              ? `${filtered.length} result${filtered.length > 1 ? 's' : ''} for "${search}"`
              : `No results for "${search}"`}
          </span>
          {filtered.length > 0 && <div style={{ flex:1, height:1, background:'rgba(255,255,255,0.06)' }} />}
        </div>
      )}
      {!loading && !user && (
        <div style={{ textAlign:'center', padding:'60px 0' }}>
          <div style={{ fontSize:42, marginBottom:14 }}>🔒</div>
          <div style={{ color:'rgba(255,255,255,0.75)', fontSize:16, fontWeight:800, marginBottom:8 }}>
            Sign in to see training programs
          </div>
          <div style={{ color:'rgba(255,255,255,0.45)', fontSize:13, marginBottom:20 }}>
            Training programs are listed for signed-in guests and DASIG members.
          </div>
          <button onClick={() => navigate('/login')} style={{ background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:10, padding:'9px 22px', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Log in →</button>
        </div>
      )}
      {!loading && user && filtered.length === 0 && (
        <div style={{ textAlign:'center', padding:'60px 0' }}>
          <div style={{ fontSize:42, marginBottom:14 }}>🔍</div>
          <div style={{ color:'rgba(255,255,255,0.55)', fontSize:16, fontWeight:800, marginBottom:8 }}>
            No programs found
          </div>
          <div style={{ color:'rgba(255,255,255,0.3)', fontSize:13, marginBottom:20 }}>
            {search ? `No programs match "${search}"` : 'No programs available in this category.'}
          </div>
          {search && <button onClick={() => setSearch('')} style={{ background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:10, padding:'9px 22px', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Clear Search</button>}
        </div>
      )}
    </>
  );
}

/* ═══════════════════════════════════════════════════════════
   CALENDAR TAB — Outlook calendar only, no cards below
   Shows BOTH events and training. Click bar or date = detail.
═══════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════
   CALENDAR TAB — FullCalendar implementation
═══════════════════════════════════════════════════════════ */

const CAT_META = {
  'All':         { icon:'📂', color:'#94a3b8', bg:'rgba(148,163,184,0.15)' },
  'Summit':      { icon:'🏛', color:'#818cf8', bg:'rgba(129,140,248,0.15)' },
  'Workshop':    { icon:'🔬', color:'#34d399', bg:'rgba(52,211,153,0.15)' },
  'Seminar':     { icon:'📢', color:'#f9a8d4', bg:'rgba(249,168,212,0.15)' },
  'Funding':     { icon:'💰', color:'#fcd34d', bg:'rgba(252,211,77,0.15)' },
  'Technology':  { icon:'💻', color:'#60a5fa', bg:'rgba(96,165,250,0.15)' },
  'Research':    { icon:'🔭', color:'#6ee7b7', bg:'rgba(110,231,183,0.15)' },
  'Leadership':  { icon:'🎯', color:'#fbbf24', bg:'rgba(251,191,36,0.15)' },
  'Governance':  { icon:'📋', color:'#c4b5fd', bg:'rgba(196,181,253,0.15)' },
};

function getUniqueEventColor(stringId) {
  let hash = 0;
  for (let i = 0; i < stringId.length; i++) {
    hash = stringId.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  return {
    bg: `hsl(${h}, 85%, 55%)`,
    border: `hsl(${h}, 85%, 40%)`, 
    text: '#ffffff'
  };
}

function CalendarTab({ user }) {
  const [events, setEvents]     = useState([]);
  const [trainings, setTrain]   = useState([]);
  const [myRegs, setMyRegs]     = useState({});
  const [myEnr, setMyEnr]       = useState({});
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detail, setDetail]       = useState(null);
  
  const [searchQuery, setSearchQuery]   = useState('');
  const [selectedCat, setSelectedCat]   = useState('All');
  const [filterOpen, setFilterOpen]     = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [pickerYear, setPickerYear]   = useState(new Date().getFullYear());
  const [pickerMonth, setPickerMonth] = useState(new Date().getMonth());
  const [pickerView, setPickerView]   = useState('month'); // 'month' | 'day'
  const calendarRef = useRef(null);
  const navigate = useNavigate();

  function loadData(isRefresh = false) {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    Promise.all([
      api.events.list({ limit: 1000 }),
      api.training.list({ limit: 1000 }).catch(() => ({ data: [] })), // visitors cannot list trainings (INC-08); still show events
    ]).then(([ev, tr]) => {
      setEvents(Array.isArray(ev) ? ev : (ev?.data || []));
      setTrain(Array.isArray(tr) ? tr : (tr?.data || []));
    }).catch(() => {}).finally(() => { setLoading(false); setRefreshing(false); });
  }

  useEffect(() => { loadData(); }, []);

  useEffect(() => {
    if (!user) return;
    api.auth.myRegistrations().then(r => {
      const m = {}; r.forEach(x => { m[+x.event_id] = true; }); setMyRegs(m);
    }).catch(() => {});
    api.auth.myEnrollments().then(r => {
      const m = {}; r.forEach(x => { m[+x.training_id] = true; }); setMyEnr(m);
    }).catch(() => {});
  }, [user]);

  // Combine all items
  const calItems = [
    ...events.map(ev => {
      const r = parseRange(ev.date);
      return { ...ev, startDate: r?.start||null, endDate: r?.end||null, _type:'event' };
    }),
    ...trainings.map(t => {
      const r = parseRange(t.schedule);
      return { ...t, startDate: r?.start||null, endDate: r?.end||null, _type:'training' };
    }),
  ];

  const allCategories = Array.from(new Set(calItems.map(it => it.category))).filter(Boolean).sort();

  // Date picker: jump FullCalendar to selected month/year
  function jumpToMonthYear(year, month) {
    setPickerYear(year);
    setPickerMonth(month);
    setDatePickerOpen(false);
    setPickerView('month');
    const calApi = calendarRef.current?.getApi();
    if (calApi) {
      const target = new Date(year, month, 1);
      calApi.gotoDate(target);
      calApi.changeView('dayGridMonth', target);
    }
  }

  // Auto-jump to the first month with scheduled events on load (e.g. June 2026)
  useEffect(() => {
    if (events.length > 0) {
      const sorted = [...events].map(e => ({ ...e, r: parseRange(e.date) })).filter(e => e.r?.start).sort((a, b) => a.r.start - b.r.start);
      if (sorted.length > 0 && sorted[0].r.start) {
        const d = sorted[0].r.start;
        setPickerMonth(d.getMonth());
        setPickerYear(d.getFullYear());
        const calApi = calendarRef.current?.getApi();
        if (calApi) {
          calApi.gotoDate(d);
        }
      }
    }
  }, [events.length]);

  function jumpToToday() {
    const calApi = calendarRef.current?.getApi();
    if (calApi) calApi.today();
    const now = new Date();
    setPickerYear(now.getFullYear());
    setPickerMonth(now.getMonth());
    setDatePickerOpen(false);
    setPickerView('month');
  }

  // Conflict check logic
  const myIds = new Set([...Object.keys(myRegs).map(id => +id), ...Object.keys(myEnr).map(id => +id)]);
  const enrolled = calItems.filter(it => myIds.has(it.id));
  const conflictIds = new Set();
  for (let i = 0; i < enrolled.length; i++) {
    for (let j = i+1; j < enrolled.length; j++) {
      const a = enrolled[i], b = enrolled[j];
      if (!a.startDate || !b.startDate) continue;
      const aE = a.endDate||a.startDate, bE = b.endDate||b.startDate;
      if (a.startDate <= bE && b.startDate <= aE) { conflictIds.add(a.id); conflictIds.add(b.id); }
    }
  }

  // Map to FullCalendar format
  const fcEvents = calItems
    .filter(it => it.startDate)
    .filter(it => selectedCat === 'All' || it.category === selectedCat)
    .filter(it => !searchQuery || it.title.toLowerCase().includes(searchQuery.toLowerCase())) 
    .map(it => {
      const colors = getUniqueEventColor(it.title + it.id);
      const isConflict = conflictIds.has(it.id);

      const start = new Date(it.startDate);
      start.setHours(9, 0, 0); 
      const end = it.endDate ? new Date(it.endDate) : new Date(it.startDate);
      end.setHours(16, 0, 0); 

      return {
        id: String(it.id),
        title: it.title,
        start: start,
        end: end,
        backgroundColor: isConflict ? '#dc2626' : colors.bg,
        borderColor: isConflict ? '#991b1b' : colors.border,
        textColor: colors.text,
        extendedProps: { originalData: it }
      };
    });

  // NEW: Function to generate and download an .ics calendar file
  function generateICS(detailData) {
    const formatICSDate = (dateObj) => {
      return dateObj.toISOString().replace(/-|:|\.\d+/g, '').substring(0, 15) + 'Z';
    };

    const start = new Date(detailData.startDate || new Date());
    start.setHours(9, 0, 0);
    const end = detailData.endDate ? new Date(detailData.endDate) : new Date(start);
    end.setHours(16, 0, 0);

    const title = detailData.title || 'DASIG Event';
    const location = detailData.venue || detailData.org || 'TBA';
    const description = `Category: ${detailData.category}\\nView more details on the DASIG Portal.`;

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DASIG Portal//EN',
      'BEGIN:VEVENT',
      `DTSTART:${formatICSDate(start)}`,
      `DTEND:${formatICSDate(end)}`,
      `SUMMARY:${title}`,
      `DESCRIPTION:${description}`,
      `LOCATION:${location}`,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${title.replace(/[^a-zA-Z0-9]/g, '_')}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <>
      {/* Item detail panel */}
      {detail && (
        <div onClick={() => setDetail(null)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:9100, display:'flex', alignItems:'flex-start', justifyContent:'flex-end', padding:20 }}>
          <div onClick={e => e.stopPropagation()} style={{ background:'#0f172a', border:'1px solid rgba(255,255,255,0.1)', borderRadius:20, width:340, maxHeight:'80vh', overflow:'auto', animation:'panelIn .22s ease' }}>
            <div style={{ background: getUniqueEventColor(detail.title + detail.id).bg, padding:'20px 18px 16px', position:'relative' }}>
              <button onClick={() => setDetail(null)} style={{ position:'absolute', top:12, right:12, background:'rgba(0,0,0,0.70)', border:'2px solid rgba(255,255,255,0.5)', backdropFilter:'blur(10px)', borderRadius:'50%', width:36, height:36, color:'#fff', fontSize:16, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 2px 8px rgba(0,0,0,0.4)' }}>✕</button>
              <span style={{ background:'rgba(0,0,0,0.3)', color:'#fff', borderRadius:5, padding:'2px 9px', fontSize:10.5, fontWeight:700 }}>{detail.category}</span>
              <div style={{ color:'#fff', fontSize:16, fontWeight:900, lineHeight:1.35, marginTop:6 }}>{detail.title}</div>
            </div>
            <div style={{ padding:'16px 18px' }}>
              {detail._type === 'event'
                ? [['📅','Date',detail.date],['📍','Venue',detail.venue],['🏛','Organizer',detail.organizer],['👥','Seats',`${detail.enrolled}/${detail.total}`]]
                    .map(([i,l,v]) => v && (
                      <div key={l} style={{ display:'flex', gap:10, marginBottom:9 }}>
                        <span style={{ fontSize:15, flexShrink:0 }}>{i}</span>
                        <div><div style={{ fontSize:10, color:'rgba(255,255,255,0.3)', fontWeight:700, letterSpacing:'.5px', textTransform:'uppercase' }}>{l}</div><div style={{ fontSize:13, color:'#fff', fontWeight:600 }}>{v}</div></div>
                      </div>
                    ))
                : [['🏛','Organizer',detail.org],['⏱','Duration',detail.duration],['📊','Level',detail.level],['📅','Schedule',detail.schedule],['👥','Enrollment',`${detail.enrolled}/${detail.total}`]]
                    .map(([i,l,v]) => v && (
                      <div key={l} style={{ display:'flex', gap:10, marginBottom:9 }}>
                        <span style={{ fontSize:15, flexShrink:0 }}>{i}</span>
                        <div><div style={{ fontSize:10, color:'rgba(255,255,255,0.3)', fontWeight:700, letterSpacing:'.5px', textTransform:'uppercase' }}>{l}</div><div style={{ fontSize:13, color:'#fff', fontWeight:600 }}>{v}</div></div>
                      </div>
                    ))
              }
              {conflictIds.has(detail.id) && (
                <div style={{ background:'rgba(245,158,11,0.1)', border:'1px solid rgba(245,158,11,0.35)', borderRadius:10, padding:'10px 12px', marginBottom:12 }}>
                  <div style={{ color:'#fbbf24', fontWeight:700, fontSize:12.5 }}>⚠️ Scheduling conflict detected</div>
                </div>
              )}
              
              <button onClick={() => { setDetail(null); navigate(`/programs?tab=${detail._type==='event'?'events':'training'}`); }} style={{ width:'100%', background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:11, padding:'11px', fontSize:13.5, fontWeight:800, cursor:'pointer', fontFamily:'inherit', marginTop:6 }}>
                {detail._type === 'event' ? 'Register in Programs →' : 'Enroll in Programs →'}
              </button>

              {/* NEW: Add to Calendar Button */}
              <button onClick={() => generateICS(detail)} style={{ width:'100%', background:'rgba(255,255,255,0.08)', border:'1px solid rgba(255,255,255,0.15)', color:'#fff', borderRadius:11, padding:'10px', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit', marginTop:10, display:'flex', alignItems:'center', justifyContent:'center', gap:8, transition: 'all 0.2s' }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.12)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
              >
                📅 Add to Calendar (.ics)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main UI */}
      <div style={{ background:'linear-gradient(180deg,rgba(10,17,42,0.95),rgba(8,13,32,0.95))', border:'1px solid rgba(255,255,255,0.08)', borderRadius:20, padding:'20px 22px 22px', marginBottom:28, boxShadow:'0 16px 48px rgba(0,0,0,0.4)', backdropFilter:'blur(10px)' }}>
        
        {/* ── Single Unified Executive Command Toolbar ── */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: 12, marginBottom: 18,
          background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 16, padding: '12px 16px',
        }}>
          {/* Left: Search + Category Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1, minWidth: 280 }}>
            {/* Search */}
            <div style={{ position: 'relative', width: 220 }}>
              <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, pointerEvents: 'none', opacity: 0.6 }}>🔍</span>
              <input
                type="text"
                placeholder="Search events or training…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="prog-input"
                style={{ paddingLeft: 34, height: 38, fontSize: 13, borderRadius: 10 }}
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: 12 }}>✕</button>
              )}
            </div>

            {/* Category Filter Dropdown */}
            <div style={{ position: 'relative', minWidth: 170 }}>
              <button
                onClick={() => setFilterOpen(o => !o)}
                style={{
                  height: 38,
                  background: filterOpen ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.06)',
                  border: `1px solid ${filterOpen ? 'rgba(249,115,22,0.4)' : 'rgba(255,255,255,0.12)'}`,
                  borderRadius: 10, padding: '0 12px', cursor: 'pointer', fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', gap: 8, transition: 'all .15s',
                }}
              >
                <span style={{ fontSize: 14 }}>{(CAT_META[selectedCat] || CAT_META.All).icon}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap' }}>
                  {selectedCat === 'All' ? 'All Categories' : selectedCat}
                </span>
                <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.4)', marginLeft: 'auto' }}>▼</span>
              </button>

              {/* Dropdown Menu */}
              {filterOpen && (
                <div onClick={e => e.stopPropagation()} style={{
                  position: 'absolute', top: 44, left: 0, zIndex: 9999, width: 220,
                  background: 'linear-gradient(180deg,#0f1832,#0a1020)',
                  border: '1px solid rgba(255,255,255,0.12)', borderRadius: 14, overflow: 'hidden',
                  boxShadow: '0 20px 50px rgba(0,0,0,0.8)',
                }}>
                  {['All', ...allCategories].map((cat, idx) => {
                    const meta = CAT_META[cat] || { icon: '📂', color: '#94a3b8', bg: 'rgba(148,163,184,0.1)' };
                    const isActive = selectedCat === cat;
                    const count = cat === 'All'
                      ? calItems.filter(it => it.startDate).length
                      : calItems.filter(it => it.startDate && it.category === cat).length;
                    return (
                      <button
                        key={cat}
                        onClick={() => { setSelectedCat(cat); setFilterOpen(false); }}
                        style={{
                          width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                          padding: '9px 14px',
                          background: isActive ? meta.bg : 'transparent',
                          border: 'none',
                          borderBottom: idx < allCategories.length ? '1px solid rgba(255,255,255,0.04)' : 'none',
                          cursor: 'pointer', fontFamily: 'inherit',
                          borderLeft: isActive ? `3px solid ${meta.color}` : '3px solid transparent',
                        }}
                      >
                        <span style={{ fontSize: 14 }}>{meta.icon}</span>
                        <span style={{ fontSize: 12.5, fontWeight: isActive ? 800 : 600, color: isActive ? '#fff' : 'rgba(255,255,255,0.75)', flex: 1, textAlign: 'left' }}>
                          {cat === 'All' ? 'All Categories' : cat}
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 800, color: meta.color, background: 'rgba(255,255,255,0.06)', padding: '1px 6px', borderRadius: 10 }}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {filterOpen && <div onClick={() => setFilterOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 9998 }} />}
            </div>
          </div>

          {/* Center/Right: Quick Month Jump Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              onClick={jumpToToday}
              title="Jump to current date"
              style={{
                background: 'rgba(255,255,255,0.06)',
                color: 'rgba(255,255,255,0.85)',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 9, padding: '6px 12px', fontSize: 12, fontWeight: 700,
                cursor: 'pointer', fontFamily: 'inherit', transition: 'all .14s',
                display: 'flex', alignItems: 'center', gap: 5
              }}
            >
              <span>⚡</span>
              <span>Today</span>
            </button>
            {[
              { m: 8,  y: 2026, label: '🗓️ Sep 2026' },
              { m: 9,  y: 2026, label: '🗓️ Oct 2026' },
              { m: 10, y: 2026, label: '🗓️ Nov 2026' },
              { m: 11, y: 2026, label: '🗓️ Dec 2026' },
            ].map(item => {
              const isSelected = pickerMonth === item.m && pickerYear === item.y;
              return (
                <button
                  key={item.label}
                  onClick={() => jumpToMonthYear(item.y, item.m)}
                  style={{
                    background: isSelected ? 'linear-gradient(90deg,#f97316,#e11d48)' : 'rgba(255,255,255,0.06)',
                    color: isSelected ? '#fff' : 'rgba(255,255,255,0.8)',
                    border: `1px solid ${isSelected ? 'transparent' : 'rgba(255,255,255,0.1)'}`,
                    borderRadius: 9, padding: '6px 12px', fontSize: 12, fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit', transition: 'all .14s',
                    boxShadow: isSelected ? '0 2px 10px rgba(249,115,22,0.35)' : 'none',
                  }}
                >
                  {item.label}
                </button>
              );
            })}

            {/* Refresh */}
            <button
              onClick={() => loadData(true)}
              disabled={refreshing}
              title="Refresh calendar data"
              style={{
                height: 34,
                background: 'rgba(255,255,255,0.07)',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: 9, padding: '0 12px',
                color: 'rgba(255,255,255,0.7)', fontSize: 12.5, fontWeight: 700,
                cursor: refreshing ? 'default' : 'pointer', fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <span style={{ display: 'inline-block', animation: refreshing ? 'spin .7s linear infinite' : 'none' }}>↻</span>
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Active filter badge */}
        {selectedCat !== 'All' && (
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
            <span style={{ fontSize:12.5, color:'rgba(255,255,255,0.45)', fontWeight:600 }}>Showing:</span>
            <span style={{ background:'rgba(249,115,22,0.18)', border:'1px solid rgba(249,115,22,0.4)', borderRadius:20, padding:'4px 14px', fontSize:13, fontWeight:800, color:'#f97316' }}>
              {selectedCat}
            </span>
            <button onClick={() => setSelectedCat('All')} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.4)', fontSize:12.5, cursor:'pointer', fontFamily:'inherit', fontWeight:600, transition:'color .13s' }}
              onMouseEnter={e => e.currentTarget.style.color='#f43f5e'}
              onMouseLeave={e => e.currentTarget.style.color='rgba(255,255,255,0.4)'}
            >✕ Clear filter</button>
          </div>
        )}

        {loading ? (
          <div style={{ textAlign:'center', padding:'80px 0', color:'rgba(255,255,255,0.3)' }}><div style={{ fontSize:36, marginBottom:12 }}>⏳</div>Loading calendar…</div>
        ) : fcEvents.length === 0 && !loading ? (
          /* ── Not Available state ── */
          <div style={{ textAlign:'center', padding:'80px 24px', background:'rgba(255,255,255,0.02)', borderRadius:16, border:'1px dashed rgba(255,255,255,0.08)' }}>
            <div style={{ fontSize:56, marginBottom:16 }}>📭</div>
            <div style={{ color:'#fff', fontWeight:900, fontSize:20, marginBottom:8 }}>
              No events available{selectedCat !== 'All' ? ` for "${selectedCat}"` : ''}
            </div>
            <p style={{ color:'rgba(255,255,255,0.45)', fontSize:14, lineHeight:1.7, maxWidth:380, margin:'0 auto 24px' }}>
              {selectedCat !== 'All'
                ? `There are currently no scheduled events or training programs in the "${selectedCat}" category.`
                : searchQuery
                  ? `No results matching "${searchQuery}". Try a different search term.`
                  : 'No events or training programs are currently scheduled.'}
            </p>
            <div style={{ display:'flex', gap:10, justifyContent:'center', flexWrap:'wrap' }}>
              {selectedCat !== 'All' && (
                <button onClick={() => setSelectedCat('All')} style={{ background:'linear-gradient(90deg,#f97316,#e11d48)', color:'#fff', border:'none', borderRadius:11, padding:'10px 22px', fontSize:13.5, fontWeight:800, cursor:'pointer', fontFamily:'inherit' }}>
                  Show All Categories
                </button>
              )}
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} style={{ background:'rgba(255,255,255,0.07)', color:'rgba(255,255,255,0.75)', border:'1px solid rgba(255,255,255,0.15)', borderRadius:11, padding:'10px 22px', fontSize:13.5, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>
                  Clear Search
                </button>
              )}
            </div>
          </div>
        ) : (
          /* ── FullCalendar with vibrant dark theme ── */
          <div className="fc-dark-theme" style={{
            background: 'linear-gradient(180deg,#08112a 0%,#0d1424 100%)',
            borderRadius: 16, padding: '12px 8px 8px',
            border: '1px solid rgba(255,255,255,0.07)',
            boxShadow: '0 8px 40px rgba(0,0,0,0.4)',
          }}>
            <FullCalendar
              ref={calendarRef}
              plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
              initialView="dayGridMonth"
              headerToolbar={{
                left: 'prev,next today',
                center: 'title',
                right: 'dayGridMonth,timeGridWeek,timeGridDay',
              }}
              slotMinTime="08:00:00"
              slotMaxTime="20:00:00"
              allDaySlot={false}
              events={fcEvents}
              height="75vh"
              eventDisplay="block"
              nowIndicator={true}
              dayMaxEvents={3}
              moreLinkClick="popover"
              /* Custom event content — icon prefix + title */
              eventContent={(arg) => {
                const it = arg.event.extendedProps.originalData;
                const icon = it._type === 'event' ? '📅' : '🎓';
                return (
                  <div style={{ display:'flex', alignItems:'center', gap:4, overflow:'hidden', padding:'1px 2px' }}>
                    <span style={{ fontSize:10, flexShrink:0 }}>{icon}</span>
                    <span style={{ fontSize:11.5, fontWeight:800, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', lineHeight:1.3 }}>
                      {arg.event.title}
                    </span>
                  </div>
                );
              }}
              eventClick={(info) => {
                setDetail(info.event.extendedProps.originalData);
                info.jsEvent.preventDefault();
              }}
              dateClick={(info) => {
                const calApi = calendarRef.current?.getApi();
                if (calApi) { calApi.changeView('timeGridDay', info.date); }
              }}
              eventDidMount={(info) => {
                const it = info.event.extendedProps.originalData;
                const isEv = it._type === 'event';
                const icon = isEv ? '📅' : '🎓';
                const d1   = isEv ? `📍 ${it.venue}` : `🏛 ${it.org}`;
                const d2   = isEv ? `👥 ${it.enrolled}/${it.total} seats` : `⏱ ${it.duration} · 📊 ${it.level}`;
                const isConflict = conflictIds.has(it.id);

                tippy(info.el, {
                  content: `
                    <div style="font-family:inherit;min-width:220px">
                      <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                        <span style="font-size:14px">${icon}</span>
                        <span style="font-size:10px;font-weight:800;color:#f97316;text-transform:uppercase;letter-spacing:.5px">${it.category}</span>
                        ${isConflict ? '<span style="font-size:10px;background:rgba(245,158,11,0.2);color:#fbbf24;border-radius:5px;padding:1px 6px;font-weight:800">⚠ Conflict</span>' : ''}
                      </div>
                      <div style="font-size:14px;font-weight:900;color:#fff;margin-bottom:8px;line-height:1.35">${it.title}</div>
                      <div style="font-size:12px;color:rgba(255,255,255,0.65);margin-bottom:3px">${d1}</div>
                      <div style="font-size:12px;color:rgba(255,255,255,0.65);margin-bottom:10px">${d2}</div>
                      <div style="font-size:11px;font-weight:700;color:#f97316;background:rgba(249,115,22,0.1);border-radius:6px;padding:5px 8px;text-align:center">
                        Click to view details →
                      </div>
                    </div>`,
                  allowHTML: true,
                  theme: 'dasig',
                  placement: 'auto',
                  animation: 'shift-away',
                  arrow: true,
                  delay: [200, 0],
                  maxWidth: 280,
                });
                info.el.style.cursor = 'pointer';
              }}
            />
          </div>
        )}

        {/* ── Scheduled Consortium Agenda (Below Calendar) ── */}
        <div style={{ marginTop: 28, paddingTop: 22, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 900, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 18 }}>📋</span>
              <span>Scheduled Consortium Agenda</span>
            </div>
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', fontWeight: 600 }}>
              {calItems.length} active scheduled items
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 14 }}>
            {calItems.slice(0, 6).map(it => {
              const isEvent = it._type === 'event';
              const catTheme = {
                Summit:   { bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.3)', color: '#60a5fa', icon: '🏛️' },
                Workshop: { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.3)', color: '#34d399', icon: '🔬' },
                Seminar:  { bg: 'rgba(168,85,247,0.12)', border: 'rgba(168,85,247,0.3)', color: '#c084fc', icon: '📢' },
                Funding:  { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', color: '#fbbf24', icon: '💰' },
              }[it.category] || { bg: 'rgba(249,115,22,0.12)', border: 'rgba(249,115,22,0.3)', color: '#fb923c', icon: isEvent ? '📅' : '🎓' };

              return (
                <div
                  key={it.id}
                  onClick={() => setDetail(it)}
                  style={{
                    background: 'rgba(15,23,42,0.7)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 16, padding: '16px 18px', cursor: 'pointer',
                    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                    gap: 12, backdropFilter: 'blur(10px)',
                    transition: 'all 0.18s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-3px)';
                    e.currentTarget.style.borderColor = 'rgba(249,115,22,0.45)';
                    e.currentTarget.style.boxShadow = '0 12px 28px rgba(0,0,0,0.5)';
                    e.currentTarget.style.background = 'rgba(15,23,42,0.92)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
                    e.currentTarget.style.boxShadow = 'none';
                    e.currentTarget.style.background = 'rgba(15,23,42,0.7)';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{
                      background: catTheme.bg, border: `1px solid ${catTheme.border}`,
                      color: catTheme.color, borderRadius: 6, padding: '2px 8px',
                      fontSize: 11, fontWeight: 800, letterSpacing: '.3px',
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                    }}>
                      <span>{catTheme.icon}</span>
                      <span>{it.category || 'General'}</span>
                    </span>
                    <span style={{ fontSize: 11.5, color: '#f97316', fontWeight: 700 }}>
                      {it.date || it.schedule}
                    </span>
                  </div>

                  <div style={{ fontSize: 14, fontWeight: 800, color: '#fff', lineHeight: 1.35 }}>
                    {it.title}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 10, marginTop: 2 }}>
                    <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.5)', display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%' }}>
                      <span>📍</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.venue || it.org || 'Region VII'}</span>
                    </div>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#f97316', display: 'flex', alignItems: 'center', gap: 3 }}>
                      Details →
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </>
  );
}
