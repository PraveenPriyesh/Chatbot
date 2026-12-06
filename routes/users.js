
import { Router } from "express";
import auth from "../middleware/auth.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const router = Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const usersFile = path.join(__dirname, "../data/users.json");

async function getUsers() {
  const data = await readFile(usersFile, "utf8");
  return JSON.parse(data);
}

router.get("/", auth, async (req, res) => {
  try {
    const users = await getUsers();

    const availableUsers = users
      .filter(user => user._id !== req.userId)
      .map(user => ({
        _id: user._id,
        name: user.name,
        email: user.email,
        lastSeen: user.lastSeen
      }));

    res.json(availableUsers);

  } catch (error) {
    console.error("Users fetch error:", error);
    res.status(500).json({ message: "Failed to fetch users" });
  }
});

export default router;
