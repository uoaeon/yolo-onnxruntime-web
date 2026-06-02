/**
 * 模型-类别绑定模块
 * Model-classes binding module
 */

import defaultClasses from "./yolo_classes.json";
import { getBuiltinClassUrl, getBuiltinClassCount } from "./model-registry";

/**
 * 返回内置模型的专属 classes JSON URL（委托给 model-registry）
 */
export function getModelClassUrl(modelName, task, baseUrl = "/") {
  return getBuiltinClassUrl(modelName, task, baseUrl);
}

export { getBuiltinClassCount };

/**
 * 从 URL 异步加载 classes JSON
 * 支持两种格式并统一归一化为对象格式 { "0": "name", ... }
 * @param {string} url
 * @returns {Promise<object|null>} 解析后的 classes 对象 或 null（加载失败）
 */
export async function loadClassesFromUrl(url) {
  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      console.warn(`[model-classes] Failed to load: ${url} (status ${resp.status})`);
      return null;
    }
    const data = await resp.json();
    // 验证结构 & 归一化
    if (!data || !data.classes) {
      console.warn(`[model-classes] Invalid format in: ${url}`);
      return null;
    }
    // 数组 → 对象
    if (Array.isArray(data.classes)) {
      const obj = {};
      data.classes.forEach((v, i) => { obj[i] = v; });
      data.classes = obj;
    }
    if (typeof data.classes !== "object") {
      console.warn(`[model-classes] Invalid classes type in: ${url}`);
      return null;
    }
    // 确保 classes_zh 存在
    if (!data.classes_zh || Array.isArray(data.classes_zh)) {
      if (Array.isArray(data.classes_zh)) {
        const obj = {};
        data.classes_zh.forEach((v, i) => { obj[i] = v; });
        data.classes_zh = obj;
      } else {
        data.classes_zh = data.classes; // fallback
      }
    }
    return data;
  } catch (err) {
    console.warn(`[model-classes] Error loading ${url}:`, err);
    return null;
  }
}

/**
 * 默认 COCO 类别（fallback / 无内置 classes JSON 的模型使用）
 */
export function getDefaultClasses() {
  return { classes: defaultClasses.classes, classes_zh: defaultClasses.classes_zh };
}

/**
 * 生成纯数字类别（用于没有 classes JSON 的模型）
 * @param {number} count
 * @returns {{ classes: object, classes_zh: object }}
 */
export function makeNumericClasses(count) {
  const obj = {};
  for (let i = 0; i < count; i++) obj[i] = String(i);
  return { classes: obj, classes_zh: obj };
}

/**
 * 从 classes 数据对象中提取类别数
 * @param {object} classesData - { classes: object|array, classes_zh: object|array }
 * @returns {number}
 */
export function getClassCount(classesData) {
  const c = classesData?.classes;
  if (!c) return 0;
  return Array.isArray(c) ? c.length : Object.keys(c).length;
}
