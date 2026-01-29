// kernel.js - 纵向切片重构 Level 1: 原生计算

// 简单的日志工具，把字打印到网页上
function log(msg, color = '#0f0') {
  const el = document.getElementById('console');
  const span = document.createElement('div');
  span.style.color = color;
  span.textContent = `> ${msg}`;
  el.appendChild(span);
  console.log(msg);
}

async function initWebGPU() {
  log("正在初始化 GPU...", "yellow");

  // 1. 握手显卡
  if (!navigator.gpu) {
    log("❌ 你的浏览器不支持 WebGPU", "red");
    return;
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    log("❌ 找不到显卡适配器", "red");
    return;
  }
  const device = await adapter.requestDevice();
  log(`✅ 显卡已接管: ${adapter.info.vendor} (${adapter.info.architecture || 'Unknown Arch'})`);

  // 2. 准备数据 (CPU端)
  // 我们搞一个简单的数组: [0, 1, 2, ... 63]
  const listSize = 64;
  const inputJS = new Float32Array(Array.from({ length: listSize }, (_, i) => i));
  log(`📊 准备数据: [0, 1, 2, ... ${listSize-1}]`);

  // 3. 搬运数据 (CPU -> GPU VRAM)
  // 创建 GPU 缓冲区 (既是存储源，也是复制源，也是复制目标)
  const gpuBuffer = device.createBuffer({
    size: inputJS.byteLength, // 64 * 4 bytes = 256 bytes
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true, // 创建时直接映射，方便写入
  });
  // 写入数据
  new Float32Array(gpuBuffer.getMappedRange()).set(inputJS);
  gpuBuffer.unmap(); // 🔒 封箱，显卡才能用

  // 4. 编写着色器 (The Kernel - 架构师的核心工作)
  // 这是一种叫 WGSL (WebGPU Shading Language) 的语言
  const shaderCode = `
    // 绑定显存里的那个数组
    @group(0) @binding(0) var<storage, read_write> data: array<f32>;

    @compute @workgroup_size(64) // 告诉 GPU：我们要开启 64 个线程同时干活
    fn main(@builtin(global_invocation_id) global_id : vec3<u32>) {
      let i = global_id.x;
      
      // 核心逻辑：把读到的数，算出平方，再写回去
      // 原理：data[i] = data[i] * data[i]
      let x = data[i];
      data[i] = x * x; 
    }
  `;

  // 5. 构建管线 (Pipeline)
  const shaderModule = device.createShaderModule({ code: shaderCode });
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: shaderModule, entryPoint: 'main' },
  });

  // 6. 绑定资源 (BindGroup)
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: gpuBuffer } }],
  });

  // 7. 发送指令 (Dispatch)
  const commandEncoder = device.createCommandEncoder();
  const passEncoder = commandEncoder.beginComputePass();
  passEncoder.setPipeline(pipeline);
  passEncoder.setBindGroup(0, bindGroup);
  passEncoder.dispatchWorkgroups(1); // 发射！一个工作组(包含64个线程)
  passEncoder.end();

  // 8. 读回数据 (GPU -> CPU) - 为了验证结果
  // 需要建立一个专门用于“读取”的临时缓冲区
  const readBuffer = device.createBuffer({
    size: inputJS.byteLength,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
  });
  
  // 把算好的 gpuBuffer 里的数据，复制到 readBuffer
  commandEncoder.copyBufferToBuffer(gpuBuffer, 0, readBuffer, 0, inputJS.byteLength);

  // 提交所有指令
  device.queue.submit([commandEncoder.finish()]);
  log("🚀 GPU 计算指令已提交！正在并行计算...", "cyan");

  // 等待显卡算完并把数据传回来
  await readBuffer.mapAsync(GPUMapMode.READ);
  const result = new Float32Array(readBuffer.getMappedRange());
  
  log("🎉 计算完成！抽样检查结果：");
  log(`输入 2 -> 输出 ${result[2]}`);
  log(`输入 10 -> 输出 ${result[10]}`);
  log(`输入 63 -> 输出 ${result[63]}`);
  
  // 清理
  readBuffer.unmap();
}

initWebGPU().catch(err => log(err.message, 'red'));