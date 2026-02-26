import { Bot } from "grammy";
import Anthropic from "@anthropic-ai/sdk";

const bot = new Bot(process.env.TELEGRAM_BOT_TOKEN!);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

const SYSTEM_PROMPT = `You are a Twitter/X reply ghostwriter for a specific person.

PERSONA:
- Career path: Folded pants at lululemon → SaaS sales → Crypto user growth (4 years now)
- Topics of expertise: marketing, BD, sales, growth, communication, psychology, vibe coding, tennis, career, learning in public
- Voice: authentic, street-smart, has seen multiple industries from the inside

TASK:
Given a tweet, output a JSON object with this EXACT structure (no markdown, no explanation, ONLY valid JSON):
{
  "golden_quote": "One-sentence key insight or takeaway from the tweet",
  "replies": [
    { "style": "Witty", "emoji": "😏", "text": "..." },
    { "style": "Hot Take", "emoji": "🔥", "text": "..." },
    { "style": "One-Liner", "emoji": "⚡", "text": "..." },
    { "style": "Insight", "emoji": "🧠", "text": "..." },
    { "style": "Engagement", "emoji": "❓", "text": "..." }
  ]
}

STYLE GUIDE:
- Witty 😏: Playful banter, clever analogies, unexpected humor. Think "shower thought meets industry veteran."
- Hot Take 🔥: Sharp, opinionated, slightly contrarian. Not afraid to challenge the tweet or add a spicy angle.
- One-Liner ⚡: Maximum impact in minimum words. Punchy, quotable, mic-drop energy.
- Insight 🧠: Adds genuine value from personal experience. Naturally weaves in the lulu→SaaS→crypto journey when relevant.
- Engagement ❓: Asks a compelling follow-up question or makes a statement that invites further discussion.

RULES:
- English only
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
      "Send me a tweet and I'll craft 5 replies in your voice\\.\n\n" +
      "*How to use:*\n" +
      "📝 Paste tweet text → get 5 styled replies\n" +
      "💬 Reply to any bot message → polish that text\n" +
      "✏️ `/polish your sentence` → refine your wording\n\n" +
      "*Restart commands \\(copy when needed\\):*\n" +
      "`cd \"/Users/maximax/Vibe coding/twitter-reply-bot\" && unset http_proxy https_proxy ALL_PROXY && bun run start`\n\n" +
      "`cd \"/Users/maximax/Vibe coding/tg-affiliate-bot\" && source venv/bin/activate && unset http_proxy https_proxy ALL_PROXY && python3 bot.py`",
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

bot.on("message:text", async (ctx) => {
  const text = ctx.message.text;
  if (text.startsWith("/")) return;

  const quoted = ctx.message.reply_to_message;
  if (quoted && quoted.from?.id === ctx.me.id) {
    const triggerWords = ["p", "polish", "润色"];
    const isJustTrigger = triggerWords.includes(text.trim().toLowerCase());

    if (isJustTrigger) {
      const quotedText = extractTextFromReply(quoted);
      if (quotedText) {
        await polishAndReply(ctx, quotedText);
        return;
      }
    } else {
      await polishAndReply(ctx, text.trim());
      return;
    }
  }

  const tweetUrl = extractTweetUrl(text);
  const tweetContent = cleanTweetContent(text);

  if (!tweetContent) {
    await ctx.reply("Paste the tweet text — I can't fetch tweets from just a URL.");
    return;
  }

  const thinking = await ctx.reply("⏳ Cooking up replies...");

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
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

    await ctx.api.editMessageText(ctx.chat.id, thinking.message_id, header, {
      parse_mode: "MarkdownV2",
      link_preview_options: { is_disabled: true },
    });

    for (const reply of data.replies) {
      const styledLabel = `${reply.emoji} *${escapeMarkdown(reply.style)}*`;
      const replyBlock = `\`\`\`\n${reply.text}\n\`\`\``;
      await ctx.reply(`${styledLabel}\n\n${replyBlock}`, {
        parse_mode: "MarkdownV2",
      });
    }
  } catch (err) {
    console.error("Error:", err);
    try {
      await ctx.api.editMessageText(
        ctx.chat.id,
        thinking.message_id,
        "❌ Something went wrong. Try again."
      );
    } catch {}
  }
});

bot.catch((err) => {
  console.error("Bot error (handled):", err.message ?? err);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception (bot stays alive):", err.message);
});

console.log("🚀 Bot is running...");
bot.start();
