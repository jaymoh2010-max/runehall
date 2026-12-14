import { acquireInstanceLock, releaseInstanceLock } from "./instanceLock";

let lockPath: string | null = null;
try {
  lockPath = acquireInstanceLock();
} catch (error) {
  console.error(`[startup] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

if (lockPath) {
  const release = () => releaseInstanceLock(lockPath);
  // Release on the normal exit path after the server has closed its listeners
  // and Socket.IO connections. Signal handling lives in index.ts.
  process.once("exit", release);
}
