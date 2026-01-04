import express, { type Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { authRouter } from "./auth";

const app = express();

// Trust proxy for Replit environment (needed for rate limiting)
app.set("trust proxy", 1);

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));

// Session configuration with PostgreSQL store
const PgSession = connectPgSimple(session);
const dbUrl = process.env.SHARED_DATABASE_URL || process.env.DATABASE_URL;
const sessionMiddleware = session({
  store: new PgSession({
    conString: dbUrl,
    tableName: "sessions",
    createTableIfMissing: true,
  }),
  name: "yclients_session",
  secret: process.env.SESSION_SECRET || "yclients-sms-default-secret-change-in-production",
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  },
});
app.use(sessionMiddleware);

// Auth routes (public)
app.use("/api/auth", authRouter);

// Protected API routes middleware
app.use("/api", (req, res, next) => {
  // Skip auth for public endpoints (exact path match for security)
  // Note: /auth/* endpoints are handled before this middleware via authRouter
  const publicPaths = [
    "/auth/login",
    "/auth/register", 
    "/auth/logout",
    "/auth/me",
    "/auth/credentials/yclients",
    "/auth/credentials/textbee",
    "/auth/complete-onboarding",
    "/health",
    "/textbee/webhook",
  ];
  
  // Check if current path (relative to /api) matches any public path exactly or is a prefix
  const relativePath = req.path;
  const isPublic = publicPaths.some(pub => relativePath === pub || relativePath.startsWith(pub + "/"));
  
  if (isPublic) {
    return next();
  }
  
  if (!req.session.userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  
  // Attach userId to request for downstream use
  (req as any).userId = req.session.userId;
  next();
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
