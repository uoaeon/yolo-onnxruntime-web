/**
 * 模型注册表 — 内置模型动态发现
 * Model Registry — built-in model discovery
 *
 * 内置模型存放在 public/models/ 下
 * 每个模型包含一个 .onnx 文件和可选的 .json 类别文件
 *
 * 自定义（上传）模型在主线程中以 blob URL 形式管理
 */

/** 内置模型元数据（在 dev/build 时由 Vite 插件自动生成基础项，也可手动添加）
 *  task: "detect" | "pose" | "seg"
 *  nmsPolicy: "forced-on" | "forced-off" | "optional"
 */
const BUILTIN_META = {
  "yolo26n": { task: "detect", numClasses: 80, nmsPolicy: "forced-off" },
  "yolo26s": { task: "detect", numClasses: 80, nmsPolicy: "forced-off" },
  "yolo12n": { task: "detect", numClasses: 80, nmsPolicy: "forced-on" },
  "yolo12s": { task: "detect", numClasses: 80, nmsPolicy: "forced-on" },
  "yolo11n": { task: "detect", numClasses: 80, nmsPolicy: "forced-on" },
  "yolo11s": { task: "detect", numClasses: 80, nmsPolicy: "forced-on" },
  "cropweed-折木": { task: "detect", numClasses: 2, nmsPolicy: "forced-on" },

  "yolo26n-pose": { task: "pose", numClasses: 1, nmsPolicy: "forced-off" },
  "yolo26s-pose": { task: "pose", numClasses: 1, nmsPolicy: "forced-off" },
  "yolo11n-pose": { task: "pose", numClasses: 1, nmsPolicy: "forced-on" },
  "yolo11s-pose": { task: "pose", numClasses: 1, nmsPolicy: "forced-on" },

  "yolo26n-seg": { task: "seg", numClasses: 80, nmsPolicy: "forced-off" },
  "yolo26s-seg": { task: "seg", numClasses: 80, nmsPolicy: "forced-off" },
  "yolo11n-seg": { task: "seg", numClasses: 80, nmsPolicy: "forced-on" },
  "yolo11s-seg": { task: "seg", numClasses: 80, nmsPolicy: "forced-on" },
};

/** 内置模型名称列表（按任务自动分组） */
const BUILTIN_NAMES = {};
for (const [name, meta] of Object.entries(BUILTIN_META)) {
  (BUILTIN_NAMES[meta.task] ??= []).push(name);
}

/** 有效的任务类型 */
export const TASKS = ["detect", "pose", "seg"];

/**
 * 获取指定任务类型的内置模型列表
 * @param {string} task - "detect" | "pose" | "seg"
 * @returns {Array<{name: string, path: string, numClasses: number, nmsPolicy: string}>}
 */
export function getBuiltinModels(task) {
  const names = BUILTIN_NAMES[task] || [];
  return names.map((name) => {
    const meta = BUILTIN_META[name] || { numClasses: 80, nmsPolicy: "optional" };
    return {
      name,
      path: `models/${name}.onnx`,
      numClasses: meta.numClasses,
      nmsPolicy: meta.nmsPolicy,
    };
  });
}

/**
 * 获取内置模型的 classes JSON URL
 * @param {string} modelName - 如 "yolo11n"
 * @param {string} task - "detect" | "pose" | "seg"
 * @param {string} baseUrl - import.meta.env.BASE_URL
 * @returns {string|null}
 */
export function getBuiltinClassUrl(modelName, task, baseUrl = "/") {
  if (modelName in BUILTIN_META) {
    return `${baseUrl}models/${modelName}.json`;
  }
  return null;
}

/**
 * 获取内置模型的类别数
 * @param {string} modelName
 * @returns {number}
 */
export function getBuiltinClassCount(modelName) {
  return BUILTIN_META[modelName]?.numClasses ?? 0;
}

/**
 * 获取模型的 NMS 策略
 * @param {string} modelName
 * @returns {"forced-on" | "forced-off" | "optional"}
 */
export function getNmsPolicy(modelName) {
  return BUILTIN_META[modelName]?.nmsPolicy ?? "optional";
}

/**
 * 判断是否为内置模型
 * @param {string} modelName
 * @returns {boolean}
 */
export function isBuiltinModel(modelName) {
  return modelName in BUILTIN_META;
}

export default {
  getBuiltinModels,
  getBuiltinClassUrl,
  getBuiltinClassCount,
  getNmsPolicy,
  isBuiltinModel,
  TASKS,
};
