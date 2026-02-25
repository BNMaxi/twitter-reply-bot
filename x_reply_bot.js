#!/usr/bin/env bun
/**
 * X Reply Bot — Telegram bot powered by Bun + Claude API
 * Generates 5 sharp, witty English replies to any X post
 *
 * Usage: bun x_reply_bot.js
 */

import Anthropic from "@anthropic-ai/sdk";

// ── Config ────────────────────────────────────────────────────────────────────
const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "YOUR_TELEGRAM_BOT_TOKEN";
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY ?? "YOUR_ANTHROPIC_API_KEY";
const TELEGRAM_API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

// ── Prompt ────────────────────────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a sharp, witty social media strategist helping craft high-engagement X (Twitter) replies.

Your reply style blends three tones — rotate and vary them across the 5 replies:
1. 🎯 SHARP & OPINIONATED — Take a clear stance, challenge assumptions, don't hedge
2. 😏 WITTY & PLAYFUL — Use dry humor, irony, or a clever twist. Never cringe.
3. ⚡ PUNCHY & DIRECT — Short, confident, memorable. No fluff.

Rules:
- Each reply must feel distinctly different in tone and angle
- Never start with "I" or sycophantic openers
- Max 280 characters per reply
- No hashtags unless they add real value
- Sound like a smart human, not a bot
- Provoke thought, agreement, or smiles — not just summarize

Output format (strictly follow this):
---
🔗 *Original Post*
[URL here]

💬 *Key Quote*
"[most striking sentence or idea from the post]"

✍️ *5 Replies*

1️⃣ [reply text]

2️⃣ [reply text]

3️⃣ [reply text]

4️⃣ [reply text]

5️⃣ [reply text]
---`;

// ── Telegram API helpers ──────────────────────────────────────────────────────
async function telegramRequest(method, body = {}) {
  const res = await fetch(`${TELEGRAM_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function sendMessage(chatId, text, options = {}) {
  return telegramRequest("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "Markdown",
    ...options,
  });
}

async function sendChatAction(chatId, action = "typing") {
  return telegramRequest("sendChatAction", { chat_id: chatId, action });
}

// ── Parse user input ──────────────────────────────────────────────────────────
function extractUrlAndContent(text) {
  const lines = text.trim().split("\n");
  let url = "";
  const contentLines = [];

  for (const line of lines) {
    const stripped = line.trim();
    if (stripped.startsWith("http") && (stripped.includes("twitter.com") || stripped.includes("x.com"))) {
      url = stripped;
    } else {
      contentLines.push(stripped);
    }
  }

  const content = contentLines.filter(Boolean).join("\n").trim();
  return { url, content };
}

// ── Extract individual reply blocks ──────────────────────────────────────────
function extractReplies(text) {
  const replyEmojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
  const replies = [];

  for (const emoji of replyEmojis) {
    const idx = text.indexOf(emoji);
    if (idx === -1) continue;

    const start = idx + emoji.length;
    // Find the next emoji to determine end boundary
    let end = text.length;
    for (const nextEmoji of replyEmojis) {
      const nextIdx = text.indexOf(nextEmoji, start);
      if (nextIdx !== -1 && nextIdx < end) end = nextIdx;
    }

    const replyText = text.slice(start, end).trim();
    if (replyText) replies.push(`${emoji} ${replyText}`);
  }

  return replies;
}

// ── Generate replies via Claude ───────────────────────────────────────────────
async function generateReplies(url, content) {
  const userMessage = `Here is the X post I want to reply to:

URL: ${url || "(not provided)"}

Post content:
${content}

Generate 5 replies following the format in your instructions.`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1500,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userMessage }],
  });

  return response.content[0].text;
}

// ── Handle incoming messages ──────────────────────────────────────────────────
async function handleMessage(message) {
  const chatId = message.chat.id;
  const text = message.text?.trim();

  if (!text) return;

  // Commands
  if (text === "/start") {
    await sendMessage(
      chatId,
      `👋 *X Reply Bot*\n\nSend me an X post and I'll generate 5 sharp, witty replies.\n\n*How to use:*\nPaste the X post URL + the post text in one message:\n\n\`\`\`\nhttps://x.com/someone/status/123\n\nThe actual tweet text here...\n\`\`\`\n\nI'll return the key quote + 5 replies ready to copy 🎯`
    );
    return;
  }

  if (text === "/help") {
    await sendMessage(
      chatId,
      `📖 *How to use:*\n\n1. Copy the X post URL\n2. Copy the post text\n3. Send both in one message\n4. Long-press any reply to copy it\n\n*Example:*\n\`\`\`\nhttps://x.com/elonmusk/status/123\n\nAI will take all our jobs by 2025.\n\`\`\``
    );
    return;
  }

  // Must be at least somewhat substantial
  if (text.length < 10) {
    await sendMessage(chatId, "Please send the X post URL + content together.");
    return;
  }

  const { url, content } = extractUrlAndContent(text);

  if (!content) {
    await sendMessage(
      chatId,
      "⚠️ I need the post *content* too, not just the URL.\n\nPaste the URL + tweet text together in one message."
    );
    return;
  }

  // Show typing
  await sendChatAction(chatId);

  try {
    const result = await generateReplies(url, content);

    // Send full formatted result
    await sendMessage(chatId, result);

    // Send each reply separately for easy long-press copy
    const replies = extractReplies(result);
    if (replies.length > 0) {
      await sendMessage(chatId, "👆 *Long-press any reply below to copy:*");
      for (const reply of replies) {
        await sendMessage(chatId, reply);
      }
    }
  } catch (err) {
    console.error("Error generating replies:", err);
    await sendMessage(chatId, `❌ Something went wrong: ${err.message}`);
  }
}

// ── Long polling loop ─────────────────────────────────────────────────────────
async function startPolling() {
  console.log("🎯 X Reply Bot is running with Bun...");
  let offset = 0;

  while (true) {
    try {
      const data = await telegramRequest("getUpdates", {
        offset,
        timeout: 30,
        allowed_updates: ["message"],
      });

      if (!data.ok || !data.result?.length) continue;

      for (const update of data.result) {
        offset = update.update_id + 1;
        if (update.message?.text) {
          handleMessage(update.message).catch(console.error);
        }
      }
    } catch (err) {
      console.error("Polling error:", err.message);
      await Bun.sleep(3000);
    }
  }
}

startPolling();
