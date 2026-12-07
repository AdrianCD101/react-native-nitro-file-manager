export default async function globalTeardown() {
  for (const server of globalThis.__HARNESS_SERVERS__ ?? []) {
    server.closeAllConnections?.();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
}
