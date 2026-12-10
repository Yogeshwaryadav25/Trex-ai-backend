import { app } from "../config/firebase.js"
import { getAuth } from "firebase-admin/auth"
import User from "../models/user.model.js"
import crypto from "crypto"
import redis from "../../../shared/redis/redis.js"

const isSecureRequest=(req)=>{
    const forwardedProto=req.headers["x-forwarded-proto"]
    return req.secure || (typeof forwardedProto==="string" && forwardedProto.split(",")[0].trim()==="https")
}

const getSessionCookie=(req)=>{
    if(req.cookies?.session){
        return req.cookies.session
    }
    const cookieHeader=req.headers.cookie || ""
    const sessionCookie=cookieHeader
        .split(";")
        .map((cookie)=>cookie.trim())
        .find((cookie)=>cookie.startsWith("session="))
    return sessionCookie ? decodeURIComponent(sessionCookie.slice("session=".length)) : undefined
}

export const login = async (req, res) => {
    try {
        const { token } = req.body
        const decoded = await getAuth(app).verifyIdToken(token);

        let user = await User.findOne({
            firebaseUid: decoded.uid
        })
        if (!user) {
            user = await User.create({
                firebaseUid: decoded.uid,
                name: decoded.name,
                email: decoded.email,
                avatar: decoded.picture
            })
        }

        const sessionId = crypto.randomUUID()
        await redis.set(`user-session-${user._id}`,sessionId, "EX", 7 * 24 * 60 * 60)

        await redis.set(`sessionId-${sessionId}`, JSON.stringify({
            name: user.name,
            _id: user._id,
            email: user.email,
            avatar: user.avatar,
            credits:user.credits
        }), "EX", 7 * 24 * 60 * 60)


        const secure=isSecureRequest(req)
        res.cookie("session", sessionId, {
            httpOnly: true,
            secure,
            // Cross-site cookies (frontend and API on different domains) require
            // SameSite=None, which is only valid together with Secure.
            sameSite: secure ? "none" : "lax",
            path: "/",
            maxAge: 7 * 24 * 60 * 60 * 1000
        })
        return res.status(200).json(user)

    } catch (error) {
        return res.status(500).json({ message: `login error ${error}` })
    }
}

export const logout = async (req, res) => {
    try {
        const sessionId = getSessionCookie(req)

        if(sessionId){
            await redis.del(`sessionId-${sessionId}`)
        }

        const secure=isSecureRequest(req)
        res.clearCookie("session",{
            httpOnly: true,
            secure,
            sameSite: secure ? "none" : "lax",
            path: "/"
        })

        return res.status(200).json({message:"Logout successfully"})

    } catch (error) {
return res.status(500).json({ message: `logout error ${error}`})
    }
}

export const deductCredits=async (req,res)=>{
try {
    const {userId,amount}=req.body
    if(!userId){
        return res.status(401).json({message:"userId not found"})
    }
   const user= await User.findOneAndUpdate(
        {_id:userId,credits:{$gte:amount}},
        {
            $inc:{
                credits:-amount
            }
        },{returnDocument:"after"}).select("credits")

        if(!user){
            return res.status(401).json({message:"insufficient credits"})
        }
        const sessionId=await redis.get(`user-session-${userId}`)
         await redis.set(`sessionId-${sessionId}`, JSON.stringify({
            name: user.name,
            _id: user._id,
            email: user.email,
            avatar: user.avatar,
            credits:user.credits
        }), "EX", 7 * 24 * 60 * 60)

    return res.status(200).json({credits:user.credits})
} catch (error) {
    return res.status(500).json({ message: `deduct credits ${error}`})
}
}


export const addCredits=async (req,res)=>{
try {
    const {userId,credits}=req.body
    if(!userId){
        return res.status(401).json({message:"userId not found"})
    }
    const user=await User.findById(userId)
   
        if(!user){
            return res.status(401).json({message:"user not found"})
        }
        user.credits=(user.credits || 0) + Number (credits)
       await user.save()
        const sessionId=await redis.get(`user-session-${userId}`)
         await redis.set(`sessionId-${sessionId}`, JSON.stringify({
            name: user.name,
            _id: user._id,
            email: user.email,
            avatar: user.avatar,
            credits:user.credits
        }), "EX", 7 * 24 * 60 * 60)

    return res.status(200).json(user.credits)
} catch (error) {
    return res.status(500).json({ message: `add credits ${error}`})
}
}
