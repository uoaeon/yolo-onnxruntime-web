import React, { memo, useState, useEffect, useCallback, useRef, useLayoutEffect } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import CustomSelect from "./CustomSelect";

const ControlButtons = memo(function ControlButtons({
  imgSrc,
  fileVideoRef,
  fileImageRef,
  cameraSelectorRef,
  selectedCameraId,
  cameras,
  handle_OpenVideo,
  handle_OpenImage,
  handle_ToggleCamera,
  handle_CameraSourceChange,
  activeFeature,
  rightPanelVisible,
  onToggleRightPanel,
  onDetectCameras,
  onScreenshot,
  onDownload,
  modelLoading,
}) {
  const { t } = useLanguage();

  // cameraDetectStatus: 'initial' → 'detecting' → 'ready' | 'none'
  const [cameraDetectStatus, setCameraDetectStatus] = useState('initial');
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  // 窄屏检测
  const [isNarrow, setIsNarrow] = useState(() => window.innerWidth <= 680);
  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth <= 680);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ── 摄像头区域 FLIP 宽度动效 ──
  const cameraAreaRef = useRef(null);
  const prevCamerasLen = useRef(cameras.length);
  const prevWidthRef = useRef(0);

  useLayoutEffect(() => {
    const el = cameraAreaRef.current;
    if (!el) return;

    const currentWidth = el.offsetWidth;
    const changed = prevCamerasLen.current !== cameras.length;

    if (changed && prevWidthRef.current > 0 && currentWidth !== prevWidthRef.current) {
      // FLIP: 回退到旧宽度，再过渡到新宽度
      el.style.transition = "none";
      el.style.width = prevWidthRef.current + "px";
      el.offsetHeight; // force reflow
      el.style.transition = "width 300ms ease";
      el.style.width = currentWidth + "px";

      const onEnd = () => {
        el.style.width = "";
        el.style.transition = "";
        el.removeEventListener("transitionend", onEnd);
      };
      el.addEventListener("transitionend", onEnd);
    }

    prevCamerasLen.current = cameras.length;
    prevWidthRef.current = currentWidth;
  }, [cameras.length]);

  // If cameras arrive from elsewhere (e.g. toggleCamera), mark as ready
  useEffect(() => {
    if (cameras.length > 0 && cameraDetectStatus !== 'ready') {
      setCameraDetectStatus('ready');
    }
  }, [cameras.length, cameraDetectStatus]);

  const handleDetectClick = useCallback(async () => {
    if (cameraDetectStatus === 'detecting') return;
    setCameraDetectStatus('detecting');
    try {
      const list = await onDetectCameras();
      if (!mountedRef.current) return;
      setCameraDetectStatus(list && list.length > 0 ? 'ready' : 'none');
    } catch {
      if (!mountedRef.current) return;
      setCameraDetectStatus('none');
    }
  }, [cameraDetectStatus, onDetectCameras]);

  const hasPreview = activeFeature === "image" || activeFeature === "camera";

  // 追踪是否刚进入 squished 态，触发收缩动画
  const [shrinking, setShrinking] = useState(false);
  const prevHasPreview = useRef(hasPreview);
  useEffect(() => {
    if (hasPreview && !prevHasPreview.current) {
      setShrinking(true);
      const timer = setTimeout(() => setShrinking(false), 400);
      prevHasPreview.current = hasPreview;
      return () => clearTimeout(timer);
    }
    prevHasPreview.current = hasPreview;
  }, [hasPreview]);

  // 关闭预览时的丝滑退场动画
  const [exiting, setExiting] = useState(false);
  // 重置 exiting：当预览关闭后清理退场态
  useEffect(() => {
    if (!hasPreview) setExiting(false);
  }, [hasPreview]);
  const handleClose = useCallback(() => {
    setExiting(true);
    setTimeout(() => {
      if (activeFeature === "image") handle_OpenImage();
      else if (activeFeature === "camera") handle_ToggleCamera();
    }, 200);
  }, [activeFeature, handle_OpenImage, handle_ToggleCamera]);

  const btnClass = hasPreview
    ? "controls-btn flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-all duration-300 active:scale-95 border bg-gray-700/30 hover:bg-gray-700 text-gray-300 border-gray-600/30 hover:border-gray-500 whitespace-nowrap disabled:opacity-30 disabled:cursor-not-allowed"
    : "controls-btn flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition-all duration-300 active:scale-95 shadow-lg border bg-gray-700/50 hover:bg-gray-700 text-violet-300 border-violet-500/30 hover:border-violet-500/60 hover:shadow-violet-500/10 whitespace-nowrap disabled:opacity-30 disabled:cursor-not-allowed";

  const shrinkClass = shrinking ? "animate-shrink" : "";

  const iconSize = "w-5 h-5";

  // 仅在 squished 模式显示的按钮（centered 时缩为 0）
  const squishOnly = hasPreview
    ? ""
    : "!w-0 !min-w-0 !p-0 !m-0 !border-0 !opacity-0 !overflow-hidden pointer-events-none";

  // 仅在 centered 模式显示的文字标签（squished 时隐藏）
  const textOnly = hasPreview
    ? "hidden"
    : "";

  // 窄屏无预览 → 两列网格布局
  const narrowCentered = isNarrow && !hasPreview;

  return (
    <div className={`controls-bar ${exiting ? "controls-exiting" : hasPreview ? "controls-squished" : "controls-centered"}`}>
      {/* Hidden Inputs */}
      <input type="file" accept="video/mp4" hidden ref={fileVideoRef}
        onChange={(e) => { if (e.target.files[0]) { handle_OpenVideo(e.target.files[0]); e.target.value = null; } }} />
      <input type="file" accept="image/*" hidden ref={fileImageRef}
        onChange={(e) => { if (e.target.files[0]) { const file = e.target.files[0]; const imgUrl = URL.createObjectURL(file); handle_OpenImage(imgUrl); e.target.value = null; } }} />

      <div className={`controls-row ${narrowCentered ? "controls-narrow-centered" : ""}`}>
        {/* 关闭按钮 — 始终渲染，centered 时缩为 0 */}
        <button
          className={`controls-btn flex items-center gap-1 rounded-md text-[11px] font-medium transition-all duration-300 active:scale-95 border bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 border-red-500/20 hover:border-red-500/40 whitespace-nowrap ${squishOnly} ${shrinkClass} ${hasPreview ? "px-2 py-1" : ""}`}
          onClick={hasPreview ? handleClose : undefined}
          title={t("Close")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* 打开图片 — 始终渲染 */}
        <button
          style={narrowCentered ? { gridArea: "img-btn", justifySelf: "end" } : undefined}
          className={`${btnClass} ${shrinkClass}`}
          onClick={() => fileImageRef.current.click()}
          disabled={activeFeature === "loading" || modelLoading}
          title={hasPreview ? t("Open Image") : t("Open Image")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span className={`whitespace-nowrap ${textOnly}`}>{t("Open Image")}</span>
        </button>

        {/* 摄像头/拍照合并按钮 — 始终渲染 */}
        <button
          style={narrowCentered ? { gridArea: "cam-btn", justifySelf: "start" } : undefined}
          className={`controls-btn flex items-center gap-1 transition-all duration-300 active:scale-95 border whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${shrinkClass} ${
            activeFeature === "camera"
              ? "rounded-md text-[11px] font-medium px-2 py-1 bg-violet-500/10 hover:bg-violet-500/20 text-violet-400 hover:text-violet-300 border-violet-500/20 hover:border-violet-500/50"
              : hasPreview
                ? "rounded-md text-[11px] font-medium px-2 py-1 bg-gray-700/30 hover:bg-gray-700 text-gray-300 border-gray-600/30 hover:border-gray-500"
                : "rounded-xl text-sm font-bold px-5 py-3 justify-center gap-2 bg-gray-700/50 hover:bg-gray-700 text-violet-300 border-violet-500/30 hover:border-violet-500/60 hover:shadow-violet-500/10 shadow-lg"
          }`}
          onClick={activeFeature === "camera" ? onScreenshot : handle_ToggleCamera}
          disabled={activeFeature === "loading" || modelLoading}
          title={activeFeature === "camera" ? t("Take Photo") : t("Open Camera")}
        >
          {activeFeature === "camera" ? (
            <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          ) : (
            <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          )}
          <span className={`whitespace-nowrap ${textOnly}`}>{t("Open Camera")}</span>
        </button>

        {/* 摄像头选择器 — 窄屏+预览 → 仅 chevron 图标按钮；否则 grid 双元素 */}
        <div style={narrowCentered ? { gridArea: "cam-sel", justifySelf: "start" } : undefined}>
        {(isNarrow && hasPreview && cameras.length > 0) ? (
          <div ref={cameraAreaRef} className="inline-grid transition-none" style={{ gridTemplateAreas: '"cam"' }}>
            <div style={{ gridArea: "cam", opacity: 1, transition: "opacity 300ms" }}>
              <CustomSelect
                value={selectedCameraId}
                onChange={(v) => { if (handle_CameraSourceChange) handle_CameraSourceChange(v); }}
                className="controls-btn px-1.5 py-1 rounded-md text-gray-400"
                options={cameras.map((camera, index) => ({
                  value: camera.deviceId,
                  label: camera.label || `Camera ${index + 1}`,
                }))}
                renderTrigger={(label, isOpen) => (
                  <svg className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                )}
              />
            </div>
          </div>
        ) : (
        <div ref={cameraAreaRef} className="camera-source-select inline-grid transition-none" style={{ gridTemplateAreas: '"cam"' }}>
          <div
            style={{ gridArea: "cam", opacity: cameras.length > 0 ? 0 : 1, pointerEvents: cameras.length > 0 ? "none" : "auto", transition: "opacity 300ms" }}
          >
            <button onClick={handleDetectClick} disabled={cameraDetectStatus === 'detecting'}
              className={`transition-all duration-300 ${hasPreview
                ? `controls-btn px-1.5 py-1 text-[10px] rounded-md bg-gray-800 text-gray-300 border border-gray-600 outline-none disabled:opacity-60 cursor-pointer ${shrinkClass}`
                : `controls-btn px-3 py-2 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 outline-none disabled:opacity-60 cursor-pointer ${shrinkClass}`}`}
              title={t("Camera Source")}
            >
              {cameraDetectStatus === 'detecting' ? t("Detecting cameras...") : cameraDetectStatus === 'none' ? t("No cameras detected") : t("Detect Cameras")}
            </button>
          </div>
          <div
            style={{ gridArea: "cam", opacity: cameras.length > 0 ? 1 : 0, pointerEvents: cameras.length > 0 ? "auto" : "none", transition: "opacity 300ms" }}
          >
            <CustomSelect
              value={selectedCameraId}
              onChange={(v) => { if (handle_CameraSourceChange) handle_CameraSourceChange(v); }}
              className={`camera-source-select w-full ${hasPreview
                ? "px-1.5 py-1 text-[10px] rounded-md bg-gray-800 text-gray-300 border border-gray-600"
                : "px-3 py-2 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600"}`}
              options={cameras.map((camera, index) => ({
                value: camera.deviceId,
                label: camera.label || `Camera ${index + 1}`,
              }))}
            />
          </div>
        </div>
        )}
        </div>

        {/* 下载按钮 — 始终渲染，centered 时缩为 0 */}
        <button
          className={`controls-btn flex items-center gap-1 rounded-md text-[11px] font-medium transition-all duration-300 active:scale-95 border bg-gray-700/30 hover:bg-gray-700 text-gray-300 border-gray-600/30 hover:border-gray-500 whitespace-nowrap ${squishOnly} ${shrinkClass} ${hasPreview ? "px-2 py-1" : ""}`}
          onClick={hasPreview ? onDownload : undefined}
          title={t("Download")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
        </button>

        {/* 设置按钮 — 始终渲染 */}
        <button onClick={onToggleRightPanel}
          style={narrowCentered ? { gridArea: "settings-btn", justifySelf: "end" } : undefined}
          className={`controls-btn flex items-center gap-1 rounded-md transition-all duration-300 active:scale-95 border bg-gray-700/30 hover:bg-violet-500/20 text-gray-400 hover:text-violet-300 border-gray-600/30 hover:border-violet-500/40 ${shrinkClass} ${
            hasPreview ? "px-2 py-1 text-[11px] font-medium" : "justify-center gap-1.5 px-5 py-3 rounded-xl text-sm font-bold shadow-lg"
          }`}
          title={t("Settings")}
        >
          {/* 多图标 crossfade */}
          <span className="relative inline-flex items-center justify-center" style={{ width: iconSize === "w-5 h-5" ? "20px" : "20px", height: "20px" }}>
            {/* 齿轮 — 窄屏 / 宽屏无预览且面板关闭 */}
            <svg
              className="absolute inset-0 transition-opacity duration-300"
              style={{ opacity: isNarrow || (!hasPreview && !rightPanelVisible) ? 1 : 0 }}
              fill="none" viewBox="0 0 24 24" stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            {/* 叉号 — 宽屏无预览且面板打开 */}
            <svg
              className="absolute inset-0 transition-opacity duration-300"
              style={{ opacity: !isNarrow && !hasPreview && rightPanelVisible ? 1 : 0 }}
              fill="none" viewBox="0 0 24 24" stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
            {/* 双箭头 — 宽屏有预览：面板打开 ←→ 关闭 */}
            <svg
              className="absolute inset-0 transition-opacity duration-300"
              style={{ opacity: !isNarrow && hasPreview && rightPanelVisible ? 1 : 0 }}
              fill="none" viewBox="0 0 24 24" stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
            </svg>
            {/* 右箭头 — 宽屏有预览：面板关闭 */}
            <svg
              className="absolute inset-0 transition-opacity duration-300"
              style={{ opacity: !isNarrow && hasPreview && !rightPanelVisible ? 1 : 0 }}
              fill="none" viewBox="0 0 24 24" stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            </svg>
          </span>
          <span className={`whitespace-nowrap ${textOnly}`}>{t("Settings")}</span>
        </button>
      </div>
    </div>
  );
});

export default ControlButtons;
