import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import logoImage from "@assets/tab_logo_good.png";

// Add the current account auth version to authenticated requests, including
// feature-specific fetches that do not go through apiRequest.
const originalFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  let storedUser: { id?: string } | null = null;
  try {
    const userData = localStorage.getItem("user");
    storedUser = userData ? JSON.parse(userData) : null;
  } catch {
    storedUser = null;
  }

  const requestHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const requestUrl = input instanceof Request ? input.url : String(input);
  const isApiRequest = requestUrl.includes("/api/");
  const isPublicAuthRequest = /\\/api\\/auth\\//.test(requestUrl);

  // Server requireAuth resolves the Bearer value as the user's database ID.
  // Do not substitute the signed authToken for requests that omit an explicit
  // Authorization header.
  if (storedUser?.id && isApiRequest && !isPublicAuthRequest && !requestHeaders.has("Authorization")) {
    requestHeaders.set("Authorization", `Bearer ${storedUser.id}`);
  }

  return originalFetch(input, { ...init, headers: requestHeaders });
};// Set favicon dynamically
const link = document.querySelector("link[rel~='icon']") as HTMLLinkElement || document.createElement('link');
link.type = 'image/png';
link.rel = 'icon';
link.href = '/chrome_search_logo.png?v=2';
if (!document.querySelector("link[rel~='icon']")) {
  document.head.appendChild(link);
}

// Provide the same branded icon for iOS home-screen shortcuts.
const appleTouchLink = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement || document.createElement('link');
appleTouchLink.rel = 'apple-touch-icon';
appleTouchLink.href = logoImage;
if (!document.querySelector("link[rel='apple-touch-icon']")) {
  document.head.appendChild(appleTouchLink);
}

createRoot(document.getElementById("root")!).render(<App />);
