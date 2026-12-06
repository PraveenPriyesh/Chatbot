
import { Router } from "express";
import auth from "../middleware/auth.js";
import { users } from "./auth.js";

const router = Router();

router.get("/", auth, (req, res) => {
  const availableUsers = users
    .filter(user => user._id !== req.userId)
    .map(user => ({
      _id: user._id,
      name: user.name,
      email: user.email,
      lastSeen: user.lastSeen
    }));

  res.json(availableUsers);
});

export default router;
