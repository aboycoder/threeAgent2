/**
 * shared/tools.ts — 内置工具集：读文件、写文件、执行命令、列出文件
 * 三个 Agent 共用
 */

import { execSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "fs";
import { join, resolve, relative } from "path";
import type { Tool, AgentContext, ToolResult } from "../core/types.js";

// ============ 安全检查 ============

const FORBIDDEN_PATTERNS = [
  /rm\s+-rf\s+\//,
  /mkfs/,
  /dd\s+if=/,
  />\s*\/dev\/sd/,
  /shutdown/,
  /reboot/,
  /curl\s+.*\|\s*bash/,
  /wget\s+.*\|\s*sh/,
];

function isSafeCommand(cmd: string): boolean {
  return !FORBIDDEN_PATTERNS.some(p => p.test(cmd));
}

function ensureInWorkdir(path: string, workdir: string): string {
  const resolved = resolve(workdir, path);
  if (!resolved.startsWith(resolve(workdir))) {
    throw new Error(`Path traversal blocked: ${path}`);
  }
  return resolved;
}

// ============ 工具实现 ============

export const readFileTool: Tool = {
  name: "read_file",
  description: "Read the contents of a file. Use relative path from working directory.",
  parameters: [
    { name: "path", type: "string", description: "Relative file path", required: true },
  ],
  execute: async (args, ctx) => {
    try {
      const fp = ensureInWorkdir(args.path, ctx.workingDir);
      const content = readFileSync(fp, "utf-8");
      const lines = content.split("\n");
      // 限制最多返回 500 行
      const truncated = lines.length > 500;
      const output = truncated
        ? lines.slice(0, 500).join("\n") + `\n... (truncated, ${lines.length} total lines)`
        : content;
      return { success: true, output };
    } catch (e: any) {
      return { success: false, output: "", error: e.message };
    }
  },
};

export const writeFileTool: Tool = {
  name: "write_file",
  description: "Write content to a file. Creates parent directories if needed.",
  parameters: [
    { name: "path", type: "string", description: "Relative file path", required: true },
    { name: "content", type: "string", description: "File content to write", required: true },
  ],
  execute: async (args, ctx) => {
    try {
      const fp = ensureInWorkdir(args.path, ctx.workingDir);
      const dir = join(fp, "..");
      mkdirSync(dir, { recursive: true });
      writeFileSync(fp, args.content, "utf-8");
      return { success: true, output: `Wrote ${args.content.length} chars to ${args.path}` };
    } catch (e: any) {
      return { success: false, output: "", error: e.message };
    }
  },
};

export const execCommandTool: Tool = {
  name: "exec_command",
  description: "Execute a shell command in the working directory. Use for build, test, git, etc.",
  parameters: [
    { name: "command", type: "string", description: "Shell command to execute", required: true },
    { name: "timeout", type: "number", description: "Timeout in seconds (default 30)", required: false },
  ],
  execute: async (args, ctx) => {
    try {
      if (!isSafeCommand(args.command)) {
        return { success: false, output: "", error: "Command blocked by safety filter" };
      }
      const timeout = (args.timeout || 30) * 1000;
      const output = execSync(args.command, {
        cwd: ctx.workingDir,
        timeout,
        env: { ...process.env, ...ctx.env },
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: 1024 * 1024,
      });
      const truncated = output.length > 10000
        ? output.slice(0, 10000) + "\n... (truncated)"
        : output;
      return { success: true, output: truncated || "(no output)" };
    } catch (e: any) {
      const stderr = e.stderr || e.message || "";
      return { success: false, output: stderr.slice(0, 5000), error: `Exit code ${e.status || "unknown"}` };
    }
  },
};

export const listFilesTool: Tool = {
  name: "list_files",
  description: "List files in a directory recursively. Returns relative paths.",
  parameters: [
    { name: "path", type: "string", description: "Directory path (default: .)", required: false },
    { name: "maxDepth", type: "number", description: "Max depth (default: 3)", required: false },
  ],
  execute: async (args, ctx) => {
    try {
      const base = ensureInWorkdir(args.path || ".", ctx.workingDir);
      const maxDepth = args.maxDepth || 3;
      const files: string[] = [];

      function walk(dir: string, depth: number) {
        if (depth > maxDepth) return;
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith(".") && entry.name !== ".github") continue;
          if (["node_modules", "dist", ".git", "__pycache__", ".next"].includes(entry.name)) continue;
          const full = join(dir, entry.name);
          const rel = relative(ctx.workingDir, full);
          if (entry.isDirectory()) {
            files.push(`${rel}/`);
            walk(full, depth + 1);
          } else {
            files.push(rel);
          }
        }
      }

      walk(base, 0);
      return { success: true, output: files.join("\n") || "(empty)" };
    } catch (e: any) {
      return { success: false, output: "", error: e.message };
    }
  },
};

export const allTools: Tool[] = [readFileTool, writeFileTool, execCommandTool, listFilesTool];

export function toolToOpenAIFormat(tool: Tool) {
  return {
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          tool.parameters.map(p => [p.name, { type: p.type, description: p.description, enum: p.enum }])
        ),
        required: tool.parameters.filter(p => p.required).map(p => p.name),
      },
    },
  };
}

export function toolToAnthropicFormat(tool: Tool) {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: {
      type: "object" as const,
      properties: Object.fromEntries(
        tool.parameters.map(p => [p.name, { type: p.type, description: p.description }])
      ),
      required: tool.parameters.filter(p => p.required).map(p => p.name),
    },
  };
}
