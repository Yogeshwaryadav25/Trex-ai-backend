
import razorpay from "../config/razorpay.js"
import Payment from "../models/payment.model.js"
import crypto from "crypto"
import { addCredits } from "../utils/updateCredits.js"

const Plans = {
    pro: {
        name: "pro",
        amount: 29900,
        credits: 500,
    },
    team: {
        name: "Team",
        amount: 79900,
        credits: 2000
    },
}

export const createOrder = async (req, res) => {
    try {
        const userId = req.headers["x-user-id"]
        if (!userId) {
            return res.status(400).json({ "message": "userid is not found" })
        }
        const { plan } = req.body
        const selectedPlan = Plans[plan]
        if (!selectedPlan) {
            return res.status(400).json({ "message": "plan is not found" })
        }
        const order = await razorpay.orders.create({
            amount: selectedPlan.amount,
            currency: "INR",
            receipt: `receipt-${Date.now()}`,
            notes: { userId, plan }
        })

        const newPayment = await Payment.create({
            userId,
            plan,
            credits:selectedPlan.credits,
            amount: selectedPlan.amount,
            razorpayOrderId: order.id,
            currency: "INR",
            status: "created"
        })

        return res.status(201).json({
            order: {
                id: order.id,
                amount: order.amount,
                currency: order.currency
            },
            plan: {
                name: selectedPlan.name,
                credits: selectedPlan.credits
            },
            key_id: process.env.RAZORPAY_KEY_ID


        })
    } catch (error) {
        return res.status(500).json({ message: `create order error${error}` })
    }
}

export const verify = async (req, res) => {
    try{
    const userId = req.headers["x-user-id"]
    if (!userId) {
        return res.status(400).json({ "message": "userid is not found" })
    }
    const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body
    if(!razorpay_order_id || !razorpay_payment_id || !razorpay_signature){
        return res.status(400).json({message:"razorpay_order_id,razorpay_payment_id,razorpay_signature not found" })
    }
    const paymentDoc =await Payment.findOne({
        razorpayOrderId:razorpay_order_id
    })
    if(!paymentDoc){
         return res.status(400).json({ "message": "payment  not found" })
    }

    if(paymentDoc.status=="paid"){
        return res.status(400).json({"message":"payment is already verified"})
    }
    const generatedSignature=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET).
    update(`${razorpay_order_id}|${razorpay_payment_id}` ).digest("hex")

    if(razorpay_signature!==generatedSignature){
        paymentDoc.status="failed"
        await paymentDoc.save()
         return res.status(400).json({ "message": "payment failed" })
    }
    paymentDoc.status="paid"
    paymentDoc.razorpayPaymentId=razorpay_payment_id
    await paymentDoc.save()

    await addCredits({userId,credits:paymentDoc.credits})
      
     return res.status(200).json({
        message:"payment verified"
     })

} catch (error){
     return res.status(500).json({ message: `verify payment error ${error}` })
}
}

