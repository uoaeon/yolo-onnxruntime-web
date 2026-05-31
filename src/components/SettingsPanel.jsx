import { memo, useRef, useState, useEffect } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import { TASKS } from "../utils/model-registry";

const SettingsPanel = memo(function SettingsPanel({
  cameraSelectorRef,
  imgszTypeSelectorRef,
  modelConfigRef,
  cameras,
  allModels,
  activeFeature,
  currentTask,
  selectedModel,
  onTaskChange,
  onModelSelect,
  onDeleteModel,
  onDownloadModel,
  onAddModel,
  onEditClasses,
  onResetAll,
  loadModel,
}) {
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTask, setUploadTask] = useState("detect");
  // "standard" | "end2end" — End2End 模型 NMS 内置，无需外部 NMS
  const [uploadModelType, setUploadModelType] = useState("standard");
  const [uploadNumClasses, setUploadNumClasses] = useState(80);
  const fileInputRef = useRef(null);
  const threadTimeoutRef = useRef(null);
  const dropdownRef = useRef(null);

  const { t, lang, setLang } = useLanguage();

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setModelDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleThreadChange = (e) => {
    const value = e.target.value;

    if (threadTimeoutRef.current) {
      clearTimeout(threadTimeoutRef.current);
    }

    threadTimeoutRef.current = setTimeout(() => {
      const numThreads = parseInt(value);
      if (!isNaN(numThreads) && numThreads > 0) {
        modelConfigRef.current.numThreads = numThreads;
        loadModel();
      }
    }, 1000);
  };

  const sectionClass =
    "bg-gray-700/50 rounded-lg p-4 border border-gray-600/50";
  const labelClass =
    "text-gray-400 mb-1.5 text-xs uppercase tracking-wider font-semibold";
  const inputClass =
    "w-full p-2.5 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 transition-colors outline-none disabled:opacity-50 disabled:cursor-not-allowed";

  return (
    <div
      id="setting-container"
      className="container bg-gray-800 rounded-2xl shadow-xl p-5 mb-6 border border-gray-700"
    >
      <div className="flex items-center justify-between mb-5 border-b border-gray-700 pb-3">
        <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
          <span className="w-2 h-6 bg-violet-500 rounded-full inline-block"></span>
          {t("Settings")}
        </h2>
        <div className="flex items-center gap-3">
          {/* 语言切换器 */}
          <div className="flex items-center rounded-lg bg-gray-700/50 border border-gray-600/50 overflow-hidden">
            <button
              onClick={() => setLang("zh")}
              className={`px-3 py-1 text-xs font-medium transition-colors ${
                lang === "zh"
                  ? "bg-violet-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {t("中文")}
            </button>
            <button
              onClick={() => setLang("en")}
              className={`px-3 py-1 text-xs font-medium transition-colors ${
                lang === "en"
                  ? "bg-violet-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {t("English")}
            </button>
          </div>
          <button
            onClick={onResetAll}
            className="px-3 py-1 text-xs font-medium rounded-lg bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors"
            title={t("Reset all")}
          >
            {t("Reset all")}
          </button>
          {activeFeature && (
            <span className="text-xs font-medium px-2 py-1 bg-violet-500/20 text-violet-300 rounded border border-violet-500/30 animate-pulse">
              {t("Model Running")}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Group 1: Model Configuration */}
        <div className={sectionClass}>
          <h3 className="text-gray-200 font-medium mb-4 flex items-center gap-2">
            {t("Model Configuration")}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col">
              <label className={labelClass}>{t("Task")}</label>
              <select
                onChange={(e) => {
                  onTaskChange(e.target.value);
                }}
                disabled={activeFeature !== null}
                className={inputClass}
                value={currentTask}
              >
                <option value="detect">{t("Object Detection")}</option>
                <option value="pose">{t("Pose Estimation")}</option>
                <option value="seg">{t("Segmentation")}</option>
              </select>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>{t("Model")}</label>
              <div className="relative" ref={dropdownRef}>
                  {/* Trigger button */}
                  <button
                    type="button"
                    disabled={activeFeature !== null}
                    onClick={() => setModelDropdownOpen((v) => !v)}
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

                  {/* Dropdown list */}
                  {modelDropdownOpen && (
                  <div className="absolute z-50 mt-1 w-full max-h-64 overflow-auto rounded-lg bg-gray-800 border border-gray-600 shadow-2xl py-1">
                    {/* Custom (uploaded) models — displayed first */}
                    {allModels.custom.map((m) => (
                      <div
                        key={m.url}
                        className={`flex items-center px-3 py-2 text-sm cursor-pointer transition-colors ${
                          m.url === selectedModel
                            ? "bg-violet-500/20 text-violet-200"
                            : "text-gray-200 hover:bg-gray-700"
                        }`}
                      >
                        <span
                          className="flex-1 truncate"
                          onClick={() => {
                            onModelSelect(m.url);
                            setModelDropdownOpen(false);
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
                          className="p-1 ml-1 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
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
                        className={`flex items-center px-3 py-2 text-sm cursor-pointer transition-colors ${
                          m.name === selectedModel
                            ? "bg-violet-500/20 text-violet-200"
                            : "text-gray-200 hover:bg-gray-700"
                        }`}
                      >
                        <span
                          className="flex-1 truncate"
                          onClick={() => {
                            onModelSelect(m.name);
                            setModelDropdownOpen(false);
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
                            className="p-1 ml-1 rounded text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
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
                            className="p-1 ml-1 rounded text-gray-500 hover:text-violet-400 hover:bg-violet-500/10 transition-colors shrink-0"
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
                )}
                </div>
            </div>

            <div className="flex flex-col sm:col-span-2">
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setUploadTask(currentTask);
                    setUploadModelType("standard");
                    setUploadNumClasses(80);
                    setUploadFile(null);
                    setUploadDialogOpen(true);
                  }}
                  disabled={activeFeature !== null}
                  className="flex-1 flex items-center justify-center gap-2 p-3 text-sm rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  title={t("Add Model")}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                  </svg>
                  {t("Add Model")}
                </button>
                <button
                  onClick={onEditClasses}
                  disabled={activeFeature !== null}
                  className="flex-1 flex items-center justify-center gap-2 p-3 text-sm rounded-lg bg-gray-700/50 text-gray-300 border border-gray-600/50 hover:bg-gray-700 hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  {t("Edit Classes")}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Group 2: Execution Environment */}
        <div className={sectionClass}>
          <h3 className="text-gray-200 font-medium mb-4 flex items-center gap-2">
            {t("Execution Environment")}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col">
              <label className={labelClass}>{t("Backend")}</label>
              <select
                onChange={(e) => {
                  modelConfigRef.current.backend = e.target.value;
                  loadModel();
                }}
                disabled={activeFeature !== null}
                className={inputClass}
              >
                <option value="wasm">{t("Wasm (CPU)")}</option>
                <option value="webgpu">{t("WebGPU")}</option>
              </select>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>{t("Threads")}</label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max={navigator.hardwareConcurrency}
                  defaultValue={1}
                  disabled={activeFeature !== null}
                  onChange={handleThreadChange}
                  className={`${inputClass} pr-8`}
                  placeholder="4"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 text-xs pointer-events-none">
                  {t("cores")}
                </div>
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>{t("Camera Source")}</label>
              <select
                ref={cameraSelectorRef}
                disabled={activeFeature !== null}
                className={inputClass}
              >
                {cameras.length === 0 ? (
                  <option value="">{t("No cameras detected")}</option>
                ) : (
                  cameras.map((camera, index) => (
                    <option key={index} value={camera.deviceId}>
                      {camera.label || `Camera ${index + 1}`}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>{t("Image Strategy")}</label>
              <select
                disabled={activeFeature !== null}
                ref={imgszTypeSelectorRef}
                onChange={(e) => {
                  modelConfigRef.current.imgsz_type = e.target.value;
                }}
                className={inputClass}
              >
                <option value="dynamic">{t("Dynamic (Resize)")}</option>
                <option value="zeroPad">{t("Zero Padding")}</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Upload Model Dialog */}
      {uploadDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setUploadDialogOpen(false)}>
          <div
            className="bg-gray-800 rounded-2xl shadow-2xl p-6 w-full max-w-md border border-gray-700 mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-white mb-4">{t("Add Model")}</h3>
            <input type="file" accept=".onnx" hidden ref={fileInputRef}
              onChange={(e) => {
                if (e.target.files[0]) setUploadFile(e.target.files[0]);
              }}
            />
            <div className="grid gap-4">
              {/* 任务类型 — 平铺按钮 */}
              <div className="flex flex-col">
                <label className="text-gray-400 mb-2 text-xs uppercase tracking-wider font-semibold">{t("Task")}</label>
                <div className="flex gap-2">
                  {TASKS.map((task) => {
                    const labels = { detect: t("Object Detection"), pose: t("Pose Estimation"), seg: t("Segmentation") };
                    return (
                      <button key={task}
                        onClick={() => setUploadTask(task)}
                        className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium ${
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
                <div className="flex gap-2">
                  <button
                    onClick={() => setUploadModelType("standard")}
                    className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium ${
                      uploadModelType === "standard"
                        ? "bg-violet-500/20 text-violet-200 border-violet-500/40"
                        : "bg-gray-700/50 text-gray-300 border-gray-600/50 hover:bg-gray-700 hover:text-white"
                    }`}
                  >{t("Standard (NMS required)")}</button>
                  <button
                    onClick={() => setUploadModelType("end2end")}
                    className={`flex-1 p-2.5 text-sm rounded-lg border transition-colors font-medium ${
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
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => setUploadDialogOpen(false)}
                className="px-4 py-2 text-sm rounded-lg bg-gray-700 text-gray-300 hover:bg-gray-600 transition-colors">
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
                className="px-4 py-2 text-sm rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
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
