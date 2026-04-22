/**
 * claude/run.ts — Claude Agent 入口
 */

import { config as loadEnv } from "dotenv";
import { ClaudeAgent, ClaudeMode } from "./agent.js";

loadEnv();

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("❌ ANTHROPIC_API_KEY not set. Export it or add to .env");
    process.exit(1);
  }

  // 解析参数
  const args = process.argv.slice(2);
  let mode: ClaudeMode = "build";
  const taskArgs: string[] = [];

  for (const arg of args) {
    if (arg === "--plan" || arg === "-p") mode = "plan";
    else if (arg === "--build" || arg === "-b") mode = "build";
    else taskArgs.push(arg);
  }

  const task = taskArgs.join(" ");
  if (!task) {
    console.error("Usage: claude [--plan|--build] <task>");
    console.error("  --plan  Read-only mode: explore and analyze only");
    console.error("  --build Read-write mode: make changes (default)");
    console.error("\nExample: claude --plan Explain the auth module");
    process.exit(1);
  }

  const agent = new ClaudeAgent(apiKey, {
    workingDir: process.cwd(),
    env: {},
    sessionId: crypto.randomUUID(),
  }, mode);

  const result = await agent.run(task);

  console.log("\n" + "=".repeat(60));
  console.log(`Mode: ${mode} | Turns: ${result.turns} | Duration: ${(result.durationMs / 1000).toFixed(1)}s | Tools: ${result.toolCalls.length}`);
  console.log("=".repeat(60));

  process.exit(result.success ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
