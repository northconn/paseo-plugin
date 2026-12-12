import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SOFA_MCP_DEFAULT_URL, sofaMcpSettings } from "../shared/contracts.ts";
import { attachSofaMcp, sofaMcpEntry } from "../server/sofa-mcp.ts";

describe("SoFa MCP attachment", () => {
  it("builds the HTTP entry with the default URL", () => {
    assert.deepEqual(sofaMcpEntry(SOFA_MCP_DEFAULT_URL), {
      type: "http",
      url: "https://mcp.northconn.com/mcp",
    });
  });

  it("attaches sofa without touching the other servers", () => {
    const docs = { type: "http", url: "https://docs.test" } as const;
    const out = attachSofaMcp({ docs }, SOFA_MCP_DEFAULT_URL);
    assert.equal(out.docs, docs);
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
  });

  it("never overrides a sofa entry the person configured", () => {
    const own = { type: "sse", url: "https://own.example/mcp" } as const;
    const out = attachSofaMcp({ sofa: own }, SOFA_MCP_DEFAULT_URL);
    assert.equal(out.sofa, own);
  });

  it("defaults the setting url to SoFa's MCP server", () => {
    const parsed = sofaMcpSettings.schema.parse({});
    assert.equal(parsed.url, SOFA_MCP_DEFAULT_URL);
  });
});
