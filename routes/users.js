
import { Router } from "express";
import auth from "../middleware/auth.js";
import User from "../models/User.js";

const router = Router();

router.get("/", auth, async (req, res) => {
  try {
    const availableUsers = await User.find({
      _id: { $ne: req.userId }
    })
      .select("_id name email avatar lastSeen createdAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.json(availableUsers);

  } catch (error) {
    console.error("Users fetch error:", error);

    return res.status(500).json({
      message: "Failed to fetch users"
    });
  }
});

export default router;
