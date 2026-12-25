import { createHash, randomBytes } from "node:crypto";
import {
  Router,
  type Request,
  type Response,
  type RequestHandler,
} from "express";
import { parse } from "cookie";
import { rateLimit } from "express-rate-limit";
import * as argon from "argon2";
import {
  credentials,
  signup,
  sessionProfile,
  editProfile,
  profile,
  tokenResponse,
  type Preferences,
} from "@twiggy/shared";
import { config } from "./config.js";
import { User, Confirmation, Cart } from "./models.js";
import { reviewCart, type Identity } from "./ownership.js";
import { transcribe } from "./genie/transcribe.js";

const production = process.env.NODE_ENV === "production";
if (production && !config.WEB_ORIGIN?.startsWith("https://"))
  throw new Error("Set HTTPS WEB_ORIGIN");
export const origins = new Set(
  config.WEB_ORIGIN
    ? [config.WEB_ORIGIN]
    : ["http://localhost:5173", "http://127.0.0.1:5173"],
);
const cookieName = production ? "__Host-twiggy" : "twiggy";
const cookieOptions = {
  path: "/",
  secure: production,
  httpOnly: true,
  sameSite: "strict",
} as const;
const sessionMs = 8 * 3600000;
const secret = () => randomBytes(32).toString("base64url");
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const tokenFields = (token: string) => ({
  tokenHash: digest(token),
  tokenExpiresAt: new Date(Date.now() + 86400000),
});
const sessionFields = (token: string) => ({
  sessionHash: digest(token),
  sessionExpiresAt: new Date(Date.now() + sessionMs),
});
const passwordHash = (password: string) =>
  argon.hash(password, {
    type: argon.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
const dummy = passwordHash(secret());
const limit = (max: number) =>
  rateLimit({
    windowMs: 60000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "RATE_LIMITED" },
  });
const fail = (res: Response, status: number, error: string) => {
  res.status(status).json({ error });
};
function present(u: Identity) {
  return sessionProfile.parse({
    name: u.name,
    email: u.email,
    address: u.toObject().address,
    diet: u.diet,
    city: u.city,
    allergens: u.allergens,
    budget: u.budget,
    revision: u.revision,
  });
}
function signIn(res: Response, user: Identity, session: string) {
  res
    .cookie(cookieName, session, { ...cookieOptions, maxAge: sessionMs })
    .json({ user: present(user) });
}
export function sessionCookie(req: Request) {
  return parse(req.headers.cookie ?? "")[cookieName] ?? "";
}
export function sessionFilter(req: Request) {
  const raw = parse(req.headers.cookie ?? "")[cookieName];
  if (!raw || !/^[-\w]{43}$/.test(raw)) return null;
  return { sessionHash: digest(raw), sessionExpiresAt: { $gt: new Date() } };
}
export async function bearerUser(req: Request) {
  const token = /^Bearer ([\w-]{43})$/i.exec(
    req.headers.authorization ?? "",
  )?.[1];
  return token
    ? User.findOne({
        tokenHash: digest(token),
        tokenExpiresAt: { $gt: new Date() },
      })
    : null;
}
export function authenticated(
  handler: (user: Identity, req: Request, res: Response) => Promise<void>,
  commerce = false,
): RequestHandler {
  return async (req, res) => {
    const filter = sessionFilter(req);
    const user =
      commerce && req.headers.authorization !== undefined
        ? await bearerUser(req)
        : filter && (await User.findOne(filter));
    if (!user) return fail(res, 401, "UNAUTHENTICATED");
    if ((!commerce || req.method !== "GET") && Object.keys(req.query).length)
      return fail(res, 400, "INVALID_REQUEST");
    await handler(user, req, res);
  };
}
export const api = Router();
api.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
const centers: Record<Preferences["city"], [number, number]> = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
api.post("/eval/token", limit(120), async (req, res) => {
  const parsed = profile.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "INVALID_PROFILE");
  const token = secret();
  const [lat, lng] = centers[parsed.data.city];
  await User.create({
    ...parsed.data,
    syntheticAddress: true,
    address: { line: "Evaluation point, " + parsed.data.city, lat, lng },
    ...tokenFields(token),
  });
  res.json(tokenResponse.parse({ token }));
});
api.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    (origin && !origins.has(origin)) ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return fail(res, 403, "ORIGIN_DENIED");
  next();
});
api.get(
  "/genie/voice",
  authenticated(async (_user, _req, res) => {
    res.json({ available: Boolean(process.env.GROQ_API_KEY) });
  }),
);
api.post(
  "/genie/transcribe/:lang",
  limit(10),
  authenticated(async (_user, req, res) => {
    await transcribe(req, res);
  }),
);
api.use((req, res, next) => {
  if (!["GET", "HEAD"].includes(req.method) && !req.is("application/json"))
    return fail(res, 415, "JSON_REQUIRED");
  next();
});
api.use("/auth", limit(90));
api.post("/auth/signup", limit(10), async (req, res) => {
  const parsed = signup.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "INVALID_SIGNUP");
  const { password, ...data } = parsed.data;
  const session = secret();
  const user = await User.create({
    ...data,
    passwordHash: await passwordHash(password),
    ...sessionFields(session),
  });
  signIn(res.status(201), user, session);
});
api.post("/auth/login", limit(15), async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "INVALID_LOGIN");
  const { email, password } = parsed.data;
  const user = await User.findOne({ email }).select("+passwordHash");
  const ok = await argon.verify(user?.passwordHash ?? (await dummy), password);
  if (!user || !ok) return fail(res, 401, "INVALID_CREDENTIALS");
  const session = secret();
  const fresh = await User.findOneAndUpdate(
    { _id: user._id, email },
    { $set: sessionFields(session) },
    { returnDocument: "after" },
  );
  if (!fresh) return fail(res, 401, "INVALID_CREDENTIALS");
  signIn(res, fresh, session);
});
api.get(
  "/auth/session",
  authenticated(async (user, _req, res) => {
    res.json({ user: present(user) });
  }),
);
api.post(
  "/auth/logout",
  authenticated(async (user, req, res) => {
    await User.updateOne(
      { _id: user._id, ...sessionFilter(req) },
      {
        $unset: {
          sessionHash: 1,
          sessionExpiresAt: 1,
          tokenHash: 1,
          tokenExpiresAt: 1,
        },
      },
    );
    res.clearCookie(cookieName, cookieOptions).status(204).end();
  }),
);
api.post(
  "/auth/mcp-token",
  limit(10),
  authenticated(async (user, req, res) => {
    const token = secret();
    const result = await User.updateOne(
      { _id: user._id, ...sessionFilter(req) },
      { $set: tokenFields(token) },
    );
    if (!result.matchedCount) return fail(res, 401, "UNAUTHENTICATED");
    res.json({ token });
  }),
);
api.patch(
  "/profile",
  limit(20),
  authenticated(async (user, req, res) => {
    const parsed = editProfile.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "INVALID_PROFILE");
    const { revision, currentPassword, confirmRestrictionsChange, ...changes } =
      parsed.data;
    if (user.revision !== revision) return fail(res, 409, "STALE_PROFILE");
    const relaxes =
      (changes.diet && changes.diet !== user.diet) ||
      user.allergens.some(
        (a) => changes.allergens && !changes.allergens.includes(a),
      );
    if (relaxes && !confirmRestrictionsChange)
      return fail(res, 409, "CONFIRM_RESTRICTIONS_CHANGE");
    if (changes.email && changes.email !== user.email) {
      const saved = await User.findById(user._id).select("+passwordHash");
      if (
        !currentPassword ||
        !saved?.passwordHash ||
        !(await argon.verify(saved.passwordHash, currentPassword))
      )
        return fail(res, 403, "PASSWORD_REQUIRED");
    }
    const updated = await User.findOneAndUpdate(
      { _id: user._id, revision, ...sessionFilter(req) },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) return fail(res, 409, "STALE_PROFILE");
    await Confirmation.updateMany(
      {
        userId: user._id,
        usedAt: null,
        invalidatedAt: null,
        $or: [
          { profileRevision: { $lt: updated.revision } },
          { profileRevision: { $exists: false } },
        ],
      },
      { $set: { invalidatedAt: new Date() } },
    );
    const removed = await reviewCart(
      updated,
      await Cart.findOne({ userId: updated._id }),
    );
    res.json({ user: present(updated), removed });
  }),
);

api.delete(
  "/auth/mcp-token",
  limit(10),
  authenticated(async (user, req, res) => {
    const result = await User.updateOne(
      { _id: user._id, ...sessionFilter(req) },
      { $unset: { tokenHash: 1, tokenExpiresAt: 1 } },
    );
    if (!result.matchedCount) return fail(res, 401, "UNAUTHENTICATED");
    res.status(204).end();
  }),
);
