import { memo, useRef, useState, useEffect, useLayoutEffect, useMemo, useCallback } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import { useTheme } from "../utils/theme";
import { TASKS } from "../utils/model-registry";
import { saveCurrentConfig, loadSectionCollapsed, saveSectionCollapsed } from "../utils/storage";
import CustomSelect from "./CustomSelect";

const SettingsPanel = memo(function SettingsPanel({
  imgszTypeSelectorRef,
  modelConfigRef,
  allModels,
  activeFeature,
  currentTask,
  selectedModel,
  classFilter,
  onClassFilterChange,
  activeClassesData,
  classCount,
  onTaskChange,
  onModelSelect,
  onDeleteModel,
  onDownloadModel,
  onAddModel,
  onEditClasses,
  onResetAll,
  loadModel,
  logMessages,
}) {
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [modelDropdownClosing, setModelDropdownClosing] = useState(false);
  const closeModelDropdown = useCallback(() => {
    if (!modelDropdownOpen) return;
    setModelDropdownClosing(true);
    setTimeout(() => {
      setModelDropdownOpen(false);
      setModelDropdownClosing(false);
    }, 150);
  }, [modelDropdownOpen]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTask, setUploadTask] = useState("detect");
  // "standard" | "end2end" — End2End 模型 NMS 内置，无需外部 NMS
  const [uploadModelType, setUploadModelType] = useState("standard");
  const [uploadNumClasses, setUploadNumClasses] = useState(80);
  const [scoreThreshold, setScoreThreshold] = useState(() => modelConfigRef.current.scoreThreshold);
  const [scoreDisplay, setScoreDisplay] = useState(() =>
    Math.round(modelConfigRef.current.scoreThreshold * 100),
  );
  // 后端选择（用于条件显示线程数）
  const [backend, setBackend] = useState(() => modelConfigRef.current.backend);
  // 图像策略（local state 用于驱动 CustomSelect 响应）
  const [imgszType, setImgszType] = useState(() => modelConfigRef.current.imgszType);
  // 线程数：可滑可填
  const threadMax = navigator.hardwareConcurrency || 16;
  const [threadCount, setThreadCount] = useState(() =>
    modelConfigRef.current.numThreads || 1,
  );
  // 右侧面板宽度，用于布局自适应（模型配置/执行环境一左一右 vs 一上一下）
  const [rightPanelWidth, setRightPanelWidth] = useState(320);
  // 类别过滤中每个格子的最小宽度：min(最长类别名所需宽度, 容器宽度)
  const [cellMinWidth, setCellMinWidth] = useState(148);
  const containerRef = useRef(null);
  const measureSpanRef = useRef(null);
  const classGridRef = useRef(null);
  const fileInputRef = useRef(null);
  const dropdownRef = useRef(null);
  const triggerRef = useRef(null);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, width: 0, origin: "top" });

  // 板块折叠状态（默认全部展开）
  const [sectionCollapsed, setSectionCollapsed] = useState(() => {
    const saved = loadSectionCollapsed();
    return {
      modelConfig: saved.modelConfig || false,
      execution: saved.execution || false,
      inference: saved.inference || false,
      general: saved.general || false,
    };
  });

  const toggleSection = (key) => {
    setSectionCollapsed((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveSectionCollapsed(next);
      return next;
    });
  };

  const { t, lang, setLang } = useLanguage();
  const { mode: themeMode, actual: themeActual, setMode: setThemeMode } = useTheme();

  // 监听设置面板容器宽度
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w) setRightPanelWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 计算最长类别名所需的像素宽度（用于类过滤格子最小宽度）
  const longestClassText = useMemo(() => {
    let longest = "";
    for (let i = 0; i < classCount; i++) {
      const name =
        lang === "zh"
          ? activeClassesData?.classes_zh?.[i] || `类别 ${i}`
          : activeClassesData?.classes?.[i] || `Class ${i}`;
      const fullText = `${i} ${name}`;
      if (fullText.length > longest.length) longest = fullText;
    }
    return longest;
  }, [classCount, lang, activeClassesData]);

  useLayoutEffect(() => {
    const span = measureSpanRef.current;
    const grid = classGridRef.current;
    if (!span || !grid) return;
    // 测量最长的类别文本宽度
    span.textContent = longestClassText;
    const textWidth = span.offsetWidth;
    // 格子内非文本部分的宽度：checkbox(12) + gap(6) + 左右padding(px-1.5=6*2=12) = 30
    const cellNonTextWidth = 30;
    const longestNeeded = textWidth + cellNonTextWidth;
    // 容器可用宽度（减去 border:1px*2 和内 padding: p-2=8px*2）
    const gridWidth = grid.getBoundingClientRect().width;
    setCellMinWidth(Math.min(longestNeeded, gridWidth));
  }, [longestClassText, rightPanelWidth]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!modelDropdownOpen || modelDropdownClosing) return;
    const handler = (e) => {
      const target = e.target;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      const dropdowns = document.querySelectorAll('.fixed.z-\\[300\\]');
      for (const d of dropdowns) {
        if (d.contains(target)) return;
      }
      closeModelDropdown();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [modelDropdownOpen, modelDropdownClosing, closeModelDropdown]);

  // 当窗口尺寸变化时重新计算下拉框位置
  useEffect(() => {
    if (!modelDropdownOpen) return;
    const recalc = () => {
      if (triggerRef.current) {
        const r = triggerRef.current.getBoundingClientRect();
        const minW = Math.max(r.width, 120);
        const left = Math.min(r.left, window.innerWidth - minW - 16);
        setDropdownPos({ top: r.bottom + 4, left, width: r.width });
      }
    };
    window.addEventListener("resize", recalc);
    window.addEventListener("scroll", recalc, true);
    return () => {
      window.removeEventListener("resize", recalc);
      window.removeEventListener("scroll", recalc, true);
    };
  }, [modelDropdownOpen]);

  const sectionClass =
    "bg-gray-700/50 rounded-lg p-4 border border-gray-600/50";
  const labelClass =
    "text-gray-400 mb-1.5 text-xs uppercase tracking-wider font-semibold";
  const inputClass =
    "w-full p-2.5 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 transition-colors outline-none disabled:opacity-50 disabled:cursor-not-allowed";



  return (
    <div
      id="setting-container"
      className="settings-panel"
      ref={containerRef}
    >
      <div className="flex items-center justify-between mb-5 border-b border-gray-700 pb-3">
        <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
          <span className="w-2 h-6 bg-violet-500 rounded-full inline-block"></span>
          {t("Settings")}
        </h2>
      </div>

      <div className="grid gap-6 grid-cols-1">
        {/* Group 1: Model Configuration */}
        <div
          className={`${sectionClass} ${sectionCollapsed.modelConfig ? "cursor-pointer" : ""}`}
          onClick={() => { if (sectionCollapsed.modelConfig) toggleSection("modelConfig"); }}
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); toggleSection("modelConfig"); }}
            className="w-full flex items-center justify-between text-gray-200 font-medium mb-1 cursor-pointer"
          >
            <span className="flex items-center gap-2">{t("Model Configuration")}</span>
            <svg className={`w-4 h-4 shrink-0 text-gray-400 transition-transform duration-300 ${sectionCollapsed.modelConfig ? "" : "rotate-180"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          <div className={`transition-all duration-300 ease-in-out grid ${sectionCollapsed.modelConfig ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"}`}>
            <div className="overflow-hidden">
              <div className="grid gap-4 grid-cols-1 pt-3">
            <div className="flex flex-col">
              <label className={`${labelClass} whitespace-nowrap`}>{t("Task")}</label>
              <CustomSelect
                value={currentTask}
                onChange={(v) => onTaskChange(v)}
                className={inputClass}
                options={[
                  { value: "detect", label: t("Object Detection") },
                  { value: "pose", label: t("Pose Estimation") },
                  { value: "seg", label: t("Segmentation") },
                ]}
              />
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>{t("Model")}</label>
              <div className="relative" ref={dropdownRef}>
                  {/* Trigger button */}
                  <button
                    ref={triggerRef}
                    type="button"
                    onClick={() => {
                      const next = !modelDropdownOpen;
                      setModelDropdownOpen(next);
                      if (next && triggerRef.current) {
                        const r = triggerRef.current.getBoundingClientRect();
                        const minW = Math.max(r.width, 120);
                        const left = Math.min(r.left, window.innerWidth - minW - 16);
                        setDropdownPos({ top: r.bottom + 4, left, width: r.width });
                      }
                    }}
                    className={`${inputClass} flex items-center justify-between text-left`}
                  >
                    <span className="truncate">
                      {(() => {
                        const b = allModels.builtin.find((m) => m.name === selectedModel);
                        if (b) return b.name;
                        const c = allModels.custom.find((m) => m.url === selectedModel);
                        return c ? c.name : selectedModel;
                      })()}
                    </span>
                    <svg
                      className={`w-4 h-4 ml-2 shrink-0 text-gray-400 transition-transform ${modelDropdownOpen ? "rotate-180" : ""}`}
                      fill="none" viewBox="0 0 24 24" stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  {/* Dropdown list — always rendered, animated via opacity + transform */}
                  <div
                    className={`fixed z-[300] max-h-80 overflow-y-auto overflow-x-hidden rounded-lg bg-gray-800 border border-gray-600 shadow-2xl py-1 transition-[opacity,transform] duration-150 ease-out origin-top ${
                      (modelDropdownOpen && !modelDropdownClosing)
                        ? "opacity-100 scale-y-100"
                        : "opacity-0 scale-y-95 pointer-events-none"
                    }`}
                    style={{ top: dropdownPos.top, left: dropdownPos.left, minWidth: dropdownPos.width, maxWidth: `calc(100vw - 32px)` }}
                  >
                    {/* Custom (uploaded) models — displayed first */}
                    {allModels.custom.map((m) => (
                      <div
                        key={m.url}
                        className={`flex items-center overflow-x-auto px-3 py-2 text-sm cursor-pointer transition-colors ${
                          m.url === selectedModel
                            ? "bg-violet-500/20 text-violet-200"
                            : "text-gray-200 hover:bg-gray-700"
                        }`}
                      >
                        <span
                          className="flex-1 whitespace-nowrap"
                          onClick={() => {
                            onModelSelect(m.url);
                            closeModelDropdown();
                          }}
                        >
                          {m.name}{" "}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm(t("Remove model") + ": " + m.name + "?")) {
                              onDeleteModel(m.url, currentTask);
                            }
                          }}
                          className={`sticky right-0 p-1 ml-1 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0 ${
                            m.url === selectedModel ? "bg-violet-500/20" : "bg-gray-800 hover:bg-gray-700"
                          }`}
                          title={t("Remove model")}
                        >
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    ))}

                    {/* Separator between custom and built-in */}
                    {allModels.custom.length > 0 && allModels.builtin.length > 0 && (
                      <div className="border-t border-gray-600 my-1" />
                    )}

                    {/* Built-in models */}
                    {allModels.builtin.map((m) => (
                      <div
                        key={m.name}
                        className={`flex items-center overflow-x-auto px-3 py-2 text-sm cursor-pointer transition-colors ${
                          m.name === selectedModel
                            ? "bg-violet-500/20 text-violet-200"
                            : "text-gray-200 hover:bg-gray-700"
                        }`}
                      >
                        <span
                          className="flex-1 whitespace-nowrap"
                          onClick={() => {
                            onModelSelect(m.name);
                            closeModelDropdown();
                          }}
                        >
                          {m.name}
                        </span>
                        {m.isCached ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm(t("Delete cached model") + ": " + m.name + "?")) {
                                onDeleteModel(m.name, currentTask);
                              }
                            }}
                            className={`sticky right-0 p-1 ml-1 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0 ${
                              m.name === selectedModel ? "bg-violet-500/20" : "bg-gray-800 hover:bg-gray-700"
                            }`}
                            title={t("Delete cached model")}
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadModel(m.name, currentTask);
                            }}
                            className={`sticky right-0 p-1 ml-1 rounded text-gray-500 hover:text-violet-400 hover:bg-violet-500/10 transition-colors shrink-0 ${
                              m.name === selectedModel ? "bg-violet-500/20" : "bg-gray-800 hover:bg-gray-700"
                            }`}
                            title={t("Download model")}
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                            </svg>
                          </button>
                        )}
                      </div>
                    ))}

                    {allModels.builtin.length === 0 && allModels.custom.length === 0 && (
                      <div className="px-3 py-4 text-center text-gray-500 text-sm">
                        {t("No models available")}
                      </div>
                    )}
                  </div>
                </div>
            </div>

            <div className="flex flex-col">
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={() => {
                    setUploadTask(currentTask);
                    setUploadModelType("standard");
                    setUploadNumClasses(80);
                    setUploadFile(null);
                    setUploadDialogOpen(true);
                  }}
                  className="flex-1 min-w-[120px] flex items-center justify-center gap-2 p-3 text-sm rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  title={t("Add Model")}
                >
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                  </svg>
                  <span className="whitespace-nowrap">{t("Add Model")}</span>
                </button>
                <button
                  onClick={onEditClasses}
                  className="flex-1 min-w-[120px] flex items-center justify-center gap-2 p-3 text-sm rounded-lg bg-gray-700/50 text-gray-300 border border-gray-600/50 hover:bg-gray-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span className="whitespace-nowrap">{t("Edit Classes")}</span>
                </button>
              </div>
            </div>
              </div>
            </div>
          </div>
        </div>

        {/* Group 2: Execution Environment */}
        <div
          className={`${sectionClass} ${sectionCollapsed.execution ? "cursor-pointer" : ""}`}
          onClick={() => { if (sectionCollapsed.execution) toggleSection("execution"); }}
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); toggleSection("execution"); }}
            className="w-full flex items-center justify-between text-gray-200 font-medium mb-1 cursor-pointer"
          >
            <span className="flex items-center gap-2">{t("Execution Environment")}</span>
            <svg className={`w-4 h-4 shrink-0 text-gray-400 transition-transform duration-300 ${sectionCollapsed.execution ? "" : "rotate-180"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          <div className={`transition-all duration-300 ease-in-out grid ${sectionCollapsed.execution ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"}`}>
            <div className="overflow-hidden">
              <div className="grid gap-4 grid-cols-1 pt-3">
            <div className="flex flex-col">
              <label className={`${labelClass} whitespace-nowrap`}>{t("Backend")}</label>
              <CustomSelect
                value={backend}
                onChange={(v) => {
                  setBackend(v);
                  modelConfigRef.current.backend = v;
                  loadModel();
                }}
                className={inputClass}
                options={[
                  { value: "wasm", label: t("Wasm (CPU)") },
                  { value: "webgpu", label: t("WebGPU") },
                ]}
              />
            </div>

            <div className={`transition-all duration-300 ease-in-out grid ${backend === "wasm" ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
              <div className="overflow-hidden">
                <div className="flex flex-col pt-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className={`${labelClass} whitespace-nowrap`}>{t("Threads")}</label>
                    <div className="flex items-center gap-0.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={threadCount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === "") {
                            setThreadCount("");
                            return;
                          }
                          if (!/^\d{1,2}$/.test(raw)) return;
                          const n = parseInt(raw, 10);
                          if (n < 1 || n > threadMax) return;
                          setThreadCount(n);
                          modelConfigRef.current.numThreads = n;
                        }}
                        onBlur={() => {
                          if (threadCount === "" || threadCount < 1) {
                            const restored = modelConfigRef.current.numThreads || 1;
                            setThreadCount(restored);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.target.blur();
                        }}
                        className="w-10 text-sm font-mono text-violet-400 bg-violet-500/10 px-1 py-0.5 rounded outline-none border border-transparent focus:border-violet-500 text-center"
                      />
                    </div>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max={threadMax}
                    step="1"
                    value={typeof threadCount === "number" ? threadCount : modelConfigRef.current.numThreads || 1}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      setThreadCount(n);
                      modelConfigRef.current.numThreads = n;
                    }}
                    className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-violet-500"
                  />
                  <div className="flex justify-between text-xs text-gray-500 mt-1">
                    <span>1</span>
                    <span>{threadMax}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col">
              <label className={`${labelClass} whitespace-nowrap`}>{t("Image Strategy")}</label>
              <CustomSelect
                value={imgszType}
                onChange={(v) => {
                  setImgszType(v);
                  modelConfigRef.current.imgszType = v;
                }}
                className={inputClass}
                options={[
                  { value: "dynamic", label: t("Dynamic (Resize)") },
                  { value: "zeroPad", label: t("Zero Padding") },
                ]}
              />
            </div>
              </div>
            </div>
          </div>
        </div>

        {/* Group 3: Inference Settings */}
        <div
          className={`${sectionClass} ${sectionCollapsed.inference ? "cursor-pointer" : ""}`}
          onClick={() => { if (sectionCollapsed.inference) toggleSection("inference"); }}
        >
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); toggleSection("inference"); }}
            className="w-full flex items-center justify-between text-gray-200 font-medium mb-1 cursor-pointer"
          >
            <span className="flex items-center gap-2">{t("Inference Settings")}</span>
            <svg className={`w-4 h-4 shrink-0 text-gray-400 transition-transform duration-300 ${sectionCollapsed.inference ? "" : "rotate-180"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          <div className={`transition-all duration-300 ease-in-out grid ${sectionCollapsed.inference ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"}`}>
            <div className="overflow-hidden">
              <div className="grid grid-cols-1 gap-4 pt-3">
            {/* Confidence Threshold Slider */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between mb-1.5">
                <label className={`${labelClass} whitespace-nowrap`}>{t("Confidence Threshold")}</label>
                <div className="flex items-center gap-0.5">
                  <span className="text-sm font-mono text-gray-400">0.</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={scoreDisplay}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === "") {
                        setScoreDisplay("");
                        return;
                      }
                      if (!/^\d{1,2}$/.test(raw)) return;
                      const n = parseInt(raw, 10);
                      if (n < 1 || n > 99) return;
                      setScoreDisplay(n);
                      const val = n / 100;
                      setScoreThreshold(val);
                      modelConfigRef.current.scoreThreshold = val;
                      saveCurrentConfig({
                        task: currentTask,
                        model: selectedModel,
                        backend: modelConfigRef.current.backend,
                        numThreads: modelConfigRef.current.numThreads,
                        imgszType: modelConfigRef.current.imgszType,
                        scoreThreshold: val,
                      });
                    }}
                    onBlur={() => {
                      if (scoreDisplay === "" || scoreDisplay === 0) {
                        const restored = Math.round(scoreThreshold * 100) || 1;
                        setScoreDisplay(restored);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.target.blur();
                    }}
                    className="w-10 text-sm font-mono text-violet-400 bg-violet-500/10 px-1 py-0.5 rounded outline-none border border-transparent focus:border-violet-500 text-center"
                  />
                </div>
              </div>
              <input
                type="range"
                min="1"
                max="99"
                step="1"
                value={typeof scoreDisplay === "number" ? scoreDisplay : Math.round(scoreThreshold * 100) || 1}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  setScoreDisplay(n);
                  const val = n / 100;
                  setScoreThreshold(val);
                  modelConfigRef.current.scoreThreshold = val;
                  saveCurrentConfig({
                    task: currentTask,
                    model: selectedModel,
                    backend: modelConfigRef.current.backend,
                    numThreads: modelConfigRef.current.numThreads,
                    imgszType: modelConfigRef.current.imgszType,
                    scoreThreshold: val,
                  });
                }}
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-violet-500"
              />
              <div className="flex justify-between text-xs text-gray-500 mt-1">
                <span>0.01</span>
                <span>0.99</span>
              </div>
            </div>

            {/* Class Filter */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between mb-1.5">
                <label className={`${labelClass} whitespace-nowrap`}>{t("Class Filter")}</label>
                <div className="flex gap-1">
                  <button
                    onClick={() => {
                      if (classFilter === null) {
                        // Currently all selected → deselect all
                        onClassFilterChange([]);
                      } else {
                        // Not all selected → select all
                        onClassFilterChange(null);
                      }
                    }}
                    className="px-2 py-0.5 text-xs rounded bg-gray-700/50 text-gray-300 border border-gray-600/50 hover:bg-gray-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {classFilter === null
                      ? t("Deselect All")
                      : t("Select All")}
                  </button>
                </div>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-lg bg-gray-800 border border-gray-600 p-2">
                {/* 隐藏的测量 span，用于计算最长类别名的宽度 */}
                <span
                  ref={measureSpanRef}
                  className="invisible absolute text-xs whitespace-nowrap"
                  aria-hidden="true"
                />
                <div
                  ref={classGridRef}
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cellMinWidth}px, 1fr))` }}
                >
                  {Array.from({ length: classCount }, (_, i) => {
                    const isChecked = classFilter === null || classFilter.includes(i);
                    const classNames = activeClassesData;
                    const enName = classNames?.classes?.[i] || `Class ${i}`;
                    const zhName = classNames?.classes_zh?.[i] || `类别 ${i}`;
                    const displayName = lang === "zh" ? zhName : enName;

                    return (
                      <label
                        key={i}
                        className={`flex items-center gap-1.5 px-1.5 py-1 rounded text-xs cursor-pointer transition-colors min-w-0 ${
                          isChecked
                            ? "bg-gray-700 text-gray-100"
                            : "bg-gray-800/50 text-gray-500 line-through"
                        } hover:bg-gray-700/70`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}

                          onChange={() => {
                            if (classFilter === null) {
                              // Currently all selected — deselect this one
                              const next = Array.from({ length: classCount }, (_, j) => j).filter(j => j !== i);
                              onClassFilterChange(next);
                            } else {
                              if (classFilter.includes(i)) {
                                // Deselect
                                const next = classFilter.filter(j => j !== i);
                                onClassFilterChange(next.length === classCount ? null : next);
                              } else {
                                // Select
                                const next = [...classFilter, i].sort((a, b) => a - b);
                                onClassFilterChange(next.length === classCount ? null : next);
                              }
                            }
                          }}
                          className="w-3 h-3 rounded accent-violet-500 shrink-0"
                        />
                        <span className="truncate">{i} {displayName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="text-xs text-gray-500 mt-1">
                {t("Selected")}:{" "}
                {classFilter === null ? classCount : classFilter.length}
                {" / "}
                {classCount}
              </div>
            </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* General Settings */}
      <div
        className={`${sectionClass} mt-6 ${sectionCollapsed.general ? "cursor-pointer" : ""}`}
        onClick={() => { if (sectionCollapsed.general) toggleSection("general"); }}
      >
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); toggleSection("general"); }}
          className="w-full flex items-center justify-between text-gray-200 font-medium mb-1 cursor-pointer"
        >
          <span className="flex items-center gap-2">{t("General Settings")}</span>
          <svg className={`w-4 h-4 shrink-0 text-gray-400 transition-transform duration-300 ${sectionCollapsed.general ? "" : "rotate-180"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        <div className={`transition-all duration-300 ease-in-out grid ${sectionCollapsed.general ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"}`}>
          <div className="overflow-hidden">
            <div className="grid grid-cols-2 gap-4 pt-3">
          <div className="flex flex-col">
            <label className={labelClass}>{t("Theme")}</label>
            <CustomSelect
              value={themeMode}
              onChange={(v) => setThemeMode(v)}
              className={inputClass}
              options={[
                { value: "system", label: t("System") },
                { value: "light", label: t("Light") },
                { value: "dark", label: t("Dark") },
              ]}
            />
          </div>
          <div className="flex flex-col">
            <label className={labelClass}>{t("Language")}</label>
            <CustomSelect
              value={lang}
              onChange={(v) => setLang(v)}
              className={inputClass}
              options={[
                { value: "zh", label: "简体中文" },
                { value: "en", label: "English" },
              ]}
            />
          </div>
              </div>
            </div>
          </div>
        </div>

      {/* Reset All */}
      <button
        onClick={onResetAll}
        className="w-full mt-3 px-5 py-2.5 rounded-xl text-sm font-medium bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors"
        title={t("Reset all")}
      >
        {t("Reset all")}
      </button>

      {/* Log Area */}
      <div className="log-area">
        <h3>{t("System Log")}</h3>
        <div className="log-list">
          {logMessages && logMessages.length > 0 ? (
            logMessages.map((entry, i) => (
              <div key={i} className={`log-entry ${i === 0 ? "log-entry-latest" : ""}`}>
                <span className="log-time">{entry.time}</span>
                <span className="log-msg">{t(entry.msgKey || entry.msg)}</span>
              </div>
            ))
          ) : (
            <div className="log-entry">
              <span className="log-msg" style={{ color: "#6b7280" }}>—</span>
            </div>
          )}
        </div>
      </div>

      {/* Upload Model Dialog */}
      {uploadDialogOpen && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setUploadDialogOpen(false)}>
          <div
            className="bg-gray-900 rounded-2xl shadow-2xl border border-gray-700 w-full max-w-md flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-gray-700 shrink-0">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <span className="w-2 h-6 bg-violet-500 rounded-full inline-block"></span>
                {t("Add Model")}
              </h2>
              <button
                onClick={() => setUploadDialogOpen(false)}
                className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Body */}
            <div className="p-5">
            <input type="file" accept=".onnx" hidden ref={fileInputRef}
              onChange={(e) => {
                if (e.target.files[0]) setUploadFile(e.target.files[0]);
              }}
            />
            <div className="grid gap-4">
              {/* 任务类型 — 平铺按钮 */}
              <div className="flex flex-col">
                <label className="text-gray-400 mb-2 text-xs uppercase tracking-wider font-semibold">{t("Task")}</label>
                <div className="flex gap-2 upload-dialog-task-btns">
                  {TASKS.map((task) => {
                    const labels = { detect: t("Object Detection"), pose: t("Pose Estimation"), seg: t("Segmentation") };
                    return (
                      <button key={task}
                        onClick={() => setUploadTask(task)}
                        className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium whitespace-nowrap ${
                          uploadTask === task
                            ? "bg-violet-500/20 text-violet-200 border-violet-500/40"
                            : "bg-gray-700/50 text-gray-300 border-gray-600/50 hover:bg-gray-700 hover:text-white"
                        }`}
                      >{labels[task]}</button>
                    );
                  })}
                </div>
              </div>
              {/* 模型类型 — 平铺按钮 */}
              <div className="flex flex-col">
                <label className="text-gray-400 mb-2 text-xs uppercase tracking-wider font-semibold">{t("Model Type")}</label>
                <div className="flex gap-2 upload-dialog-type-btns">
                  <button
                    onClick={() => setUploadModelType("standard")}
                    className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium whitespace-nowrap ${
                      uploadModelType === "standard"
                        ? "bg-violet-500/20 text-violet-200 border-violet-500/40"
                        : "bg-gray-700/50 text-gray-300 border-gray-600/50 hover:bg-gray-700 hover:text-white"
                    }`}
                  >{t("Standard (NMS required)")}</button>
                  <button
                    onClick={() => setUploadModelType("end2end")}
                    className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium whitespace-nowrap ${
                      uploadModelType === "end2end"
                        ? "bg-violet-500/20 text-violet-200 border-violet-500/40"
                        : "bg-gray-700/50 text-gray-300 border-gray-600/50 hover:bg-gray-700 hover:text-white"
                    }`}
                  >{t("End2End (built‑in NMS)")}</button>
                </div>
              </div>
              {/* 类别数 — 仅 End2End 时显示 */}
              {uploadModelType === "end2end" && (
              <div className="flex flex-col">
                <label className="text-gray-400 mb-1 text-xs uppercase tracking-wider font-semibold">{t("Number of Classes")}</label>
                <input type="number" min="1" max="999" value={uploadNumClasses}
                  onChange={(e) => setUploadNumClasses(Math.max(1, parseInt(e.target.value) || 80))}
                  className="w-full p-2.5 text-sm rounded-lg bg-gray-700 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 outline-none" />
              </div>
              )}
              <div className="flex flex-col">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="p-3 text-sm rounded-lg bg-gray-700/50 text-gray-300 border border-dashed border-gray-500 hover:border-violet-500 hover:text-white transition-colors"
                >
                  {uploadFile ? uploadFile.name : t("Click to select .onnx file")}
                </button>
              </div>
            </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end gap-3 p-5 border-t border-gray-700 shrink-0">
              <button onClick={() => setUploadDialogOpen(false)}
                className="px-5 py-2.5 rounded-xl text-sm font-medium bg-gray-800 text-gray-300 border border-gray-600 hover:bg-gray-700 transition-colors">
                {t("Cancel")}
              </button>
              <button
                onClick={() => {
                  if (uploadFile) {
                    const enableNMS = uploadModelType !== "end2end";
                    onAddModel(uploadFile, enableNMS, uploadNumClasses);
                    setUploadDialogOpen(false);
                  }
                }}
                disabled={!uploadFile}
                className="px-5 py-2.5 rounded-xl text-sm font-medium bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-lg shadow-violet-500/20">
                {t("Confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default SettingsPanel;
