import express, { response } from "express"
import dotenv from "dotenv"
import { ConnectDb } from "./config/db.js"
import http from "http"
import {Server} from "socket.io"
import os from "os"
import path from "path"
import { Socket } from "dgram"
import { json } from "stream/consumers"
import fs from "fs/promises"
import pty from "node-pty"
import { cwd, exitCode } from "process"
import redis from "../../shared/redis/redis.js"



dotenv.config()
const port=process.env.PORT || 8005
const app=express()
app.use(express.json())

const fileServiceUrl=process.env.FILE_SERVICE_URL || "http://localhost:8003"

const WORKSPACE_Root=path.join(os.tmpdir(),"Trex-ai")  

const SHELL=process.platform==="win32"?"powershell.exe":"bash"

const allowedOrigins=(process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin)=>origin.trim())
    .filter(Boolean)

const isLocalDevOrigin=(origin)=>/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)

const originAllowed=(origin)=>!origin || allowedOrigins.includes(origin) || isLocalDevOrigin(origin)

const getSessionCookie=(header)=>{
    const cookieHeader=header || ""
    const cookie=cookieHeader
        .split(";")
        .map((value)=>value.trim())
        .find((value)=>value.startsWith("session="))
    return cookie ? decodeURIComponent(cookie.slice("session=".length)) : undefined
}

const server=http.createServer(app)
const io=new Server(server,{
cors:{
    origin:(origin,callback)=>callback(null, originAllowed(origin)),
    credentials:true
}
})

io.use(async (Socket,next)=>{
    try{
        const sessionId=getSessionCookie(Socket.handshake.headers.cookie)
        if(!sessionId){
            return next(new Error("unauthorized"))
        }
        const rawSession=await redis.get(`sessionId-${sessionId}`)
        if(!rawSession){
            return next(new Error("unauthorized"))
        }
        Socket.data.user=JSON.parse(rawSession)
        return next()
    }catch(error){
        return next(new Error("unauthorized"))
    }
})

const sessions = new Map()

const send=(Socket,data)=>{
    if(!Socket.connected){
        return
    }
    Socket.emit("terminal:data",String(data || ""))
}

const safeName=(name)=>{
    if(!name || name==="." || name===".." || name.includes("/") || name.includes("\\")){
        throw new Error (`Invalid file/folder name:${name}`)
    }
    return name
}

const workspace=(projectId)=>{
    return path.join(WORKSPACE_Root,String(projectId))
}

const normaliseCols=(cols)=>{
    const value=Number(cols)
    if(!Number.isFinite(value)){
        return 80
    }
    return Math.max(20,Math.min(Math.floor(value),500))
}

const normaliseRows=(rows)=>{
    const value=Number(rows)
    if(!Number.isFinite(value)){
        return 30
    }
    return Math.max(5,Math.min(Math.floor(value),200))
}


const getTree=async(
   projectId,
   userId 
)=>{
    const url=`${fileServiceUrl}/tree/${projectId}`

    const response=await fetch(url,{
        headers:{
            "x-user-id":String(userId)
        }
    })

const text=await response.text()
let data={}
try {
    data=text?json.parse(text):{}
} catch (error) {
    data={message:text}
}
if(!response.ok){
    throw new Error(data?.message || `File service returned ${response.status}`);
}
console.log("TREE API STATUS:",response.status);
console.log("TREE API DATA:",JSON.stringify(data,null,2));
return Array.isArray(data)? data : []

}

const writeNodes=async (nodes,directory)=>{
    if(!Array.isArray(nodes))return;

    for(const node of nodes){
      const name=safeName(node.name)
      const target=path.join(directory,name)
      if(node.type==="folder"){
        await fs.mkdir(target,{recursive:true})
       await writeNodes(node.children || [],target)
        continue;
      }
      if(node.type==="file"){
        await fs.mkdir(path.dirname(target),{recursive:true})
        await fs.writeFile(target,node.content || "","utf8")
      }

    }
}

const syncProject=async(projectId,userId)=>{
    const tree=await getTree(projectId,userId)
    const root=workspace(projectId)

    await fs.mkdir(root,{recursive:true})

    if(tree.length==1 && tree[0]?.type=="folder"){
        await writeNodes(tree[0].children || [],root)
    }else{
        await writeNodes(tree,root)
    }
    return {
        tree,
        root
    }
}

io.on("connection",(Socket)=>{
    console.log("Terminal Connected",Socket?.id)

   Socket.on("terminal:init",async({projectId,cols=80,rows=30})=>{
    try {
         projectId=String(projectId)
         // The user identity comes from the authenticated Redis session, never
         // from the client payload. The gateway only proxies requests and the
         // terminal service verifies the session cookie on the handshake.
         const userId=String(Socket.data.user?._id || "")

         if(!projectId || !userId){
            throw new Error("project ID and user ID are required");
         }

         const existingSession=sessions.get(Socket.id)
         if(existingSession){
            try {
                existingSession.ptyProcess.kill()
            } catch (error) {}
            sessions.delete(Socket.id)
         }
         cols=normaliseCols(cols)
         rows=normaliseRows(rows)

         const {root}= await syncProject(projectId,userId)

         const ptyProcess=pty.spawn(
            SHELL,
            [],
            {
                name:"xterm-256color",
                cols,
                rows,
                cwd:root,
                env:{
                    // Never expose server secrets (database URIs, API keys,
                    // Firebase credentials) to the user shell.
                    PATH:process.env.PATH,
                    HOME:process.env.HOME || root,
                    TERM:process.env.TERM || "xterm-256color",
                    LANG:process.env.LANG || "C.UTF-8",
                    FORCE_COLOR:"1",
                }
            }
         )

         ptyProcess.onData((data)=>{
           send(Socket,data) 
         })

         ptyProcess.onExit(({exitCode})=>{
             send(Socket,`\r\nxlb[90m[shell exited: ${exitCode}]\x1b[om\r\n`)
             const session=sessions.get(Socket.id)
             if(session?.ptyProcess==ptyProcess){
                sessions.delete(Socket.id)
             }
         })

         sessions.set(Socket.id,{
            projectId,
            userId,
            cwd:root,
            ptyProcess
         })

         Socket.emit("terminal:ready",{cols,rows})

    } catch (error) {
        console.log("terminal:init error",error)
        send(Socket,`\r\n\x1b[31m${error.message}\x1b[0m\r\n`)
    }
   })

   Socket.on("terminal:write",(data)=>{
    const session=sessions.get(Socket.id)
    if(!session) return;
    session.ptyProcess.write(String(data))
   })

   Socket.on("terminal:resize",({cols,rows})=>{
     const session=sessions.get(Socket.id)
    if(!session) return;
    cols=Number(cols)
    rows=Number(rows)

    if(!isFinite(cols) || !Number.isFinite(rows)) return;
    cols=normaliseCols(cols)
    rows=normaliseRows(rows)
    session.ptyProcess.resize(cols,rows)
   })
   Socket.on("disconnect",()=>{
    console.log("terminal disconnected")
    const session = sessions.get(Socket.id)
    if(session){
        try {
            session.ptyProcess.kill()
        } catch (error) {}
        sessions.delete(Socket.id)
    }
   })
})

app.get("/health",(req,res)=>{
    return res.json({
        success:true,
        services:"terminal"
    })
})


server.listen(port,()=>{
    ConnectDb()
    console.log(`terminal service  started at ${port}`); 
})