
import jwt from "jsonwebtoken";
import { SECRET } from "./middleware/auth.js";

const onlineUsers = new Map();

export default function configureSocket(io) {

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      const decoded = jwt.verify(token, SECRET);

      socket.userId = decoded.userId;

      next();

    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", socket => {

    const userId = socket.userId;

    socket.join(userId);

    onlineUsers.set(userId, socket.id);

    io.emit(
      "presence:update",
      [...onlineUsers.keys()]
    );

    // Typing started
    socket.on("typing:start", ({ to }) => {
      if (typeof to === "string") {
        socket.to(to).emit("typing:update", {
          from: userId,
          typing: true
        });
      }
    });

    // Typing stopped
    socket.on("typing:stop", ({ to }) => {
      if (typeof to === "string") {
        socket.to(to).emit("typing:update", {
          from: userId,
          typing: false
        });
      }
    });

    // User disconnected
    socket.on("disconnect", () => {

      if (onlineUsers.get(userId) === socket.id) {
        onlineUsers.delete(userId);
      }

      io.emit(
        "presence:update",
        [...onlineUsers.keys()]
      );

    });

  });
}
