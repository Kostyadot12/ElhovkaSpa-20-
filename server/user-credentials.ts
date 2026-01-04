import { db } from "./db";
import { userYclientsCredentials, userTextbeeCredentials } from "@shared/schema";
import { eq } from "drizzle-orm";
import { decrypt } from "./encryption";

export interface DecryptedYClientsCredentials {
  login: string;
  password: string;
  userToken: string | null;
}

export interface DecryptedTextBeeCredentials {
  apiKey: string;
  deviceId: string;
}

export async function getUserYClientsCredentials(userId: string): Promise<DecryptedYClientsCredentials | null> {
  try {
    const creds = await db.select().from(userYclientsCredentials)
      .where(eq(userYclientsCredentials.userId, userId));
    
    if (creds.length === 0 || !creds[0].isConfigured) {
      return null;
    }
    
    const cred = creds[0];
    
    return {
      login: cred.loginEncrypted ? decrypt(cred.loginEncrypted) : "",
      password: cred.passwordEncrypted ? decrypt(cred.passwordEncrypted) : "",
      userToken: cred.userTokenEncrypted ? decrypt(cred.userTokenEncrypted) : null,
    };
  } catch (error) {
    console.error(`[UserCredentials] Failed to get YClients credentials for user ${userId}:`, error);
    return null;
  }
}

export async function getUserTextBeeCredentials(userId: string): Promise<DecryptedTextBeeCredentials | null> {
  try {
    const creds = await db.select().from(userTextbeeCredentials)
      .where(eq(userTextbeeCredentials.userId, userId));
    
    if (creds.length === 0 || !creds[0].isConfigured) {
      return null;
    }
    
    const cred = creds[0];
    
    return {
      apiKey: cred.apiKeyEncrypted ? decrypt(cred.apiKeyEncrypted) : "",
      deviceId: cred.deviceIdEncrypted ? decrypt(cred.deviceIdEncrypted) : "",
    };
  } catch (error) {
    console.error(`[UserCredentials] Failed to get TextBee credentials for user ${userId}:`, error);
    return null;
  }
}

export async function updateUserToken(userId: string, userToken: string): Promise<void> {
  const { encrypt } = await import("./encryption");
  
  await db.update(userYclientsCredentials)
    .set({
      userTokenEncrypted: encrypt(userToken),
      updatedAt: new Date(),
    })
    .where(eq(userYclientsCredentials.userId, userId));
}
