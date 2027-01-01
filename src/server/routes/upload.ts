import { v2 as cloudinary } from "cloudinary";

import { HttpError } from "../lib/http";
import { authenticate, requireAdmin } from "../middleware/auth";
import { Router } from "../router";

export const uploadRouter = Router();

/**
 * Signs a direct browser-to-Cloudinary upload for images. Files never pass
 * through this app, and the API secret never leaves the server.
 */
uploadRouter.post("/signature", authenticate, requireAdmin, async (_req, res) => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new HttpError(503, "Uploads aren't configured on the server.");

  const timestamp = Math.round(Date.now() / 1000);
  const folder = "churro_academy";
  const signature = cloudinary.utils.api_sign_request({ timestamp, folder }, apiSecret);

  res.json({
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    apiKey,
    timestamp,
    folder,
    signature,
  });
});
