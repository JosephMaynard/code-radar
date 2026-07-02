import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export interface ServeReportOptions {
  outDir: string;
  port?: number;
  host?: string;
}

export async function serveReport(options: ServeReportOptions): Promise<{ url: string; server: http.Server; port: number }> {
  const host = options.host ?? "127.0.0.1";
  const reportRoot = path.join(options.outDir, "report");
  const dataRoot = path.join(options.outDir, "data");
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${host}`);
    const root = url.pathname.startsWith("/data/") ? dataRoot : reportRoot;
    const pathname = url.pathname.startsWith("/data/") ? url.pathname.replace(/^\/data\//, "") : url.pathname.replace(/^\//, "");
    const requested = pathname || "index.html";
    const filePath = safeJoin(root, requested);
    if (!filePath) return send(response, 403, "Forbidden");
    fs.stat(filePath, (error, stat) => {
      if (error || !stat.isFile()) {
        const fallback = path.join(reportRoot, "index.html");
        if (!url.pathname.startsWith("/data/") && fs.existsSync(fallback)) {
          streamFile(fallback, response);
          return;
        }
        send(response, 404, "Not found");
        return;
      }
      streamFile(filePath, response);
    });
  });
  const port = await listen(server, options.port ?? 4173, host);
  return { url: `http://${host}:${port}`, server, port };
}

function safeJoin(root: string, requested: string): string | undefined {
  const resolved = path.resolve(root, requested);
  return resolved.startsWith(path.resolve(root)) ? resolved : undefined;
}

function streamFile(filePath: string, response: http.ServerResponse) {
  response.setHeader("content-type", contentType(filePath));
  fs.createReadStream(filePath).pipe(response);
}

function send(response: http.ServerResponse, status: number, body: string) {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  response.end(body);
}

function contentType(filePath: string): string {
  const ext = path.extname(filePath);
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png"
    }[ext] ?? "application/octet-stream"
  );
}

async function listen(server: http.Server, preferredPort: number, host: string): Promise<number> {
  for (let port = preferredPort; port < preferredPort + 50; port += 1) {
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
      });
      return port;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    }
  }
  throw new Error(`No available port found near ${preferredPort}`);
}
