import express from "express"
import dotenv from "dotenv"
dotenv.config()
import cors from "cors"
import morgan from "morgan"
import proxy from "express-http-proxy"
import cookieParser from "cookie-parser"
import { protect } from "./middleware/protect.js"
import { getCurrentUser } from "./controllers/user.controller.js"
import { proxyWithHeader } from "./utils/proxyWithHeader.js"
import http from "http"
import httpProxy from "http-proxy"

const port=process.env.PORT || 8000

const app=express()

const allowedOrigins=(process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin)=>origin.trim())
    .filter(Boolean)

const isLocalDevOrigin=(origin)=>/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)

app.use(cors({
   origin:(origin,callback)=>{
      // Allow same-origin/server-to-server requests and any allowlisted origin.
      // Localhost is always allowed so the local frontend can use the deployed API.
      if(!origin || allowedOrigins.includes(origin) || isLocalDevOrigin(origin)){
         return callback(null,true)
      }
      return callback(null,false)
   },
   credentials:true,
}))
app.use(cookieParser())
app.use(morgan("dev"))
const server = http.createServer(app)



app.use("/api/auth",proxy(process.env.AUTH_SERVICE || "http://localhost:8001"))
app.use("/api/project",protect,proxyWithHeader(process.env.PROJECT_SERVICE || "http://localhost:8002"))
app.use("/api/file",protect,proxyWithHeader(process.env.FILE_SERVICE || "http://localhost:8003"))
app.use("/api/ai",protect,proxyWithHeader(process.env.AI_SERVICE || "http://localhost:8004"))
app.use("/api/terminal",protect,proxy(process.env.TERMINAL_SERVICE || "http://localhost:8005"))
app.use("/api/payment",protect,proxyWithHeader(process.env.PAYMENT_SERVICE || "http://localhost:8006"))

app.get("/api/me",protect,getCurrentUser)

app.get("/",(req,res)=>{
    res.json({"message":"hello from gateway"})
})



const socketProxy=httpProxy.createProxyServer({
    target:process.env.TERMINAL_SERVICE || "http://localhost:8005",
    ws:true
})

app.use("/socket.io",(req,res)=>{
    socketProxy.web(req,res,{
        target:process.env.TERMINAL_SERVICE || "http://localhost:8005",
    })
})

server.on("upgrade",(req,socket,head)=>{
    if(req.url.startsWith("/socket.io")){
        socketProxy.ws(req,socket,head,{
         target:process.env.TERMINAL_SERVICE || "http://localhost:8005"   
        })
    }
})

server.listen(port,"0.0.0.0",()=>{
    console.log(`gateway started at ${port}`); 
})