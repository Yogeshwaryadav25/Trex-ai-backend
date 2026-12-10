import proxy from "express-http-proxy"

export const proxyWithHeader=(serviceUrl)=>{
    return proxy(serviceUrl,{
        // Keep the upstream response streaming. Buffering would hold the whole
        // SSE body (/api/ai/chat) until the AI finishes and make CloudFront time out.
        stream:true,
        proxyReqOptDecorator:(proxyReqOpts,req)=>{
            if(req.user){
                proxyReqOpts.headers["x-user-id"]=req.user?._id
            }
            return proxyReqOpts
        }
    })
}