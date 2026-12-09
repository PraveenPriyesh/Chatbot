
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { SECRET } from "./middleware/auth.js";
import User from "./models/User.js";

// Track multiple browser tabs/devices for each user
const onlineUsers = new Map();

// Temporary call tracking
const activeCalls = new Map();
const userCalls = new Map();

// Normalize MongoDB user IDs to strings
function normalizeUserId(value) {
  if (!value) return "";

  if (typeof value === "object" && value._id) {
    return String(value._id);
  }

  return String(value);
}

function getOnlineUserIds() {
  return [...onlineUsers.entries()]
    .filter(([, sockets]) => sockets.size > 0)
    .map(([userId]) => userId);
}

function removeCall(callId) {
  const call = activeCalls.get(callId);

  if (!call) return;

  activeCalls.delete(callId);
  userCalls.delete(call.caller);
  userCalls.delete(call.callee);
}

export default function configureSocket(io) {
  // Authenticate every socket connection
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      if (!token) {
        return next(new Error("Unauthorized: Missing token"));
      }

      const decoded = jwt.verify(token, SECRET);

      const authenticatedId =
        decoded.userId ?? decoded.id ?? decoded._id;

      const userId = normalizeUserId(authenticatedId);

      if (!mongoose.isValidObjectId(userId)) {
        return next(new Error("Unauthorized: Invalid user ID"));
      }

      socket.userId = userId;

      next();
    } catch (error) {
      console.error("Socket authentication failed:", error.message);
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", socket => {
    const userId = socket.userId;

    // Every user's private room uses a normalized string ID
    socket.join(userId);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }

    onlineUsers.get(userId).add(socket.id);

    console.log("Socket connected:", {
      userId,
      socketId: socket.id
    });

    io.emit("presence:update", getOnlineUserIds());

    // Typing indicators
    socket.on("typing:start", ({ to } = {}) => {
      const recipientId = normalizeUserId(to);

      if (
        mongoose.isValidObjectId(recipientId) &&
        recipientId !== userId
      ) {
        socket.to(recipientId).emit("typing:update", {
          from: userId,
          typing: true
        });
      }
    });

    socket.on("typing:stop", ({ to } = {}) => {
      const recipientId = normalizeUserId(to);

      if (
        mongoose.isValidObjectId(recipientId) &&
        recipientId !== userId
      ) {
        socket.to(recipientId).emit("typing:update", {
          from: userId,
          typing: false
        });
      }
    });

    // Start an outgoing voice call
    socket.on("call:invite", async ({ to, offer } = {}) => {
      try {
        const recipientId = normalizeUserId(to);

        console.log("Incoming call invitation request:", {
          caller: userId,
          recipient: recipientId
        });

        if (
          !mongoose.isValidObjectId(recipientId) ||
          recipientId === userId ||
          !offer?.type ||
          !offer?.sdp
        ) {
          socket.emit("call:error", {
            message: "Invalid call request."
          });
          return;
        }

        const recipient = await User.findById(recipientId)
          .select("_id name");

        if (!recipient) {
          socket.emit("call:error", {
            message: "This user does not exist."
          });
          return;
        }

        if (userCalls.has(userId)) {
          socket.emit("call:error", {
            message: "You are already in a call."
          });
          return;
        }

        if (userCalls.has(recipientId)) {
          socket.emit("call:busy", {
            to: recipientId
          });
          return;
        }

        // Check all connected sockets in the recipient's private room
        const recipientSockets = await io
          .in(recipientId)
          .fetchSockets();

        console.log("Recipient socket check:", {
          recipient: recipientId,
          connectedSockets: recipientSockets.length
        });

        if (recipientSockets.length === 0) {
          socket.emit("call:unavailable", {
            to: recipientId
          });
          return;
        }

        const callId = randomUUID();

        const call = {
          callId,
          caller: userId,
          callee: recipientId,
          status: "ringing"
        };

        activeCalls.set(callId, call);
        userCalls.set(userId, callId);
        userCalls.set(recipientId, callId);

        // Deliver the incoming call to every recipient device
        io.to(recipientId).emit("call:incoming", {
          callId,
          from: userId,
          offer
        });

        console.log("Incoming call delivered:", {
          callId,
          from: userId,
          to: recipientId,
          connectedSockets: recipientSockets.length
        });

        socket.emit("call:ringing", {
          callId
        });

      } catch (error) {
        console.error("Call invite error:", error);

        socket.emit("call:error", {
          message: "Could not start the call."
        });
      }
    });

    // Accept an incoming call
    socket.on("call:accept", ({ callId, answer } = {}) => {
      const call = activeCalls.get(callId);

      if (
        !call ||
        call.callee !== userId ||
        call.status !== "ringing" ||
        !answer?.type ||
        !answer?.sdp
      ) {
        console.warn("Invalid call acceptance:", {
          userId,
          callId
        });
        return;
      }

      call.status = "connected";

      io.to(call.caller).emit("call:accepted", {
        callId,
        answer
      });

      console.log("Call accepted:", callId);
    });

    // Relay WebRTC ICE candidates
    socket.on(
      "call:ice-candidate",
      ({ callId, candidate } = {}) => {
        const call = activeCalls.get(callId);

        if (
          !call ||
          !candidate ||
          (call.caller !== userId &&
            call.callee !== userId)
        ) {
          return;
        }

        const otherUser =
          call.caller === userId
            ? call.callee
            : call.caller;

        io.to(otherUser).emit("call:ice-candidate", {
          callId,
          candidate
        });
      }
    );

    // Reject an incoming call
    socket.on("call:reject", ({ callId } = {}) => {
      const call = activeCalls.get(callId);

      if (!call || call.callee !== userId) {
        return;
      }

      io.to(call.caller).emit("call:rejected", {
        callId
      });

      console.log("Call rejected:", callId);

      removeCall(callId);
    });

    // End a call from either participant
    socket.on("call:end", ({ callId } = {}) => {
      const call = activeCalls.get(callId);

      if (
        !call ||
        (call.caller !== userId &&
          call.callee !== userId)
      ) {
        return;
      }

      const otherUser =
        call.caller === userId
          ? call.callee
          : call.caller;

      io.to(otherUser).emit("call:ended", {
        callId
      });

      console.log("Call ended:", callId);

      removeCall(callId);
    });

    // Handle socket disconnection
    socket.on("disconnect", () => {
      const userSockets = onlineUsers.get(userId);

      if (userSockets) {
        userSockets.delete(socket.id);

        if (userSockets.size === 0) {
          onlineUsers.delete(userId);
        }
      }

      console.log("Socket disconnected:", {
        userId,
        socketId: socket.id
      });

      // Only end calls when the user's final device disconnects
      const remainingSockets =
        io.sockets.adapter.rooms.get(userId)?.size || 0;

      if (remainingSockets === 0) {
        const callId = userCalls.get(userId);
        const call = activeCalls.get(callId);

        if (call) {
          const otherUser =
            call.caller === userId
              ? call.callee
              : call.caller;

          io.to(otherUser).emit("call:ended", {
            callId
          });

          console.log(
            "Call ended because user disconnected:",
            callId
          );

          removeCall(callId);
        }
      }

      io.emit("presence:update", getOnlineUserIds());
    });
  });
}
