import { Router, Request, Response, NextFunction } from "express";
import { db } from "./db";
import { users, userYclientsCredentials, userTextbeeCredentials } from "@shared/schema";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { encrypt } from "./encryption";

const router = Router();

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

const BCRYPT_ROUNDS = 12;

async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return bcrypt.compare(password, storedHash);
}

function generateUserId(): string {
  return crypto.randomUUID();
}

router.post("/register", async (req: Request, res: Response) => {
  try {
    const { email, password, name } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }

    const emailLower = email.toLowerCase().trim();
    const existing = await db.select().from(users).where(eq(users.email, emailLower));
    
    if (existing.length > 0) {
      return res.status(400).json({ error: "User with this email already exists" });
    }

    const userId = generateUserId();
    const passwordHash = await hashPassword(password);

    await db.insert(users).values({
      id: userId,
      email: emailLower,
      passwordHash,
      name: name || emailLower.split("@")[0],
      isActive: true,
      onboardingComplete: false,
    });

    req.session.userId = userId;

    res.json({
      success: true,
      user: {
        id: userId,
        email: emailLower,
        name: name || emailLower.split("@")[0],
        onboardingComplete: false,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const emailLower = email.toLowerCase().trim();
    const userList = await db.select().from(users).where(eq(users.email, emailLower));

    if (userList.length === 0) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const user = userList[0];

    if (!user.isActive) {
      return res.status(401).json({ error: "Account is deactivated" });
    }

    if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    req.session.userId = user.id;

    res.json({
      success: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        onboardingComplete: user.onboardingComplete,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/logout", (req: Request, res: Response) => {
  req.session.destroy((err: Error | null) => {
    if (err) {
      console.error("Logout error:", err);
      return res.status(500).json({ error: "Logout failed" });
    }
    res.clearCookie("yclients_session", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });
    res.json({ success: true });
  });
});

router.get("/me", async (req: Request, res: Response) => {
  try {
    if (!req.session.userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const userList = await db.select().from(users).where(eq(users.id, req.session.userId));

    if (userList.length === 0) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: "User not found" });
    }

    const user = userList[0];

    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      onboardingComplete: user.onboardingComplete,
    });
  } catch (error) {
    console.error("Get user error:", error);
    res.status(500).json({ error: "Failed to get user" });
  }
});

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  req.userId = req.session.userId;
  next();
}

// YClients Credentials endpoints
router.get("/credentials/yclients", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const creds = await db.select().from(userYclientsCredentials)
      .where(eq(userYclientsCredentials.userId, req.userId!));
    
    if (creds.length === 0) {
      return res.json({ isConfigured: false });
    }
    
    const cred = creds[0];
    res.json({
      isConfigured: cred.isConfigured,
      hasPartnerToken: !!cred.partnerTokenEncrypted,
      hasUserToken: !!cred.userTokenEncrypted,
      hasLogin: !!cred.loginEncrypted,
    });
  } catch (error) {
    console.error("Get YClients credentials error:", error);
    res.status(500).json({ error: "Failed to get credentials" });
  }
});

router.post("/credentials/yclients", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { login, password } = req.body;
    
    if (!login || !password) {
      return res.status(400).json({ error: "Введите логин и пароль" });
    }
    
    // Use server-side Partner Token
    const partnerToken = process.env.YCLIENTS_PARTNER_TOKEN;
    if (!partnerToken) {
      console.error("YCLIENTS_PARTNER_TOKEN not configured on server");
      return res.status(500).json({ error: "Ошибка конфигурации сервера" });
    }
    
    // Authenticate with YClients API to get user token
    const axios = (await import("axios")).default;
    let userToken: string;
    let userName: string = "";
    
    try {
      const authResponse = await axios.post(
        "https://api.yclients.com/api/v1/auth",
        { login, password },
        {
          headers: {
            "Accept": "application/vnd.yclients.v2+json",
            "Authorization": `Bearer ${partnerToken}`,
            "Content-Type": "application/json",
          },
        }
      );
      
      if (!authResponse.data.success || !authResponse.data.data?.user_token) {
        const apiMessage = authResponse.data.meta?.message;
        return res.status(401).json({ error: apiMessage || "Неверный логин или пароль YClients" });
      }
      
      userToken = authResponse.data.data.user_token;
      userName = authResponse.data.data.name || "";
      console.log(`[YClients Auth] User authenticated: ${userName}`);
    } catch (authError: any) {
      console.error("YClients auth error:", authError.response?.data || authError.message);
      const apiMessage = authError.response?.data?.meta?.message;
      return res.status(401).json({ error: apiMessage || "Неверный логин или пароль YClients" });
    }
    
    // Encrypt credentials for storage
    const loginEncrypted = encrypt(login);
    const passwordEncrypted = encrypt(password);
    const userTokenEncrypted = encrypt(userToken);
    
    // Upsert credentials
    const existing = await db.select().from(userYclientsCredentials)
      .where(eq(userYclientsCredentials.userId, req.userId!));
    
    if (existing.length > 0) {
      await db.update(userYclientsCredentials)
        .set({
          loginEncrypted,
          passwordEncrypted,
          userTokenEncrypted,
          isConfigured: true,
          updatedAt: new Date(),
        })
        .where(eq(userYclientsCredentials.userId, req.userId!));
    } else {
      await db.insert(userYclientsCredentials).values({
        userId: req.userId!,
        loginEncrypted,
        passwordEncrypted,
        userTokenEncrypted,
        isConfigured: true,
      });
    }
    
    res.json({ success: true, userName });
  } catch (error) {
    console.error("Save YClients credentials error:", error);
    res.status(500).json({ error: "Failed to save credentials" });
  }
});

// TextBee Credentials endpoints
router.get("/credentials/textbee", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const creds = await db.select().from(userTextbeeCredentials)
      .where(eq(userTextbeeCredentials.userId, req.userId!));
    
    if (creds.length === 0) {
      return res.json({ isConfigured: false });
    }
    
    const cred = creds[0];
    res.json({
      isConfigured: cred.isConfigured,
      hasApiKey: !!cred.apiKeyEncrypted,
      hasDeviceId: !!cred.deviceIdEncrypted,
    });
  } catch (error) {
    console.error("Get TextBee credentials error:", error);
    res.status(500).json({ error: "Failed to get credentials" });
  }
});

router.post("/credentials/textbee", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { apiKey, deviceId } = req.body;
    
    if (!apiKey || !deviceId) {
      return res.status(400).json({ error: "API key and device ID are required" });
    }
    
    // Encrypt credentials
    const apiKeyEncrypted = encrypt(apiKey);
    const deviceIdEncrypted = encrypt(deviceId);
    
    // Upsert credentials
    const existing = await db.select().from(userTextbeeCredentials)
      .where(eq(userTextbeeCredentials.userId, req.userId!));
    
    if (existing.length > 0) {
      await db.update(userTextbeeCredentials)
        .set({
          apiKeyEncrypted,
          deviceIdEncrypted,
          isConfigured: true,
          updatedAt: new Date(),
        })
        .where(eq(userTextbeeCredentials.userId, req.userId!));
    } else {
      await db.insert(userTextbeeCredentials).values({
        userId: req.userId!,
        apiKeyEncrypted,
        deviceIdEncrypted,
        isConfigured: true,
      });
    }
    
    res.json({ success: true });
  } catch (error) {
    console.error("Save TextBee credentials error:", error);
    res.status(500).json({ error: "Failed to save credentials" });
  }
});

// Complete onboarding
router.post("/complete-onboarding", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await db.update(users)
      .set({ onboardingComplete: true, updatedAt: new Date() })
      .where(eq(users.id, req.userId!));
    
    res.json({ success: true });
  } catch (error) {
    console.error("Complete onboarding error:", error);
    res.status(500).json({ error: "Failed to complete onboarding" });
  }
});

// Change password
router.post("/change-password", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body;
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Введите текущий и новый пароль" });
    }
    
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Пароль должен быть минимум 6 символов" });
    }
    
    const [user] = await db.select().from(users).where(eq(users.id, req.userId!));
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }
    
    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) {
      return res.status(400).json({ error: "Неверный текущий пароль" });
    }
    
    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    await db.update(users)
      .set({ passwordHash: newPasswordHash, updatedAt: new Date() })
      .where(eq(users.id, req.userId!));
    
    res.json({ success: true });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ error: "Не удалось изменить пароль" });
  }
});

export const authRouter = router;
