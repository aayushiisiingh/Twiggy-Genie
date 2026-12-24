import { useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { api, Button, Card, Notice } from "./ui";
export function Settings() {
  const [token, set] = useState(""),
    [notice, say] = useState(""),
    [busy, lock] = useState(false),
    [show, reveal] = useState(false);
  const url = location.origin + "/mcp";
  const config = JSON.stringify(
    {
      mcpServers: {
        twiggy: { url, headers: { Authorization: "Bearer <YOUR_TOKEN>" } },
      },
    },
    null,
    2,
  );
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      say("Copied to clipboard.");
    } catch {
      say("Clipboard blocked. Select and copy manually.");
    }
  }
  async function change(revoke: boolean) {
    if (
      !window.confirm(
        revoke
          ? "Revoke your external MCP token?"
          : "Generate a token and invalidate any existing external token?",
      )
    )
      return;
    set("");
    lock(true);
    reveal(false);
    try {
      const result = await api<{ token: string }>(
        "auth/mcp-token",
        revoke ? "DELETE" : "POST",
        {},
      );
      if (!revoke) set(result.token);
      say(
        revoke
          ? "Token revoked."
          : "Token generated. Copy before leaving this screen.",
      );
    } catch {
      say("Could not update your token. Check your session and retry.");
    } finally {
      lock(false);
    }
  }
  return (
    <Card className="settings">
      <h1>MCP connections</h1>
      <p>
        Connect an external assistant to this profile, cart and orders. Only
        connect trusted clients. Tokens expire after 24 hours or on logout.
      </p>
      <h3>Streamable HTTP endpoint</h3>
      <code>{url}</code>
      <div className="row flex-wrap">
        <Button disabled={busy} onClick={() => change(false)}>
          <KeyRound />
          Generate or rotate
        </Button>
        <Button
          className="outline"
          disabled={busy}
          onClick={() => change(true)}
        >
          Revoke
        </Button>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {token && (
        <>
          <code>{show ? token : "••••••••••••••••"}</code>
          <div className="row">
            <Button className="outline" onClick={() => reveal(!show)}>
              {show ? "Hide" : "Reveal"} token
            </Button>
            <Button className="plain" onClick={() => copy(token)}>
              Copy token
            </Button>
          </div>
        </>
      )}
      <h3>External client setup</h3>
      <p>
        Choose remote Streamable HTTP in your client. Replace the placeholder
        locally or use the client’s secret store. Never paste a bearer token
        into chat.
      </p>
      <pre>{config}</pre>
      <Button className="outline" onClick={() => copy(config)}>
        <Copy />
        Copy configuration
      </Button>
      <h3>MCP Inspector</h3>
      <p>
        Run <code>npx @modelcontextprotocol/inspector</code>. Select Streamable
        HTTP, enter the endpoint and set Authorization to Bearer followed by a
        space and your token. Connect and list the tools.
      </p>
    </Card>
  );
}
