# AI Comment Generator (LinkedIn v1)

Manifest V3 Chrome extension that:
- scans visible LinkedIn feed posts on screen
- reads featured visible comments for each post
- sends post + comment context to in-house OpenAI-compatible model config
- shows generated draft replies in popup
- inserts a selected draft into the currently focused LinkedIn composer (never auto-submits)

## Current scope
- Works only on `https://www.linkedin.com/*`
- Uses OpenAI Chat Completions API from the background service worker via in-house config
- Processes up to 8 visible posts (configurable from popup, default 3)

## Run locally
1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder: `AICommentGenerator`.

## How to use
1. Open LinkedIn feed in a tab.
2. Open extension popup.
3. Choose tone and max number of posts.
4. Click **Scan + Generate**.
5. Use **Copy** or **Insert in focused box**.

## In-house model configuration
- Set `INHOUSE_LLM_CONFIG` in `background.js`.
- Supported built-in providers: `openai`, `groq`.
- For other OpenAI-compatible providers, set `provider` to any label and set `baseURL`.
- Chrome extensions do not auto-load `.env` files at runtime.
- If you use `.env`, inject values during your build step so the generated extension code contains the final values.

Example:

```js
const INHOUSE_LLM_CONFIG = {
	provider: "groq",
	apiKey: "YOUR_API_KEY",
	model: "llama-3.3-70b-versatile",
	baseURL: ""
};
```

- `openai` default base URL: `https://api.openai.com/v1`
- `groq` default base URL: `https://api.groq.com/openai/v1`
- Custom provider endpoint format must be OpenAI-compatible (`/chat/completions`).

## Safe insertion behavior
- Draft insertion only works for the currently focused text field.
- The extension does not click submit/post on your behalf.
- To insert, click into LinkedIn comment box first, then use **Insert in focused box** from popup.

## Files
- `manifest.json`: permissions + LinkedIn match rules
- `llmClient.js`: provider selection + OpenAI-compatible chat completion requests
- `content.js`: LinkedIn post/comment extraction + draft insertion in focused composer
- `background.js`: orchestration + OpenAI API call
- `popup/popup.html`, `popup/popup.css`, `popup/popup.js`: settings and generated drafts UI
