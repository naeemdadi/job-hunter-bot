import process from "node:process";
import { startDashboardServer } from "../src/server.ts";

async function main() {
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile();
    } catch (_) {}
  }

  const port = Number(process.env.PORT) || 3333;
  const server = startDashboardServer(port);

  // Prevent TTY EIO crash when nodemon restarts
  if (process.stdin && typeof process.stdin.on === "function") {
    process.stdin.on("error", (err: any) => {
      if (err?.code === "EIO" || err?.code === "EOF") return;
    });
  }

  process.on("SIGINT", () => {
    console.log("\nShutting down dashboard server...");
    server.close(() => process.exit(0));
  });

  process.on("SIGTERM", () => {
    server.close(() => process.exit(0));
  });

  // Keep event loop open indefinitely
  const keepAlive = setInterval(() => {}, 1000 * 60 * 60);
  process.on("exit", () => clearInterval(keepAlive));
}

main().catch(console.error);
