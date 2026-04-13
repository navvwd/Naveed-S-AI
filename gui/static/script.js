/* ═══════════════════════════════════════════════════════════════════════════
   Naveed AI Chatbot — Client-Side JavaScript
   ═══════════════════════════════════════════════════════════════════════════ */

(() => {
    "use strict";

    // ─── DOM References ─────────────────────────────────────────────────────
    const $ = (sel) => document.querySelector(sel);
    const chatMessages  = $("#chatMessages");
    const messageInput  = $("#messageInput");
    const sendBtn       = $("#sendBtn");
    const welcomeScreen = $("#welcomeScreen");
    const sidebar       = $("#sidebar");
    const sidebarOpen   = $("#sidebarOpen");
    const sidebarClose  = $("#sidebarClose");
    const newChatBtn    = $("#newChatBtn");
    const clearChatBtn  = $("#clearChatBtn");
    const themeToggle   = $("#themeToggle");
    const statusDot     = $("#statusDot");
    const statusText    = $("#statusText");
    const headerSubtitle = $("#headerSubtitle");
    const chatHistoryList = $("#chatHistoryList");

    // ─── State ──────────────────────────────────────────────────────────────
    let sessionId   = generateId();
    let isStreaming  = false;
    let currentCtrl = null;   // AbortController for streaming
    let chatSessions = JSON.parse(localStorage.getItem("nova_sessions") || "{}");

    // ─── Initialization ─────────────────────────────────────────────────────
    initTheme();
    checkApiStatus();
    autoResizeInput();
    renderChatHistory();

    // ─── Event Listeners ────────────────────────────────────────────────────
    sendBtn.addEventListener("click", handleSend);
    messageInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    });
    messageInput.addEventListener("input", () => {
        autoResizeInput();
        sendBtn.disabled = messageInput.value.trim() === "" && !isStreaming;
    });

    // Suggestion chips
    document.querySelectorAll(".chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            messageInput.value = chip.dataset.message;
            autoResizeInput();
            handleSend();
        });
    });

    // Sidebar
    sidebarOpen.addEventListener("click", () => toggleSidebar(true));
    sidebarClose.addEventListener("click", () => toggleSidebar(false));

    newChatBtn.addEventListener("click", startNewChat);
    clearChatBtn.addEventListener("click", clearChat);
    themeToggle.addEventListener("click", toggleTheme);

    // Close sidebar on outside click (mobile)
    document.addEventListener("click", (e) => {
        if (window.innerWidth <= 768 && sidebar.classList.contains("open")) {
            if (!sidebar.contains(e.target) && e.target !== sidebarOpen) {
                toggleSidebar(false);
            }
        }
    });

    // ─── Core: Send Message ─────────────────────────────────────────────────
    async function handleSend() {
        if (isStreaming) {
            stopStreaming();
            return;
        }

        const text = messageInput.value.trim();
        if (!text) return;

        // Hide welcome screen
        if (welcomeScreen) welcomeScreen.style.display = "none";

        // Add user message
        appendMessage("user", text);
        messageInput.value = "";
        autoResizeInput();
        sendBtn.disabled = true;

        // Save to session
        saveChatMessage("user", text);

        // Show typing indicator & start streaming
        const typingRow = showTypingIndicator();
        await streamResponse(text, typingRow);
    }

    // ─── Stream Response via SSE ────────────────────────────────────────────
    async function streamResponse(userMessage, typingRow) {
        isStreaming = true;
        sendBtn.classList.add("streaming");
        sendBtn.disabled = false;

        currentCtrl = new AbortController();

        try {
            const response = await fetch("/api/stream", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: userMessage, session_id: sessionId }),
                signal: currentCtrl.signal,
            });

            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            // Remove typing indicator and add AI message bubble
            typingRow.remove();
            const { row, bubble } = appendMessage("ai", "", true);

            let fullMarkdown = "";
            let buffer = "";

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop(); // keep incomplete line

                for (const line of lines) {
                    if (!line.startsWith("data: ")) continue;
                    try {
                        const data = JSON.parse(line.slice(6));
                        if (data.error) {
                            bubble.innerHTML = `<p style="color:#FF7675;">Error: ${escapeHtml(data.chunk)}</p>`;
                            break;
                        }
                        if (data.done) {
                            // Final — render full HTML from server
                            if (data.html) bubble.innerHTML = data.html;
                            addCopyButtons(bubble);
                            saveChatMessage("ai", data.full_text || fullMarkdown, data.html);
                            updateSessionTitle(userMessage);
                        } else {
                            fullMarkdown += data.chunk;
                            // Live: render markdown progressively
                            bubble.innerHTML = renderMarkdownBasic(fullMarkdown) + '<span class="cursor-blink">▎</span>';
                        }
                    } catch { /* skip malformed JSON */ }
                }
                scrollToBottom();
            }
        } catch (err) {
            if (err.name !== "AbortError") {
                typingRow.remove();
                appendMessage("ai", `Sorry, something went wrong: ${err.message}`);
            }
        } finally {
            isStreaming = false;
            sendBtn.classList.remove("streaming");
            sendBtn.disabled = messageInput.value.trim() === "";
            currentCtrl = null;
            // Remove cursor blink
            document.querySelectorAll(".cursor-blink").forEach(el => el.remove());
        }
    }

    function stopStreaming() {
        if (currentCtrl) currentCtrl.abort();
    }

    // ─── Append Message to Chat ─────────────────────────────────────────────
    function appendMessage(role, content, returnElements = false) {
        const row = document.createElement("div");
        row.className = `message-row ${role}`;

        const avatar = document.createElement("div");
        avatar.className = `message-avatar ${role === "ai" ? "ai-avatar" : "user-avatar"}`;
        avatar.textContent = role === "ai" ? "N" : "Y";

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";

        if (role === "ai" && content) {
            bubble.innerHTML = content;
            addCopyButtons(bubble);
        } else {
            bubble.textContent = content;
        }

        const time = document.createElement("div");
        time.className = "message-time";
        time.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

        const msgContent = document.createElement("div");
        msgContent.appendChild(bubble);
        msgContent.appendChild(time);

        row.appendChild(avatar);
        row.appendChild(msgContent);
        chatMessages.appendChild(row);
        scrollToBottom();

        if (returnElements) return { row, bubble };
    }

    // ─── Typing Indicator ───────────────────────────────────────────────────
    function showTypingIndicator() {
        const row = document.createElement("div");
        row.className = "message-row ai";

        const avatar = document.createElement("div");
        avatar.className = "message-avatar ai-avatar";
        avatar.textContent = "N";

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";
        bubble.innerHTML = `<div class="typing-indicator"><span></span><span></span><span></span></div>`;

        const msgContent = document.createElement("div");
        msgContent.appendChild(bubble);

        row.appendChild(avatar);
        row.appendChild(msgContent);
        chatMessages.appendChild(row);
        scrollToBottom();
        return row;
    }

    // ─── Markdown Rendering (basic, for live streaming) ─────────────────────
    function renderMarkdownBasic(md) {
        let html = escapeHtml(md);

        // Code blocks
        html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
            return `<pre><code class="language-${lang}">${code.trim()}</code></pre>`;
        });
        // Inline code
        html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
        // Bold
        html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
        // Italic
        html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");
        // Headers
        html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
        html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
        html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");
        // Unordered lists
        html = html.replace(/^[-*] (.+)$/gm, "<li>$1</li>");
        // Links
        html = html.replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
        // Line breaks
        html = html.replace(/\n/g, "<br>");

        return html;
    }

    function escapeHtml(str) {
        const div = document.createElement("div");
        div.textContent = str;
        return div.innerHTML;
    }

    // ─── Copy Code Button ───────────────────────────────────────────────────
    function addCopyButtons(container) {
        container.querySelectorAll("pre").forEach((pre) => {
            if (pre.querySelector(".copy-code-btn")) return;
            const wrapper = document.createElement("div");
            wrapper.className = "code-block-wrapper";
            pre.parentNode.insertBefore(wrapper, pre);
            wrapper.appendChild(pre);

            const btn = document.createElement("button");
            btn.className = "copy-code-btn";
            btn.textContent = "Copy";
            btn.addEventListener("click", () => {
                const code = pre.querySelector("code")?.textContent || pre.textContent;
                navigator.clipboard.writeText(code).then(() => {
                    btn.textContent = "Copied!";
                    setTimeout(() => (btn.textContent = "Copy"), 2000);
                });
            });
            wrapper.appendChild(btn);
        });
    }

    // ─── Session Management ─────────────────────────────────────────────────
    function saveChatMessage(role, text, html) {
        if (!chatSessions[sessionId]) {
            chatSessions[sessionId] = { title: "New Chat", messages: [], created: Date.now() };
        }
        chatSessions[sessionId].messages.push({ role, text, html, ts: Date.now() });
        persistSessions();
    }

    function updateSessionTitle(firstMessage) {
        if (chatSessions[sessionId] && chatSessions[sessionId].title === "New Chat") {
            chatSessions[sessionId].title = firstMessage.slice(0, 40) + (firstMessage.length > 40 ? "…" : "");
            persistSessions();
            renderChatHistory();
        }
    }

    function persistSessions() {
        // Keep only most recent 20 sessions
        const ids = Object.keys(chatSessions).sort((a, b) =>
            (chatSessions[b].created || 0) - (chatSessions[a].created || 0)
        );
        if (ids.length > 20) {
            ids.slice(20).forEach((id) => delete chatSessions[id]);
        }
        localStorage.setItem("nova_sessions", JSON.stringify(chatSessions));
    }

    function renderChatHistory() {
        chatHistoryList.innerHTML = "";
        const ids = Object.keys(chatSessions).sort((a, b) =>
            (chatSessions[b].created || 0) - (chatSessions[a].created || 0)
        );
        if (ids.length === 0) {
            chatHistoryList.innerHTML = '<div style="padding: 12px; color: var(--text-tertiary); font-size: 0.8rem;">No chats yet</div>';
            return;
        }
        ids.forEach((id) => {
            const session = chatSessions[id];
            const item = document.createElement("button");
            item.className = `chat-history-item ${id === sessionId ? "active" : ""}`;
            item.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
                <span class="chat-history-item-text">${escapeHtml(session.title)}</span>
            `;
            item.addEventListener("click", () => loadSession(id));
            chatHistoryList.appendChild(item);
        });
    }

    function loadSession(id) {
        sessionId = id;
        const session = chatSessions[id];
        if (!session) return;

        // Clear chat area
        chatMessages.innerHTML = "";
        if (welcomeScreen) welcomeScreen.style.display = "none";

        // Re-render messages
        session.messages.forEach((msg) => {
            if (msg.role === "ai" && msg.html) {
                appendMessage("ai", msg.html);
            } else {
                appendMessage(msg.role, msg.text);
            }
        });

        renderChatHistory();
        toggleSidebar(false);
    }

    function startNewChat() {
        sessionId = generateId();
        chatMessages.innerHTML = "";

        // Re-add welcome screen
        chatMessages.innerHTML = `
        <div class="welcome-screen" id="welcomeScreen">
            <div class="welcome-glow"></div>
            <div class="welcome-icon">
                <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
                    <circle cx="28" cy="28" r="26" stroke="url(#welcomeGrad)" stroke-width="2.5" opacity="0.5"/>
                    <circle cx="28" cy="28" r="18" stroke="url(#welcomeGrad)" stroke-width="2" opacity="0.3"/>
                    <circle cx="28" cy="28" r="10" fill="url(#welcomeGrad)"/>
                    <defs>
                        <linearGradient id="welcomeGrad" x1="0" y1="0" x2="56" y2="56">
                            <stop stop-color="#6C5CE7"/>
                            <stop offset="0.5" stop-color="#A29BFE"/>
                            <stop offset="1" stop-color="#74B9FF"/>
                        </linearGradient>
                    </defs>
                </svg>
            </div>
            <h2 class="welcome-title">Hello! I'm Naveed</h2>
            <p class="welcome-subtitle">Your AI-powered assistant. Ask me anything — from coding questions to creative ideas.</p>
            <div class="suggestion-chips">
                <button class="chip" data-message="Explain quantum computing in simple terms"><span class="chip-icon">🔬</span> Explain quantum computing</button>
                <button class="chip" data-message="Write a Python function to sort a list"><span class="chip-icon">💻</span> Write Python code</button>
                <button class="chip" data-message="Give me 5 creative business ideas for 2026"><span class="chip-icon">💡</span> Business ideas</button>
                <button class="chip" data-message="Help me write a professional email"><span class="chip-icon">✉️</span> Draft an email</button>
            </div>
        </div>`;

        // Re-bind chip clicks
        document.querySelectorAll(".chip").forEach((chip) => {
            chip.addEventListener("click", () => {
                messageInput.value = chip.dataset.message;
                autoResizeInput();
                handleSend();
            });
        });

        // Clear server-side history
        fetch("/api/clear", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session_id: sessionId }),
        });

        renderChatHistory();
        toggleSidebar(false);
    }

    async function clearChat() {
        if (!confirm("Clear this conversation?")) return;
        chatMessages.innerHTML = "";

        // Remove from saved sessions
        delete chatSessions[sessionId];
        persistSessions();

        // Clear server
        await fetch("/api/clear", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session_id: sessionId }),
        });

        startNewChat();
    }

    // ─── Theme ──────────────────────────────────────────────────────────────
    function initTheme() {
        const saved = localStorage.getItem("nova_theme") || "dark";
        document.documentElement.setAttribute("data-theme", saved);
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute("data-theme");
        const next = current === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("nova_theme", next);
    }

    // ─── API Status ─────────────────────────────────────────────────────────
    async function checkApiStatus() {
        try {
            const res = await fetch("/api/status");
            const data = await res.json();
            if (data.api_connected) {
                statusDot.className = "status-dot online";
                statusText.textContent = `Naveed ${data.model || "connected"}`;
                headerSubtitle.textContent = `Powered by Naveed AI`;
            } else {
                statusDot.className = "status-dot offline";
                statusText.textContent = "Offline mode";
                headerSubtitle.textContent = "Offline mode — add API key";
            }
        } catch {
            statusDot.className = "status-dot offline";
            statusText.textContent = "Disconnected";
        }
    }

    // ─── Sidebar Toggle ─────────────────────────────────────────────────────
    function toggleSidebar(open) {
        if (open) {
            sidebar.classList.add("open");
        } else {
            sidebar.classList.remove("open");
        }
    }

    // ─── Utilities ──────────────────────────────────────────────────────────
    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function autoResizeInput() {
        messageInput.style.height = "auto";
        messageInput.style.height = Math.min(messageInput.scrollHeight, 200) + "px";
    }

    function generateId() {
        return "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
    }
})();

/* ─── Blinking cursor CSS injected via JS ────────────────────────────────── */
const cursorStyle = document.createElement("style");
cursorStyle.textContent = `
    .cursor-blink {
        display: inline;
        animation: blink 0.8s step-end infinite;
        color: var(--primary-light);
        font-weight: 300;
    }
    @keyframes blink {
        50% { opacity: 0; }
    }
`;
document.head.appendChild(cursorStyle);
