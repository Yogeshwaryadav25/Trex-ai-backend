import { ChatOpenRouter } from "@langchain/openrouter";

// The `openrouter/free` router can select very small models (e.g. 1.7B) that
// cannot reliably emit tool calls. Pin a known-good free model with tool
// support, and allow overriding it without touching code.
const llm = new ChatOpenRouter({
  model: process.env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
  temperature: 0,
  // 1024 tokens truncates generated project files (finish_reason: "length"),
  // which produced empty files and tool loops.
  maxTokens: 8192,
});

export {llm}
