// Deterministic HTTP fixtures for the network Harness suites, started by Jest's globalSetup. The
// simulator reaches it at localhost, the emulator at 10.0.2.2. Without globalSetup, as in the
// Argent e2e tests, start it alone; it serves until killed:
//   node example/harness-server.mjs ios        (port 8765)
//   node example/harness-server.mjs android    (port 8766)
//   node example/harness-server.mjs 9000       (any port)
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { resolve as resolvePath } from "node:path";

/** Per runner, so concurrent runs never share a server. Must match networkHarnessSupport.ts. */
export const HARNESS_SERVER_PORTS = { ios: 8765, android: 8766 };

/** The same routes and records on another origin, for redirects that leave the first. */
export const HARNESS_OTHER_ORIGIN_PORTS = { ios: 8767, android: 8768 };

const CHUNK = 64 * 1024;

/** Byte `index` of a fixture body; `version` stands for a file that changed on the server. */
export function fixtureByte(index, version = 0) {
  return (index * 31 + 7 + version * 101) & 0xff;
}

/** Bodies are built once per size and version; a fresh loop per request would dominate. */
const fixtures = new Map();

function fixture(size, version) {
  const key = `${size}/${version}`;
  const cached = fixtures.get(key);

  if (cached !== undefined) {
    return cached;
  }

  const bytes = Buffer.alloc(size);

  for (let index = 0; index < size; index++) {
    bytes[index] = fixtureByte(index, version);
  }

  if (size <= 16 * 1024 * 1024) {
    fixtures.set(key, bytes);
  }

  return bytes;
}

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Node writes header values as Latin-1, so this sends the text's UTF-8 bytes. */
const utf8Header = (text) => Buffer.from(text, "utf8").toString("latin1");

function json(response, status, value, extraHeaders = {}) {
  // As bytes: Node sends the headers in a string body's encoding, which would garble utf8Header.
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(status, {
    ...extraHeaders,
    "Content-Type": "application/json",
    "Content-Length": body.length,
  });
  response.end(body);
}

/** Requests recorded under `?record=<id>`, for checking what a transfer sent. */
const recordings = new Map();

/** Upload summaries recorded under `/upload?record=<id>`, for tests that drop their promise. */
const uploads = new Map();

/** `finished` turns true once the whole body was served: the download ran to its end. */
function record(url, request, status) {
  const id = url.searchParams.get("record");

  if (id === null) {
    return undefined;
  }

  const entry = {
    method: request.method,
    path: url.pathname,
    headers: request.headers,
    status,
    finished: false,
  };

  const list = recordings.get(id) ?? [];
  list.push(entry);
  recordings.set(id, list);

  return entry;
}

function validators(url, size, version) {
  const kind = url.searchParams.get("validator") ?? "both";
  const etag = `"fixture-${size}-v${version}"`;
  const lastModified = new Date(Date.UTC(2026, 8, 1 + version)).toUTCString();

  return {
    etag: kind === "both" || kind === "etag" ? etag : undefined,
    lastModified: kind === "both" || kind === "last-modified" ? lastModified : undefined,
  };
}

/** `If-Range` holds an entity tag or a date; a range is honoured only when it matches. */
function ifRangeMatches(value, current) {
  if (value === undefined) {
    return true;
  }

  return value.startsWith('"') || value.startsWith("W/")
    ? value === current.etag
    : value === current.lastModified;
}

/**
 * GET /fixture/<size>[/<name>], and the same body under /resigned/<size>[/<name>] for a
 * re-signed URL. Query: digest=1 (JSON sha256), version=<n> (a changed file with new validators),
 * validator=both|etag|last-modified|none, noRange=1 (ignore Range), ignoreIfRange=1 (send the range
 * even when If-Range does not match, as Hugging Face's CDN does), chunked=1 (no Content-Length),
 * name=<attachment name> (sent as filename*), rawName=<name> (sent as a plain quoted filename),
 * slow=<ms per 64 KiB>, dropAfter=<bytes> (close the connection after
 * that many body bytes), record=<id>, holdAfter=<n> (with record: answer the first n requests
 * under the id, and hold each later one, with nothing sent, until its client goes away).
 */
async function serveFixture(url, parts, request, response) {
  const size = Number(parts[1]);

  if (!Number.isSafeInteger(size) || size < 0 || size > 512 * 1024 * 1024) {
    json(response, 400, { error: "bad size" });

    return;
  }

  const version = Number(url.searchParams.get("version") ?? "0");
  const body = fixture(size, version);

  if (url.searchParams.get("digest") === "1") {
    json(response, 200, { sha256: createHash("sha256").update(body).digest("hex") });

    return;
  }

  const headers = { "Content-Type": "application/octet-stream" };
  const current = validators(url, size, version);

  if (current.etag !== undefined) {
    headers.ETag = current.etag;
  }

  if (current.lastModified !== undefined) {
    headers["Last-Modified"] = current.lastModified;
  }

  const attachment = url.searchParams.get("name");
  const rawName = url.searchParams.get("rawName");

  if (attachment !== null) {
    headers["Content-Disposition"] =
      `attachment; filename="fallback.bin"; filename*=UTF-8''${encodeURIComponent(attachment)}`;
  } else if (rawName !== null) {
    // Sent as given, so a test can try names a server should never send; keep quotes out of it.
    headers["Content-Disposition"] = `attachment; filename="${rawName}"`;
  }

  let start = 0;
  let status = 200;
  const ranged = url.searchParams.get("noRange") !== "1";
  const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? "");

  if (ranged) {
    headers["Accept-Ranges"] = "bytes";
  }

  const ignoresIfRange = url.searchParams.get("ignoreIfRange") === "1";

  if (
    ranged &&
    range !== null &&
    (ignoresIfRange || ifRangeMatches(request.headers["if-range"], current))
  ) {
    start = Number(range[1]);

    if (start >= size) {
      record(url, request, 416);
      response.writeHead(416, {
        ...headers,
        "Content-Range": `bytes */${size}`,
        "Content-Length": "0",
      });

      response.end();

      return;
    }

    status = 206;
    headers["Content-Range"] = `bytes ${start}-${size - 1}/${size}`;
  }

  const entry = record(url, request, status);
  const holdAfter = Number(url.searchParams.get("holdAfter") ?? "-1");
  const seen = recordings.get(url.searchParams.get("record") ?? "")?.length ?? 0;

  if (entry !== undefined && holdAfter >= 0 && seen > holdAfter) {
    await new Promise((resolve) => {
      request.socket.once("close", resolve);
    });

    return;
  }

  if (url.searchParams.get("chunked") !== "1") {
    headers["Content-Length"] = String(size - start);
  }

  response.writeHead(status, headers);
  const slow = Number(url.searchParams.get("slow") ?? "0");
  const dropAfter = Number(url.searchParams.get("dropAfter") ?? "-1");
  let sent = 0;

  for (let offset = start; offset < size; offset += CHUNK) {
    if (response.destroyed) {
      return;
    }

    let end = Math.min(offset + CHUNK, size);

    if (dropAfter >= 0 && sent + (end - offset) >= dropAfter) {
      end = offset + (dropAfter - sent);
      response.write(body.subarray(offset, end), () => {
        request.socket.destroy();
      });

      return;
    }

    response.write(body.subarray(offset, end));
    sent += end - offset;

    if (slow > 0) {
      await sleep(slow);
    }
  }

  response.end(() => {
    if (entry !== undefined) {
      entry.finished = true;
    }
  });
}

async function handle(request, response) {
  const url = new URL(request.url, "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean);

  if ((parts[0] === "fixture" || parts[0] === "resigned") && parts[1] !== undefined) {
    await serveFixture(url, parts, request, response);

    return;
  }

  // GET / -> a 16-byte fixture, for a URL whose path has no last segment
  if (parts.length === 0) {
    await serveFixture(url, ["fixture", "16"], request, response);

    return;
  }

  // GET /requests/<id> -> the requests recorded under that id, oldest first.
  // DELETE /requests/<id> -> forget them, so a fixed id starts each run empty.
  if (parts[0] === "requests" && parts[1] !== undefined) {
    const id = decodeURIComponent(parts[1]);

    if (request.method === "DELETE") {
      recordings.delete(id);
      json(response, 200, []);

      return;
    }

    json(response, 200, recordings.get(id) ?? []);

    return;
  }

  // GET /echo-headers -> JSON of the request headers (lowercase names)
  if (parts[0] === "echo-headers") {
    json(response, 200, request.headers);

    return;
  }

  // GET /status/<code>?delay=<ms> -> that status with a small text body, after the delay
  if (parts[0] === "status" && parts[1] !== undefined) {
    const status = Number(parts[1]);
    record(url, request, status);
    const delay = Number(url.searchParams.get("delay") ?? "0");

    if (delay > 0) {
      await sleep(delay);
    }

    // 204 and 304 must not carry a body; OkHttp rejects a Content-Length there.
    if (status === 204 || status === 304) {
      response.writeHead(status);

      response.end();

      return;
    }

    const body = `status ${status} body`;
    response.writeHead(status, {
      "Content-Type": "text/plain",
      "Content-Length": Buffer.byteLength(body),
    });

    response.end(body);

    return;
  }

  // GET /redirect/<hops>/<size> -> 302 chain ending at /fixture/<size>
  if (parts[0] === "redirect" && parts[1] !== undefined && parts[2] !== undefined) {
    const hops = Number(parts[1]);
    const location = hops > 1 ? `/redirect/${hops - 1}/${parts[2]}` : `/fixture/${parts[2]}`;
    response.writeHead(302, { Location: location, "Content-Length": "0" });

    response.end();

    return;
  }

  // ANY /redirect-to?status=<code>&url=<absolute URL>&record=<id>&cookie=1
  //   -> that status with the URL as Location, and with cookie a Set-Cookie for this host
  if (parts[0] === "redirect-to") {
    const status = Number(url.searchParams.get("status") ?? "302");
    record(url, request, status);
    response.writeHead(status, {
      ...(url.searchParams.get("cookie") === "1"
        ? { "Set-Cookie": "nfm-redirect=1; Path=/" }
        : null),
      Location: utf8Header(url.searchParams.get("url") ?? "/"),
      "Content-Length": "0",
    });

    response.end();

    return;
  }

  // GET /redirect-loop?between=<origin>,<origin> -> 302 to the same route on the second origin,
  //   which sends it back to the first, without end
  if (parts[0] === "redirect-loop") {
    const [here, there] = (url.searchParams.get("between") ?? "").split(",");
    const between = encodeURIComponent(`${there},${here}`);
    response.writeHead(302, {
      Location: `${there}/redirect-loop?between=${between}`,
      "Content-Length": "0",
    });

    response.end();

    return;
  }

  // GET /set-cookie[?clear=1] -> sets, or with clear expires, the cookie nfm-test for this host
  if (parts[0] === "set-cookie") {
    const cookie =
      url.searchParams.get("clear") === "1" ? "nfm-test=; Path=/; Max-Age=0" : "nfm-test=1; Path=/";

    json(response, 200, {}, { "Set-Cookie": cookie });

    return;
  }

  // POST|PUT|PATCH /upload?status=<code>&location=<value>&cutReply=1&replySize=<bytes>&slow=<ms>
  //   &record=<id>&dropAfter=<bytes>&drops=<n> -> JSON describing the request; see receiveUpload.
  if (parts[0] === "upload") {
    if (!["POST", "PUT", "PATCH"].includes(request.method ?? "")) {
      json(response, 405, { error: "method not allowed" });

      return;
    }

    const body = await receiveUpload(url, request);

    if (body === undefined) {
      return;
    }

    const summary = {
      method: request.method,
      headers: request.headers,
      size: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      contentType: request.headers["content-type"] ?? null,
      parts: parseMultipart(body, request.headers["content-type"] ?? ""),
    };

    const id = url.searchParams.get("record");

    if (id !== null) {
      uploads.set(id, summary);
    }

    // ?location=<value> adds a Location header, as a server that created a resource sends.
    const location = url.searchParams.get("location");
    const replyStatus = Number(url.searchParams.get("status") ?? "200");
    const extra = location === null ? {} : { Location: utf8Header(location) };

    // ?cutReply=1 sends the reply's head and part of its body, then closes the connection.
    if (url.searchParams.get("cutReply") === "1") {
      const text = JSON.stringify(summary);
      response.writeHead(replyStatus, {
        ...extra,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(text) + 1000,
      });
      response.write(text, () => {
        request.socket.destroy();
      });

      return;
    }

    // ?replySize=<bytes> replies with that many bytes of text instead of the summary.
    const replySize = url.searchParams.get("replySize");

    if (replySize !== null) {
      const text = Buffer.alloc(Number(replySize), "a");
      response.writeHead(replyStatus, {
        ...extra,
        "Content-Type": "text/plain",
        "Content-Length": text.length,
      });

      response.end(text);

      return;
    }

    json(response, replyStatus, summary, extra);

    return;
  }

  // GET /uploads/<id> -> the recorded summary, or 404
  if (parts[0] === "uploads" && parts[1] !== undefined) {
    const summary = uploads.get(decodeURIComponent(parts[1]));

    if (summary === undefined) {
      json(response, 404, { error: "no such upload" });
    } else {
      json(response, 200, summary);
    }

    return;
  }

  json(response, 404, { error: "no such route" });
}

/**
 * Undefined when the server closed the connection. `record=<id>` records `bytes` so far,
 * `finished` and `dropped`. `dropAfter=<bytes>` closes the connection after that many body bytes
 * (0: before any), for the first `drops=<n>` requests under the id, or every request without it;
 * the count comes from the records, so nothing stays armed. `slow=<ms>` waits after each chunk.
 */
async function receiveUpload(url, request) {
  const id = url.searchParams.get("record");

  const entry =
    id === null ? undefined : record(url, request, Number(url.searchParams.get("status") ?? "200"));

  if (entry !== undefined) {
    entry.bytes = 0;
    entry.dropped = false;
  }

  const position = id === null ? 1 : (recordings.get(id)?.length ?? 1);
  const dropAfter = Number(url.searchParams.get("dropAfter") ?? "-1");
  const drops = url.searchParams.get("drops");
  const dropsThis = dropAfter >= 0 && (drops === null || position <= Number(drops));
  const slow = Number(url.searchParams.get("slow") ?? "0");

  const drop = () => {
    if (entry !== undefined) {
      entry.dropped = true;
    }

    request.socket.destroy();
  };

  if (dropsThis && dropAfter === 0) {
    drop();

    return undefined;
  }

  const chunks = [];
  let received = 0;

  for await (const chunk of request) {
    chunks.push(chunk);
    received += chunk.length;

    if (entry !== undefined) {
      entry.bytes = received;
    }

    if (dropsThis && received >= dropAfter) {
      drop();

      return undefined;
    }

    if (slow > 0) {
      await sleep(slow);
    }
  }

  if (entry !== undefined) {
    entry.finished = true;
  }

  return Buffer.concat(chunks);
}

/** Null when the content type is not `multipart/form-data`. */
function parseMultipart(body, contentType) {
  const match = /multipart\/form-data;.*boundary="?([^";]+)"?/i.exec(contentType);

  if (match === null) {
    return null;
  }

  const delimiter = Buffer.from(`--${match[1]}`);
  const result = [];
  let cursor = body.indexOf(delimiter);

  while (cursor !== -1) {
    cursor += delimiter.length;

    if (body.subarray(cursor, cursor + 2).toString() === "--") {
      break;
    }

    cursor += 2; // CRLF after the boundary
    const headersEnd = body.indexOf("\r\n\r\n", cursor);
    const headerText = body.subarray(cursor, headersEnd).toString("utf8");
    const next = body.indexOf(delimiter, headersEnd);
    const content = body.subarray(headersEnd + 4, next - 2); // strip the CRLF before the boundary
    const disposition = /name="([^"]*)"/.exec(headerText);
    const filename = /filename="([^"]*)"/.exec(headerText);
    const type = /content-type:\s*([^\r\n]+)/i.exec(headerText);
    result.push({
      name: disposition?.[1] ?? null,
      filename: filename?.[1] ?? null,
      contentType: type?.[1] ?? null,
      size: content.length,
      sha256: createHash("sha256").update(content).digest("hex"),
      value: filename === null ? content.toString("utf8") : null,
    });
    cursor = next;
  }

  return result;
}

/** A handler failure becomes a 500, or a dropped connection once headers went out. */
async function respond(request, response) {
  try {
    await handle(request, response);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
    } else {
      json(response, 500, { error: String(error) });
    }
  }
}

export function startHarnessServer(port) {
  const server = createServer((request, response) => {
    void respond(request, response);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => resolve(server));
  });
}

function standalonePort(argument) {
  const port = HARNESS_SERVER_PORTS[argument] ?? Number(argument);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      "Usage: node harness-server.mjs <ios | android | port>, to serve the network fixtures",
    );
  }

  return port;
}

// Started as a program, not imported: serve until killed.
if (process.argv[1] !== undefined && resolvePath(process.argv[1]) === import.meta.filename) {
  const port = standalonePort(process.argv[2]);
  await startHarnessServer(port);
  process.stdout.write(`Fixture server listening on port ${port}\n`);

  const otherOrigin = HARNESS_OTHER_ORIGIN_PORTS[process.argv[2]];

  if (otherOrigin !== undefined) {
    await startHarnessServer(otherOrigin);
    process.stdout.write(`Fixture server's other origin listening on port ${otherOrigin}\n`);
  }
}
