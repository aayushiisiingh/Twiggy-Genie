import { Landing } from "./Landing";
import { Brand, Button, Loading } from "./ui";
import { Orders } from "./Orders";
import { Settings } from "./Settings";
import {
  Sparkles,
  Compass,
  Receipt,
  UserRound,
  Plug,
  LogOut,
  MapPin,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces/wght-italic.css";
import { Genie } from "./Genie";
import {
  cities,
  diets,
  allergens,
  signup,
  credentials,
  editProfile,
  type SessionProfile,
} from "@twiggy/shared";
import type { FormEvent } from "react";

import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

async function check(path: string, expected: string) {
  try {
    const res = await fetch(path, { signal: AbortSignal.timeout(4000) });
    return res.ok && (await res.json()).status === expected
      ? "Online"
      : "Unavailable";
  } catch {
    return "Unavailable";
  }
}
function Status() {
  const [status, setStatus] = useState<string[]>([]);
  async function refresh() {
    setStatus([]);
    setStatus(
      await Promise.all([check("/health", "ok"), check("/ready", "ready")]),
    );
  }
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <details className="mt-8 text-sm text-stone-600">
      <summary className="cursor-pointer">System status</summary>
      <ul aria-live="polite" className="my-7 divide-y divide-stone-200">
        {["Commerce API", "MongoDB readiness"].map((name, i) => (
          <li key={name} className="flex justify-between gap-3 py-4">
            {name}
            <span
              className={
                status[i] === "Online" ? "text-green-800" : "text-stone-600"
              }
            >
              {status[i] ?? "Checking…"}
            </span>
          </li>
        ))}
      </ul>
      <button
        disabled={!status.length}
        onClick={refresh}
        className="cursor-pointer rounded-full bg-stone-900 px-5 py-3 font-medium text-white hover:bg-orange-700 disabled:opacity-60"
      >
        Check again
      </button>
    </details>
  );
}
const messages: Record<string, string> = {
  INVALID_CREDENTIALS: "Email or password is incorrect.",
  ACCOUNT_CONFLICT: "This email is already registered.",
  PASSWORD_REQUIRED: "Enter your current password to change your email.",
  RATE_LIMITED: "Too many attempts. Wait a minute and try again.",
  STALE_PROFILE: "Your profile changed. Reload before editing again.",
  UNAUTHENTICATED: "Your session expired. Please log in again.",
};
async function request(path: string, body?: unknown) {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: path === "profile" ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (response.status === 204) return {};
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
function Preferences({ user }: { user: SessionProfile | null }) {
  return (
    <>
      <fieldset>
        <legend>Delivery details</legend>
        <label>
          Street address
          <input
            name="line"
            autoComplete="street-address"
            required
            maxLength={240}
            defaultValue={user?.address.line}
            placeholder="Flat, building and street"
          />
        </label>
        <label>
          City
          <select name="city" required defaultValue={user?.city ?? ""}>
            <option value="" disabled>
              Select your city
            </option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          {(["lat", "lng"] as const).map((k) => (
            <label key={k}>
              {k === "lat" ? "Latitude" : "Longitude"}
              <input
                name={k}
                type="number"
                required
                min={k === "lat" ? -90 : -180}
                max={k === "lat" ? 90 : 180}
                step="any"
                defaultValue={user?.address[k]}
              />
            </label>
          ))}
        </div>
        <p>Use the coordinates of your delivery address.</p>
      </fieldset>
      <fieldset>
        <legend>Food preferences</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Diet
            <select name="diet" required defaultValue={user?.diet ?? ""}>
              <option value="" disabled>
                Choose a diet
              </option>
              {diets.map((d) => (
                <option key={d} value={d}>
                  {
                    {
                      veg: "Vegetarian",
                      jain: "Jain",
                      eggetarian: "Eggetarian",
                      nonveg: "Non-vegetarian",
                    }[d]
                  }
                </option>
              ))}
            </select>
          </label>
          <label>
            Default budget (₹)
            <input
              name="budget"
              required
              min={1}
              max={1000000}
              type="number"
              defaultValue={user?.budget}
            />
          </label>
        </div>
        <div className="mt-4 text-sm font-semibold">Allergens to avoid</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {allergens.map((a) => (
            <label className="chip" key={a}>
              <input
                type="checkbox"
                name="allergens"
                value={a}
                defaultChecked={user?.allergens.includes(a)}
              />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
        <p>
          Leave all unchecked only if none apply. Incompatible items will be
          removed from your cart.
        </p>
      </fieldset>
    </>
  );
}
function App() {
  const [page, go] = useState("Genie");
  const [draft, prefill] = useState("");
  const [landing, home] = useState(true);
  const [user, setUser] = useState<SessionProfile | null>(null);
  const [mode, setMode] = useState<
    "login" | "signup" | "onboard" | "edit" | "loading"
  >("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    request("auth/session")
      .then(({ user }) => {
        setUser(user);
        setMode("edit");
      })
      .catch((e) => {
        setMode("login");
        if (e.message !== "UNAUTHENTICATED")
          setError("Unable to reach the API.");
      });
  }, []);
  const login = mode === "login";
  const details = mode === "edit" || mode === "onboard";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "");
    const email = value("email"),
      password = value("password");
    if (mode === "signup") {
      if (
        !credentials.safeParse({ email, password }).success ||
        !value("name").trim()
      )
        return setError(
          "Check your name, email and password. Use at least 12 characters excluding outer spaces.",
        );
      setMode("onboard");
      return;
    }
    const fields = {
      name: value("name"),
      email,
      city: value("city"),
      address: {
        line: value("line"),
        lat: Number(value("lat")),
        lng: Number(value("lng")),
      },
      budget: Number(value("budget")),
      diet: value("diet"),
      allergens: form.getAll("allergens"),
    };
    const changing =
      user &&
      (user.diet !== fields.diet ||
        user.allergens.some((a) => !fields.allergens.includes(a)));
    if (
      changing &&
      !window.confirm(
        "You are changing your diet or removing an allergy restriction. Confirm these preferences are safe for you.",
      )
    )
      return;
    const parsed = user
      ? editProfile.safeParse({
          ...fields,
          revision: user.revision,
          confirmRestrictionsChange: !!changing,
          ...(password ? { currentPassword: password } : {}),
        })
      : login
        ? credentials.safeParse({ email, password })
        : signup.safeParse({ ...fields, password });
    if (!parsed.success)
      return setError(
        "Check " + parsed.error.issues[0]?.path.join(" ") + " and try again.",
      );
    setBusy(true);
    try {
      const result = await request(
        user ? "profile" : login ? "auth/login" : "auth/signup",
        parsed.data,
      );
      if (!user) go("Genie");
      setUser(result.user);
      setMode("edit");
      setNotice(
        result.removed?.length
          ? "Saved. Removed incompatible cart items " +
              result.removed.join(", ")
          : user
            ? "Profile saved."
            : "Welcome, " + result.user.name + ".",
      );
    } catch (e) {
      if (e instanceof Error && e.message === "UNAUTHENTICATED") {
        go("Genie");
        setUser(null);
        setMode("login");
      }
      setError(
        (e instanceof Error && messages[e.message]) ||
          "Could not save your details. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await request("auth/logout", {});
    } catch (e) {
      if (!(e instanceof Error && e.message === "UNAUTHENTICATED")) {
        setError("Logout failed. Try again.");
        return;
      }
    } finally {
      setBusy(false);
    }
    go("Genie");
    prefill("");
    home(false);
    setUser(null);
    setMode("login");
    setNotice("");
    setError("");
  }
  if (mode === "loading") return <Loading />;
  if (!user && landing)
    return (
      <Landing
        start={(text) => {
          prefill(text);
          home(false);
          setMode("signup");
        }}
        login={() => {
          home(false);
          setMode("login");
        }}
      />
    );
  const links = [
    ["Genie", Sparkles],
    ["Discover", Compass],
    ["Orders", Receipt],
    ["Profile", UserRound],
    ["MCP", Plug],
  ] as const;
  function navigate(dest: string) {
    if (page === "Genie" && dest !== "Genie") prefill("");
    go(dest);
    setNotice("");
    setError("");
    window.scrollTo(0, 0);
  }
  return (
    <>
      <header className="bar">
        <div className="wrap spread">
          <button
            aria-label="Twiggy home"
            onClick={() => (user ? navigate("Genie") : home(true))}
          >
            <Brand />
          </button>
          {user && (
            <>
              <nav>
                {links.map(([name, Icon]) => (
                  <button
                    key={name}
                    aria-current={page === name ? "page" : undefined}
                    onClick={() => navigate(name)}
                  >
                    <Icon />
                    {name}
                  </button>
                ))}
              </nav>
              <div className="row">
                <small>
                  <MapPin />
                  {user.city}
                </small>
                <Button className="plain" onClick={logout} disabled={busy}>
                  <LogOut />
                  Log out
                </Button>
              </div>
            </>
          )}
        </div>
      </header>
      <main
        className={
          user && ["Discover", "Genie"].includes(page)
            ? "wrap app"
            : "wrap narrow"
        }
      >
        {user && page !== "Profile" && error && <p role="alert">{error}</p>}
        {user && page === "Orders" ? (
          <Orders />
        ) : user && page === "MCP" ? (
          <Settings />
        ) : user && page !== "Profile" ? (
          <Genie
            user={user}
            discover={page === "Discover"}
            chat={() => navigate("Genie")}
            draft={draft}
          />
        ) : (
          <section className="rounded-3xl border border-orange-100 bg-white p-6 shadow-sm sm:p-9">
            <div className="mb-2 text-xs font-bold uppercase tracking-widest text-orange-700">
              {user
                ? "Your account"
                : login
                  ? "Welcome back"
                  : mode === "signup"
                    ? "Step 1 of 2"
                    : "Step 2 of 2"}
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">
              {user
                ? "Your profile"
                : login
                  ? "Log in"
                  : details
                    ? "Set up your profile"
                    : "Create an account"}
            </h1>
            <p role="status" className="text-green-800">
              {notice}
            </p>
            <form
              key={
                user ? "profile" + user.revision : login ? "login" : "signup"
              }
              onSubmit={submit}
            >
              <fieldset disabled={busy}>
                {!login && (
                  <label>
                    Name
                    <input
                      name="name"
                      autoComplete="name"
                      maxLength={80}
                      required
                      defaultValue={user?.name}
                    />
                  </label>
                )}
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    defaultValue={user?.email}
                  />
                </label>
                <label>
                  {user ? "Current password to change email" : "Password"}
                  <input
                    type="password"
                    name="password"
                    autoComplete={
                      user || login ? "current-password" : "new-password"
                    }
                    required={!user}
                    minLength={12}
                    maxLength={128}
                  />
                </label>
                {!login && !user && <p>Use 12–128 characters.</p>}
                {details && <Preferences user={user} />}
                {error && (
                  <div role="alert" className="mt-4 text-sm text-red-800">
                    {error}
                  </div>
                )}
                <button className="primary" type="submit">
                  {busy
                    ? "Please wait…"
                    : user
                      ? "Save changes"
                      : login
                        ? "Log in"
                        : details
                          ? "Create account"
                          : "Continue"}
                </button>
              </fieldset>
            </form>
            {!user && (
              <button
                disabled={busy}
                className="link mt-5"
                onClick={() => {
                  setError("");
                  setMode(login ? "signup" : "login");
                }}
              >
                {login ? "Create an account" : "Already registered? Log in"}
              </button>
            )}
          </section>
        )}
        {user && page === "Profile" && <Status />}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
