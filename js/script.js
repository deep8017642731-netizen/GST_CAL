/* js/script.js - GST + Chat consolidated, debug friendly */

/* -------------------------- GST calculator logic ------------------------- */
const category = document.getElementById('category');
const amountEl = document.getElementById('amount');
const typeEl = document.getElementById('type');
const splitEl = document.getElementById('split');
const calcBtn = document.getElementById('calcBtn');
const clearBtn = document.getElementById('clearBtn');
const resultBox = document.getElementById('result');
const errors = document.getElementById('errors');
const copyBtn = document.getElementById('copyBtn');
const downloadBtn = document.getElementById('downloadBtn');

function formatCurrency(n) {
  return '₹' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function showError(text){
  errors.textContent = text;
  setTimeout(()=> errors.textContent='', 4000);
}

function calcGST(amount, rate, inclusive=false){
  if (inclusive) {
    const base = (amount * 100) / (100 + rate);
    const gst = amount - base;
    return {base, gst, total: amount};
  } else {
    const gst = (amount * rate)/100;
    const total = amount + gst;
    return {base: amount, gst, total};
  }
}

function renderResult(obj, rate, split=false){
  const base = obj.base, gst = obj.gst, total = obj.total;
  let html = '';
  html += `<div class="result-item"><span>GST Rate</span><strong>${rate}%</strong></div>`;
  html += `<div class="result-item"><span>Base Price</span><strong>${formatCurrency(base)}</strong></div>`;

  if (split) {
    const half = gst/2;
    html += `<div class="result-item"><span>CGST (${rate/2}%)</span><strong>${formatCurrency(half)}</strong></div>`;
    html += `<div class="result-item"><span>SGST (${rate/2}%)</span><strong>${formatCurrency(half)}</strong></div>`;
  } else {
    html += `<div class="result-item"><span>GST Amount</span><strong>${formatCurrency(gst)}</strong></div>`;
  }

  html += `<div class="result-item"><span>Total Price</span><strong>${formatCurrency(total)}</strong></div>`;
  resultBox.innerHTML = html;
  // store a normalized object for copy/download
  const normalized = { rate, base: Number(base), gst: Number(gst), total: Number(total) };
  window._lastResult = normalized;
  return normalized;
}

if (calcBtn) {
  calcBtn.addEventListener('click', () => {
    const rate = parseFloat(category.value || 0);
    const amount = parseFloat(amountEl.value);
    const inclusive = typeEl.value === 'inclusive';
    const split = splitEl.value === 'yes';

    if (!amount || isNaN(amount) || amount < 0) {
      showError('Enter a valid positive amount');
      return;
    }

    const res = calcGST(amount, rate, inclusive);
    renderResult(res, rate, split);
  });
}

if (clearBtn) {
  clearBtn.addEventListener('click', () => {
    amountEl.value = '';
    resultBox.innerHTML = '<p class="muted">No calculation yet — enter values and click Calculate.</p>';
    errors.textContent = '';
    window._lastResult = null;
  });
}

// copy to clipboard
if (copyBtn) {
  copyBtn.addEventListener('click', async () => {
    if (!window._lastResult) { showError('No result to copy'); return; }
    const r = window._lastResult;
    const text = `GST Rate: ${r.rate}%\nBase: ${r.base.toFixed(2)}\nGST: ${r.gst.toFixed(2)}\nTotal: ${r.total.toFixed(2)}`;
    try {
      await navigator.clipboard.writeText(text);
      const old = copyBtn.textContent;
      copyBtn.textContent = '✓';
      setTimeout(()=> copyBtn.textContent = old, 1200);
    } catch (e) { showError('Copy failed'); }
  });
}

// Download CSV
if (downloadBtn) {
  downloadBtn.addEventListener('click', () => {
    if (!window._lastResult) { showError('No result to download'); return; }
    const r = window._lastResult;
    const rows = [
      ['Rate','Base','GST','Total'],
      [r.rate, r.base.toFixed(2), r.gst.toFixed(2), r.total.toFixed(2)]
    ];
    const csv = rows.map(row => row.join(',')).join('\n');
    const blob = new Blob([csv], {type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gst-result.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });
}

/* ---------------------------- Chat widget logic --------------------------- */
/*
  This code expects these IDs in the HTML:
   - chatWidget (container)
   - chatToggle (toggle button)
   - chatContent (widget content wrapper)
   - chatHistory (where bubbles are appended)
   - ai-input (text input)
   - chatSend (send button)
*/
(function () {
  // small utility
  function log(...args){ console.log("[chat]", ...args); }

  function safeEl(id){
    const el = document.getElementById(id);
    if (!el) log(`Missing element: #${id}`);
    return el;
  }

  // DOM elements
  const widget = safeEl('chatWidget');
  const toggleBtn = safeEl('chatToggle');
  const chatContent = safeEl('chatContent');
  const chatHistoryEl = safeEl('chatHistory');
  const inputEl = safeEl('ai-input');
  const sendBtn = safeEl('chatSend');

  // make sure at least chatHistory and input exist; otherwise exit silently but log
  if (!chatHistoryEl || !inputEl) {
    log("Chat not initialized: missing required DOM nodes.");
    return;
  }

  // ensure conversation history array exists
  window.chatHistory = window.chatHistory || [
    { role: "system", content: "You are a helpful assistant for a GST calculator website. Answer concisely and politely." }
  ];

  // render bubble
  function addChatBubble(role, text, isTyping=false){
    const wrapper = document.createElement('div');
    wrapper.className = 'chat-row ' + (role === 'user' ? 'user' : 'bot');

    const bubble = document.createElement('div');
    bubble.className = 'bubble ' + (role === 'user' ? 'user' : 'bot');

    if (isTyping) {
      bubble.innerHTML = '<span class="typing"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>';
    } else {
      // allow multi-line
      bubble.innerHTML = String(text || '').replace(/\n/g, '<br>');
    }

    wrapper.appendChild(bubble);
    chatHistoryEl.appendChild(wrapper);
    chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;
    return wrapper;
  }

  // send message to backend
  async function sendMessageToServer(message){
    // push to local history for context
    window.chatHistory.push({ role: "user", content: message });

    // show user bubble
    addChatBubble('user', message);

    // disable UI
    inputEl.disabled = true;
    sendBtn.disabled = true;

    // typing placeholder
    const typingNode = addChatBubble('bot', '', true);

    // build API URL based on current origin
    const API_URL = (window.location.origin || 'http://127.0.0.1:3000') + '/api/chat';
    log("POST ->", API_URL, "message:", message);

    try {
      const resp = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: window.chatHistory })
      });

      log("Response status", resp.status);

      const raw = await resp.text();
      log("Raw response:", raw);

      let data = null;
      try { data = JSON.parse(raw); } catch (e) {
        log("Failed JSON parse:", e);
      }

      // remove typing
      typingNode.remove();

      if (!resp.ok) {
        addChatBubble('bot', `Server error ${resp.status}: ${resp.statusText}\n${raw}`);
        log("Server error:", resp.status, raw);
      } else {
        // if backend returned debug info show it (short)
        if (data?.debug) {
          addChatBubble('bot', "DEBUG: " + JSON.stringify(data.debug).slice(0,800));
        }
        const reply = (data && data.reply) ? data.reply : (data?.debug ? "No reply (see debug)" : "Empty response from server");
        addChatBubble('bot', reply);
        // add assistant reply to conversation
        window.chatHistory.push({ role: "assistant", content: reply });
      }
    } catch (err) {
      typingNode.remove();
      addChatBubble('bot', "⚠ Network error: " + err.message);
      log("Fetch failed:", err);
    } finally {
      inputEl.disabled = false;
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  // send wrapper used by UI
  function handleSendFromUI(){
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    sendMessageToServer(text);
  }

  // attach events
  if (sendBtn) sendBtn.addEventListener('click', handleSendFromUI);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendFromUI();
    }
  });

  // toggle/minimize
  if (toggleBtn && widget && chatContent) {
    toggleBtn.addEventListener('click', () => {
      widget.classList.toggle('minimized');
      if (widget.classList.contains('minimized')) {
        chatContent.style.display = 'none';
        toggleBtn.textContent = '▲';
      } else {
        chatContent.style.display = 'block';
        toggleBtn.textContent = '✕';
      }
    });
  }

  // initial greeting
  setTimeout(()=> addChatBubble('bot', 'Hi — I can help with GST calculations. Ask something!'), 600);
})();