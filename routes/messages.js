
import { Router } from "express";
import { randomUUID } from "node:crypto";
import auth from "../middleware/auth.js";

const router = Router();

// Temporary in-memory database
export const conversations = [];
export const messages = [];

function publicUser(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email
  };
}

// Get or create conversation and retrieve messages
router.get("/conversations/:userId", auth, (req, res) => {
  const otherId = req.params.userId;

  if (otherId === req.userId) {
    return res.status(400).json({
      message: "Cannot chat with yourself"
    });
  }

  let conversation = conversations.find(c =>
    c.participants.includes(req.userId) &&
    c.participants.includes(otherId)
  );

  if (!conversation) {
    conversation = {
      _id: randomUUID(),
      participants: [req.userId, otherId]
    };

    conversations.push(conversation);
  }

  const chatMessages = messages
    .filter(m => m.conversation === conversation._id)
    .map(m => {
      if (
        m.sender._id !== req.userId &&
        !m.readBy.includes(req.userId)
      ) {
        m.readBy.push(req.userId);
      }

      return m;
    });

  res.json({
    conversationId: conversation._id,
    messages: chatMessages
  });
});

// Send message
router.post("/", auth, (req, res) => {
  const { conversationId, text, imageUrl } = req.body;

  if (
    !conversationId ||
    (!text?.trim() && !imageUrl)
  ) {
    return res.status(400).json({
      message: "Message is empty"
    });
  }

  const conversation = conversations.find(
    c => c._id === conversationId
  );

  if (
    !conversation ||
    !conversation.participants.includes(req.userId)
  ) {
    return res.status(403).json({
      message: "Conversation not found"
    });
  }

  const sender = {
    _id: req.userId
  };

  const message = {
    _id: randomUUID(),
    conversation: conversationId,
    sender,
    text: text?.trim() || "",
    imageUrl: imageUrl || "",
    readBy: [req.userId],
    createdAt: new Date()
  };

  messages.push(message);

  const recipientId = conversation.participants.find(
    id => id !== req.userId
  );

  const responseMessage = {
    ...message,
    sender: {
      _id: req.userId
    }
  };

  req.app.get("io").to(recipientId).emit(
    "message:new",
    responseMessage
  );

  res.status(201).json(responseMessage);
});

// Mark messages as read
router.patch("/:id/read", auth, (req, res) => {
  const message = messages.find(
    m => m._id === req.params.id
  );

  if (!message) {
    return res.status(404).json({
      message: "Message not found"
    });
  }

  const conversation = conversations.find(
    c => c._id === message.conversation
  );

  if (
    !conversation ||
    !conversation.participants.includes(req.userId)
  ) {
    return res.status(403).json({
      message: "Not allowed"
    });
  }

  messages
    .filter(m =>
      m.conversation === message.conversation &&
      m.sender._id !== req.userId
    )
    .forEach(m => {
      if (!m.readBy.includes(req.userId)) {
        m.readBy.push(req.userId);
      }
    });

  const io = req.app.get("io");

  const senderId = message.sender._id;

  io.to(senderId).emit("message:read", {
    conversationId: message.conversation,
    readerId: req.userId
  });

  res.json({
    success: true
  });
});

export default router;
