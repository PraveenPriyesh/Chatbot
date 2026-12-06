
import { Router } from "express";
import auth from "../middleware/auth.js";
import User from "../models/User.js";

const router = Router();

const ADMIN_EMAIL = "praveenpriyesh@gmail.com";

router.get("/", auth, async (req, res) => {
  try {
    const loggedInUser = await User.findById(req.userId);

    if (!loggedInUser) {
      return res.status(404).json({
        message: "User not found"
      });
    }

    if (loggedInUser.email.toLowerCase() !== ADMIN_EMAIL) {
      return res.json([]);
    }

    const availableUsers = await User.find()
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
