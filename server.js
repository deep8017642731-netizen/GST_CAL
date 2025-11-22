// server.js — robust, debuggable AI backend (Bytez / Gemini support)
// Usage:
//   - Put BYTEZ_API_KEY=... or GEMINI_API_KEY=... into your .env
//   - npm install bytez.js    (if using Bytez)
//   - npm install @google/generative-ai  (if using Google's SDK)
//   - node server.js
//
import express from "express";
import dotenv from "dotenv";
import cors from "cors";

dotenv.config();

const DEFAULT_PORT = Number(process.env.PORT || 3000);
const MAX_PORT_TRIES = 10; // if port busy, try next ports up to +10

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(".")); // serve index.html + assets

// Health & debug routes
app.get("/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

app.get("/debug", (req, res) => {
  res.json({
    env: {
      BYTEZ: !!process.env.BYTEZ_API_KEY,
      GEMINI: !!process.env.GEMINI_API_KEY,
      PORT: DEFAULT_PORT,
    },
  });
});

// safe preview helper for logs
function preview(obj, n = 1200) {
  try {
    return JSON.stringify(obj, null, 2).slice(0, n);
  } catch (e) {
    try {
      return String(obj).slice(0, n);
    } catch (e2) {
      return "<unprintable>";
    }
  }
}

// robust reply extraction — tries many common shapes returned by providers
function extractReplyFromOutput(output) {
  // Common shapes:
  // - output is string => direct reply
  // - output = [{ content: "text" }] => direct
  // - output = [{ content: [{ type: "text", text: "..." }] }]
  // - output = { candidates: [{ content: [{ text: "..." }] }, ...] } or similar
  try {
    if (!output) return "";

    // 1) direct string
    if (typeof output === "string" && output.trim()) return output.trim();

    // 2) array of elements
    if (Array.isArray(output) && output.length > 0) {
      const first = output[0];

      // if first is a string
      if (typeof first === "string" && first.trim()) return first.trim();

      // if first has content prop that's a string
      if (first?.content && typeof first.content === "string" && first.content.trim()) {
        return first.content.trim();
      }

      // if first.content is array of content blocks
      if (Array.isArray(first?.content) && first.content.length) {
        // find first text-like piece
        for (const c of first.content) {
          if (typeof c === "string" && c.trim()) return c.trim();
          if (c?.text && typeof c.text === "string" && c.text.trim()) return c.text.trim();
          if (c?.type === "output_text" && c?.text) return String(c.text).trim();
        }
      }

      // try candidate shapes within first
      if (first?.candidates && Array.isArray(first.candidates) && first.candidates.length) {
        // candidate content arrays
        const cand = first.candidates[0];
        if (cand?.content && Array.isArray(cand.content)) {
          for (const c of cand.content) {
            if (c?.text) return String(c.text).trim();
            if (typeof c === "string" && c.trim()) return c.trim();
          }
        }
        if (cand?.text && typeof cand.text === "string") return cand.text.trim();
      }
    }

    // 3) object with candidates (Google SDK-like)
    if (output?.candidates && Array.isArray(output.candidates) && output.candidates.length) {
      const cand = output.candidates[0];
      // cand may have content array
      if (Array.isArray(cand?.content) && cand.content.length) {
        for (const c of cand.content) {
          if (c?.text) return String(c.text).trim();
        }
      }
      if (cand?.text) return String(cand.text).trim();
    }

    // 4) fallback to stringify a small portion
    const small = preview(output, 2000);
    return small.length ? small : "";
  } catch (e) {
    console.error("extractReplyFromOutput error:", e);
    return "";
  }
}

// main chat endpoint with provider handling & debug logs
app.post("/api/chat", async (req, res) => {
  console.log("=== /api/chat called ===");
  console.log("Body preview:", preview(req.body, 1200));

  const { messages } = req.body ?? {};
  if (!messages || !Array.isArray(messages)) {
    console.log("Bad request - messages missing or not array.");
    return res.status(400).json({ error: "messages array required" });
  }

  // Bytez path (if key present)
  if (process.env.BYTEZ_API_KEY) {
    try {
      const { default: Bytez } = await import("bytez.js").catch((e) => {
        console.error("Failed to dynamic import bytez.js:", e);
        return { default: null };
      });
      if (!Bytez) {
        return res.status(500).json({ error: "server_error", detail: "Bytez SDK not installed" });
      }

      const sdk = new Bytez(process.env.BYTEZ_API_KEY);
      const model = sdk.model(process.env.BYTEZ_MODEL || "google/gemini-2.5-flash");

      console.log("Calling Bytez model.run() with messages length:", messages.length);
      const { error, output } = await model.run(messages);
      console.log("Bytez raw error:", preview(error, 2000));
      console.log("Bytez raw output:", preview(output, 4000));

      const reply = extractReplyFromOutput(output);

      if (!reply) {
        const debug = { note: "no reply extracted", rawError: error, rawOutput: output };
        console.warn("No reply extracted from Bytez result:", preview(debug, 2000));
        return res.json({ reply: "No reply", debug });
      }
      return res.json({ reply });
    } catch (err) {
      console.error("Bytez handler exception:", err);
      return res.status(500).json({ error: "ai_error", detail: String(err) });
    }
  }

  // Google Generative SDK path (if GEMINI_API_KEY present)
  if (process.env.GEMINI_API_KEY) {
    try {
      const { GoogleGenerativeAI } = await import("@google/generative-ai").catch((e) => {
        console.error("Failed to dynamic import @google/generative-ai:", e);
        return { GoogleGenerativeAI: null };
      });
      if (!GoogleGenerativeAI) {
        return res.status(500).json({ error: "server_error", detail: "@google/generative-ai not installed" });
      }

      const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = client.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-pro" });

      // Build a simple prompt or use messages directly depending on SDK
      // We'll attempt generateContent(prompt)
      const prompt = messages.map((m) => `${m.role}: ${m.content}`).join("\n");

      console.log("Calling GoogleGenerativeAI.generateContent...");
      const result = await model.generateContent(prompt);
      console.log("Google raw result keys:", Object.keys(result || {}));
      // try extract text
      let replyText = "";
      try {
        if (result?.response?.text) {
          replyText = typeof result.response.text === "function" ? result.response.text() : result.response.text;
        } else if (Array.isArray(result?.output) && result.output[0]?.content?.[0]?.text) {
          replyText = result.output[0].content[0].text;
        } else {
          replyText = preview(result, 2000);
        }
      } catch (ex) {
        console.error("Error extracting reply from Google result:", ex);
      }

      if (!replyText) {
        return res.json({ reply: "No reply (Google)", debug: result });
      }
      return res.json({ reply: replyText });
    } catch (err) {
      console.error("Google handler exception:", err);
      return res.status(500).json({ error: "ai_error", detail: String(err) });
    }
  }

  // No AI key configured — return mock reply for UI testing
  console.log("No AI key configured. Returning mock reply.");
  return res.json({ reply: "Mock reply — backend reachable but no AI key configured." });
});

// helper to attempt listening on a port range (if EADDRINUSE occurs)
function tryListen(appInstance, startPort, maxTries = MAX_PORT_TRIES) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    function tryOne(port) {
      attempt++;
      const server = appInstance.listen(port, "0.0.0.0", () => {
        console.log(`Server listening on 0.0.0.0:${port}`);
        resolve({ server, port });
      });
      server.on("error", (err) => {
        if (err?.code === "EADDRINUSE") {
          console.warn(`Port ${port} in use — trying next port...`);
          server.close?.();
          if (attempt < maxTries) {
            tryOne(startPort + attempt);
          } else {
            reject(new Error(`All ports ${startPort}..${startPort + maxTries - 1} busy`));
          }
        } else {
          reject(err);
        }
      });
    }
    tryOne(startPort);
  });
}

// start server with fallback port attempts
(async () => {
  try {
    const { server, port } = await tryListen(app, DEFAULT_PORT, MAX_PORT_TRIES);
    // graceful shutdown
    const shutdown = () => {
      console.log("Shutting down server...");
      server.close(() => {
        console.log("Server closed. Exiting.");
        process.exit(0);
      });
      // force exit after timeout
      setTimeout(() => process.exit(1), 5000).unref();
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
})();