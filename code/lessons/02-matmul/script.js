// 简单的打印工具
function log(html) {
  document.getElementById('output').innerHTML += `<div>${html}</div>`;
}

// 打印矩阵的辅助函数
function printMatrix(name, data, rows, cols) {
  let html = `<div class="matrix"><div class="title">${name} (${rows}x${cols})</div>`;
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      line += data[r * cols + c].toFixed(0).padStart(4, ' ') + " ";
    }
    html += `<div>${line}</div>`;
  }
  html += "</div>";
  log(html);
}

async function init() {
  if (!navigator.gpu) return log("❌ 不支持 WebGPU");
  const adapter = await navigator.gpu.requestAdapter();
  const device = await adapter.requestDevice();

  // ==========================================
  // 1. 定义矩阵形状
  // ==========================================
  // A(2x4) * B(4x2) = C(2x2)
  const firstMatrix = new Float32Array([
    1, 2, 3, 4,
    5, 6, 7, 8
  ]); // 2 rows, 4 cols
  const inputRows = 2;
  const commonDim = 4; // A的列数 = B的行数

  const secondMatrix = new Float32Array([
    1, 2,
    3, 4,
    5, 6,
    7, 8
  ]); // 4 rows, 2 cols
  const outputCols = 2;

  log("<h3>📊 准备数据 (CPU):</h3>");
  printMatrix("Matrix A", firstMatrix, inputRows, commonDim);
  printMatrix("Matrix B", secondMatrix, commonDim, outputCols);

  // ==========================================
  // 2. 创建 GPU Buffer
  // ==========================================
  // 创建并写入 A
  const gpuBufferFirstMatrix = device.createBuffer({
    size: firstMatrix.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true
  });
  new Float32Array(gpuBufferFirstMatrix.getMappedRange()).set(firstMatrix);
  gpuBufferFirstMatrix.unmap();

  // 创建并写入 B
  const gpuBufferSecondMatrix = device.createBuffer({
    size: secondMatrix.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true
  });
  new Float32Array(gpuBufferSecondMatrix.getMappedRange()).set(secondMatrix);
  gpuBufferSecondMatrix.unmap();

  // 创建 C (用于存结果)
  const resultMatrixBufferSize = Float32Array.BYTES_PER_ELEMENT * (inputRows * outputCols);
  const resultMatrixBuffer = device.createBuffer({
    size: resultMatrixBufferSize,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
  });

  // ==========================================
  // 3. 编写 Shader (核心算法)
  // ==========================================
  const shaderModule = device.createShaderModule({
    code: `
      struct Matrix {
        size : vec2<f32>,
        numbers : array<f32>,
      }

      @group(0) @binding(0) var<storage, read> firstMatrix : array<f32>;
      @group(0) @binding(1) var<storage, read> secondMatrix : array<f32>;
      @group(0) @binding(2) var<storage, read_write> resultMatrix : array<f32>;

      @compute @workgroup_size(8, 8) 
      fn main(@builtin(global_invocation_id) global_id : vec3<u32>) {
        // 这里的 global_id.x 对应列 (col)，global_id.y 对应行 (row)
        // 这一步是关键：把 3D 的线程 ID 映射到 2D 矩阵坐标
        
        // 我们的目标是算出 C[row, col]
        let row = global_id.y;
        let col = global_id.x;

        // 这里的维度是写死的，作为教学演示
        let width_A = 4u; // commonDim
        let width_B = 2u; // outputCols
        let width_C = 2u; // outputCols

        // 边界检查：防止线程跑出矩阵范围
        if (row >= 2u || col >= 2u) {
          return;
        }

        // 核心乘法逻辑：行乘列，求和
        var sum = 0.0;
        for (let k = 0u; k < width_A; k = k + 1u) {
          // A取第 row 行，第 k 列
          let a = firstMatrix[row * width_A + k];
          
          // B取第 k 行，第 col 列
          let b = secondMatrix[k * width_B + col];
          
          sum = sum + a * b;
        }

        // 写回结果矩阵
        let index = row * width_C + col;
        resultMatrix[index] = sum;
      }
    `
  });

  // ==========================================
  // 4. 管线与执行
  // ==========================================
  const computePipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: shaderModule, entryPoint: "main" }
  });

  const bindGroup = device.createBindGroup({
    layout: computePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: gpuBufferFirstMatrix } },
      { binding: 1, resource: { buffer: gpuBufferSecondMatrix } },
      { binding: 2, resource: { buffer: resultMatrixBuffer } }
    ]
  });

  const commandEncoder = device.createCommandEncoder();
  const passEncoder = commandEncoder.beginComputePass();
  passEncoder.setPipeline(computePipeline);
  passEncoder.setBindGroup(0, bindGroup);
  
  // 发射线程！
  // 我们的结果是 2x2，所以只需要 2x2 个线程。
  // 但为了对齐，我们通常按 workgroup 大小来（这里随意，只要覆盖住就行）
  passEncoder.dispatchWorkgroups(1, 1); 
  passEncoder.end();

  // 读取结果
  const gpuReadBuffer = device.createBuffer({
    size: resultMatrixBufferSize,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
  });
  commandEncoder.copyBufferToBuffer(resultMatrixBuffer, 0, gpuReadBuffer, 0, resultMatrixBufferSize);

  device.queue.submit([commandEncoder.finish()]);

  await gpuReadBuffer.mapAsync(GPUMapMode.READ);
  const arrayBuffer = gpuReadBuffer.getMappedRange();
  const result = new Float32Array(arrayBuffer);

  log("<h3>🚀 GPU 计算结果 (Result Matrix C):</h3>");
  printMatrix("Matrix C", result, 2, 2);
  
  // 验证计算：
  // C[0][0] = 1*1 + 2*3 + 3*5 + 4*7 = 1+6+15+28 = 50
  log("<div style='color: #888; margin-top:10px'>验证: 1*1 + 2*3 + 3*5 + 4*7 = 50 (正确)</div>");
}

init();