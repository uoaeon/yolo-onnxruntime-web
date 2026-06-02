import "./assets/App.css";
import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from "react";
import { renderOverlay } from "./utils/render-overlay";
import { LanguageProvider, useLanguage } from "./i18n/LanguageContext";
import { ThemeProvider } from "./utils/theme";
import {
  getModelClassUrl,
  loadClassesFromUrl,
  getDefaultClasses,
  makeNumericClasses,
  getClassCount,
} from "./utils/model-classes";
import {
  getBuiltinModels,
  getBuiltinClassCount,
  getNmsPolicy,
  isBuiltinModel,
  TASKS,
} from "./utils/model-registry";
import {
  saveModelFile, loadModelFile, deleteModelFile,
  saveBuiltinModelCache, loadBuiltinModelCache, deleteBuiltinModelCache,
  saveCachedBuiltinNames, loadCachedBuiltinNames,
  saveCurrentConfig, loadCurrentConfig,
  saveCustomModelsMeta, loadCustomModelsMeta,
  saveCustomClasses, loadCustomClasses,
  saveClassFilter, loadClassFilter,
  clearAllStorage,
} from "./utils/storage";

// Hooks
import { useInferenceWorker } from "./hooks/useInferenceWorker";
import { useWebcam } from "./hooks/useWebcam";
import { useVideoProcessWorker } from "./hooks/useVideoProcessWorker";

// Components
import SettingsPanel from "./components/SettingsPanel";
import ImageDisplay from "./components/ImageDisplay";
import ControlButtons from "./components/ControlButtons";
import ModelStatus from "./components/ModelStatus";
import ClassesEditor from "./components/ClassesEditor";

const savedCfg = loadCurrentConfig();
const DEFAULT_MODEL_CONFIG = {
  inputShape: [1, 3, 640, 640],
  overlaySize: [640, 640],
  iouThreshold: 0.35,
  scoreThreshold: savedCfg.scoreThreshold,
  backend: savedCfg.backend,
  numThreads: savedCfg.numThreads,
  enableNMS: true,
  numClasses: 80,
  model: savedCfg.model,
  modelPath: "",
  task: savedCfg.task,
  imgszType: savedCfg.imgszType,
  classes: getDefaultClasses(),
  classFilter: null,  // null = all classes enabled; number[] = filtered indices
};

/** 默认 COCO classes 备份 */
const DEFAULT_CLASSES = getDefaultClasses();

function AppContent() {
  const { t, lang } = useLanguage();

  // ─── Classes State ──────────────────────────────
  // 内置 classes JSON 加载结果（针对当前模型+任务）
  const [builtinClassesData, setBuiltinClassesData] = useState(DEFAULT_CLASSES);
  // 自定义 classes — 从 localStorage 恢复（仅初始化一次）
  const [modelBoundClassesRef] = useState(() => {
    const saved = loadCustomClasses();
    const map = new Map();
    for (const [k, v] of Object.entries(saved)) map.set(k, v);
    return { current: map };
  });
  // 用于触发布尔值变更的状态版本
  const [modelBoundClassesVer, setModelBoundClassesVer] = useState(0);
  // 类别过滤器: null = 全选, number[] = 已启用的类别索引
  const [classFilter, setClassFilter] = useState(() => loadClassFilter(savedCfg.model));
  const [classFilterVer, setClassFilterVer] = useState(0);
  // Worker 报告的当前模型输出类别数（用于自定义类别校验）
  const [modelNumClasses, setModelNumClasses] = useState(80);
  const [currentTask, setCurrentTask] = useState(savedCfg.task);
  const [selectedModel, setSelectedModel] = useState(savedCfg.model);

  /** 当前模型（完整名称，如 "yolo11n" 或 blob URL） */
  const currentModelName = selectedModel;

  /** 是否有自定义类别 */
  const hasCustomClasses = modelBoundClassesRef.current.has(currentModelName);

  /** 类别来源 */
  const classSource = hasCustomClasses ? "custom" : "builtin";

  /** 当前活跃的 classes 原始数据（不分语言） */
  const activeClassesData = useMemo(() => {
    if (hasCustomClasses) {
      return modelBoundClassesRef.current.get(currentModelName);
    }
    return builtinClassesData;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentModelName, builtinClassesData, modelBoundClassesVer]);

  /** 类别数量 */
  const classCount = getClassCount(activeClassesData);

  // 根据当前语言选择类别（用于 canvas 渲染）
  const currentClassesObj = useMemo(
    () => ({
      classes: lang === "zh" ? activeClassesData.classes_zh : activeClassesData.classes,
    }),
    [lang, activeClassesData],
  );

  // 同步到 modelConfigRef 以便推理管线使用
  useEffect(() => {
    DEFAULT_MODEL_CONFIG.classes = activeClassesData;
  }, [activeClassesData]);

  // ─── Other State ────────────────────────────────
  const [processingStatus, setProcessingStatus] = useState({
    warnUpTime: 0,
    inferenceTime: 0,
    statusMsg: "Model not loaded",
    statusColor: "inherit",
    msgKey: "",
  });

  // ─── URL 模型指定 & Toast ───────────────────────
  const [modelToast, setModelToast] = useState(null);

  // 启动时解析 ?model= URL 参数
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlModel = params.get("model");
    if (!urlModel) return;

    // 检查所有任务的所有内置模型
    for (const task of TASKS) {
      const builtins = getBuiltinModels(task);
      const found = builtins.find((m) => m.name === urlModel);
      if (found) {
        setSelectedModel(urlModel);
        DEFAULT_MODEL_CONFIG.model = urlModel;
        DEFAULT_MODEL_CONFIG.task = task;
        setCurrentTask(task);
        // 清除 URL 参数
        const url = new URL(window.location);
        url.searchParams.delete("model");
        window.history.replaceState(null, "", url);
        return;
      }
    }

    // 模型不存在 → 红温提示
    const msg = t("Model not found: {name}").replace("{name}", urlModel);
    setModelToast(msg);
    // 清除 URL 参数
    const url = new URL(window.location);
    url.searchParams.delete("model");
    window.history.replaceState(null, "", url);
    // 2.5 秒后清除 toast
    const timer = setTimeout(() => setModelToast(null), 2500);
    return () => clearTimeout(timer);
  }, []);

  // 自定义 models — 按任务分组 { detect: [...], pose: [...], seg: [...] }
  const [customModelsByTask, setCustomModelsByTask] = useState(() => {
    const init = {};
    TASKS.forEach((t) => (init[t] = []));
    return init;
  });

  // 启动时从 IndexedDB 恢复自定义模型
  useEffect(() => {
    (async () => {
      const meta = loadCustomModelsMeta();
      if (!meta.length) {
        // 无持久化模型，但上次用的是自定义模型（旧 blob URL 已失效）→ 回退内置
        if (selectedModel.startsWith("blob:")) {
          const builtin = getBuiltinModels(currentTask);
          if (builtin.length > 0) {
            setSelectedModel(builtin[0].name);
            DEFAULT_MODEL_CONFIG.model = builtin[0].name;
          }
        }
        loadModel();
        return;
      }
      const byTask = {};
      TASKS.forEach((t) => (byTask[t] = []));
      for (const m of meta) {
        const restored = await loadModelFile(m.id);
        if (restored) {
          byTask[m.task].push({ name: m.name, url: restored.url, storageId: m.id, enableNMS: m.enableNMS ?? true, numClasses: m.numClasses ?? 80, uploadedAt: m.uploadedAt ?? 0 });
        }
      }
      setCustomModelsByTask(byTask);

      const allCustoms = Object.values(byTask).flat();

      // 如果 selectedModel 是失效的旧 blob URL，映射到恢复后的新 URL
      if (selectedModel.startsWith("blob:")) {
        const match = allCustoms.find((m) =>
          savedCfg.model.replace(/https?:\/\/[^/]+\//, "").includes(m.name.replace(/[^a-zA-Z0-9]/g, ""))
        ) || allCustoms[0];
        if (match) {
          setSelectedModel(match.url);
          DEFAULT_MODEL_CONFIG.model = match.url;
          DEFAULT_MODEL_CONFIG.enableNMS = match.enableNMS ?? true;
          DEFAULT_MODEL_CONFIG.numClasses = match.numClasses ?? 80;
        } else {
          // 无匹配 → 回退第一个内置模型
          const builtin = getBuiltinModels(currentTask);
          if (builtin.length > 0) {
            setSelectedModel(builtin[0].name);
            DEFAULT_MODEL_CONFIG.model = builtin[0].name;
          }
        }
      } else {
        // savedCfg.model 是名称，检查是否是恢复的自定义模型
        const match = allCustoms.find((m) => m.name === savedCfg.model);
        if (match) {
          setSelectedModel(match.url);
          DEFAULT_MODEL_CONFIG.model = match.url;
          DEFAULT_MODEL_CONFIG.enableNMS = match.enableNMS ?? true;
          DEFAULT_MODEL_CONFIG.numClasses = match.numClasses ?? 80;
        }
        // 否则就是内置模型名，保持不变
      }
      loadModel();
    })();
  }, []);
  const [cachedBuiltinNames, setCachedBuiltinNames] = useState(() => new Set(loadCachedBuiltinNames()));
  const [showClassesEditor, setShowClassesEditor] = useState(false);
  const [imgSrc, setImgSrc] = useState(null);
  const [activeFeature, setActiveFeature] = useState(null);

  // ─── Log state ──────────────────────────────────
  const [logMessages, setLogMessages] = useState([]);
  const logRef = useRef(logMessages);
  useEffect(() => { logRef.current = logMessages; }, [logMessages]);

  /** 追加一条日志（最多保留 20 条，后来者居上） */
  const addLog = useCallback((msg, key) => {
    const locale = lang === "zh" ? "zh-CN" : "en-US";
    const time = new Date().toLocaleTimeString(locale, { hour12: false });
    setLogMessages((prev) => {
      // 去重：相同消息 1 秒内不重复
      const last = prev[0];
      const dedupId = key || msg;
      if (last && last.msgKey === dedupId) return prev;
      const next = [{ time, msgKey: key || msg, msg }, ...prev];
      return next.length > 20 ? next.slice(0, 20) : next;
    });
  }, [lang]);

  // 捕获所有 statusMsg 变化写入日志
  const prevStatusMsgRef = useRef("");
  useEffect(() => {
    const msg = processingStatus.statusMsg;
    const key = processingStatus.msgKey || msg;
    if (msg && key !== prevStatusMsgRef.current) {
      addLog(msg, key);
      prevStatusMsgRef.current = key;
    }
  }, [processingStatus.statusMsg, processingStatus.msgKey, addLog]);

  // ─── Refs ───────────────────────────────────────
  const modelConfigRef = useRef(DEFAULT_MODEL_CONFIG);
  const cameraSelectorRef = useRef(null);
  const selectedCameraIdRef = useRef(null);
  const [selectedCameraId, setSelectedCameraId] = useState(null);
  const imgszTypeSelectorRef = useRef(null);
  const imgRef = useRef(null);
  const overlayRef = useRef(null);
  const cameraRef = useRef(null);
  const fileImageRef = useRef(null);
  const fileVideoRef = useRef(null);
  const activeFeatureRef = useRef(activeFeature);
  const isProcessingRef = useRef(false);
  const restartFeatureRef = useRef(null);
  const startImageLoopRef = useRef(null);
  const startCameraLoopRef = useRef(null);

  useEffect(() => {
    activeFeatureRef.current = activeFeature;
  }, [activeFeature]);

  // ─── Load classes for current model ────────────
  const loadClassesForCurrentModel = useCallback(async () => {
    const modelName = DEFAULT_MODEL_CONFIG.model;
    const task = DEFAULT_MODEL_CONFIG.task;
    const url = getModelClassUrl(modelName, task, import.meta.env.BASE_URL);
    if (url) {
      const data = await loadClassesFromUrl(url);
      if (data) {
        setBuiltinClassesData(data);
        return;
      }
    }
    // 仅从内置注册表获取类别数
    const count = getBuiltinClassCount(modelName);
    if (count > 0) {
      setModelNumClasses(count);
      setBuiltinClassesData(makeNumericClasses(count));
    } else if (!isBuiltinModel(modelName)) {
      // 自定义模型：使用元数据中存储的类别数
      const n = DEFAULT_MODEL_CONFIG.numClasses || 80;
      setModelNumClasses(n);
      setBuiltinClassesData(makeNumericClasses(n));
    }
    // else: 等待 worker 报告
  }, []);

  // ─── Worker Callbacks ───────────────────────────

  const handleInferenceResult = useCallback((data) => {
    const overlayCtx = overlayRef.current?.getContext("2d");
    if (!overlayCtx) return;

    overlayCtx.clearRect(0, 0, overlayCtx.canvas.width, overlayCtx.canvas.height);

    renderOverlay(
      data.results,
      data.maskImageData,
      overlayCtx,
      DEFAULT_MODEL_CONFIG.task,
      currentClassesObj,
    );

    setProcessingStatus((prev) => ({
      ...prev,
      inferenceTime: data.inferenceTime,
    }));

    isProcessingRef.current = false;
  }, [currentClassesObj]);

  const handleModelLoaded = useCallback((data) => {
    if (data.numClasses && data.numClasses > 0) {
      setModelNumClasses(data.numClasses);
      const modelName = DEFAULT_MODEL_CONFIG.model;
      if (!isBuiltinModel(modelName) && !modelBoundClassesRef.current.has(modelName)) {
        setBuiltinClassesData(makeNumericClasses(data.numClasses));
      }
    }
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: data.msg,
      statusColor: "green",
      warnUpTime: data.loadTime,
      msgKey: data.msg,
    }));

    // 恢复模型加载前的预览状态
    const restore = restartFeatureRef.current;
    restartFeatureRef.current = null;
    if (restore === "image") {
      activeFeatureRef.current = "image";
      setActiveFeature("image");
      startImageLoopRef.current?.();
    } else if (restore === "camera") {
      activeFeatureRef.current = "camera";
      setActiveFeature("camera");
      startCameraLoopRef.current?.();
    } else {
      setActiveFeature(null);
    }
  }, []);

  const handleModelLoadError = useCallback((data) => {
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: data.msg,
      statusColor: "red",
      msgKey: data.msg,
    }));

    const restore = restartFeatureRef.current;
    restartFeatureRef.current = null;
    if (restore === "image") {
      activeFeatureRef.current = "image";
      setActiveFeature("image");
      startImageLoopRef.current?.();
    } else if (restore === "camera") {
      activeFeatureRef.current = "camera";
      setActiveFeature("camera");
      startCameraLoopRef.current?.();
    } else {
      setActiveFeature(null);
    }
  }, []);

  const handleVideoStatusKey = useCallback((msg) => {
    setProcessingStatus((prev) => ({ ...prev, statusMsg: msg, msgKey: msg }));
  }, []);

  const handleVideoComplete = useCallback((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "processed_video.mp4";
    a.click();
    URL.revokeObjectURL(url);
    setActiveFeature(null);
  }, []);

  const modelLoading = useMemo(() => {
    return processingStatus.msgKey === "Loading model..." &&
      (activeFeature === "image" || activeFeature === "camera" || activeFeature === "loading");
  }, [processingStatus.msgKey, activeFeature]);

  // ─── Hooks ──────────────────────────────────────

  const { postMessage: postInferenceMessage } = useInferenceWorker({
    onModelLoaded: handleModelLoaded,
    onResult: handleInferenceResult,
    onError: handleModelLoadError,
  });

  const { cameras, getCameras, openCamera, closeCamera, cameraStatus } =
    useWebcam(cameraRef);

  useEffect(() => {
    if (cameraStatus.msg) {
      setProcessingStatus((prev) => ({
        ...prev,
        statusMsg: cameraStatus.msg,
        statusColor: cameraStatus.color,
        msgKey: cameraStatus.key || "",
      }));
    }
  }, [cameraStatus]);

  const { processVideo } = useVideoProcessWorker({
    onStatusUpdate: handleVideoStatusKey,
    onComplete: handleVideoComplete,
  });

  // ─── Logic ──────────────────────────────────────

  const loadModel = useCallback(async () => {
    const prevFeature = activeFeatureRef.current;
    restartFeatureRef.current = prevFeature;

    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: t("Loading model..."),
      statusColor: "red",
      msgKey: "Loading model...",
    }));
    // 热切换模型时不让预览消失（只保留状态栏 loading 提示）
    if (prevFeature !== "image" && prevFeature !== "camera") {
      setActiveFeature("loading");
    }

    await loadClassesForCurrentModel();

    const modelName = DEFAULT_MODEL_CONFIG.model;
    // 内置模型：根据 NMS 策略设置 enableNMS；自定义模型：由 handleAddModel/handleModelSelect 设置
    if (isBuiltinModel(modelName)) {
      DEFAULT_MODEL_CONFIG.enableNMS = getNmsPolicy(modelName) !== "forced-off";
    }

    let modelPath;
    if (isBuiltinModel(modelName)) {
      // 优先使用本地缓存的 blob URL
      const cached = await loadBuiltinModelCache(modelName);
      modelPath = cached ? cached.url : `${import.meta.env.BASE_URL}models/${modelName}.onnx`;
    } else {
      modelPath = modelName; // custom model: name IS the blob URL
    }

    DEFAULT_MODEL_CONFIG.modelPath = modelPath;

    postInferenceMessage({
      type: "LOAD_MODEL",
      config: DEFAULT_MODEL_CONFIG,
    });

    // 内置模型：若尚未缓存，后台异步下载到本地
    if (isBuiltinModel(modelName) && !modelPath.startsWith("blob:")) {
      const task = DEFAULT_MODEL_CONFIG.task;
      fetch(modelPath)
        .then((resp) => resp.arrayBuffer())
        .then((bytes) => saveBuiltinModelCache(modelName, bytes))
        .then(() => {
          setCachedBuiltinNames((prev) => {
            if (prev.has(modelName)) return prev;
            const next = new Set(prev);
            next.add(modelName);
            saveCachedBuiltinNames([...next]);
            return next;
          });
        })
        .catch((e) => console.warn("Background cache of builtin model failed:", e));
    }
  }, [postInferenceMessage, t, loadClassesForCurrentModel]);

  const startImageLoop = useCallback(() => {
    if (!imgRef.current) return;

    overlayRef.current.width = imgRef.current.naturalWidth;
    overlayRef.current.height = imgRef.current.naturalHeight;
    DEFAULT_MODEL_CONFIG.overlaySize = [
      overlayRef.current.width,
      overlayRef.current.height,
    ];

    const loop = async () => {
      if (activeFeatureRef.current !== "image") return;

      if (!isProcessingRef.current && imgRef.current) {
        isProcessingRef.current = true;
        try {
          const bitmap = await createImageBitmap(imgRef.current);
          postInferenceMessage(
            { type: "INFERENCE", config: DEFAULT_MODEL_CONFIG, bitmap },
            [bitmap],
          );
        } catch (e) {
          console.error("Image inference error:", e);
          isProcessingRef.current = false;
        }
      }
      requestAnimationFrame(loop);
    };
    loop();
  }, [postInferenceMessage]);

  // Enable inference via ENTER key (restart loop)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Enter" && imgSrc) {
        startImageLoop();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [imgSrc, startImageLoop]);

  // Camera Loop
  const startCameraLoop = useCallback(() => {
    const loop = async () => {
      if (activeFeatureRef.current !== "camera") return;

      if (!isProcessingRef.current && cameraRef.current?.readyState >= 2) {
        isProcessingRef.current = true;

        try {
          const bitmap = await createImageBitmap(cameraRef.current);

          if (overlayRef.current.width !== cameraRef.current.videoWidth ||
              overlayRef.current.height !== cameraRef.current.videoHeight) {
            overlayRef.current.width = cameraRef.current.videoWidth;
            overlayRef.current.height = cameraRef.current.videoHeight;
          }

          DEFAULT_MODEL_CONFIG.overlaySize = [
            overlayRef.current.width,
            overlayRef.current.height,
          ];

          postInferenceMessage(
            { type: "INFERENCE", config: DEFAULT_MODEL_CONFIG, bitmap },
            [bitmap],
          );
        } catch (e) {
          console.error("Frame capture error:", e);
          isProcessingRef.current = false;
        }
      }
      requestAnimationFrame(loop);
    };
    loop();
  }, [postInferenceMessage]);

  // 保持 ref 同步以便 handleModelLoaded 等回调使用
  useEffect(() => { startImageLoopRef.current = startImageLoop; });
  useEffect(() => { startCameraLoopRef.current = startCameraLoop; });

  // ─── Handlers ───────────────────────────────────

  const handleAddModel = useCallback(async (file, task, enableNMS = true, numClasses = 80) => {
    if (!file) return;
    const fileName = file.name.replace(/\.onnx$/i, "");
    // 持久化二进制到 IndexedDB
    const id = await saveModelFile(file);
    const meta = loadCustomModelsMeta();
    const uploadedAt = Date.now();
    meta.push({ id, name: fileName, task, enableNMS, numClasses, uploadedAt });
    saveCustomModelsMeta(meta);
    // 状态更新
    const fileUrl = URL.createObjectURL(file);
    setCustomModelsByTask((prev) => ({
      ...prev,
      [task]: [...prev[task], { name: fileName, url: fileUrl, storageId: id, enableNMS, numClasses, uploadedAt }],
    }));
    setCurrentTask(task);
    setSelectedModel(fileUrl);
    DEFAULT_MODEL_CONFIG.task = task;
    DEFAULT_MODEL_CONFIG.model = fileUrl;
    DEFAULT_MODEL_CONFIG.enableNMS = enableNMS;
    DEFAULT_MODEL_CONFIG.numClasses = numClasses;
    // 持久化模型名称（非 blob URL），刷新时可从 IndexedDB 匹配恢复
    saveCurrentConfig({
      task,
      model: fileName,
      backend: DEFAULT_MODEL_CONFIG.backend,
      numThreads: DEFAULT_MODEL_CONFIG.numThreads,
      imgszType: DEFAULT_MODEL_CONFIG.imgszType,
    });
    setTimeout(() => loadModel(), 0);
  }, [loadModel]);

  const handleAddModelForCurrentTask = useCallback((file, enableNMS, numClasses) => {
    handleAddModel(file, currentTask, enableNMS, numClasses);
  }, [handleAddModel, currentTask]);

  const handleDownloadBuiltinModel = useCallback(async (modelName, task) => {
    try {
      const url = `${import.meta.env.BASE_URL}models/${modelName}.onnx`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const bytes = await resp.arrayBuffer();
      await saveBuiltinModelCache(modelName, bytes);
      setCachedBuiltinNames((prev) => {
        const next = new Set(prev);
        next.add(modelName);
        saveCachedBuiltinNames([...next]);
        return next;
      });
    } catch (e) {
      console.error("Failed to cache builtin model:", e);
      setProcessingStatus((prev) => ({
        ...prev,
        statusMsg: t("Failed to download model"),
        statusColor: "red",
        msgKey: "Failed to download model",
      }));
    }
  }, [t]);

  const handleDeleteModel = useCallback((modelName, task) => {
    if (isBuiltinModel(modelName)) {
      // 内置模型：删除本地缓存
      deleteBuiltinModelCache(modelName);
      setCachedBuiltinNames((prev) => {
        const next = new Set(prev);
        next.delete(modelName);
        saveCachedBuiltinNames([...next]);
        return next;
      });
    } else {
      // 自定义模型：清理 IndexedDB + 元数据 + blob URL
      setCustomModelsByTask((prev) => {
        const removed = prev[task].find((m) => m.url === modelName);
        const next = { ...prev };
        next[task] = prev[task].filter((m) => m.url !== modelName);
        // 持久化清理
        const meta = loadCustomModelsMeta().filter((m) => m.id !== removed?.storageId);
        saveCustomModelsMeta(meta);
        if (removed?.storageId) deleteModelFile(removed.storageId);
        return next;
      });
      if (modelName.startsWith("blob:")) URL.revokeObjectURL(modelName);
      if (DEFAULT_MODEL_CONFIG.model === modelName) {
        const builtin = getBuiltinModels(task);
        if (builtin.length > 0) {
          setSelectedModel(builtin[0].name);
          DEFAULT_MODEL_CONFIG.model = builtin[0].name;
          saveCurrentConfig(DEFAULT_MODEL_CONFIG);
          setTimeout(() => loadModel(), 0);
        }
      }
    }
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: t("Model removed"),
      statusColor: "green",
      msgKey: "Model removed",
    }));
  }, [loadModel, t]);

  const handleOpenClassesEditor = useCallback(() => {
    setShowClassesEditor(true);
  }, []);

  const handleSaveClasses = useCallback(
    (enArr, zhArr) => {
      const enObj = {}; const zhObj = {};
      for (let i = 0; i < enArr.length; i++) { enObj[i] = enArr[i]; zhObj[i] = zhArr[i]; }
      const data = { classes: enObj, classes_zh: zhObj };
      modelBoundClassesRef.current.set(currentModelName, data);
      saveCustomClasses(modelBoundClassesRef.current);
      setModelBoundClassesVer((v) => v + 1);
      DEFAULT_MODEL_CONFIG.classes = data;
      setShowClassesEditor(false);
      setProcessingStatus((prev) => ({
        ...prev,
        statusMsg: t("Classes updated"),
        statusColor: "green",
        msgKey: "Classes updated",
      }));
    },
    [t, currentModelName],
  );

  const handleCloseClassesEditor = useCallback(() => {
    setShowClassesEditor(false);
  }, []);

  const handleClearCustomClasses = useCallback(() => {
    modelBoundClassesRef.current.delete(currentModelName);
    saveCustomClasses(modelBoundClassesRef.current);
    setModelBoundClassesVer((v) => v + 1);
    DEFAULT_MODEL_CONFIG.classes = builtinClassesData;
    setShowClassesEditor(false);
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: t("Custom classes cleared"),
      statusColor: "green",
      msgKey: "Custom classes cleared",
    }));
  }, [t, currentModelName, builtinClassesData]);

  const handleClassFilterChange = useCallback((enabledIndices) => {
    setClassFilter(enabledIndices);
    saveClassFilter(currentModelName, enabledIndices);
    setClassFilterVer((v) => v + 1);
  }, [currentModelName]);

  const handleOpenImage = useCallback(
    (imgUrl = null) => {
      if (imgUrl) {
        // 打开图片时自动关闭摄像头
        if (activeFeature === "camera") {
          closeCamera();
        }
        setImgSrc(imgUrl);
        setActiveFeature("image");
      } else if (imgSrc) {
        if (imgSrc.startsWith("blob:")) URL.revokeObjectURL(imgSrc);
        if (overlayRef.current) {
          overlayRef.current.width = 0;
          overlayRef.current.height = 0;
        }
        setImgSrc(null);
        setActiveFeature(null);
      }
    },
    [imgSrc, activeFeature, closeCamera],
  );

  const toggleCamera = useCallback(async () => {
    if (activeFeature === "camera") {
      closeCamera();
      if (overlayRef.current) {
        overlayRef.current.width = 0;
        overlayRef.current.height = 0;
      }
      setActiveFeature(null);
    } else {
      // 打开摄像头时自动关闭图片
      if (imgSrc) {
        if (imgSrc.startsWith("blob:")) URL.revokeObjectURL(imgSrc);
        setImgSrc(null);
      }
      const camerasList = await getCameras();
      if (camerasList.length > 0) {
        const selectedDeviceId = selectedCameraIdRef.current ?? camerasList[0].deviceId;
        selectedCameraIdRef.current = selectedDeviceId;
        setSelectedCameraId(selectedDeviceId);
        const success = await openCamera(selectedDeviceId);
        if (success) setActiveFeature("camera");
      } else {
        setProcessingStatus((prev) => ({
          ...prev,
          statusMsg: t("No cameras found"),
          statusColor: "red",
          msgKey: "No cameras found",
        }));
      }
    }
  }, [activeFeature, closeCamera, getCameras, openCamera, imgSrc, t]);

  const handleCameraLoad = useCallback(() => {
    startCameraLoop();
  }, [startCameraLoop]);

  const handleCameraSourceChange = useCallback(async (deviceId) => {
    selectedCameraIdRef.current = deviceId;
    setSelectedCameraId(deviceId);
    if (activeFeature === "camera") {
      // Camera running — restart with new device
      closeCamera();
      const success = await openCamera(deviceId);
      if (success) {
        startCameraLoop();
      } else {
        setActiveFeature(null);
      }
    }
    // If camera not running, the selector already holds the new value via ref — no action needed
  }, [activeFeature, closeCamera, openCamera, startCameraLoop]);

  const handleScreenshot = useCallback(() => {
    if (!cameraRef.current) return;
    const vw = cameraRef.current.videoWidth;
    const vh = cameraRef.current.videoHeight;
    if (!vw || !vh) return;

    const canvas = document.createElement("canvas");
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext("2d");
    // 只拍原始画面，不含标注
    ctx.drawImage(cameraRef.current, 0, 0);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      closeCamera();
      setImgSrc(url);
      setActiveFeature("image");
      activeFeatureRef.current = "image";
      startImageLoopRef.current?.();
    }, "image/png");
  }, [closeCamera]);

  const handleDownload = useCallback(() => {
    const source = activeFeatureRef.current === "camera" ? cameraRef.current : imgRef.current;
    if (!source) return;
    const w = activeFeatureRef.current === "camera" ? source.videoWidth : source.naturalWidth;
    const h = activeFeatureRef.current === "camera" ? source.videoHeight : source.naturalHeight;
    if (!w || !h) return;

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(source, 0, 0);
    // 含检测标注
    if (overlayRef.current) {
      ctx.drawImage(overlayRef.current, 0, 0);
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "detection.png";
      a.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }, []);

  const handleOpenVideo = useCallback(
    (file) => {
      if (file) {
        processVideo(file, DEFAULT_MODEL_CONFIG);
        setActiveFeature("video");
      }
    },
    [processVideo],
  );

  // ─── Sync state ⟷ ref ─────────────────────────
  useEffect(() => { DEFAULT_MODEL_CONFIG.task = currentTask; }, [currentTask]);
  useEffect(() => { DEFAULT_MODEL_CONFIG.model = selectedModel; }, [selectedModel]);
  useEffect(() => { DEFAULT_MODEL_CONFIG.classFilter = classFilter; }, [classFilter]);

  // ─── Auto-persist config ───────────────────────
  useEffect(() => {
    // blob URL 已在 handleAddModel 中以模型名称持久化，此处跳过
    if (selectedModel.startsWith("blob:")) return;
    saveCurrentConfig({
      task: currentTask,
      model: selectedModel,
      backend: DEFAULT_MODEL_CONFIG.backend,
      numThreads: DEFAULT_MODEL_CONFIG.numThreads,
      imgszType: DEFAULT_MODEL_CONFIG.imgszType,
      scoreThreshold: DEFAULT_MODEL_CONFIG.scoreThreshold,
    });
  }, [currentTask, selectedModel]);

  const handleTaskChange = useCallback((task) => {
    setCurrentTask(task);
    DEFAULT_MODEL_CONFIG.task = task;
    // Reset class filter when task changes
    setClassFilter(null);
    DEFAULT_MODEL_CONFIG.classFilter = null;
    // 自动选第一个内置模型
    const builtin = getBuiltinModels(task);
    if (builtin.length > 0) {
      setSelectedModel(builtin[0].name);
      DEFAULT_MODEL_CONFIG.model = builtin[0].name;
    }
    setTimeout(() => loadModel(), 0);
  }, [loadModel]);

  const handleModelSelect = useCallback((modelName) => {
    setSelectedModel(modelName);
    DEFAULT_MODEL_CONFIG.model = modelName;
    // Reset class filter and load from storage for this model
    const newFilter = loadClassFilter(modelName);
    setClassFilter(newFilter);
    DEFAULT_MODEL_CONFIG.classFilter = newFilter;
    // 自定义模型：应用其存储的 enableNMS
    if (modelName.startsWith("blob:")) {
      const allCustoms = Object.values(customModelsByTask).flat();
      const match = allCustoms.find((m) => m.url === modelName);
      if (match) {
        DEFAULT_MODEL_CONFIG.enableNMS = match.enableNMS ?? true;
        DEFAULT_MODEL_CONFIG.numClasses = match.numClasses ?? 80;
        saveCurrentConfig({
          task: currentTask,
          model: match.name,
          backend: DEFAULT_MODEL_CONFIG.backend,
          numThreads: DEFAULT_MODEL_CONFIG.numThreads,
          imgszType: DEFAULT_MODEL_CONFIG.imgszType,
          scoreThreshold: DEFAULT_MODEL_CONFIG.scoreThreshold,
        });
      }
    }
    setTimeout(() => loadModel(), 0);
  }, [loadModel, customModelsByTask, currentTask]);

  // ─── Reset all ─────────────────────────────────
  const handleResetAll = useCallback(async () => {
    if (!confirm(t("Reset all confirm"))) return;
    await clearAllStorage();
    window.location.reload();
  }, [t]);

  // ─── Computed: all models for current task ─────
  const allModelsForTask = useMemo(() => {
    const builtinRaw = getBuiltinModels(currentTask);
    const builtin = builtinRaw.map((m) => ({ ...m, isCached: cachedBuiltinNames.has(m.name) }));
    // 已缓存的排前面，内部保持原有顺序
    builtin.sort((a, b) => (b.isCached ? 1 : 0) - (a.isCached ? 1 : 0));
    const custom = (customModelsByTask[currentTask] || [])
      .slice()
      .sort((a, b) => (b.uploadedAt ?? 0) - (a.uploadedAt ?? 0));
    return { builtin, custom };
  }, [currentTask, cachedBuiltinNames, customModelsByTask]);

  // ─── Split Pane ─────────────────────────────────
  const SPLIT_RATIO_KEY = "split-right-ratio";
  const RIGHT_MIN_WIDTH = 280;
  const RIGHT_MAX_WIDTH = 600;
  const LEFT_MIN_WIDTH = 320;
  const DIVIDER_WIDTH = 8;

  // 存储比例 (0~1) 而非绝对像素值
  const [rightRatio, setRightRatio] = useState(() => {
    try {
      const saved = localStorage.getItem(SPLIT_RATIO_KEY);
      return saved ? parseFloat(saved) : 0.32;
    } catch {
      return 0.32;
    }
  });
  const NARROW_BREAKPOINT = 680;
  const defaultPanelVisible = window.innerWidth > NARROW_BREAKPOINT;
  const [rightPanelVisible, setRightPanelVisible] = useState(() => {
    const saved = localStorage.getItem("panel-visible");
    return saved !== null ? saved === "true" : defaultPanelVisible;
  });

  // 持久化设置面板显隐
  useEffect(() => {
    localStorage.setItem("panel-visible", String(rightPanelVisible));
  }, [rightPanelVisible]);

  // 窄屏挂载时面板是否已保存为可见（避免 ResizeObserver 错误关闭）
  const _initialNarrowVisible =
    window.innerWidth <= NARROW_BREAKPOINT &&
    localStorage.getItem("panel-visible") === "true";
  const [isDragging, setIsDragging] = useState(false);
  const splitContainerRef = useRef(null);
  const dragStartRatioRef = useRef(0);
  const dragStartXRef = useRef(0);
  const containerWidthRef = useRef(0);
  const rightRatioRef = useRef(rightRatio);

  // 根据容器宽度和比例计算实际像素宽度
  const computeRightWidth = useCallback(() => {
    const containerWidth = splitContainerRef.current?.clientWidth || 1280;
    const availableWidth = containerWidth - DIVIDER_WIDTH;
    const raw = Math.round(rightRatioRef.current * availableWidth);
    return Math.max(RIGHT_MIN_WIDTH, Math.min(RIGHT_MAX_WIDTH, raw));
  }, [rightRatio]);

  const [rightWidth, setRightWidth] = useState(() => {
    // 初始值用容器宽度估算（此时容器未挂载，用 window 宽度近似）
    const est = window.innerWidth - DIVIDER_WIDTH;
    const raw = Math.round(rightRatio * est);
    return Math.max(RIGHT_MIN_WIDTH, Math.min(RIGHT_MAX_WIDTH, raw));
  });

  // 同步 ref
  useEffect(() => {
    rightRatioRef.current = rightRatio;
  }, [rightRatio]);

  // 容器尺寸变化时重新计算右面板宽度
  useEffect(() => {
    const container = splitContainerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      const containerWidth = entries[0].contentRect.width;
      containerWidthRef.current = containerWidth;
      const availableWidth = containerWidth - DIVIDER_WIDTH;
      const raw = Math.round(rightRatioRef.current * availableWidth);
      const clamped = Math.max(RIGHT_MIN_WIDTH, Math.min(RIGHT_MAX_WIDTH, raw));
      setRightWidth(clamped);

      // 响应式自动隐藏：仅非覆盖模式才触发（通过 ref 获取最新 closeRightPanel）
      if (!rightOverlayRef.current && LEFT_MIN_WIDTH + DIVIDER_WIDTH + RIGHT_MIN_WIDTH > containerWidth) {
        closeRightPanelRef.current();
      }
    });

    observer.observe(container);

    // 初始保存比例
    if (!localStorage.getItem(SPLIT_RATIO_KEY)) {
      localStorage.setItem(SPLIT_RATIO_KEY, String(rightRatio));
    }

    return () => observer.disconnect();
  }, []);

  // 拖拽分割线
  const handleDividerMouseDown = useCallback((e) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartXRef.current = e.clientX;
    dragStartRatioRef.current = rightRatioRef.current;
    containerWidthRef.current = splitContainerRef.current?.clientWidth || 1280;

    const onMouseMove = (ev) => {
      const containerWidth = containerWidthRef.current;
      const availableWidth = containerWidth - DIVIDER_WIDTH;
      const delta = dragStartXRef.current - ev.clientX;
      const startPx = dragStartRatioRef.current * availableWidth;
      const newPx = Math.max(RIGHT_MIN_WIDTH, Math.min(RIGHT_MAX_WIDTH, startPx + delta));
      const newRatio = availableWidth > 0 ? newPx / availableWidth : 0.32;

      setRightRatio(newRatio);
      setRightWidth(newPx);
    };

    const onMouseUp = () => {
      setIsDragging(false);
      localStorage.setItem(SPLIT_RATIO_KEY, String(rightRatioRef.current));
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, []);

  // 切换右侧面板（窄屏走 history + 覆盖模式，宽屏正常切换）
  const [rightOverlay, setRightOverlay] = useState(_initialNarrowVisible);
  const rightOverlayRef = useRef(rightOverlay);
  useLayoutEffect(() => { rightOverlayRef.current = rightOverlay; }, [rightOverlay]);
  const [rightOverlayClosing, setRightOverlayClosing] = useState(false);
  const closingTimerRef = useRef(null);
  const closedByNarrowRef = useRef(false);
  const checkNarrow = useCallback(() => window.innerWidth <= NARROW_BREAKPOINT, []);

  const closeRightPanel = useCallback(() => {
    // 宽屏下用户手动关闭 → 清除自动恢复标记
    if (!checkNarrow()) closedByNarrowRef.current = false;
    if (rightOverlay && !rightOverlayClosing) {
      // 覆盖模式：先播放退场动画，再移除
      setRightOverlayClosing(true);
      closingTimerRef.current = setTimeout(() => {
        setRightPanelVisible(false);
        setRightOverlay(false);
        setRightOverlayClosing(false);
      }, 250);
    } else {
      setRightPanelVisible(false);
      setRightOverlay(false);
    }
  }, [rightOverlay, rightOverlayClosing, checkNarrow]);
  const closeRightPanelRef = useRef(closeRightPanel);
  useEffect(() => { closeRightPanelRef.current = closeRightPanel; }, [closeRightPanel]);

  // 清理动画定时器
  useEffect(() => {
    return () => {
      if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
    };
  }, []);

  const toggleRightPanel = useCallback(() => {
    setRightPanelVisible((prev) => {
      const next = !prev;
      if (next && checkNarrow()) {
        // 打开覆盖：清除可能正在进行的退场动画
        if (closingTimerRef.current) {
          clearTimeout(closingTimerRef.current);
          closingTimerRef.current = null;
        }
        setRightOverlayClosing(false);
        setOverlayTranslateX(window.innerWidth);
        setRightOverlay(true);
        window.history.pushState({ settingsOpen: true }, '');
      } else if (!next) {
        // 宽屏下用户手动关闭 → 清除窄屏自动恢复标记
        if (!checkNarrow()) closedByNarrowRef.current = false;
        setRightOverlay(false);
        setRightOverlayClosing(false);
        if (closingTimerRef.current) {
          clearTimeout(closingTimerRef.current);
          closingTimerRef.current = null;
        }
      }
      return next;
    });
  }, [checkNarrow]);

  // 浏览器返回 / 前进 → 关闭面板
  useEffect(() => {
    const onPopState = () => {
      if (rightOverlay || rightOverlayClosing) closeRightPanel();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [rightOverlay, rightOverlayClosing, closeRightPanel]);

  // ─── 窄屏设置覆盖：跟随手指 + 自动滑走 ──────
  const overlaySwipeRef = useRef({ startX: 0, dir: 0, active: false });
  const [overlayTranslateX, setOverlayTranslateX] = useState(0);
  const [overlaySwiping, setOverlaySwiping] = useState(false);
  const overlayTxRef = useRef(0);
  const SWIPE_THRESHOLD = 100;

  const handleOverlayTouchStart = useCallback((e) => {
    if (e.target.closest('input[type="range"], button, select, .fixed')) return;
    const t = e.touches[0];
    overlaySwipeRef.current = { startX: t.clientX, dir: 0, active: true };
  }, []);
  const handleOverlayTouchMove = useCallback((e) => {
    if (!overlaySwipeRef.current.active) return;
    const t = e.touches[0];
    const dx = t.clientX - overlaySwipeRef.current.startX;
    if (!overlaySwipeRef.current.dir) {
      if (Math.abs(dx) < 8) return;
      overlaySwipeRef.current.dir = dx > 0 ? 1 : -1;
    }
    if (overlaySwipeRef.current.dir === 1 && dx > 0) {
      overlayTxRef.current = dx;
      setOverlaySwiping(true);
      setOverlayTranslateX(dx);
    }
  }, []);
  const handleOverlayTouchEnd = useCallback(() => {
    const { dir, active } = overlaySwipeRef.current;
    overlaySwipeRef.current.active = false;
    if (!active) return; // 无 touchStart → touchend 是冒泡/代理事件，忽略
    if (dir !== 1) { setOverlaySwiping(false); setOverlayTranslateX(0); return; }
    setOverlaySwiping(false);
    if (overlayTxRef.current >= SWIPE_THRESHOLD) {
      // 越过阈值 → 滑出右侧 → 直接关闭（不用 closeRightPanel，避免 CSS animation 冲突）
      setOverlayTranslateX(overlayTxRef.current);
      requestAnimationFrame(() => setOverlayTranslateX(window.innerWidth + 16));
      setTimeout(() => {
        setOverlayTranslateX(0);
        setRightOverlay(false);
        setRightPanelVisible(false);
      }, 280);
    } else {
      // 未越过阈值 → 弹回原位
      setSlideIn(true);
      setOverlayTranslateX(overlayTxRef.current);
      requestAnimationFrame(() => {
        setOverlayTranslateX(0);
        setTimeout(() => setSlideIn(false), 280);
      });
    }
  }, []);

  // ─── 预览区域左滑召出设置（仅窄屏）────────────
  const previewSwipeRef = useRef({ startX: 0, dir: 0, active: false, overlayShown: false, ending: false });
  const openOverlay = useCallback(() => {
    overlayOpenedBySwipe.current = true;
    if (closingTimerRef.current) {
      clearTimeout(closingTimerRef.current);
      closingTimerRef.current = null;
    }
    setRightOverlayClosing(false);
    setOverlayTranslateX(window.innerWidth);
    setRightOverlay(true);
    setRightPanelVisible(true);
    window.history.pushState({ settingsOpen: true }, '');
  }, []);
  const handlePreviewTouchStart = useCallback((e) => {
    if (rightOverlay || rightOverlayClosing) return;
    if (e.target.closest('input[type="range"], button, select, .fixed')) return;
    const t = e.touches[0];
    previewSwipeRef.current = { startX: t.clientX, dir: 0, active: true, overlayShown: false, ending: false };
  }, [rightOverlay, rightOverlayClosing]);
  const handlePreviewTouchMove = useCallback((e) => {
    const pr = previewSwipeRef.current;
    if (!pr.active || pr.ending) return;
    const t = e.touches[0];
    const dx = pr.startX - t.clientX; // positive = finger moving left
    if (!pr.dir) {
      if (Math.abs(dx) < 8) return;
      pr.dir = dx > 0 ? 1 : -1;
    }
    if (pr.dir === 1 && dx > 0) {
      const clamped = Math.min(dx, window.innerWidth);
      if (!pr.overlayShown && clamped > 20) {
        pr.overlayShown = true;
        openOverlay();
      }
      if (pr.overlayShown) {
        // overlay 从右侧滑入：隐藏态 translateX(W)，完全可见 translateX(0)
        const tx = window.innerWidth - clamped;
        overlayTxRef.current = tx;
        setOverlaySwiping(true);
        setOverlayTranslateX(tx);
      }
    }
  }, [openOverlay]);
  const handlePreviewTouchEnd = useCallback(() => {
    const pr = previewSwipeRef.current;
    if (pr.ending) return;
    pr.ending = true;
    if (!pr.active || pr.dir !== 1) { setOverlaySwiping(false); setOverlayTranslateX(0); return; }
    setOverlaySwiping(false);
    const cur = overlayTxRef.current;
    if (window.innerWidth - cur >= SWIPE_THRESHOLD) {
      // 越过阈值 → 弹入到位（translateX → 0）
      setSlideIn(true);
      setOverlayTranslateX(cur);
      requestAnimationFrame(() => {
        setOverlayTranslateX(0);
        setTimeout(() => setSlideIn(false), 280);
      });
    } else {
      // 未越过阈值 → 滑回右侧 → 直接关闭
      setOverlayTranslateX(cur);
      requestAnimationFrame(() => setOverlayTranslateX(window.innerWidth + 16));
      setTimeout(() => {
        setOverlayTranslateX(0);
        setRightOverlay(false);
        setRightPanelVisible(false);
      }, 280);
    }
  }, []);

  // 滑入/滑出完成后重置 translateX；按钮点击时播放滑入动画
  const overlayOpenedBySwipe = useRef(_initialNarrowVisible);
  const slideInAnimatingRef = useRef(false);
  const [slideIn, setSlideIn] = useState(_initialNarrowVisible);
  useLayoutEffect(() => {
    if (!rightOverlay) {
      setOverlayTranslateX(0);
      overlayOpenedBySwipe.current = false;
      setSlideIn(false);
      slideInAnimatingRef.current = false;
      return;
    }
    if (overlayOpenedBySwipe.current || slideInAnimatingRef.current) return;
    slideInAnimatingRef.current = true;
    // 非手势打开（按钮点击）→ 滑入动画
    setSlideIn(true);
    setOverlayTranslateX(window.innerWidth);
    requestAnimationFrame(() => {
      setOverlayTranslateX(0);
      setTimeout(() => {
        setSlideIn(false);
        slideInAnimatingRef.current = false;
      }, 280);
    });
  }, [rightOverlay]);

  // 宽屏 → 清除 overlay；若面板因窄屏被关闭，自动恢复
  // 窄屏 → 标记「正在窄屏」以在变宽时自动恢复
  const wasNarrowRef = useRef(checkNarrow());
  const panelWasVisibleRef = useRef(true);
  useEffect(() => {
    const nowNarrow = checkNarrow();
    if (!nowNarrow) {
      setRightOverlay(false);
      // 从窄屏变宽：如果面板是关闭的且在窄屏期间被关闭过，自动恢复
      if (wasNarrowRef.current && closedByNarrowRef.current) {
        setRightPanelVisible(true);
        closedByNarrowRef.current = false;
      }
    } else if (!wasNarrowRef.current) {
      // 刚从宽屏进入窄屏：只有面板本来是可见的才允许变宽后自动恢复
      closedByNarrowRef.current = panelWasVisibleRef.current;
    }
    wasNarrowRef.current = nowNarrow;
    panelWasVisibleRef.current = rightPanelVisible;
  }, [rightWidth, checkNarrow, rightPanelVisible]);

  // ─── Render ─────────────────────────────────────

  return (
    <div className="app-root">
      {/* ═══ 全局顶条：性能指标 ═══ */}
      <ModelStatus
        warnUpTime={processingStatus.warnUpTime}
        inferenceTime={processingStatus.inferenceTime}
        statusMsg={processingStatus.statusMsg}
        statusColor={processingStatus.statusColor}
        activeFeature={activeFeature}
        rightOverlay={rightOverlay}
        onStatusBarClick={closeRightPanel}
        modelToast={modelToast}
      />

      {/* ═══ 主分屏区域 ═══ */}
      <div className={`split-container ${isDragging ? "is-dragging" : ""}`} ref={splitContainerRef}>
        {/* ── 窄屏覆盖遮罩 ── */}
        {(rightOverlay || rightOverlayClosing) && (
          <div
            className={`settings-overlay ${rightOverlayClosing ? "settings-overlay-closing" : ""}`}
            onClick={closeRightPanel}
          />
        )}

        {/* ── 左屏：预览 + 控制按钮 ── */}
        <div
          className={`split-left ${activeFeature !== "image" && activeFeature !== "camera" ? "no-preview" : ""}`}
          onTouchStart={handlePreviewTouchStart}
          onTouchMove={handlePreviewTouchMove}
          onTouchEnd={handlePreviewTouchEnd}
        >
          <ImageDisplay
            cameraRef={cameraRef}
            imgRef={imgRef}
            overlayRef={overlayRef}
            imgSrc={imgSrc}
            onCameraLoad={handleCameraLoad}
            onImageLoad={startImageLoop}
            activeFeature={activeFeature}
          />

          <ControlButtons
            imgSrc={imgSrc}
            fileVideoRef={fileVideoRef}
            fileImageRef={fileImageRef}
            cameraSelectorRef={cameraSelectorRef}
            selectedCameraId={selectedCameraId ?? cameras[0]?.deviceId ?? null}
            cameras={cameras}
            handle_OpenVideo={handleOpenVideo}
            handle_OpenImage={handleOpenImage}
            handle_ToggleCamera={toggleCamera}
            handle_CameraSourceChange={handleCameraSourceChange}
            activeFeature={activeFeature}
            rightPanelVisible={rightPanelVisible}
            onToggleRightPanel={toggleRightPanel}
            onDetectCameras={getCameras}
            onScreenshot={handleScreenshot}
            onDownload={handleDownload}
            modelLoading={modelLoading}
          />
        </div>

        {/* ── 可拖拽分割线（覆盖模式隐藏）── */}
        {rightPanelVisible && !rightOverlay && (
          <div
            className={`split-divider ${isDragging ? "!bg-violet-500" : ""}`}
            onMouseDown={handleDividerMouseDown}
          />
        )}

        {/* ── 右屏：设置面板（正常模式，参与 flex 布局）── */}
        {!rightOverlay && (
          <div
            className={`split-right ${rightPanelVisible ? "" : "split-right-hidden"}`}
            style={{ width: rightPanelVisible ? rightWidth : 0 }}
          >
            <SettingsPanel
              imgszTypeSelectorRef={imgszTypeSelectorRef}
              modelConfigRef={modelConfigRef}
              allModels={allModelsForTask}
              activeFeature={activeFeature}
              currentTask={currentTask}
              selectedModel={selectedModel}
              classFilter={classFilter}
              onClassFilterChange={handleClassFilterChange}
              activeClassesData={activeClassesData}
              classCount={classCount}
              onTaskChange={handleTaskChange}
              onModelSelect={handleModelSelect}
              onDeleteModel={handleDeleteModel}
              onDownloadModel={handleDownloadBuiltinModel}
              onAddModel={handleAddModelForCurrentTask}
              onEditClasses={handleOpenClassesEditor}
              onResetAll={handleResetAll}
              logMessages={logMessages}
              loadModel={loadModel}
            />
          </div>
        )}
      </div>

      {/* ── 右屏：设置面板（覆盖模式，在 flex 容器外，不参与 flex 布局）── */}
      {(rightOverlay || rightOverlayClosing) && (
        <div
          className={`split-right split-right-overlay ${rightOverlayClosing ? "split-right-overlay-closing" : ""}`}
          style={
            rightOverlayClosing
              ? undefined
              : overlaySwiping
                ? { transform: `translateX(${overlayTranslateX}px)`, transition: "none" }
                : slideIn || overlayTranslateX !== 0
                  ? { transform: `translateX(${overlayTranslateX}px)`, transition: "transform 0.25s ease" }
                  : undefined
          }
          onTouchStart={handleOverlayTouchStart}
          onTouchMove={handleOverlayTouchMove}
          onTouchEnd={handleOverlayTouchEnd}
        >
          <SettingsPanel
            imgszTypeSelectorRef={imgszTypeSelectorRef}
            modelConfigRef={modelConfigRef}
            allModels={allModelsForTask}
            activeFeature={activeFeature}
            currentTask={currentTask}
            selectedModel={selectedModel}
            classFilter={classFilter}
            onClassFilterChange={handleClassFilterChange}
            activeClassesData={activeClassesData}
            classCount={classCount}
            onTaskChange={handleTaskChange}
            onModelSelect={handleModelSelect}
            onDeleteModel={handleDeleteModel}
            onDownloadModel={handleDownloadBuiltinModel}
            onAddModel={handleAddModelForCurrentTask}
            onEditClasses={handleOpenClassesEditor}
            onResetAll={handleResetAll}
            logMessages={logMessages}
            loadModel={loadModel}
          />
        </div>
      )}

      {/* ═══ 模态弹窗 ═══ */}
      {showClassesEditor && (
        <ClassesEditor
          classCount={classCount}
          initialEn={activeClassesData.classes}
          initialZh={activeClassesData.classes_zh}
          onSave={handleSaveClasses}
          onClose={handleCloseClassesEditor}
          onReset={handleClearCustomClasses}
        />
      )}
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <AppContent />
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
