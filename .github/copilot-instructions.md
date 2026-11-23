## graphify

For any question about this repo's architecture, structure, components, or how to add/modify/find
code, your first action should be `graphify query "<question>"` when `graphify-out/graph.json`
exists. Use `graphify path "<A>" "<B>"` for relationship questions and `graphify explain "<concept>"`
for focused-concept questions. These return a scoped subgraph, usually much smaller than the full
report or raw grep output.

Triggers: "how do I…", "where is…", "what does … do", "add/modify a <component>",
"explain the architecture", or anything that depends on how files or classes relate.

If `graphify-out/wiki/index.md` exists, use it for broad navigation. Read `graphify-out/GRAPH_REPORT.md`
only for broad architecture review or when query/path/explain do not surface enough context. Only read
source files when (a) modifying/debugging specific code, (b) the graph lacks the needed detail, or
(c) the graph is missing or stale.

Type `/graphify` in Copilot Chat to build or update the graph.

Current graph scope: `graphify-out/graph.json` was built with `--code-only` for
local privacy. It maps code structure and AST relationships, but does not
semantically index Markdown/docs, images, or video. For documented behavior,
verify the relevant docs and source directly; do not infer that an absent graph
edge means a relationship or rule does not exist. Update the local graph with
code-only extraction after source changes unless the user explicitly requests a
broader semantic index and its data-handling implications are understood.

Latest graph health check found 266 relation-variant node pairs (270 undirected
candidate edges) that collapse in Graphify's simple graph, plus 17 self-loops.
When a query needs the exact relation type between connected symbols, verify the
source instead of relying on the graph edge alone.
