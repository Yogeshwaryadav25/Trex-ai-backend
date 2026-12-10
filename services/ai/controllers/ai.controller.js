import { AIMessage, HumanMessage } from "@langchain/core/messages"
import { graph } from "../graph/graph.js"
import { tr } from "zod/v4/locales"
import { success } from "zod"
import { deductCredits } from "../utils/deductCredits.js"


const buildHistory = (history) => {
    if (!Array.isArray(history)) {
        return []
    }
    const recents = history.slice(-6)
    return recents.filter((recent) => recent?.content && (recent.role == "user" || recent.role == "assistant"))
        .map((msg) => {
            if (msg.role == "user") {
                return new HumanMessage(msg.content)
            }
            return new AIMessage(msg.content)
        })
}

const HEARTBEAT_INTERVAL_MS = 15000

const sendEvent = (res, type, data) => {
    if (res.writableEnded || res.destroyed) {
        return false
    }
    try {
        // Send the complete SSE frame in one write so a proxy never splits it.
        res.write(`event:${type}\ndata:${JSON.stringify(data || {})}\n\n`)
        return true
    } catch (error) {
        console.log(`SSE error:${error}`)
        return false
    }
}

// CloudFront / ALB / nginx drop a connection when no bytes flow for 30-60s.
// LLM and tool calls can easily take longer than that, so keep the stream alive
// while the agent is working.
const startHeartbeat = (res) => {
    const timer = setInterval(() => {
        if (res.writableEnded || res.destroyed) {
            clearInterval(timer)
            return
        }
        try {
            res.write(": keep-alive\n\n")
        } catch (error) {
            console.log(`SSE heartbeat error:${error}`)
            clearInterval(timer)
        }
    }, HEARTBEAT_INTERVAL_MS)
    timer.unref?.()
    return timer
}


export const chat = async (req, res) => {
    let disconnected = false
    let heartbeatTimer = null

    const stopHeartbeat = () => {
        if (heartbeatTimer) {
            clearInterval(heartbeatTimer)
            heartbeatTimer = null
        }
    }
    try {
        const { projectId, message, history = [] } = req.body
        const userId = req.headers["x-user-id"]


        if (!projectId) {
            return res.status(400).json({
                message: "project id not found"
            })
        }


        if (!message) {
            return res.status(400).json({
                message: "message not found"
            })
        }
        res.statusCode = 200
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8")
        res.setHeader("Cache-Control", "no-cache, no-transform")
        res.setHeader("Connection", "keep-alive")
        res.setHeader("X-Accel-Buffering", "no")
        res.flushHeaders?.()
        res.socket?.setNoDelay?.(true)

        heartbeatTimer = startHeartbeat(res)

        res.once("close", () => {
            disconnected = true
            stopHeartbeat()
            console.log("AI CLIENT DISCONNECTED")
        })

        sendEvent(res, "start", {
            success: true,
            message: "Ai started"
        })



        const graphData = graph({ projectId, userId })
        const messages = buildHistory(history)
        messages.push(
            new HumanMessage(message.trim())
        )
        const stream = await graphData.stream(
            {
                messages
            },
            {
                streamMode: "updates",
                recursionLimit: 40
            }
        )

         await deductCredits({userId,amount:10})

        let finalMessage = ""

        for await (const chunk of stream) {

            if (disconnected || res.writableEnded) break;

            if (chunk?.agent) {
                const agentMessages = chunk.agent?.messages
                const last = agentMessages[agentMessages.length - 1]
                if (!last) {
                    continue;
                }
                if (Array.isArray(last.tool_calls) && last.tool_calls?.length) {
                    for (const call of last.tool_calls) {
                        sendEvent(res, "tool_start", {
                            tool: call.name,
                            args: call.args || {}
                        })
                    }
                    continue;
                }
                let content = ""
                if (typeof last.content == "string") {
                    content = last.content
                } else if (Array.isArray(last.content)) {
                    content = last.content
                        .filter((item) => item.type == "text")
                        .map((item) => item.text).join("")
                }
                if (content) {
                    finalMessage = content
                    sendEvent(res, "message", { content })
                }
            }
            if (chunk.tools) {
                const toolMessages = chunk.tools?.messages || []
                for (const toolmessage of toolMessages) {
                    let result = toolmessage.content
                    try {
                        result = typeof result == "string" ? JSON.parse(result) : result
                    } catch (error) {
                        continue;
                    }
                    if (result?.operation) {
                        sendEvent(res, result.operation, result) 
                    }
                    
                }
            }
        }
        if (!disconnected &&
            !res.writableEnded
        ) {
            sendEvent(res, "done", {
                success: "true",
                message: finalMessage || "done"
            })
            res.end()
        }

    } catch (error) {
        console.log("AI STREAM ERROR:", error)
        if (disconnected) {
            return;
        }
        if (res.headersSent) {
            sendEvent(res, "error", {
                success: false,
                message:
                    error?.message ||
                    "AI request failed.",
            })
            if (!res.writableEnded) {
                res.end()
            }
            return;
        }
        return res.status(500).json({
            success: false,
            message:
                error?.message ||
                "Ai request failed"
        })
    } finally {
        stopHeartbeat()
    }
}