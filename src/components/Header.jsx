import { useRef } from 'react';
import Icon from '../lib/icons.jsx';
import { hhmm, thD } from '../lib/dates.js';

export function Header({ now, updatedAt, updatedBy, editMode, canEdit, readOnly, readOnlyText, onToggleEdit }) {
  const up = updatedAt ? new Date(updatedAt) : null;
  return (
    <header className="app-header">
      <div className="brand">
        <div className="brand-mark"><Icon name="factory" /></div>
        <div className="brand-text">
          <h1 className="brand-title"><span className="brand-hot">TOP5</span> MAINTENANCE DASHBOARD PP561011</h1>
          <div className="brand-sub">สรุปสถานะงานซ่อมเร่งด่วน (Priority 1) · โรงไฟฟ้า 5, 10, 6 และ 11</div>
        </div>
      </div>
      <div className="header-actions">
        <div className="date-chip">
          <span className="date-chip-icon"><Icon name="calendar" /></span>
          <div className="date-chip-text">
            <span className="date-chip-now">{thD(now)} {now.getFullYear() + 543} · {hhmm(now)} น.</span>
            <span className="date-chip-updated">
              {up ? `อัปเดตล่าสุด ${thD(up)} ${hhmm(up)} น.${updatedBy ? ` · ${updatedBy}` : ''}` : 'ยังไม่มีการอัปเดต'}
            </span>
          </div>
        </div>
        {canEdit && (
          <button type="button" className={`edit-toggle${editMode ? ' is-on' : ''}`} onClick={onToggleEdit}>
            <span className="ico"><Icon name="pencil" /></span>
            {editMode ? 'เสร็จสิ้นการแก้ไข' : 'อัปเดตงานประจำวัน'}
          </button>
        )}
        {readOnly && <span className="readonly-chip">{readOnlyText || 'ดูอย่างเดียว'}</span>}
      </div>
    </header>
  );
}

export function EditBar({ shared, closeCount = 0, onCloseCmms, dupeCount = 0, onExportExcel, onExport, onImportFile, onUploadBacklog, onUploadHistory, onDedupe, onTestLine, onReset }) {
  const fileRef = useRef(null);
  const backlogRef = useRef(null);
  return (
    <div className="edit-bar">
      <span>
        โหมดแก้ไข · คลิกที่งานเพื่ออัปเดตความคืบหน้า คลิกกล่อง "ผลกระทบ" เพื่อแก้ข้อความ ·{' '}
        {shared ? 'กดบันทึกแล้วทุกคนที่เปิดลิงก์นี้จะเห็นทันที' : 'ข้อมูลบันทึกในเครื่องนี้อัตโนมัติ'}
      </span>
      <div className="edit-bar-actions">
        <button type="button" className="pill-btn" onClick={onExportExcel} title="ใช้เป็นแม่แบบกรอกข้อมูลได้"><span className="ico"><Icon name="download" /></span>ส่งออก Excel</button>
        <button type="button" className="pill-btn" onClick={() => fileRef.current?.click()} title="ไฟล์ Excel (.xlsx) หรือไฟล์สำรอง (.json)"><span className="ico"><Icon name="upload" /></span>นำเข้า Excel</button>
        <button type="button" className="pill-btn is-cmms" onClick={() => backlogRef.current?.click()} title="ไฟล์ List of Work Orders ที่ export จาก CMMS"><span className="ico"><Icon name="upload" /></span>อัปโหลด WO Backlog (CMMS)</button>
        <input
          id="backlog-file"
          ref={backlogRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onUploadBacklog(f); }}
        />
        <button type="button" className="pill-btn" onClick={onExport} title="รวมรูปหน้างาน ใช้กู้คืนข้อมูลทั้งหมด"><span className="ico"><Icon name="download" /></span>{shared ? 'สำรองข้อมูล (.json)' : 'ส่งออกไฟล์ (แชร์ทีม)'}</button>
        {closeCount > 0 && onCloseCmms && (
          <button type="button" className="pill-btn" onClick={onCloseCmms} title="งาน Top 5 ที่ WO ปิด/เสร็จใน CMMS แล้ว แต่ยังไม่ได้กดเสร็จ">ปิดงานตาม CMMS<span className="count">{closeCount}</span></button>
        )}
        <button type="button" className="pill-btn" onClick={onDedupe} title="รวมงาน Top 5 ที่เลข WO ซ้ำกันให้เหลืองานเดียว">ลบงานซ้ำ{dupeCount > 0 && <span className="count">{dupeCount}</span>}</button>
        {onUploadHistory && (
          <>
            <button type="button" className="pill-btn" onClick={() => document.getElementById('hist-file')?.click()} title="ไฟล์ CMMS ของ WO P1 ทั้งปี (ทุกสถานะ รวม CLOSE) ใช้คำนวณผลงานสะสม">นำเข้าฐานข้อมูลประวัติ</button>
            <input id="hist-file" type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUploadHistory(f); }} />
          </>
        )}
        {onTestLine && <button type="button" className="pill-btn" onClick={onTestLine} title="ส่งสรุปล่าสุดเข้า LINE ของผู้ดูแลเพื่อทดสอบ">ทดสอบส่ง LINE</button>}
        {onReset && <button type="button" className="pill-btn is-danger" onClick={onReset}>คืนค่าข้อมูลตัวอย่าง</button>}
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) onImportFile(f);
          }}
        />
      </div>
    </div>
  );
}
