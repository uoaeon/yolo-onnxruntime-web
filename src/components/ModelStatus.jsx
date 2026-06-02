import React, { memo } from "react";
import { useLanguage } from "../i18n/LanguageContext";

const ModelStatus = memo(function ModelStatus({
  warnUpTime,
  inferenceTime,
  statusMsg,
  statusColor,
  activeFeature,
  rightOverlay,
  onStatusBarClick,
  modelToast,
}) {
  const { t } = useLanguage();
  const isBusy = statusColor === "red" || statusColor === "blue";
  const hasPreview = activeFeature === "image" || activeFeature === "camera";

  // ── Toast 模式：居中红温提示，短暂显示后消失 ──
  if (modelToast) {
    return (
      <div className="status-bar status-bar-busy status-bar-toast">
        <div className="status-bar-inner-busy status-bar-inner-toast">
          <span className="text-[11px] text-red-200 font-medium">
            {modelToast}
          </span>
        </div>
      </div>
    );
  }

  // ── 红温忙碌态 ──
  if (isBusy) {
    return (
      <div className="status-bar status-bar-busy">
        <div className="status-bar-inner-busy">
          <div className="flex items-center gap-2">
            <span className="status-spinner" />
            <span className="text-[11px] text-red-200 font-medium">
              {statusMsg}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ── 正常态：左侧显示预览类型/提示，右侧显示指标 ──
  let leftLabel;
  if (hasPreview) {
    leftLabel = activeFeature === "camera" ? t("Live Stream") : t("Static Image");
  } else {
    leftLabel = t("Select media source to start");
  }

  return (
    <div
      className={`status-bar ${rightOverlay ? "status-bar-overlay" : ""}`}
      onClick={rightOverlay ? onStatusBarClick : undefined}
    >
      <div className="status-bar-inner">
        {/* Left: back arrow (overlay) or dot (normal) */}
        <div className="flex items-center gap-1.5 min-w-0">
          {rightOverlay ? (
            <svg className="w-4 h-4 text-violet-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          ) : (
            <span className={`status-dot ${hasPreview ? (activeFeature === "camera" ? "bg-red-400 animate-pulse" : "bg-violet-400") : "bg-gray-500"}`} />
          )}
          <span className="text-[11px] text-gray-300 truncate font-medium">
            {leftLabel}
          </span>
        </div>

        {/* Right: metrics (hidden when no meaningful data) */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1">
            <svg className="w-3 h-3 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            <span className="text-[10px] text-gray-500 uppercase tracking-wider">{t("Warm Up Time")}</span>
            <span className="text-[11px] text-gray-200 font-mono tabular-nums">{warnUpTime}</span>
            <span className="text-[10px] text-gray-600">{t("ms")}</span>
          </div>
          <div className="w-px h-3 bg-gray-700" />
          <div className="flex items-center gap-1">
            <svg className="w-3 h-3 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-[10px] text-gray-500 uppercase tracking-wider">{t("Inference Time")}</span>
            <span className="text-[11px] text-gray-200 font-mono tabular-nums">{inferenceTime}</span>
            <span className="text-[10px] text-gray-600">{t("ms")}</span>
          </div>
        </div>
      </div>
    </div>
  );
});

export default ModelStatus;

