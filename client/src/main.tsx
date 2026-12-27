import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import logoImage from "@assets/tab_logo_good.png";

// Add the current account auth version to authenticated requests, including
// feature-specific fetches that do not go through apiRequest.
const originalFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  let authToken: string | null = null;
  try {
    authToken = localStorage.getItem("authToken");
  } catch {
    authToken = null;
  }

  const requestHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  const requestUrl = input instanceof Request ? input.url : String(input);
  const isApiRequest = requestUrl.includes("/api/");
  const publicAuthPaths = [
    "/api/auth/login",
    "/api/auth/verify-2fa",
    "/api/auth/resend-2fa",
  ];
  const isPublicAuthRequest = publicAuthPaths.some((path) => requestUrl.includes(path));

  // The server validates signed, expiring auth tokens before translating them
  // into the legacy user-ID header consumed by existing route handlers.
  // Always replace stale/raw-ID Authorization values on app API requests.
  if (isApiRequest && !isPublicAuthRequest) {
    if (authToken) {
      requestHeaders.set("Authorization", `Bearer ${authToken}`);
    } else {
      // Never forward a stale raw user ID or malformed bearer value.
      requestHeaders.delete("Authorization");
    }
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
