/**
 * codex/run.ts — Codex Agent 入口
 */

import { config as loadEnv } from "dotenv";
import { resolve } from "path";
import { CodexAgent } from "./agent.js";

loadEnv();

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("❌ OPENAI_API_KEY not set. Export it or add to .env");
    process.exit(1);
  }

  const task = process.argv.slice(2).join(" ");
  if (!task) {
    console.error("Usage: codex <task>");
    console.error("Example: codex Create a hello world Express server");
    process.exit(1);
  }

  const agent = new CodexAgent(apiKey, {
    workingDir: process.cwd(),
    env: {},
    sessionId: crypto.randomUUID(),
  });

  const result = await agent.run(task);

  console.log("\n" + "=".repeat(60));
  console.log(`Turns: ${result.turns} | Duration: ${(result.durationMs / 1000).toFixed(1)}s | Tools: ${result.toolCalls.length}`);
  console.log("=".repeat(60));

  process.exit(result.success ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
