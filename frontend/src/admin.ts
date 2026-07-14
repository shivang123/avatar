import { marked } from "marked";
import DOMPurify from "dompurify";

// ── Config ────────────────────────────────────────────────────────────────────

const API = "";  // same origin

marked.setOptions({ breaks: true });
function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text) as string);
}

// ── Theme ─────────────────────────────────────────────────────────────────────

function applyTheme(theme: "dark" | "light"): void {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("avatar-theme", theme);
  const icon = document.getElementById("admin-theme-icon");
  if (icon) icon.setAttribute("href", theme === "dark" ? "/icons.svg#i-sun" : "/icons.svg#i-moon");
}

function initTheme(): void {
  const saved = localStorage.getItem("avatar-theme") as "dark" | "light" | null;
  applyTheme(saved ?? "dark");
}

// ── Initials ──────────────────────────────────────────────────────────────────

function initials(name: string): string {
  return name.trim().split(/\s+/).map((w) => w[0]?.toUpperCase() ?? "").slice(0, 2).join("") || "?";
}

// ── DOM refs ──────────────────────────────────────────────────────────────────

const loginGate = document.getElementById("login-gate") as HTMLElement;
const dashboard = document.getElementById("dashboard") as HTMLElement;
const loginForm = document.getElementById("login-form") as HTMLFormElement;
const passwordInput = document.getElementById("password-input") as HTMLInputElement;
const loginError = document.getElementById("login-error") as HTMLElement;
const logoutBtn = document.getElementById("logout-btn") as HTMLButtonElement;
const conversationList = document.getElementById("conversation-list") as HTMLElement;
const threadEmpty = document.getElementById("thread-empty") as HTMLElement;
const threadView = document.getElementById("thread-view") as HTMLElement;
const threadMessages = document.getElementById("thread-messages") as HTMLElement;
const threadName = document.getElementById("thread-name") as HTMLElement;
const threadMeta = document.getElementById("thread-meta") as HTMLElement;
const threadAvatar = document.getElementById("thread-avatar") as HTMLElement;
const adminInput = document.getElementById("admin-input") as HTMLTextAreaElement;
const adminSendBtn = document.getElementById("admin-send-btn") as HTMLButtonElement;
const resolveBtn = document.getElementById("resolve-btn") as HTMLButtonElement;
const adminThemeBtn = document.getElementById("admin-theme-btn") as HTMLButtonElement;
const backBtn = document.getElementById("back-btn") as HTMLButtonElement;
const sidebar = document.getElementById("sidebar") as HTMLElement;
const threadPanel = document.getElementById("thread-panel") as HTMLElement;

// ── State ─────────────────────────────────────────────────────────────────────

interface ConvSummary {
  conversation_id: string;
  conversation_name?: string;
  latest_timestamp: string;
  preview: string;
  has_unread: boolean;
  needs_attention: boolean;
}

interface Message {
  id: string;
  conversation_id: string;
  role: "visitor" | "avatar" | "human";
  content: string;
  created_at: string;
  needs_attention: boolean;
  read: boolean;
}

let conversations: ConvSummary[] = [];
let activeConvId: string | null = null;
let activeIndex = -1;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

// ── Auth ──────────────────────────────────────────────────────────────────────

async function checkAuth(): Promise<boolean> {
  try {
    const res = await fetch(`${API}/admin/me`, { credentials: "include" });
    return res.ok;
  } catch {
    return false;
  }
}

async function login(password: string): Promise<boolean> {
  const res = await fetch(`${API}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ password }),
  });
  return res.ok;
}

async function logout(): Promise<void> {
  await fetch(`${API}/admin/logout`, { method: "POST", credentials: "include" });
  showGate();
}

// ── Conversation list ─────────────────────────────────────────────────────────

function formatRelTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

async function loadConversations(): Promise<void> {
  try {
    const res = await fetch(`${API}/admin/api/conversations`, { credentials: "include" });
    if (!res.ok) { if (res.status === 401) showGate(); return; }
    conversations = await res.json();
    renderConversationList();
  } catch {
    // ignore
  }
  scheduleRefresh();
}

function renderConversationList(): void {
  if (!conversations.length) {
    conversationList.innerHTML = `<div style="padding:var(--space-5);text-align:center;color:var(--text-faint);font-size:var(--text-sm)">No conversations yet.</div>`;
    return;
  }
  conversationList.innerHTML = conversations
    .map((c, i) => {
      const name = c.conversation_name || "Visitor";
      const iniStr = initials(name);
      const active = c.conversation_id === activeConvId ? " is-active" : "";
      const unread = c.has_unread ? " is-unread" : "";
      const attn = c.needs_attention ? " is-attention" : "";
      return `
      <div class="convo-item${active}${unread}${attn}" data-id="${c.conversation_id}" data-idx="${i}">
        <div class="avatar-initials avatar-initials--sm">${iniStr}</div>
        <div class="convo-main">
          <div class="convo-top">
            <span class="convo-name">${name}</span>
          </div>
          <div class="convo-preview">${c.preview || "(no messages)"}</div>
        </div>
        <div class="convo-side">
          <span style="font-family:var(--font-mono);font-size:var(--text-2xs);color:var(--text-faint)">${formatRelTime(c.latest_timestamp)}</span>
          ${c.has_unread ? '<span class="badge badge--unread" style="font-size:var(--text-2xs)">New</span>' : ""}
          ${c.needs_attention ? '<span class="badge badge--attention" style="font-size:var(--text-2xs)">Needs you</span>' : ""}
        </div>
      </div>`;
    })
    .join("");
  conversationList.querySelectorAll(".convo-item").forEach((el) => {
    el.addEventListener("click", () => {
      const id = (el as HTMLElement).dataset.id!;
      const idx = parseInt((el as HTMLElement).dataset.idx!);
      openThread(id, idx);
    });
  });
}

function scheduleRefresh(): void {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(loadConversations, 15_000);
}

// ── Thread ────────────────────────────────────────────────────────────────────

async function openThread(convId: string, idx: number): Promise<void> {
  activeConvId = convId;
  activeIndex = idx;

  // Mobile: show thread panel
  if (window.innerWidth <= 600) {
    sidebar.classList.add("is-hidden");
    threadPanel.classList.remove("is-hidden");
    backBtn.style.display = "";
  }

  // Fetch and mark-read
  const res = await fetch(`${API}/admin/api/conversations/${convId}`, { credentials: "include" });
  if (!res.ok) { if (res.status === 401) { showGate(); return; } return; }
  const messages: Message[] = await res.json();

  // Update header
  const conv = conversations[idx];
  const name = conv.conversation_name || "Visitor";
  threadName.textContent = name;
  threadAvatar.textContent = initials(name);
  threadMeta.textContent = `${convId.slice(0, 8)}… · ${messages.length} messages`;
  const hasAttn = messages.some((m) => m.needs_attention);
  resolveBtn.style.display = hasAttn ? "" : "none";

  // Render messages
  threadMessages.innerHTML = "";
  for (const msg of messages) {
    threadMessages.appendChild(makeMessageEl(msg));
  }
  threadMessages.scrollTop = threadMessages.scrollHeight;

  // Mark conversation as read in local state
  conversations[idx] = { ...conv, has_unread: false, needs_attention: false };
  renderConversationList();

  // Show thread view
  threadEmpty.style.display = "none";
  threadView.style.display = "flex";
  threadView.style.flexDirection = "column";
  threadView.style.overflow = "hidden";
  threadView.style.flex = "1";

  adminInput.focus();
}

function makeMessageEl(msg: Message): HTMLElement {
  const el = document.createElement("div");
  if (msg.role === "visitor") {
    el.className = "msg msg--visitor";
    el.innerHTML = `
      <div class="avatar-initials avatar-initials--sm">V</div>
      <div class="msg-body">
        <div class="msg-meta">
          <span class="msg-name" style="color:var(--role-visitor)">Visitor</span>
          <span class="msg-time">${formatTime(msg.created_at)}</span>
        </div>
        <div class="bubble">${DOMPurify.sanitize(msg.content)}</div>
      </div>`;
  } else if (msg.role === "avatar") {
    el.className = "msg msg--avatar";
    el.innerHTML = `
      <div class="avatar avatar-twin">
        <img src="/avatar-robot-round.png" alt="Avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>
      </div>
      <div class="msg-body">
        <div class="msg-meta">
          <span class="msg-name" style="color:var(--role-avatar)">Avatar</span>
          <span class="msg-time">${formatTime(msg.created_at)}</span>
          ${msg.needs_attention ? '<span class="badge badge--attention">Needs you</span>' : ""}
        </div>
        <div class="bubble">${renderMarkdown(msg.content)}</div>
      </div>`;
  } else {
    el.className = "msg msg--human";
    el.innerHTML = `
      <div class="avatar avatar-human" style="position:relative">
        <img src="/avatar-human.png" alt="You" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>
        <div class="spark-badge">
          <svg style="width:8px;height:8px;color:var(--text-on-yellow)" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
        </div>
      </div>
      <div class="msg-body">
        <div class="msg-meta">
          <span class="human-tag">
            <svg class="icon"><use href="/icons.svg#i-bolt"/></svg>
            Live
          </span>
          <span class="msg-time">${formatTime(msg.created_at)}</span>
        </div>
        <div class="bubble">${renderMarkdown(msg.content)}</div>
      </div>`;
  }
  return el;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ── Send admin reply ──────────────────────────────────────────────────────────

async function sendAdminMessage(): Promise<void> {
  const text = adminInput.value.trim();
  if (!text || !activeConvId) return;
  adminInput.value = "";
  autoResizeAdmin();

  const res = await fetch(`${API}/admin/api/conversations/${activeConvId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ content: text }),
  });
  if (!res.ok) { if (res.status === 401) showGate(); return; }
  const msg: Message = await res.json();
  threadMessages.appendChild(makeMessageEl(msg));
  threadMessages.scrollTop = threadMessages.scrollHeight;
  adminInput.focus();
}

// ── Keyboard nav ──────────────────────────────────────────────────────────────

function setupKeyNav(): void {
  document.addEventListener("keydown", (e) => {
    // Don't steal keys when typing in textarea
    if (document.activeElement === adminInput) return;

    if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(0, activeIndex - 1);
      if (conversations[next]) openThread(conversations[next].conversation_id, next);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(conversations.length - 1, activeIndex + 1);
      if (conversations[next]) openThread(conversations[next].conversation_id, next);
    }
  });
}

// ── UI helpers ────────────────────────────────────────────────────────────────

function autoResizeAdmin(): void {
  adminInput.style.height = "auto";
  adminInput.style.height = Math.min(adminInput.scrollHeight, 160) + "px";
}

function showGate(): void {
  loginGate.style.display = "flex";
  dashboard.style.display = "none";
  passwordInput.value = "";
  loginError.classList.remove("visible");
  passwordInput.focus();
}

function showDashboard(): void {
  loginGate.style.display = "none";
  dashboard.style.display = "flex";
}

// ── Boot ──────────────────────────────────────────────────────────────────────

async function init(): Promise<void> {
  initTheme();

  const authed = await checkAuth();
  if (authed) {
    showDashboard();
    loadConversations();
  } else {
    showGate();
  }

  // Login form
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.classList.remove("visible");
    const ok = await login(passwordInput.value);
    if (ok) {
      showDashboard();
      loadConversations();
    } else {
      loginError.classList.add("visible");
      passwordInput.focus();
    }
  });

  // Logout
  logoutBtn.addEventListener("click", logout);

  // Theme
  adminThemeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") as "dark" | "light";
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  // Admin send
  adminSendBtn.addEventListener("click", sendAdminMessage);
  adminInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAdminMessage(); }
  });
  adminInput.addEventListener("input", autoResizeAdmin);

  // Resolve btn
  resolveBtn.addEventListener("click", async () => {
    if (!activeConvId) return;
    await fetch(`${API}/admin/api/conversations/${activeConvId}`, { credentials: "include" });
    resolveBtn.style.display = "none";
    if (conversations[activeIndex]) {
      conversations[activeIndex].needs_attention = false;
      renderConversationList();
    }
  });

  // Mobile back
  backBtn.addEventListener("click", () => {
    sidebar.classList.remove("is-hidden");
    threadPanel.classList.add("is-hidden");
    backBtn.style.display = "none";
  });

  setupKeyNav();
}

init();
