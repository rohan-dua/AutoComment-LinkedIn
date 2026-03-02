const POST_SELECTORS = [
  "div.feed-shared-update-v2",
  "div.occludable-update",
  "article[data-id]",
  "div[data-urn^='urn:li:activity:']",
  "article[data-urn^='urn:li:activity:']",
  "div[data-id][data-urn]",
  "div[data-id*='urn:li:activity:']",
  "div[data-chameleon-result-urn*='urn:li:activity:']",
  "article[data-chameleon-result-urn*='urn:li:activity:']",
  "main article",
  "main div.feed-shared-update-v2"
];

const AUTHOR_SELECTORS = [
  "span.update-components-actor__name",
  "span.feed-shared-actor__name",
  "a.update-components-actor__meta-link"
];

const COMMENT_SELECTORS = [
  "article.comments-comment-item",
  "div.comments-comment-item",
  "li.comments-comment-item",
  "div.social-details-social-activity__comment-item"
];

const NON_POST_TEXT_PATTERNS = [
  "Profile viewers",
  "Post impressions",
  "Your Premium features",
  "Grow your business faster",
  "Advertise on LinkedIn",
  "Saved items",
  "Newsletters",
  "Events",
  "My pages"
];

const MAX_POSTS = 8;
const MAX_FEATURED_COMMENTS = 3;

const debugLog = (...args) => {
  console.log("[AICommentGenerator][content]", ...args);
};

const normalizeText = (value) => {
  return (value || "").replace(/\s+/g, " ").trim();
};

const simpleHash = (value) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
};

const extractActivityUrn = (value) => {
  const text = String(value || "");
  const match = text.match(/urn:li:activity:\d+/);
  return match ? match[0] : "";
};

const getPostUrlFromNode = (postNode) => {
  const linkNode = postNode.querySelector(
    "a[href*='/feed/update/urn:li:activity:'], a[href*='/posts/'], a[href*='/activity-']"
  );

  if (linkNode?.getAttribute("href")) {
    try {
      const url = new URL(linkNode.getAttribute("href"), window.location.origin);
      url.search = "";
      url.hash = "";
      return url.toString();
    } catch {
      // ignore and fallback to URN strategy
    }
  }

  const urn =
    extractActivityUrn(postNode.getAttribute("data-urn")) ||
    extractActivityUrn(postNode.getAttribute("data-id")) ||
    extractActivityUrn(postNode.getAttribute("data-chameleon-result-urn"));

  if (urn) {
    return `https://www.linkedin.com/feed/update/${urn}/`;
  }

  return "";
};

const getFeedCommentaryText = (container) => {
  const commentaryNodes = container.querySelectorAll("p[data-view-name='feed-commentary']");
  if (!commentaryNodes.length) {
    return "";
  }

  const chunks = [];
  const seen = new Set();

  for (const node of commentaryNodes) {
    const text = normalizeText(node.textContent);
    if (!text || seen.has(text)) {
      continue;
    }

    seen.add(text);
    chunks.push(text);
  }

  return normalizeText(chunks.join(" "));
};

const getFirstMatchingText = (container, selectors) => {
  for (const selector of selectors) {
    const node = container.querySelector(selector);
    const text = normalizeText(node?.textContent);
    if (text) {
      return text;
    }
  }

  return "";
};

const getPrimaryAuthorHref = (node) => {
  const actorAnchor =
    node.querySelector("a[data-view-name='feed-actor-image']") ||
    node.querySelector("a[data-view-name='feed-actor-name']") ||
    node.querySelector("a[href*='/in/'], a[href*='/company/'], a[href*='/school/']");

  return actorAnchor?.getAttribute("href") || "";
};

const hasIndividualPrimaryAuthor = (node) => {
  const href = getPrimaryAuthorHref(node);
  return href.includes("/in/");
};

const hasOrganizationPrimaryAuthor = (node) => {
  const href = getPrimaryAuthorHref(node);
  return href.includes("/company/") || href.includes("/school/");
};

const isElementVisibleInViewport = (element) => {
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
    return false;
  }

  const rects = Array.from(element.getClientRects());
  if (!rects.length) {
    return false;
  }

  return rects.some((rect) => {
    const hasSize = rect.width > 0 && rect.height > 0;
    if (!hasSize) {
      return false;
    }

    const inVerticalView = rect.bottom >= 0 && rect.top <= window.innerHeight;
    const inHorizontalView = rect.right >= 0 && rect.left <= window.innerWidth;
    return inVerticalView && inHorizontalView;
  });
};

const findPostContainerFromEngagementControl = (node) => {
  return (
    node.closest("div.feed-shared-update-v2") ||
    node.closest("div.occludable-update") ||
    node.closest("li[data-id]") ||
    node.closest("li[data-urn]") ||
    node.closest("article") ||
    node.closest("div[data-urn]") ||
    node.closest("div[data-id]")
  );
};

const getFeedRoot = () => {
  const candidates = Array.from(
    document.querySelectorAll("main[role='main'], main.scaffold-layout__main, main")
  );

  if (!candidates.length) {
    return document;
  }

  let best = candidates[0];
  let bestScore = 0;

  for (const candidate of candidates) {
    const score = candidate.querySelectorAll("article, li, section, div").length;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best || document;
};

const collectPostContainersFromPostLinks = (seen, nodes) => {
  const root = getFeedRoot();
  const postLinks = document.querySelectorAll(
    "a[href*='/feed/update/urn:li:activity:'], a[href*='/posts/'], a[href*='/activity-']"
  );

  for (const link of postLinks) {
    if (!root.contains(link)) {
      continue;
    }

    const container =
      link.closest("div.feed-shared-update-v2") ||
      link.closest("div.occludable-update") ||
      link.closest("li[data-id]") ||
      link.closest("li[data-urn]") ||
      link.closest("article") ||
      link.closest("div[data-urn]") ||
      link.closest("div[data-id]");

    if (container && !seen.has(container)) {
      seen.add(container);
      nodes.push(container);
    }
  }
};

const collectPostContainersFromFeedCommentary = (seen, nodes, root) => {
  const commentaryNodes = root.querySelectorAll("p[data-view-name='feed-commentary']");

  for (const commentaryNode of commentaryNodes) {
    const text = normalizeText(commentaryNode.textContent);
    if (text.length < 20 || !isElementVisibleInViewport(commentaryNode)) {
      continue;
    }

    const container =
      commentaryNode.closest("div.feed-shared-update-v2") ||
      commentaryNode.closest("div.occludable-update") ||
      commentaryNode.closest("article") ||
      commentaryNode.closest("li") ||
      commentaryNode.closest("div[componentkey]") ||
      commentaryNode.closest("div");

    if (!container || seen.has(container) || !isElementVisibleInViewport(container)) {
      continue;
    }

    seen.add(container);
    nodes.push(container);

    if (nodes.length >= MAX_POSTS * 20) {
      break;
    }
  }
};

const collectExplicitFeedCards = (seen, nodes, root) => {
  const actorAnchors = root.querySelectorAll("a[data-view-name='feed-actor-image'], a[data-view-name='feed-actor-name']");

  for (const anchor of actorAnchors) {
    const href = anchor.getAttribute("href") || "";
    const isActorLink = href.includes("/in/");
    if (!isActorLink) {
      continue;
    }

    const container =
      anchor.closest("div.feed-shared-update-v2") ||
      anchor.closest("div.occludable-update") ||
      anchor.closest("article") ||
      anchor.closest("li") ||
      anchor.closest("div[componentkey]") ||
      anchor.closest("div");

    if (!container || seen.has(container) || !isElementVisibleInViewport(container)) {
      continue;
    }

    const text = normalizeText(container.textContent);
    if (text.length < 80 || text.length > 7000) {
      continue;
    }

    seen.add(container);
    nodes.push(container);

    if (nodes.length >= MAX_POSTS * 20) {
      break;
    }
  }
};

const isNonPostModule = (node) => {
  const text = normalizeText(node.textContent);
  if (!text) {
    return true;
  }

  return NON_POST_TEXT_PATTERNS.some((pattern) => text.includes(pattern));
};

const collectVisibleFeedBlocks = (seen, nodes, root) => {
  const genericBlocks = root.querySelectorAll("article, li, section, div");

  for (const node of genericBlocks) {
    if (seen.has(node) || !isElementVisibleInViewport(node)) {
      continue;
    }

    const text = normalizeText(node.textContent);
    if (text.length < 120 || text.length > 6000) {
      continue;
    }

    const hasEngagementControls = Boolean(
      node.querySelector(
        "button[aria-label*='Like'], button[aria-label*='like'], button[aria-label*='Comment'], button[aria-label*='comment'], button[aria-label*='Repost'], button[aria-label*='repost']"
      )
    );

    const hasPostPermalink = Boolean(
      node.querySelector("a[href*='/feed/update/urn:li:activity:'], a[href*='/posts/'], a[href*='/activity-']")
    );

    const hasAuthorSignal = Boolean(node.querySelector(AUTHOR_SELECTORS.join(", ")));

    if (!hasEngagementControls && !hasPostPermalink && !hasAuthorSignal) {
      continue;
    }

    seen.add(node);
    nodes.push(node);

    if (nodes.length >= MAX_POSTS * 12) {
      break;
    }
  }
};

const collectLastResortVisibleCandidates = (seen, nodes, root) => {
  const blocks = root.querySelectorAll("article, li, section, div");

  for (const node of blocks) {
    if (seen.has(node) || !isElementVisibleInViewport(node)) {
      continue;
    }

    const text = normalizeText(node.textContent);
    if (text.length < 200 || text.length > 7000) {
      continue;
    }

    const hasProfileOrCompanyLink = Boolean(
      node.querySelector("a[href*='/in/'], a[href*='/company/'], a[href*='/school/']")
    );
    const hasInteractiveSignal = Boolean(node.querySelector("button, [role='button']"));

    if (!hasProfileOrCompanyLink && !hasInteractiveSignal) {
      continue;
    }

    seen.add(node);
    nodes.push(node);

    if (nodes.length >= MAX_POSTS * 20) {
      break;
    }
  }
};

const getCandidatePostNodes = () => {
  const nodes = [];
  const seen = new Set();
  const root = getFeedRoot();

  collectPostContainersFromFeedCommentary(seen, nodes, root);
  collectExplicitFeedCards(seen, nodes, root);

  for (const selector of POST_SELECTORS) {
    const matches = root.querySelectorAll(selector);
    for (const node of matches) {
      if (!seen.has(node)) {
        seen.add(node);
        nodes.push(node);
      }
    }
  }

  const engagementControls = root.querySelectorAll(
    "button[aria-label*='Comment'], button[aria-label*='comment'], button[aria-label*='Reply'], button[aria-label*='reply']"
  );

  for (const control of engagementControls) {
    const container = findPostContainerFromEngagementControl(control);
    if (container && !seen.has(container)) {
      seen.add(container);
      nodes.push(container);
    }
  }

  collectPostContainersFromPostLinks(seen, nodes);
  collectVisibleFeedBlocks(seen, nodes, root);

  if (!nodes.length && root !== document) {
    collectLastResortVisibleCandidates(seen, nodes, document);
  }

  if (!nodes.length) {
    collectLastResortVisibleCandidates(seen, nodes, root);
  }

  return nodes;
};

const extractFeaturedComments = (postNode) => {
  const comments = [];
  const seen = new Set();

  for (const selector of COMMENT_SELECTORS) {
    const commentNodes = postNode.querySelectorAll(selector);
    for (const commentNode of commentNodes) {
      const text = normalizeText(commentNode.textContent);
      if (text.length < 20 || seen.has(text)) {
        continue;
      }

      seen.add(text);
      comments.push(text);

      if (comments.length >= MAX_FEATURED_COMMENTS) {
        return comments;
      }
    }
  }

  return comments;
};

const collectVisiblePostsFromNodes = (postNodes) => {
  const visiblePosts = [];
  const fallbackPosts = [];
  let skippedOrganizationPosts = 0;
  let skippedWithoutCommentary = 0;

  for (const [index, node] of postNodes.entries()) {
    if (isNonPostModule(node)) {
      continue;
    }

    if (!hasIndividualPrimaryAuthor(node) || hasOrganizationPrimaryAuthor(node)) {
      skippedOrganizationPosts += 1;
      continue;
    }

    const commentaryText = getFeedCommentaryText(node);
    if (!commentaryText) {
      skippedWithoutCommentary += 1;
      continue;
    }

    const postText = commentaryText;
    if (postText.length < 20) {
      continue;
    }

    const postId = getPostId(node, index);
    const postUrl = getPostUrlFromNode(node);
    const author = getFirstMatchingText(node, AUTHOR_SELECTORS);
    const featuredComments = extractFeaturedComments(node);
    const postData = {
      postId,
      postUrl,
      platform: "linkedin",
      author,
      postText: postText.slice(0, 2000),
      usesFeedCommentary: Boolean(commentaryText),
      featuredComments
    };

    if (isElementVisibleInViewport(node)) {
      visiblePosts.push(postData);
    } else {
      fallbackPosts.push(postData);
    }

    if (visiblePosts.length >= MAX_POSTS) {
      break;
    }
  }

  return { visiblePosts, fallbackPosts, skippedOrganizationPosts, skippedWithoutCommentary };
};

const getPostId = (postNode, index) => {
  const existing = postNode.getAttribute("data-ai-comment-post-id");
  if (existing) {
    return existing;
  }

  const postUrl = getPostUrlFromNode(postNode);
  const urn =
    extractActivityUrn(postNode.getAttribute("data-urn")) ||
    extractActivityUrn(postNode.getAttribute("data-id")) ||
    extractActivityUrn(postNode.getAttribute("data-chameleon-result-urn"));

  const id = urn
    ? `linkedin-${urn}`
    : postUrl
      ? `linkedin-url-${simpleHash(postUrl)}`
      : `linkedin-visible-${index}`;

  postNode.setAttribute("data-ai-comment-post-id", id);
  return id;
};

const scanVisibleLinkedInPosts = () => {
  if (!window.location.hostname.includes("linkedin.com")) {
    return {
      posts: [],
      debug: {
        reason: "not-linkedin-host",
        href: window.location.href
      }
    };
  }

  if (!window.location.pathname.includes("/feed")) {
    return {
      posts: [],
      debug: {
        reason: "not-feed-page",
        href: window.location.href
      }
    };
  }

  const postNodes = getCandidatePostNodes();
  const { visiblePosts, fallbackPosts, skippedOrganizationPosts, skippedWithoutCommentary } =
    collectVisiblePostsFromNodes(postNodes);
  const selectedPosts = visiblePosts.slice(0, MAX_POSTS);

  const debug = {
    href: window.location.href,
    candidateNodeCount: postNodes.length,
    visibleCount: visiblePosts.length,
    fallbackCount: fallbackPosts.length,
    skippedOrganizationPosts,
    skippedWithoutCommentary,
    returnedCount: selectedPosts.length,
    postsWithFeedCommentary: selectedPosts.filter((post) => post.usesFeedCommentary).length,
    sampleAuthors: selectedPosts.slice(0, 3).map((post) => post.author || ""),
    samplePostUrls: selectedPosts.slice(0, 3).map((post) => post.postUrl || "")
  };

  debugLog("scanVisibleLinkedInPosts", debug);
  return { posts: selectedPosts, debug };
};

const insertTextAtActiveComposer = (text) => {
  const activeElement = document.activeElement;
  if (!activeElement) {
    return { ok: false, reason: "No active element found." };
  }

  const isTextArea = activeElement instanceof HTMLTextAreaElement;
  const isInput = activeElement instanceof HTMLInputElement;
  const isContentEditable = activeElement instanceof HTMLElement && activeElement.isContentEditable;

  if (!isTextArea && !isInput && !isContentEditable) {
    return {
      ok: false,
      reason: "Focus the LinkedIn comment box first, then try inserting again."
    };
  }

  if (isTextArea || isInput) {
    activeElement.focus();
    activeElement.value = text;
    activeElement.dispatchEvent(new Event("input", { bubbles: true }));
    return { ok: true };
  }

  activeElement.focus();
  document.execCommand("selectAll", false);
  document.execCommand("insertText", false, text);
  activeElement.dispatchEvent(new Event("input", { bubbles: true }));
  return { ok: true };
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "PING_FROM_BACKGROUND") {
    sendResponse({ ok: true, href: window.location.href });
    return;
  }

  if (message?.type === "LINKEDIN_SCAN_VISIBLE_POSTS") {
    const result = scanVisibleLinkedInPosts();
    sendResponse({ ok: true, posts: result.posts, count: result.posts.length, debug: result.debug });
    return;
  }

  if (message?.type === "INSERT_DRAFT_IN_FOCUSED_COMPOSER") {
    const text = normalizeText(message?.payload?.text);
    if (!text) {
      sendResponse({ ok: false, reason: "No text provided." });
      return;
    }

    const result = insertTextAtActiveComposer(text);
    sendResponse(result);
  }
});

console.log("AI Comment Generator content script loaded for", window.location.hostname);
