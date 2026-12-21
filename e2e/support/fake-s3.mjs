// Minimal in-memory, path-style S3-compatible endpoint for local browser E2E
// runs only. It lets the application's real S3 storage driver (SigV4 client,
// object keys, private downloads) run without any cloud account. It requires a
// SigV4 Authorization header and checks the declared payload hash against the
// bytes received, but it does not verify signatures — it is not a security
// boundary and never leaves loopback.
import { createHash } from "node:crypto";
import http from "node:http";

export function startFakeS3({ port, bucket }) {
  /** @type {Map<string, {body: Buffer, contentType: string}>} */
  const objects = new Map();

  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const [, requestBucket, ...rest] = url.pathname.split("/");
      const key = decodeURIComponent(rest.join("/"));
      const authorization = request.headers.authorization ?? "";

      if (
        requestBucket !== bucket ||
        !key ||
        !authorization.startsWith("AWS4-HMAC-SHA256 ")
      ) {
        response.writeHead(403).end();
        return;
      }

      if (request.method === "PUT") {
        const declared = request.headers["x-amz-content-sha256"];
        const actual = createHash("sha256").update(body).digest("hex");
        if (declared !== actual) {
          response.writeHead(400).end();
          return;
        }
        objects.set(key, {
          body,
          contentType:
            request.headers["content-type"] ?? "application/octet-stream",
        });
        response.writeHead(200).end();
        return;
      }

      const object = objects.get(key);

      if (request.method === "DELETE") {
        objects.delete(key);
        response.writeHead(204).end();
        return;
      }

      if (!object) {
        response.writeHead(404).end();
        return;
      }

      if (request.method === "HEAD") {
        response
          .writeHead(200, { "content-length": String(object.body.length) })
          .end();
        return;
      }

      if (request.method === "GET") {
        response
          .writeHead(200, {
            "content-type": object.contentType,
            "content-length": String(object.body.length),
          })
          .end(object.body);
        return;
      }

      response.writeHead(405).end();
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () =>
      resolve({
        objects,
        close: () => new Promise((done) => server.close(() => done())),
      }),
    );
  });
}
