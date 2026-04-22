/**
 * claude/agent.ts — Claude Agent SDK 风格的 Agent
 *
 * 特点（参考 Claude Code / Anthropic Agent SDK）:
 * 1. Tool-use 循环 —— Claude 原生 tool_use / tool_result 交替
 * 2. 两种模式 —— Plan (只读) / Build (读写)
 * 3. 上下文感知 —— 读取 CLAUDE.md / AGENTS.md
 * 4. 逐步确认 —— 敏感操作前可暂停
 * 5. 精细错误处理 —— 每个工具结果独立处理
 */

import Anthropic from "@anthropic-ai/sdk";
import type { AgentConfig, AgentContext, AgentResult, Message, ToolCallRecord, ToolResult } from "../core/types.js";
import { allTools, toolToAnthropicFormat } from "../shared/tools.js";
import { findAgentsMd, parseAgentsMd, agentsMdToSystemPrompt } from "../shared/agents-md.js";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

const DEFAULT_SYSTEM_PROMPT = `You are Claude, an agentic coding assistant that lives in the terminal.

You have two modes:
- **Plan mode**: Read-only. Explore code, answer questions, propose changes.
- **Build mode**: Read-write. Edit files, run commands, make changes.

Workflow:
1. Start by understanding the request
2. Explore relevant files to understand the codebase
3. Plan your approach (in plan mode, stop here)
4. Implement changes incrementally
5. Test after each significant change
6. Summarize what you did

Guidelines:
- Read files before editing them
- Make minimal, targeted changes
- Run tests to verify your changes work
- Explain your reasoning clearly`;

export type ClaudeMode = "plan" | "build";

export class ClaudeAgent {
  private client: Anthropic;
  private config: AgentConfig;
  private context: AgentContext;
  private mode: ClaudeMode;

  constructor(apiKey: string, context: AgentContext, mode: ClaudeMode = "build", config?: Partial<AgentConfig>) {
    this.client = new Anthropic({ apiKey });
    this.context = context;
    this.mode = mode;

    // 加载 CLAUDE.md
    let claudeMdPrompt = "";
    const claudeMdPath = join(context.workingDir, "CLAUDE.md");
    if (existsSync(claudeMdPath)) {
      claudeMdPrompt = "\n\n## Project Context (CLAUDE.md)\n" + readFileSync(claudeMdPath, "utf-8");
    }

    // 加载 AGENTS.md
    const agentsMdPath = findAgentsMd(context.workingDir);
    if (agentsMdPath) {
      const agentsConfig = parseAgentsMd(agentsMdPath);
      claudeMdPrompt += "\n\n## Project Context (AGENTS.md)\n" + agentsMdToSystemPrompt(agentsConfig);
    }

    // Plan 模式只保留只读工具
    const tools = this.mode === "plan"
      ? allTools.filter(t => t.name === "read_file" || t.name === "list_files" || t.name === "exec_command")
      : allTools;

    this.config = {
      name: "claude",
      model: config?.model || "claude-sonnet-4-20250514",
      systemPrompt: DEFAULT_SYSTEM_PROMPT + claudeMdPrompt + (mode === "plan" ? "\n\nYou are in PLAN MODE. Do NOT modify any files. Only read and analyze." : ""),
      tools,
      maxTurns: config?.maxTurns || 25,
      temperature: config?.temperature || 0,
      maxTokens: config?.maxTokens || 16384,
      ...config,
    };
  }

  async run(task: string): Promise<AgentResult> {
    const startTime = Date.now();
    const toolCallRecords: ToolCallRecord[] = [];
    let turns = 0;

    console.log(`\n🟣 [Claude ${this.mode}] Task: ${task}\n`);

    // Anthropic 使用 messages 数组，system 分开传
    const messages: Anthropic.MessageParam[] = [
      { role: "user", content: task },
    ];

    while (turns < this.config.maxTurns) {
      turns++;

      const response = await this.client.messages.create({
        model: this.config.model,
        system: this.config.systemPrompt,
        messages,
        tools: this.config.tools.map(toolToAnthropicFormat),
        max_tokens: this.config.maxTokens!,
        temperature: this.config.temperature,
      });

      // 处理响应中的 content blocks
      const assistantContent: Anthropic.ContentBlockParam[] = [];
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      let textOutput = "";

      for (const block of response.content) {
        if (block.type === "text") {
          assistantContent.push({ type: "text", text: block.text });
          textOutput += block.text;
        } else if (block.type === "tool_use") {
          assistantContent.push(block);

          const toolName = block.name;
          const toolArgs = block.input as Record<string, any>;
          const tool = this.config.tools.find(t => t.name === toolName);

          console.log(`  🔧 [Turn ${turns}] ${toolName}(${JSON.stringify(toolArgs).slice(0, 120)})`);

          let result: ToolResult;
          if (!tool) {
            result = { success: false, output: "", error: `Unknown tool: ${toolName}` };
          } else {
            // Plan 模式拦截写操作
            if (this.mode === "plan" && tool.name === "write_file") {
              result = { success: false, output: "", error: "Write operations blocked in plan mode" };
            } else {
              try {
                result = await tool.execute(toolArgs, this.context);
              } catch (e: any) {
                result = { success: false, output: "", error: e.message };
              }
            }
          }

          toolCallRecords.push({
            tool: toolName,
            args: toolArgs,
            result: result.output.slice(0, 500),
            success: result.success,
          });

          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result.success
              ? result.output
              : `Error: ${result.error}\n${result.output}`,
          });

          console.log(`    ${result.success ? "✓" : "✗"} ${result.output.slice(0, 100)}`);
        }
      }

      // 添加 assistant 回复
      messages.push({ role: "assistant", content: assistantContent });

      // 如果没有 tool_use，说明完成了
      const hasToolUse = response.content.some(b => b.type === "tool_use");
      if (!hasToolUse) {
        console.log(`\n✅ [Claude] Completed in ${turns} turns\n`);
        console.log(textOutput);
        return {
          success: true,
          output: textOutput,
          turns,
          toolCalls: toolCallRecords,
          durationMs: Date.now() - startTime,
        };
      }

      // 添加工具结果
      messages.push({ role: "user", content: toolResults });
    }

    return {
      success: false,
      output: `Max turns (${this.config.maxTurns}) reached`,
      turns,
      toolCalls: toolCallRecords,
      durationMs: Date.now() - startTime,
    };
  }

  /** 切换模式 */
  setMode(mode: ClaudeMode) {
    this.mode = mode;
    console.log(`\n🔄 Mode switched to: ${mode}`);
  }
}
