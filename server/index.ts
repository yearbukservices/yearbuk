import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { storage } from "./storage";
import { initializeDatabase } from "./initialize-database";
import { testCloudinaryConnection, deleteFromCloudinary, processPendingCloudinaryCleanups } from "./cloudinary-config";
import { sendEmail } from "./utils/sendEmail";
import { verifyAuthToken } from "./auth-token";

//CONSTANTS


const app = express();
app.use(express.json({
  limit: "25mb",
  verify: (req: any, _res, buffer) => { req.rawBody = Buffer.from(buffer); },
}));
app.use(express.urlencoded({ extended: false }));

// Remove direct static file access to uploads for security
// app.use('/public', express.static('public')); // REMOVED for security
// Only serve non-upload public files (like favicon, etc.)
app.use('/public', (req, res, next) => {
  // Block direct access to secure uploads (yearbooks only - memories are freely accessible)
  if (req.path.includes('/uploads/yearbooks/') || req.path.includes('/uploads/accreditation/')) {
    return res.status(403).json({ 
      message: 'Direct access to secure content is not allowed. Please use secure image endpoints.' 
    });
  }
  // Allow other public files including memories
  express.static('public')(req, res, next);
});

// Serve memory images directly (they are freely accessible)
app.use('/uploads/memories', express.static('public/uploads/memories'));


// All authenticated API requests must carry a signed, expiring token.
// The database ID is deliberately never accepted as a bearer credential.
app.use(async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return next();
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Invalid authentication token" });
  }

  const token = authHeader.slice(7).trim();
  const claims = verifyAuthToken(token);
  if (!claims) {
    return res.status(401).json({ message: "Session expired or invalid. Please log in again." });
  }

  try {
    const user = await storage.getUserById(claims.userId);
    if (!user || user.userType === "deleted" || user.role === "deleted") {
      return res.status(401).json({ message: "This account is no longer available" });
    }

    const currentVersion = Number(user.authVersion ?? 0);
    if (currentVersion !== claims.authVersion) {
      return res.status(401).json({ message: "Session expired. Please log in again." });
    }

    // <img> requests cannot attach the app's bearer header. A short-lived,
    // HttpOnly cookie lets the protected image route revalidate the same
    // signed session without exposing a reusable image URL.
    res.cookie("yearbook_image_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/yearbook-page-image",
      maxAge: 5 * 60 * 1000,
    });
    res.cookie("yearbook_legacy_image_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/secure-image/yearbooks",
      maxAge: 5 * 60 * 1000,
    });

    // Preserve the verified identity for routes that need the full user
    // record. Older handlers still consume the translated internal user ID.
    req.authenticatedUser = user;
    req.headers.authorization = `Bearer ${claims.userId}`;
    req.headers["x-auth-version"] = String(currentVersion);
    next();
  } catch (error) {
    console.error("Auth session validation error:", error);
    res.status(500).json({ message: "Unable to validate session" });
  }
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
  // Initialize database tables and default data
  await initializeDatabase();
  
  // Test Cloudinary connection
  await testCloudinaryConnection();

  // Durable Cloudinary cleanup worker. Jobs are stored in PostgreSQL, claimed
  // with SKIP LOCKED, and automatically become claimable again if a process
  // crashes and leaves a stale lock behind.
  let cloudinaryCleanupRunning = false;
  const runCloudinaryCleanupQueue = async () => {
    if (cloudinaryCleanupRunning) return;
    cloudinaryCleanupRunning = true;
    try {
      await processPendingCloudinaryCleanups(10);
    } catch (error) {
      console.error("Error processing persistent Cloudinary cleanup queue:", error);
    } finally {
      cloudinaryCleanupRunning = false;
    }
  };

  await runCloudinaryCleanupQueue();
  setInterval(runCloudinaryCleanupQueue, 60 * 1000);
  
  // Background job: remind and remove registrations that never verify their email.
  // The deadline is anchored to createdAt; resending a verification link never extends it.
  const cleanupUnverifiedRegistrations = async () => {
    const now = new Date();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const REMINDER_7_DAYS = 7 * DAY_MS;
    const REMINDER_14_DAYS = 14 * DAY_MS;
    const DELETE_AFTER = 30 * DAY_MS;

    const reminderEmail = (name: string, daysRemaining: number) => {
      const deadlineText = daysRemaining === 23
        ? "You have 23 days left to verify your email address."
        : "You have 16 days left to verify your email address.";
      return `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:32px 24px;color:#172033;background:#ffffff;">
          <h2 style="color:#123b70;margin:0 0 18px;">Complete your Yearbuk registration</h2>
          <p>Hello ${name || "there"},</p>
          <p>Your Yearbuk registration is still waiting for email verification. ${deadlineText}</p>
          <p>Please use the verification link in the original email. If it has expired, contact Yearbuk support for assistance.</p>
          <p>If you do not verify within 30 days of creating your account, your unverified registration and its associated registration data will be permanently deleted.</p>
          <p style="margin-top:28px;">— The Yearbuk Team</p>
        </div>`;
    };

    try {
      const [allUsers, allSchools] = await Promise.all([
        storage.getAllUsers(),
        storage.getAllSchools(),
      ]);

      for (const user of allUsers) {
        if (user.userType !== "viewer" || user.isEmailVerified || !user.email || !user.createdAt) continue;
        const age = now.getTime() - new Date(user.createdAt).getTime();
        if (age < 0) continue;

        if (age >= DELETE_AFTER) {
          try {
            const deleted = await storage.deleteUnverifiedViewer(user.id);
            if (deleted) console.log(`Deleted unverified viewer registration ${user.id} after 30 days.`);
          } catch (error) {
            console.error(`Could not delete unverified viewer registration ${user.id}; it will be retried:`, error);
          }
          continue;
        }

        if (age >= REMINDER_14_DAYS && !user.verificationReminder14SentAt) {
          const result = await sendEmail(
            user.email,
            "Reminder: verify your Yearbuk account",
            reminderEmail(user.firstName, 16)
          );
          if (result.success) {
            await storage.updateUser(user.id, { verificationReminder14SentAt: now });
          }
        } else if (age >= REMINDER_7_DAYS && !user.verificationReminder7SentAt) {
          const result = await sendEmail(
            user.email,
            "Action needed: verify your Yearbuk account",
            reminderEmail(user.firstName, 23)
          );
          if (result.success) {
            await storage.updateUser(user.id, { verificationReminder7SentAt: now });
          }
        }
      }

      for (const school of allSchools) {
        // Only pending registrations that have never verified are eligible.
        // Verified schools awaiting super-admin approval are explicitly excluded.
        if (school.approvalStatus !== "pending" || school.isEmailVerified || !school.createdAt || !school.email) continue;
        const age = now.getTime() - new Date(school.createdAt).getTime();
        if (age < 0) continue;

        if (age >= DELETE_AFTER) {
          try {
            const deleted = await storage.deleteSchool(school.id);
            if (deleted) {
              if (school.accreditationCloudinaryId) {
                await deleteFromCloudinary(school.accreditationCloudinaryId);
              }
              console.log(`Deleted unverified school registration ${school.id} after 30 days.`);
            }
          } catch (error) {
            console.error(`Could not delete unverified school registration ${school.id}; it will be retried:`, error);
          }
          continue;
        }

        if (age >= REMINDER_14_DAYS && !school.verificationReminder14SentAt) {
          const result = await sendEmail(
            school.email,
            "Reminder: verify your Yearbuk school registration",
            reminderEmail(school.name, 16)
          );
          if (result.success) {
            await storage.updateSchool(school.id, { verificationReminder14SentAt: now });
          }
        } else if (age >= REMINDER_7_DAYS && !school.verificationReminder7SentAt) {
          const result = await sendEmail(
            school.email,
            "Action needed: verify your Yearbuk school registration",
            reminderEmail(school.name, 23)
          );
          if (result.success) {
            await storage.updateSchool(school.id, { verificationReminder7SentAt: now });
          }
        }
      }
    } catch (error) {
      console.error("Error processing unverified registration lifecycle:", error);
    }
  };

  // Run once at startup, then hourly. Persisted reminder timestamps prevent repeat emails.
  await cleanupUnverifiedRegistrations();
  setInterval(cleanupUnverifiedRegistrations, 60 * 60 * 1000);

  // Background job: Clean up expired upload code notifications every 30 minutes
  const cleanupExpiredNotifications = async () => {
    try {
      const allNotifications = await storage.getAllNotifications();
      const now = new Date();
      
      let deletedCount = 0;
      for (const notification of allNotifications) {
        if (notification.type === 'upload_code_created' && notification.expiresAt) {
          const expiryDate = new Date(notification.expiresAt);
          if (expiryDate < now) {
            await storage.deleteNotification(notification.id);
            deletedCount++;
          }
        }
      }
      
      if (deletedCount > 0) {
        console.log(`Cleaned up ${deletedCount} expired upload code notifications`);
      }
    } catch (error) {
      console.error('Error cleaning up expired notifications:', error);
    }
  };
  
  // Run cleanup immediately on startup
  await cleanupExpiredNotifications();
  
  // Schedule cleanup every 30 minutes
  setInterval(cleanupExpiredNotifications, 30 * 60 * 1000);

  // Background job: Permanently remove upload links 24 hours after expiry
  const cleanupExpiredUploadLinks = async () => {
    try {
      const deletedCount = await storage.deleteExpiredPublicUploadLinks();
      if (deletedCount > 0) {
        console.log(`Cleaned up ${deletedCount} upload links expired for more than 24 hours`);
      }
    } catch (error) {
      console.error('Error cleaning up expired upload links:', error);
    }
  };

  // Run cleanup immediately on startup and then every 30 minutes
  await cleanupExpiredUploadLinks();
  setInterval(cleanupExpiredUploadLinks, 30 * 60 * 1000);
  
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
  const nodeEnv = process.env.NODE_ENV || "development";
  if (nodeEnv === "development") {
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
