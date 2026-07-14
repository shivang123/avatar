import { marked } from "marked";
import DOMPurify from "dompurify";

// ── Config ────────────────────────────────────────────────────────────────────

const API = "";  // same origin

// ── Markdown ──────────────────────────────────────────────────────────────────

marked.setOptions({ breaks: true });
function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text) as string);
}

// ── UUID / Cookie ─────────────────────────────────────────────────────────────

function uuid(): string {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });
}

function getCookie(name: string): string | null {
  return document.cookie.split("; ").reduce<string | null>((acc, part) => {
    const [k, v] = part.split("=");
    return k === name ? decodeURIComponent(v) : acc;
  }, null);
}

function setCookie(name: string, value: string, days = 365): void {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)};expires=${expires};path=/;SameSite=Lax`;
}

function deleteCookie(name: string): void {
  document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
}

// ── Theme ─────────────────────────────────────────────────────────────────────

function applyTheme(theme: "dark" | "light"): void {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("avatar-theme", theme);
  const icon = document.getElementById("theme-icon");
  if (icon) icon.setAttribute("href", theme === "dark" ? "/icons.svg#i-sun" : "/icons.svg#i-moon");
}

function initTheme(): void {
  const saved = localStorage.getItem("avatar-theme") as "dark" | "light" | null;
  applyTheme(saved ?? "dark");
}

// ── Initials ──────────────────────────────────────────────────────────────────

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .slice(0, 2)
    .join("") || "?";
}

// ── DOM refs ──────────────────────────────────────────────────────────────────

const messagesEl = document.getElementById("messages") as HTMLElement;
const introEl = document.getElementById("intro") as HTMLElement;
const chatInput = document.getElementById("chat-input") as HTMLTextAreaElement;
const sendBtn = document.getElementById("send-btn") as HTMLButtonElement;
const keepChatEl = document.getElementById("keep-chat") as HTMLInputElement;
const visitorNameEl = document.getElementById("visitor-name") as HTMLInputElement;
const resetBtn = document.getElementById("reset-btn") as HTMLButtonElement;
const themeBtn = document.getElementById("theme-btn") as HTMLButtonElement;
const chatScroll = document.getElementById("chat-scroll") as HTMLElement;
const ownerSubtitle = document.getElementById("owner-subtitle") as HTMLElement;
const introTitle = document.getElementById("intro-title") as HTMLElement;
const suggestions = document.getElementById("suggestions") as HTMLElement;

// ── State ─────────────────────────────────────────────────────────────────────

let conversationId = "";
let sending = false;
let lastMessageTime: string | null = null;
let pollInterval = 10_000;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let lastActivityTime = Date.now();

// ── Owner config ──────────────────────────────────────────────────────────────

async function loadOwnerConfig(): Promise<void> {
  try {
    const res = await fetch(`${API}/api/config`);
    if (!res.ok) return;
    const cfg = await res.json();
    const name: string = cfg.owner_name || "Digital Twin";
    ownerSubtitle.textContent = name;
    introTitle.textContent = `Chat with ${name}'s Avatar`;
    document.title = `Avatar — ${name}`;
  } catch {
    // ignore
  }
}

// ── Conversation management ───────────────────────────────────────────────────

function getConversationId(): string {
  return getCookie("avatar_conv") || "";
}

function setConversationId(id: string): void {
  conversationId = id;
  if (keepChatEl.checked) {
    setCookie("avatar_conv", id);
  }
}

function resetConversation(): void {
  deleteCookie("avatar_conv");
  conversationId = uuid();
  if (keepChatEl.checked) setCookie("avatar_conv", conversationId);
  // Clear UI
  const msgNodes = messagesEl.querySelectorAll(".msg,.tool-status,.thinking-wrap");
  msgNodes.forEach((n) => n.remove());
  showIntro(true);
  lastMessageTime = null;
  lastActivityTime = Date.now();
  pollInterval = 10_000;
  schedulePoll();
}

function showIntro(show: boolean): void {
  introEl.style.display = show ? "flex" : "none";
}

// ── Message rendering ─────────────────────────────────────────────────────────

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function makeVisitorBubble(content: string, name: string, timestamp?: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "msg msg--visitor";
  el.innerHTML = `
    <div class="avatar-initials avatar-initials--sm">${initials(name || "V")}</div>
    <div class="msg-body">
      <div class="msg-meta">
        <span class="msg-name" style="color:var(--role-visitor)">${name || "You"}</span>
        ${timestamp ? `<span class="msg-time">${formatTime(timestamp)}</span>` : ""}
      </div>
      <div class="bubble">${DOMPurify.sanitize(content)}</div>
    </div>`;
  return el;
}

function makeAvatarBubble(content: string, timestamp?: string, instant?: { faq_number: number }): HTMLElement {
  const el = document.createElement("div");
  el.className = "msg msg--avatar";
  const tag = instant
    ? `<span class="instant-tag">instant · Q${instant.faq_number}</span> `
    : "";
  el.innerHTML = `
    <div class="avatar avatar-twin">
      <img src="/avatar-robot-round.png" alt="Avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>
    </div>
    <div class="msg-body">
      <div class="msg-meta">
        ${tag}<span class="msg-name" style="color:var(--role-avatar)">Avatar</span>
        ${timestamp ? `<span class="msg-time">${formatTime(timestamp)}</span>` : ""}
      </div>
      <div class="bubble">${renderMarkdown(content)}</div>
    </div>`;
  return el;
}

function makeHumanBubble(content: string, timestamp?: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "msg msg--human";
  el.innerHTML = `
    <div class="avatar avatar-human" style="position:relative">
      <img src="/avatar-human.png" alt="Human" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>
      <div class="spark-badge">
        <svg class="icon" style="width:8px;height:8px"><use href="/icons.svg#i-bolt"/></svg>
      </div>
    </div>
    <div class="msg-body">
      <div class="msg-meta">
        <span class="human-tag">
          <svg class="icon"><use href="/icons.svg#i-bolt"/></svg>
          Live
        </span>
        ${timestamp ? `<span class="msg-time">${formatTime(timestamp)}</span>` : ""}
      </div>
      <div class="bubble">${renderMarkdown(content)}</div>
    </div>`;
  return el;
}

function makeThinkingBubble(): HTMLElement {
  const el = document.createElement("div");
  el.className = "msg msg--avatar thinking-wrap";
  el.innerHTML = `
    <div class="avatar avatar-twin">
      <img src="/avatar-robot-round.png" alt="Avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>
    </div>
    <div class="msg-body">
      <div class="bubble" style="padding:var(--space-2) var(--space-4)">
        <div class="thinking-dots"><span></span><span></span><span></span></div>
      </div>
    </div>`;
  return el;
}

function appendMessage(el: HTMLElement): void {
  showIntro(false);
  messagesEl.appendChild(el);
  scrollToBottom();
}

function scrollToBottom(): void {
  chatScroll.scrollTop = chatScroll.scrollHeight;
}

// ── Restore conversation ──────────────────────────────────────────────────────

async function restoreConversation(): Promise<void> {
  const saved = getConversationId();
  if (!saved || !keepChatEl.checked) return;
  conversationId = saved;
  try {
    const res = await fetch(`${API}/api/conversations/${conversationId}`);
    if (!res.ok) return;
    const messages: Array<{ role: string; content: string; created_at: string }> = await res.json();
    if (!messages.length) return;
    showIntro(false);
    for (const msg of messages) {
      if (msg.role === "visitor") appendMessage(makeVisitorBubble(msg.content, visitorNameEl.value || "You", msg.created_at));
      else if (msg.role === "avatar") appendMessage(makeAvatarBubble(msg.content, msg.created_at));
      else if (msg.role === "human") appendMessage(makeHumanBubble(msg.content, msg.created_at));
    }
    lastMessageTime = messages[messages.length - 1].created_at;
    scrollToBottom();
  } catch {
    // ignore restore errors
  }
}

// ── Send message ──────────────────────────────────────────────────────────────

async function sendMessage(text: string): Promise<void> {
  if (sending || !text.trim()) return;
  sending = true;
  setSending(true);

  if (!conversationId) {
    conversationId = uuid();
    setConversationId(conversationId);
  }

  lastActivityTime = Date.now();
  pollInterval = 10_000;

  const name = visitorNameEl.value.trim() || "You";
  appendMessage(makeVisitorBubble(text, name));

  const thinking = makeThinkingBubble();
  appendMessage(thinking);

  let toolStatusEl: HTMLElement | null = null;

  try {
    const res = await fetch(`${API}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId, message: text, visitor_name: visitorNameEl.value.trim() }),
    });

    if (res.status === 429) {
      thinking.remove();
      appendErrorMessage("You're sending messages too quickly. Please wait a moment.");
      return;
    }

    if (!res.ok) {
      thinking.remove();
      appendErrorMessage("Something went wrong. Please try again.");
      return;
    }

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let avatarEl: HTMLElement | null = null;
    let bubbleEl: HTMLElement | null = null;
    let fullContent = "";
    let instantFaq: { faq_number: number } | undefined;

    thinking.remove();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (raw === "[DONE]") continue;

        let payload: Record<string, unknown>;
        try { payload = JSON.parse(raw); } catch { continue; }

        const type = payload.type as string;

        if (type === "tool_start") {
          toolStatusEl = document.createElement("div");
          toolStatusEl.className = "tool-status";
          toolStatusEl.innerHTML = `<svg class="icon"><use href="/icons.svg#i-cog"/></svg> Calling ${payload.name}<span class="dots"></span>`;
          if (avatarEl) avatarEl.querySelector(".msg-body")?.prepend(toolStatusEl);
          else messagesEl.appendChild(toolStatusEl);

        } else if (type === "tool_done") {
          if (toolStatusEl) {
            toolStatusEl.classList.add("is-done");
            toolStatusEl.innerHTML = `<svg class="icon"><use href="/icons.svg#i-check-circle"/></svg> ${payload.name} done`;
          }
          toolStatusEl = null;

        } else if (type === "instant") {
          instantFaq = { faq_number: payload.faq_number as number };
          const content = payload.content as string;
          const msgEl = makeAvatarBubble(content, undefined, instantFaq);
          appendMessage(msgEl);
          lastMessageTime = new Date().toISOString();

        } else if (type === "text") {
          const delta = payload.delta as string;
          if (!avatarEl) {
            avatarEl = makeAvatarBubble("", undefined);
            bubbleEl = avatarEl.querySelector(".bubble")!;
            appendMessage(avatarEl);
          }
          fullContent += delta;
          if (bubbleEl) bubbleEl.innerHTML = renderMarkdown(fullContent);
          scrollToBottom();

        } else if (type === "done") {
          if (!avatarEl && (payload.content as string)) {
            avatarEl = makeAvatarBubble(payload.content as string, undefined);
            appendMessage(avatarEl);
          } else if (bubbleEl && payload.content) {
            bubbleEl.innerHTML = renderMarkdown(payload.content as string);
          }
          lastMessageTime = new Date().toISOString();

        } else if (type === "error") {
          appendErrorMessage((payload.message as string) || "An error occurred.");
        }
      }
    }
  } catch (err) {
    thinking.remove();
    appendErrorMessage("Connection error. Please try again.");
    console.error(err);
  } finally {
    sending = false;
    setSending(false);
    chatInput.focus();
    schedulePoll();
  }
}

function appendErrorMessage(text: string): void {
  const el = document.createElement("div");
  el.style.cssText = "text-align:center;font-size:var(--text-sm);color:var(--danger);padding:var(--space-3) 0";
  el.textContent = text;
  messagesEl.appendChild(el);
  scrollToBottom();
}

// ── Polling ───────────────────────────────────────────────────────────────────

function schedulePoll(): void {
  if (pollTimer) clearTimeout(pollTimer);
  // Ease interval after 5 minutes of inactivity
  const idle = Date.now() - lastActivityTime;
  pollInterval = idle > 5 * 60_000 ? 60_000 : 10_000;
  pollTimer = setTimeout(poll, pollInterval);
}

async function poll(): Promise<void> {
  if (!conversationId || !lastMessageTime) {
    schedulePoll();
    return;
  }
  try {
    const url = `${API}/api/conversations/${conversationId}/poll?since=${encodeURIComponent(lastMessageTime)}`;
    const res = await fetch(url);
    if (res.ok) {
      const msgs: Array<{ role: string; content: string; created_at: string }> = await res.json();
      for (const msg of msgs) {
        if (msg.role === "human") {
          appendMessage(makeHumanBubble(msg.content, msg.created_at));
          lastMessageTime = msg.created_at;
        }
      }
    }
  } catch {
    // ignore poll errors
  }
  schedulePoll();
}

// ── UI helpers ────────────────────────────────────────────────────────────────

function setSending(isSending: boolean): void {
  chatInput.disabled = isSending;
  sendBtn.disabled = isSending || !chatInput.value.trim();
}

function autoResize(): void {
  chatInput.style.height = "auto";
  chatInput.style.height = Math.min(chatInput.scrollHeight, 160) + "px";
}

// ── URL deep link (?q=N) ──────────────────────────────────────────────────────

function handleDeepLink(): void {
  const params = new URLSearchParams(location.search);
  const q = params.get("q");
  if (q && /^\d{1,2}$/.test(q)) {
    // Remove from URL
    const clean = new URL(location.href);
    clean.searchParams.delete("q");
    history.replaceState({}, "", clean.toString());
    // Auto-submit
    setTimeout(() => sendMessage(`Q${q}`), 500);
  }
}

// ── Boot ──────────────────────────────────────────────────────────────────────

async function init(): Promise<void> {
  initTheme();
  await loadOwnerConfig();

  // Conversation ID
  if (keepChatEl.checked) {
    conversationId = getConversationId() || uuid();
  } else {
    conversationId = uuid();
  }
  setConversationId(conversationId);

  // Restore on load
  if (keepChatEl.checked) await restoreConversation();

  // Theme toggle
  themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") as "dark" | "light";
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  // Keep chat toggle
  keepChatEl.addEventListener("change", () => {
    if (keepChatEl.checked && conversationId) setCookie("avatar_conv", conversationId);
    else deleteCookie("avatar_conv");
  });

  // Reset
  resetBtn.addEventListener("click", resetConversation);

  // Input
  chatInput.addEventListener("input", () => {
    sendBtn.disabled = !chatInput.value.trim();
    autoResize();
  });

  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      const text = chatInput.value.trim();
      if (text) {
        chatInput.value = "";
        autoResize();
        sendBtn.disabled = true;
        sendMessage(text);
      }
    }
  });

  sendBtn.addEventListener("click", () => {
    const text = chatInput.value.trim();
    if (text) {
      chatInput.value = "";
      autoResize();
      sendBtn.disabled = true;
      sendMessage(text);
    }
  });

  // Suggestion chips
  suggestions.addEventListener("click", (e) => {
    const chip = (e.target as HTMLElement).closest("[data-prompt]");
    if (chip) {
      const prompt = (chip as HTMLElement).dataset.prompt!;
      sendMessage(prompt);
    }
  });

  // Auto focus
  chatInput.focus();

  // Deep link
  handleDeepLink();

  // Start polling
  schedulePoll();
}

init();
