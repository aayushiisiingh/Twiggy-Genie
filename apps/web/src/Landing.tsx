import {
  ArrowRight,
  Sparkles,
  MapPin,
  MessagesSquare,
  ShoppingBag,
  Route,
} from "lucide-react";
import { cities } from "@twiggy/shared";
import { Brand, Button, Food } from "./ui";
export function Landing({
  start,
  login,
}: {
  start: (text: string) => void;
  login: () => void;
}) {
  return (
    <main className="landing">
      <header className="wrap spread">
        <Brand />
        <nav className="row">
          <a href="#examples">Meet Genie</a>
          <a href="#how">How it works</a>
          <a href="#cities">Cities</a>
        </nav>
        <div className="row">
          <Button className="plain" onClick={login}>
            Log in
          </Button>
          <Button onClick={() => start("")}>
            Sign up <ArrowRight />
          </Button>
        </div>
      </header>
      <section className="hero">
        <div className="wrap">
          <div className="hero-copy">
            <div className="eyebrow">
              <Sparkles /> Meet Twiggy Genie
            </div>
            <h1>
              Your cravings,
              <br />
              <em>my command.</em>
            </h1>
            <p>
              Tell Genie what you’re in the mood for. Find food that fits your
              taste, diet and budget, and review your order in one chat.
            </p>
            <form
              className="ask"
              onSubmit={(e) => {
                e.preventDefault();
                start(String(new FormData(e.currentTarget).get("wish") || ""));
              }}
            >
              <Sparkles />
              <input
                name="wish"
                maxLength={1200}
                aria-label="What are you craving?"
                placeholder="Something spicy under ₹300…"
              />
              <Button type="submit" aria-label="Get started with Genie">
                <ArrowRight />
              </Button>
            </form>
            <small>Try English, Hindi or Hinglish</small>
          </div>
          <div className="feast">
            <img
              src="/feast.svg"
              alt="Illustration of biryani, paneer curry, naan and raita"
            />
            <div className="quote">
              <span>
                <Sparkles />
              </span>
              “Bhai, kuch spicy ho jaaye?”
            </div>
          </div>
        </div>
      </section>
      <div id="cities">
        <div className="wrap">
          <b>
            <MapPin />
            Available in
          </b>
          {cities.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
      </div>
      <section className="wrap examples" id="examples">
        <h2>
          Try asking <em>Genie</em>
        </h2>
        <div className="three">
          {[
            ["Dosa", "A crispy dosa for breakfast, no peanuts"],
            ["Paneer", "Spicy paneer under ₹400 in 30 minutes"],
            ["Noodles", "Veg noodles for two, extra spicy"],
          ].map(([name, text]) => (
            <button key={name} onClick={() => start(text!)}>
              <Food name={name!} />
              <span>“{text}”</span>
              <ArrowRight />
            </button>
          ))}
        </div>
      </section>
      <section className="wrap examples" id="how">
        <h2>How it works</h2>
        <div className="three">
          {(
            [
              [
                MessagesSquare,
                "Describe your meal",
                "Type or dictate a request. Include your preferences and budget.",
              ],
              [
                ShoppingBag,
                "Review your cart",
                "Check listed allergens, prices and ETA. Only you can confirm checkout.",
              ],
              [
                Route,
                "Follow your order",
                "Watch simulated delivery updates as your order progresses.",
              ],
            ] as const
          ).map(([Icon, title, text]) => {
            return (
              <div key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            );
          })}
        </div>
        <Button onClick={() => start("")}>
          Create an account <ArrowRight />
        </Button>
      </section>
      <footer className="wrap">
        Food illustrations · Simulated orders only · Allergen lists
        do not cover cross-contact.
      </footer>
    </main>
  );
}
