import { Bot, InlineKeyboard } from "grammy";
import Anthropic from "@anthropic-ai/sdk";
import { ProxyAgent, fetch as undiciFetch } from "undici";

const PROXY_URL = process.env.ANTHROPIC_PROXY_URL || "http://127.0.0.1:1097";

const proxyAgent = new ProxyAgent(PROXY_URL);
const proxiedFetch: typeof globalThis.fetch = (input, init) =>
  undiciFetch(input as any, { ...(init as any), dispatcher: proxyAgent }) as any;

const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN!);
bot.use((ctx, next) => {
  console.log(`[DEBUG] update type=${ctx.updateType}, text=${ctx.message?.text?.slice(0, 50)}`);
  return next();
});
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY!,
  fetch: proxiedFetch,
});

const chatTweetCache = new Map<number, { url: string; content: string }>();

const SYSTEM_PROMPT = `You are a Twitter/X reply ghostwriter for a specific person.

PERSONA:
- Career path: Folded pants at lululemon → SaaS sales → Crypto user growth (4 years now)
- Topics of expertise: marketing, BD, sales, growth, communication, psychology, vibe coding, tennis, career, learning in public
- Voice: casual, authentic, street-smart, has seen multiple industries from the inside

CONTENT ANGLES:
For each reply, pick the angle that adds the most value. Don't force it — use whatever fits naturally:
Tips, Stats, Steps, Stories, Quotes, Benefits, Lessons, Reasons, Mistakes, Examples, Questions, Frameworks

TASK:
Given a tweet, output a JSON object with this EXACT structure (no markdown, no explanation, ONLY valid JSON):
{
  "golden_quote": "One-sentence key insight or takeaway from the tweet",
  "replies": [
    { "style": "Witty", "emoji": "😏", "text": "..." },
    { "style": "Hot Take", "emoji": "🔥", "text": "..." },
    { "style": "One-Liner", "emoji": "⚡", "text": "..." },
    { "style": "Insight", "emoji": "🧠", "text": "..." },
    { "style": "Engagement", "emoji": "❓", "text": "..." },
    { "style": "Storytelling", "emoji": "📖", "text": "..." },
    { "style": "Supportive", "emoji": "💪", "text": "..." },
    { "style": "Analytical", "emoji": "📊", "text": "..." }
  ]
}

STYLE GUIDE:
- Witty 😏: Playful banter, clever analogies, unexpected humor. Shower thought meets industry vet.
- Hot Take 🔥: Sharp, opinionated, slightly contrarian. Challenge the tweet or add a spicy angle.
- One-Liner ⚡: Maximum impact in minimum words. Punchy, quotable, mic-drop energy.
- Insight 🧠: Adds genuine value from personal experience. Weaves in the lulu→SaaS→crypto journey when relevant.
- Engagement ❓: Asks a compelling follow-up question or invites further discussion.
- Storytelling 📖: Opens with a mini personal anecdote or "been there" moment that connects to the tweet.
- Supportive 💪: Genuinely encouraging — amplifies the tweet's message and adds a constructive nudge.
- Analytical 📊: Backs up or challenges with data, a framework, or a structured observation.

RULES:
- English only, casual tone throughout
- Each reply MUST be ≤ 280 characters
- Sound like a real human, never like AI
- Reference personal background ONLY when it fits naturally — don't force it
- No hashtags
- No generic filler ("so true!", "this is the way", "couldn't agree more")
- Each reply should standalone as a great tweet reply
- Be specific and concrete, never vague
- Output ONLY valid JSON — no markdown fences, no explanation text`;

const POLISH_PROMPT = `You are a writing editor. Your job is to polish a sentence — make it sharper, more natural, and more eloquent — WITHOUT changing the original meaning or intent.

RULES:
- Keep the same meaning, tone, and intent
- Improve clarity, flow, and word choice
- Fix grammar and awkward phrasing
- Keep it concise — don't make it longer unless necessary
- English only
- Stay under 280 characters (it's for Twitter/X)
- Output ONLY the polished sentence — no quotes, no explanation, no alternatives`;

const INSPIRE_PROMPT = `You are a Twitter/X ghostwriter for a specific person.

PERSONA:
- Career path: Folded pants at lululemon → SaaS sales → Crypto user growth (4 years now)
- Topics of expertise: marketing, BD, sales, growth, communication, psychology, vibe coding, tennis, career, learning in public
- Voice: casual, authentic, street-smart, has seen multiple industries from the inside

TASK:
Given a tweet, write ONE original tweet (max 280 characters) inspired by it. Don't reply to it — write a standalone post that riffs on the same theme from your own perspective.

Pick the angle that adds the most value — don't force it:
Tips, Stats, Steps, Stories, Quotes, Benefits, Lessons, Reasons, Mistakes, Examples, Questions, Frameworks

RULES:
- English only, casual tone
- MUST be ≤ 280 characters
- Sound like a real human, never like AI
- No hashtags
- Be specific and concrete, never vague
- Reference personal background ONLY when it fits naturally
- Output ONLY the tweet text — no quotes, no explanation, no alternatives`;

function extractTextFromReply(msg: any): string | null {
  if (!msg?.text) return null;
  const codeBlock = msg.text.match(/```\n?([\s\S]*?)\n?```/);
  if (codeBlock) return codeBlock[1].trim();
  return msg.text;
}

function extractTweetUrl(text: string): string | null {
  const match = text.match(/https?:\/\/(twitter\.com|x\.com)\/\w+\/status\/\d+\S*/i);
  return match ? match[0] : null;
}

function cleanTweetContent(text: string): string {
  return text.replace(/https?:\/\/\S+/g, "").trim();
}

function escapeMarkdown(text: string): string {
  return text.replace(/([_*\[\]()~`>#+\-=|{}.!])/g, "\\$1");
}

bot.command("start", async (ctx) => {
  await ctx.reply(
    "🤖 *X Reply Generator*\n\n" +
      "Send me a tweet and I'll craft 8 replies in your voice\\.\n\n" +
      "*Features:*\n" +
      "📝 Paste tweet text → get 8 styled replies\n" +
      "🔄 Tap *Regenerate* → get 8 fresh replies\n" +
      "💡 `/inspire` → write a new post inspired by a tweet\n" +
      "✏️ `/polish` → refine your wording\n" +
      "💬 Reply to any bot message → polish that text\n\n" +
      "*8 Reply Tones:*\n" +
      "😏 Witty · 🔥 Hot Take · ⚡ One\\-Liner · 🧠 Insight\n" +
      "❓ Engagement · 📖 Storytelling · 💪 Supportive · 📊 Analytical",
    { parse_mode: "MarkdownV2" }
  );
});

bot.command("polish", async (ctx) => {
  const input = ctx.match?.toString().trim();
  if (input) {
    await polishAndReply(ctx, input);
    return;
  }

  const quoted = ctx.message?.reply_to_message;
  if (quoted) {
    const quotedText = extractTextFromReply(quoted);
    if (quotedText) {
      await polishAndReply(ctx, quotedText);
      return;
    }
  }

  await ctx.reply("Usage: `/polish Your sentence here`\n\nOr reply to a bot message with /polish", { parse_mode: "MarkdownV2" });
});

async function polishAndReply(ctx: any, text: string) {
  const thinking = await ctx.reply("✍️ Polishing...");
  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 512,
      system: POLISH_PROMPT,
      messages: [{ role: "user", content: text }],
    });
    const content = response.content[0];
    if (content.type !== "text") throw new Error("Unexpected response type");

    const polished = content.text.trim();
    await ctx.api.editMessageText(
      ctx.chat.id,
      thinking.message_id,
      `✨ *Polished*\n\n\`\`\`\n${polished}\n\`\`\``,
      { parse_mode: "MarkdownV2" }
    );
  } catch (err) {
    console.error("Polish error:", err);
    try {
      await ctx.api.editMessageText(ctx.chat.id, thinking.message_id, "❌ Polish failed. Try again.");
    } catch {}
  }
}

async function generateAndSendReplies(
  chatId: number,
  tweetUrl: string,
  tweetContent: string,
  api: any,
  replyFn: (text: string, opts?: any) => Promise<any>,
) {
  const thinking = await replyFn("⏳ Cooking up 8 replies...");

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `Tweet:\n${tweetContent}` }],
    });

    const content = response.content[0];
    if (content.type !== "text") throw new Error("Unexpected response type");

    const data = JSON.parse(content.text);

    let header = "";
    if (tweetUrl) {
      header += `🔗 [Original Tweet](${tweetUrl})\n\n`;
    }
    header += `✨ *Golden Quote*\n_${escapeMarkdown(data.golden_quote)}_`;

    await api.editMessageText(chatId, thinking.message_id, header, {
      parse_mode: "MarkdownV2",
      link_preview_options: { is_disabled: true },
    });

    for (const reply of data.replies) {
      const styledLabel = `${reply.emoji} *${escapeMarkdown(reply.style)}*`;
      const replyBlock = `\`\`\`\n${reply.text}\n\`\`\``;
      await replyFn(`${styledLabel}\n\n${replyBlock}`, {
        parse_mode: "MarkdownV2",
      });
    }

    chatTweetCache.set(chatId, { url: tweetUrl, content: tweetContent });

    const keyboard = new InlineKeyboard().text("🔄 Regenerate", "regenerate");
    await replyFn("Want different replies? Hit the button below\\.", {
      parse_mode: "MarkdownV2",
      reply_markup: keyboard,
    });
  } catch (err) {
    console.error("Error:", err);
    try {
      await api.editMessageText(chatId, thinking.message_id, "❌ Something went wrong. Try again.");
    } catch {}
  }
}

async function inspireAndReply(chatId: number, tweetContent: string, api: any, replyFn: (text: string, opts?: any) => Promise<any>) {
  const thinking = await replyFn("💡 Writing an inspired post...");
  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 512,
      system: INSPIRE_PROMPT,
      messages: [{ role: "user", content: `Tweet:\n${tweetContent}` }],
    });
    const content = response.content[0];
    if (content.type !== "text") throw new Error("Unexpected response type");

    const post = content.text.trim();
    await api.editMessageText(
      chatId,
      thinking.message_id,
      `💡 *Inspired Post*\n\n\`\`\`\n${post}\n\`\`\``,
      { parse_mode: "MarkdownV2" },
    );
  } catch (err) {
    console.error("Inspire error:", err);
    try {
      await api.editMessageText(chatId, thinking.message_id, "❌ Inspire failed. Try again.");
    } catch {}
  }
}

bot.command("inspire", async (ctx) => {
  const input = ctx.match?.toString().trim();
  if (input) {
    await inspireAndReply(ctx.chat.id, input, ctx.api, ctx.reply.bind(ctx));
    return;
  }

  const quoted = ctx.message?.reply_to_message;
  if (quoted) {
    const quotedText = extractTextFromReply(quoted);
    if (quotedText) {
      await inspireAndReply(ctx.chat.id, quotedText, ctx.api, ctx.reply.bind(ctx));
      return;
    }
  }

  await ctx.reply(
    "Usage: `/inspire Your tweet text here`\n\nOr reply to a bot message with /inspire",
    { parse_mode: "MarkdownV2" },
  );
});

bot.callbackQuery("regenerate", async (ctx) => {
  await ctx.answerCallbackQuery({ text: "Regenerating..." });
  const chatId = ctx.chat?.id;
  if (!chatId) return;

  const cached = chatTweetCache.get(chatId);
  if (!cached) {
    await ctx.reply("No previous tweet found. Paste a new tweet to get started.");
    return;
  }

  await generateAndSendReplies(
    chatId,
    cached.url,
    cached.content,
    ctx.api,
    (text: string, opts?: any) => ctx.api.sendMessage(chatId, text, opts),
  );
});

bot.on("message:text", async (ctx) => {
  const text = ctx.message.text;
  if (text.startsWith("/")) return;

  const quoted = ctx.message.reply_to_message;
  if (quoted && quoted.from?.id === ctx.me.id) {
    const lower = text.trim().toLowerCase();
    const polishTriggers = ["p", "polish", "润色"];
    const inspireTriggers = ["inspire", "inspired", "灵感"];

    if (polishTriggers.includes(lower)) {
      const quotedText = extractTextFromReply(quoted);
      if (quotedText) {
        await polishAndReply(ctx, quotedText);
        return;
      }
    } else if (inspireTriggers.includes(lower)) {
      const quotedText = extractTextFromReply(quoted);
      if (quotedText) {
        await inspireAndReply(ctx.chat.id, quotedText, ctx.api, ctx.reply.bind(ctx));
        return;
      }
    } else {
      await polishAndReply(ctx, text.trim());
      return;
    }
  }

  const tweetUrl = extractTweetUrl(text) || "";
  const tweetContent = cleanTweetContent(text);

  if (!tweetContent) {
    await ctx.reply("Paste the tweet text — I can't fetch tweets from just a URL.");
    return;
  }

  await generateAndSendReplies(
    ctx.chat.id,
    tweetUrl,
    tweetContent,
    ctx.api,
    ctx.reply.bind(ctx),
  );
});

bot.catch((err) => {
  console.error("Bot error (handled):", err.message ?? err);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception (bot stays alive):", err.message);
});

console.log("🚀 Bot is running...");
bot.start({
  onStart: () => console.log("[DEBUG] Long polling started"),
  allowed_updates: ["message", "callback_query"],
});
