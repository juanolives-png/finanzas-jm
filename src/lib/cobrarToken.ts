// Token de los links públicos de pago (solo servidor).
import { randomBytes } from "node:crypto";

export const newToken = () => randomBytes(12).toString("base64url");
