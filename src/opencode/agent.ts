/**
 * opencode/agent.ts — OpenCode 风格的 Agent
 *
 * 特点（参考 anomalyco/opencode）:
 * 1. 内置 Agent 类型 —— build (全权限) / plan (只读)
 * 2. Subagent 模式 —— @general 触发子任务代理
 * 3. 可切换 Agent —— Tab 键切换 build/plan
 * 4. 轻量设计 —— Go + TUI，这里用 TS 复现核心逻辑
 */

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import type { AgentConfig, AgentContext, AgentResult, Message, ToolCallRecord, ToolResult } from "../core/types.js";
import { allTools, toolToOpenAIFormat, toolToAnthropicFormat } from "../shared/tools.js";
import { findAgentsMd, parseAgentsMd, agentsMdToSystemPrompt } from "../shared/agents-md.js";

export type OpenCodeAgentType = "build" | "plan";
export type OpenCodeProvider = "openai" | "anthropic" | "openrouter";

const BUILD_SYSTEM_PROMPT = `You are an OpenCode Build agent with full access to read, write, and execute.
- Read before write
- Test after changes
- Be concise and effective`;

const PLAN_SYSTEM_PROMPT = `You are an OpenCode Plan agent — READ-ONLY mode.
- You can read files and list directories
- You can run non-destructive commands (git status, grep, find, etc.)
- Do NOT write or modify any files
- Provide analysis, suggestions, and plans only`;

const GENERAL_SUBAGENT_PROMPT = `You are a general-purpose subagent. You handle complex searches and multi-step analysis tasks.
Break complex problems into steps and work through them systematically.`;

export class OpenCodeAgent {
  private context: AgentContext;
  private agentType: OpenCodeAgentType;
  private provider: OpenCodeProvider;
  private model: string;
  private openaiClient?: OpenAI;
  private anthropicClient?: Anthropic;

  constructor(
    provider: OpenCodeProvider,
    apiKey: string,
    context: AgentContext,
    agentType: OpenCodeAgentType = "build",
    config?: Partial<AgentConfig>,
  ) {
    this.context = context;
    this.agentType = agentType;
    this.provider = provider;
    this.model = config?.model || this.getDefaultModel();

    if (provider === "openai") {
      this.openaiClient = new OpenAI({ apiKey });
    } else if (provider === "anthropic") {
      this.anthropicClient = new Anthropic({ apiKey });
    }
  }

  private getDefaultModel(): string {
    const defaults: Record<OpenCodeProvider, string> = {
      openai: "gpt-4o",
      anthropic: "claude-sonnet-4-20250514",
      openrouter: "anthropic/claude-sonnet-4",
    };
    return defaults[this.provider];
  }

  private getTools() {
    if (this.agentType === "plan") {
      return allTools.filter(t => ["read_file", "list_files", "exec_command"].includes(t.name));
    }
    return allTools;
  }

  private getSystemPrompt(): string {
    let base = this.agentType === "build" ? BUILD_SYSTEM_PROMPT : PLAN_SYSTEM_PROMPT;

    const agentsMdPath = findAgentsMd(this.context.workingDir);
    if (agentsMdPath) {
      base += "\n\n" + agentsMdToSystemPrompt(parseAgentsMd(agentsMdPath));
    }
    return base;
  }

  /** 切换 Agent 类型 */
  switchAgent(type: OpenCodeAgentType) {
    this.agentType = type;
    console.log(`\n🔄 [OpenCode] Switched to ${type} agent\n`);
  }

  /** 运行 @general 子代理 */
  async runSubagent(task: string): Promise<AgentResult> {
    const prevType = this.agentType;
    this.agentType = "plan";
    const result = await this.runWithPrompt(GENERAL_SUBAGENT_PROMPT, task);
    this.agentType = prevType;
    return result;
  }

  async run(task: string): Promise<AgentResult> {
    return this.runWithPrompt(this.getSystemPrompt(), task);
  }

  private async runWithPrompt(systemPrompt: string, task: string): Promise<AgentResult> {
    const startTime = Date.now();
    const tools = this.getTools();
    const toolCallRecords: ToolCallRecord[] = [];
    let turns = 0;
    const maxTurns = 20;

    console.log(`\n🟠 [OpenCode:${this.agentType}:${this.provider}] Task: ${task}\n`);

    if (this.provider === "openai") {
      return this.runOpenAI(systemPrompt, task, tools, toolCallRecords, startTime, maxTurns);
    } else {
      return this.runAnthropic(systemPrompt, task, tools, toolCallRecords, startTime, maxTurns);
    }
  }

  private async runOpenAI(
    systemPrompt: string,
    task: string,
    tools: typeof allTools,
    records: ToolCallRecord[],
    startTime: number,
    maxTurns: number,
  ): Promise<AgentResult> {
    if (!this.openaiClient) throw new Error("OpenAI client not initialized");

    const messages: any[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: task },
    ];
    let turns = 0;

    while (turns < maxTurns) {
      turns++;
      const resp = await this.openaiClient.chat.completions.create({
        model: this.model,
        messages,
        tools: tools.map(toolToOpenAIFormat),
        temperature: 0,
        max_tokens: 8192,
      });

      const msg = resp.choices[0].message;
      messages.push(msg as any);

      if (!msg.tool_calls?.length) {
        console.log(`\n✅ [OpenCode] Completed in ${turns} turns`);
        return {
          success: true,
          output: msg.content || "",
          turns,
          toolCalls: records,
          durationMs: Date.now() - startTime,
        };
      }

      for (const tc of msg.tool_calls) {
        const args = JSON.parse(tc.function.arguments);
        const tool = tools.find(t => t.name === tc.function.name);
        console.log(`  🔧 [${turns}] ${tc.function.name}(${JSON.stringify(args).slice(0, 100)})`);

        let result: ToolResult;
        if (!tool) {
          result = { success: false, output: "", error: `Unknown tool: ${tc.function.name}` };
        } else {
          try { result = await tool.execute(args, this.context); }
          catch (e: any) { result = { success: false, output: "", error: e.message }; }
        }

        records.push({ tool: tc.function.name, args, result: result.output.slice(0, 500), success: result.success });
        messages.push({ role: "tool", tool_call_id: tc.id, content: result.success ? result.output : `Error: ${result.error}` });
        console.log(`    ${result.success ? "✓" : "✗"}`);
      }
    }

    return { success: false, output: `Max turns reached`, turns, toolCalls: records, durationMs: Date.now() - startTime };
  }

  private async runAnthropic(
    systemPrompt: string,
    task: string,
    tools: typeof allTools,
    records: ToolCallRecord[],
    startTime: number,
    maxTurns: number,
  ): Promise<AgentResult> {
    if (!this.anthropicClient) throw new Error("Anthropic client not initialized");

    const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];
    let turns = 0;

    while (turns < maxTurns) {
      turns++;
      const resp = await this.anthropicClient.messages.create({
        model: this.model,
        system: systemPrompt,
        messages,
        tools: tools.map(toolToAnthropicFormat),
        max_tokens: 16384,
      });

      const assistantContent: Anthropic.ContentBlockParam[] = [];
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      let textOutput = "";

      for (const block of resp.content) {
        if (block.type === "text") {
          assistantContent.push({ type: "text", text: block.text });
          textOutput += block.text;
        } else if (block.type === "tool_use") {
          assistantContent.push(block);
          const tool = tools.find(t => t.name === block.name);
          const args = block.input as Record<string, any>;
          console.log(`  🔧 [${turns}] ${block.name}(${JSON.stringify(args).slice(0, 100)})`);

          let result: ToolResult;
          if (!tool) {
            result = { success: false, output: "", error: `Unknown tool: ${block.name}` };
          } else {
            try { result = await tool.execute(args, this.context); }
            catch (e: any) { result = { success: false, output: "", error: e.message }; }
          }

          records.push({ tool: block.name, args, result: result.output.slice(0, 500), success: result.success });
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result.success ? result.output : `Error: ${result.error}`,
          });
          console.log(`    ${result.success ? "✓" : "✗"}`);
        }
      }

      messages.push({ role: "assistant", content: assistantContent });

      if (toolResults.length === 0) {
        console.log(`\n✅ [OpenCode] Completed in ${turns} turns`);
        return {
          success: true,
          output: textOutput,
          turns,
          toolCalls: records,
          durationMs: Date.now() - startTime,
        };
      }

      messages.push({ role: "user", content: toolResults });
    }

    return { success: false, output: `Max turns reached`, turns, toolCalls: records, durationMs: Date.now() - startTime };
  }
}
