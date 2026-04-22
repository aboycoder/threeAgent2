# threeAgent 🔵

Three AI Coding Agents in one project — each following a different platform's architecture:

| Agent | Style | Key Feature |
|-------|-------|-------------|
| **Codex** | OpenAI Codex | AGENTS.md driven, sandbox execution |
| **Claude** | Claude Agent SDK | Plan/Build modes, tool-use loop |
| **OpenCode** | OpenCode (anomalyco) | Multi-provider, switchable agents |

## Quick Start

```bash
# Install
npm install

# Create .env with your API keys
cp .env.example .env
# Edit .env → add your keys

# Run
npm run dev -- codex "create a hello world express server"
npm run dev -- claude --plan "explain the project structure"
npm run dev -- claude --build "add error handling to all endpoints"
npm run dev -- opencode --provider anthropic "refactor the utils module"
```

## Agent Details

### 🔷 Codex Agent (OpenAI Codex style)

Based on [openai/codex](https://github.com/openai/codex). Features:

- **AGENTS.md driven** — Reads project `AGENTS.md` for instructions
- **Sandbox execution** — Each task runs in a controlled environment
- **Evidence chain** — Every tool call is logged for traceability
- **Code-first** — Default goal is producing runnable code changes

```bash
npm run codex -- "create a REST API with Express and TypeScript"
```

### 🟣 Claude Agent (Claude Agent SDK style)

Based on [anthropics/claude-code](https://github.com/anthropics/claude-code). Features:

- **Plan mode** (`--plan`) — Read-only analysis, no file modifications
- **Build mode** (`--build`) — Full read/write access (default)
- **CLAUDE.md aware** — Reads `CLAUDE.md` for project context
- **Native tool-use loop** — Uses Anthropic's tool_use/tool_result format

```bash
npm run claude -- --plan "explain the authentication flow"
npm run claude -- --build "add rate limiting to the API"
```

### 🟠 OpenCode Agent (OpenCode style)

Based on [anomalyco/opencode](https://github.com/anomalyco/opencode). Features:

- **Multi-provider** — Supports OpenAI, Anthropic, OpenRouter
- **Switchable agents** — Toggle between build/plan at runtime
- **Subagent mode** — `--subagent` spawns a read-only analysis agent
- **Lightweight** — Minimal abstraction, maximum flexibility

```bash
npm run opencode -- --provider openai --agent build "create a HTTP server"
npm run opencode -- --provider anthropic --agent plan "analyze the codebase"
npm run opencode -- --provider openai --subagent "find all TODO comments"
```

## Project Structure

```
threeAgent/
├── src/
│   ├── index.ts              # Unified CLI entry point
│   ├── core/
│   │   └── types.ts          # Shared type definitions
│   ├── shared/
│   │   ├── tools.ts          # Built-in tools (read/write/exec/ls)
│   │   └── agents-md.ts      # AGENTS.md parser
│   ├── codex/
│   │   ├── agent.ts          # OpenAI Codex style agent
│   │   └── run.ts            # CLI entry
│   ├── claude/
│   │   ├── agent.ts          # Claude Agent SDK style agent
│   │   └── run.ts            # CLI entry
│   └── opencode/
│       ├── agent.ts          # OpenCode style agent
│       └── run.ts            # CLI entry
├── tests/
├── .env.example
├── package.json
└── tsconfig.json
```

## Built-in Tools

All three agents share the same toolset:

| Tool | Description |
|------|-------------|
| `read_file` | Read file contents |
| `write_file` | Write/create files |
| `exec_command` | Execute shell commands (with safety filter) |
| `list_files` | List directory contents recursively |

Safety: Destructive commands (`rm -rf /`, `shutdown`, etc.) are blocked.

## Architecture Comparison

```
┌──────────────────────────────────────────────────────────────┐
│                     threeAgent                               │
├──────────┬──────────────────┬────────────────────────────────┤
│  Codex   │     Claude       │          OpenCode              │
├──────────┼──────────────────┼────────────────────────────────┤
│ AGENTS.md│ CLAUDE.md        │ AGENTS.md                      │
│ Sandbox  │ Plan / Build     │ Build / Plan / Subagent        │
│ Evidence │ Tool-use loop    │ Multi-provider                 │
│ GPT-4o   │ Claude Sonnet    │ GPT-4o / Claude / OpenRouter   │
└──────────┴──────────────────┴────────────────────────────────┘
          │                │                │
          └────────────────┼────────────────┘
                           │
                ┌──────────┴──────────┐
                │   Shared Toolset    │
                │ read / write / exec │
                │ list                │
                └─────────────────────┘
```

## License

MIT
