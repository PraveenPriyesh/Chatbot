
import { randomUUID } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import auth, { SECRET } from "../middleware/auth.js";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const router = Router();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const usersFile = path.join(__dirname, "../data/users.json");

async function getUsers() {
  try {
    const data = await readFile(usersFile, "utf8");
    return JSON.parse(data);
  } catch (error) {
    if (error.code === "ENOENT") {
      await writeFile(usersFile, "[]");
      return [];
    }
    throw error;
  }
}

async function saveUsers(users) {
  await writeFile(usersFile, JSON.stringify(users, null, 2));
}

router.post("/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
      return res.status(400).json({
        message: "Enter valid details. Password must be at least 8 characters."
      });
    }

    const users = await getUsers();
    const normalizedEmail = email.toLowerCase().trim();

    if (users.find(user => user.email === normalizedEmail)) {
      return res.status(409).json({
        message: "Email already registered"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = {
      _id: randomUUID(),
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      lastSeen: new Date().toISOString()
    };

    users.push(user);
    await saveUsers(users);

    const token = jwt.sign(
      { userId: user._id },
      SECRET,
      { expiresIn: "7d" }
    );

    return res.status(201).json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Registration error:", error);
    return res.status(500).json({ message: "Registration failed" });
  }
});

router.post("/login", async (req, res) => {
  try {
    const email = req.body.email?.toLowerCase().trim();
    const users = await getUsers();

    const user = users.find(u => u.email === email);

    if (!user || !(await bcrypt.compare(
      req.body.password || "",
      user.password
    ))) {
      return res.status(401).json({
        message: "Incorrect email or password"
      });
    }

    const token = jwt.sign(
      { userId: user._id },
      SECRET,
      { expiresIn: "7d" }
    );

    return res.json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Login failed" });
  }
});

router.get("/me", auth, async (req, res) => {
  try {
    const users = await getUsers();
    const user = users.find(u => u._id === req.userId);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    return res.json({
      _id: user._id,
      name: user.name,
      email: user.email
    });

  } catch (error) {
    console.error("User lookup error:", error);
    return res.status(500).json({ message: "User lookup failed" });
  }
});

export default router;
