import { callOpenAICompatibleChat } from "./llmClient.js";

chrome.runtime.onInstalled.addListener(() => {
  console.log("AI Comment Generator installed");
});

const LLM_CONFIG = {
  provider: "groq",
  apiKey: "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",
  model: "llama-3.3-70b-versatile",
  baseURL: ""
};

const DEFAULT_SETTINGS = {
  tone: "professional",
  maxPostsToProcess: 3,
  maxReplyChars: 280
};

const buildPrompt = ({ post, tone, maxReplyChars }) => {
  const comments = post.featuredComments?.length
    ? post.featuredComments.map((comment, index) => `${index + 1}. ${comment}`).join("\n")
    : "No visible comments found.";

  return [
    "You are writing a thoughtful LinkedIn comment draft.",
    "Keep it authentic, respectful, and specific to the post context.",
    `Tone: ${tone}.`,
    `Target length: at most ${maxReplyChars} characters.`,
    "Do not use hashtags unless needed.",
    "Do not use emojis.",
    "Return only the draft text.",
    "",
    `Author: ${post.author || "Unknown"}`,
    "Post:",
    post.postText,
    "",
    "Featured comments:",
    comments
  ].join("\n");
};

const getActiveTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0] || null;
};

const isLinkedInUrl = (url) => {
  return typeof url === "string" && /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(url);
};

const isLinkedInFeedUrl = (url) => {
  return typeof url === "string" && /^https:\/\/([a-z]+\.)?linkedin\.com\/feed(\/|\?|$)/i.test(url);
};

const isInvalidExtensionUrl = (url) => {
  return typeof url === "string" && url.startsWith("chrome-extension://invalid/");
};

const getTargetLinkedInTab = async () => {
  const activeTab = await getActiveTab();
  if (activeTab?.id && isLinkedInUrl(activeTab.url)) {
    return activeTab;
  }

  const linkedInTabs = await chrome.tabs.query({ url: ["https://www.linkedin.com/*"] });
  if (!linkedInTabs.length) {
    return null;
  }

  const sorted = [...linkedInTabs].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return sorted[0] || null;
};

const getTargetLinkedInFeedTab = async () => {
  const activeTab = await getActiveTab();
  if (activeTab?.id && isLinkedInFeedUrl(activeTab.url)) {
    return activeTab;
  }

  return null;
};

const ensureContentScriptReady = async (tabId) => {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: "PING_FROM_BACKGROUND" });
    if (ping?.ok) {
      return;
    }
  } catch (error) {
    const message = error?.message || "";
    const noReceiver =
      message.includes("Receiving end does not exist") ||
      message.includes("Could not establish connection");

    if (noReceiver) {
      throw new Error(
        "LinkedIn helper is not attached to this tab yet. Refresh the LinkedIn page and try again."
      );
    }

    if (message.includes("Extension context invalidated") || message.includes("chrome-extension://invalid/")) {
      throw new Error("Extension context is stale. Reload this extension from chrome://extensions and try again.");
    }

    throw error;
  }

  throw new Error("LinkedIn helper did not respond. Refresh the tab and try again.");
};

const getSettings = async () => {
  const stored = await chrome.storage.local.get(["tone", "maxPostsToProcess", "maxReplyChars"]);

  return {
    ...DEFAULT_SETTINGS,
    ...stored
  };
};

const generateForVisibleLinkedInPosts = async () => {
  const targetTab = await getTargetLinkedInFeedTab();
  if (!targetTab?.id) {
    throw new Error("Open LinkedIn Feed (/feed) in the active tab first.");
  }

  if (isInvalidExtensionUrl(targetTab.url)) {
    throw new Error("Extension context is stale. Reload this extension from chrome://extensions and try again.");
  }

  if (!isLinkedInFeedUrl(targetTab.url)) {
    throw new Error("Open LinkedIn Feed (/feed) in the active tab first.");
  }

  await ensureContentScriptReady(targetTab.id);

  const settings = await getSettings();
  if (!LLM_CONFIG.apiKey?.trim()) {
    throw new Error("Missing in-house API key in background configuration.");
  }

  const scanResult = await chrome.tabs.sendMessage(targetTab.id, {
    type: "LINKEDIN_SCAN_VISIBLE_POSTS"
  });

  const posts = (scanResult?.posts || []).slice(0, settings.maxPostsToProcess);
  if (!posts.length) {
    return { posts: [], generated: [], scanDebug: scanResult?.debug || null };
  }

  const generated = [];
  for (const post of posts) {
    const prompt = buildPrompt({
      post,
      tone: settings.tone,
      maxReplyChars: settings.maxReplyChars
    });

    const draft = await callOpenAICompatibleChat({
      provider: LLM_CONFIG.provider,
      apiKey: LLM_CONFIG.apiKey,
      model: LLM_CONFIG.model,
      baseURL: LLM_CONFIG.baseURL,
      systemPrompt: "You generate concise, high-quality LinkedIn comments.",
      userPrompt: prompt,
      temperature: 0.7
    });

    generated.push({
      postId: post.postId,
      author: post.author,
      postUrl: post.postUrl,
      featuredCommentsCount: post.featuredComments?.length || 0,
      postPreview: post.postText.slice(0, 220),
      draft: draft.slice(0, settings.maxReplyChars)
    });
  }

  return { posts, generated, scanDebug: scanResult?.debug || null };
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PING_RUNTIME") {
    sendResponse({ ok: true, serviceWorker: "alive" });
    return;
  }

  if (message?.type === "GENERATE_FOR_LINKEDIN_VISIBLE") {
    (async () => {
      try {
        const result = await generateForVisibleLinkedInPosts();
        sendResponse({ ok: true, ...result });
      } catch (error) {
        sendResponse({ ok: false, error: error.message || "Unknown error" });
      }
    })();

    return true;
  }

  if (message?.type === "INSERT_DRAFT_ACTIVE") {
    (async () => {
      try {
        const targetTab = await getTargetLinkedInTab();
        if (!targetTab?.id) {
          sendResponse({ ok: false, error: "No active tab found." });
          return;
        }

        if (isInvalidExtensionUrl(targetTab.url)) {
          sendResponse({
            ok: false,
            error: "Extension context is stale. Reload this extension from chrome://extensions and try again."
          });
          return;
        }

        if (!isLinkedInUrl(targetTab.url)) {
          sendResponse({ ok: false, error: "Open a LinkedIn tab first." });
          return;
        }

        await ensureContentScriptReady(targetTab.id);

        const result = await chrome.tabs.sendMessage(targetTab.id, {
          type: "INSERT_DRAFT_IN_FOCUSED_COMPOSER",
          payload: {
            text: message?.payload?.text || ""
          }
        });

        sendResponse(result || { ok: false, error: "Insert failed." });
      } catch (error) {
        sendResponse({ ok: false, error: error.message || "Unknown error" });
      }
    })();

    return true;
  }
});
