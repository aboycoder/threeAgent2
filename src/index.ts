/**
 * index.ts — 统一入口，一个命令行切换三个 Agent
 *
 * 用法:
 *   npx tsx src/index.ts codex "create a hello world server"
 *   npx tsx src/index.ts claude --plan "explain auth module"
 *   npx tsx src/index.ts opencode --provider anthropic "fix the bug"
 */

import { config as loadEnv } from "dotenv";
import { CodexAgent } from "./codex/agent.js";
import { ClaudeAgent, ClaudeMode } from "./claude/agent.js";
import { OpenCodeAgent, OpenCodeProvider, OpenCodeAgentType } from "./opencode/agent.js";

loadEnv();

function printBanner() {
  console.log(`
╔══════════════════════════════════════════════════╗
║           🔵 threeAgent v1.0.0                  ║
║   OpenAI Codex · Claude Agent · OpenCode        ║
╚══════════════════════════════════════════════════╝
  `);
}

async function main() {
  printBanner();

  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log("Usage: threeAgent <agent> [options] <task>");
    console.log("\nAgents:");
    console.log("  codex       OpenAI Codex style — AGENTS.md driven, sandbox execution");
    console.log("  claude      Claude Agent style — tool-use loop, plan/build modes");
    console.log("  opencode    OpenCode style — multi-provider, switchable build/plan");
    console.log("\nExamples:");
    console.log('  threeAgent codex "create a REST API with Express"');
    console.log('  threeAgent claude --plan "explain the auth module"');
    console.log('  threeAgent claude --build "add JWT authentication"');
    console.log('  threeAgent opencode --provider anthropic "fix bug in parser"');
    console.log('  threeAgent opencode --subagent "find all TODOs"');
    process.exit(0);
  }

  const agentName = argv[0].toLowerCase();
  const taskArgs = argv.slice(1);

  const workingDir = process.cwd();
  const context = { workingDir, env: {}, sessionId: crypto.randomUUID() };

  switch (agentName) {
    case "codex": {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) { console.error("❌ OPENAI_API_KEY required"); process.exit(1); }
      const task = taskArgs.join(" ");
      if (!task) { console.error("Usage: threeAgent codex <task>"); process.exit(1); }
      const agent = new CodexAgent(apiKey, context);
      const result = await agent.run(task);
      console.log(`\n📊 Codex: ${result.turns} turns, ${(result.durationMs/1000).toFixed(1)}s, ${result.toolCalls.length} tool calls`);
      process.exit(result.success ? 0 : 1);
    }

    case "claude": {
      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) { console.error("❌ ANTHROPIC_API_KEY required"); process.exit(1); }
      let mode: ClaudeMode = "build";
      const claudeArgs: string[] = [];
      for (const a of taskArgs) {
        if (a === "--plan" || a === "-p") mode = "plan";
        else if (a === "--build" || a === "-b") mode = "build";
        else claudeArgs.push(a);
      }
      const task = claudeArgs.join(" ");
      if (!task) { console.error("Usage: threeAgent claude [--plan|--build] <task>"); process.exit(1); }
      const agent = new ClaudeAgent(apiKey, context, mode);
      const result = await agent.run(task);
      console.log(`\n📊 Claude (${mode}): ${result.turns} turns, ${(result.durationMs/1000).toFixed(1)}s, ${result.toolCalls.length} tool calls`);
      process.exit(result.success ? 0 : 1);
    }

    case "opencode": {
      let provider: OpenCodeProvider = "openai";
      let agentType: OpenCodeAgentType = "build";
      let subagent = false;
      const ocArgs: string[] = [];
      for (let i = 0; i < taskArgs.length; i++) {
        const a = taskArgs[i];
        if (a === "--provider" && taskArgs[i+1]) { provider = taskArgs[++i] as OpenCodeProvider; }
        else if (a === "--agent" && taskArgs[i+1]) { agentType = taskArgs[++i] as OpenCodeAgentType; }
        else if (a === "--subagent" || a === "-s") { subagent = true; }
        else { ocArgs.push(a); }
      }
      const task = ocArgs.join(" ");
      if (!task) { console.error("Usage: threeAgent opencode [--provider openai|anthropic] [--agent build|plan] [--subagent] <task>"); process.exit(1); }
      const apiKey = provider === "openai" ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
      if (!apiKey) { console.error(`❌ API key for ${provider} required`); process.exit(1); }
      const agent = new OpenCodeAgent(provider, apiKey, context, agentType);
      const result = subagent ? await agent.runSubagent(task) : await agent.run(task);
      console.log(`\n📊 OpenCode (${provider}/${agentType}${subagent ? "/subagent" : ""}): ${result.turns} turns, ${(result.durationMs/1000).toFixed(1)}s, ${result.toolCalls.length} tool calls`);
      process.exit(result.success ? 0 : 1);
    }

    default:
      console.error(`Unknown agent: ${agentName}. Use codex, claude, or opencode.`);
      process.exit(1);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
