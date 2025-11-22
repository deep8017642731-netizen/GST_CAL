// js/chat.js - robust, defensive chat widget client for GST Calculator

(() => {
  // Prevent double initialization if file loaded twice
  if (window.__gst_chat_initialized) return;
  window.__gst_chat_initialized = true;

  const log = (...args) => {
    console.log('[gst-chat]', ...args);
  };

  // 🔹 Clean raw reply coming from server (remove JSON / markdown noise)
  function cleanReply(raw) {
    if (raw == null) return "";

    // 1) If it's already an object with content -> use that
    if (typeof raw === "object") {
      if (typeof raw.content === "string") {
        return raw.content.trim();
      }
      // sometimes content is array of pieces
      if (Array.isArray(raw.content) && raw.content.length) {
        const first = raw.content[0];
        if (typeof first === "string") return first.trim();
        if (first && typeof first.text === "string") return first.text.trim();
      }
    }

    // 2) Turn whatever it is into string
    let text = typeof raw === "string" ? raw : JSON.stringify(raw);

    // 3) If it looks like JSON containing "content", parse and extract content
    try {
      if (/^\s*{/.test(text) && text.includes('"content"')) {
        const obj = JSON.parse(text);
        if (obj && typeof obj.content === "string") {
          text = obj.content;
        }
      }
    } catch (e) {
      // ignore parse errors, keep original text
    }

    // 4) Strip leading "content": if present
    text = text.replace(/^\s*"content"\s*:\s*/i, "").trim();

    // 5) Remove wrapping quotes
    if ((text.startsWith('"') && text.endsWith('"')) ||
        (text.startsWith("'") && text.endsWith("'"))) {
      text = text.slice(1, -1);
    }

    // 6) Unescape \" and \n
    text = text.replace(/\\"/g, '"');
    text = text.replace(/\\n/g, '\n');

    // 7) Remove simple markdown (**bold**, `code`)
    text = text.replace(/\*\*(.*?)\*\*/g, "$1"); // **bold** -> bold
    text = text.replace(/`/g, "");

    return text.trim();
  }

  // --- Ensure a safe chatHistory array exists ---
  try {
    if (!Array.isArray(window.chatHistory)) {
      if (window.chatHistory && typeof window.chatHistory === 'object' && window.chatHistory.role) {
        window.chatHistory = [window.chatHistory];
      } else {
        window.chatHistory = [
          { role: "system", content: "You are a helpful assistant for a GST calculator website. Answer concisely and politely." }
        ];
      }
    }
  } catch (e) {
    window.chatHistory = [
      { role: "system", content: "You are a helpful assistant for a GST calculator website. Answer concisely and politely." }
    ];
  }

  // --- Locate DOM nodes (support a few id/name variants) ---
  const widget = document.getElementById('chatWidget') || document.querySelector('.chat-widget');
  const chatHistoryEl = document.getElementById('chatHistory') || document.querySelector('.chat-history');
  const inputEl =
    document.getElementById('chatInput') ||
    document.getElementById('ai-input') ||
    document.querySelector('#chatWidget input') ||
    document.querySelector('.chat-controls input') ||
    null;
  const sendBtn =
    document.getElementById('chatSend') ||
    document.getElementById('chatSendBtn') ||
    (widget && widget.querySelector('button')) ||
    null;
  const toggleBtn = document.getElementById('chatToggle') || widget && widget.querySelector('.chat-toggle');

  // Basic DOM validation: if required nodes missing, stop (prevents runtime errors)
  if (!chatHistoryEl || !inputEl || !sendBtn) {
    log('Chat widget not initialized. Missing DOM nodes:', {
      chatHistory: !!chatHistoryEl,
      input: !!inputEl,
      sendBtn: !!sendBtn,
      widget: !!widget
    });
    return;
  }

  // helper: create a single message bubble
  function createBubbleNode(role, text, { typing = false } = {}) {
    const wrapper = document.createElement('div');
    wrapper.className = 'chat-msg ' + (role === 'user' ? 'user' : 'bot');

    const bubble = document.createElement('div');
    bubble.className = 'bubble ' + (role === 'user' ? 'user' : 'bot');

    if (typing) {
      bubble.innerHTML = '<span class="typing"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>';
    } else {
      bubble.innerHTML = String(text || '').replace(/\n/g, '<br>');
    }

    wrapper.appendChild(bubble);
    return wrapper;
  }

  function appendBubble(role, text, opts = {}) {
    const node = createBubbleNode(role, text, opts);
    chatHistoryEl.appendChild(node);
    chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight + 1000;
    return node;
  }

  function setUIEnabled(enabled) {
    inputEl.disabled = !enabled;
    sendBtn.disabled = !enabled;
  }

  // Main function: post message to backend and handle reply
  async function postMessageToServer(message) {
    if (!message || !message.trim()) return;

    window.chatHistory.push({ role: 'user', content: message });
    appendBubble('user', message);

    setUIEnabled(false);
    const typingNode = appendBubble('bot', '', { typing: true });

    const API_URL = (window.location.origin || 'http://127.0.0.1:3000') + '/api/chat';
    log('POST ->', API_URL);

    try {
      const resp = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: window.chatHistory })
      });

      const rawText = await resp.text();
      log('Response status', resp.status, 'text preview:', rawText.slice(0, 500));

      typingNode.remove();

      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch (e) {
        log('JSON parse failed for backend response:', e);
      }

      if (!resp.ok) {
        const errorText = `Server error ${resp.status}: ${resp.statusText}\n${rawText}`;
        appendBubble('bot', errorText);
        log('Server error:', errorText);
      } else {
        if (data?.debug) {
          log('DEBUG from server:', data.debug);
        }

        let replyRaw = (data && data.reply)
          ? data.reply
          : (data?.debug ? 'No reply (see debug)' : 'No reply from server');

        const reply = cleanReply(replyRaw);   // 🔥 MAGIC LINE

        appendBubble('bot', reply);
        window.chatHistory.push({ role: 'assistant', content: reply });
      }
    } catch (err) {
      typingNode.remove();
      const msg = 'Network error: ' + (err && err.message ? err.message : String(err));
      appendBubble('bot', msg);
      log('Fetch exception:', err);
    } finally {
      setUIEnabled(true);
      inputEl.focus();
    }
  }

  function handleSendFromUI() {
    const v = inputEl.value || '';
    const text = v.trim();
    if (!text) return;
    inputEl.value = '';
    postMessageToServer(text);
  }

  sendBtn.addEventListener('click', handleSendFromUI);
  inputEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      handleSendFromUI();
    }
  });

  if (toggleBtn && widget) {
    toggleBtn.addEventListener('click', () => {
      widget.classList.toggle('minimized');
      const content = widget.querySelector('.chat-history, .chat-content');
      if (content) {
        content.style.display = widget.classList.contains('minimized') ? 'none' : 'block';
      }
    });
  }

  const hasAssistantOrUserMessages = window.chatHistory.some(
    m => m.role === 'assistant' || m.role === 'user'
  );

  if (!hasAssistantOrUserMessages) {
    setTimeout(() => {
      appendBubble('bot', 'Hi — I can help with GST calculations. Ask something!');
    }, 300);
  }

  log('chat widget initialized', {
    chatHistoryLength: window.chatHistory.length,
    elementsFound: { chatHistoryEl: !!chatHistoryEl, inputEl: !!inputEl, sendBtn: !!sendBtn }
  });

})();