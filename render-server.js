// Production entrypoint for Render (or any single-container host).
// Starts a small local Redis, then the core process and the AI process.

import { spawn } from "node:child_process"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.dirname(fileURLToPath(import.meta.url))
const gatewayPort = process.env.PORT || "10000"

process.env.GATEWAY_PORT = gatewayPort
process.env.NODE_ENV = process.env.NODE_ENV || "production"
process.env.REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6379"
process.env.FILE_SERVICE_URL = process.env.FILE_SERVICE_URL || "http://127.0.0.1:8003"
process.env.AUTH_SERVICE = process.env.AUTH_SERVICE || "http://127.0.0.1:8001"
process.env.PROJECT_SERVICE = process.env.PROJECT_SERVICE || "http://127.0.0.1:8002"
process.env.AI_SERVICE = process.env.AI_SERVICE || "http://127.0.0.1:8004"
process.env.TERMINAL_SERVICE = process.env.TERMINAL_SERVICE || "http://127.0.0.1:8005"
process.env.PAYMENT_SERVICE = process.env.PAYMENT_SERVICE || "http://127.0.0.1:8006"

const waitForPort = (port, timeoutMs = 20000) =>
    new Promise((resolve, reject) => {
        const started = Date.now()
        const tryConnect = () => {
            const socket = net.connect(port, "127.0.0.1")
            socket.once("connect", () => {
                socket.destroy()
                resolve()
            })
            socket.once("error", () => {
                socket.destroy()
                if (Date.now() - started > timeoutMs) {
                    reject(new Error(`Timed out waiting for port ${port}`))
                } else {
                    setTimeout(tryConnect, 250)
                }
            })
        }
        tryConnect()
    })

const startRedis = () => {
    const redis = spawn(
        "redis-server",
        [
            "--port", "6379",
            "--bind", "127.0.0.1",
            "--save", "",
            "--appendonly", "no",
            "--maxmemory", "64mb",
            "--maxmemory-policy", "allkeys-lru",
        ],
        { stdio: "inherit" }
    )
    redis.on("error", (error) => console.error("redis-server error:", error.message))
    redis.on("exit", (code) => {
        if (!shuttingDown) console.error(`redis-server exited (${code})`)
    })
    return redis
}

let shuttingDown = false
const children = []

const run = (name, script, extraEnv = {}) => {
    const child = spawn(process.execPath, [script], {
        cwd: root,
        env: { ...process.env, ...extraEnv },
        stdio: "inherit",
    })

    child.on("exit", (code, signal) => {
        if (shuttingDown) return
        console.error(`${name} exited (${code ?? signal}); restarting in 2s`)
        setTimeout(() => {
            if (!shuttingDown) run(name, script, extraEnv)
        }, 2000)
    })

    children.push(child)
    return child
}

const redisProcess = startRedis()

try {
    await waitForPort(6379)
    console.log("redis ready on 127.0.0.1:6379")
} catch (error) {
    console.error("redis did not start:", error.message)
}

run("core", path.join(root, "proc-core.js"), { GATEWAY_PORT: gatewayPort })

// The AI service keeps its own process so a heavy request cannot stall the
// gateway, and it is the only consumer of the LangChain/OpenRouter stack.
run("ai", path.join(root, "services", "ai", "index.js"), { PORT: "8004" })

const shutdown = (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`received ${signal}; shutting down`)
    for (const child of children) {
        try { child.kill("SIGTERM") } catch {}
    }
    try { redisProcess.kill("SIGTERM") } catch {}
    setTimeout(() => process.exit(0), 5000)
}

process.on("SIGTERM", () => shutdown("SIGTERM"))
process.on("SIGINT", () => shutdown("SIGINT"))
