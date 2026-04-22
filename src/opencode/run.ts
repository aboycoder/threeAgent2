/**
 * opencode/run.ts — OpenCode Agent 入口
 *
 * 用法:
 *   opencode --provider openai --agent build "create a http server"
 *   opencode --provider anthropic --agent plan "explain the auth module"
 *   opencode --provider openai --subagent "find all TODO comments"
 */

import { config as loadEnv } from "dotenv";
import { OpenCodeAgent, OpenCodeProvider, OpenCodeAgentType } from "./agent.js";

loadEnv();

function parseArgs(): {
  provider: OpenCodeProvider;
  agent: OpenCodeAgentType;
  subagent: boolean;
  task: string;
} {
  const argv = process.argv.slice(2);
  let provider: OpenCodeProvider = "openai";
  let agent: OpenCodeAgentType = "build";
  let subagent = false;
  const taskParts: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--provider" && argv[i + 1]) {
      provider = argv[++i] as OpenCodeProvider;
    } else if (arg === "--agent" && argv[i + 1]) {
      agent = argv[++i] as OpenCodeAgentType;
    } else if (arg === "--subagent" || arg === "-s") {
      subagent = true;
    } else {
      taskParts.push(arg);
    }
  }

  return { provider, agent, subagent, task: taskParts.join(" ") };
}

async function main() {
  const { provider, agent, subagent, task } = parseArgs();

  if (!task) {
    console.error("Usage: opencode [--provider openai|anthropic] [--agent build|plan] [--subagent] <task>");
    console.error("\nExamples:");
    console.error('  opencode --provider openai --agent build "create a express server"');
    console.error('  opencode --provider anthropic --agent plan "explain the project structure"');
    console.error('  opencode --provider openai --subagent "find all TODO comments in the codebase"');
    process.exit(1);
  }

  let apiKey: string;
  if (provider === "openai") {
    apiKey = process.env.OPENAI_API_KEY || "";
  } else {
    apiKey = process.env.ANTHROPIC_API_KEY || "";
  }

  if (!apiKey) {
    console.error(`❌ API key for ${provider} not set`);
    process.exit(1);
  }

  const ocAgent = new OpenCodeAgent(provider, apiKey, {
    workingDir: process.cwd(),
    env: {},
    sessionId: crypto.randomUUID(),
  }, agent);

  let result;
  if (subagent) {
    result = await ocAgent.runSubagent(task);
  } else {
    result = await ocAgent.run(task);
  }

  console.log("\n" + "=".repeat(60));
  console.log(`Provider: ${provider} | Agent: ${agent} | Turns: ${result.turns} | Duration: ${(result.durationMs / 1000).toFixed(1)}s`);
  console.log("=".repeat(60));

  process.exit(result.success ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
