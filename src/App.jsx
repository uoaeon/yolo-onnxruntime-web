import "./assets/App.css";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { renderOverlay } from "./utils/render-overlay";
import { LanguageProvider, useLanguage } from "./i18n/LanguageContext";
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
  scoreThreshold: 0.45,
  backend: savedCfg.backend,
  numThreads: savedCfg.numThreads,
  enableNMS: true,
  numClasses: 80,
  model: savedCfg.model,
  modelPath: "",
  task: savedCfg.task,
  imgszType: savedCfg.imgszType,
  classes: getDefaultClasses(),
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
  });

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

  // ─── Refs ───────────────────────────────────────
  const modelConfigRef = useRef(DEFAULT_MODEL_CONFIG);
  const cameraSelectorRef = useRef(null);
  const imgszTypeSelectorRef = useRef(null);
  const imgRef = useRef(null);
  const overlayRef = useRef(null);
  const cameraRef = useRef(null);
  const fileImageRef = useRef(null);
  const fileVideoRef = useRef(null);
  const activeFeatureRef = useRef(activeFeature);
  const isProcessingRef = useRef(false);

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
    }));
    setActiveFeature(null);
  }, []);

  const handleModelLoadError = useCallback((data) => {
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: data.msg,
      statusColor: "red",
    }));
    setActiveFeature(null);
  }, []);

  const handleVideoStatusKey = useCallback((msg) => {
    setProcessingStatus((prev) => ({ ...prev, statusMsg: msg }));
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
      }));
    }
  }, [cameraStatus]);

  const { processVideo } = useVideoProcessWorker({
    onStatusUpdate: handleVideoStatusKey,
    onComplete: handleVideoComplete,
  });

  // ─── Logic ──────────────────────────────────────

  const loadModel = useCallback(async () => {
    setProcessingStatus((prev) => ({
      ...prev,
      statusMsg: t("Loading model..."),
      statusColor: "red",
    }));
    setActiveFeature("loading");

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

  const imageLoad = useCallback(async () => {
    if (!imgRef.current) return;
    overlayRef.current.width = imgRef.current.naturalWidth;
    overlayRef.current.height = imgRef.current.naturalHeight;

    DEFAULT_MODEL_CONFIG.overlaySize = [
      overlayRef.current.width,
      overlayRef.current.height,
    ];

    const bitmap = await createImageBitmap(imgRef.current);
    postInferenceMessage(
      { type: "INFERENCE", config: DEFAULT_MODEL_CONFIG, bitmap },
      [bitmap],
    );
  }, [postInferenceMessage]);

  // Enable inference via ENTER key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Enter" && imgSrc) {
        imageLoad();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [imgSrc, imageLoad]);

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
    }));
  }, [t, currentModelName, builtinClassesData]);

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
        const selectedDeviceId = cameraSelectorRef.current?.value ?? camerasList[0].deviceId;
        const success = await openCamera(selectedDeviceId);
        if (success) setActiveFeature("camera");
      } else {
        setProcessingStatus((prev) => ({
          ...prev,
          statusMsg: t("No cameras found"),
          statusColor: "red",
        }));
      }
    }
  }, [activeFeature, closeCamera, getCameras, openCamera, imgSrc, t]);

  const handleCameraLoad = useCallback(() => {
    startCameraLoop();
  }, [startCameraLoop]);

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
    });
  }, [currentTask, selectedModel]);

  const handleTaskChange = useCallback((task) => {
    setCurrentTask(task);
    DEFAULT_MODEL_CONFIG.task = task;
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

  // ─── Render ─────────────────────────────────────

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-4 lg:px-6 py-4 sm:py-6 bg-gray-900 min-h-screen">
      <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-center mb-4 sm:mb-6 text-white">
        <span className="block sm:inline">{t("YOLO Multi task")}</span>
        <span className="bg-gradient-to-r from-violet-500 to-fuchsia-500 bg-clip-text text-transparent block sm:inline">
          {" "}
          {t("Object Detection")}
        </span>
      </h1>
      <SettingsPanel
        cameraSelectorRef={cameraSelectorRef}
        imgszTypeSelectorRef={imgszTypeSelectorRef}
        modelConfigRef={modelConfigRef}
        cameras={cameras}
        allModels={allModelsForTask}
        activeFeature={activeFeature}
        currentTask={currentTask}
        selectedModel={selectedModel}
        onTaskChange={handleTaskChange}
        onModelSelect={handleModelSelect}
        onDeleteModel={handleDeleteModel}
        onDownloadModel={handleDownloadBuiltinModel}
        onAddModel={handleAddModelForCurrentTask}
        onEditClasses={handleOpenClassesEditor}
        onResetAll={handleResetAll}
        loadModel={loadModel}
      />

      <ImageDisplay
        cameraRef={cameraRef}
        imgRef={imgRef}
        overlayRef={overlayRef}
        imgSrc={imgSrc}
        onCameraLoad={handleCameraLoad}
        onImageLoad={imageLoad}
        activeFeature={activeFeature}
      />
      <ControlButtons
        imgSrc={imgSrc}
        fileVideoRef={fileVideoRef}
        fileImageRef={fileImageRef}
        handle_OpenVideo={handleOpenVideo}
        handle_OpenImage={handleOpenImage}
        handle_ToggleCamera={toggleCamera}
        activeFeature={activeFeature}
      />

      <ModelStatus
        warnUpTime={processingStatus.warnUpTime}
        inferenceTime={processingStatus.inferenceTime}
        statusMsg={processingStatus.statusMsg}
        statusColor={processingStatus.statusColor}
      />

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
    <LanguageProvider>
      <AppContent />
    </LanguageProvider>
  );
}

export default App;
