/**
 * codex/agent.ts — OpenAI Codex 风格的 Agent
 *
 * 特点（参考 openai/codex）:
 * 1. 沙箱执行 —— 每个任务在隔离环境中运行
 * 2. AGENTS.md 驱动 —— 从仓库读取 AGENTS.md 作为行为指导
 * 3. 循环: 思考 → 工具调用 → 观察结果 → 继续或完成
 * 4. 代码优先 —— 默认目标是生成可运行的代码变更
 * 5. 证据链 —— 每步操作记录日志，可追溯
 */

import OpenAI from "openai";
import { v4 as uuid } from "crypto";
import type { AgentConfig, AgentContext, AgentResult, Message, ToolCall, ToolCallRecord, ToolResult } from "../core/types.js";
import { allTools, toolToOpenAIFormat } from "../shared/tools.js";
import { findAgentsMd, parseAgentsMd, agentsMdToSystemPrompt } from "../shared/agents-md.js";

const DEFAULT_SYSTEM_PROMPT = `You are Codex, a software engineering agent. You work in a sandboxed environment.

Workflow:
1. Understand the task
2. Explore the codebase (read files, list directories)
3. Plan your changes
4. Implement changes (write files)
5. Verify (run build/test commands)
6. Report results with evidence

Rules:
- Always read a file before modifying it
- Run tests after making changes
- Provide clear summaries of what you changed and why
- If a task fails, explain what went wrong and try an alternative approach`;

export class CodexAgent {
  private client: OpenAI;
  private config: AgentConfig;
  private context: AgentContext;

  constructor(apiKey: string, context: AgentContext, config?: Partial<AgentConfig>) {
    this.client = new OpenAI({ apiKey });
    this.context = context;

    // 从 AGENTS.md 加载额外指令
    const agentsMdPath = findAgentsMd(context.workingDir);
    let agentsMdPrompt = "";
    if (agentsMdPath) {
      const agentsConfig = parseAgentsMd(agentsMdPath);
      agentsMdPrompt = "\n\n" + agentsMdToSystemPrompt(agentsConfig);
    }

    this.config = {
      name: "codex",
      model: config?.model || "gpt-4o",
      systemPrompt: DEFAULT_SYSTEM_PROMPT + agentsMdPrompt,
      tools: allTools,
      maxTurns: config?.maxTurns || 20,
      temperature: config?.temperature || 0.1,
      maxTokens: config?.maxTokens || 4096,
      ...config,
    };
  }

  async run(task: string): Promise<AgentResult> {
    const startTime = Date.now();
    const messages: Message[] = [
      { role: "system", content: this.config.systemPrompt },
      { role: "user", content: task },
    ];
    const toolCallRecords: ToolCallRecord[] = [];
    let turns = 0;

    console.log(`\n🟢 [Codex] Task: ${task}\n`);

    while (turns < this.config.maxTurns) {
      turns++;

      // 调用 OpenAI API
      const response = await this.client.chat.completions.create({
        model: this.config.model,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content || "",
          ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
          ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
          ...(m.name ? { name: m.name } : {}),
        })),
        tools: this.config.tools.map(toolToOpenAIFormat),
        temperature: this.config.temperature,
        max_tokens: this.config.maxTokens,
      });

      const choice = response.choices[0];
      const assistantMessage = choice.message;

      // 记录 assistant 消息
      messages.push({
        role: "assistant",
        content: assistantMessage.content || "",
        tool_calls: assistantMessage.tool_calls?.map(tc => ({
          id: tc.id,
          type: "function" as const,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      });

      // 如果没有工具调用，说明 Agent 认为任务完成
      if (!assistantMessage.tool_calls?.length) {
        console.log(`\n✅ [Codex] Completed in ${turns} turns\n`);
        console.log(assistantMessage.content);
        return {
          success: true,
          output: assistantMessage.content || "",
          turns,
          toolCalls: toolCallRecords,
          durationMs: Date.now() - startTime,
        };
      }

      // 处理工具调用
      for (const toolCall of assistantMessage.tool_calls) {
        const toolName = toolCall.function.name;
        const toolArgs = JSON.parse(toolCall.function.arguments);
        const tool = this.config.tools.find(t => t.name === toolName);

        console.log(`  🔧 [Turn ${turns}] ${toolName}(${JSON.stringify(toolArgs).slice(0, 120)})`);

        let result: ToolResult;
        if (!tool) {
          result = { success: false, output: "", error: `Unknown tool: ${toolName}` };
        } else {
          try {
            result = await tool.execute(toolArgs, this.context);
          } catch (e: any) {
            result = { success: false, output: "", error: e.message };
          }
        }

        toolCallRecords.push({
          tool: toolName,
          args: toolArgs,
          result: result.output.slice(0, 500),
          success: result.success,
        });

        // 将工具结果返回给模型
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: result.success
            ? result.output
            : `Error: ${result.error}\n${result.output}`,
        });

        console.log(`    ${result.success ? "✓" : "✗"} ${result.output.slice(0, 100)}`);
      }
    }

    return {
      success: false,
      output: `Max turns (${this.config.maxTurns}) reached`,
      turns,
      toolCalls: toolCallRecords,
      durationMs: Date.now() - startTime,
    };
  }
}
