// MCP server (Model Context Protocol) at /mcp so AI assistants (Claude, Cursor, agent frameworks)
// can use every paid service as a tool and pay per call with x402 (USDC on Base).
// Tools are generated from the same registry as the HTTP routes, so the two never drift apart.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createPaymentWrapper } from "@x402/mcp";
import { z } from "zod";

export function kopplaMcp(app, { register, ruttConfig, resursServer, network, payTo, gratis, raknaForsaljning }) {
  const wrappers = new Map();
  let klar = null;

  async function forbered() {
    await resursServer.initialize().catch(() => {});
    for (const v of register) {
      if (wrappers.has(v.pris)) continue;
      const accepts = await resursServer.buildPaymentRequirements({ scheme: "exact", network, payTo, price: v.pris });
      wrappers.set(v.pris, accepts);
    }
  }

  function byggServer() {
    const s = new McpServer({ name: "byggterm-agent", version: "1.0.0" });
    for (const v of register) {
      const cfg = ruttConfig[`GET ${v.path}`] || {};
      const beskrivningar = cfg.extensions?.bazaar?.schema?.properties?.input?.properties?.queryParams?.properties || {};
      const props = [...new Set([...Object.keys(beskrivningar), ...Object.keys(cfg.extensions?.bazaar?.info?.input?.queryParams || {})])];
      const schema = {};
      for (const p of props) schema[p] = z.string().optional().describe(beskrivningar[p]?.description || p);
      const paid = createPaymentWrapper(resursServer, {
        accepts: wrappers.get(v.pris),
        resource: { url: `mcp://tool/${v.verktyg}`, description: cfg.description || v.verktyg, mimeType: "application/json" },
        hooks: { onAfterSettlement: async () => raknaForsaljning?.(v.namn, v.pris) },
      });
      s.tool(v.verktyg, `${cfg.description || v.path} Price ${v.pris} USDC per call (x402).`, schema,
        paid(async args => {
          try {
            const data = await v.fn(args || {});
            return { content: [{ type: "text", text: JSON.stringify(data) }] };
          } catch (e) {
            // isError => ingen settlement, kunden debiteras inte
            return { content: [{ type: "text", text: `${e.message}. You have not been charged.` }], isError: true };
          }
        }));
    }
    for (const g of gratis) {
      s.tool(g.verktyg, g.beskrivning, {}, async () => ({ content: [{ type: "text", text: JSON.stringify(await g.fn()) }] }));
    }
    return s;
  }

  app.post("/mcp", express_json, async (req, res) => {
    try {
      klar ||= forbered();
      await klar;
      const server = byggServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => { transport.close(); server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("MCP-fel:", e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  });
  const ejStod = (req, res) => res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Use POST (stateless Streamable HTTP)." }, id: null });
  app.get("/mcp", ejStod);
  app.delete("/mcp", ejStod);
}

function express_json(req, res, next) {
  let data = "";
  req.setEncoding("utf8");
  req.on("data", c => { data += c; if (data.length > 1e6) req.destroy(); });
  req.on("end", () => { try { req.body = data ? JSON.parse(data) : undefined; next(); } catch { res.status(400).json({ error: "Invalid JSON" }); } });
}
