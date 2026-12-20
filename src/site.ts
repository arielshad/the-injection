/** One place for the name, so renaming the site is a one-line change. */
export const SITE = {
  name: "The Injection",
  shortName: "Injection",
  tagline: "AI security, verified and explained.",
  description:
    "A daily feed of AI security news and research: prompt injection, agent and MCP supply chain, jailbreaks, vulnerabilities and lab safety claims. Every item is sourced, credited and explained in plain English.",
  url: (import.meta.env.SITE_URL || process.env.SITE_URL || "https://theinjection.dev").replace(/\/$/, ""),
  locale: "en",
  /** Main product terms: Organization knowsAbout, WebSite keywords and the homepage's meta keywords. */
  keywords: ["AI security news", "AI security", "prompt injection", "AI agent security", "MCP security", "AI vulnerabilities and CVEs", "software supply chain security", "LLM jailbreaks"],
  twitter: "",
  /** The person responsible for the site, shown on /about/. Empty hides it. */
  editor: "Ariel Shadkhan" as string,
  /** The public source repo: the prompt the agent follows and the scripts that check its work. */
  repoUrl: "https://github.com/arielshad/the-injection",
  /** Public contact address, shown on /contact/ and in the Organization JSON-LD. CONTACT_EMAIL overrides it; empty hides it. */
  contactEmail: (import.meta.env.CONTACT_EMAIL || process.env.CONTACT_EMAIL || "shad.ariel@gmail.com") as string,
  /** Public feedback: corrections, story tips (issues) and questions (discussions). */
  feedbackUrl: "https://github.com/arielshad/the-injection-feedback",
  /**
   * Cookieless, self-hosted Umami (see the privacy page). The website is registered
   * in Umami by shep-infra (apps/umami/manifests/website-theinjection-job.yaml) under
   * this fixed ID. UMAMI_WEBSITE_ID overrides it at build; "off" turns analytics off.
   * The host serves only the tracker script and its collect endpoint.
   */
  analytics: {
    websiteId: ((id: string) => (id === "off" ? "" : id))(
      (import.meta.env.UMAMI_WEBSITE_ID || process.env.UMAMI_WEBSITE_ID || "71410e48-446c-4af9-8c4a-a7192544a4e9") as string,
    ),
    host: ((import.meta.env.UMAMI_HOST || process.env.UMAMI_HOST || "https://stats.theinjection.dev") as string).replace(/\/$/, ""),
  },
};

export const abs = (path: string) => SITE.url + (path.startsWith("/") ? path : `/${path}`);

/** Base path for GitHub Pages project sites (e.g. "/the-injection"), "" on a custom domain. */
const BASE = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
/** Site-relative link that respects the base path. Use for every internal href. */
export const u = (path: string) => BASE + (path.startsWith("/") ? path : `/${path}`);
