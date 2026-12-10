// Runs the gateway plus the lightweight services in a single Node process.
// This keeps memory low enough for free hosting tiers (512 MB) while pre-
// serving the existing per-service architecture and ports.
//
// Ports:
//   8001 auth, 8002 project, 8003 file, 8005 terminal, 8006 payment
//   GATEWAY_PORT (or PORT, default 8000) gateway
// The AI service runs in its own process (see render-server.js).

const gatewayPort = process.env.GATEWAY_PORT || process.env.PORT || "8000"

const services = [
    ["8001", "./services/auth/index.js"],
    ["8002", "./services/project/index.js"],
    ["8003", "./services/file/index.js"],
    ["8005", "./services/terminal/index.js"],
    ["8006", "./services/payment/index.js"],
]

process.env.FILE_SERVICE_URL = process.env.FILE_SERVICE_URL || "http://127.0.0.1:8003"

for (const [port, modulePath] of services) {
    process.env.PORT = port
    await import(modulePath)
}

process.env.PORT = gatewayPort
await import("./gateway/index.js")

console.log("core services started (gateway + auth, project, file, terminal, payment)")
