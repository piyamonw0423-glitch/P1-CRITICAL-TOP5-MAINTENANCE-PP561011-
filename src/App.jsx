import { useCallback, useEffect, useMemo, useState } from 'react';
import { EditBar, Header } from './components/Header.jsx';
import { FilterSelect, Highlights, KpiRow } from './components/Summary.jsx';
import PlantCard from './components/PlantCard.jsx';
import { BlockerSummary, TrendPanel } from './components/Insights.jsx';
import { CloseFromCmmsDialog, ImpactModal, JobModal, Lightbox } from './components/Modals.jsx';
import { ConfirmDialog, PasswordDialog, Toast } from './components/Feedback.jsx';
import { EmptyState, StatusPanel } from './components/States.jsx';
import { FILTERS, MAX_JOBS_PER_PLANT, listOf } from './lib/data.js';
import { TH_M, iso, today0 } from './lib/dates.js';
import { dashboardView } from './lib/view.js';
import { readLocalBackup, useDashboardStore } from './lib/store.js';
import BacklogDashboard, { PageTabs } from './components/BacklogDashboard.jsx';
import { buildBacklogWorkbook, buildWorkbook, parseWorkbook } from './lib/excel.js';
import ExcelImportDialog from './components/ExcelImport.jsx';
import { BacklogPanel, BacklogUploadDialog } from './components/Backlog.jsx';
import { cmmsClosedJobs, fileAsOf, histRowsFrom, isTrackedRow, jobFromWo, latestDateIn, normWo, parseBacklogWorkbook } from './lib/cmms.js';
import { findDuplicates } from './lib/dedupe.js';
import DuplicatesDialog from './components/Duplicates.jsx';
import { BulkDeleteDialog, SelectBar } from './components/Selection.jsx';
import DailyReport from './components/Report.jsx';
import CaptureBoard from './components/Capture.jsx';
import { analysisText } from './lib/analysis.js';
import HistoryReport, { HistUploadDialog } from './components/HistoryReport.jsx';

// The selected view lives in ?view= so a filtered dashboard can be bookmarked or shared.
const readView = () => {
  let v = null;
  try { v = new URLSearchParams(window.location.search).get('view'); } catch { /* no query access */ }
  return FILTERS.some((f) => f.k === v) ? v : 'all';
};

const ERROR_TEXT = {
  line_not_configured: 'ยังไม่ได้ตั้งค่า LINE (LINE_CHANNEL_ACCESS_TOKEN และ LINE_TO ใน Cloudflare)',
  line_failed: 'ส่ง LINE ไม่สำเร็จ ตรวจ token / LINE_TO และว่าได้เพิ่ม LINE OA เป็นเพื่อนแล้ว',
  invalid_argument: 'คุณไม่มีสิทธิ์แก้ไขข้อมูลในหน้านี้ ขอสิทธิ์ผู้แก้ไขจากเจ้าของหน้า',
  quota_exceeded: 'พื้นที่จัดเก็บเต็ม กรุณาลบรูปเก่าบางรูปแล้วลองใหม่',
  resource_exhausted: 'บันทึกถี่เกินไป รอสักครู่แล้วลองใหม่',
  bad_request: 'ข้อมูลไม่ครบหรือไม่ถูกต้อง ตรวจสอบช่องที่กรอกแล้วลองใหม่',
  wrong_key: 'รหัสผ่านทีมไม่ถูกต้องหรือถูกเปลี่ยนแล้ว กดอัปเดตงานประจำวันแล้วใส่รหัสใหม่',
  read_only: 'บัญชีนี้ดูได้อย่างเดียว ขอสิทธิ์แก้ไขจากผู้ดูแลแดชบอร์ด',
  no_password: 'ผู้ดูแลยังไม่ได้ตั้งรหัสทีม (EDIT_PASSWORD) เว็บจึงเป็นแบบดูอย่างเดียว',
  duplicate_wo: 'เลข WO นี้มีอยู่แล้วใน Top 5 — แก้งานเดิมแทนการเพิ่มซ้ำ',
  plant_full: `โรงนี้มีงานครบ ${MAX_JOBS_PER_PLANT} งานแล้ว ลบหรือแก้งานเดิมแทนการเพิ่มใหม่`,
};
const errorText = (e) => ERROR_TEXT[e?.code] || `บันทึกไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่${e?.detail ? ` (${e.detail})` : ''}`;

export default function App() {
  const store = useDashboardStore();
  const { data, status, canWrite } = store;
  const [editMode, setEditMode] = useState(false);
  const [modal, setModal] = useState(null); // { type: 'job', job } | { type: 'plant', pid }
  const [lightbox, setLightbox] = useState(null);
  const [filter, setFilter] = useState(readView);
  const [now, setNow] = useState(() => new Date());
  const [ask, setAsk] = useState(null); // { message, confirmLabel, onConfirm }
  const [toast, setToast] = useState(null); // { text, error? }
  const [busy, setBusy] = useState(false);
  const [backup] = useState(readLocalBackup);
  const [askKey, setAskKey] = useState(false);
  const [excel, setExcel] = useState(null); // { fileName, parsed } while previewing an Excel import
  const [capture, setCapture] = useState(false); // one-screen board for screenshots
  const [closeCmms, setCloseCmms] = useState(null); // [{ job, row, group, status }] offered after a CMMS upload
  const [closeProg, setCloseProg] = useState(null);
  const [backlogUp, setBacklogUp] = useState(null); // { fileName, parsed } while previewing a CMMS upload
  const [histUp, setHistUp] = useState(null); // { fileName, rows, skipped } while previewing a history import
  const [backlogFocus, setBacklogFocus] = useState(null); // { plant, n } to open the WO list on one plant
  const [dedupe, setDedupe] = useState(null); // duplicate groups while the remove-duplicates dialog is open
  const [dedupeProg, setDedupeProg] = useState(null); // { done, total, error? } while deleting duplicates
  const [selected, setSelected] = useState(() => new Set()); // ticked Top 5 job ids (edit mode)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkProg, setBulkProg] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status !== 'connecting') return undefined;
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, [status]);

  // After saving, briefly highlight the job and bring it into view so the change is easy to spot.
  useEffect(() => {
    if (!flashId) return undefined;
    const raf = requestAnimationFrame(() => document.getElementById(`job-${flashId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    const t = setTimeout(() => setFlashId(null), 3000);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [flashId]);
  const clearToast = useCallback(() => setToast(null), []);
  const closeAsk = useCallback(() => setAsk(null), []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (filter === 'all') url.searchParams.delete('view');
      else url.searchParams.set('view', filter);
      window.history.replaceState(null, '', url);
    } catch { /* sandboxed frames may refuse history updates */ }
  }, [filter]);

  // Leave edit mode if the platform says this viewer cannot write.
  useEffect(() => { if (canWrite === false) setEditMode(false); }, [canWrite]);
  useEffect(() => { if (!editMode) setSelected(new Set()); }, [editMode]);

  const t = today0();
  const tKey = iso(t);
  // Recompute when the calendar day rolls over (t is derived from tKey).
  // Only the team's own WO_Worklocation codes are shown (older uploads may still hold other codes until cleaned).
  const backlog = useMemo(() => (store.backlog ? { ...store.backlog, rows: (store.backlog.rows || []).filter(isTrackedRow) } : store.backlog), [store.backlog]);
  const view = useMemo(() => dashboardView(data, filter, t, backlog), [data, filter, tKey, backlog]);
  const dupeGroups = useMemo(() => findDuplicates(data.jobs), [data.jobs]);
  // Top 5 jobs still open although their WO is finished/closed in the latest CMMS file (approach C: offer, team confirms).
  const cmmsDone = useMemo(() => (backlog?.rows ? cmmsClosedJobs(data.jobs, backlog.rows) : []), [data.jobs, backlog]);
  const closeFromCmms = async (items) => {
    setBusy(true);
    setCloseProg({ done: 0, total: items.length });
    try {
      for (let i = 0; i < items.length; i++) {
        const { job, row, status } = items[i];
        const note = `ปิดตาม CMMS (${status}) ${iso(t)}`;
        await store.saveJob({ ...job, wo: job.wo || row.wo, status: 'done', progress: 100, note: job.note ? `${job.note} · ${note}` : note });
        setCloseProg({ done: i + 1, total: items.length });
      }
      setCloseCmms(null);
      setCloseProg(null);
      setToast({ text: `ปิดงาน Top 5 ตาม CMMS แล้ว ${items.length} งาน · งานลำดับถัดไปเลื่อนขึ้นแทน` });
    } catch (e) {
      setCloseProg((p) => ({ ...(p || { done: 0, total: items.length }), error: errorText(e) }));
      if (e?.code === 'wrong_key') setAskKey(true);
    } finally {
      setBusy(false);
    }
  };
  const trackedWos = useMemo(() => new Set(data.jobs.filter((j) => j.wo).map((j) => normWo(j.wo))), [data.jobs]);

  // Run a store write; close dialogs and toast on success, keep the form open on failure.
  const selectJobs = (ids, on) => setSelected((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });

  // Deletes many jobs with progress; on failure keeps the dialog open with how far it got and why.
  // Retrying is safe: deleting a job that is already gone is a no-op on every backend.
  const removeMany = async (ids, setProg, okText) => {
    setBusy(true);
    setProg({ done: 0, total: ids.length });
    try {
      await store.deleteJobs(ids, (done, total) => setProg({ done, total }));
      setProg(null);
      setToast({ text: okText });
      return true;
    } catch (e) {
      setProg((p) => ({ ...(p || { done: 0, total: ids.length }), error: errorText(e) }));
      if (e?.code === 'wrong_key') setAskKey(true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const res = await fn();
      setModal(null);
      setAsk(null);
      setToast({ text: typeof okText === 'function' ? okText(res) : okText });
      return true;
    } catch (e) {
      setAsk(null);
      setToast({ text: errorText(e), error: true });
      if (e?.code === 'wrong_key') setAskKey(true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Next rank at the bottom of one plant's list.
  const nextRank = (pid, list) => 1 + Math.max(0, ...data.jobs.filter((j) => j.plant === pid && listOf(j) === list).map((j) => j.rank || 0));

  const openNew = (pid, list = 'risk') => {
    const e = new Date(t);
    e.setDate(e.getDate() + 7);
    setModal({
      type: 'job',
      job: { id: null, wo: '', plant: pid, list, rank: nextRank(pid, list), issue: '', action: '', owner: '', team: '', start: iso(t), end: iso(e), progress: 0, status: 'pending', blocker: 'none', note: '', photos: [] },
    });
  };

  const deleteJob = (id) => setAsk({
    message: 'ลบงานนี้? ลบแล้วกู้คืนไม่ได้',
    confirmLabel: 'ลบงาน',
    onConfirm: () => run(() => store.deleteJob(id), 'ลบงานแล้ว'),
  });

  const exportData = async () => {
    const filename = `P1-dashboard-${iso(t)}.json`;
    // Photos served by link (server builds) are embedded so the file is a complete backup.
    const embed = async (ph) => {
      if (ph.src.startsWith('data:')) return { src: ph.src, date: ph.date };
      const blob = await (await fetch(ph.src)).blob();
      const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
      return { src, date: ph.date };
    };
    let full = data;
    try {
      full = { ...data, jobs: await Promise.all(data.jobs.map(async (j) => ({ ...j, photos: await Promise.all((j.photos || []).map(embed)) }))) };
    } catch {
      setToast({ text: 'โหลดรูปบางรูปไม่สำเร็จ ไฟล์ที่ส่งออกจะไม่มีรูป', error: true });
      full = { ...data, jobs: data.jobs.map((j) => ({ ...j, photos: (j.photos || []).filter((ph) => ph.src.startsWith('data:')) })) };
    }
    await saveFile(filename, new Blob([JSON.stringify(full, null, 2)], { type: 'application/json' }));
  };

  // Hand a generated file to the viewer. Inside a claude.ai artifact, downloads go through its save prompt.
  const saveFile = async (filename, blob) => {
    const downloads = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (downloads) {
      try {
        await downloads.save({ filename, data: blob });
        setToast({ text: `ส่งออกไฟล์ ${filename} แล้ว` });
      } catch (e) {
        if (e?.code !== 'declined') setToast({ text: 'ส่งออกไฟล์ไม่สำเร็จ ลองใหม่อีกครั้ง', error: true });
      }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const downloadBacklog = async (rows) => {
    try {
      await saveFile(`WO-Backlog-P1-${iso(t)}.xlsx`, await buildBacklogWorkbook(rows));
    } catch {
      setToast({ text: 'สร้างไฟล์ Excel ไม่สำเร็จ ลองใหม่อีกครั้ง', error: true });
    }
  };

  // Two pages without a router: the Top 5 dashboard and the WO Backlog summary (#wo-dashboard, linkable).
  const [page, setPage] = useState(() => (typeof location !== 'undefined' && location.hash === '#wo-dashboard' ? 'wo' : 'main'));
  const goPage = (p) => {
    setPage(p);
    try { history.replaceState(null, '', p === 'wo' ? '#wo-dashboard' : location.pathname + location.search); } catch { /* sandboxed */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exportExcel = async () => {
    try {
      await saveFile(`P1-dashboard-${iso(t)}.xlsx`, await buildWorkbook(data));
    } catch {
      setToast({ text: 'สร้างไฟล์ Excel ไม่สำเร็จ ลองใหม่อีกครั้ง', error: true });
    }
  };

  const importParsed = (d) => run(() => store.importData(d), `นำเข้า ${d.jobs.length} งานแล้ว`);

  const uploadBacklogFile = async (f) => {
    try {
      setBacklogUp({ fileName: f.name, parsed: await parseBacklogWorkbook(f) });
    } catch (e) {
      setToast({ text: `อ่านไฟล์ WO Backlog ไม่ได้: ${e?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`, error: true });
    }
  };

  // Yearly history export (all statuses, CLOSE included): same CMMS layout as the daily file.
  const uploadHistoryFile = async (f) => {
    try {
      const parsed = await parseBacklogWorkbook(f);
      setHistUp({ fileName: f.name, rows: histRowsFrom(parsed.rows), skipped: parsed.skipped });
    } catch (e) {
      setToast({ text: `อ่านไฟล์ประวัติไม่ได้: ${e?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`, error: true });
    }
  };

  // Add a CMMS WO to Top 5: prefill the job form (the plant limit and password still apply).
  const trackWo = (row, list = 'risk') => {
    const existing = data.jobs.find((j) => j.wo && normWo(j.wo) === normWo(row.wo));
    if (existing) { setFlashId(existing.id); return; }
    if (data.jobs.filter((j) => j.plant === row.plant).length >= MAX_JOBS_PER_PLANT) {
      setToast({ text: `โรงไฟฟ้า ${row.plant} มีงานครบ ${MAX_JOBS_PER_PLANT} งานแล้ว ลบหรือปิดงานเดิมก่อน`, error: true });
      return;
    }
    // Goes to the machine-risk list by default (daily tab passes 'daily'); the form lets the user switch.
    setModal({ type: 'job', job: { ...jobFromWo(row, t, nextRank(row.plant, list)), list } });
  };

  const importFile = async (f) => {
    if (/\.xlsx$/i.test(f.name)) {
      try {
        setExcel({ fileName: f.name, parsed: await parseWorkbook(f) });
      } catch (e) {
        // Not our template — maybe the CMMS work-order export.
        try { setBacklogUp({ fileName: f.name, parsed: await parseBacklogWorkbook(f) }); return; } catch { /* fall through */ }
        setToast({ text: `อ่านไฟล์ Excel ไม่ได้: ${e?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`, error: true });
      }
      return;
    }
    if (/\.xls$/i.test(f.name)) {
      setToast({ text: 'รองรับเฉพาะ .xlsx — ใน Excel ให้ "บันทึกเป็น" Excel Workbook (.xlsx) ก่อน', error: true });
      return;
    }
    return f.text().then((txt) => {
      let d;
      try {
        d = JSON.parse(txt);
        if (!Array.isArray(d.jobs)) throw new Error('missing jobs');
      } catch {
        setToast({ text: 'ไฟล์ไม่ถูกต้อง ต้องเป็นไฟล์ .json ที่ส่งออกจากแดชบอร์ดนี้', error: true });
        return;
      }
      setAsk({
        message: `นำเข้า ${d.jobs.length} งานจากไฟล์? งานที่มีรหัสเดียวกันจะถูกแทนที่`,
        confirmLabel: 'นำเข้า',
        onConfirm: () => importParsed(d),
      });
    });
  };

  const resetData = store.resetSample
    ? () => setAsk({
      message: 'คืนค่าข้อมูลตัวอย่าง? ข้อมูลที่แก้ไขในเครื่องนี้จะหายไป',
      confirmLabel: 'คืนค่าข้อมูล',
      onConfirm: () => run(store.resetSample, 'คืนค่าข้อมูลตัวอย่างแล้ว'),
    })
    : null;

  const scopeLabel = view.ids.length === 4 ? 'ทั้ง 4 โรง' : ` · ${view.filter.label}`;
  const ready = status === 'ready';
  // Ticked jobs that still exist (another user may have deleted some meanwhile).
  const selectedJobs = data.jobs.filter((j) => selected.has(j.id));
  // The start screen only when there is nothing at all; with a CMMS backlog the dashboard stays (Top 5 can be empty).
  const empty = ready && data.jobs.length === 0 && !store.backlog?.rows?.length && !data.backlogAt;

  return (
    <div className="app">
      <Header
        now={now}
        updatedAt={data.updatedAt}
        updatedBy={store.whoUpdated}
        editMode={editMode}
        canEdit={ready && canWrite !== false}
        readOnly={ready && canWrite === false}
        readOnlyText={store.setup === 'no_password' ? 'ดูอย่างเดียว · ยังไม่ได้ตั้งรหัสทีม' : undefined}
        onToggleEdit={() => {
          if (!editMode && store.needsKey) setAskKey(true);
          else setEditMode((v) => !v);
        }}
      />
      {editMode && <EditBar shared={store.shared} onExportExcel={exportExcel} onExport={exportData} onImportFile={importFile} onUploadBacklog={uploadBacklogFile} onReset={resetData}
        dupeCount={dupeGroups.reduce((n, g) => n + g.remove.length, 0)} onDedupe={() => setDedupe(dupeGroups)}
        onUploadHistory={store.uploadHistory ? uploadHistoryFile : null}
        onTestLine={store.line ? () => run(() => store.testLine(view.ids), `ส่งข้อความทดสอบเข้า LINE แล้ว · ${view.filter.label}`) : null}
        closeCount={cmmsDone.length} onCloseCmms={() => setCloseCmms(cmmsDone)} />}

      <main className="main">
        {status === 'connecting' && (
          <StatusPanel
            title="กำลังโหลดข้อมูลล่าสุด…"
            text={slow ? 'กำลังเชื่อมต่อฐานข้อมูล ถ้าไม่มีคนใช้มาสักพัก ครั้งแรกอาจใช้เวลา 5–20 วินาที' : undefined}
          />
        )}
        {status === 'unavailable' && (
          <StatusPanel
            title="ยังเปิดข้อมูลแดชบอร์ดไม่ได้"
            text={store.unavailableText}
          />
        )}
        {empty && (
          <EmptyState
            canWrite={canWrite !== false}
            backupCount={backup?.jobs.length || 0}
            busy={busy}
            onStart={() => { if (store.needsKey) { setAskKey(true); return; } setEditMode(true); openNew(5); }}
            onMigrate={() => importParsed(backup)}
            onImportFile={importFile}
          />
        )}

        {ready && !empty && (
          <>
            <PageTabs page={page} onChange={goPage} />
            <div className="cap-filter">
              <FilterSelect value={filter} color={view.color} onChange={setFilter} />
              {page !== 'wo' && <button type="button" className="pill-btn" onClick={() => setCapture(true)} title="กระดานหน้าเดียวสัดส่วน 16:9 ของโรงที่เลือก สำหรับแคปภาพส่ง LINE / ประชุม">📸 โหมดแคปหน้าจอ</button>}
            </div>
            {page === 'wo' ? (
              <>
                <BacklogDashboard backlog={backlog} ids={view.ids} today={t} plantLabel={view.filter.label}
                  onUpload={editMode ? () => document.getElementById('backlog-file')?.click() : null} />
                <BacklogPanel
                  backlog={backlog}
                  ids={view.ids}
                  edit={editMode}
                  tracked={trackedWos}
                  today={t}
                  focus={backlogFocus}
                  onTrack={trackWo}
                  onUpload={() => document.getElementById('backlog-file')?.click()}
                  onDownload={downloadBacklog}
                />
              </>
            ) : (
              <>

              <div className="summary">
                <KpiRow kpi={view.kpi} />
                <Highlights items={view.highlights} />
              </div>

              <div className="groups">
                {view.groups.map((g) => (
                  <section key={g.k} className="group">
                    <div className="group-head">
                      <h2 className="group-title">{g.title}</h2>
                      <span className="group-note">{g.note}</span>
                    </div>
                    <div className="group-plants">
                      {g.plants.map((p) => (
                        <PlantCard
                          key={p.id}
                          p={p}
                          edit={editMode}
                          flashId={flashId}
                          selected={selected}
                          onSelect={selectJobs}
                          onEditJob={(job) => setModal({ type: 'job', job })}
                          onAddJob={(list) => openNew(p.id, list)}
                          onTrackDaily={(row) => trackWo(row, 'daily')}
                          onReorder={(ids) => { if (!busy) run(() => store.reorderJobs(ids), 'จัดอันดับแล้ว'); }}
                          onEditImpact={() => setModal({ type: 'plant', pid: p.id })}
                          onPhoto={setLightbox}
                          onOpenBacklog={(plant) => setBacklogFocus({ plant, n: Date.now() })}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>

              <HistoryReport wohist={store.wohist} ids={view.ids} today={t} plantLabel={view.filter.label} edit={editMode} onImport={() => document.getElementById('hist-file')?.click()} />

              <DailyReport stats={store.stats} backlog={backlog} ids={view.ids} today={t} plantLabel={view.filter.label} jobs={data.jobs} />

              <BacklogPanel
                backlog={backlog}
                ids={view.ids}
                edit={editMode}
                tracked={trackedWos}
                today={t}
                focus={backlogFocus}
                onTrack={trackWo}
                onUpload={() => document.getElementById('backlog-file')?.click()}
                onDownload={downloadBacklog}
              />

              <div className="insights">
                <BlockerSummary items={view.blockers} scopeLabel={scopeLabel} />
                <TrendPanel hist={view.history} />
              </div>
              </>
            )}
          </>
        )}
      </main>

      {editMode && selectedJobs.length > 0 && !bulkOpen && (
        <SelectBar count={selectedJobs.length} onClear={() => setSelected(new Set())} onDelete={() => setBulkOpen(true)} />
      )}

      <footer className="app-footer">
        <span className="app-footer-quote">“ซ่อมให้ทัน ลดความเสี่ยง รักษาความพร้อมของโรงไฟฟ้า”</span>
        <span className="app-footer-note">% สำเร็จ = งานเสร็จ ÷ งาน P1 ทั้งหมดของโรง · ค้าง = ยังไม่เริ่ม หรือ เกินกำหนด</span>
      </footer>

      {modal?.type === 'job' && (
        <JobModal
          initial={modal.job}
          jobs={data.jobs}
          cmmsOf={backlog?.rows ? (wo) => backlog.rows.find((r) => normWo(r.wo) === normWo(wo)) || null : null}
          busy={busy}
          onSave={async (job) => {
            await run(() => store.saveJob(job), job.status === 'done' ? 'บันทึกแล้ว · งานที่เสร็จแล้วย้ายไปอยู่ท้ายรายการของโรง' : 'บันทึกแล้ว');
            setFlashId(job.id);
          }}
          onDelete={() => deleteJob(modal.job.id)}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'plant' && (
        <ImpactModal
          pid={modal.pid}
          busy={busy}
          impact={data.plants[modal.pid]?.impact || []}
          onSave={(impact) => run(() => store.saveImpact(modal.pid, impact), 'บันทึกแล้ว')}
          onClose={() => setModal(null)}
        />
      )}
      {capture && (() => {
        const days = store.stats || [];
        const cur = days.at(-1) || null;
        const text = analysisText({ cur, prev: days.length > 1 ? days.at(-2) : null, backlog, today: t, latest: true, jobs: data.jobs, ids: view.ids });
        return <CaptureBoard view={view} text={cur ? text : ''} dateLabel={`ข้อมูล ณ ${t.getDate()} ${TH_M[t.getMonth()]} ${t.getFullYear() + 543}`} fileName={backlog?.fileName} onClose={() => setCapture(false)} />;
      })()}
      {closeCmms && closeCmms.length > 0 && (
        <CloseFromCmmsDialog items={closeCmms} busy={busy} progress={closeProg} onConfirm={closeFromCmms} onClose={() => { if (!busy) { setCloseCmms(null); setCloseProg(null); } }} />
      )}
      {lightbox && <Lightbox {...lightbox} onClose={() => setLightbox(null)} />}
      {ask && <ConfirmDialog {...ask} busy={busy} onCancel={closeAsk} />}
      {backlogUp && (
        <BacklogUploadDialog
          {...backlogUp}
          current={store.backlog}
          today={t}
          busy={busy}
          onCancel={() => setBacklogUp(null)}
          onConfirm={async (merge, baseline) => {
            const msg = baseline
              ? `ตั้ง Baseline วันที่ ${baseline} แล้ว · ${merge.rows.length} WO · ไฟล์ถัดไปจะเทียบกับไฟล์นี้`
              : store.backlog
              ? `อัปเดต WO Backlog แล้ว · ใหม่ ${merge.added} · สถานะเปลี่ยน ${merge.changed.length}${merge.removed ? ` · ลบ ${merge.removed}` : ''}`
              : `อัปโหลด WO Backlog แล้ว · ${merge.rows.length} WO`;
            const lineNote = { sent: ` · ส่งสรุปเข้า LINE แล้ว (${view.filter.label})`, failed: ' · ส่ง LINE ไม่สำเร็จ (ตรวจ token/LINE_TO)' };
            const ok = await run(() => store.uploadBacklog({ ids: view.ids, fileName: backlogUp.fileName, rows: merge.rows, fileDate: fileAsOf(backlogUp.fileName, backlogUp.parsed.rows), ...(baseline ? { baseline } : {}) }), (res) => msg + (res?.hist === 'skipped' ? ' · ไฟล์นี้เก่ากว่าฐานข้อมูลประวัติ จึงไม่ได้อัปเดตฐาน' : res?.hist === 'synced' ? ' · อัปเดตฐานข้อมูลประวัติแล้ว' : '') + (lineNote[res?.line] || ''));
            setBacklogUp(null);
            if (ok && !baseline) { const items = cmmsClosedJobs(data.jobs, merge.rows.filter(isTrackedRow)); if (items.length) setCloseCmms(items); }
          }}
        />
      )}
      {histUp && (
        <HistUploadDialog
          {...histUp}
          current={store.wohist}
          busy={busy}
          onCancel={() => setHistUp(null)}
          onConfirm={async () => {
            await run(() => store.uploadHistory({ fileName: histUp.fileName, rows: histUp.rows, asOf: latestDateIn(histUp.rows) }), `นำเข้าฐานข้อมูลประวัติแล้ว · ${histUp.rows.length.toLocaleString()} WO`);
            setHistUp(null);
          }}
        />
      )}
      {dedupe && (
        <DuplicatesDialog
          groups={dedupe}
          busy={busy}
          progress={dedupeProg}
          onCancel={() => { if (!busy) { setDedupe(null); setDedupeProg(null); } }}
          onConfirm={async () => {
            const ids = dedupe.flatMap((g) => g.remove.map((j) => j.id));
            if (await removeMany(ids, setDedupeProg, `ลบงานซ้ำแล้ว ${ids.length} งาน`)) setDedupe(null);
          }}
        />
      )}
      {bulkOpen && (
        <BulkDeleteDialog
          jobs={selectedJobs}
          busy={busy}
          progress={bulkProg}
          onCancel={() => { if (!busy) { setBulkOpen(false); setBulkProg(null); } }}
          onConfirm={async () => {
            const ids = selectedJobs.map((j) => j.id);
            if (await removeMany(ids, setBulkProg, `ลบแล้ว ${ids.length} งาน`)) { setBulkOpen(false); setSelected(new Set()); }
          }}
        />
      )}
      {excel && (
        <ExcelImportDialog
          {...excel}
          current={data}
          busy={busy}
          onCancel={() => setExcel(null)}
          onConfirm={async (d, plan) => {
            await run(() => store.importData(d), `นำเข้าจาก Excel แล้ว · เพิ่ม ${plan.added} · อัปเดต ${plan.updated}${d.replace ? ` · ลบ ${plan.removed}` : ''}`);
            setExcel(null);
          }}
        />
      )}
      {askKey && (
        <PasswordDialog
          onCancel={() => setAskKey(false)}
          onSubmit={async (key) => {
            try {
              await store.unlock(key);
              setAskKey(false);
              setEditMode(true);
              return '';
            } catch (e) {
              return e?.code === 'wrong_key' ? 'รหัสผ่านไม่ถูกต้อง' : errorText(e);
            }
          }}
        />
      )}
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}
