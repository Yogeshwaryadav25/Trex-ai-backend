import { initializeApp,cert } from "firebase-admin";

let serviceAccount

try {
    // Used for local development and Docker builds that bundle the file.
    serviceAccount = (await import("../serviceAccountKey.json", { with: { type: "json" } })).default
} catch (error) {
    // Used in production where the key is provided as a secret env var.
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    } else {
        throw new Error("Firebase service account not found. Provide serviceAccountKey.json or the FIREBASE_SERVICE_ACCOUNT environment variable.")
    }
}

export const app=initializeApp(
    {
        credential: cert(serviceAccount)
    }
)