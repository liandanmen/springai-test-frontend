<template>
  <div class="chat-app">
    <!-- 左侧：历史会话列表 -->
    <aside class="sidebar">
      <el-button type="primary" class="new-chat-btn" @click="newChat">
        ＋ 新建会话
      </el-button>

      <div class="session-list">
        <div
          v-for="(session, index) in sessions"
          :key="session.id"
          :class="['session-item', { active: session.id === chatId }]"
          @click="switchSession(session.id)"
        >
          <span class="session-title">{{ session.title }}</span>
          <el-icon class="delete-icon" @click.stop="deleteSession(index)">
            <Close />
          </el-icon>
        </div>
      </div>
    </aside>

    <!-- 右侧：聊天区域 -->
    <main class="chat-main">
      <div class="header">
        <el-button size="small" @click="$emit('back')">← 返回</el-button>
        <h2>🤖 {{ currentTitle }}</h2>
      </div>

      <div class="message-list" ref="messageList">
        <div v-if="messages.length === 0" class="empty-tip">开始一段新对话吧 ✨</div>
        <div v-for="(msg, index) in messages" :key="index" :class="['message', msg.role]">
          <div class="bubble">
            <span class="label">{{ msg.role === "user" ? "我" : "AI" }}</span>
            <p>{{ msg.content }}</p>
          </div>
        </div>
        <div v-if="waitingFirstToken" class="message ai">
          <div class="bubble">
            <span class="label">AI</span>
            <p>思考中...</p>
          </div>
        </div>
      </div>

      <div class="input-area">
        <el-input
          v-model="inputMessage"
          placeholder="请输入消息..."
          @keyup.enter="sendMessage"
          :disabled="loading"
          size="large"
        />
        <el-button type="primary" size="large" @click="sendMessage" :loading="loading">
          发送
        </el-button>
      </div>
    </main>
  </div>
</template>

<script>
import { http, unwrapResult } from "../api/request";
import { Close } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";

export default {
  components: { Close },
  data() {
    return {
      sessions: [], // 所有会话 [{id, title, messages}]
      chatId: "", // 当前激活的会话ID
      inputMessage: "",
      loading: false,
    };
  },
  async created() {
    await this.loadSessions();
    if (this.sessions.length) await this.switchSession(this.sessions[0].id);
    else await this.newChat();
  },

  computed: {
    // 当前会话的消息
    messages() {
      const s = this.sessions.find((s) => s.id === this.chatId);
      return s ? s.messages : [];
    },
    // 当前会话标题
    currentTitle() {
      const s = this.sessions.find((s) => s.id === this.chatId);
      return s ? s.title : "AI 助手";
    },
    // 还没收到第一个 token 时才显示"思考中..."
    waitingFirstToken() {
      if (!this.loading) return false;
      const list = this.messages;
      const last = list[list.length - 1];
      return !last || last.role !== "ai" || !last.content;
    },
  },

  methods: {
    async loadSessions() {
      try {
        const data = unwrapResult(await http.get("/api/chat_history/sessions"));
        this.sessions = data.map((session) => ({ ...session, messages: [] }));
      } catch (error) {
        ElMessage.error(error.response?.data?.msg || error.message || "加载会话失败");
      }
    },
    async newChat() {
      try {
        const session = unwrapResult(
          await http.post("/api/chat_history/sessions", { title: "新会话" })
        );
        this.sessions.unshift(session);
        this.chatId = session.id;
        this.scrollToBottom();
      } catch (error) {
        ElMessage.error(error.response?.data?.msg || error.message || "创建会话失败");
      }
    },
    async switchSession(id) {
      this.chatId = id;
      try {
        const session = unwrapResult(await http.get(`/api/chat_history/sessions/${id}`));
        const localSession = this.sessions.find((item) => item.id === id);
        if (localSession) {
          localSession.title = session.title;
          localSession.messages = session.messages;
        }
      } catch (error) {
        ElMessage.error(error.response?.data?.msg || error.message || "加载聊天记录失败");
      }
      this.scrollToBottom();
    },
    async deleteSession(index) {
      const removed = this.sessions[index];
      if (!removed) return;
      try {
        unwrapResult(await http.delete(`/api/chat_history/sessions/${removed.id}`));
        this.sessions.splice(index, 1);
        if (removed.id === this.chatId) {
          if (this.sessions.length) await this.switchSession(this.sessions[0].id);
          else await this.newChat();
        }
      } catch (error) {
        ElMessage.error(error.response?.data?.msg || error.message || "删除会话失败");
      }
    },
    // 用第一条用户消息作为会话标题
    updateTitle(firstUserMsg) {
      const s = this.sessions.find((s) => s.id === this.chatId);
      if (s && s.title === "新会话") s.title = firstUserMsg.slice(0, 32);
    },
    async sendMessage() {
      const msg = this.inputMessage.trim();
      if (!msg || this.loading) return;
      const session = this.sessions.find((s) => s.id === this.chatId);
      if (!session) return;

      if (session.title === "新会话") {
        session.title = msg.slice(0, 12) + (msg.length > 12 ? "..." : "");
      }

      session.messages.push({ role: "user", content: msg });
      session.messages.push({ role: "ai", content: "" });
      // 注意：必须通过响应式代理(session.messages[i])写入。
      // 直接改 push 进去的那个原始对象，Vue 不会重新渲染，流式文本就只会卡在"思考中"
      const aiIndex = session.messages.length - 1;
      const aiContent = () => session.messages[aiIndex]?.content || "";
      const setAiContent = (text) => {
        const target = session.messages[aiIndex];
        if (target) target.content = text;
      };
      const appendAiContent = (text) => {
        const target = session.messages[aiIndex];
        if (target) target.content += text;
        this.scrollToBottom();
      };
      this.inputMessage = "";
      this.loading = true;
      this.scrollToBottom();

      try {
        const token = localStorage.getItem("authToken");
        const response = await fetch(http.defaults.baseURL + "/api/ai/chat/stream", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ message: msg, chatId: this.chatId }),
        });

        // fetch 不走 axios 拦截器，token 轮换和 401 要自己处理
        const rotated = response.headers.get("authorization");
        if (rotated)
          localStorage.setItem("authToken", rotated.replace(/^Bearer\s+/i, ""));

        if (!response.ok) {
          const retryAfter = response.headers.get("retry-after");
          const data = await response.json().catch(() => null);
          if (response.status === 429) {
            setAiContent(
              retryAfter
                ? `请求过于频繁，请 ${retryAfter} 秒后重试`
                : "请求过于频繁，请稍后重试"
            );
          } else if (response.status === 401) {
            window.dispatchEvent(new CustomEvent("auth-expired"));
            setAiContent("❌ 未登录或登录已过期");
          } else {
            setAiContent("❌ " + (data?.msg || response.status));
          }
          return;
        }

        // 全局异常处理器会把错误包成 HTTP 200 的 JSON，这里必须校验内容类型
        const contentType = response.headers.get("content-type") || "";
        if (!contentType.includes("text/event-stream")) {
          const data = await response.json().catch(() => null);
          setAiContent("❌ " + (data?.msg || "接口返回异常"));
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let dataLines = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop(); // 半行留到下一批
          for (const line of lines) {
            const trimmed = line.replace(/\r$/, "");
            if (trimmed.startsWith("data:")) {
              dataLines.push(trimmed.slice(5));
            } else if (trimmed === "" && dataLines.length) {
              appendAiContent(dataLines.join("\n")); // 一个事件结束才拼接
              dataLines = [];
            }
          }
        }
        if (buffer.startsWith("data:")) appendAiContent(buffer.slice(5));
        if (dataLines.length) appendAiContent(dataLines.join("\n"));
        if (!aiContent()) {
          setAiContent("❌ 流已结束但没有收到内容，请看后端控制台日志");
        }
      } catch (err) {
        if (!aiContent()) setAiContent("❌ 请求失败：" + err.message);
      } finally {
        this.loading = false;
        this.scrollToBottom();
      }
    },
    scrollToBottom() {
      this.$nextTick(() => {
        const el = this.$refs.messageList;
        if (el) el.scrollTop = el.scrollHeight;
      });
    },
  },
};
</script>

<style scoped>
.chat-app { display: flex; height: 100vh; background: var(--bg-page); }

/* ===== 左侧边栏（统一浅色，和文档页保持一致） ===== */
.sidebar {
  width: 260px;
  flex-shrink: 0;
  background: var(--bg-card);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  padding: var(--space-4) var(--space-3);
  box-sizing: border-box;
}
.new-chat-btn { width: 100%; margin-bottom: var(--space-4); }
.session-list { flex: 1; overflow-y: auto; }
.session-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  padding: 10px var(--space-3);
  margin-bottom: var(--space-1);
  border-radius: var(--radius-md);
  color: var(--text-2);
  font-size: 14px;
  cursor: pointer;
  transition: background .2s, color .2s;
}
.session-item:hover { background: var(--bg-hover); }
.session-item.active { background: var(--color-primary-light); color: var(--color-primary); font-weight: 500; }
.session-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.delete-icon { opacity: 0; color: var(--text-4); cursor: pointer; transition: opacity .2s, color .2s; }
.delete-icon:hover { color: #f56c6c; }
.session-item:hover .delete-icon { opacity: 1; }

/* ===== 右侧聊天区 ===== */
.chat-main {
  flex: 1;
  min-width: 0;              /* 防止 flex 子项被长内容撑破布局 */
  display: flex;
  flex-direction: column;
  padding: var(--space-5);
  box-sizing: border-box;
}
.header h2 { margin: 0 0 var(--space-3); font-size: 18px; }
.message-list { flex: 1; overflow-y: auto; padding: var(--space-2) 0; }
.empty-tip { text-align: center; color: var(--text-4); margin-top: 30%; font-size: 14px; }
.message { margin-bottom: var(--space-4); display: flex; }
.message.user { justify-content: flex-end; }
.bubble {
  max-width: min(720px, 78%);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
  font-size: 14px;
  line-height: 1.7;
}
.message.user .bubble { background: var(--color-primary); color: #fff; box-shadow: none; }
.label { font-size: 12px; opacity: .7; }
.bubble p { margin: var(--space-1) 0 0; white-space: pre-wrap; word-break: break-word; }
.input-area { display: flex; gap: var(--space-3); padding-top: var(--space-3); align-items: center; }
.input-area .el-input { flex: 1; }

/* ===== 手机端 / Wap2App 适配 ===== */
@media (max-width: 768px) {
  .chat-app { flex-direction: column; height: 100%; overflow: hidden; }
  .sidebar {
    width: 100%;
    max-height: 26vh;
    flex-shrink: 0;
    overflow: hidden;
    border-right: none;
    border-bottom: 1px solid var(--border);
    padding: var(--space-3);
  }
  .new-chat-btn { margin-bottom: var(--space-2); }
  .delete-icon { opacity: 1; }
  .chat-main { padding: var(--space-3); min-height: 0; }
  .header { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
  .header h2 { font-size: 15px; margin: 0; }
  .message-list { min-height: 0; }
  .bubble { max-width: 92%; }
  .input-area {
    gap: var(--space-2);
    flex-shrink: 0;
    position: sticky;
    bottom: 0;
    z-index: 2;
    padding: var(--space-2) 0 calc(var(--space-2) + env(safe-area-inset-bottom, 0px));
    background: var(--bg-page);
  }
  .input-area .el-input { min-width: 0; }
  .input-area .el-button { flex-shrink: 0; padding-left: 14px; padding-right: 14px; }
  .empty-tip { margin-top: 12%; }
}
</style>