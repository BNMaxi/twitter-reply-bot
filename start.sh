#!/bin/bash
export PATH="$HOME/.bun/bin:$PATH"
unset http_proxy https_proxy ALL_PROXY HTTP_PROXY HTTPS_PROXY

cd "/Users/maximax/Vibe coding/twitter-reply-bot"
exec bun run bot.ts
