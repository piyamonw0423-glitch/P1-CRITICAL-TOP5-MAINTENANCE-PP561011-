// One-screen 16:9 board for screenshots (LINE / meetings): KPI, the daily analysis of the selected plants and
// their Top 5 BD jobs. Text comes from analysisText, so the numbers match the LINE message.
import { useEffect } from 'react';
import { similarJob } from '../lib/dedupe.js';

// Split the LINE text into its sections by the heading emoji of each paragraph.
function sections(text) {
  const blocks = String(text || '').split(/\n\s*\n/).map((b) => b.split('\n').filter(Boolean)).filter((b) => b.length);
  const find = (re) => blocks.find((b) => re.test(b[0])) || null;
  const change = blocks[1] && !/^🛠|^📊|^📌/.test(blocks[1][0]) ? blocks[1] : null;
  const p1 = find(/^📌 Priority/);
  return {
    title: blocks[0]?.[0] || '',
    change,
    overview: find(/^📊 ภาพรวม/),
    p1: p1 ? [p1[0], ...p1.slice(1).filter((l) => /^(🆕|▶️|✅)/.test(l))] : null,
    warn: find(/^⚠️ จุดที่/),
    act: find(/^🎯/),
  };
}

function Block({ lines, tone = '' }) {
  if (!lines) return null;
  return (
    <div className={`cap-block ${tone}`}>
      <h3>{lines[0]}</h3>
      <ul>{lines.slice(1).map((l, i) => <li key={i}>{l.replace(/^(?:[•\s]+|\d+\.\s+)/, '')}</li>)}</ul>
    </div>
  );
}

export default function CaptureBoard({ view, text, dateLabel, fileName, onClose }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const s = sections(text);
  const plants = view.groups.flatMap((g) => g.plants);
  const k = view.kpi;
  return (
    <div className="cap-overlay">
      <div className="cap-tools">
        <span>โหมดแคปหน้าจอ · {view.filter.label} · ปรับขนาดหน้าต่างได้ กระดานจะย่อ/ขยายตาม · Esc เพื่อปิด</span>
        <button type="button" className="btn btn-ghost" onClick={onClose}>ปิด</button>
      </div>
      <div className="cap-board" data-n={plants.length}>
        <header className="cap-head">
          <div>
            <b>TOP5 MAINTENANCE DASHBOARD PP{view.ids.join('')}</b>
            <span>{view.filter.label} · {dateLabel}</span>
          </div>
          <div className="cap-kpis">
            <div><em>{k.source === 'cmms' ? 'WO P1 ในไฟล์ล่าสุด' : 'งาน Top 5'}</em><strong>{k.total}</strong></div>
            <div className="is-done"><em>เสร็จ / รอปิด</em><strong>{k.done}</strong><small>{k.donePct}%</small></div>
            <div className="is-doing"><em>กำลังดำเนินการ</em><strong>{k.doing}</strong><small>{k.doingPct}%</small></div>
            <div className="is-stuck"><em>รอดำเนินการ / ค้าง</em><strong>{k.stuck}</strong><small>{k.stuckPct}%</small></div>
          </div>
        </header>
        <div className="cap-body">
          <section className="cap-analysis">
            {s.change ? <Block lines={[s.title.replace(/^📊 สรุปประจำวัน : /, '📊 '), ...s.change.map((l) => l)]} /> : <p className="cap-empty">ยังไม่มีรายงานประจำวัน – อัปโหลดไฟล์ CMMS ก่อน</p>}
            <Block lines={s.overview} />
            <Block lines={s.p1} />
            <Block lines={s.warn} tone="is-warn" />
            <Block lines={s.act} tone="is-act" />
          </section>
          <section className="cap-top5">
            {plants.map((p) => {
              // Every unfinished job: BD (top 5 by rank, then the folded open ones), then the other-priority follow-ups.
              const openOf = (k) => { const l = p.lists.find((x) => x.k === k); return l ? [...l.top, ...l.rest.slice(0, l.moreOpen)] : []; };
              const open = openOf('risk');
              // A follow-up already tracked as a BD job (same WO or same equipment) is shown and counted once.
              const bdAll = (() => { const l = p.lists.find((x) => x.k === 'risk'); return l ? [...l.top, ...l.rest] : []; })();
              const otherAll = openOf('other');
              const other = otherAll.filter((o) => !bdAll.some((b) => similarJob(b.job, o.job)));
              const dup = otherAll.length - other.length;
              const n = open.length + other.length + (other.length ? 1 : 0);
              const row = (r, i, all, num = r.rank) => (
                <li key={r.job.id}>
                  <span className="cap-rank">{num}</span>
                  <span className="cap-issue">{r.job.wo ? `${r.job.wo} ` : ''}{r.job.issue}</span>
                  <span className="cap-pct">{Number(r.job.progress) || 0}%</span>
                  <span className="cap-due" style={{ color: r.timeColor }}>{r.cmms?.closed ? 'ปิดใน CMMS แล้ว' : r.timeText}</span>
                  {r.blocker.key !== 'none' && <span className="cap-chip" style={{ background: r.blocker.solid, color: r.blocker.fg }}>{r.blocker.label}</span>}
                </li>
              );
              return (
                <div className={`cap-plant${n > 6 ? ' is-dense' : ''}`} key={p.id} style={{ '--pc': p.color, '--rows': Math.max(5, n) }}>
                  <h3>โรงไฟฟ้า {p.id} <span>งานความเสี่ยงเครื่องจักร (BD) ที่ยังไม่เสร็จ {open.length} งาน · สำเร็จ {p.pct}%</span></h3>
                  {open.length ? <ol>{open.map(row)}</ol> : <p className="cap-empty">ไม่มีงานค้างในรายการ BD</p>}
                  {!other.length && dup > 0 && <p className="cap-empty">งานติดตาม Priority อื่นๆ ซ้ำกับงาน BD ทั้งหมด ({dup} งาน)</p>}
                  {other.length > 0 && (
                    <>
                      <h4 className="cap-sub">งานติดตาม Priority อื่นๆ {other.length} งาน <span>(ไม่นับใน P1{dup ? ` · ไม่แสดง ${dup} งานที่ซ้ำกับ BD` : ''})</span></h4>
                      <ol className="is-other">{other.map((r, i) => row(r, i, other, i + 1))}</ol>
                    </>
                  )}
                </div>
              );
            })}
          </section>
        </div>
        <footer className="cap-foot">ข้อมูลจาก CMMS{fileName ? ` (${fileName})` : ''} · Right Work · Right Priority · Better Decision</footer>
      </div>
    </div>
  );
}
