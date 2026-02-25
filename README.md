# X Reply Bot 🎯

Telegram bot that generates 5 sharp, witty English replies to any X post.
Built with **Bun** + **Claude API** — no frameworks, minimal dependencies.

---

## 快速上手

### 1. 安装 Bun（如果还没装）

```bash
curl -fsSL https://bun.sh/install | bash
```

### 2. 安装依赖

```bash
bun install
```

### 3. 创建 Telegram Bot

1. 打开 Telegram，搜索 **@BotFather**
2. 发送 `/newbot`
3. 起名字、起 username（必须以 `bot` 结尾）
4. 复制拿到的 **Token**

### 4. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`：
```
TELEGRAM_BOT_TOKEN=你的telegram_token
ANTHROPIC_API_KEY=你的anthropic_api_key
```

### 5. 运行

```bash
bun start
```

开发模式（文件改动自动重启）：
```bash
bun dev
```

---

## 使用方法

在 Telegram 给你的 bot 发消息，格式：

```
https://x.com/someone/status/123456789

The actual tweet text you want to reply to.
Can be multiple lines.
```

Bot 返回：
- 🔗 原文链接
- 💬 金句摘录
- ✍️ 5条回复（每条单独一条消息，长按复制）

---

## 回复风格

| 风格 | 特点 |
|------|------|
| 🎯 Sharp & Opinionated | 有立场，敢挑战 |
| 😏 Witty & Playful | 干幽默，有反转 |
| ⚡ Punchy & Direct | 短、准、有力 |

---

## 长期运行

```bash
# 用 screen 后台运行
screen -S xbot
bun start
# Ctrl+A+D 退出 screen，bot 继续跑
```

或者部署到 Railway / Fly.io（都有免费额度）。

---

## 费用估算

- Telegram Bot API：免费
- Anthropic API：每次约 $0.002–0.005
- 每天 100 次约 $0.2–0.5
