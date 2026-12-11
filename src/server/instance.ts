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
  process.once("exit", release);
  process.once("SIGINT", () => {
    release();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    release();
    process.exit(143);
  });
}
