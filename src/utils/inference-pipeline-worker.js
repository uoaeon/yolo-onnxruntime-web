import { modelLoader } from "./model-loader.js";
import { inferencePipeline } from "./inference-pipeline.js";

// Key: model name, value: { session, numClasses }
const modelCache = new Map();
const offscreen = new OffscreenCanvas(0, 0);
const ctx = offscreen.getContext("2d", { willReadFrequently: true });

self.addEventListener("message", async (event) => {
  const { type, config, bitmap } = event.data;
  const modelKey = config.model + config.task + config.backend;

  switch (event.data.type) {
    case "LOAD_MODEL": {
      let cached = modelCache.get(modelKey);
      let modelSession = cached?.session;
      let start = 0;
      let end = 0;
      let msg = `Model is already loaded in cache.`;
      let numClasses = 0;

      try {
        if (!modelSession) {
          start = performance.now();
          const result = await modelLoader(config.modelPath, config.backend, undefined, config.task, config.enableNMS);
          modelSession = result.session;
          numClasses = result.numClasses;
          end = performance.now();
          modelCache.set(modelKey, { session: modelSession, numClasses });
          msg = `Model loaded successfully.`;
        } else {
          // 缓存命中：从缓存取出 numClasses
          numClasses = cached?.numClasses || 0;
        }

        self.postMessage({
          type: "MODEL_LOADED",
          msg: msg,
          loadTime: (end - start).toFixed(2),
          numClasses: numClasses,
        });
      } catch (error) {
        self.postMessage({
          type: "MODEL_LOAD_ERROR",
          msg: `Failed to load model: ${error.message}`,
          error: error.message,
        });
      }
      break;
    }

    case "INFERENCE": {
      // get model session from cache
      const cached = modelCache.get(modelKey);
      const modelSession = cached?.session;

      offscreen.width = bitmap.width;
      offscreen.height = bitmap.height;
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      bitmap.close();

      const { results, maskImageData, inferenceTime } = await inferencePipeline(
        imageData,
        modelSession,
        config,
      );

      self.postMessage({
        type: "RESULT",
        results: results,
        maskImageData: maskImageData,
        inferenceTime: inferenceTime,
      });

      break;
    }

    default:
      console.warn(`Unknown message type: ${type}`);
      break;
  }
});
