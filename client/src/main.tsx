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
  const authToken = localStorage.getItem("authToken");
  const requestUrl = input instanceof Request ? input.url : String(input);
  const isApiRequest = requestUrl.includes("/api/");
  const isPublicAuthRequest = /\/api\/auth\//.test(requestUrl);

  if (storedUser?.id && authToken && isApiRequest && !isPublicAuthRequest && !requestHeaders.has("Authorization")) {
    requestHeaders.set("Authorization", `Bearer ${authToken}`);
    requestHeaders.delete("X-Auth-Version");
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
