import { ChatOpenRouter } from "@langchain/openrouter";

const llm = new ChatOpenRouter({
  model: "openrouter/free",
  temperature: 0,
  maxTokens: 1024,
  // other params...
});

export {llm}