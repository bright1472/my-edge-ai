import { CreateMLCEngine } from "@mlc-ai/web-llm";

// DOM 元素
const chatBox = document.getElementById('chat-box');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const loadBtn = document.getElementById('load-btn');
const progressEl = document.getElementById('progress');

// 状态变量
window.engine = null;

const SELECTED_MODEL = "Llama-3.2-1B-Instruct-q4f32_1-MLC";

// 辅助函数：添加消息到界面
function appendMessage(role, text) {
  const div = document.createElement('div');
  div.className = `message ${role}`;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

// 1. 初始化引擎 (架构师核心动作)
loadBtn.addEventListener('click', async () => {
  loadBtn.disabled = true;
  loadBtn.textContent = "正在装载 GPU...";

  try {
    // 初始化回调：实时显示加载进度
    const initProgressCallback = (report) => {
      progressEl.textContent = `[装载中] ${report.text} - ${(report.progress * 100).toFixed(1)}%`;
    };

    console.log("正在调动 WebGPU 算力...");
    
    // 创建引擎实例
    engine = await CreateMLCEngine(SELECTED_MODEL, { 
      initProgressCallback: initProgressCallback,
      // 显存优化配置（可选，防止显存溢出）
      // appConfig: { ... } 
    });

    // 成功状态
    progressEl.textContent = "✅ 引擎在线 (Intel Gen12 Ready)";
    loadBtn.textContent = "模型已加载";
    userInput.disabled = false;
    sendBtn.disabled = false;
    userInput.focus();
    
    appendMessage('system', 'System: Llama-3.2 模型已加载至浏览器显存');

  } catch (err) {
    console.error(err);
    progressEl.textContent = "❌ 加载失败，请检查控制台 (F12)";
    loadBtn.disabled = false;
    loadBtn.textContent = "重试";
  }
});

// 2. 处理发送 (推理动作)
const handleSend = async () => {
  const text = userInput.value.trim();
  if (!text || !engine) return;

  // UI 更新
  appendMessage('user', text);
  userInput.value = '';
  userInput.disabled = true;
  sendBtn.disabled = true;
  progressEl.textContent = "🤔 AI 正在思考...";

  try {
    // 构造 Prompt
    const messages = [
      { role: "system", content: "你是一个运行在用户浏览器里的本地AI助手。你完全离线运行，不需要联网。请简短回答。" },
      { role: "user", content: text }
    ];

    // 执行推理 (Streaming 流式输出体验更好，这里先用简单的非流式)
    const reply = await engine.chat.completions.create({ messages });
    
    const responseText = reply.choices[0].message.content;
    appendMessage('ai', responseText);
    progressEl.textContent = "✅ 待机中";

  } catch (err) {
    appendMessage('system', `Error: ${err.message}`);
  } finally {
    userInput.disabled = false;
    sendBtn.disabled = false;
    userInput.focus();
  }
};

sendBtn.addEventListener('click', handleSend);
userInput.addEventListener('keypress', (e) => e.key === 'Enter' && handleSend());