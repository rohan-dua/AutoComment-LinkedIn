const OPENAI_COMPATIBLE_PROVIDERS = {
  openai: {
    baseURL: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini"
  },
  groq: {
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile"
  }
};

const normalizeBaseUrl = (baseURL) => {
  return (baseURL || "").trim().replace(/\/+$/, "");
};

const resolveProviderConfig = ({ provider, apiKey, model, baseURL }) => {
  const normalizedProvider = (provider || "openai").toLowerCase();
  const preset = OPENAI_COMPATIBLE_PROVIDERS[normalizedProvider];

  if (!apiKey?.trim()) {
    throw new Error("Missing in-house API key in LLM configuration.");
  }

  if (!preset && !baseURL?.trim()) {
    throw new Error(
      `Unknown provider \"${provider}\". Add a baseURL for custom OpenAI-compatible providers.`
    );
  }

  const resolvedBaseURL = normalizeBaseUrl(baseURL || preset?.baseURL);
  const resolvedModel = (model || preset?.defaultModel || "").trim();

  if (!resolvedBaseURL) {
    throw new Error("Missing baseURL in LLM configuration.");
  }

  if (!resolvedModel) {
    throw new Error("Missing model in LLM configuration.");
  }

  return {
    provider: normalizedProvider,
    apiKey: apiKey.trim(),
    model: resolvedModel,
    endpoint: `${resolvedBaseURL}/chat/completions`
  };
};

export const callOpenAICompatibleChat = async ({
  provider,
  apiKey,
  model,
  baseURL,
  systemPrompt,
  userPrompt,
  temperature = 0.7
}) => {
  const config = resolveProviderConfig({ provider, apiKey, model, baseURL });

  const response = await fetch(config.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      temperature,
      messages: [
        {
          role: "system",
          content: systemPrompt
        },
        {
          role: "user",
          content: userPrompt
        }
      ]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `LLM request failed for provider \"${config.provider}\" (${response.status}): ${errorText}`
    );
  }

  const json = await response.json();
  const text = json?.choices?.[0]?.message?.content?.trim();

  if (!text) {
    throw new Error(`LLM response for provider \"${config.provider}\" did not include text.`);
  }

  return text;
};
