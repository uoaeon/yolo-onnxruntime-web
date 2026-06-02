import { InferenceSession, Tensor, env } from "onnxruntime-web/webgpu";

export async function modelLoader(model_path, backend, numThreads = 1, task = "detect", enableNMS = true) {
  const DEFAULT_INPUT_SIZE = [1, 3, 640, 640];

  // activate SIMD (faster cpu), multi-threading, if wasm backend
  // default is false, 1 thread
  // env.wasm.simd = true;
  // env.wasm.numThreads = numThreads;

  let yolo_model;
  const sessionOptions = {
    executionProviders: [backend],
    // graphOptimizationLevel: "all",
    enableCpuMemArena: false, // true: more memory but faster
    enableMemPattern: false, // same.
  };

  try {
    // load model
    yolo_model = await InferenceSession.create(model_path, sessionOptions);
  } catch (e) {
    console.error("Failed to create inference session with SIMD:", e);
    if (backend === "wasm" && env.wasm.simd) {
      console.warn("Retrying without SIMD...");
      env.wasm.simd = false;
      yolo_model = await InferenceSession.create(model_path, sessionOptions);
    } else {
      throw e;
    }
  }

  // warm up
  const dummy_input_tensor = new Tensor(
    "float32",
    new Float32Array(DEFAULT_INPUT_SIZE.reduce((a, b) => a * b)),
    DEFAULT_INPUT_SIZE,
  );
  const warmupResults = await yolo_model.run({ images: dummy_input_tensor });

  // 从 warmup 输出 tensor 中提取类别数
  let numClasses = 0;
  const outputNames = yolo_model.outputNames;

  if (!enableNMS) {
    // End2End 格式（YOLO26）：tensor [1, 300, 6]，dims[1] 是最大检测数而非类别数
    // 返回 0，由主线程从 BUILTIN_CLASS_COUNTS 查表获取
    numClasses = 0;
  } else if (outputNames && outputNames.length > 0) {
    const outputTensor = warmupResults[outputNames[0]];
    if (outputTensor && outputTensor.dims && outputTensor.dims.length >= 2) {
      const dim1 = outputTensor.dims[1];
      // 传统 NMS 格式：类别数编码在 dims[1] 中
      if (task === "seg") {
        // seg: dims[1] = 4 (bbox) + N (classes) + 32 (mask weights)
        numClasses = dim1 - 4 - 32;
      } else if (task === "pose") {
        // pose: 始终为 1（person）
        numClasses = 1;
      } else {
        // detect: dims[1] = 4 (bbox) + N (classes)
        numClasses = dim1 - 4;
      }
    }
  }

  for (const key in warmupResults) {
    warmupResults[key].dispose();
  }
  dummy_input_tensor.dispose();

  return { session: yolo_model, numClasses };
}
