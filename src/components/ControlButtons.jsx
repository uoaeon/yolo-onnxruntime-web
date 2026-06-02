import React, { memo, useState, useEffect, useCallback, useRef } from "react";
import { useLanguage } from "../i18n/LanguageContext";

const ControlButtons = memo(function ControlButtons({
  imgSrc,
  fileVideoRef,
  fileImageRef,
  cameraSelectorRef,
  cameras,
  handle_OpenVideo,
  handle_OpenImage,
  handle_ToggleCamera,
  handle_CameraSourceChange,
  activeFeature,
  rightPanelVisible,
  onToggleRightPanel,
  onDetectCameras,
}) {
  const { t } = useLanguage();

  // cameraDetectStatus: 'initial' → 'detecting' → 'ready' | 'none'
  const [cameraDetectStatus, setCameraDetectStatus] = useState('initial');
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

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

  const btnClass = hasPreview
    ? "controls-btn flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors duration-200 active:scale-95 border bg-gray-700/30 hover:bg-gray-700 text-gray-300 border-gray-600/30 hover:border-gray-500"
    : "controls-btn flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition-colors duration-200 active:scale-95 shadow-lg border bg-gray-700/50 hover:bg-gray-700 text-violet-300 border-violet-500/30 hover:border-violet-500/60 hover:shadow-violet-500/10";

  const activeClass = hasPreview
    ? "controls-btn flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors duration-200 active:scale-95 border bg-violet-500/10 hover:bg-violet-500/20 text-violet-400 border-violet-500/30 hover:border-violet-500/60"
    : "controls-btn flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition-colors duration-200 active:scale-95 shadow-lg border bg-violet-500/10 hover:bg-violet-500/20 text-violet-400 border-violet-500/30 hover:border-violet-500/60";

  const shrinkClass = shrinking ? "animate-shrink" : "";

  const iconSize = "w-5 h-5";

  return (
    <div className={`controls-bar ${hasPreview ? "controls-squished" : "controls-centered"}`}>
      {/* Hidden Inputs */}
      <input
        type="file"
        accept="video/mp4"
        hidden
        ref={fileVideoRef}
        onChange={(e) => {
          if (e.target.files[0]) {
            handle_OpenVideo(e.target.files[0]);
            e.target.value = null;
          }
        }}
      />

      <input
        type="file"
        accept="image/*"
        hidden
        ref={fileImageRef}
        onChange={(e) => {
          if (e.target.files[0]) {
            const file = e.target.files[0];
            const imgUrl = URL.createObjectURL(file);
            handle_OpenImage(imgUrl);
            e.target.value = null;
          }
        }}
      />

      <div className="controls-row">
        {/* Image Button */}
        <button
          className={`${activeFeature === "image" ? activeClass : btnClass} ${shrinkClass}`}
          onClick={() =>
            imgSrc ? handle_OpenImage() : fileImageRef.current.click()
          }
          title={activeFeature === "image" ? t("Close Image") : t("Open Image")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          {!hasPreview && <span>{activeFeature === "image" ? t("Close Image") : t("Open Image")}</span>}
        </button>

        {/* Camera Button */}
        <button
          className={`${activeFeature === "camera" ? activeClass : btnClass} ${shrinkClass}`}
          onClick={handle_ToggleCamera}
          title={activeFeature === "camera" ? t("Stop Camera") : t("Open Camera")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
          {!hasPreview && <span>{activeFeature === "camera" ? t("Stop Camera") : t("Open Camera")}</span>}
        </button>

        {/* Camera Source Selector / Detect Button */}
        {cameras.length > 0 ? (
          <select
            ref={cameraSelectorRef}
            onChange={(e) => {
              if (handle_CameraSourceChange) {
                handle_CameraSourceChange(e.target.value);
              }
            }}
            className={hasPreview
              ? "px-1.5 py-1 text-[10px] rounded-md bg-gray-800 text-gray-300 border border-gray-600 outline-none"
              : "px-3 py-2 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 outline-none"
            }
            title={t("Camera Source")}
          >
            {cameras.map((camera, index) => (
              <option key={index} value={camera.deviceId}>
                {camera.label || `Camera ${index + 1}`}
              </option>
            ))}
          </select>
        ) : (
          <button
            onClick={handleDetectClick}
            disabled={cameraDetectStatus === 'detecting'}
            className={hasPreview
              ? `controls-btn px-1.5 py-1 text-[10px] rounded-md bg-gray-800 text-gray-300 border border-gray-600 outline-none disabled:opacity-60 cursor-pointer ${shrinkClass}`
              : `controls-btn px-3 py-2 text-sm rounded-lg bg-gray-800 text-gray-100 border border-gray-600 focus:border-violet-500 focus:ring-1 focus:ring-violet-500 outline-none disabled:opacity-60 cursor-pointer ${shrinkClass}`
            }
            title={t("Camera Source")}
          >
            {cameraDetectStatus === 'detecting'
              ? t("Detecting cameras...")
              : cameraDetectStatus === 'none'
                ? t("No cameras detected")
                : t("Detect Cameras")}
          </button>
        )}

        {/* Toggle Right Panel Button */}
        <button
          onClick={onToggleRightPanel}
          className={hasPreview
            ? `controls-btn flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors duration-200 active:scale-95 border bg-gray-700/30 hover:bg-violet-500/20 text-gray-400 hover:text-violet-300 border-gray-600/30 hover:border-violet-500/40 ${shrinkClass}`
            : `controls-btn flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs transition-colors duration-200 active:scale-95 shadow-lg border bg-gray-700/30 hover:bg-violet-500/20 text-gray-400 hover:text-violet-300 border-gray-600/30 hover:border-violet-500/40 ${shrinkClass}`
          }
          title={rightPanelVisible ? t("Hide Settings") : t("Show Settings")}
        >
          <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            {rightPanelVisible ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            )}
          </svg>
          {!hasPreview && <span>{rightPanelVisible ? t("Hide Settings") : t("Show Settings")}</span>}
        </button>
      </div>
    </div>
  );
});

export default ControlButtons;
