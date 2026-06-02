import React, { memo, useState, useRef, useEffect, useCallback } from "react";
import { useLanguage } from "../i18n/LanguageContext";

/**
 * 类别编辑器 — 可编辑表格，中英文双列显示
 * Classes Editor — editable table with bilingual columns
 *
 * Props:
 *   classCount   - 类别总数
 *   initialEn    - 初始英文类别数组
 *   initialZh    - 初始中文类别数组
 *   onSave       - 保存回调 (enArr, zhArr) => void
 *   onClose      - 关闭回调
 *   onReset      - 重置回调（恢复内置类别）
 */
const ClassesEditor = memo(function ClassesEditor({
  classCount,
  initialEn,
  initialZh,
  onSave,
  onClose,
  onReset,
}) {
  const { t } = useLanguage();

  // ─── scroll lock ───────────────────────────────
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // 将初始值填充到完整长度
  const padToCount = (arr, count) => {
    const result = [];
    for (let i = 0; i < count; i++) {
      result.push(arr?.[i] ?? String(i));
    }
    return result;
  };

  const [enRows, setEnRows] = useState(() => padToCount(initialEn, classCount));
  const [zhRows, setZhRows] = useState(() => padToCount(initialZh, classCount));
  const fileInputRef = useRef(null);

  const inputClass =
    "w-full p-2 text-sm rounded bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 outline-none transition-colors font-mono";
  const headerClass =
    "text-gray-400 text-xs uppercase tracking-wider font-semibold sticky top-0 bg-gray-900 z-10 p-3";

  /** 处理纵向批量粘贴：将多行/多列文本解析为行 */
  const handleBulkPaste = useCallback((e, targetCol, rowIndex) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;

    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
    if (lines.length === 0) return;

    const hasTabs = lines[0].includes("\t");
    const col0 = hasTabs ? lines.map((l) => l.split("\t")[0]?.trim() ?? "") : lines;
    const col1 = hasTabs ? lines.map((l) => l.split("\t")[1]?.trim() ?? "") : [];

    if (col1.length > 0 && col1.some((c) => c !== "")) {
      setEnRows((prev) => {
        const next = [...prev];
        for (let i = 0; i < col0.length && rowIndex + i < classCount; i++) next[rowIndex + i] = col0[i];
        return next;
      });
      setZhRows((prev) => {
        const next = [...prev];
        for (let i = 0; i < col1.length && rowIndex + i < classCount; i++) next[rowIndex + i] = col1[i];
        return next;
      });
    } else {
      const setter = targetCol === "en" ? setEnRows : setZhRows;
      setter((prev) => {
        const next = [...prev];
        for (let i = 0; i < col0.length && rowIndex + i < classCount; i++) next[rowIndex + i] = col0[i];
        return next;
      });
    }
  }, [classCount]);

  const handleSave = () => {
    const cleanEn = enRows.map((s, i) => s?.trim() || String(i));
    const cleanZh = zhRows.map((s, i) => s?.trim() || String(i));
    onSave(cleanEn, cleanZh);
  };

  const handleReset = () => {
    if (onReset) onReset();
  };

  // ─── export JSON ───────────────────────────────
  const handleExport = () => {
    const cleanEn = enRows.map((s, i) => s?.trim() || String(i));
    const cleanZh = zhRows.map((s, i) => s?.trim() || String(i));
    const enObj = {};
    const zhObj = {};
    for (let i = 0; i < classCount; i++) {
      enObj[i] = cleanEn[i];
      zhObj[i] = cleanZh[i];
    }
    const json = JSON.stringify({ classes: enObj, classes_zh: zhObj }, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "classes.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  // ─── import JSON ───────────────────────────────
  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        // Object format {"0": "person", ...}
        if (data.classes && typeof data.classes === "object" && !Array.isArray(data.classes)) {
          const newEn = Object.keys(data.classes).sort((a, b) => Number(a) - Number(b)).map(k => data.classes[k]);
          const newZh = (data.classes_zh && typeof data.classes_zh === "object" && !Array.isArray(data.classes_zh))
            ? Object.keys(data.classes_zh).sort((a, b) => Number(a) - Number(b)).map(k => data.classes_zh[k])
            : [...newEn];
          setEnRows(padToCount(newEn, classCount));
          setZhRows(padToCount(newZh, classCount));
        }
        // Array format (backward compat)
        else if (Array.isArray(data.classes)) {
          setEnRows(padToCount(data.classes, classCount));
          setZhRows(padToCount(data.classes_zh ?? data.classes, classCount));
        }
      } catch {
        // silently ignore
      }
    };
    reader.readAsText(file);
    e.target.value = null;
  };

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}>
      <div className="bg-gray-900 rounded-2xl shadow-2xl border border-gray-700 w-full max-w-4xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-700 shrink-0">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <span className="w-2 h-6 bg-violet-500 rounded-full inline-block"></span>
            {t("Edit Classes")}
            <span className="text-sm font-normal text-gray-400 ml-2">
              ({classCount} {t("classes")})
            </span>
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto p-1">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-gray-900">
                <th className={`${headerClass} w-16 text-center`}>{t("ID")}</th>
                <th className={headerClass}>{t("English Name")}</th>
                <th className={headerClass}>{t("Chinese Name")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {enRows.map((enVal, i) => (
                <tr key={i} className="hover:bg-gray-800/50 transition-colors group">
                  <td className="p-2 text-center text-gray-500 font-mono text-sm">{i}</td>
                  <td className="p-1">
                    <input className={inputClass} value={enVal}
                      onChange={(e) => setEnRows(prev => { const n = [...prev]; n[i] = e.target.value; return n; })}
                      onPaste={(e) => handleBulkPaste(e, "en", i)}
                      placeholder={String(i)} spellCheck={false} />
                  </td>
                  <td className="p-1">
                    <input className={inputClass} value={zhRows[i]}
                      onChange={(e) => setZhRows(prev => { const n = [...prev]; n[i] = e.target.value; return n; })}
                      onPaste={(e) => handleBulkPaste(e, "zh", i)}
                      placeholder={String(i)} spellCheck={false} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-5 border-t border-gray-700 shrink-0 flex-wrap gap-y-3 classes-editor-footer">
          <div className="flex gap-2 classes-editor-export-group">
            <button
              onClick={handleExport}
              className="px-3 py-2 rounded-lg text-xs font-medium bg-gray-800 text-gray-300 border border-gray-600 hover:bg-gray-700 transition-colors whitespace-nowrap"
            >
              {t("Export JSON")}
            </button>
            <button
              onClick={handleImportClick}
              className="px-3 py-2 rounded-lg text-xs font-medium bg-gray-800 text-gray-300 border border-gray-600 hover:bg-gray-700 transition-colors whitespace-nowrap"
            >
              {t("Import JSON")}
            </button>
            <input type="file" accept=".json" hidden ref={fileInputRef} onChange={handleImport} />
          </div>
          <div className="flex gap-3 classes-editor-action-group">
            <button
              onClick={handleReset}
              className="px-5 py-2.5 rounded-xl text-sm font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
            >
              {t("Reset")}
            </button>
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl text-sm font-medium bg-gray-800 text-gray-300 border border-gray-600 hover:bg-gray-700 transition-colors whitespace-nowrap"
            >
              {t("Cancel")}
            </button>
            <button
              onClick={handleSave}
              className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 text-white hover:bg-violet-500 transition-colors shadow-lg shadow-violet-500/20 whitespace-nowrap"
            >
              {t("Save")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

export default ClassesEditor;
