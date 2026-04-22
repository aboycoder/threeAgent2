/**
 * core/types.ts — 共享类型定义
 */

export interface Tool {
  name: string;
  description: string;
  parameters: ToolParam[];
  execute: (args: Record<string, any>, ctx: AgentContext) => Promise<ToolResult>;
}

export interface ToolParam {
  name: string;
  type: string;
  description: string;
  required?: boolean;
}

export interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface AgentContext {
  workingDir: string;
  env: Record<string, string>;
  sessionId: string;
}

export interface AgentConfig {
  name: string;
  model: string;
  systemPrompt: string;
  tools: Tool[];
  maxTurns: number;
  temperature?: number;
  maxTokens?: number;
}

export interface AgentResult {
  success: boolean;
  output: string;
  turns: number;
  toolCalls: ToolCallRecord[];
  error?: string;
  durationMs: number;
}

export interface ToolCallRecord {
  tool: string;
  args: Record<string, any>;
  result: string;
  success: boolean;
}

export interface AgentsMdConfig {
  projectDescription?: string;
  techStack?: string[];
  buildCommand?: string;
  testCommand?: string;
  codingStyle?: string[];
  forbiddenActions?: string[];
  additionalInstructions?: string;
}
