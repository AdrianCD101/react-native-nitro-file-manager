export default async function globalTeardown() {
  const server = globalThis.__HARNESS_SERVER__;

  if (server === undefined) {
    return;
  }

  server.closeAllConnections?.();
  await new Promise((resolve) => {
    server.close(resolve);
  });
}
