// Local TLS terminator for the external verification CLI. Trust this temporary certificate in the child only.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:https";
import { request } from "node:http";
import process from "node:process";
const run = promisify(execFile);
export async function verifyTls(target) {
  const dir = mkdtempSync(join(tmpdir(), "twiggy-tls-"));
  let proxy;
  try {
    const cert = join(dir, "local.crt"),
      key = join(dir, "local.key"),
      config = join(dir, "openssl.cnf");
    writeFileSync(
      config,
      "[req]\nprompt=no\ndistinguished_name=name\nx509_extensions=ext\n[name]\nCN=127.0.0.1\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n",
    );
    await run("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-config",
      config,
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
    ]);
    proxy = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (req, res) => {
        const upstream = request(
          target + req.url,
          {
            method: req.method,
            headers: {
              ...req.headers,
              "x-forwarded-for": "127.0.0.1",
              "x-forwarded-proto": "https",
            },
          },
          (r) => {
            res.writeHead(r.statusCode, r.headers);
            r.pipe(res);
          },
        );
        upstream.on("error", () => res.destroy());
        req.pipe(upstream);
      },
    ).listen(0, "127.0.0.1");
    await once(proxy, "listening");
    for (const args of [[], ["--approve-simulation"]]) {
      const { stdout } = await run(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/verify-https.mjs",
          "--base=https://127.0.0.1:" + proxy.address().port,
          ...args,
        ],
        { env: { ...process.env, NODE_EXTRA_CA_CERTS: cert }, timeout: 60000 },
      );
      globalThis.console.log(stdout.trim());
    }
  } finally {
    proxy?.close();
    rmSync(dir, { force: true, recursive: true });
  }
}
