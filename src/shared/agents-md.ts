/**
 * shared/agents-md.ts — 解析 AGENTS.md 配置文件
 * OpenAI Codex 使用 AGENTS.md 指导 Agent 行为
 */

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { AgentsMdConfig } from "../core/types.js";

const AGENTS_MD_NAMES = ["AGENTS.md", "agents.md", ".agents.md"];

export function findAgentsMd(workDir: string): string | null {
  for (const name of AGENTS_MD_NAMES) {
    const fp = join(workDir, name);
    if (existsSync(fp)) return fp;
  }
  return null;
}

export function parseAgentsMd(filePath: string): AgentsMdConfig {
  const content = readFileSync(filePath, "utf-8");
  const config: AgentsMdConfig = {};

  // 提取各段
  const sections = content.split(/^## /m).filter(Boolean);
  for (const section of sections) {
    const firstLine = section.split("\n")[0].trim().toLowerCase();
    const body = section.split("\n").slice(1).join("\n").trim();

    if (firstLine.includes("project") || firstLine.includes("overview")) {
      config.projectDescription = body;
    } else if (firstLine.includes("tech") || firstLine.includes("stack")) {
      config.techStack = body.split("\n").map(l => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
    } else if (firstLine.includes("build")) {
      config.buildCommand = body.split("\n").find(l => l.trim())?.replace(/^[-*]\s*/, "").trim();
    } else if (firstLine.includes("test")) {
      config.testCommand = body.split("\n").find(l => l.trim())?.replace(/^[-*]\s*/, "").trim();
    } else if (firstLine.includes("style") || firstLine.includes("convention")) {
      config.codingStyle = body.split("\n").map(l => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
    } else if (firstLine.includes("forbid") || firstLine.includes("don't") || firstLine.includes("never")) {
      config.forbiddenActions = body.split("\n").map(l => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
    } else if (firstLine.includes("structure") || firstLine.includes("layout")) {
      config.fileStructure = body.split("\n").map(l => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
    } else if (firstLine.includes("additional") || firstLine.includes("note")) {
      config.additionalInstructions = body;
    }
  }

  return config;
}

export function agentsMdToSystemPrompt(config: AgentsMdConfig): string {
  const parts: string[] = [];

  if (config.projectDescription) {
    parts.push(`## Project\n${config.projectDescription}`);
  }
  if (config.techStack?.length) {
    parts.push(`## Tech Stack\n${config.techStack.map(t => `- ${t}`).join("\n")}`);
  }
  if (config.buildCommand) {
    parts.push(`## Build\nRun \`${config.buildCommand}\` to build.`);
  }
  if (config.testCommand) {
    parts.push(`## Test\nRun \`${config.testCommand}\` to test. Always run tests after changes.`);
  }
  if (config.codingStyle?.length) {
    parts.push(`## Coding Style\n${config.codingStyle.map(s => `- ${s}`).join("\n")}`);
  }
  if (config.forbiddenActions?.length) {
    parts.push(`## Forbidden\n${config.forbiddenActions.map(f => `- NEVER ${f}`).join("\n")}`);
  }
  if (config.fileStructure?.length) {
    parts.push(`## File Structure\n${config.fileStructure.join("\n")}`);
  }
  if (config.additionalInstructions) {
    parts.push(`## Additional\n${config.additionalInstructions}`);
  }

  return parts.join("\n\n");
}
