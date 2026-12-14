import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  ChefHat,
  Check,
  ChevronDown,
  MessagesSquare,
  QrCode,
  ShieldCheck,
  Utensils,
} from "lucide-react";
import "@fontsource/dm-serif-display/latin-400-italic.css";
import "./landing.css";

const features = [
  {
    icon: QrCode,
    title: "Table ordering",
    copy: "Guests scan a QR code, choose dishes and send their order from their phone.",
  },
  {
    icon: ChefHat,
    title: "Kitchen tickets",
    copy: "Chefs see new orders, update each ticket and mark dishes sold out.",
  },
  {
    icon: CalendarCheck,
    title: "Reservations",
    copy: "Guests request a time and party size. Your team reviews and confirms each booking.",
  },
  {
    icon: MessagesSquare,
    title: "Voice and chat",
    copy: "Guests can ask about dishes or build their cart by speaking or typing in English or Hindi.",
  },
];
const steps = [
  [
    "Register your restaurant",
    "Add your restaurant details and create an owner account. The platform owner reviews your application before you go live.",
  ],
  [
    "Set up your space",
    "Once approved, add dishes and prices, create table QR codes and give each team member their own login.",
  ],
  [
    "Start taking orders",
    "Place a QR code at each table. Verified orders go straight to the kitchen, and guests can follow the progress on their phones.",
  ],
];
const questions = [
  [
    "Do guests need an app?",
    "No. Guests open the table link in their phone’s browser. They can order and track their food without creating an account.",
  ],
  [
    "Can we take pickup orders too?",
    "Yes. Share your restaurant’s own link so customers can choose pickup and provide a name and phone number at checkout.",
  ],
  [
    "Who can change dishes and prices?",
    "The restaurant owner manages dishes, categories and prices. Chefs and restaurant admins can mark dishes sold out or available again.",
  ],
  [
    "How do I check my registration?",
    "Choose Restaurant sign in, enter the last part of your restaurant link and sign in with your owner account. You’ll see the review status or your dashboard if approved.",
  ],
];
function Brand() {
  return (
    <a className="brand" href="/">
      <img src="/flower.svg" alt="" width="42" height="42" />
      Tableleaf
    </a>
  );
}
function Register() {
  return (
    <a className="joinTableleaf" href="/register">
      Register your restaurant <ArrowRight />
    </a>
  );
}
function ServicePhoto() {
  return (
    <div className="servicePhoto">
      <img
        src="/welcome.png"
        alt="A table set for dinner in a sunlit restaurant"
        fetchPriority="high"
      />
      <figure
        className="ticketPreview"
        aria-label="Example of a kitchen ticket in progress"
      >
        <div className="row">
          <div className="flex">
            <span className="ticketIcon">
              <Utensils />
            </span>
            <div>
              <strong>Table 04</strong>
              <small>Order #128</small>
            </div>
          </div>
          <span className="ticketStage">
            <i />
            Preparing
          </span>
        </div>
        <div className="ticketProgress" aria-hidden="true">
          <span>
            <Check />
          </span>
          <i />
          <span>
            <ChefHat />
          </span>
          <i />
          <span />
        </div>
        <figcaption className="row">
          <span>Received</span>
          <strong>Preparing</strong>
          <span>Ready</span>
        </figcaption>
      </figure>
    </div>
  );
}
export default function Landing() {
  return (
    <div className="landing">
      <header>
        <div className="shell row">
          <Brand />
          <div
            className="landingLinks"
            role="navigation"
            aria-label="Learn about Tableleaf"
          >
            <a href="#features">Features</a>
            <a href="#setup">How it works</a>
            <a href="#questions">FAQs</a>
          </div>
          <a href="/staff" className="teamLogin">
            Restaurant sign in <ArrowUpRight />
          </a>
        </div>
      </header>
      <main>
        <section className="introBlock shell">
          <div className="introCopy">
            <div className="introLabel">Restaurant management</div>
            <h1>
              From table <br />
              to <em>kitchen.</em>
            </h1>
            <p>
              Tableleaf connects guests, servers and chefs. Take orders by QR
              code, manage reservations and keep your team updated from one
              dashboard.
            </p>
            <div className="introActions">
              <Register />
              <a className="overviewLink" href="#setup">
                How it works <ArrowDown />
              </a>
            </div>
          </div>
          <ServicePhoto />
        </section>
        <section
          id="features"
          className="featureBand"
          aria-label="Tableleaf features"
        >
          <div className="shell">
            {features.map(({ icon: Icon, title, copy }) => (
              <article key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{copy}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="setup" className="shell introSetup">
          <div className="introLabel">How it works</div>
          <h2>Getting your restaurant ready</h2>
          <ol>
            {steps.map(([title, copy], i) => (
              <li key={title}>
                <span>0{i + 1}</span>
                <h3>{title}</h3>
                <p>{copy}</p>
              </li>
            ))}
          </ol>
        </section>
        <section id="questions" className="shell introQuestions">
          <div>
            <div className="introLabel">FAQs</div>
            <h2>Common questions</h2>
          </div>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <ChevronDown />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="joinBand">
          <div className="shell row wrap">
            <h2>Ready to take your first order?</h2>
            <Register />
          </div>
        </section>
      </main>
      <footer className="shell row wrap">
        <Brand />
        <a className="flex" href="/owner">
          <ShieldCheck />
          Platform owner
        </a>
      </footer>
    </div>
  );
}
